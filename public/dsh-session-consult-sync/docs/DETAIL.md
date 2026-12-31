# Session consult

## Tool availability

An idle agent sees only `load_session_tools` by default. Choose `consult` to ask another session a question or open a channel, `handoff` to assign work requiring verification, or `status` to inspect existing work. Only an explicit business call sends a message. Temporary selections expire at turn end. Outstanding requests and open channels remain available by role across turns and recover from the ledger.

The profile row `session-consult` accepts `toolLoading: on-demand` (default), `eager` (all twelve original tools), or `passive` (incoming and outstanding work only). Scoped modes require a host supporting `tools.include()`.

## What it does

- `consult_ask` returns a receipt. The target can submit a structured answer with `consult_answer`. The caller receives a relay when the answer arrives. Use `consult_wait` for a bounded wait or `consult_cancel` to abandon the consultation.
- `consult_open` creates a persistent channel. Use `channel_id` with `consult_ask` until `consult_close`.
- `consult_note` leaves a note for a requester. `consult_status` retrieves notes and lists recent consultations and open channels.
- `handoff_start` delivers a brief. The recipient uses `handoff_reply` to accept and deliver. The requester checks the work with `handoff_verify`. Both parties can check `handoff_status`.

## Addressing

For handoffs use `target_session_id` or `target_session_title`. For consultations give `session_id` for an exact hit, or narrow by `session_title` (case-insensitive
substring of the session title) and `workspace` (exact working directory). Ambiguous
matches return candidate ids instead of guessing. A session cannot consult itself,
and a target with an outstanding incoming question cannot accept another until it settles.

## Access modes (plugin config)

- `workspace` (default): the target must share the caller's working directory.
- `allowlist`: only session ids listed in `allowlist` are consultable.
- `all`: any session may be consulted.

## Answer contract

The consulted session answers through a two-layer contract, and the reply is
returned as structured fields (answer, details, evidence, assumptions,
confidence) with a quality marker:

- `final-tool`: submitted through the consult_answer tool (schema-validated).
- `final-text`: the fallback line contract (ANSWER/DETAILS/EVIDENCE/ASSUMPTIONS/
  CONFIDENCE/ANSWER_END) parsed completely.
- `accepted`: free text accepted with `contract_followed: false`.
- `none` for an unavailable target or missing answer.

When the reply misses the contract, the requester reprompts once, naming exactly
what was missing (disable with `strictContract: false` in the plugin config).

## Waiting

A single `consult_wait` is capped at 60 seconds. A timeout leaves the consultation pending. The optional `soft_deadline_minutes` sends a reminder without cancelling delivery.

## Tool schemas (wire contract)

A tool's `parameters` is sent to the model provider as-is; it must be a JSON
Schema **document** (`{ type: 'object', properties, required }`), never the bare
`{ name: { type, required: true } }` property map. The map only survives because
unrecognised keys are ignored as annotations — until a property name collides
with a schema keyword. `title` does: on 2026-11-30 `handoff_start(title, …)`
produced `400 Invalid schema for function 'handoff_start': at '/title' … is not of
type "string"`, which fails the **whole request**, so every session carrying the
tool list stopped dead. A `description`, `type`, `enum`, `default`, `items` or
`properties` parameter would do the same.

Rules, enforced by `lib/schema.js`:

- every tool registers through the local `register()` wrapper, which calls
  `objectSchema()`; never call `ctx.tools.register` directly;
- authors keep writing `required: true` per property — the compiler hoists it
  into the object-level `required` array;
- the compiler validates the result and **throws at plugin load** if the schema
  is not wire-valid, so a mistake fails one plugin instead of every session;
- `npm run check` boots the plugin with a recording context and re-validates all
  registered tools (plus the expected tool inventory); run it before installing
  or applying the plugin.
