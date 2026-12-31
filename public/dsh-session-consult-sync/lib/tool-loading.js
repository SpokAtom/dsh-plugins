/** Per-session visibility for the host's native tool registry. */
import { TERMINAL } from './handoff.js'
import { objectSchema } from './schema.js'

const LOADER = 'load_session_tools'
const INSTRUCTIONS = {
  consult: 'Ask with consult_ask. For an ID or session handle use session_id, even for a non-UUID. Use session_title only for an actual title. For work requiring delivery and verification load handoff instead.',
  handoff: 'For a question or advice, switch to consult. For a task requiring acceptance use handoff_start. Pass a session ID or handle as target_session_id. Copy the original task, quoted inputs and constraints into goal. Wait for delivery, then use handoff_verify.',
  status: 'Inspect existing consultations with consult_status or transfers with handoff_status. To start work load consult or handoff.',
}
const MODES = Object.keys(INSTRUCTIONS)

export function createSessionTools(ctx, strategy, store, settled, output) {
  const definitions = new Map()
  const requested = new WeakMap()

  function register(tool) {
    if (definitions.has(tool.name)) throw new Error(`Duplicate session tool: ${tool.name}`)
    definitions.set(tool.name, { ...tool, parameters: objectSchema(tool.parameters, tool.name) })
  }

  // Read the ledger at lookup time. It is committed before delivery, including
  // when a reply wakes a session for which no Agent was previously running.
  function visible(session) {
    const id = session?.header?.id ?? session?.id
    const names = new Set()
    if (strategy === 'on-demand') names.add(LOADER)
    if (!id) return names

    const modes = requested.get(session)
    if (modes?.has('consult')) {
      names.add('consult_ask')
      names.add('consult_open')
      if (store.lastCallerOf(id)) names.add('consult_note')
      for (const receipt of settled.values()) {
        if (receipt.callerSessionId === id) {
          names.add('consult_wait')
          break
        }
      }
    }
    if (modes?.has('handoff')) names.add('handoff_start')
    if (modes?.has('status')) {
      names.add('consult_status')
      names.add('handoff_status')
    }
    for (const p of store.pending) {
      if (p.settledAt) continue
      if (p.targetId === id) {
        names.add('consult_answer')
        if (strategy !== 'passive') names.add('consult_note')
      }
      if (p.callerId === id) {
        names.add('consult_wait')
        names.add('consult_cancel')
        names.add('consult_status')
      }
    }
    if (store.channels.some(channel => channel.callerSessionId === id)) {
      if (strategy !== 'passive') names.add('consult_ask')
      names.add('consult_close')
    }
    for (const h of store.handoffs) {
      if ((h.callerId !== id && h.targetId !== id) || TERMINAL.has(h.state)) continue
      names.add('handoff_status')
      // Requesters can cancel before delivery as well as verify after it.
      if (h.callerId === id) names.add('handoff_verify')
      if (h.targetId === id && h.state !== 'delivered') names.add('handoff_reply')
    }
    return names
  }

  if (strategy === 'on-demand') {
    register({
      name: LOADER,
      description: 'Contact another session. Use consult to ask for an answer, handoff only to assign work for delivery and acceptance, status to check progress.',
      parameters: { mode: { type: 'string', required: true, enum: MODES } },
      output,
      isConcurrencySafe: () => false,
      async execute({ mode }, { agent }) {
        const session = agent?.session
        if (!session || !MODES.includes(mode)) throw new Error('Select consult, handoff or status in an active session.')
        const modes = requested.get(session) ?? new Set()
        modes.add(mode)
        requested.set(session, modes)
        return JSON.stringify({ loaded: [...visible(session)].filter(name => name !== LOADER), usage: INSTRUCTIONS[mode] })
      },
    })
  }

  function mount() {
    const all = [...definitions.values()]
    if (strategy === 'eager') {
      for (const tool of all) ctx.tools.register(tool)
      return
    }
    // Unscoped lookups enumerate the inventory for host conflict checks and
    // allow/deny lists. Only a scoped lookup determines a model's tool set.
    ctx.tools.include({
      get(name, scope) {
        const tool = definitions.get(name)
        if (tool && (scope === undefined || visible(scope.session).has(name))) return tool
      },
      getAll(scope) {
        if (scope === undefined) return all
        const names = visible(scope.session)
        return all.filter(tool => names.has(tool.name))
      },
    })
  }

  return { register, mount, endTurn: session => requested.delete(session) }
}
