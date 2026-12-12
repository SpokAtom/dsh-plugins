/**
 * dsh-session-consult-sync — answer contract: schema, framing block, parsing, validation.
 *
 * Design (docs/design-topdown.md §15b): two delivery paths with one schema.
 *  - Preferred: consult_answer tool submission (structured, schema-validated,
 *    gated to the in-flight consult target).
 *  - Fallback: line-based text contract with machine-parsed sentinels
 *    (ANSWER/DETAILS/EVIDENCE/ASSUMPTIONS/CONFIDENCE/ANSWER_END).
 * No length-based control; completeness and structure carry the contract.
 */

export const CONFIDENCE_VALUES = ['HIGH', 'MEDIUM', 'LOW']

/** Absolute runaway protection, applied after extraction; never advertised in framing. */
export const RUNAWAY_MAX_CHARS = 100000

/** The callee-side tool name the framing prefers. */
export const ANSWER_TOOL = 'consult_answer'

/** Fallback text contract block appended to the ask framing. */
export const CONTRACT_BLOCK = [
  '',
  '## 回答格式（系统按此解析，必须遵守）',
  '',
  '优先：如果你能看到 consult_answer 工具，请直接调用它提交结构化回答，然后结束本轮，不要再输出其他内容。',
  '',
  '兜底（看不到该工具时）：在本轮最后一条回复中严格按以下逐行格式输出：',
  'ANSWER: <对问题的直接回答，一到三句，必须自足>',
  'DETAILS: <分点细节；引用长内容时写文件路径，不要粘贴全文；无则写 NONE>',
  'EVIDENCE: <支撑回答的证据及来源（文件:行号 / 命令及关键输出 / URL）；无则写 NONE>',
  'ASSUMPTIONS: <你做出的假设；无则写 NONE>',
  'CONFIDENCE: HIGH 或 MEDIUM 或 LOW',
  'ANSWER_END',
  '',
  '要求：回答必须自足（发起方看不到你的对话记录，也不会反问你）；信息不足时基于已有信息给出判断并写明假设，不要反问；不要开启长任务。',
].join('\n')

const NONE_RE = /^(none|n\/a|无|暂无|没有)$/i
const isNone = (value) => typeof value === 'string' && (value.trim() === '' || NONE_RE.test(value.trim()))

/** Parse the fallback text contract out of a free-text reply. */
export function parseTextContract(text) {
  const result = {
    hasEnd: false,
    fields: { answer: null, details: null, evidence: null, assumptions: null, confidence: null },
    defects: [],
  }
  if (typeof text !== 'string' || text.trim() === '') return result
  if (!/\bANSWER_END\b/.test(text)) {
    result.defects.push('missing ANSWER_END')
    return result
  }
  result.hasEnd = true
  const section = (name) => {
    const m = text.match(new RegExp(`^${name}:\\s*(.*)$`, 'im'))
    return m ? m[1].trim() : null
  }
  // Multi-line sections: everything between "NAME:" and the next known section key or ANSWER_END.
  const keys = ['ANSWER', 'DETAILS', 'EVIDENCE', 'ASSUMPTIONS', 'CONFIDENCE', 'ANSWER_END']
  const sectionBlock = (name) => {
    const startRe = new RegExp(`^${name}:`, 'im')
    const start = text.search(startRe)
    if (start < 0) return null
    const rest = text.slice(start + name.length + 1)
    let end = rest.length
    for (const k of keys) {
      if (k === name) continue
      const idx = rest.search(new RegExp(`^${k}:`, 'm'))
      if (idx >= 0) end = Math.min(end, idx)
    }
    const value = rest.slice(0, end).trim()
    const first = value.split('\n')[0]?.trim() ?? ''
    return { first, full: value }
  }
  const answer = sectionBlock('ANSWER')
  const details = sectionBlock('DETAILS')
  const evidence = sectionBlock('EVIDENCE')
  const assumptions = sectionBlock('ASSUMPTIONS')
  const confidence = section('CONFIDENCE')
  result.fields.answer = answer?.first ?? null
  result.fields.details = details && !isNone(details.full) ? details.full : null
  result.fields.evidence = evidence && !isNone(evidence.full) ? evidence.full : null
  result.fields.assumptions = assumptions && !isNone(assumptions.full) ? assumptions.full : null
  result.fields.confidence = confidence && CONFIDENCE_VALUES.includes(confidence.toUpperCase()) ? confidence.toUpperCase() : null
  if (!result.fields.answer) result.defects.push('missing ANSWER')
  if (!result.fields.confidence) result.defects.push('missing or invalid CONFIDENCE')
  return result
}

/** Validate and normalize a structured consult_answer submission. */
export function validateStructuredSubmission(input) {
  const defects = []
  const answer = typeof input?.answer === 'string' ? input.answer.trim() : ''
  if (answer === '') defects.push('missing answer')
  const confidence = typeof input?.confidence === 'string' ? input.confidence.toUpperCase() : null
  if (!CONFIDENCE_VALUES.includes(confidence)) defects.push('missing or invalid confidence')
  const list = (v) => {
    // Models sometimes stringify arrays ("[\"a\",\"b\"]"); unwrap once defensively.
    if (typeof v === 'string' && v.trim().startsWith('[')) {
      try {
        const parsed = JSON.parse(v)
        if (Array.isArray(parsed)) v = parsed
      } catch { /* keep as string below */ }
    }
    return Array.isArray(v)
      ? v
          .flatMap((x) => {
            if (typeof x !== 'string') return []
            const t = x.trim()
            if (t.startsWith('[')) {
              try {
                const inner = JSON.parse(t)
                if (Array.isArray(inner)) return inner.filter((y) => typeof y === 'string')
              } catch { /* plain string */ }
            }
            return [t]
          })
          .filter((x) => x !== '' && !NONE_RE.test(x))
      : typeof v === 'string' && v.trim() !== '' && !NONE_RE.test(v)
        ? [v.trim()]
        : []
  }
  return {
    ok: defects.length === 0,
    defects,
    normalized: {
      answer,
      details: typeof input?.details === 'string' && input.details.trim() !== '' ? input.details.trim() : null,
      evidence: list(input?.evidence),
      assumptions: list(input?.assumptions),
      openQuestions: list(input?.open_questions),
      confidence,
    },
  }
}

/** One bounded reprompt message naming exactly what was missing. */
export function buildReprompt(defects) {
  const list = defects.length > 0 ? defects.join('；') : '缺少回答'
  return [
    '你上一轮的回答不符合回答契约，发起方仍在等待。',
    `缺失项：${list}。`,
    '请立即只补发缺失部分：若能看到 consult_answer 工具则调用它提交；否则按 ANSWER:/DETAILS:/EVIDENCE:/ASSUMPTIONS:/CONFIDENCE:/ANSWER_END 逐行格式只输出补发内容。不要再做其他工作。',
  ].join('\n')
}

/** Trim runaway output after extraction; never part of the framing contract. */
export function runawayClamp(text, maxChars = RUNAWAY_MAX_CHARS) {
  if (typeof text !== 'string') return ''
  return Array.from(text).length > maxChars ? Array.from(text).slice(0, maxChars).join('') : text
}
