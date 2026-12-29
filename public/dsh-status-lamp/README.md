# Status light · dsh-status-lamp

A **status light (status indicator)** for the session rows in the DeepSeek Harness sidebar. It draws the two states DSH cannot show — **idle** and **archived** — and an **on-hold** state that is a subdivision of idle. Native pending / running / unread lamps are never touched.

English | [简体中文](README.zh-CN.md)

![The three lamps](docs/legend-en.svg)

## What it adds

DSH leaves the leading cell empty for idle sessions, and archived rows also render blank there — so idle, on-hold and archived rows look identical. This plugin draws three dots instead:

- **🔵 idle** — a session that is not doing anything
- **⚪ on hold** — idle with intent: manually set aside, or automatically after 5 quiet days
- **⚫ archived** — shown next to the relative time, because DSH hard-codes an empty leading cell for archived rows

An on-hold session is not running by definition. The moment it runs again — new conversation or a started task — **the hold mark is released automatically**, and the row shows the native running lamp (or, once it finishes, the blue idle dot).

## The three lamps

| Lamp | State | Appears when | Renders in |
|---|---|---|---|
| 🔵 | Idle | native primary state is idle and the row is not on hold | leading cell |
| ⚪ | On hold | marked manually, or last activity ≥ 5 days ago; released as soon as the session runs | leading cell |
| ⚫ | Archived | the session is in DSH's archived set | left of the relative time |

Native **pending / running / unread** keep their own lamps. Holding never covers a running row, and running clears the mark.

## State machine

GitHub renders the diagram below; npm shows it as a code block, where the static image `docs/state-machine-en.png` (light) or `docs/state-machine-en-dark.png` (dark) is the readable version.

```mermaid
stateDiagram-v2
    direction TB

    classDef idle fill:#e8f0fe,stroke:#2f6feb,stroke-width:1.5px,color:#1f2328
    classDef hold fill:#fdf4e3,stroke:#d99a2b,stroke-width:1.5px,color:#1f2328
    classDef archive fill:#eef0f3,stroke:#8b8f98,stroke-width:1.5px,color:#1f2328
    classDef native fill:#f5f7fb,stroke:#8fa3c8,stroke-width:1.5px,color:#1f2328

    state "Idle (blue dot)" as Idle
    state "Native (running / pending / unread)" as Native
    state "On hold (hollow ring)" as OnHold
    state "Archived (solid dot)" as Archived

    class Idle idle
    class OnHold hold
    class Archived archive
    class Native native

    Idle --> Native: 1 run / approval / unread
    OnHold --> Native: 1 same, clears mark
    Native --> Idle: 2 finished / read / approved
    Idle --> OnHold: 3 Hold (manual or >= 5 days)
    OnHold --> Idle: 4 Resume
    Idle --> Archived: 5 Archive
    OnHold --> Archived: 6 Archive (mark kept)
    Archived --> Idle: 7 Unarchive: no mark and < 5 days
    Archived --> OnHold: 8 Unarchive: mark or >= 5 days
    Archived --> Native: 9 Unarchive: running / unread
```

Colour key: blue = idle, amber = on hold, grey = archived, pale blue-grey = native states (the plugin stays out).

## Decision order

```text
1. native pending / plan review / question -> native amber dot   (plugin stays out)
2. native running / running subagents      -> native animated ring (plugin stays out)
3. native unread completion                -> native green dot   (plugin stays out)
4. manual hold mark                        -> ⚪ on hold
5. last activity >= 5 days, not woken      -> ⚪ on hold
6. everything else                         -> 🔵 idle
```

- "Last activity" is `updatedAt` from DSH's session list snapshot; the plugin never reads conversation content.
- Holding is a visual state. It does not stop a task and it does not keep a task from starting.

## Install

Requires DSH 0.2.2-rc.1 or newer and the profile you actually run (`desktop` for the desktop app, `web` for the web build).

**Option 1 — npm (recommended)**

```sh
dsh plugin --profile desktop add dsh-status-lamp
```

**Option 2 — GitHub (pin a commit for production)**

```sh
dsh plugin --profile desktop add "github:SpokAtom/dsh-plugins#main&path:public/dsh-status-lamp"
# pinned: dsh plugin --profile desktop add "github:SpokAtom/dsh-plugins#<commit>&path:public/dsh-status-lamp"
```

**Option 3 — a local directory (development)**

```sh
dsh plugin --profile desktop add "<local-path>"
```

Restart the app afterwards; the `desktop` profile reads its bundles at startup. The web build only needs a refresh.

**Verify**: the Plugins page lists a "Status light" entry, and idle session rows show a blue dot.

## Usage

DSH's own session **…** menu provides **Mark as read / Mark as unread** and drives the native green unread dot. This plugin does not add a second copy of those actions and leaves that native lamp untouched.

### 1. Hold and resume a session

The Hold/Resume menu action sits immediately above the shipped **Archive** action in the footer, below the footer separator, and uses the same outline icon style.

1. Hover the session row and click the **pause** button at its end; or right-click the row, or click the `…` button, and pick **Hold session**.
2. The leading cell becomes a hollow grey ring.
3. Click the same hover button again (now a **play** icon), or pick **Resume session** from the menu, to restore the blue dot.

The archive cell in the hover strip is occupied by a dynamic button: **Hold** on a normal row, **Resume** on an on-hold row, and **Unarchive** on an archived row. The native Pin button is preserved and the native Archive hover button is hidden. The Archive action in the Session menu is unchanged.

Resuming remembers when the session was woken, so the five-day rule does not immediately put it back on hold.

### 2. Automatic suspension after 5 quiet days

A session whose last activity is at least five days old turns into a hollow ring without a refresh — a background clock recomputes it.

The threshold is one constant; change it and reinstall:

```js
// client.js
const AUTO_HOLD_MS = 5 * 24 * 60 * 60 * 1000; // 7 days: 7 * 24 * ...
```

### 3. A running session is never on hold

The hold is released as soon as DSH reports the session as running, so the mark can never disagree with reality. Running sessions do not offer the hold action in their menu at all.

### 4. Show or hide sessions and folders

1. Choose one of the two labels under **Filter mode** on the **plugin detail page**: **Combination mode** (default) or **Multi-select mode**. This is not a toggle in the view-options dropdown.
2. Click the **sliders icon** in the "Workspaces" header to open the view options; the menu shows only the options for the selected mode, and the shipped filter rows are hidden.
3. **Multi-select mode** (chosen on the plugin detail page): the three checkboxes **Active**, **On hold** and **Archived** are additive; a fresh install checks only **Active**.
   - **Active** means every session that is neither on hold nor archived (idle, running, pending, unread);
   - uncheck **Active** hides ordinary sessions too; checking all three hides no sessions.
4. **Combination mode** (default): five mutually exclusive presets:
   - **Active only**: active sessions only;
   - **Include hold**: active + on-hold, without archived;
   - **All**: active + on-hold + archived;
   - **On hold only**: on-hold only;
   - **Archived only**: archived only.
5. **Filter workspaces** is its own section heading immediately before the last row; **Active folders only** under it is independent of the filter mode and available in both modes. It uses complete Workspace membership, including folded folders. A folder remains when any of its own direct sessions or any child folder is active; it disappears only when all of its own sessions and all child folders are inactive.
6. The choice is stored in browser local storage (and survives upgrades). Multi-select and combination mode remember their own last selection; active-folders stays independent.

> If a shipped filter was left in a non-default state (for example *Only archived*), opening this menu once resets it to *All conversations* so the checkboxes stay truthful.

Each folder counts only **its own direct sessions** and shows at most five that pass the filter. When more match, that folder gets its own "Show N more sessions" row; child folders paginate independently. A parent folder can have its own overflow row when it has more than five matching direct sessions. Rows hidden by the filter do not consume one of the five slots.

![The Filter sessions section (illustration)](docs/filter-menu-en.svg)

The filter mode is plugin configuration (`config.filterMode` in `cordis.patch.yml`) and is changed only from the plugin detail page; the filter choices and **Active folders only** live in browser local storage and survive restarts.

### 5. Archived rows

Use DSH's own archive action (session row menu → Archive). Archived rows get the solid grey dot.

## Data and configuration

| Data | Location | Shape |
|---|---|---|
| hold marks / wake timestamps | browser `localStorage` → `dsh.status-lamp.hold.v1` | `{ "explicit": ["sessionId"], "awake": { "sessionId": timestamp } }` |
| filter switch | browser `localStorage` → `dsh.status-lamp.show.v2` | JSON string array, e.g. `["active","hold"]`; old `show.v1` / `filter.v1` are migrated |
| filter mode | plugin configuration `cordis.patch.yml` → `config.filterMode` (the **Filter mode** preference on the plugin detail page) | `combo` (default) or `multi` |
| combination preset | browser `localStorage` → `dsh.status-lamp.filter-preset.v1` | `active` / `activeHold` / `all` / `hold` / `archived` |
| multi-select memory | browser `localStorage` → `dsh.status-lamp.filter-multi.v1` | JSON array, e.g. `["active","archived"]` |
| threshold | `AUTO_HOLD_MS` in `client.js` | reinstall after editing |

Clear every manual mark:

```js
localStorage.removeItem('dsh.status-lamp.hold.v1')
```

## Compatibility

- Verified on **DSH 0.3.0-rc.3**, `desktop` profile, Windows. The minimum stays `>=0.2.2-rc.1`: the required workspace slots/services (`sidebar.workspaces.session.row.action`, `sidebar.session.row.leading/trailing`, `contextMenu.icon`, and the `workspaces` archive/unarchive services) are present in `@deepseek-ai/dsh-client-ui-workspace@0.2.2-rc.1`; that runtime version was not re-tested in this round.
- Official extension points: `slots` (`sidebar.session.row.leading` / `sidebar.session.row.trailing` / `sidebar.workspaces.session.row.action`), the session-row menu via `ctx.contextMenus`, `contextMenu.icon`, and the Client `locale` / `contextMenus` / `sessions` / `workspaces` services.
- The filter row is a **DOM-level addition**: DSH's view-options menu has no plugin slot, so the plugin clones a native row into the "Filter sessions" section while the menu is open. **If a DSH upgrade changes that menu, the item disappears silently; the native UI is never broken.**

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| No blue dots | plugin disabled, or added to another profile | check the Plugins page and the profile the app runs |
| A on hold session shows a blue dot | it is running or has unread results | expected: running releases suspension, native lamps win |
| No Active / On hold / Archived / Active folders only checkboxes | the DSH version changed the menu structure | update the plugin; meanwhile use the native filter rows |
| Ticking the switch changes nothing | no archived or on hold sessions in this view | expected |
| Manual marks gone after restart | site data cleared / different browser | marks are browser-local; automatic suspension is unaffected |
| An empty workspace header remains | **Active folders only** is not checked; ordinary filters hide rows, not group headers | check **Active folders only** to hide folders with no active descendants |

## Permissions and privacy

- No network requests; nothing is uploaded.
- No writes to the Host or to session logs; archive membership and timestamps come from DSH's own list snapshot.
- Only browser local storage holds the hold marks and the filter switch.

## Development

```text
index.js               Host half (empty; keeps the bundle valid)
client.js              all logic: two row seats, hold menu action, filter row
cordis.patch.yml       bundle patch inserting the status-lamp row
locale/{zh,en}.json    Plugin Manager title and description
docs/                  bilingual diagrams
```

Reinstall after editing `client.js` — a linked install does not hot-reload:

```text
plugin_manager: remove_bundle dsh-status-lamp -> install_bundle "<checkout-dir>"
```

## License

Apache-2.0
