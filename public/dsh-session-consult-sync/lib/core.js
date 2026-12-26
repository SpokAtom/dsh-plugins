/**
 * dsh-session-consult-sync — pure core: framing template, answer extraction, clamp.
 * No host imports, no I/O; unit-testable as-is.
 */

/** Max characters (code points) for one answer. */
export const DEFAULT_ANSWER_MAX_CHARS = 12000
/** Max characters for the question embedded into the framing. */
export const QUESTION_MAX_CHARS = 8000
/** Hard cap for the whole framed message. */
export const FRAMING_MAX_CHARS = 20000

/** Clamp a string by Unicode code points, leaving an explicit truncation marker. */
export function clampCodePoints(text, maxChars) {
  if (typeof text !== 'string') return ''
  const chars = Array.from(text)
  if (chars.length <= maxChars) return text
  const marker = `\n\n…（内容过长，已截断，原长 ${chars.length} 字符）`
  const keep = maxChars - Array.from(marker).length
  // The marker itself would exceed the cap: hard truncate, never exceed the limit.
  if (keep <= 0) return chars.slice(0, maxChars).join('')
  return chars.slice(0, keep).join('') + marker
}

/** Concatenate only text blocks of an assistant message content array. */
export function contentToText(content) {
  if (!Array.isArray(content)) return ''
  return content
    .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('\n')
    .trim()
}

const NON_EMPTY = (text) => typeof text === 'string' && text.trim() !== ''

/** Best-effort join of a historical assistant stream; '' when unrecognized. */
export function joinStreamText(stream) {
  if (typeof stream === 'string') return stream
  if (!Array.isArray(stream)) return ''
  const parts = []
  for (const chunk of stream) {
    if (!chunk || typeof chunk !== 'object') continue
    if (chunk.type === 'text' && typeof chunk.text === 'string') parts.push(chunk.text)
    else if (chunk.type === 'text-delta' && typeof chunk.delta === 'string') parts.push(chunk.delta)
    else if (typeof chunk.text === 'string') parts.push(chunk.text)
  }
  return parts.join('')
}

const PARTIAL_REASONS = new Set(['aborted', 'error', 'interrupted', 'max-tokens', 'blocked'])

/**
 * Extract the consultation answer from session records (ascending seq).
 * records: [{ type:'event', event:{ type, seq, time, data } }]
 * Returns { answer, quality: 'final'|'partial'|'none', detail? }.
 */
export function extractAnswer(records) {
  let finalContent
  let interrupted = false
  let endReason
  const partialTexts = []
  for (const record of records ?? []) {
    const ev = record?.event ?? record
    if (!ev || typeof ev !== 'object') continue
    const d = ev.data ?? {}
    if (ev.type === 'assistant/message') {
      const text = contentToText(d?.message?.content)
      if (NON_EMPTY(text)) finalContent = d.message.content
      if (d?.interrupted === true) interrupted = true
      const streamText = joinStreamText(d?.stream)
      if (streamText !== '') partialTexts.push(streamText)
    } else if (ev.type === 'assistant/attempt') {
      const streamText = joinStreamText(d?.stream)
      if (streamText !== '') partialTexts.push(streamText)
    } else if (ev.type === 'turn/end') {
      endReason = d?.reason?.kind ?? d?.reason?.code ?? undefined
    }
  }
  if (finalContent !== undefined) {
    const answer = contentToText(finalContent)
    const bad = interrupted || (endReason !== undefined && PARTIAL_REASONS.has(endReason))
    return {
      answer: clampCodePoints(answer, DEFAULT_ANSWER_MAX_CHARS),
      quality: bad ? 'partial' : 'final',
      detail: bad ? `interrupted=${interrupted} endReason=${String(endReason)}` : undefined,
    }
  }
  const joined = partialTexts.join('\n').trim()
  if (joined !== '') {
    return {
      answer: clampCodePoints(joined, DEFAULT_ANSWER_MAX_CHARS),
      quality: 'partial',
      detail: 'no committed assistant message; recovered from stream',
    }
  }
  return { answer: '', quality: 'none', detail: endReason ? `turn end reason: ${String(endReason)}` : 'no assistant output' }
}

/**
 * Build the framed ask message content and its inbox message.
 * Returns { message } — message carries a caller-supplied id (defensive), typed source, relay form.
 */
export function buildAskMessage({ fromTitle, fromCwd, question, timeoutSeconds, messageId, contractBlock }) {
  const q = clampCodePoints(typeof question === 'string' ? question.trim() : '', QUESTION_MAX_CHARS)
  const timeoutSecondsSafe = Math.max(5, Math.round(timeoutSeconds ?? 600))
  const text = clampCodePoints(
    [
      '【会话间咨询】你正在被另一个会话咨询。这是一条同步请求：发起方正在等待你的本次回答，回答会被原样带回给它。',
      '',
      `- 提问方会话：${fromTitle ?? '未知会话'}`,
      `- 工作目录：${fromCwd ?? '未知'}（若与你的目录不同，它提到的相对路径按它的目录理解；读文件请用绝对路径）`,
      `- 超时：发起方最多等待 ${timeoutSecondsSafe} 秒。请尽快给出结论；需要少量读文件/跑命令核实可以直接做，但不要开启长任务或大范围重构。`,
      '',
      '## 问题',
      q,
      '',
      '## 回答要求',
      '1. 你看不到提问方的对话记录。信息不足时不要反问（反问会让对方空等一轮），基于已有信息直接给判断，并明确写出你的假设。',
      '2. 直接输出答案本身，不要写"好的我来看看"之类前言，也不要写"希望有帮助"之类结语。',
      '3. 给出可执行的步骤/结论；如果认为提问方的思路根本错了，直接说明并给出替代方案。',
      contractBlock ?? '',
    ].join('\n'),
    FRAMING_MAX_CHARS,
  )
  return {
    message: {
      id: messageId,
      role: 'user',
      content: [{ type: 'text', text }],
      source: { kind: 'session-consult', form: 'relay' },
    },
  }
}
