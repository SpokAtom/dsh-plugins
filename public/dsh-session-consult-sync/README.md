# Session consult (dsh-session-consult-sync)

Ask another session a question or assign it a task with explicit delivery and acceptance. A typed relay message identifies the sender. A consultation returns a receipt, then delivers the answer to the caller. A handoff requires the recipient to respond and the requester to verify the work.

## Install

```sh
dsh plugin --profile <name> add dsh-session-consult-sync
```

Uninstall the old `@spokatom/dsh-session-consult` package first if present. Then enable the bundle in **Plugins**.

## Tool loading

By default, an idle session sees only `load_session_tools`. The agent chooses a mode before calling a business tool. Loading does not send a request, retrieve notes or start a task.

| Mode | Tools for this turn |
|---|---|
| `consult` | `consult_ask` and `consult_open`. Previously consulted sessions can also use `consult_note` |
| `handoff` | `handoff_start` for work requiring delivery and acceptance |
| `status` | `consult_status` to check consultations and collect notes, and `handoff_status` to inspect handoffs |

Modes accumulate within a turn. At turn end, temporary tools disappear. The ledger supplies tools for unfinished work by role, including after restart.

- Recipients answer with `consult_answer`. Callers can wait briefly with `consult_wait`, cancel a pending request with `consult_cancel`, or close an open channel with `consult_close`.
- Recipients use `handoff_reply` to accept, ask questions, reject, report progress or deliver. Requesters use `handoff_verify` to accept delivery, request changes or cancel. A revision request makes the reply tool available again.

## Configuration

Override the `session-consult` row in the profile's `cordis.patch.yml`. Preserve any existing access restrictions and other custom fields.

```yaml
- id: session-consult
  config:
    access: workspace
    toolLoading: on-demand
```

| toolLoading | Behavior |
|---|---|
| `on-demand` | Default. Only the loader is visible when idle |
| `eager` | Expose all 12 original tools. Use this on older hosts without `tools.include()` |
| `passive` | No tools when idle. Handle incoming requests and existing obligations without offering new consultations or handoffs |

The default `access: workspace` requires the same working directory. Set `access: allowlist` and supply an `allowlist` array of session IDs to restrict targets, or use `access: all` for any local session. Loading does not expand access.

## Behavior

- Consultations have no hard deadline. `soft_deadline_minutes` only triggers a reminder. A single `consult_wait` can wait up to 60 seconds without cancelling the request on timeout.
- Use `session_id` or `session_title` for consultations and `target_session_id` or `target_session_title` for handoffs.
- For programmatic tool calling, use newly loaded tools in the next program invocation.

## Verify

Run `npm run check` from the source tree to check the tool schemas, session isolation and recovery.

## License

Apache-2.0. Copyright the DeskMate plugin team.
