# Credits and third-party notices

`dsh-better-reload` is licensed under Apache-2.0 (see `LICENSE`). Parts of it are
derived from third-party code, kept under the original license below.

## dsh-restart-refresh 0.6.4

- Source: https://github.com/G-TY/dsh-restart-refresh
- License: MIT
- Copyright (c) 2026 G-TY

The host-side restart helper (PowerShell helper, WScript launcher, process checks
and relaunch logic), the client-side button skeleton and interactions (two icons
beside the sidebar brand, the settings page; the upstream conversation-header
refresh slot was removed in this version) start from dsh-restart-refresh 0.6.4.

Changes made in this work:

- Removed the Quit entry: the two sidebar icons are Refresh (official `hmr`
  reconcile + page rebuild) and Restart.
- The restart helper no longer sweeps processes by image name: it snapshots this
  app's process tree (pid + creation time) before shutdown and afterwards only
  stops still-alive recorded members whose creation time still matches. Another
  same-named instance is never touched. Success detection uses the process
  started by this run, not a name count.
- Renamed to `dsh-better-reload` (npm `@spokatom/dsh-better-reload`), self-contained,
  `engines.dsh` covers DSH 0.2.2-rc.5 (DeskMate core) and 0.3.0-rc.x.
- Adapted to DeskMate (`DeskMateRuntime.exe`): the restart check compares the
  parent image name with the process's own `execPath`, not a hard-coded exe name.
- Icons follow the DSH product-icon spec; the refresh glyph is the official
  `refresh-outline` artwork.
- Keyboard shortcuts via DSH's `shortcuts` service: F5 refresh, Ctrl/Cmd+F5 restart
  (desktop Windows/macOS defaults; see README for Web/Linux defaults).

### MIT License (dsh-restart-refresh)

MIT License

Copyright (c) 2026 G-TY

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## DeepSeek Harness product icon artwork

- Source: `@deepseek-ai/dsh-client-ui-primitives` (`src/client/icons/artwork.ts`,
  `refresh-outline`)
- License: MIT (DeepSeek Harness)

The Refresh glyph path is taken as-is from the installed DSH product icon set.
The Restart glyph is drawn for this plugin in the same 16×16 / 1px
`non-scaling-stroke` style.
