/**
 * dsh-session-consult-sync — inter-session consultation, v0.6.1.
 *
 * No-deadline, event-driven, crash-recoverable (docs §15e):
 *  - consult_ask persists a pending record BEFORE delivery and returns a receipt.
 *  - Settlement is driven by the host `session/event` feed (turn/end,
 *    assistant/message) plus target-lost events; no polling, no model tokens.
 *  - consult_answer persists the structured submission immediately, so a crash
 *    cannot lose it; submission settles the thread at once.
 *  - A 5-minute watchdog only detects anomalies (target gone, missed events,
 *    lost delivery, soft-deadline reminders); it never fails a healthy wait.
 *  - On plugin load every open pending record is re-examined: settle if the
 *    answer exists, resume watching if not, redeliver if the message was lost.
 *  - Nothing here guesses success or failure from elapsed time.
 */
import { randomUUID } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { buildAskMessage, contentToText } from './lib/core.js'
import { ConsultStore } from './lib/ledger.js'
import { installHandoff, handoffSummary } from './lib/handoff.js'
import { createSessionTools } from './lib/tool-loading.js'
import {
  ANSWER_TOOL,
  CONTRACT_BLOCK,
  RUNAWAY_MAX_CHARS,
  buildReprompt,
  parseTextContract,
  runawayClamp,
  validateStructuredSubmission,
} from './lib/contract.js'

export const name = 'session-consult'

export const inject = ['tools', 'agents', 'sessionController', 'sessionQuery', 'workingDirectory']

const JSON_OUT = {
  schema: { type: 'string' },
  render: (_args, value) => [{ type: 'text', text: value }],
}

const j = (value) => JSON.stringify(value, null, 2)

const errorResult = (code, message, extra) => j({ ok: false, code, message, ...(extra ?? {}) })

/** Hard cap for the synchronous wait sugar; longer waits ride the inbox push. */
const WAIT_CAP_MS = 60000

function defaultLedgerPath() {
  const base = process.env.DSH_PROFILE_DIR || path.join(os.homedir(), '.dsh')
  return path.join(base, 'session-consult', 'ledger.json')
}

function resolveConfig(config) {
  const c = config ?? {}
  const toolLoading = c.toolLoading ?? 'on-demand'
  if (!['on-demand', 'eager', 'passive'].includes(toolLoading)) {
    throw new Error('session-consult: toolLoading must be on-demand, eager or passive')
  }
  return {
    toolLoading,
    access: c.access === 'allowlist' || c.access === 'all' ? c.access : 'workspace',
    allowlist: Array.isArray(c.allowlist) ? c.allowlist : [],
    strictContract: c.strictContract !== false,
    handoffNudgeMs: typeof c.handoffNudgeMs === 'number' && c.handoffNudgeMs >= 5000 ? c.handoffNudgeMs : 1800000,
    handoffMaxNudges: typeof c.handoffMaxNudges === 'number' && c.handoffMaxNudges >= 0 ? c.handoffMaxNudges : 3,
    watchdogMs: typeof c.watchdogMs === 'number' && c.watchdogMs >= 10000 ? c.watchdogMs : 300000,
    ledgerPath: typeof c.ledgerPath === 'string' && c.ledgerPath !== '' ? c.ledgerPath : defaultLedgerPath(),
  }
}

const safeText = (value) => (typeof value === 'string' ? value : null)

async function titleOf(ctx, sessionIds) {
  const ids = sessionIds.filter((id) => typeof id === 'string' && id !== '')
  if (ids.length === 0) return new Map()
  try {
    const snapshots = await ctx.sessionQuery.readTitleSnapshots(ids)
    const map = new Map()
    if (Array.isArray(snapshots)) {
      for (const s of snapshots) {
        const id = s?.sessionId ?? s?.id
        const title = s?.title ?? s?.snapshot?.title ?? null
        if (typeof id === 'string') map.set(id, safeText(title))
      }
    } else if (snapshots && typeof snapshots === 'object') {
      for (const [id, value] of Object.entries(snapshots)) {
        map.set(id, safeText(value?.title ?? value))
      }
    }
    return map
  } catch {
    return new Map()
  }
}

export function apply(ctx, config) {
  const resolved = resolveConfig(config)
  if (resolved.toolLoading !== 'eager' && typeof ctx.tools.include !== 'function') {
    throw new Error('session-consult: scoped tools require tools.include(). Upgrade the host or set toolLoading to eager.')
  }
  const store = new ConsultStore(resolved.ledgerPath)
  /** threadId -> settled payload, retained briefly for consult_wait. */
  const settled = new Map()
  /** threadIds with a consume intent: their inbox push is skipped. */
  const consumed = new Set()
  const { register, mount, endTurn } = createSessionTools(ctx, resolved.toolLoading, store, settled, JSON_OUT)

  let handoffDispose = () => {}
  const eventOffs = []
  let watchdogTimer = null

  const dispose = () => {
    handoffDispose()
    for (const off of eventOffs) {
      try { off() } catch { /* noop */ }
    }
    if (watchdogTimer) clearInterval(watchdogTimer)
    settled.clear()
    consumed.clear()
  }

  const callerIdentity = (caller) => {
    const sessionId = caller?.session?.header?.id ?? caller?.session?.id ?? null
    let cwd = null
    try {
      cwd = caller?.session ? ctx.workingDirectory.get(caller.session) : null
    } catch {
      cwd = safeText(caller?.session?.header?.cwd)
    }
    return { sessionId, cwd: typeof cwd === 'string' ? cwd : null }
  }

  const resolveTarget = async (args, callerId, callerCwd) => {
    if (args.session_id === callerId) {
      return { ok: false, code: 'CONSULT_TARGET_SELF', message: 'Cannot consult your own session.' }
    }
    if (typeof args.session_id === 'string' && args.session_id !== '') {
      const authorized = await authorizeTarget(args.session_id, callerCwd)
      if (!authorized.ok) return authorized
      const titles = await titleOf(ctx, [args.session_id])
      return { ok: true, targetId: args.session_id, targetTitle: titles.get(args.session_id) ?? null }
    }

    let items = []
    try {
      const list = await ctx.sessionController.list({})
      items = Array.isArray(list?.items) ? list.items : []
    } catch (e) {
      return { ok: false, code: 'CONSULT_LIST_FAILED', message: `Session list failed: ${String(e?.message ?? e)}` }
    }
    let pool = items.filter((s) => s?.sessionId && s.sessionId !== callerId)
    if (typeof args.workspace === 'string' && args.workspace !== '') {
      pool = pool.filter((s) => s.cwd === args.workspace)
    }
    if (typeof args.session_title === 'string' && args.session_title.trim() !== '') {
      const needle = args.session_title.trim().toLowerCase()
      const titles = await titleOf(ctx, pool.map((s) => s.sessionId))
      pool = pool.filter((s) => {
        const title = titles.get(s.sessionId)
        return typeof title === 'string' && title.toLowerCase().includes(needle)
      })
    }
    pool = pool.filter((s) => !s.blank)
    if (pool.length === 0) {
      return {
        ok: false,
        code: 'CONSULT_TARGET_NOT_FOUND',
        message: 'No consultable session matched. Try consult_status, or pass session_id directly.',
      }
    }
    if (pool.length > 1) {
      return {
        ok: false,
        code: 'CONSULT_TARGET_AMBIGUOUS',
        message: `${pool.length} sessions matched; pass session_id of one candidate.`,
        candidates: pool.slice(0, 8).map((s) => ({
          session_id: s.sessionId,
          cwd: s.cwd ?? null,
          running: Boolean(s.running),
          updatedAt: s.updatedAt ?? null,
        })),
      }
    }
    const target = pool[0]
    const authorized = await authorizeTarget(target.sessionId, callerCwd)
    if (!authorized.ok) return authorized
    const titles = await titleOf(ctx, [target.sessionId])
    return { ok: true, targetId: target.sessionId, targetTitle: titles.get(target.sessionId) ?? null }
  }

  const authorizeTarget = async (targetId, callerCwd) => {
    if (resolved.access === 'all') return { ok: true }
    if (resolved.access === 'allowlist') {
      if (resolved.allowlist.includes(targetId)) return { ok: true }
      return { ok: false, code: 'CONSULT_UNAUTHORIZED', message: 'Target is not in the consult allowlist.' }
    }
    if (!callerCwd) {
      return { ok: false, code: 'CONSULT_UNAUTHORIZED', message: 'Caller has no working directory; workspace authorization unavailable.' }
    }
    try {
      const matches = await ctx.sessionQuery.filterSessions([
        { kind: 'id', values: [targetId] },
        { kind: 'cwd', values: [callerCwd] },
      ])
      const hits = Array.isArray(matches) ? matches : (matches?.items ?? [])
      if (hits.length >= 1) return { ok: true }
      return { ok: false, code: 'CONSULT_UNAUTHORIZED', message: 'Target session is outside your workspace.' }
    } catch (e) {
      return { ok: false, code: 'CONSULT_UNAUTHORIZED', message: `Workspace authorization failed: ${String(e?.message ?? e)}` }
    }
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

  /** Read the target's raw log; optional window after sinceSeq. */
  const readSessionLog = async (targetId, sinceSeq) => {
    let records = []
    try {
      const log = await ctx.sessionQuery.readSession(targetId)
      if (Array.isArray(log)) records = log
      else if (Array.isArray(log?.events)) records = log.events
      else if (Array.isArray(log?.records)) records = log.records
    } catch (e) {
      return { records: [], error: `readSession failed: ${String(e?.message ?? e)}` }
    }
    const windowed =
      sinceSeq == null ? records : records.filter((r) => {
        const ev = r?.event ?? r
        return typeof ev?.seq === 'number' ? ev.seq > sinceSeq : true
      })
    return { records: windowed, error: null }
  }

  const readMaxSeq = async (targetId) => {
    let records = []
    try {
      const log = await ctx.sessionQuery.readSession(targetId)
      if (Array.isArray(log)) records = log
      else if (Array.isArray(log?.events)) records = log.events
      else if (Array.isArray(log?.records)) records = log.records
    } catch {
      return null
    }
    let max = null
    for (const r of records) {
      const ev = r?.event ?? r
      if (typeof ev?.seq === 'number') max = max == null ? ev.seq : Math.max(max, ev.seq)
    }
    return max
  }

  const lastAssistantText = (records) => {
    let text = null
    for (const r of records) {
      const ev = r?.event ?? r
      if (ev?.type !== 'assistant/message') continue
      const t = contentToText(ev?.data?.message?.content)
      if (typeof t === 'string' && t.trim() !== '') text = t
    }
    return text
  }

  const answerFromText = (text) => {
    const parsed = parseTextContract(text ?? '')
    if (parsed.hasEnd && parsed.fields.answer) {
      return {
        via: 'text',
        contractFollowed: true,
        submission: {
          answer: parsed.fields.answer,
          details: parsed.fields.details,
          evidence: parsed.fields.evidence ? [parsed.fields.evidence] : [],
          assumptions: parsed.fields.assumptions ? [parsed.fields.assumptions] : [],
          openQuestions: [],
          confidence: parsed.fields.confidence ?? null,
        },
        defects: parsed.defects,
      }
    }
    if (typeof text === 'string' && text.trim() !== '') {
      return {
        via: 'text',
        contractFollowed: false,
        submission: {
          answer: runawayClamp(text.trim(), RUNAWAY_MAX_CHARS),
          details: null,
          evidence: [],
          assumptions: [],
          openQuestions: [],
          confidence: null,
        },
        defects: parsed.defects.length > 0 ? parsed.defects : ['no contract markers'],
      }
    }
    return null
  }

  const renderNotice = (payload) => {
    const head = payload.ok
      ? `【咨询回执】thread ${payload.threadId} 已由目标会话回答（${payload.quality}，置信度 ${payload.confidence ?? '未知'}）。以下内容已按原文结构化带回：`
      : `【咨询回执·失败】thread ${payload.threadId} 未能取得回答：${payload.message ?? '未知原因'}`
    const body = payload.ok
      ? [
          '',
          `ANSWER: ${payload.answer}`,
          payload.details ? `DETAILS: ${payload.details}` : null,
          payload.evidence?.length ? `EVIDENCE: ${payload.evidence.join(' | ')}` : null,
          payload.assumptions?.length ? `ASSUMPTIONS: ${payload.assumptions.join('；')}` : null,
          payload.open_questions?.length ? `OPEN_QUESTIONS: ${payload.open_questions.join('；')}` : null,
          `CONFIDENCE: ${payload.confidence ?? 'UNKNOWN'}`,
        ].filter(Boolean).join('\n')
      : ''
    return `${head}${body}`
  }

  /** Generic typed push into one session's inbox. */
  const push = async (sessionId, text, kind) => {
    try {
      const resolvedAgent = await ctx.sessionController.resolveAgent(sessionId)
      const agent = resolvedAgent?.agent ?? null
      if (!agent) return 'unavailable'
      await agent.followup({
        id: randomUUID(),
        role: 'user',
        content: [{ type: 'text', text }],
        source: { kind, form: 'relay' },
      })
      return 'pushed'
    } catch (e) {
      ctx.logger?.warn?.(`session-consult push ${kind} failed: ${String(e?.message ?? e)}`)
      return 'failed'
    }
  }

  const pushToCaller = async (payload) => {
    if (consumed.has(payload.threadId)) return 'consumed'
    return push(payload.callerSessionId, renderNotice(payload), 'session-consult')
  }

  const statusOf = (agent) => {
    try {
      const s = agent?.status
      return typeof s === 'string' ? s : (s?.state ?? s?.kind ?? null)
    } catch {
      return null
    }
  }

  const settlePending = async (p, outcome) => {
    if (p.settledAt) return
    p.settledAt = new Date().toISOString()
    p.outcome = outcome.kind
    store.upsertPending(p)

    const submission = outcome.submission ?? null
    const quality =
      !submission
        ? 'none'
        : outcome.via === 'tool'
          ? 'final-tool'
          : outcome.contractFollowed
            ? 'final-text'
            : 'accepted'
    const elapsedMs = Date.now() - Date.parse(p.createdAt)
    store.appendRecord({
      threadId: p.threadId,
      channelId: p.channelId ?? null,
      callerSessionId: p.callerId,
      targetSessionId: p.targetId,
      targetTitle: p.targetTitle,
      question: typeof p.question === 'string' ? p.question.slice(0, 2000) : null,
      via: outcome.via ?? null,
      contractFollowed: Boolean(outcome.contractFollowed),
      reprompted: Boolean(p.reprompted),
      quality,
      submission,
      status: outcome.kind === 'failed' ? 'failed' : quality === 'none' ? 'no-answer' : 'answered',
      createdAt: p.createdAt,
      answeredAt: new Date().toISOString(),
      elapsedMs,
    })

    const payload = submission
      ? {
          ok: true,
          threadId: p.threadId,
          callerSessionId: p.callerId,
          target_session_id: p.targetId,
          target_title: p.targetTitle,
          channel_id: p.channelId ?? null,
          answer: submission.answer,
          details: submission.details,
          evidence: submission.evidence.length > 0 ? submission.evidence : null,
          assumptions: submission.assumptions.length > 0 ? submission.assumptions : null,
          open_questions: submission.openQuestions.length > 0 ? submission.openQuestions : null,
          confidence: submission.confidence,
          quality,
          via: outcome.via ?? null,
          reprompted: Boolean(p.reprompted),
          contract_followed: Boolean(outcome.contractFollowed),
          timed_out: false,
          elapsed_ms: elapsedMs,
          defects: outcome.defects?.length > 0 ? outcome.defects : null,
        }
      : {
          ok: false,
          threadId: p.threadId,
          callerSessionId: p.callerId,
          target_session_id: p.targetId,
          message: outcome.message ?? `no answer${outcome.defects?.length ? `: ${outcome.defects.join('；')}` : ''}`,
          quality: 'none',
          timed_out: false,
          elapsed_ms: elapsedMs,
        }
    settled.set(p.threadId, payload)
    await pushToCaller(payload)
    return payload
  }

  /**
   * Try to settle one pending thread from durable evidence.
   * trigger: 'turn-end' | 'watchdog' | 'target-lost' | 'recover'
   */
  const trySettle = async (p, trigger) => {
    if (p.settledAt) return
    if (trigger === 'target-lost') {
      return settlePending(p, { kind: 'failed', message: 'target session unavailable or archived' })
    }
    if (p.submission) {
      return settlePending(p, {
        kind: 'answer',
        submission: p.submission,
        via: 'tool',
        contractFollowed: true,
        defects: [],
      })
    }
    const { records, error } = await readSessionLog(p.targetId, p.startSeq)
    const text = lastAssistantText(records)
    const ended = records.some((r) => (r?.event ?? r)?.type === 'turn/end')
    const fromText = answerFromText(text)

    if (fromText && fromText.contractFollowed) {
      return settlePending(p, {
        kind: 'answer',
        submission: fromText.submission,
        via: 'text',
        contractFollowed: true,
        defects: fromText.defects,
      })
    }
    if (!ended) return // still running (or nothing yet): keep waiting — no time-based failure

    if (!p.reprompted && resolved.strictContract) {
      p.reprompted = true
      p.startSeq = (await readMaxSeq(p.targetId)) ?? p.startSeq
      store.upsertPending(p)
      const missing = fromText?.defects?.length > 0 ? fromText.defects : [`未调用 ${ANSWER_TOOL} 且缺少文本契约`]
      await push(p.targetId, buildReprompt(missing), 'session-consult')
      return
    }
    if (fromText) {
      return settlePending(p, {
        kind: 'answer',
        submission: fromText.submission,
        via: 'text',
        contractFollowed: false,
        defects: fromText.defects,
      })
    }
    return settlePending(p, {
      kind: 'none',
      message: `turn ended without an answer${error ? ` (${error})` : ''}${p.reprompted ? ' after one reprompt' : ''}`,
      defects: fromText?.defects ?? ['no assistant output'],
    })
  }

  /** Deliver (or redeliver) the consult question into the target. */
  const deliverQuestion = async (p, redelivery) => {
    const question = redelivery
      ? `${p.question}\n\n（说明：发起方此前未收到你的回答，这是同一咨询的重发，请按回答契约作答。）`
      : p.question
    const { message } = buildAskMessage({
      fromTitle: p.callerTitle,
      fromCwd: p.callerCwd,
      question,
      timeoutSeconds: 0,
      messageId: redelivery ? randomUUID() : p.messageId,
      contractBlock: CONTRACT_BLOCK,
    })
    if (redelivery) p.messageId = message.id
    await push(p.targetId, message.content[0].text, 'session-consult')
  }

  // ---- event-driven settlement ----------------------------------------------
  const handleSessionEvent = (session, event) => {
    try {
      if (event?.type === 'turn/end') endTurn(session)
      const sid = session?.header?.id ?? session?.id
      if (!sid) return
      const p = store.pendingForTarget(sid)
      if (!p) return
      if (event?.type === 'turn/end') {
        void trySettle(p, 'turn-end').catch(() => {})
      }
    } catch { /* fire-and-forget feed */ }
  }

  const handleTargetLost = (sessionId) => {
    try {
      const p = store.pendingForTarget(sessionId)
      if (p) void trySettle(p, 'target-lost').catch(() => {})
    } catch { /* noop */ }
  }

  eventOffs.push(ctx.on('session/event', handleSessionEvent))
  eventOffs.push(ctx.on('session/disposed', (session) => handleTargetLost(session?.header?.id ?? session?.id)))
  eventOffs.push(ctx.on('api-session/removed', (sessionId) => handleTargetLost(sessionId)))

  // ---- watchdog: anomaly detection only ------------------------------------
  const watchdog = async () => {
    for (const p of store.openPending()) {
      try {
        if (p.softDeadlineAt && Date.now() >= p.softDeadlineAt && !p.softNotified) {
          p.softNotified = true
          store.upsertPending(p)
          const minutes = Math.round((Date.now() - Date.parse(p.createdAt)) / 60000)
          await push(
            p.callerId,
            `【咨询仍在等待】thread ${p.threadId} 已等待约 ${minutes} 分钟，目标会话尚未回答。它会继续等下去；如需放弃，调用 consult_cancel(thread_id)。`,
            'session-consult',
          )
        }
        let agent = null
        try {
          agent = (await ctx.sessionController.resolveAgent(p.targetId))?.agent ?? null
        } catch {
          await trySettle(p, 'target-lost')
          continue
        }
        if (!agent) {
          await trySettle(p, 'target-lost')
          continue
        }
        // Redeliver only when the message provably never entered a turn.
        if (!p.submission) {
          const { records } = await readSessionLog(p.targetId, p.startSeq)
          const anyTurn = records.some((r) => (r?.event ?? r)?.type === 'turn/start')
          const inbox = [...(agent.inbox?.nextTurn ?? []), ...(agent.inbox?.nextStep ?? [])]
          const stillQueued = inbox.some((m) => m?.id === p.messageId)
          if (!anyTurn && !stillQueued && (p.redeliveries ?? 0) < 2) {
            p.redeliveries = (p.redeliveries ?? 0) + 1
            p.startSeq = (await readMaxSeq(p.targetId)) ?? p.startSeq
            store.upsertPending(p)
            try {
              await deliverQuestion(p, true)
            } catch (e) {
              ctx.logger?.warn?.(`session-consult redelivery failed: ${String(e?.message ?? e)}`)
            }
            continue
          }
          if (!anyTurn && !stillQueued && (p.redeliveries ?? 0) >= 2) {
            await settlePending(p, { kind: 'failed', message: 'message could not be delivered after 2 redeliveries' })
            continue
          }
        }
        await trySettle(p, 'watchdog')
      } catch (e) {
        ctx.logger?.warn?.(`session-consult watchdog error: ${String(e?.message ?? e)}`)
      }
    }
  }
  watchdogTimer = setInterval(() => void watchdog(), resolved.watchdogMs)
  watchdogTimer.unref?.()

  // ---- crash recovery on load ----------------------------------------------
  const recover = async () => {
    for (const p of store.openPending()) {
      try {
        const { records } = await readSessionLog(p.targetId, p.startSeq)
        const ended = records.some((r) => (r?.event ?? r)?.type === 'turn/end')
        if (p.submission || (ended && lastAssistantText(records))) {
          await trySettle(p, 'recover')
          continue
        }
        // No answer found: keep watching. The target may still be working.
        let agent = null
        try {
          agent = (await ctx.sessionController.resolveAgent(p.targetId))?.agent ?? null
        } catch {
          await trySettle(p, 'target-lost')
          continue
        }
        if (!agent) {
          await trySettle(p, 'target-lost')
          continue
        }
        if (statusOf(agent) === 'idle') {
          const inbox = [...(agent.inbox?.nextTurn ?? []), ...(agent.inbox?.nextStep ?? [])]
          const stillQueued = inbox.some((m) => m?.id === p.messageId)
          if (!stillQueued && (p.redeliveries ?? 0) < 2) {
            p.redeliveries = (p.redeliveries ?? 0) + 1
            p.startSeq = (await readMaxSeq(p.targetId)) ?? p.startSeq
            store.upsertPending(p)
            await deliverQuestion(p, true)
          }
        }
      } catch (e) {
        ctx.logger?.warn?.(`session-consult recovery error: ${String(e?.message ?? e)}`)
      }
    }
    // Handoff: recover lost notifications for non-terminal handoffs (once per load, stale only).
    for (const h of store.handoffs) {
      if (['verified', 'rejected', 'cancelled'].includes(h.state)) continue
      const last = Date.parse(h.lastResumeAt ?? h.updatedAt ?? h.createdAt)
      if (Number.isFinite(last) && Date.now() - last < 10 * 60 * 1000) continue
      const recipient = h.state === 'delivered' ? h.callerId : h.targetId
      await push(
        recipient,
        `【交接恢复提醒】handoff ${h.handoffId}（${h.title}）当前状态 ${h.state}，等待你推进。用 handoff_status 查看完整历史。`,
        'session-handoff',
      )
      h.lastResumeAt = new Date().toISOString()
      store.upsertHandoff(h)
    }
  }

  // ---- tools ---------------------------------------------------------------
  const addressArgs = {
    session_id: { type: 'string', description: 'Exact target session id. Takes precedence over fuzzy matching.' },
    session_title: { type: 'string', description: 'Case-insensitive substring match against session titles.' },
    workspace: { type: 'string', description: 'Exact working-directory filter; combinable with session_title.' },
  }

  register({
    name: 'consult_ask',
    description:
      'Ask another session a question. Asynchronous with no deadline: the call returns a receipt immediately and the structured reply is pushed into your inbox when the target answers (as long as needed). Target by channel_id, session_id, or session_title / workspace.',
    parameters: {
      question: { type: 'string', required: true, description: 'The question to consult the target session with.' },
      channel_id: {
        type: 'string',
        description: 'A channel from consult_open: ask the same target across turns without re-addressing.',
      },
      ...addressArgs,
      soft_deadline_minutes: {
        type: 'number',
        description: 'Optional: after this many minutes, push a “still waiting” note to you. It does NOT cancel the consult.',
      },
    },
    output: JSON_OUT,
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      try {
        const caller = exec?.agent
        const { sessionId: callerId, cwd: callerCwd } = callerIdentity(caller)
        if (!callerId) return errorResult('CONSULT_FAILED', 'No caller session identity.')
        const titles = await titleOf(ctx, [callerId])
        const callerTitle = titles.get(callerId) ?? callerId.slice(0, 8)

        let channel = null
        let targetId
        let targetTitle
        if (typeof args.channel_id === 'string' && args.channel_id !== '') {
          channel = store.getChannel(args.channel_id)
          if (!channel) return errorResult('CONSULT_CHANNEL_NOT_FOUND', 'Unknown channel_id; open one with consult_open.')
          targetId = channel.targetId
          targetTitle = channel.targetTitle
          if (args.session_id || args.session_title || args.workspace) {
            return errorResult('CONSULT_CONFLICTING_TARGET', 'Pass either channel_id or a target selector, not both.')
          }
        } else {
          const resolvedTarget = await resolveTarget(args, callerId, callerCwd)
          if (!resolvedTarget.ok) {
            return errorResult(resolvedTarget.code, resolvedTarget.message, {
              candidates: resolvedTarget.candidates ?? null,
            })
          }
          targetId = resolvedTarget.targetId
          targetTitle = resolvedTarget.targetTitle
        }
        if (store.pendingForTarget(targetId)) {
          return errorResult(
            'CONSULT_TARGET_BUSY',
            'The target already has a consultation in flight; wait for its receipt or consult a different session.',
          )
        }

        const softMinutes =
          typeof args.soft_deadline_minutes === 'number' && args.soft_deadline_minutes > 0
            ? args.soft_deadline_minutes
            : null
        const threadId = randomUUID()
        const startSeq = channel?.lastSeq ?? (await readMaxSeq(targetId))
        const p = {
          threadId,
          callerId,
          callerCwd,
          callerTitle,
          targetId,
          targetTitle,
          channelId: channel?.channelId ?? null,
          question: typeof args.question === 'string' ? args.question : '',
          messageId: randomUUID(),
          startSeq,
          createdAt: new Date().toISOString(),
          settledAt: null,
          submission: null,
          reprompted: false,
          redeliveries: 0,
          softDeadlineAt: softMinutes ? Date.now() + softMinutes * 60000 : null,
          softNotified: false,
        }
        // Persist the pending record BEFORE delivery: a crash cannot erase the fact
        // that this consult exists.
        store.upsertPending(p)

        try {
          await deliverQuestion(p, false)
        } catch (e) {
          await settlePending(p, { kind: 'failed', message: `delivery failed: ${String(e?.message ?? e)}` })
          return errorResult('CONSULT_DELIVER_FAILED', `Followup failed: ${String(e?.message ?? e)}`)
        }

        return j({
          ok: true,
          thread_id: threadId,
          target_session_id: targetId,
          target_title: targetTitle,
          channel_id: channel?.channelId ?? null,
          status: 'delivered',
          usage:
            'The answer will arrive in your inbox. End this turn and wait for the reply without polling. Use consult_wait only for a requested synchronous wait (up to 60 seconds).',
        })
      } catch (e) {
        return errorResult('CONSULT_FAILED', String(e?.message ?? e))
      }
    },
  })

  register({
    name: 'consult_wait',
    description:
      'Bounded synchronous wait (≤60s) for one consult receipt. Consumes it early if it settles in the window (the inbox push is then skipped); otherwise the push will still arrive later.',
    parameters: {
      thread_id: { type: 'string', required: true, description: 'Thread id from consult_ask.' },
      timeout_seconds: { type: 'number', description: 'Max seconds to wait, capped at 60. Default 60.' },
    },
    output: JSON_OUT,
    isConcurrencySafe: () => false,
    async execute(args) {
      try {
        const threadId = safeText(args.thread_id)
        if (!threadId) return errorResult('CONSULT_FAILED', 'thread_id required.')
        const cap =
          typeof args.timeout_seconds === 'number' && args.timeout_seconds > 0
            ? Math.min(Math.round(args.timeout_seconds * 1000), WAIT_CAP_MS)
            : WAIT_CAP_MS
        const deadline = Date.now() + cap
        consumed.add(threadId)
        while (Date.now() < deadline) {
          const payload = settled.get(threadId)
          if (payload) {
            settled.delete(threadId)
            return j({ ...payload, consumed_early: true })
          }
          await sleep(250)
        }
        consumed.delete(threadId)
        return j({
          ok: false,
          code: 'CONSULT_WAIT_TIMEOUT',
          message: 'Not settled within the wait window; the receipt will still be pushed when it arrives.',
          thread_id: threadId,
        })
      } catch (e) {
        return errorResult('CONSULT_FAILED', String(e?.message ?? e))
      }
    },
  })

  register({
    name: 'consult_cancel',
    description: 'Abandon an in-flight consult. The target may still finish; its answer will be ignored.',
    parameters: {
      thread_id: { type: 'string', required: true, description: 'Thread id from consult_ask.' },
    },
    output: JSON_OUT,
    isConcurrencySafe: () => false,
    async execute(args) {
      try {
        const p = store.getPending(args.thread_id)
        if (!p) return errorResult('CONSULT_NOT_FOUND', 'Unknown thread_id.')
        if (p.settledAt) return j({ ok: false, code: 'CONSULT_ALREADY_SETTLED', message: 'This consult already settled.' })
        p.settledAt = new Date().toISOString()
        p.outcome = 'cancelled'
        store.upsertPending(p)
        settled.delete(p.threadId)
        consumed.add(p.threadId)
        return j({ ok: true, thread_id: p.threadId, status: 'cancelled' })
      } catch (e) {
        return errorResult('CONSULT_FAILED', String(e?.message ?? e))
      }
    },
  })

  register({
    name: 'consult_answer',
    description:
      'Submit the structured answer to an in-flight consultation from another session. Only the session currently being consulted can call this; the submission is persisted immediately, so a crash cannot lose it. After submitting, end the turn without further output.',
    parameters: {
      answer: { type: 'string', required: true, description: 'The direct, self-contained answer (one to three sentences).' },
      details: { type: 'string', description: 'Optional elaboration as bullet points; reference file paths instead of pasting long content.' },
      confidence: {
        type: 'string',
        required: true,
        description: 'HIGH, MEDIUM, or LOW.',
        enum: ['HIGH', 'MEDIUM', 'LOW'],
      },
      assumptions: {
        type: 'array',
        description: 'Assumptions you made; empty array when none.',
        items: { type: 'string' },
      },
      evidence: {
        type: 'array',
        description: 'Supporting evidence with provenance, each item as "claim — source (file:line / command / URL)".',
        items: { type: 'string' },
      },
      open_questions: {
        type: 'array',
        description: 'Things you could not determine and the requester may need to resolve; empty array when none.',
        items: { type: 'string' },
      },
    },
    output: JSON_OUT,
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      try {
        const self = callerIdentity(exec?.agent).sessionId
        if (!self) return errorResult('CONSULT_FAILED', 'No caller session identity.')
        const p = store.pendingForTarget(self)
        if (!p) {
          return errorResult(
            'CONSULT_NO_PENDING',
            'No consultation is currently waiting on this session. If you need to add information for a past requester, use consult_note instead.',
          )
        }
        const validated = validateStructuredSubmission(args)
        if (!validated.ok) {
          return errorResult('CONSULT_ANSWER_INVALID', `Answer contract violations: ${validated.defects.join('；')}`)
        }
        p.submission = validated.normalized
        store.upsertPending(p)
        void settlePending(p, { kind: 'answer', submission: validated.normalized, via: 'tool', contractFollowed: true, defects: [] }).catch(
          () => {},
        )
        return j({
          ok: true,
          thread_id: p.threadId,
          received: true,
          instruction: 'Answer submitted and persisted. End your turn now; do not output further content about this consult.',
        })
      } catch (e) {
        return errorResult('CONSULT_FAILED', String(e?.message ?? e))
      }
    },
  })

  register({
    name: 'consult_open',
    description:
      'Open a persistent consult channel with one target session. The returned channel_id lets consult_ask run multi-turn questions against the same target without re-addressing.',
    parameters: { ...addressArgs },
    output: JSON_OUT,
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      try {
        const caller = exec?.agent
        const { sessionId: callerId, cwd: callerCwd } = callerIdentity(caller)
        if (!callerId) return errorResult('CONSULT_FAILED', 'No caller session identity.')
        const resolvedTarget = await resolveTarget(args ?? {}, callerId, callerCwd)
        if (!resolvedTarget.ok) {
          return errorResult(resolvedTarget.code, resolvedTarget.message, {
            candidates: resolvedTarget.candidates ?? null,
          })
        }
        const channelId = randomUUID()
        store.upsertChannel({
          channelId,
          targetId: resolvedTarget.targetId,
          targetTitle: resolvedTarget.targetTitle,
          callerSessionId: callerId,
          createdAt: new Date().toISOString(),
          lastSeq: null,
        })
        return j({
          ok: true,
          channel_id: channelId,
          target_session_id: resolvedTarget.targetId,
          target_title: resolvedTarget.targetTitle,
          usage: 'Pass channel_id to consult_ask; close with consult_close.',
        })
      } catch (e) {
        return errorResult('CONSULT_FAILED', String(e?.message ?? e))
      }
    },
  })

  register({
    name: 'consult_close',
    description: 'Close one persistent consult channel previously opened with consult_open.',
    parameters: {
      channel_id: { type: 'string', required: true, description: 'Channel id returned by consult_open.' },
    },
    output: JSON_OUT,
    isConcurrencySafe: () => false,
    async execute(args) {
      try {
        const closed = store.closeChannel(args.channel_id)
        return j({ ok: closed, channel_id: args.channel_id })
      } catch (e) {
        return errorResult('CONSULT_FAILED', String(e?.message ?? e))
      }
    },
  })

  register({
    name: 'consult_note',
    description:
      'Leave a note for a session that consulted you (the caller receives it with its next consult_ask or consult_status result). Use while answering or after a consult to add corrections without waking the requester.',
    parameters: {
      text: { type: 'string', required: true, description: 'The note text.' },
      to_session_id: {
        type: 'string',
        description: 'Requester session id. Omit to deliver to the most recent session that consulted you.',
      },
    },
    output: JSON_OUT,
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      try {
        const self = callerIdentity(exec?.agent).sessionId
        if (!self) return errorResult('CONSULT_FAILED', 'No caller session identity.')
        let to = safeText(args.to_session_id)
        if (!to) {
          const channelCaller = store.channelsOf(self).at(-1)?.callerSessionId
          to = typeof channelCaller === 'string' && channelCaller !== '' ? channelCaller : store.lastCallerOf(self)
          if (!to) {
            return errorResult(
              'CONSULT_NOTE_NO_RECIPIENT',
              'No session has consulted this session yet; pass to_session_id explicitly.',
            )
          }
        }
        const note = store.addNote({
          noteId: randomUUID(),
          toCallerId: to,
          fromTargetId: self,
          text: typeof args.text === 'string' ? args.text.slice(0, 4000) : '',
          createdAt: new Date().toISOString(),
        })
        return j({ ok: true, note_id: note.noteId, to_session_id: to })
      } catch (e) {
        return errorResult('CONSULT_FAILED', String(e?.message ?? e))
      }
    },
  })

  register({
    name: 'consult_status',
    description:
      'Show open consultations (with age and recovery state), settled-but-unconsumed receipts, open channels, handoffs, and notes waiting for you (taking them).',
    parameters: {},
    output: JSON_OUT,
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      try {
        const callerId = callerIdentity(exec?.agent).sessionId
        const notes = callerId
          ? store.takeNotesFor(callerId).map((n) => ({ from_session_id: n.fromTargetId, text: n.text, at: n.createdAt }))
          : []
        const open = store.openPending().map((p) => ({
          thread_id: p.threadId,
          caller_session_id: p.callerId,
          target_session_id: p.targetId,
          question_head: typeof p.question === 'string' ? p.question.slice(0, 160) : null,
          created_at: p.createdAt,
          age_minutes: Math.round((Date.now() - Date.parse(p.createdAt)) / 60000),
          reprompted: Boolean(p.reprompted),
          redeliveries: p.redeliveries ?? 0,
        }))
        const settledList = [...settled.values()].map((p) => ({
          thread_id: p.threadId,
          ok: p.ok,
          quality: p.quality ?? null,
          target_session_id: p.target_session_id ?? null,
          answer_head: p.ok ? p.answer.slice(0, 200) : p.message,
        }))
        return j({
          ok: true,
          access: resolved.access,
          inFlight: open,
          settledUnconsumed: settledList.length > 0 ? settledList : null,
          openChannels: store.channels.map((c) => ({
            channel_id: c.channelId,
            target_session_id: c.targetId,
            target_title: c.targetTitle ?? null,
            created_at: c.createdAt,
            last_seq: c.lastSeq ?? null,
          })),
          handoffs: callerId ? store.handoffsOf(callerId).map((h) => handoffSummary(h, callerId)) : [],
          notes_for_you: notes.length > 0 ? notes : null,
          recent: store.recentRecords(20),
        })
      } catch (e) {
        return errorResult('CONSULT_FAILED', String(e?.message ?? e))
      }
    },
  })

  handoffDispose = installHandoff({
    register,
    store,
    j,
    errorResult,
    JSON_OUT,
    callerIdentity,
    resolveTarget,
    push,
    titleOf,
    ctx,
    randomUUID,
    config: resolved,
  })

  try {
    mount()
  } catch (error) {
    dispose()
    throw error
  }
  void recover().catch((error) => ctx.logger?.warn?.(`session-consult recovery failed: ${error.message}`))
  return dispose
}
