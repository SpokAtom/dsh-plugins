/**
 * Status lamp — the Client half.
 *
 * DSH already owns four native session-row states (pending interaction, running,
 * unread completion, idle) through ui-workspace's own StateDot, and its row
 * reserves the leading 16px cell for exactly one decoration while the row's
 * primary state is idle. This plugin adds the three states the native lamp does
 * not express:
 *
 * - idle     → blue filled 6px dot (the native lamp renders nothing)
 * - on hold   → hollow grey 6px ring; an on-hold row is either an explicit mark or
 *              automatic after AUTO_HOLD_MS without conversation activity
 * - archived → solid grey 6px dot (native archived rows keep the cell blank,
 *              so the mark renders in the trailing seat instead)
 *
 * Pending interaction, running, running subagents and unread completion are left
 * exactly as shipped: the row's higher-priority dot replaces the leading seat, so
 * this plugin never fights the native lamp.
 */
window.__ModuleLoader__.load({
  id: 'dsh-status-lamp',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    let primitiveIcons = {};
    try {
      primitiveIcons = require('@deepseek-ai/dsh-client-ui-primitives/client');
    } catch {
      /* Older/minimal clients: the inline outline icons below still work. */
    }
    const SegmentedControl = primitiveIcons.SegmentedControl;
    const fallbackIcon = (children) => (props = {}) =>
      h(
        'svg',
        {
          viewBox: '0 0 24 24',
          width: props.size ?? 16,
          height: props.size ?? 16,
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.8,
          'aria-hidden': 'true',
        },
        ...children,
      );
    const markedMenuIcon = (Icon) => (props = {}) =>
      h(
        'span',
        { 'data-status-lamp-menu-icon': '', style: { display: 'inline-flex', alignItems: 'center' } },
        h(Icon, props),
      );
    const HoldMenuIcon = markedMenuIcon(
      primitiveIcons.IconPauseOutlineRegular ??
        fallbackIcon([
          h('rect', { x: 7, y: 5, width: 3.2, height: 14, rx: 1 }),
          h('rect', { x: 13.8, y: 5, width: 3.2, height: 14, rx: 1 }),
        ]),
    );
    const ResumeMenuIcon = markedMenuIcon(
      primitiveIcons.IconPlayOutlineRegular ??
        fallbackIcon([h('path', { d: 'M8 5v14l11-7z', strokeLinejoin: 'round' })]),
    );

    const NS = 'status.lamp';
    /** Loader row id (settings namespace) and bundle package name (detail slot key). */
    const PREF_ENTRY_ID = 'status-lamp';
    const PREF_SLOT_KEY = 'dsh-status-lamp';
    const STORAGE_KEY = 'dsh.status-lamp.hold.v1';
    /** Older keys, newest first: the v2 object shape, then the v1 id array. */
    const LEGACY_STORAGE_KEYS = ['dsh.status-lamp.holded.v3', 'dsh.status-lamp.parked.v2', 'dsh.status-lamp.parked.v1'];
    /** A session with no conversation activity for this long holds by itself. */
    const AUTO_HOLD_MS = 5 * 24 * 60 * 60 * 1000;
    /** Re-evaluate relative times every five minutes; a five-day bar needs no finer grain. */
    const CLOCK_MS = 5 * 60 * 1000;

    /** Simplified Chinese dictionary (key-set source of truth). */
    const zh = {
      'state.idle': '空闲',
      'state.hold': '已挂起',
      'state.hold.auto': '已挂起 · 5 天无对话',
      'state.archived': '已归档',
      'menu.hold': '挂起会话',
      'menu.resume': '取消挂起',
      'action.unarchive': '取消归档',
      'filter.active': '活跃',
      'filter.active.tip': '勾选显示其他会话（非挂起、非归档）；不勾选则隐藏',
      'filter.hold': '已挂起',
      'filter.hold.tip': '勾选显示已挂起的会话；不勾选则隐藏',
      'filter.archived': '已归档',
      'filter.archived.tip': '勾选显示已归档的会话；不勾选则隐藏',
      'filter.activeFolders': '仅活跃文件夹',
      'filter.activeFolders.tip': '独立选项：选中则隐藏没有活跃会话（非挂起、非归档）的文件夹；不勾选则显示所有文件夹',
      'filter.workspace': '筛选工作区',
      'pref.label': '筛选模式',
      'pref.hint': '选择「筛选会话」使用多选组合，还是五选一组合模式',
      'pref.multi': '多选模式',
      'pref.combo': '组合模式',
      'filter.preset.active': '仅活跃',
      'filter.preset.active.tip': '只显示活跃会话；不显示已挂起、已归档',
      'filter.preset.activeHold': '包含挂起',
      'filter.preset.activeHold.tip': '显示活跃和已挂起会话；不显示已归档',
      'filter.preset.all': '所有',
      'filter.preset.all.tip': '显示活跃、已挂起和已归档会话',
      'filter.preset.hold': '仅挂起',
      'filter.preset.hold.tip': '只显示已挂起会话',
      'filter.preset.archived': '仅归档',
      'filter.preset.archived.tip': '只显示已归档会话',
      'filter.more': '展开其余 {n} 个会话',
      'filter.less': '收起',
    };
    const en = {
      'state.idle': 'Idle',
      'state.hold': 'On hold',
      'state.hold.auto': 'On hold · 5 days quiet',
      'state.archived': 'Archived',
      'menu.hold': 'Hold session',
      'menu.resume': 'Resume session',
      'action.unarchive': 'Unarchive',
      'filter.active': 'Active',
      'filter.active.tip': 'Checked: show the remaining sessions (not on hold, not archived); unchecked: hide them',
      'filter.hold': 'On hold',
      'filter.hold.tip': 'Checked: show on-hold sessions; unchecked: hide them',
      'filter.archived': 'Archived',
      'filter.archived.tip': 'Checked: show archived sessions; unchecked: hide them',
      'filter.activeFolders': 'Active folders only',
      'filter.activeFolders.tip': 'Independent option: checked hides folders with no active (not on hold, not archived) sessions; unchecked shows all folders',
      'filter.workspace': 'Filter workspaces',
      'pref.label': 'Filter mode',
      'pref.hint': 'Choose whether the session filter uses multi-select combinations or five single-choice presets',
      'pref.multi': 'Multi-select mode',
      'pref.combo': 'Combination mode',
      'filter.preset.active': 'Active only',
      'filter.preset.active.tip': 'Show active sessions only; hide on-hold and archived sessions',
      'filter.preset.activeHold': 'Include hold',
      'filter.preset.activeHold.tip': 'Show active and on-hold sessions; hide archived sessions',
      'filter.preset.all': 'All',
      'filter.preset.all.tip': 'Show active, on-hold and archived sessions',
      'filter.preset.hold': 'On hold only',
      'filter.preset.hold.tip': 'Show on-hold sessions only',
      'filter.preset.archived': 'Archived only',
      'filter.preset.archived.tip': 'Show archived sessions only',
      'filter.more': 'Show {n} more sessions',
      'filter.less': 'Collapse',
    };

    // ---------------------------------------------------------------- store --
    // `explicit` holds user-marked sessions. `awake` remembers the Session's
    // updatedAt at the moment the user woke it, so the five-day rule does not
    // immediately re-hold a session the user just resumed.
    /** A fresh empty hold state; each read returns new containers for reference comparison. */
    const emptyState = () => ({ explicit: new Set(), awake: new Map() });

    /** Coerce any persisted shape (object or legacy id array) into containers. */
    function restore(parsed) {
      const explicit = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.explicit) ? parsed.explicit : [];
      const awake =
        !Array.isArray(parsed) && parsed?.awake !== null && typeof parsed?.awake === 'object' ? parsed.awake : {};
      return {
        explicit: new Set(explicit.filter((id) => typeof id === 'string' && id !== '')),
        awake: new Map(
          Object.entries(awake).filter(
            ([id, at]) => typeof id === 'string' && typeof at === 'number' && Number.isFinite(at),
          ),
        ),
      };
    }

    /** Read the persisted state, migrating older shapes and tolerating garbage. */
    function readStored() {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw !== null) return restore(JSON.parse(raw));
        for (const legacyKey of LEGACY_STORAGE_KEYS) {
          const legacy = window.localStorage.getItem(legacyKey);
          if (legacy !== null) return restore(JSON.parse(legacy));
        }
      } catch {
        /* A read-only or corrupt storage starts from the empty state. */
      }
      return emptyState();
    }

    let stored = readStored();
    const storeListeners = new Set();

    function publish(next) {
      stored = next;
      try {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ explicit: [...next.explicit], awake: Object.fromEntries(next.awake) }),
        );
      } catch {
        /* In-memory marking still works when storage refuses writes. */
      }
      for (const listener of [...storeListeners]) listener();
    }

    /** The shared hold-set source: row seats read it, the menu action writes it. */
    const holdStore = {
      getSnapshot: () => stored,
      subscribe: (listener) => {
        storeListeners.add(listener);
        return () => {
          storeListeners.delete(listener);
        };
      },
      hold(sessionId) {
        const next = { explicit: new Set(stored.explicit), awake: new Map(stored.awake) };
        next.explicit.add(sessionId);
        next.awake.delete(sessionId);
        publish(next);
      },
      resume(sessionId, updatedAt) {
        const next = { explicit: new Set(stored.explicit), awake: new Map(stored.awake) };
        next.explicit.delete(sessionId);
        if (typeof updatedAt === 'number' && Number.isFinite(updatedAt)) next.awake.set(sessionId, updatedAt);
        else next.awake.delete(sessionId);
        publish(next);
      },
      /**
       * Drop ids the Host no longer lists; no-op (and no publish) when clean.
       * An empty known-id list means the snapshot is not ready yet, not that every
       * Session disappeared, so it is ignored instead of wiping the marks.
       */
      prune(knownIds) {
        if (!Array.isArray(knownIds) || knownIds.length === 0) return;
        const known = new Set(knownIds);
        const explicit = new Set();
        const awake = new Map();
        let changed = false;
        for (const id of stored.explicit) {
          if (known.has(id)) explicit.add(id);
          else changed = true;
        }
        for (const [id, at] of stored.awake) {
          if (known.has(id)) awake.set(id, at);
          else changed = true;
        }
        if (!changed) return;
        publish({ explicit, awake });
      },
      /**
       * Holding ends the moment a Session runs again: clear its explicit mark and
       * wake record so the row returns to the plain idle/native state.
       */
      releaseRunning(runningIds) {
        if (runningIds.size === 0) return;
        const explicit = new Set();
        const awake = new Map();
        let changed = false;
        for (const id of stored.explicit) {
          if (runningIds.has(id)) changed = true;
          else explicit.add(id);
        }
        for (const [id, at] of stored.awake) {
          if (runningIds.has(id)) changed = true;
          else awake.set(id, at);
        }
        if (!changed) return;
        publish({ explicit, awake });
      },
    };

    // ---------------------------------------------------------------- clock --
    // One shared clock; getSnapshot returns a cached value so every row
    // re-renders at most once per CLOCK_MS and never loops inside React.
    const clock = (() => {
      let value = Date.now();
      const listeners = new Set();
      let timer = null;
      const tick = () => {
        value = Date.now();
        for (const listener of [...listeners]) listener();
      };
      return {
        getSnapshot: () => value,
        subscribe: (listener) => {
          listeners.add(listener);
          if (timer === null) timer = setInterval(tick, CLOCK_MS);
          return () => {
            listeners.delete(listener);
            if (listeners.size === 0 && timer !== null) {
              clearInterval(timer);
              timer = null;
            }
          };
        },
      };
    })();

    // ------------------------------------------------------------- deriving --
    /** Why a session is on hold: 'manual', 'auto', or null when it is awake. */
    function holdBy(snapshot, sessionId, row, now) {
      // A running Session is by definition not on hold: running releases the mark.
      if (row !== undefined && row.running === true) return null;
      if (snapshot.explicit.has(sessionId)) return 'manual';
      if (row === undefined || row.blank === true) return null;
      if (row.updatedAt <= 0) return null;
      if (now - row.updatedAt < AUTO_HOLD_MS) return null;
      const wokeAt = snapshot.awake.get(sessionId);
      if (typeof wokeAt === 'number' && wokeAt >= row.updatedAt) return null;
      return 'auto';
    }

    const IDLE_DOT = {
      display: 'block',
      width: 6,
      height: 6,
      borderRadius: '50%',
      background: 'var(--dsw-static-blue-500)',
    };
    const HOLD_RING = {
      display: 'block',
      width: 6,
      height: 6,
      borderRadius: '50%',
      boxSizing: 'border-box',
      border: '1.5px solid var(--dsw-alias-state-idle-primary)',
    };
    const ARCHIVED_DOT = {
      display: 'block',
      width: 6,
      height: 6,
      borderRadius: '50%',
      background: 'var(--dsw-alias-state-idle-primary)',
    };
    const CELL = {
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      flex: 'none',
      width: 10,
      height: 10,
    };

    /**
     * Build one lamp indicator.
     * @param kind - `data-status-lamp` value used by the filter stylesheet.
     * @param label - accessible name and tooltip, already localized.
     * @param dot - geometry/colour for the inner dot or ring.
     * @returns the centered 10px cell that the row seat expects.
     */
    function lampFrame(kind, label, dot) {
      return h(
        'span',
        {
          role: 'img',
          'aria-label': label,
          title: label,
          'data-status-lamp': kind,
          style: CELL,
        },
        h('span', { style: dot }),
      );
    }

    /**
     * Leading seat occupant: mounted by the row only while its primary state is
     * idle, so it draws the on hold ring when marked (explicitly or by the five-day
     * rule) and the blue idle dot otherwise.
     *
     * @param props.sessionId - Session this row shows.
     * @param props.holdStore - Shared hold-set source.
     * @param props.useSessions - Session list selector hook.
     * @param props.t - Locale seat for this plugin's namespace.
     */
    function IdleStateLamp({ sessionId, holdStore, useSessions, t }) {
      const row = useSessions((list) => {
        const summary = list.byId[sessionId];
        if (summary === undefined) return undefined;
        return `${typeof summary.updatedAt === 'number' ? summary.updatedAt : 0}|${summary.blank === true ? 'b' : ''}`;
      });
      const snapshot = React.useSyncExternalStore(holdStore.subscribe, holdStore.getSnapshot);
      const now = React.useSyncExternalStore(clock.subscribe, clock.getSnapshot);

      const parsed = row === undefined ? undefined : { updatedAt: Number(row.split('|')[0]), blank: row.endsWith('|b') };
      if (parsed !== undefined && !Number.isFinite(parsed.updatedAt)) parsed.updatedAt = 0;
      const reason = holdBy(snapshot, sessionId, parsed, now);
      if (reason === 'auto') return lampFrame('hold-auto', t('state.hold.auto'), HOLD_RING);
      if (reason === 'manual') return lampFrame('hold', t('state.hold'), HOLD_RING);
      return lampFrame('idle', t('state.idle'), IDLE_DOT);
    }

    /**
     * Trailing seat occupant: archived rows reserve no leading cell at all, so the
     * settled grey dot renders beside the row's time instead.
     *
     * @param props.sessionId - Session this row shows.
     * @param props.useWorkspaces - Workspace snapshot selector hook.
     * @param props.t - Locale seat for this plugin's namespace.
     */
    function ArchivedStateLamp({ sessionId, useWorkspaces, t }) {
      const archived = useWorkspaces((snapshot) => (snapshot.archivedSessionIds ?? []).includes(sessionId));
      if (!archived) return null;
      return lampFrame('archived', t('state.archived'), ARCHIVED_DOT);
    }

    // Match the shipped session-row `.iconButton`: 24px target, -4px margin
    // gives the same 16px layout footprint. The wider standalone box used
    // before pushed the native Pin button out of the narrow hover strip.
    const ACTION_BUTTON = {
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      flex: 'none',
      width: 24,
      height: 24,
      margin: '-4px',
      padding: 0,
      border: 'none',
      background: 'transparent',
      color: 'var(--dsw-alias-label-tertiary)',
      cursor: 'pointer',
      borderRadius: 'var(--dsw-radius-xs)',
    };

    const HOLD_ACTION_ICON = h(
      'svg',
      { viewBox: '0 0 24 24', width: 14, height: 14, 'aria-hidden': 'true' },
      h('rect', { x: 7, y: 5, width: 3.5, height: 14, rx: 1, fill: 'currentColor' }),
      h('rect', { x: 13.5, y: 5, width: 3.5, height: 14, rx: 1, fill: 'currentColor' }),
    );
    const RESUME_ACTION_ICON = h(
      'svg',
      { viewBox: '0 0 24 24', width: 14, height: 14, 'aria-hidden': 'true' },
      h('path', { d: 'M8 5v14l11-7z', fill: 'currentColor' }),
    );
    const UNARCHIVE_ACTION_ICON = h(
      'svg',
      { viewBox: '0 0 24 24', width: 14, height: 14, 'aria-hidden': 'true' },
      h('path', {
        d: 'M4 10h16v9H4zm2-5h12l2 5H4zM9 14v2h6v-2z',
        fill: 'currentColor',
      }),
    );

    /**
     * Replace the shipped row-hover archive button with a hold/resume action.
     * The shipped archive action remains in the Session menu; only this one
     * slot id is taken over. Archived rows keep their unarchive action so the
     * hover strip does not lose the shipped restore control.
     *
     * @param props.sessionId - Session this row shows.
     * @param props.holdStore - Shared hold-set source.
     * @param props.unarchive - Host unarchive callback for archived rows.
     * @param props.useSessions - Session list selector hook.
     * @param props.useWorkspaces - Workspace snapshot selector hook.
     * @param props.t - Locale seat for this plugin's namespace.
     */
    function HoldRowAction({ sessionId, holdStore, unarchive, useSessions, useWorkspaces, useSessionAccess, t }) {
      const archived = useWorkspaces((snapshot) => (snapshot.archivedSessionIds ?? []).includes(sessionId));
      const canUnarchive = useSessionAccess(sessionId, 'workspace/unarchiveSession');
      const row = useSessions((list) => {
        const summary = list.byId[sessionId];
        if (summary === undefined) return undefined;
        return `${typeof summary.updatedAt === 'number' ? summary.updatedAt : 0}|${summary.blank === true ? 'b' : ''}|${summary.running === true ? 'r' : ''}`;
      });
      const holdSnapshot = React.useSyncExternalStore(holdStore.subscribe, holdStore.getSnapshot);
      const now = React.useSyncExternalStore(clock.subscribe, clock.getSnapshot);
      const parsed = row === undefined ? undefined : {
        updatedAt: Number(row.split('|')[0]),
        blank: row.split('|')[1] === 'b',
        running: row.split('|')[2] === 'r',
      };
      if (parsed !== undefined && !Number.isFinite(parsed.updatedAt)) parsed.updatedAt = 0;

      if (archived) {
        if (!canUnarchive) return null;
        return h(
          'button',
          {
            type: 'button',
            style: ACTION_BUTTON,
            'aria-label': t('action.unarchive'),
            title: t('action.unarchive'),
            onClick: () => {
              Promise.resolve(unarchive(sessionId)).catch((error) => {
                console.warn('[dsh-status-lamp] unarchive failed', error);
              });
            },
          },
          UNARCHIVE_ACTION_ICON,
        );
      }

      if (parsed !== undefined && parsed.running) return null;

      const held = holdBy(holdSnapshot, sessionId, parsed, now) !== null;
      return h(
        'button',
        {
          type: 'button',
          style: ACTION_BUTTON,
          'aria-label': t(held ? 'menu.resume' : 'menu.hold'),
          title: t(held ? 'menu.resume' : 'menu.hold'),
          onClick: () => {
            if (held) holdStore.resume(sessionId, parsed?.updatedAt);
            else holdStore.hold(sessionId);
          },
        },
        held ? RESUME_ACTION_ICON : HOLD_ACTION_ICON,
      );
    }

    // -------------------------------------------------------------- filter --
    // The view-options dropdown belongs to ui-workspace and exposes no slot, so
    // this is a DOM-level enhancement: every time that menu opens, the shipped
    // filter rows are hidden and replaced by three multi-select rows — `active`,
    // `hold` and `archived`. Unchecked groups are hidden; each checked token adds
    // that group. Everything fails open.
    const FILTER_KEY = 'dsh.status-lamp.show.v2';
    /** 1.1.3 key: active sessions were shown implicitly, so add the token on read. */
    const LEGACY_SHOW_KEY = 'dsh.status-lamp.show.v1';
    /** Pre-release key from the previous single-choice design, migrated on read. */
    const LEGACY_FILTER_KEY = 'dsh.status-lamp.filter.v1';
    /** The filter mode is a host preference; the two choice memories stay browser-local. */
    const FILTER_PRESET_KEY = 'dsh.status-lamp.filter-preset.v1';
    const FILTER_MULTI_KEY = 'dsh.status-lamp.filter-multi.v1';
    const FILTER_ATTR = 'data-status-lamp-show';
    /** The shipped menu's CSS-module class suffix; the hash prefix may change. */
    const FILTER_MENU_SELECTOR = '[class*="viewOptionsMenu"]';
    const FILTER_ITEM_ATTR = 'data-status-lamp-filter-item';
    const WORKSPACE_LABEL_ATTR = 'data-status-lamp-workspace-label';
    const FILTER_STYLE_ID = 'dsh-status-lamp-filter-css';
    const ROW_SHOW_TOKENS = ['active', 'hold', 'archived'];
    const SHOW_TOKENS = [...ROW_SHOW_TOKENS, 'activeFolders'];
    /**
     * Active sessions have no single lamp colour (idle blue, running, pending,
     * unread), so the icon is a three-dot cluster instead of a coloured circle.
     */
    const ACTIVE_ICON =
      '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><circle cx="7.2" cy="12" r="3.4" fill="#2f6feb"/><circle cx="16.8" cy="7.4" r="3.1" fill="#d99a2b"/><circle cx="16.8" cy="16.6" r="3.1" fill="#22a06b"/></svg>';
    const HOLD_ICON =
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="6.6"/></svg>';
    const ARCHIVED_ICON =
      '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><circle cx="12" cy="12" r="7.5" fill="currentColor"/></svg>';
    const FOLDER_ICON =
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3.5 6.5h6l2 2h9v9.5h-17z"/></svg>';
    const INCLUDE_HOLD_ICON =
      '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><circle cx="5.2" cy="12" r="2.9" fill="#2f6feb"/><circle cx="11.1" cy="7.6" r="2.6" fill="#d99a2b"/><circle cx="11.1" cy="16.4" r="2.6" fill="#22a06b"/><circle cx="18" cy="12" r="3.1" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>';
    const ALL_SESSIONS_ICON =
      '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><circle cx="4.7" cy="12" r="2.5" fill="#2f6feb"/><circle cx="10" cy="7.4" r="2.3" fill="#d99a2b"/><circle cx="10" cy="16.6" r="2.3" fill="#22a06b"/><circle cx="16.7" cy="7.6" r="2.8" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="16.7" cy="16.4" r="2.8" fill="currentColor"/></svg>';
    const PRESET_PREFIX = 'preset:';
    const presetRole = (id) => `${PRESET_PREFIX}${id}`;
    const PRESET_DEFS = [
      { id: 'active', tokens: ['active'], label: 'filter.preset.active', tip: 'filter.preset.active.tip', icon: ACTIVE_ICON },
      { id: 'activeHold', tokens: ['active', 'hold'], label: 'filter.preset.activeHold', tip: 'filter.preset.activeHold.tip', icon: INCLUDE_HOLD_ICON },
      { id: 'all', tokens: ['active', 'hold', 'archived'], label: 'filter.preset.all', tip: 'filter.preset.all.tip', icon: ALL_SESSIONS_ICON },
      { id: 'hold', tokens: ['hold'], label: 'filter.preset.hold', tip: 'filter.preset.hold.tip', icon: HOLD_ICON },
      { id: 'archived', tokens: ['archived'], label: 'filter.preset.archived', tip: 'filter.preset.archived.tip', icon: ARCHIVED_ICON },
    ];
    const PRESET_MAP = new Map(PRESET_DEFS.map((preset) => [preset.id, preset]));
    const PRESET_ROLES = PRESET_DEFS.map((preset) => presetRole(preset.id));
    /**
     * Neither token present hides the matching rows. The attribute is always set
     * (possibly empty), and `[attr~="token"]` treats "hold archived" as two tokens.
     */
    const FILTER_CSS = [
      `html:not([${FILTER_ATTR}~="active"]) [data-row-key^="session:"]:not([class*="_archived"]):not(:has([data-status-lamp="hold"])):not(:has([data-status-lamp="hold-auto"])){display:none !important}`,
      `html:not([${FILTER_ATTR}~="archived"]) [data-row-key^="session:"][class*="_archived"]{display:none !important}`,
      `html:not([${FILTER_ATTR}~="hold"]) [data-row-key^="session:"]:has([data-status-lamp="hold"]){display:none !important}`,
      `html:not([${FILTER_ATTR}~="hold"]) [data-row-key^="session:"]:has([data-status-lamp="hold-auto"]){display:none !important}`,
      `[data-status-lamp-native-overflow]{display:none !important}`,
      `[data-status-lamp-native-archive]{display:none !important}`,
      // The hold icon marks our session-menu footer. The footer already supplies
      // the single separator above Hold; hide the shipped Archive's own separator.
      `div[role="presentation"]:has([data-status-lamp-menu-icon]) > [role="separator"]{display:none !important}`,
    ].join('');

    // ---- group pagination: the five-row budget counts filtered rows only ----
    // The shipped browser caps a group at its watermark before this filter runs, so
    // filtered-out rows consume slots and matching rows beyond the cap stay hidden.
    // While a filter is active this pass expands the group, caps the *matching* rows
    // at five and renders its own "show N more" row over the shipped one. Everything
    // fails open: an unexpected structure leaves the shipped browser alone.
    const GROUP_SECTION_SELECTOR = '[class*="groupSection"]';
    const NATIVE_OVERFLOW_SELECTOR = '[data-row-key^="overflow:"]';
    const NATIVE_OVERFLOW_HIDDEN_ATTR = 'data-status-lamp-native-overflow';
    const NATIVE_ARCHIVE_HIDDEN_ATTR = 'data-status-lamp-native-archive';
    const OWN_OVERFLOW_ATTR = 'data-status-lamp-overflow-row';
    const CAP_HIDDEN_ATTR = 'data-status-lamp-cap-hidden';
    const GROUP_ROW_CAP = 5;

    /** Elements owned by this group section, not by a nested child folder. */
    function ownGroupRows(section, selector) {
      return [...section.querySelectorAll(selector)]
        .filter((row) => row.closest(GROUP_SECTION_SELECTOR) === section);
    }

    /** The first element owned by this group section, skipping nested groups. */
    function ownGroupRow(section, selector) {
      for (const row of section.querySelectorAll(selector)) {
        if (row.closest(GROUP_SECTION_SELECTOR) === section) return row;
      }
      return null;
    }

    /** True when the row survives the current show set (mirrors the stylesheet). */
    function rowMatchesFilter(row, shows) {
      if (String(row.className).includes('_archived')) return shows.has('archived');
      if (row.querySelector('[data-status-lamp="hold"],[data-status-lamp="hold-auto"]') !== null) return shows.has('hold');
      return shows.has('active');
    }

    /** True when the shipped overflow control has revealed every row in its group. */
    function nativeOverflowExpanded(row) {
      const aria = row.getAttribute('aria-expanded');
      if (aria === 'true') return true;
      if (aria === 'false') return false;
      const label = typeof row.textContent === 'string' ? row.textContent : '';
      return label !== '' && !/\d/.test(label);
    }

    /** Whether any session-row or folder filter is active. */
    const filterIsActive = (shows) =>
      shows.has('activeFolders') || !(shows.has('active') && shows.has('hold') && shows.has('archived'));

    const FOLDER_HIDDEN_ATTR = 'data-status-lamp-folder-hidden';
    const ACTIVE_ROW_SHOWS = new Set(['active']);

    /** Hide a folder section without losing any inline display it already had. */
    function setFolderHidden(section, hidden) {
      if (hidden) {
        if (section.hasAttribute(FOLDER_HIDDEN_ATTR)) return;
        section.setAttribute(FOLDER_HIDDEN_ATTR, section.style.display || '');
        section.style.display = 'none';
      } else if (section.hasAttribute(FOLDER_HIDDEN_ATTR)) {
        section.style.display = section.getAttribute(FOLDER_HIDDEN_ATTR) || '';
        section.removeAttribute(FOLDER_HIDDEN_ATTR);
      }
    }

    let folderActivityProvider = null;

    function folderSectionKey(section) {
      for (const header of section.querySelectorAll('[data-row-key^="workspace:"]')) {
        if (header.closest(GROUP_SECTION_SELECTOR) !== section) continue;
        return header.getAttribute('data-row-key').slice('workspace:'.length);
      }
      return undefined;
    }

    /**
     * "Active folders only" hides a workspace group only when every Session
     * below it (including folded child workspaces) is inactive: not archived
     * and not held. The live provider reads complete Workspace membership,
     * because a folded group renders no session rows at all. The DOM fallback
     * keeps the old behavior for stripped-down clients and tests.
     */
    function applyFolderVisibility() {
      const sections = [...document.querySelectorAll(GROUP_SECTION_SELECTOR)];
      if (!showSet.has('activeFolders')) {
        for (const section of sections) setFolderHidden(section, false);
        return;
      }
      const activeKeys = folderActivityProvider && folderActivityProvider();
      if (activeKeys instanceof Set) {
        for (const section of sections) {
          const key = folderSectionKey(section);
          if (key === undefined) continue;
          setFolderHidden(section, !activeKeys.has(key));
        }
        return;
      }
      for (const section of sections) {
        const hasActive = ownGroupRows(section, '[data-row-key^="session:"]')
          .some((row) => rowMatchesFilter(row, ACTIVE_ROW_SHOWS));
        setFolderHidden(section, !hasActive);
      }
    }

    /** Test seam: `apply` installs the live reconciler here. */
    let reconcileGroupsForTest = null;

    /** The fresh-install view: active sessions only. */
    const defaultShowSet = () => new Set(['active']);

    /** Read the persisted show set, migrating 1.1.3 and pre-release values. */
    function readShowSet() {
      try {
        const raw = window.localStorage.getItem(FILTER_KEY);
        if (raw !== null) {
          const parsed = JSON.parse(raw);
          return new Set(
            Array.isArray(parsed) ? parsed.filter((token) => SHOW_TOKENS.includes(token)) : [],
          );
        }
        const legacyShow = window.localStorage.getItem(LEGACY_SHOW_KEY);
        if (legacyShow !== null) {
          const parsed = JSON.parse(legacyShow);
          const tokens = Array.isArray(parsed) ? parsed.filter((token) => SHOW_TOKENS.includes(token)) : [];
          // 1.1.3 always showed active sessions implicitly: keep that behaviour.
          return new Set(['active', ...tokens]);
        }
        const legacy = window.localStorage.getItem(LEGACY_FILTER_KEY);
        if (legacy === 'show') return new Set(ROW_SHOW_TOKENS);
        if (legacy === 'hold') return new Set(['active', 'hold']);
        return defaultShowSet();
      } catch {
        return defaultShowSet();
      }
    }

    /** Read the single-choice preset; infer it from an existing multi selection when possible. */
    function readFilterPreset(set) {
      try {
        const raw = window.localStorage.getItem(FILTER_PRESET_KEY);
        if (raw !== null && PRESET_MAP.has(raw)) return raw;
      } catch {
        /* Fall through to inference. */
      }
      const rows = ROW_SHOW_TOKENS.filter((token) => set.has(token));
      const match = PRESET_DEFS.find(
        (preset) => preset.tokens.length === rows.length && preset.tokens.every((token) => rows.includes(token)),
      );
      return match?.id ?? 'active';
    }

    /** Remember the original multi-select choice separately from combo mode. */
    function readFilterMulti(set) {
      try {
        const raw = window.localStorage.getItem(FILTER_MULTI_KEY);
        if (raw !== null) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) return new Set(parsed.filter((token) => ROW_SHOW_TOKENS.includes(token)));
        }
      } catch {
        /* Fall through to the effective set. */
      }
      return new Set([...set].filter((token) => ROW_SHOW_TOKENS.includes(token)));
    }

    /** Toggle one group in the show set, returning a new set. */
    const toggleShowToken = (set, token) => {
      const next = new Set(set);
      if (next.has(token)) next.delete(token);
      else next.add(token);
      return next;
    };

    /** Space-separated attribute value, stable order so CSS and tests can rely on it. */
    const showAttrValue = (set) => SHOW_TOKENS.filter((token) => set.has(token)).join(' ');

    let showSet = readShowSet();

    /** Mirror the show set onto the root element; the stylesheet keys off it. */
    function applyFilterAttribute() {
      document.documentElement.setAttribute(FILTER_ATTR, showAttrValue(showSet));
    }

    const inject = ['slots', 'locale', 'contextMenus', 'sessions', 'workspaces'];

    /**
     * Register the dictionaries, the two row seats and the hold menu action.
     * @param ctx - Client Cordis context.
     */
    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'status-lamp: dictionaries');
      const t = ctx.locale.bind(NS);
      const workspaceT = (key) => {
        try {
          return ctx.locale.bind('workspace')(key);
        } catch {
          return '';
        }
      };

      // Keep DSH's native Pin button untouched while replacing the native
      // Archive hover cell visually. Reusing the shipped `archive` id would
      // pre-empt the ui-workspace generator before its `pin` yield, so we add
      // our own entry and hide only the native archive glyph.
      const hideNativeArchiveButtons = () => {
        const labels = new Set([workspaceT('menu.archiveSession'), workspaceT('menu.unarchiveSession')]);
        labels.delete('');
        if (labels.size === 0) return;
        for (const button of document.querySelectorAll('[data-row-key^="session:"] button[aria-label]')) {
          if (labels.has(button.getAttribute('aria-label'))) button.setAttribute(NATIVE_ARCHIVE_HIDDEN_ATTR, '');
        }
      };

      // Workspace membership is authoritative for folder activity: a folded
      // group has no rendered session rows, but its WorkspaceView still lists
      // every session. A folder is inactive only when all of them are inactive.
      folderActivityProvider = () => {
        try {
          const workspaces = ctx.workspaces?.list?.getSnapshot?.();
          const sessions = ctx.sessions?.list?.getSnapshot?.();
          if (workspaces?.phase !== 'ready' || !Array.isArray(workspaces.items)) return null;
          if (sessions === undefined || sessions === null || typeof sessions.byId !== 'object') return null;
          const byId = sessions.byId ?? {};
          const archived = new Set(workspaces.archivedSessionIds ?? []);
          const now = clock.getSnapshot();
          const held = holdStore.getSnapshot();
          const isActive = (sessionId) => {
            // Archived/explicitly held sessions can be absent from the loaded
            // session summary map; they are still inactive. Check those facts
            // before failing open for an unknown auto-hold timestamp.
            if (archived.has(sessionId)) return false;
            if (held.explicit.has(sessionId)) return false;
            const summary = byId[sessionId];
            if (summary === undefined) return true; // incomplete snapshot: fail open
            return holdBy(held, sessionId, {
              updatedAt: typeof summary.updatedAt === 'number' ? summary.updatedAt : 0,
              blank: summary.blank === true,
              running: summary.running === true,
            }, now) === null;
          };
          const items = workspaces.items;
          const owned = new Set();
          const active = new Set();
          for (const workspace of items) {
            const sessionIds = Array.isArray(workspace.sessionIds) ? workspace.sessionIds : [];
            for (const id of sessionIds) owned.add(id);
            if (sessionIds.some(isActive)) active.add(workspace.workspaceId);
          }
          const allIds = Array.isArray(sessions.ids) ? sessions.ids : Object.keys(byId);
          if (allIds.some((id) => !owned.has(id) && isActive(id))) active.add('');

          // The workspace-tree view nests a folder under its nearest registered
          // ancestor. If a child is active, all of its ancestors are active too.
          const folderPath = (path) => {
            const windows = /^[A-Za-z]:[/\\]/.test(path) || path.startsWith('\\\\');
            return (windows ? path.replaceAll('\\', '/') : path).replace(/\/+$/, '');
          };
          const parentPath = (path, paths) => {
            const child = folderPath(path);
            let owner;
            let length = -1;
            for (const candidate of paths) {
              const root = folderPath(candidate);
              if (root.length > length && child !== root && child.startsWith(`${root}/`)) {
                owner = candidate;
                length = root.length;
              }
            }
            return owner;
          };
          const paths = items.map((workspace) => workspace.path);
          const byPath = new Map(items.map((workspace) => [workspace.path, workspace.workspaceId]));
          for (const workspace of items) {
            if (!active.has(workspace.workspaceId)) continue;
            let parent = parentPath(workspace.path, paths);
            for (let guard = 0; parent !== undefined && guard < items.length + 1; guard += 1) {
              const id = byPath.get(parent);
              if (id !== undefined) active.add(id);
              parent = parentPath(parent, paths);
            }
          }
          return active;
        } catch (error) {
          console.warn('[dsh-status-lamp] folder activity failed', error);
          return null;
        }
      };

      // Read one Session row without subscribing; menu resolution is outside React.
      const rowOf = (sessionId) => {
        const list = ctx.sessions.list.getSnapshot();
        const summary = list.byId[sessionId];
        if (summary === undefined) return undefined;
        return {
          updatedAt: typeof summary.updatedAt === 'number' ? summary.updatedAt : 0,
          blank: summary.blank === true,
          running: summary.running === true,
        };
      };

      ctx.slots.inject('sidebar.session.row.leading', () =>
        ctx.slots.register(
          {
            name: 'sidebar.session.row.leading',
            id: 'status-lamp',
            order: 0,
            label: () => t('state.idle'),
            locale: NS,
            inject: () => ({ holdStore }),
          },
          IdleStateLamp,
        ),
      );

      ctx.slots.inject('sidebar.session.row.trailing', () =>
        ctx.slots.register(
          {
            name: 'sidebar.session.row.trailing',
            id: 'status-lamp-archive',
            order: 0,
            label: () => t('state.archived'),
            locale: NS,
          },
          ArchivedStateLamp,
        ),
      );

      ctx.slots.inject('sidebar.workspaces.session.row.action', () =>
        ctx.slots.register(
          {
            name: 'sidebar.workspaces.session.row.action',
            id: 'status-lamp-hold',
            order: 150,
            label: () => t('menu.hold'),
            locale: NS,
            inject: () => ({
              holdStore,
              unarchive: (sessionId) => ctx.workspaces.unarchiveSession(sessionId),
            }),
          },
          HoldRowAction,
        ),
      );

      ctx.slots.inject('contextMenu.icon', () =>
        ctx.slots.register({ name: 'contextMenu.icon', key: 'status-lamp.hold' }, HoldMenuIcon),
      );
      ctx.slots.inject('contextMenu.icon', () =>
        ctx.slots.register({ name: 'contextMenu.icon', key: 'status-lamp.resume' }, ResumeMenuIcon),
      );

      ctx.effect(
        () =>
          ctx.contextMenus.register({
            id: 'status-lamp.hold',
            target: 'session',
            // The shipped Archive action is a footer action (order 600).
            // Order 599 puts Hold/Resume immediately above Archive. The
            // returned action must carry afterContent itself; contribution-level
            // flags are ignored by the DSH menu registry.
            order: 599,
            resolve: ({ sessionId }) => {
              const row = rowOf(sessionId);
              // A running Session cannot stay on hold: running always releases the
              // mark, so offering hold/resume here would be misleading.
              if (row !== undefined && row.running) return [];
              // Same clock the row seats read, so the menu and the lamp never
              // disagree about the five-day boundary by an instant.
              const reason = holdBy(holdStore.getSnapshot(), sessionId, row, clock.getSnapshot());
              return [
                {
                  id: reason === null ? 'hold' : 'resume',
                  label: t(reason === null ? 'menu.hold' : 'menu.resume'),
                  icon: { key: reason === null ? 'status-lamp.hold' : 'status-lamp.resume' },
                  afterContent: true,
                  run: () => {
                    if (reason === null) holdStore.hold(sessionId);
                    else holdStore.resume(sessionId, row?.updatedAt);
                    holdStore.prune(ctx.sessions.list.getSnapshot().ids);
                  },
                },
              ];
            },
          }),
        'status-lamp: hold menu action',
      );

      // ---- view-options filter rows (DOM-level, see the constants above) ----
      const ROW_ROLE_ATTR = 'data-status-lamp-filter-role';
      const NATIVE_ATTR = 'data-status-lamp-native-filter';
      const WRAP_ATTR = 'data-status-lamp-filter-wrap';

      let filterMode = 'combo';
      let filterPreset = readFilterPreset(showSet);
      let multiTokens = readFilterMulti(showSet);
      {
        const activeFolders = showSet.has('activeFolders');
        const presetTokens = PRESET_MAP.get(filterPreset)?.tokens ?? [];
        showSet = new Set([
          ...(filterMode === 'combo' ? presetTokens : multiTokens),
          ...(activeFolders ? ['activeFolders'] : []),
        ]);
      }

      const filterRoles = () => [
        ...(filterMode === 'combo' ? PRESET_ROLES : ROW_SHOW_TOKENS),
        'activeFolders',
      ];
      const rowChecked = (token) => {
        if (token.startsWith(PRESET_PREFIX)) {
          return filterMode === 'combo' && token.slice(PRESET_PREFIX.length) === filterPreset;
        }
        return showSet.has(token);
      };

      /** Localized label for one injected filter row. */
      const TOKEN_LABEL = {
        active: 'filter.active',
        hold: 'filter.hold',
        archived: 'filter.archived',
        activeFolders: 'filter.activeFolders',
      };
      const TOKEN_TIP = {
        active: 'filter.active.tip',
        hold: 'filter.hold.tip',
        archived: 'filter.archived.tip',
        activeFolders: 'filter.activeFolders.tip',
      };
      const TOKEN_ICON = {
        active: ACTIVE_ICON,
        hold: HOLD_ICON,
        archived: ARCHIVED_ICON,
        activeFolders: FOLDER_ICON,
      };
      for (const preset of PRESET_DEFS) {
        const role = presetRole(preset.id);
        TOKEN_LABEL[role] = preset.label;
        TOKEN_TIP[role] = preset.tip;
        TOKEN_ICON[role] = preset.icon;
      }
      /** Localized label for one show token. */
      const tokenLabel = (token) => t(TOKEN_LABEL[token]);
      /** Localized tooltip for one show token. */
      const tokenTip = (token) => t(TOKEN_TIP[token]);
      /** Icon for one show token. */
      const tokenIcon = (token) => TOKEN_ICON[token];

      /** Persist and apply the show set, then repaint both rows. */
      const setShowSet = (next) => {
        showSet = new Set(next);
        if (filterMode === 'multi') {
          multiTokens = new Set([...showSet].filter((token) => ROW_SHOW_TOKENS.includes(token)));
        }
        try {
          window.localStorage.setItem(FILTER_KEY, JSON.stringify([...showSet]));
          window.localStorage.setItem(FILTER_PRESET_KEY, filterPreset);
          window.localStorage.setItem(FILTER_MULTI_KEY, JSON.stringify([...multiTokens]));
        } catch {
          /* Filtering still works for this page load without storage. */
        }
        try {
          for (const section of document.querySelectorAll(GROUP_SECTION_SELECTOR)) {
            const state = groupPages.get(section);
            if (state !== undefined) state.uncapped = false;
          }
          applyFilterAttribute();
          refreshFilterRows();
          refreshMenuItemState();
          scheduleOverflowReconcile();
        } catch (error) {
          console.warn('[dsh-status-lamp] filter mode change failed', error);
        }
      };

      const clearInjectedRows = () => {
        for (const stale of document.querySelectorAll(`[${FILTER_ITEM_ATTR}]`)) {
          const wrap = stale.closest(`[${WRAP_ATTR}]`);
          (wrap ?? stale).remove();
          stale.remove();
        }
        for (const stale of document.querySelectorAll(`[${WORKSPACE_LABEL_ATTR}]`)) stale.remove();
      };

      const setFilterMode = (nextMode) => {
        clearInjectedRows();
        filterMode = nextMode === 'combo' ? 'combo' : 'multi';
        const activeFolders = showSet.has('activeFolders');
        const rows = filterMode === 'combo'
          ? (PRESET_MAP.get(filterPreset)?.tokens ?? [])
          : [...multiTokens];
        setShowSet([...rows, ...(activeFolders ? ['activeFolders'] : [])]);
      };

      const setFilterPreset = (presetId) => {
        const preset = PRESET_MAP.get(presetId);
        if (preset === undefined) return;
        filterPreset = presetId;
        const activeFolders = showSet.has('activeFolders');
        setShowSet([...preset.tokens, ...(activeFolders ? ['activeFolders'] : [])]);
      };

      /** One injected row: checkbox row for a filter option. */
      const refreshRow = (token) => {
        const node = document.querySelector(`[${ROW_ROLE_ATTR}="${token}"]`);
        if (node === null) return;
        const checked = rowChecked(token);
        const label = tokenLabel(token);
        const tip = tokenTip(token);
        if (node.getAttribute('aria-label') !== label) node.setAttribute('aria-label', label);
        if (node.title !== tip) node.title = tip;
        const iconHost = node.querySelector('[class*="itemIcon"]');
        const icon = tokenIcon(token);
        if (iconHost !== null && iconHost.innerHTML !== icon) iconHost.innerHTML = icon;
        const labelHost = node.querySelector('[class*="itemLabel"]');
        if (labelHost !== null && labelHost.textContent !== label) labelHost.textContent = label;
        let selectedClasses = [];
        try {
          selectedClasses = JSON.parse(node.dataset.statusLampSelectedClasses ?? '[]');
        } catch {
          selectedClasses = [];
        }
        for (const name of selectedClasses) node.classList.toggle(name, checked);
        const wrap = node.closest(`[${WRAP_ATTR}]`);
        if (wrap !== null) {
          let wrapSelected = [];
          try {
            wrapSelected = JSON.parse(wrap.dataset.statusLampWrapSelectedClasses ?? '[]');
          } catch {
            wrapSelected = [];
          }
          for (const name of wrapSelected) wrap.classList.toggle(name, checked);
        }
        for (const check of node.querySelectorAll('[class*="_check"]')) {
          const display = checked ? '' : 'none';
          if (check.style.display !== display) check.style.display = display;
        }
        const ariaChecked = checked ? 'true' : 'false';
        if (node.getAttribute('aria-checked') !== ariaChecked) node.setAttribute('aria-checked', ariaChecked);
      };

      /** Repaint both checkbox rows from the current show set. */
      const refreshFilterRows = () => {
        for (const token of filterRoles()) refreshRow(token);
      };

      /** Repaint the rows' checked state only (used after a re-render). */
      const refreshMenuItemState = () => {
        for (const token of filterRoles()) {
          const row = document.querySelector(`[${ROW_ROLE_ATTR}="${token}"]`);
          if (row === null) continue;
          const checked = rowChecked(token);
          for (const check of row.querySelectorAll('[class*="_check"]')) {
            const display = checked ? '' : 'none';
            if (check.style.display !== display) check.style.display = display;
          }
        }
      };

      // ---- group pagination: cap the filtered rows at five ----
      let groupTimer = null;
      /** Per-section pagination state: shipped row template, labels, own row. */
      const groupPages = new WeakMap();

      /** Undo our pagination for one section and collapse a group we expanded. */
      const restoreGroup = (section) => {
        for (const row of ownGroupRows(section, '[data-row-key^="session:"]')) {
          if (!row.hasAttribute(CAP_HIDDEN_ATTR)) continue;
          row.style.display = '';
          row.removeAttribute(CAP_HIDDEN_ATTR);
        }
        for (const row of ownGroupRows(section, NATIVE_OVERFLOW_SELECTOR)) {
          row.removeAttribute(NATIVE_OVERFLOW_HIDDEN_ATTR);
        }
        const state = groupPages.get(section);
        const nativeRow = ownGroupRow(section, NATIVE_OVERFLOW_SELECTOR);
        if (state !== undefined) {
          if (state.ownRow !== null && state.ownRow.parentNode !== null) state.ownRow.remove();
          if (nativeRow !== null) {
            nativeRow.style.display = '';
            nativeRow.removeAttribute(NATIVE_OVERFLOW_HIDDEN_ATTR);
            const label = typeof nativeRow.textContent === 'string' ? nativeRow.textContent : '';
            if (state.expanded && !/\d/.test(label)) {
              try {
                nativeRow.click();
              } catch {
                /* Restoring the shipped collapse is best effort. */
              }
            }
          }
        }
        groupPages.delete(section);
      };

      /**
       * Keep the five-row budget on the filtered rows: expand a group whose matching
       * rows the shipped watermark hides, hide matching rows past the cap, and offer
       * the rest through our own row cloned from the shipped one.
       */
      const reconcileGroups = () => {
        try {
          const active = filterIsActive(showSet);
          for (const section of document.querySelectorAll(GROUP_SECTION_SELECTOR)) {
            if (!active) {
              if (groupPages.has(section)) {
                restoreGroup(section);
              } else {
                for (const row of ownGroupRows(section, '[data-row-key^="session:"]')) {
                  if (!row.hasAttribute(CAP_HIDDEN_ATTR)) continue;
                  row.style.display = '';
                  row.removeAttribute(CAP_HIDDEN_ATTR);
                }
                for (const row of ownGroupRows(section, NATIVE_OVERFLOW_SELECTOR)) {
                  row.removeAttribute(NATIVE_OVERFLOW_HIDDEN_ATTR);
                }
              }
              continue;
            }
            let state = groupPages.get(section);
            const nativeRow = ownGroupRow(section, NATIVE_OVERFLOW_SELECTOR);
            if (state === undefined) {
              if (nativeRow === null) continue; // every row already rendered
              const template = nativeRow.cloneNode(true);
              template.removeAttribute(NATIVE_OVERFLOW_HIDDEN_ATTR);
              state = {
                template,
                expanded: nativeOverflowExpanded(nativeRow),
                lessText: null,
                ownRow: null,
                uncapped: false,
              };
              groupPages.set(section, state);
              if (!state.expanded) {
                try {
                  nativeRow.click();
                } catch {
                  /* The next pass sees whatever the shipped browser did. */
                }
                continue;
              }
            }
            // The shipped control reveals a watermark-sized page, not all rows:
            // click it repeatedly until its aria-expanded reports the complete list.
            if (nativeRow !== null && !nativeOverflowExpanded(nativeRow)) {
              try {
                nativeRow.click();
              } catch {
                /* A later pass retries after the next render. */
              }
              continue;
            }
            state.expanded = true;
            if (state.lessText === null && nativeRow !== null) {
              const label = typeof nativeRow.textContent === 'string' ? nativeRow.textContent : '';
              if (label !== '' && !/\d/.test(label)) state.lessText = label;
            }
            const rows = ownGroupRows(section, '[data-row-key^="session:"]');
            const matching = rows.filter((row) => rowMatchesFilter(row, showSet));
            const matchingSet = new Set(matching);
            for (const row of rows) {
              if (matchingSet.has(row) || !row.hasAttribute(CAP_HIDDEN_ATTR)) continue;
              row.style.display = '';
              row.removeAttribute(CAP_HIDDEN_ATTR);
            }
            for (let index = 0; index < matching.length; index += 1) {
              const row = matching[index];
              const hide = !state.uncapped && index >= GROUP_ROW_CAP;
              if (hide && !row.hasAttribute(CAP_HIDDEN_ATTR)) {
                row.setAttribute(CAP_HIDDEN_ATTR, '');
                row.style.display = 'none';
              } else if (!hide && row.hasAttribute(CAP_HIDDEN_ATTR)) {
                row.style.display = '';
                row.removeAttribute(CAP_HIDDEN_ATTR);
              }
            }
            const rest = matching.length - GROUP_ROW_CAP;
            const needsRow = state.uncapped || rest > 0;
            if (needsRow) {
              if (state.ownRow === null || state.ownRow.parentNode === null) {
                const own = state.template.cloneNode(true);
                own.setAttribute(OWN_OVERFLOW_ATTR, '');
                for (const name of ['data-row-key', 'id', 'role', 'aria-expanded', 'aria-controls', 'aria-haspopup']) {
                  own.removeAttribute(name);
                }
                own.style.display = '';
                if (nativeRow !== null && nativeRow.parentNode !== null) nativeRow.parentNode.insertBefore(own, nativeRow.nextSibling);
                else section.appendChild(own);
                state.ownRow = own;
              }
              const templateText = typeof state.template.textContent === 'string' ? state.template.textContent : '';
              const collapsedLabel = /\d/.test(templateText)
                ? templateText.replace(/\d+/, String(rest))
                : t('filter.more', { n: rest });
              const desired = state.uncapped
                ? state.lessText ?? (/\d/.test(templateText) ? templateText.replace(/\d+/, '0') : t('filter.less'))
                : collapsedLabel;
              if (state.ownRow.textContent !== desired) state.ownRow.textContent = desired;
              const expanded = state.uncapped ? 'true' : 'false';
              if (state.ownRow.getAttribute('aria-expanded') !== expanded) state.ownRow.setAttribute('aria-expanded', expanded);
              if (state.ownRow.style.display !== '') state.ownRow.style.display = '';
            } else if (state.ownRow !== null) {
              if (state.ownRow.parentNode !== null) state.ownRow.remove();
              state.ownRow = null;
            }
            // While the filter is active our row (or the cap) owns pagination.
            // The persistent attribute is backed by !important CSS, so a React
            // re-render cannot restore the native row beside our own row.
            if (nativeRow !== null) {
              nativeRow.setAttribute(NATIVE_OVERFLOW_HIDDEN_ATTR, '');
              if (nativeRow.style.display !== 'none') nativeRow.style.display = 'none';
            }
          }
          applyFolderVisibility();
          hideNativeArchiveButtons();
        } catch (error) {
          console.warn('[dsh-status-lamp] group pagination failed', error);
        }
      };

      // Test seam: the integration test drives the same pass with a fixture DOM.
      reconcileGroupsForTest = () => reconcileGroups();

      /** Coalesce sidebar mutations into one pagination pass. */
      const scheduleOverflowReconcile = () => {
        if (groupTimer !== null) return;
        groupTimer = window.setTimeout(() => {
          groupTimer = null;
          reconcileGroups();
        }, 60);
      };

      /**
       * Clone a shipped row so both injected rows inherit the native styling.
       * Shipped items are wrapped in a per-item element, so the wrapper is cloned
       * when present and the real row is the button inside it.
       */
      const buildRow = (anchor, parent, role) => {
        const wrapper = anchor.parentElement !== null && anchor.parentElement !== parent ? anchor.parentElement : null;
        const node = (wrapper ?? anchor).cloneNode(true);
        if ('style' in node) node.style.display = '';
        for (const element of [node, ...node.querySelectorAll('*')]) {
          if (!element.classList) continue;
          for (const name of [...element.classList]) {
            if (/_selected|_danger/.test(name)) element.classList.remove(name);
          }
          if (/_check/i.test(String(element.className))) element.style.display = 'none';
        }
        const row = wrapper === null ? node : node.querySelector('button[role="menuitem"]') ?? node;
        if ('style' in row) row.style.display = '';
        const selectedClasses = [...anchor.classList].filter((name) => /_selected/.test(name));
        if (selectedClasses.length > 0) {
          row.dataset.statusLampSelectedClasses = JSON.stringify(selectedClasses);
        }
        if (wrapper !== null) {
          const wrapSelected = [...wrapper.classList].filter((name) => /_selected/.test(name));
          if (wrapSelected.length > 0) node.dataset.statusLampWrapSelectedClasses = JSON.stringify(wrapSelected);
        }
        for (const name of [
          'id',
          'aria-haspopup',
          'aria-current',
          'aria-keyshortcuts',
          'aria-describedby',
          'aria-selected',
          'aria-checked',
        ]) {
          row.removeAttribute(name);
        }
        row.setAttribute(FILTER_ITEM_ATTR, '');
        row.setAttribute(ROW_ROLE_ATTR, role);
        if (wrapper !== null) node.setAttribute(WRAP_ATTR, '');
        return node;
      };

      /** Keep the "Filter workspaces" heading immediately above the last row. */
      const ensureWorkspaceLabel = (section, parent) => {
        const folderRow = parent.querySelector(`[${ROW_ROLE_ATTR}="activeFolders"]`);
        if (folderRow === null) return;
        const folderNode = siblingOf(folderRow, parent);
        let label = parent.querySelector(`[${WORKSPACE_LABEL_ATTR}]`);
        if (label === null) {
          label = section.cloneNode(true);
          label.setAttribute(WORKSPACE_LABEL_ATTR, '');
          for (const name of ['id', 'aria-controls', 'aria-labelledby', 'aria-describedby']) {
            label.removeAttribute(name);
          }
          label.textContent = t('filter.workspace');
        } else if (label.textContent !== t('filter.workspace')) {
          label.textContent = t('filter.workspace');
        }
        if (label.nextElementSibling !== folderNode) folderNode.before(label);
      };

      /** True while the rect is on screen; a menu sliding out of view fails this. */
      const onScreen = (rect) =>
        rect.width > 0 &&
        rect.height > 0 &&
        rect.right > 0 &&
        rect.bottom > 0 &&
        rect.left < (window.innerWidth || document.documentElement.clientWidth) &&
        rect.top < (window.innerHeight || document.documentElement.clientHeight);

      /** The bottom-most visible section label of the open view-options menu. */
      const visibleFilterSection = () => {
        const labels = [...document.querySelectorAll('[role="presentation"]')].filter(
          (element) =>
            !element.hasAttribute(WORKSPACE_LABEL_ATTR) &&
            /label/i.test(String(element.className)) &&
            onScreen(element.getBoundingClientRect()),
        );
        let section = null;
        let lowest = -Infinity;
        for (const label of labels) {
          const parent = label.parentElement;
          if (parent === null) continue;
          const hasVisibleItem = [...parent.querySelectorAll('button[role="menuitem"]')].some((button) =>
            onScreen(button.getBoundingClientRect()),
          );
          if (!hasVisibleItem) continue;
          const top = label.getBoundingClientRect().top;
          if (top > lowest) {
            lowest = top;
            section = label;
          }
        }
        return section;
      };

      /** The direct child of `parent` that contains `element` (shipped rows sit in wrappers). */
      const siblingOf = (element, parent) => {
        let node = element;
        while (node.parentElement !== null && node.parentElement !== parent) node = node.parentElement;
        return node;
      };

      /**
       * The direct children that belong to the section starting at `label`: the
       * shipped menu keeps every section's label and items as siblings in one
       * viewport, so a section ends at the next label or separator.
       */
      const sectionItems = (label) => {
        const items = [];
        let node = label.nextElementSibling;
        while (node !== null) {
          const isLabel =
            !node.hasAttribute(WORKSPACE_LABEL_ATTR) &&
            node.getAttribute('role') === 'presentation' &&
            /label/i.test(String(node.className));
          const isSeparator = /separator/i.test(String(node.className)) || node.getAttribute('role') === 'separator';
          if (isLabel || isSeparator) break;
          items.push(node);
          node = node.nextElementSibling;
        }
        return items;
      };

      /** Hide the shipped filter rows only: other sections keep their items visible. */
      const hideNativeRows = (items) => {
        for (const item of items) {
          if (item.hasAttribute(WORKSPACE_LABEL_ATTR)) continue;
          if (item.hasAttribute(WRAP_ATTR) || item.hasAttribute(FILTER_ITEM_ATTR)) continue;
          if (item.querySelector('[' + FILTER_ITEM_ATTR + ']') !== null) continue;
          if ('style' in item) item.style.display = 'none';
        }
      };

      /**
       * A shipped filter can persist a non-default choice from an earlier session
       * (for example "only archived"); reset it to "all conversations" so the two
       * checkboxes stay accurate. The middle shipped row is that default.
       */
      const resetShippedFilter = (nativeButtons) => {
        const defaultRow = nativeButtons[1] ?? null;
        if (defaultRow === null) return;
        const selected = nativeButtons.find((button) => /_selected/.test(String(button.className)));
        if (selected === undefined || selected === defaultRow) return;
        try {
          defaultRow.click();
        } catch {
          /* A failing reset only leaves the shipped filter as the user left it. */
        }
      };

      /**
       * Replace the shipped filter rows with our mode + option rows. Only the
       * items between the section label and the next label/separator are touched,
       * so the grouping and sorting buttons stay untouched.
       */
      const ensureFilterSection = () => {
        const section = visibleFilterSection();
        if (section === null) return;
        const parent = section.parentElement;
        if (parent === null) return;
        for (const stale of parent.querySelectorAll('[' + FILTER_ITEM_ATTR + ']')) {
          const role = stale.getAttribute(ROW_ROLE_ATTR);
          if (filterRoles().includes(role)) continue;
          const wrap = stale.closest('[' + WRAP_ATTR + ']');
          (wrap ?? stale).remove();
          stale.remove();
        }
        const items = sectionItems(section);
        const nativeButtons = items
          .flatMap((item) => [
            ...(item.matches('button[role="menuitem"]') ? [item] : []),
            ...item.querySelectorAll('button[role="menuitem"]'),
          ])
          .filter((button) => !button.hasAttribute(FILTER_ITEM_ATTR) && !button.closest('[' + WRAP_ATTR + ']'));
        if (nativeButtons.length === 0) return;
        for (const button of nativeButtons) button.setAttribute(NATIVE_ATTR, '');
        resetShippedFilter(nativeButtons);
        const selectedAnchor = nativeButtons.find((button) => /_selected/.test(String(button.className))) ?? nativeButtons[0];
        let anchorNode = siblingOf(section, parent);
        for (const token of filterRoles()) {
          if (parent.querySelector(`[${ROW_ROLE_ATTR}="${token}"]`) === null) {
            anchorNode.after(buildRow(selectedAnchor, parent, token));
          }
          const row = parent.querySelector(`[${ROW_ROLE_ATTR}="${token}"]`);
          if (row !== null) anchorNode = siblingOf(row, parent);
        }
        ensureWorkspaceLabel(section, parent);
        hideNativeRows(items);
        refreshFilterRows();
        refreshMenuItemState();
      };

      /**
       * Insert once the menu is positioned: a menu that just mounted still sits at
       * its pre-layout position, so retry briefly until both rows land or the menu
       * goes away. A failure here must never surface.
       */
      let retryTimer = null;
      const clearRetry = () => {
        if (retryTimer !== null) {
          window.clearTimeout(retryTimer);
          retryTimer = null;
        }
      };
      const ensureWithRetry = (attempt = 0) => {
        clearRetry();
        try {
          ensureFilterSection();
          const visibleRows = [...document.querySelectorAll('[' + FILTER_ITEM_ATTR + ']')].filter((node) =>
            onScreen(node.getBoundingClientRect()),
          );
          if (visibleRows.length >= filterRoles().length) return;
          if (attempt >= 6) return;
          retryTimer = window.setTimeout(() => ensureWithRetry(attempt + 1), 80);
        } catch (error) {
          console.warn('[dsh-status-lamp] filter row injection failed', error);
        }
      };

      /** Coalesce observer bursts into one injection pass. */
      let ensureTimer = null;
      const scheduleEnsure = () => {
        if (ensureTimer !== null) return;
        ensureTimer = window.setTimeout(() => {
          ensureTimer = null;
          ensureWithRetry();
        }, 50);
      };

      /** Re-insert the rows when a menu appears or re-renders while it is open. */
      const menuObserver = new MutationObserver((records) => {
        try {
          let added = false;
          for (const record of records) {
            for (const node of record.addedNodes) {
              if (node.nodeType !== 1 || !(node instanceof Element)) continue;
              added = true;
              if (node.matches(FILTER_MENU_SELECTOR) || node.querySelector(FILTER_MENU_SELECTOR) !== null) {
                scheduleEnsure();
                return;
              }
            }
          }
          if (added && document.querySelector(FILTER_MENU_SELECTOR) !== null) scheduleEnsure();
          if (added) scheduleOverflowReconcile();
        } catch (error) {
          console.warn('[dsh-status-lamp] view-options observer failed', error);
        }
      });

      /** Capture-phase toggle handler: survives React replacing the cloned rows. */
      const onDocumentClick = (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        const paginationRow = target.closest('[' + OWN_OVERFLOW_ATTR + ']');
        if (paginationRow !== null) {
          const section = paginationRow.closest(GROUP_SECTION_SELECTOR);
          const state = section === null ? undefined : groupPages.get(section);
          if (state === undefined) return;
          event.preventDefault();
          event.stopPropagation();
          state.uncapped = !state.uncapped;
          scheduleOverflowReconcile();
          return;
        }
        const ownRow = target.closest('[' + FILTER_ITEM_ATTR + ']');
        if (ownRow === null) return;
        event.preventDefault();
        event.stopPropagation();
        const token = ownRow.getAttribute(ROW_ROLE_ATTR);
        if (token === null) return;
        if (token.startsWith(PRESET_PREFIX)) {
          setFilterPreset(token.slice(PRESET_PREFIX.length));
          return;
        }
        if (!SHOW_TOKENS.includes(token)) return;
        setShowSet(toggleShowToken(showSet, token));
      };

      ctx.effect(() => {
        applyFilterAttribute();
        let style = document.getElementById(FILTER_STYLE_ID);
        const created = style === null;
        if (style === null) {
          style = document.createElement('style');
          style.id = FILTER_STYLE_ID;
          document.head.appendChild(style);
        }
        style.textContent = FILTER_CSS;
        return () => {
          if (created) style.remove();
          document.documentElement.removeAttribute(FILTER_ATTR);
        };
      }, 'status-lamp: filter styles');

      ctx.effect(() => {
        menuObserver.observe(document.body, { childList: true, subtree: true });
        ensureWithRetry();
        return () => {
          menuObserver.disconnect();
          clearRetry();
          if (ensureTimer !== null) window.clearTimeout(ensureTimer);
          for (const node of document.querySelectorAll(`[${FILTER_ITEM_ATTR}],[${WRAP_ATTR}]`)) node.remove();
        };
      }, 'status-lamp: filter menu rows');

      // Capture-phase delegation survives React replacing the cloned rows.
      ctx.effect(() => {
        document.addEventListener('click', onDocumentClick, true);
        return () => document.removeEventListener('click', onDocumentClick, true);
      }, 'status-lamp: filter row clicks');

      /**
       * The filter mode is a host preference, edited on the plugin detail page
       * and exposed to this browser half through the configForms service.
       */
      const setupFilterModePreference = (services) => {
        const forms = services.configForms;
        if (forms === undefined || typeof forms.get !== 'function') return;
        const form = forms.get(PREF_ENTRY_ID);
        if (form === undefined || typeof form.getSnapshot !== 'function' || typeof form.subscribe !== 'function') return;

        const readMode = () => (form.getSnapshot().value?.filterMode === 'multi' ? 'multi' : 'combo');
        const syncMode = () => {
          const next = readMode();
          if (next === filterMode) return;
          setFilterMode(next);
          ensureFilterSection();
        };
        services.effect(() => {
          const off = form.subscribe(syncMode);
          syncMode();
          return () => {
            if (typeof off === 'function') off();
          };
        }, 'status-lamp: filter mode preference');

        const PreferenceCard = () => {
          const snapshot = React.useSyncExternalStore(
            (listener) => form.subscribe(listener),
            () => form.getSnapshot(),
          );
          const mode = snapshot.value?.filterMode === 'multi' ? 'multi' : 'combo';
          const disabled = snapshot.status !== 'ready' || snapshot.writable !== true;
          const pick = (next) => {
            if (disabled || next === mode) return;
            try {
              Promise.resolve(form.set('filterMode', next)).catch(() => {});
            } catch {
              /* The host form reports write failures through its own snapshot. */
            }
          };
          const label = t('pref.label');
          return h(
            'div',
            { style: { padding: '4px 0' } },
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: '16px', padding: '8px 0' } },
              h(
                'div',
                { style: { flex: 1, minWidth: 0 } },
                h(
                  'div',
                  { style: { fontSize: '14px', lineHeight: '22px', color: 'var(--dsw-alias-label-primary)' } },
                  label,
                ),
                h(
                  'div',
                  {
                    style: {
                      marginTop: '4px',
                      fontSize: '12px',
                      lineHeight: 1.5,
                      color: 'var(--dsw-alias-label-tertiary)',
                    },
                  },
                  t('pref.hint'),
                ),
              ),
              SegmentedControl !== undefined
                ? h(SegmentedControl, {
                    id: 'status-lamp-filter-mode',
                    value: mode,
                    options: [
                      { value: 'multi', label: t('pref.multi') },
                      { value: 'combo', label: t('pref.combo') },
                    ],
                    onChange: pick,
                    label,
                    disabled,
                  })
                : h(
                    'div',
                    { role: 'group', 'aria-label': label, style: { display: 'inline-flex', gap: '6px' } },
                    ...['multi', 'combo'].map((value) =>
                      h(
                        'button',
                        {
                          key: value,
                          type: 'button',
                          disabled,
                          'aria-pressed': mode === value,
                          onClick: () => pick(value),
                          style: {
                            height: '32px',
                            padding: '0 14px',
                            border: 'none',
                            borderRadius: '16px',
                            background:
                              mode === value ? 'var(--dsw-alias-bg-module-platform)' : 'transparent',
                            color: 'var(--dsw-alias-label-primary)',
                            font: 'inherit',
                            fontSize: '13px',
                            cursor: disabled ? 'default' : 'pointer',
                          },
                        },
                        t(value === 'multi' ? 'pref.multi' : 'pref.combo'),
                      ),
                    ),
                  ),
            ),
          );
        };

        const register = () =>
          services.slots.inject('plugins.bundle.config', () =>
            services.slots.register(
              { name: 'plugins.bundle.config', key: PREF_SLOT_KEY, locale: NS },
              PreferenceCard,
            ),
          );
        if (typeof forms.whileServed === 'function') {
          services.effect(
            () => forms.whileServed([PREF_ENTRY_ID], register),
            'status-lamp: filter preference page',
          );
        } else {
          register();
        }
      };
      if (typeof ctx.inject === 'function') ctx.inject(['configForms'], setupFilterModePreference);

      // A language switch rebuilds the rows with the active locale's copy.
      ctx.effect(
        () =>
          ctx.locale.subscribe(() => {
            try {
              for (const node of document.querySelectorAll(`[${FILTER_ITEM_ATTR}],[${WRAP_ATTR}]`)) node.remove();
              ensureWithRetry();
              hideNativeArchiveButtons();
            } catch (error) {
              console.warn('[dsh-status-lamp] filter rows locale refresh failed', error);
            }
          }),
        'status-lamp: filter rows locale',
      );

      ctx.effect(() => {
        scheduleOverflowReconcile();
        return () => {
          reconcileGroupsForTest = null;
          if (groupTimer !== null) {
            window.clearTimeout(groupTimer);
            groupTimer = null;
          }
          for (const section of document.querySelectorAll(GROUP_SECTION_SELECTOR)) {
            setFolderHidden(section, false);
            if (groupPages.has(section)) restoreGroup(section);
          }
          for (const button of document.querySelectorAll(`[${NATIVE_ARCHIVE_HIDDEN_ATTR}]`)) {
            button.removeAttribute(NATIVE_ARCHIVE_HIDDEN_ATTR);
          }
          folderActivityProvider = null;
        };
      }, 'status-lamp: group pagination');

      // Workspace membership changes can change a folded folder's activity.
      ctx.effect(() => {
        const source = ctx.workspaces?.list;
        const off = source !== undefined && typeof source.subscribe === 'function'
          ? source.subscribe(scheduleOverflowReconcile)
          : undefined;
        return () => {
          if (typeof off === 'function') off();
        };
      }, 'status-lamp: folder membership');

      // Hold changes can change whether a folder is active.
      ctx.effect(() => {
        const offHold = holdStore.subscribe(scheduleOverflowReconcile);
        return () => {
          if (typeof offHold === 'function') offHold();
        };
      }, 'status-lamp: folder re-filter');

      // The five-day rule moves sessions between groups as time passes.
      ctx.effect(() => {
        const off = clock.subscribe(() => scheduleOverflowReconcile());
        return () => {
          if (typeof off === 'function') off();
        };
      }, 'status-lamp: overflow clock');

      // Keep stored marks in step with the Host's list: drop dead ids once the
      // list is ready, and release marks for Sessions that are running again.
      ctx.effect(() => {
        let pruned = false;
        const reconcile = () => {
          try {
            const snapshot = ctx.sessions.list.getSnapshot();
            const ids = Array.isArray(snapshot.ids) ? snapshot.ids : [];
            if (!pruned && ids.length > 0) {
              pruned = true;
              holdStore.prune(ids);
            }
            const running = new Set();
            const byId = snapshot.byId === undefined ? {} : snapshot.byId;
            for (const id of ids) if (byId[id]?.running === true) running.add(id);
            holdStore.releaseRunning(running);
            scheduleOverflowReconcile();
          } catch (error) {
            console.warn('[dsh-status-lamp] hold mark reconcile failed', error);
          }
        };
        reconcile();
        const source = ctx.sessions.list;
        const off = typeof source.subscribe === 'function' ? source.subscribe(reconcile) : undefined;
        return () => {
          if (typeof off === 'function') off();
        };
      }, 'status-lamp: reconcile hold marks');
    }

    return {
      inject,
      apply,
      /** Pure helpers exposed for the smoke test; no behaviour depends on them. */
      __test: {
        readShowSet,
        toggleShowToken,
        showAttrValue,
        rowMatchesFilter,
        filterIsActive,
        readFilterPreset,
        readFilterMulti,
        reconcileGroups: () => reconcileGroupsForTest?.(),
      },
    };
  },
});
