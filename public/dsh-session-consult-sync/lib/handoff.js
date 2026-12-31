/**
 * dsh-session-consult-sync — handoff business mode.
 *
 * A task-transfer lifecycle layered on top of the same transport, contract and
 * push machinery as consult: async delivery, typed relay sources, persisted
 * state, and hard convergence budgets (negotiation rounds, revision rounds).
 *
 * States: proposed → (question ⇄ negotiating | accept → accepted | reject → rejected)
 *         accepted → (progress → executing | deliver → delivered | blocked → blocked)
 *         executing ⇄ progress, → deliver → delivered, → blocked
 *         delivered → (accept → verified | request_changes → changes_requested | cancel)
 *         changes_requested → (deliver → delivered | blocked | cancel)
 *         any non-terminal → cancel → cancelled
 *
 * Tools (4): handoff_start, handoff_reply, handoff_verify, handoff_status.
 */


export const HANDOFF_TOOLS = ['handoff_start', 'handoff_reply', 'handoff_verify', 'handoff_status']

export const STATES = [
  'proposed', 'negotiating', 'accepted', 'executing', 'delivered',
  'changes_requested', 'verified', 'rejected', 'blocked', 'cancelled',
]

/** Terminal states. */
export const TERMINAL = new Set(['verified', 'rejected', 'cancelled'])

/** Transition table: state + action + role -> next state. */
const TRANSITIONS = {
  proposed: {
    target: { question: 'negotiating', accept: 'accepted', reject: 'rejected' },
    requester: { cancel: 'cancelled' },
  },
  negotiating: {
    target: { question: 'negotiating', accept: 'accepted', reject: 'rejected' },
    requester: { cancel: 'cancelled' },
  },
  accepted: {
    target: { progress: 'executing', deliver: 'delivered', blocked: 'blocked' },
    requester: { cancel: 'cancelled' },
  },
  executing: {
    target: { progress: 'executing', deliver: 'delivered', blocked: 'blocked' },
    requester: { cancel: 'cancelled' },
  },
  blocked: {
    target: { progress: 'executing', deliver: 'delivered' },
    requester: { cancel: 'cancelled' },
  },
  delivered: {
    requester: { accept: 'verified', request_changes: 'changes_requested', cancel: 'cancelled' },
  },
  changes_requested: {
    target: { deliver: 'delivered', blocked: 'blocked' },
    requester: { cancel: 'cancelled' },
  },
  verified: {},
  rejected: {},
  cancelled: {},
}

/** Resolve one transition; returns { ok, nextState } or an error code. */
export function transition(state, role, action) {
  if (TERMINAL.has(state)) return { ok: false, code: 'HANDOFF_TERMINAL', message: `Handoff is already ${state}.` }
  const byRole = TRANSITIONS[state]?.[role]
  if (!byRole) return { ok: false, code: 'HANDOFF_WRONG_ROLE', message: `Role ${role} cannot act in state ${state}.` }
  const nextState = byRole[action]
  if (!nextState) {
    return { ok: false, code: 'HANDOFF_ILLEGAL_TRANSITION', message: `Action ${action} is not allowed from ${state}.` }
  }
  return { ok: true, nextState }
}

/** Render the task brief the target receives when a handoff starts. */
export function renderBrief(h) {
  const list = (title, items) =>
    Array.isArray(items) && items.length > 0 ? `${title}:\n${items.map((x) => `- ${x}`).join('\n')}` : null
  return [
    '【任务交接】你被另一个会话交接了一项任务。请通过 handoff_reply 工具表态和推进，不要用普通文本回复代替协议动作。',
    '',
    `- handoff_id：${h.handoffId}`,
    `- 任务：${h.title}`,
    `- 发起方会话：${h.callerTitle ?? h.callerId}`,
    `- 工作目录：${h.callerCwd ?? '未知'}（相对路径按发起方目录理解；读文件用绝对路径）`,
    '',
    '## 目标',
    h.goal,
    '',
    `## 交付物\n${h.deliverable}`,
    list('## 验收标准', h.acceptance),
    list('## 约束', h.constraints),
    list('## 参考资料', h.contextRefs),
    '',
    '## 交接协议（必须遵守）',
    `1. 先表态：handoff_reply(action="accept") 接受，或 action="question" 提出必要澄清（最多 ${h.maxNegotiationRounds} 轮，说完就没了），或 action="reject" 拒绝并给理由。`,
    '2. 接受后执行任务；执行中可用 action="progress" 汇报进展，遇到无法克服的阻塞用 action="blocked" 说明卡点。',
    '3. 完成后必须调用 handoff_reply(action="deliver")，附 artifacts（交付文件路径）、evidence（验证命令及结果）、message（对照验收标准的逐条自检结论）。',
    '4. 不要把普通文本当交付；发起方只认 handoff_reply 的结构化动作。',
  ].filter(Boolean).join('\n')
}

/** Render one protocol reply as the notice pushed to the counterpart. */
export function renderReplyNotice(h, reply) {
  const lines = [
    `【交接进展】handoff ${h.handoffId}（${h.title}）：${reply.role === 'target' ? '目标会话' : '发起方'}执行了 ${reply.action}，状态 ${reply.fromState} → ${reply.toState}。`,
  ]
  if (reply.message) lines.push('', reply.message)
  if (Array.isArray(reply.questions) && reply.questions.length > 0) {
    lines.push('', '待澄清问题：', ...reply.questions.map((q) => `- ${q}`))
  }
  if (Array.isArray(reply.artifacts) && reply.artifacts.length > 0) {
    lines.push('', '交付物：', ...reply.artifacts.map((a) => `- ${a}`))
  }
  if (Array.isArray(reply.evidence) && reply.evidence.length > 0) {
    lines.push('', '证据：', ...reply.evidence.map((e) => `- ${e}`))
  }
  return lines.join('\n')
}

/** Compact handoff view for lists and the unified status tool. */
export function handoffSummary(h, sessionId) {
  return {
    handoff_id: h.handoffId,
    title: h.title,
    state: h.state,
    role: sessionId === h.callerId ? 'requester' : 'target',
    target_session_id: h.targetId,
    negotiation_rounds_used: h.negotiationRounds ?? 0,
    revision_rounds_used: h.revisionRounds ?? 0,
    nudges: h.nudgeCount ?? 0,
    created_at: h.createdAt,
    updated_at: h.updatedAt,
    last_action: h.lastAction ?? null,
  }
}

/**
 * Install the handoff business mode.
 * deps: { register, store, j, errorResult, JSON_OUT, callerIdentity, resolveTarget, push, titleOf, ctx, config, randomUUID }
 */
export function installHandoff(deps) {
  const { register, store, j, errorResult, JSON_OUT, callerIdentity, resolveTarget, push, ctx } = deps
  const cfg = deps.config ?? {}
  const nudgeMs = typeof cfg.handoffNudgeMs === 'number' && cfg.handoffNudgeMs >= 5000 ? cfg.handoffNudgeMs : 1800000
  const maxNudges = typeof cfg.handoffMaxNudges === 'number' && cfg.handoffMaxNudges >= 0 ? cfg.handoffMaxNudges : 3
  const DEDUP_MS = 2000

  // Coalesce consecutive notices per recipient so a burst of state changes pushes once.
  const pendingByRecipient = new Map()
  const flushTimers = new Map()
  const flush = async (recipient) => {
    flushTimers.delete(recipient)
    const m = pendingByRecipient.get(recipient)
    if (!m || m.size === 0) return
    pendingByRecipient.delete(recipient)
    const texts = [...m.values()]
    await push(recipient, texts.join('\n\n---\n\n'), 'session-handoff')
  }
  const enqueueNotice = (recipient, handoffId, text, immediate) => {
    let m = pendingByRecipient.get(recipient)
    if (!m) {
      m = new Map()
      pendingByRecipient.set(recipient, m)
    }
    m.set(handoffId, text)
    if (immediate) {
      const t = flushTimers.get(recipient)
      if (t) clearTimeout(t)
      void flush(recipient)
      return
    }
    if (flushTimers.has(recipient)) return
    const timer = setTimeout(() => void flush(recipient), DEDUP_MS)
    timer.unref?.()
    flushTimers.set(recipient, timer)
  }

  // Reminder sweep: a handoff stuck in a non-terminal state nudges the party expected to act.
  const sweep = () => {
    const now = Date.now()
    for (const h of store.handoffs) {
      if (TERMINAL.has(h.state)) continue
      if ((h.nudgeCount ?? 0) >= maxNudges) continue
      const since = Date.parse(h.updatedAt ?? h.createdAt)
      if (!Number.isFinite(since) || now - since < nudgeMs) continue
      const minutes = Math.round((now - since) / 60000)
      const expected = h.state === 'delivered' ? '发起方验收' : '目标会话推进'
      const recipient = h.state === 'delivered' ? h.callerId : h.targetId
      const lastAction = h.lastAction ?? '无'
      enqueueNotice(
        recipient,
        h.handoffId,
        `【交接提醒】handoff ${h.handoffId}（${h.title}）停留在 ${h.state} 已 ${minutes} 分钟，待办：${expected}。上次动作：${lastAction}。`,
        false,
      )
      h.nudgeCount = (h.nudgeCount ?? 0) + 1
      h.lastNudgeAt = new Date().toISOString()
      store.upsertHandoff(h)
    }
  }
  const sweepTimer = setInterval(sweep, Math.min(60000, Math.max(5000, Math.floor(nudgeMs / 2))))
  sweepTimer.unref?.()

  const disposer = () => {
    clearInterval(sweepTimer)
    for (const t of flushTimers.values()) clearTimeout(t)
    flushTimers.clear()
    pendingByRecipient.clear()
  }

  const resolveConfig = () => ({
    maxNegotiationRounds: 3,
    maxRevisionRounds: 1,
  })

  const roleOf = (h, sessionId) => {
    if (sessionId === h.callerId) return 'requester'
    if (sessionId === h.targetId) return 'target'
    return null
  }

  const view = (h) => ({
    handoff_id: h.handoffId,
    title: h.title,
    state: h.state,
    caller_session_id: h.callerId,
    target_session_id: h.targetId,
    negotiation_rounds_used: h.negotiationRounds ?? 0,
    negotiation_rounds_left: Math.max(0, (h.maxNegotiationRounds ?? 3) - (h.negotiationRounds ?? 0)),
    revision_rounds_used: h.revisionRounds ?? 0,
    created_at: h.createdAt,
    updated_at: h.updatedAt,
    last_action: h.lastAction ?? null,
    deliverable: h.deliverable,
    acceptance: h.acceptance,
    artifacts: h.artifacts ?? null,
    self_check: h.selfCheck ?? null,
  })

  /** Apply one validated protocol action and push the notice to the counterpart. */
  const applyAction = async (h, role, action, args) => {
    const t = transition(h.state, role, action)
    if (!t.ok) return errorResult(t.code, t.message)

    // Budget enforcement before mutation.
    if (role === 'target' && action === 'question') {
      const used = h.negotiationRounds ?? 0
      const max = h.maxNegotiationRounds ?? 3
      if (used >= max) {
        return errorResult(
          'HANDOFF_NEGOTIATION_EXHAUSTED',
          `Negotiation budget exhausted (${used}/${max}); you must accept or reject now.`,
        )
      }
    }
    if (role === 'requester' && action === 'request_changes') {
      const used = h.revisionRounds ?? 0
      if (used >= (h.maxRevisionRounds ?? 1)) {
        return errorResult(
          'HANDOFF_REVISIONS_EXHAUSTED',
          'Revision budget exhausted; accept the delivery or cancel the handoff.',
        )
      }
    }

    const fromState = h.state
    h.state = t.nextState
    h.updatedAt = new Date().toISOString()
    h.lastAction = action
    if (role === 'target' && action === 'question') h.negotiationRounds = (h.negotiationRounds ?? 0) + 1
    if (role === 'requester' && action === 'request_changes') h.revisionRounds = (h.revisionRounds ?? 0) + 1
    if (role === 'target' && action === 'deliver') {
      h.artifacts = Array.isArray(args.artifacts) ? args.artifacts : []
      h.selfCheck = typeof args.message === 'string' ? args.message : null
      h.evidence = Array.isArray(args.evidence) ? args.evidence : []
    }

    const reply = {
      role,
      action,
      fromState,
      toState: h.state,
      message: typeof args.message === 'string' ? args.message : null,
      questions: Array.isArray(args.questions) ? args.questions : [],
      artifacts: Array.isArray(args.artifacts) ? args.artifacts : [],
      evidence: Array.isArray(args.evidence) ? args.evidence : [],
      at: h.updatedAt,
    }
    h.history = Array.isArray(h.history) ? h.history : []
    h.history.push(reply)
    if (h.history.length > 50) h.history = h.history.slice(-50)
    store.upsertHandoff(h)

    const counterpart = role === 'requester' ? h.targetId : h.callerId
    const notice = renderReplyNotice(h, reply)
    // Only pure progress may be coalesced. Any action that hands control back to
    // the counterpart (question/deliver/blocked/accept/request_changes/cancel)
    // must reach it immediately — dedup must never swallow an actionable notice.
    const immediate = reply.action !== 'progress' || TERMINAL.has(h.state)
    enqueueNotice(counterpart, h.handoffId, notice, immediate)
    return j({ ok: true, ...view(h), pushed_to: counterpart })
  }

  register({
    name: 'handoff_start',
    description:
      'Hand a task off to another session with a lifecycle: it negotiates (bounded), accepts, executes, and delivers artifacts for your verification. Use this instead of consult_ask when the goal is task transfer with a definition of done.',
    parameters: {
      title: { type: 'string', required: true, description: 'Short task title.' },
      goal: { type: 'string', required: true, description: 'Preserve the original task, its inputs and constraints. Do not replace it with a predicted answer.' },
      deliverable: { type: 'string', required: true, description: 'What must be produced (files, report, code, etc.).' },
      acceptance: {
        type: 'array',
        description: 'Acceptance criteria, one per item; the target must self-check against these on delivery.',
        items: { type: 'string' },
      },
      context_refs: {
        type: 'array',
        description: 'Reference materials: absolute file paths, URLs, or session ids.',
        items: { type: 'string' },
      },
      constraints: {
        type: 'array',
        description: 'Constraints (scope, style, limits).',
        items: { type: 'string' },
      },
      target_session_id: { type: 'string', description: 'Exact target session id (preferred).' },
      target_session_title: { type: 'string', description: 'Case-insensitive substring of the target session title.' },
      workspace: { type: 'string', description: 'Exact working-directory filter for fuzzy matching.' },
    },
    output: JSON_OUT,
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      try {
        const { sessionId: callerId, cwd: callerCwd } = callerIdentity(exec?.agent)
        if (!callerId) return errorResult('HANDOFF_FAILED', 'No caller session identity.')
        const resolvedTarget = await resolveTarget(
          {
            session_id: args.target_session_id,
            session_title: args.target_session_title,
            workspace: args.workspace,
          },
          callerId,
          callerCwd,
        )
        if (!resolvedTarget.ok) {
          return errorResult(resolvedTarget.code, resolvedTarget.message, {
            candidates: resolvedTarget.candidates ?? null,
          })
        }
        const cfg = resolveConfig()
        const titles = await deps.titleOf(ctx, [callerId])
        const callerTitle = titles.get(callerId) ?? callerId.slice(0, 8)
        const h = {
          handoffId: deps.randomUUID(),
          title: String(args.title),
          goal: String(args.goal),
          deliverable: String(args.deliverable),
          acceptance: Array.isArray(args.acceptance) ? args.acceptance : [],
          contextRefs: Array.isArray(args.context_refs) ? args.context_refs : [],
          constraints: Array.isArray(args.constraints) ? args.constraints : [],
          callerId,
          callerCwd,
          callerTitle,
          targetId: resolvedTarget.targetId,
          targetTitle: resolvedTarget.targetTitle,
          state: 'proposed',
          maxNegotiationRounds: cfg.maxNegotiationRounds,
          maxRevisionRounds: cfg.maxRevisionRounds,
          negotiationRounds: 0,
          revisionRounds: 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          history: [],
        }
        store.upsertHandoff(h)
        const pushResult = await push(h.targetId, renderBrief(h), 'session-handoff')
        return j({
          ok: true,
          ...view(h),
          delivered: pushResult === 'pushed',
          push_result: pushResult,
          usage: pushResult === 'pushed'
            ? 'The target was notified. End this turn and wait for delivery in your inbox. Do not poll or send a second request. Check the result against the original task before calling handoff_verify.'
            : 'The handoff was recorded but delivery is unconfirmed. Check handoff_status before retrying.',
        })
      } catch (e) {
        return errorResult('HANDOFF_FAILED', String(e?.message ?? e))
      }
    },
  })

  register({
    name: 'handoff_reply',
    description:
      'Act on a handed-off task: accept, ask a bounded clarifying question, reject, report progress, report a blocker, or deliver the finished work with artifacts and a self-check. Only the session that received the handoff can call this.',
    parameters: {
      handoff_id: { type: 'string', required: true, description: 'Handoff id from the task brief.' },
      action: {
        type: 'string',
        required: true,
        description: 'accept | question | reject | progress | deliver | blocked',
        enum: ['accept', 'question', 'reject', 'progress', 'deliver', 'blocked'],
      },
      message: { type: 'string', description: 'Reason, self-check against acceptance criteria, or blocker description.' },
      questions: {
        type: 'array',
        description: 'Clarifying questions (action=question). Each must state what would make you accept.',
        items: { type: 'string' },
      },
      artifacts: {
        type: 'array',
        description: 'Delivered artifacts as absolute paths or references (action=deliver).',
        items: { type: 'string' },
      },
      evidence: {
        type: 'array',
        description: 'Verification evidence: commands run and their results (action=deliver).',
        items: { type: 'string' },
      },
    },
    output: JSON_OUT,
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      try {
        const { sessionId: selfId } = callerIdentity(exec?.agent)
        if (!selfId) return errorResult('HANDOFF_FAILED', 'No caller session identity.')
        const h = store.getHandoff(args.handoff_id)
        if (!h) return errorResult('HANDOFF_NOT_FOUND', 'Unknown handoff_id.')
        if (roleOf(h, selfId) !== 'target') {
          return errorResult('HANDOFF_WRONG_ROLE', 'Only the session that received this handoff can use handoff_reply.')
        }
        return await applyAction(h, 'target', args.action, args)
      } catch (e) {
        return errorResult('HANDOFF_FAILED', String(e?.message ?? e))
      }
    },
  })

  register({
    name: 'handoff_verify',
    description:
      'Verify a delivered handoff: accept it (verified), request bounded changes, or cancel. Only the session that started the handoff can call this.',
    parameters: {
      handoff_id: { type: 'string', required: true, description: 'Handoff id.' },
      action: {
        type: 'string',
        required: true,
        description: 'accept | request_changes | cancel',
        enum: ['accept', 'request_changes', 'cancel'],
      },
      message: { type: 'string', description: 'Acceptance note, change requests, or cancellation reason.' },
    },
    output: JSON_OUT,
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      try {
        const { sessionId: selfId } = callerIdentity(exec?.agent)
        if (!selfId) return errorResult('HANDOFF_FAILED', 'No caller session identity.')
        const h = store.getHandoff(args.handoff_id)
        if (!h) return errorResult('HANDOFF_NOT_FOUND', 'Unknown handoff_id.')
        if (roleOf(h, selfId) !== 'requester') {
          return errorResult('HANDOFF_WRONG_ROLE', 'Only the session that started this handoff can use handoff_verify.')
        }
        return await applyAction(h, 'requester', args.action, args)
      } catch (e) {
        return errorResult('HANDOFF_FAILED', String(e?.message ?? e))
      }
    },
  })

  register({
    name: 'handoff_status',
    description: 'Show one handoff in detail, or list the handoffs this session participates in.',
    parameters: {
      handoff_id: { type: 'string', description: 'Omit to list every handoff this session participates in.' },
    },
    output: JSON_OUT,
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      try {
        const { sessionId: selfId } = callerIdentity(exec?.agent)
        if (!selfId) return errorResult('HANDOFF_FAILED', 'No caller session identity.')
        if (args.handoff_id) {
          const h = store.getHandoff(args.handoff_id)
          if (!h) return errorResult('HANDOFF_NOT_FOUND', 'Unknown handoff_id.')
          if (!roleOf(h, selfId)) return errorResult('HANDOFF_WRONG_ROLE', 'Not a participant of this handoff.')
          return j({ ok: true, ...view(h), history: h.history ?? [] })
        }
        const mine = store.handoffsOf(selfId).map((h) => ({
          ...view(h),
          role: roleOf(h, selfId),
        }))
        return j({ ok: true, count: mine.length, handoffs: mine })
      } catch (e) {
        return errorResult('HANDOFF_FAILED', String(e?.message ?? e))
      }
    },
  })

  return disposer
}
