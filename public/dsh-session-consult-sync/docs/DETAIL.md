# Session consult

Consult another session synchronously and get its final reply back as a tool result.

## What it does

- `consult_ask(question, [channel_id | session_id | session_title / workspace], [timeout_seconds])` —
  delivers your question to the target session as a typed relay message (never
  impersonating the user), waits for the target to finish, and returns its final
  text reply together with a quality marker (`final` / `partial`).
- `consult_open` / `consult_close` — persistent channels: open one channel per
  target, then pass `channel_id` to `consult_ask` for multi-turn consultation
  without re-addressing; each turn extracts only the target's new output.
- `consult_note(text, [to_session_id])` — a consulted session leaves a note for
  the requester; it is delivered with the requester's next `consult_ask` or
  `consult_status` result.
- `consult_status` — recent consultations, open channels, and notes waiting for you.

## Addressing

Give `session_id` for an exact hit, or narrow by `session_title` (case-insensitive
substring of the session title) and `workspace` (exact working directory). Ambiguous
matches return candidate ids instead of guessing. A session cannot consult itself,
and a target that is itself waiting inside a consult is refused to avoid deadlock.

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
- `partial` / `none`: timeout, interruption, or no output.

When the reply misses the contract, the requester reprompts once, naming exactly
what was missing (disable with `strictContract: false` in the plugin config).

## Limits

- Every wait has a timeout (default 600 s, per-call override). The target is never
  killed on timeout; a missing answer becomes a structured error result.
- Answers longer than the cap (default 12000 characters) are truncated with an
  explicit marker.
- Consultations are serialized per target session.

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
