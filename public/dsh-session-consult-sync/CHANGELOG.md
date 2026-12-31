# Changelog

## 0.7.0

Load tools on demand by default. Incoming consultations and handoffs expose role-specific tools automatically. Set `toolLoading` to `eager` for the original inventory or `passive` to receive work without a start or load tool.

## 0.6.1 — 2026-12-02

The npm package is now `dsh-session-consult-sync`. Existing profiles can uninstall `@spokatom/dsh-session-consult` and install the new package. The bundle still registers the `session-consult` row.

## 0.6.0 — 2026-11-30 — no deadline, event-driven, crash-recoverable

Timeout was the wrong mechanism: it guessed failure from elapsed time. Observed
legitimate answers took up to 464 s, so the 600 s default was barely a margin.

- **No deadline.** A consult waits as long as the target is alive. `timeout_seconds`
  is gone; `soft_deadline_minutes` optionally pushes a “still waiting” note and
  never cancels.
- **Event-driven settlement.** Subscribes to the host `session/event` feed
  (`turn/end`) plus `session/disposed` / `api-session/removed` for target loss.
  No polling, no timers on the success path, no model tokens while waiting.
- **Durable pending records (ledger v4).** `consult_ask` persists the thread
  (message id, start seq, question, caller/target) **before** delivery;
  `consult_answer` persists the submission immediately. A crash cannot lose the
  fact that the consult exists or the answer already given.
- **Crash recovery on load.** Open pending records are re-examined: settle when
  the answer is in the target log, resume watching otherwise, redeliver (≤2)
  when the message provably never entered a turn, fail only when the target is
  gone.
- **Watchdog** every 5 min (`watchdogMs`) detects anomalies only: target gone,
  missed events, lost delivery, soft-deadline notes. It never fails a healthy wait.
- `consult_cancel` abandons a thread explicitly. `consult_status` shows open
  threads with age, reprompt state and redelivery count.
- Handoffs: non-terminal handoffs re-notify the expected party once per load
  when their last activity is older than 10 minutes.
- Verified: schema gate 12/12; crash-recovery e2e (uninstall while pending, let
  the target answer, reinstall → auto-settle and push).

## 0.5.3 — 2026-11-30 — dedup must never swallow an actionable notice

Found by the rework-path test: `request_changes` is queued for the target (so it
can rework), but the coalescer keyed pending notices by `handoffId` alone, so a
following `accept` overwrote it before the flush window closed and the target
never learned it had to rework.

- Only `progress` notices may be coalesced now. Any action that hands control
  back to the counterpart (`question`/`deliver`/`blocked`/`accept`/
  `request_changes`/`cancel`) is pushed immediately.
- Rework-path test: deliver → request_changes → re-deliver → second
  request_changes refused (`HANDOFF_REVISIONS_EXHAUSTED`) → accept → verified;
  terminal states refuse further actions; the change notice reaches the target.

## 0.5.2 — 2026-11-30 — handoff follow-ups: reminders, notice dedup, unified status

- **Reminder sweep.** A handoff stuck in a non-terminal state nudges the party
  expected to act (`proposed`/`negotiating`/`accepted`/`executing`/
  `changes_requested` → target; `delivered` → requester). Interval and cap are
  configurable (`handoffNudgeMs` default 30 min, `handoffMaxNudges` default 3);
  the sweep timer is `unref()`ed so tooling/check scripts can exit. A nudge never
  kills a session.
- **Notice coalescing.** Consecutive state-change notices to one recipient are
  merged into a single push (2 s debounce); terminal transitions push
  immediately. A burst of `progress` messages no longer becomes a stream of inbox
  messages.
- **Unified status.** `consult_status` now lists the caller's handoffs
  (`handoffs[]` with role, state, budgets used, nudges) beside consults,
  channels and notes.
- `handoff_reply`/`handoff_verify` no longer block on the push (notice is queued),
  so a protocol action returns as soon as the state is durable.
- Verified: `npm run check` → 11 tools all `root=object`; state machine unit
  matrix (12 transitions incl. illegal ones) passes; e2e handoff flow exercised
  against a live probe session.

## 0.5.1 — 2026-11-30 — tool parameter schemas must be JSON Schema documents

**Incident.** From 16:52 every native-tool session failed before producing a
token:

```
Invalid schema for function 'handoff_start': at '/title':
{"type":"string","required":true,"description":"Short task title."} is not of type "string"
```

`handoff_start` declared its parameters as a bare property map. That map is
shipped to the provider verbatim as the function's JSON Schema, where `title` is
the annotation keyword and must be a string. One invalid function schema rejects
the whole request, so every session carrying the tool list was stuck.

**Fixed.**

- `lib/schema.js` (new): `objectSchema()` compiles the author-facing map
  (`{ name: { type, required: true } }`) into `{ type: 'object', properties, required }`
  and validates it; `validateToolParameters()` is the shared check.
- `index.js` / `lib/handoff.js`: every tool now registers through a local
  `register()` wrapper that compiles the schema; all 11 `ctx.tools.register`
  call sites were switched. Tool behaviour and business logic are unchanged.
- Invalid schemas now throw at plugin load (`ToolSchemaError`) instead of
  reaching the provider, so a mistake costs one plugin, not every session.
- `scripts/check-schemas.mjs` (new) + `npm run check`: boots the plugin with a
  recording `ctx.tools` and validates all registered tools plus the expected
  inventory. Run before installing or applying.
- `docs/DETAIL.md`: new section "Tool schemas (wire contract)".

**If you were working on this plugin:** re-read `lib/handoff.js` and `index.js`
before editing — do not overwrite them with pre-0.5.1 content, or the bare maps
come back. Keep the `register()` wrapper and the per-property `required: true`
authoring style.

Verified: `npm run check` → 11 tools, all `root=object`; a deliberately
unwrapped copy exits 1 naming `handoff_start: root type must be "object"`.
