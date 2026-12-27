# Session consult (dsh-session-consult-sync)

Let one agent session consult another session synchronously and get its final reply back as a tool result — without impersonating the user.

A consult is delivered to the target as a typed relay message. The caller waits (event-driven, no deadline), and the answer comes back as the tool result with a quality marker (`final` / `partial`). Targets are addressed by session id, title, or workspace, gated by an access mode.

## Tools

| Tool | Purpose |
|---|---|
| `consult_ask` | Ask another session and wait for its structured answer |
| `consult_answer` | Submit the structured answer to an in-flight consultation |
| `consult_open` / `consult_close` | Persistent multi-turn consult channels |
| `consult_note` | Leave a note for a session that consulted you |
| `consult_status` | Recent consultations, open channels, waiting notes |

## Install

```sh
dsh plugin --profile <name> add dsh-session-consult-sync
```

If you have `@spokatom/dsh-session-consult` installed, uninstall it from this profile before installing `dsh-session-consult-sync`. The package rename requires a fresh installation.

Then enable the bundle in **Plugins**. The bundle registers the `session-consult` row with `access: workspace`.

## Configuration

`access` gates addressing:

- `workspace` — only sessions in the same workspace can be consulted (default);
- `any` — any local session.

## Behaviour

- No deadline: a consult waits while the target is alive; `soft_deadline_minutes` only pushes a “still waiting” note.
- Event-driven settlement: the call resolves on the target's `turn/end`, and fails fast when the target session is disposed or removed.
- Crash recovery: the consult ledger is appended under the profile directory, so an interrupted consult can be resumed.

## Verify

```sh
node scripts/check-schemas.mjs
```

## License

Apache-2.0. Copyright the DeskMate plugin team.
