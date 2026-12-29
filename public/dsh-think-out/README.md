# dsh-think-out

**Thinking Process Expansion**

![dsh-think-out preview](docs/screenshot-1.en.png)

Auto-expands the native thinking block while the model is thinking, then folds it back when the reasoning settles. Once you click, hover over, or focus the block, it stays open instead of folding back. There is no toggle button and no scrollbar inside the panel.

[中文说明](README.zh-CN.md)

Derived from [yezitotempeace/dsh-auto-think](https://github.com/yezitotempeace/dsh-auto-think) 0.1.2 (MIT): keeps the automatic expand/collapse, manual-first behavior and transition animations, and removes the sidebar toggle and its stored state.

## Behavior

| Situation | Behavior |
| --- | --- |
| A thinking block starts streaming (`data-state="running"`) and is collapsed | Expands automatically (once per block) |
| Thinking settles (`data-state="ok"`) | Folds back after about 350 ms |
| You click, hover over, or focus the block | Treated as engaged: it stays open and does not fold back |
| You collapse it manually mid-stream | It is not reopened automatically |
| You open a block yourself | It stays open after it settles |
| A settled block in history | Untouched |
| Manual open / close | Same height + opacity transition |
| Reduced motion preference | Toggles instantly, no animation |

The expanded thinking body has no max height and creates no inner scroll container; it grows naturally with the conversation page.

## Display prerequisite

The plugin only opens DSH's native "Think" row. DSH's desktop "Work details" mode defaults to "Standard", which keeps the process group folded and can hide the thinking row; set **Work details** to **Detailed** in Settings (or expand this turn's process group manually). The plugin does not change this setting.

## Compatibility

- DSH `>=0.2.1-rc.1 <0.4.0-0`
- Web client (DSH desktop and DeskMate's built-in DSH)

## Install

```sh
dsh plugin --profile desktop add @spokatom/dsh-think-out
```

For local development use `link:` or the built `.tgz`. Restart the app after installing.

Do not enable it together with `dsh-auto-think` (overlapping behavior with its own toggle state).

## Build

```sh
npm pack --pack-destination <output-dir>
```

## Test

```sh
node tests/smoke.test.mjs
```

## License

MIT. See [CREDITS.md](CREDITS.md) for upstream attribution.
