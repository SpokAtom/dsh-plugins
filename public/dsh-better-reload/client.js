/**
 * Client half of dsh-better-reload.
 *
 * Modified from dsh-restart-refresh 0.6.4 (MIT, Copyright (c) 2026 G-TY).
 * This file has been changed for dsh-better-reload; see CREDITS.md and NOTICE.md.
 *
 * 两个图标、两件事：
 *
 * - 侧栏 DSH 标志右边的两个图标：**刷新**（环形箭头）走宿主 `hmr.reconcileProfile()`
 *   换掉文件有改动的插件，然后重建页面，正在进行的回合/队列/草稿都保留；
 *   **重启**（双环绕箭头）关掉并重新打开整个桌面应用，用于必须换进程的改动。
 *   重启沿用 dsh-restart-refresh 的防误触设计：第一下只弹出小红键，再点才执行。
 *
 * 没有「退出」按钮；对话头部也不放按钮。
 *
 * The shell offers no slot in the brand row (`sidebar.brand.mark` and
 * `sidebar.brand.name` are taken by the official lockup), so the two brand
 * buttons are appended to `[class*="logoRow"]` and re-attached when React repaints it.
 */
window.__ModuleLoader__.load({
  id: '@spokatom/dsh-better-reload',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const API = '/dsh-better-reload'

    // The DSH client paints `<html lang="zh-CN">`; anything that is not Chinese
    // falls back to English rather than to Chinese, so a ja/ko/fr user gets a
    // readable UI instead of the wrong language.
    const detectZh = () => {
      const tag = typeof document !== 'undefined' ? String(document.documentElement?.lang ?? '') : ''
      if (/^zh(-|$)/i.test(tag)) return true
      if (tag !== '' && !/^en(-|$)/i.test(tag)) return false
      const first = Array.isArray(navigator?.languages) ? navigator.languages[0] : navigator?.language
      return typeof first === 'string' && /^zh(-|$)/i.test(first)
    }

    const COPY = detectZh()
      ? {
          restart: '重启 DSH',
          restartConfirmTitle: '重启 DSH？',
          restartConfirmText: '正在进行的对话会中断，重开后可从侧栏继续。',
          restartConfirmOk: '重启',
          reload: '刷新',
          reloadHint: '热重载插件并重建页面',
          reloadConfirmTitle: '刷新插件与界面？',
          reloadConfirmText: '会重载文件有改动的插件，然后重建页面；正在进行的回合不受影响。',
          reloadConfirmOk: '刷新',
          cancel: '取消',
          working: '处理中…',
          actionFailed: '操作失败',
          notDesktop: '这个按钮只在桌面端可用，这里是浏览器里的网页版',
          reloading: '正在换代码…',
          reloaded: '已换上新代码，页面即将重建',
          restartNeeded: '这次改动要重新打开应用才生效',
          slow: '换代码还没结束，稍等再点一次',
          reloadFailed: '换代码失败',
          settings: '刷新与重启',
          settingsIntro: '侧栏 DSH 标志右侧两个图标：刷新（热重载插件并重建页面）、重启。',
          confirmDangerLabel: '重启先点两下',
          confirmDangerHint: '第一下只弹出小红键，再点它才真的执行，避免误触。',
          confirmReloadLabel: '刷新前先确认',
          confirmReloadHint: '重载插件代码并重建页面前弹一次确认。',
          rebuildLabel: '刷新后重建页面',
          rebuildHint: '关掉的话，插件代码会被替换，但页面停在旧的，需要自己刷新。',
          logLabel: '重启日志',
          shortcutRefresh: '刷新插件与界面（热重载）',
          shortcutRestart: '重启 DSH',
        }
      : {
          restart: 'Restart DSH',
          restartConfirmTitle: 'Restart DSH?',
          restartConfirmText: 'The running turn is interrupted; reopen and continue from the sidebar.',
          restartConfirmOk: 'Restart',
          reload: 'Refresh',
          reloadHint: 'Hot-reload plugins and rebuild the page',
          reloadConfirmTitle: 'Refresh plugins and UI?',
          reloadConfirmText: 'Reloads plugins whose files changed, then rebuilds the page; the running turn is not interrupted.',
          reloadConfirmOk: 'Refresh',
          cancel: 'Cancel',
          working: 'Working…',
          actionFailed: 'Action failed',
          notDesktop: 'This button only works in the desktop app; this is the browser version',
          reloading: 'Replacing…',
          reloaded: 'New code is in place; the page is about to rebuild',
          restartNeeded: 'This change needs the app reopened before it can apply',
          slow: 'The swap is still running; press again shortly',
          reloadFailed: 'Replacing the plugin code failed',
          settings: 'Refresh & restart',
          settingsIntro: 'Right of the sidebar mark: refresh (hot-reload plugins and rebuild the page) and restart.',
          confirmDangerLabel: 'Two taps to restart',
          confirmDangerHint: 'The first tap only pops a small red key; press that to act.',
          confirmReloadLabel: 'Ask before refreshing',
          confirmReloadHint: 'One confirmation before reloading plugin code and rebuilding the page.',
          rebuildLabel: 'Rebuild the page after the refresh',
          rebuildHint: 'When off, the code is replaced but the page stays old until you reload it yourself.',
          logLabel: 'Restart log',
          shortcutRefresh: 'Refresh plugins and UI (hot reload)',
          shortcutRestart: 'Restart DSH',
        }

    const t = (key) => (COPY[key] === undefined ? key : COPY[key])

    // ---------------------------------------------------------------- shared state

    const store = {
      settings: { confirmRestart: true, confirmReload: false, rebuildAfterReload: true },
      desktop: false,
      hmr: false,
      loaded: false,
      error: null,
      listeners: new Set(),
    }

    const emit = () => {
      for (const listener of [...store.listeners]) {
        try {
          listener()
        } catch {
          // A throwing view must not stop the others.
        }
      }
    }

    // 悬停提示末尾的快捷键文案，来自 DSH shortcuts 服务的 catalog（用户改键位后会跟着变）。
    // 没有 shortcuts 服务（或没有绑定）时保持空串，提示里就不显示快捷键。
    const shortcutLabels = { refresh: '', restart: '' }

    const request = async (path, init) => {
      const response = await fetch(`${API}${path}`, init)
      let body = null
      try {
        body = await response.json()
      } catch {
        body = null
      }
      return { response, body }
    }

    const refreshState = async () => {
      try {
        const { body } = await request('/state')
        if (body !== null && body.ok === true) {
          store.settings = { ...store.settings, ...(body.settings ?? {}) }
          store.desktop = Boolean(body.desktop)
          store.hmr = Boolean(body.hmr)
          store.error = null
        } else {
          store.error = body?.message ?? 'state'
        }
      } catch (error) {
        store.error = String(error?.message ?? error)
      }
      store.loaded = true
      emit()
    }

    const saveSettings = async (patch) => {
      const { body } = await request('/settings', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(patch),
      })
      if (body === null || body.ok !== true) throw new Error(body?.message ?? 'settings')
      store.settings = { ...store.settings, ...(body.settings ?? {}) }
      emit()
      return store.settings
    }

    const post = async (path) => {
      const { body } = await request(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      })
      return body
    }

    // ---------------------------------------------------------------- visuals

    // 图标统一用 DSH 产品图标规范：16×16 viewBox、fill=none、stroke=currentColor、
    // stroke-width 1、vector-effect=non-scaling-stroke。
    // 两枚图标对调：
    // - 刷新：原来重启那枚自绘的双环绕箭头（顺时针一圈 + 回环，两个箭头）。
    // - 重启：原刷新的 DSH 原生 `refresh-outline`（Regular）字形，路径原样取自
    //   @deepseek-ai/dsh-client-ui-primitives/src/client/icons/artwork.ts。
    const ICON_REFRESH =
      '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke-width="1" aria-hidden="true">' +
      '<path vector-effect="non-scaling-stroke" d="M2 8a6 6 0 0 1 6-6 6.5 6.5 0 0 1 4.49 1.83L14 5.33" stroke="currentColor"></path>' +
      '<path vector-effect="non-scaling-stroke" d="M14 2v3.33h-3.33" stroke="currentColor"></path>' +
      '<path vector-effect="non-scaling-stroke" d="M14 8a6 6 0 0 1-6 6 6.5 6.5 0 0 1-4.49-1.83L2 10.67" stroke="currentColor"></path>' +
      '<path vector-effect="non-scaling-stroke" d="M5.33 10.67H2v3.33" stroke="currentColor"></path></svg>'

    const ICON_RESTART =
      '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke-width="1" aria-hidden="true">' +
      '<path vector-effect="non-scaling-stroke" d="M14.5001 8C14.5 9.28552 14.1188 10.5422 13.4045 11.611C12.6903 12.6799 11.6752 13.5129 10.4875 14.0049C9.29982 14.4968 7.99295 14.6255 6.73212 14.3747C5.4713 14.124 4.31314 13.505 3.4041 12.596C2.49514 11.687 1.87614 10.5288 1.62537 9.26798C1.37459 8.00716 1.50331 6.70028 1.99525 5.51261C2.48719 4.32494 3.32025 3.30981 4.3891 2.59557C5.45795 1.88134 6.71458 1.50008 8.0001 1.5C9.9001 1.5 11.7001 2.3 13.0001 3.6L14.5001 5.1" stroke="currentColor"></path>' +
      '<path vector-effect="non-scaling-stroke" d="M14.4999 1.5V5.1H10.8999" stroke="currentColor"></path></svg>'

    const BUTTON_STYLE = [
      'flex:0 0 auto',
      'width:26px',
      'height:26px',
      'display:inline-flex',
      'align-items:center',
      'justify-content:center',
      'padding:0',
      'border:0',
      'border-radius:7px',
      'background:transparent',
      'color:inherit',
      'opacity:.7',
      'cursor:pointer',
      'line-height:1',
      'transition:opacity .12s ease, background-color .12s ease',
    ].join(';')

    const TOOLTIP_STYLE = [
      'position:fixed',
      'z-index:2147483000',
      'display:flex',
      'flex-direction:column',
      'gap:1px',
      'max-width:240px',
      'padding:5px 9px',
      'border-radius:7px',
      'background:#1f2328',
      'color:#fff',
      'font-size:11.5px',
      'line-height:1.35',
      'white-space:nowrap',
      'box-shadow:0 6px 18px rgba(0,0,0,.28)',
      'pointer-events:none',
    ].join(';')

    const CONFIRM_STYLE = [
      'position:fixed',
      'z-index:2147483001',
      'transform:translateX(-50%)',
      'display:inline-flex',
      'align-items:center',
      'justify-content:center',
      'padding:5px 14px',
      'border-radius:7px',
      'border:1px solid #b91c1c',
      'background:#dc2626',
      'color:#fff',
      'font-size:11.5px',
      'font-weight:600',
      'line-height:1.35',
      'white-space:nowrap',
      'cursor:pointer',
      'box-shadow:0 8px 20px rgba(185,28,28,.32)',
    ].join(';')

    /** Same lag the shell's title bar uses before showing a plate. */
    const TIP_DELAY_MS = 600

    /** The brand row clips its children, so overlays live on `document.body`. */
    const rectOf = (element) => {
      if (typeof element.getBoundingClientRect !== 'function') {
        return { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }
      }
      return element.getBoundingClientRect()
    }

    // ---------------------------------------------------------------- brand buttons

    /**
     * One icon button plus its black tooltip and its red confirmation card.
     * Built with plain DOM because it lives outside every slot the shell offers.
     *
     * @param spec - `{ icon, label, hint, confirmTitle, confirmText, confirmOk,
     *   onRun, align }`, where `onRun` does the actual Host call.
     */
    function createIconButton(spec) {
      const wrap = document.createElement('span')
      wrap.style.cssText = 'position:relative;display:inline-flex;align-items:center'

      const button = document.createElement('button')
      button.type = 'button'
      button.setAttribute('role', 'button')
      button.setAttribute('aria-label', spec.label)
      button.style.cssText = BUTTON_STYLE
      button.innerHTML = spec.icon
      if (spec.id) button.dataset[spec.id] = 'true'

      const tooltip = document.createElement('span')
      let tipTimer = null
      tooltip.style.cssText = `${TOOLTIP_STYLE};transform:translateX(-50%)`
      tooltip.style.display = 'none'
      const tipRight = spec.tipAlign === 'right'
      if (tipRight) tooltip.style.transform = 'translateX(-100%)'
      const tipMain = document.createElement('span')
      tipMain.textContent = spec.label
      tooltip.appendChild(tipMain)
      if (spec.hint) {
        const tipHint = document.createElement('span')
        tipHint.style.cssText = 'opacity:.62;font-size:10.5px'
        tipHint.textContent = spec.hint
        tooltip.appendChild(tipHint)
      }

      // 快捷键接在提示文字后面（最后一行）。文案在每次显示前从 catalog 重新取，
      // 这样在「设置 → 快捷键」里改过键位，提示也会跟着变。
      const tipShortcut = document.createElement('span')
      tipShortcut.style.cssText = 'opacity:.78;font-size:10.5px;font-variant-numeric:tabular-nums'
      tipShortcut.style.display = 'none'
      tooltip.appendChild(tipShortcut)
      const syncShortcut = () => {
        const value = typeof spec.shortcut === 'function' ? spec.shortcut() : spec.shortcut
        const label = typeof value === 'string' ? value : ''
        tipShortcut.textContent = label
        tipShortcut.style.display = label === '' ? 'none' : ''
      }

      const showTipNow = () => {
        syncShortcut()
        const rect = rectOf(button)
        const parent = document.body ?? wrap
        if (parent !== tooltip && typeof parent.appendChild === 'function') parent.appendChild(tooltip)
        const center = tipRight ? rect.right : rect.left + rect.width / 2
        tooltip.style.left = `${Math.round(center)}px`
        tooltip.style.top = `${Math.round(rect.bottom + 6)}px`
        tooltip.style.display = 'flex'
        // Keep the plate on screen when the button sits near an edge.
        const viewport = typeof window !== 'undefined' && typeof window.innerWidth === 'number' ? window.innerWidth : 0
        if (viewport > 0 && typeof tooltip.getBoundingClientRect === 'function') {
          const box = tooltip.getBoundingClientRect()
          if (box.width > 0) {
            let shift = 0
            if (box.right > viewport - 8) shift = box.right - (viewport - 8)
            else if (box.left < 8) shift = box.left - 8
            if (shift !== 0) tooltip.style.left = `${Math.round(center - shift)}px`
          }
        }
      }
      // Like the shell's own title bar buttons: the plate only appears after the
      // pointer has settled, so brushing past the row does not flash a tip.
      const showTip = () => {
        if (tipTimer !== null) clearTimeout(tipTimer)
        tipTimer = setTimeout(() => {
          tipTimer = null
          showTipNow()
        }, TIP_DELAY_MS)
      }
      const hideTip = () => {
        if (tipTimer !== null) {
          clearTimeout(tipTimer)
          tipTimer = null
        }
        tooltip.style.display = 'none'
        if (tooltip.parentElement !== null) tooltip.remove()
      }
      const setHover = (on) => {
        button.style.background = on ? 'rgba(0,0,0,.05)' : 'transparent'
        button.style.opacity = on ? '1' : '.7'
      }
      button.addEventListener('pointerenter', () => {
        setHover(true)
        showTip()
      })
      button.addEventListener('pointerleave', () => {
        setHover(false)
        hideTip()
      })
      button.addEventListener('focus', showTip)
      button.addEventListener('blur', hideTip)

      wrap.appendChild(button)

      let card = null
      let running = false
      let zone = null
      let cardTimer = null

      const outside = (event) => {
        if (card === null) return
        if (card.contains?.(event.target) === true) return
        if (event.target === button || button.contains?.(event.target) === true) return
        closeCard()
      }
      const onKey = (event) => {
        if (event.key === 'Escape') closeCard()
      }
      // Walk away from the button and the key quietly folds away: no need to
      // aim at a specific spot to dismiss it.
      const onMove = (event) => {
        if (card === null || zone === null) return
        const x = event.clientX
        const y = event.clientY
        if (typeof x !== 'number' || typeof y !== 'number') return
        if (x < zone.left || x > zone.right || y < zone.top || y > zone.bottom) closeCard()
      }

      const closeCard = () => {
        if (card !== null) {
          if (card.parentElement !== null) card.remove()
          card = null
        }
        zone = null
        if (cardTimer !== null) {
          clearTimeout(cardTimer)
          cardTimer = null
        }
        if (typeof document.removeEventListener === 'function') {
          document.removeEventListener('pointerdown', outside, true)
          document.removeEventListener('keydown', onKey, true)
          document.removeEventListener('pointermove', onMove, true)
        }
      }

      const run = async (okButton) => {
        if (running) return
        running = true
        closeCard()
        if (okButton) okButton.disabled = true
        try {
          await spec.onRun()
          // On success the helper closes the app in a moment; keep it busy so a
          // second press cannot queue another shutdown in the remaining window.
        } catch (error) {
          running = false
          if (typeof window !== 'undefined') {
            window.alert(`${t('actionFailed')}：${String(error?.message ?? error)}`)
          }
        }
      }

      const openCard = () => {
        if (card !== null) {
          closeCard()
          return
        }
        hideTip()
        const rect = rectOf(button)
        // One small red key, about the size of the tooltip plate above: press it
        // to go through, press anywhere else (or Esc) to back out.
        const confirm = document.createElement('button')
        confirm.type = 'button'
        confirm.setAttribute('data-dsh-better-reload-confirm', spec.id ?? 'true')
        confirm.textContent = spec.confirmOk
        confirm.style.cssText = `${CONFIRM_STYLE};left:${Math.round(rect.left + rect.width / 2)}px;top:${Math.round(rect.bottom + 6)}px`
        confirm.addEventListener('click', (event) => {
          event.preventDefault()
          event.stopPropagation()
          void run(confirm)
        })
        // The brand row sits in the window drag region; keep clicks inside.
        for (const type of ['pointerdown', 'mousedown']) {
          confirm.addEventListener(type, (event) => event.stopPropagation())
        }
        const parent = document.body ?? wrap
        if (typeof parent.appendChild === 'function') parent.appendChild(confirm)
        // Nudge the key back inside the window when it would hang off an edge.
        const viewport = typeof window !== 'undefined' && typeof window.innerWidth === 'number' ? window.innerWidth : 0
        if (viewport > 0 && typeof confirm.getBoundingClientRect === 'function') {
          const box = confirm.getBoundingClientRect()
          if (box.width > 0) {
            let shift = 0
            if (box.right > viewport - 8) shift = box.right - (viewport - 8)
            else if (box.left < 8) shift = box.left - 8
            if (shift !== 0) {
              confirm.style.left = `${Math.round(rect.left + rect.width / 2 - shift)}px`
            }
          }
        }
        card = confirm
        // Stay-open zone: the button, the key, and a little slack around both.
        const key = rectOf(confirm)
        zone = {
          left: Math.min(rect.left, key.left) - 28,
          right: Math.max(rect.right, key.right) + 28,
          top: Math.min(rect.top, key.top) - 18,
          bottom: Math.max(rect.bottom, key.bottom) + 22,
        }
        // Safety net: even if the pointer never moves, it folds away by itself.
        cardTimer = setTimeout(() => closeCard(), 5000)
        if (typeof document.addEventListener === 'function') {
          document.addEventListener('pointerdown', outside, true)
          document.addEventListener('keydown', onKey, true)
          document.addEventListener('pointermove', onMove, true)
        }
      }

      button.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        hideTip()
        const skipConfirm = typeof spec.skipConfirm === 'function'
          ? spec.skipConfirm()
          : store.settings.confirmRestart === false
        if (skipConfirm) {
          void run(null)
          return
        }
        openCard()
      })
      // Keep the press off the drag region.
      button.addEventListener('pointerdown', (event) => event.stopPropagation())
      button.addEventListener('mousedown', (event) => event.stopPropagation())

      return {
        wrap,
        dispose() {
          hideTip()
          closeCard()
        },
      }
    }

    const callLifecycle = async (path) => {
      const body = await post(path)
      if (body === null || body.ok !== true) {
        // The Host answers in Chinese; a non-Chinese UI shows the localized text.
        const message = body?.code === 'not-desktop' ? t('notDesktop') : body?.message
        throw new Error(message ?? t('actionFailed'))
      }
      return body
    }

    const restartAction = () => callLifecycle('/restart')

    // 刷新：先走宿主 hmr 换掉文件有改动的插件，再重建页面。
    const reloadAction = async () => {
      const body = await post('/reload')
      if (body !== null && (body.code === 'busy' || body.code === 'slow')) {
        if (typeof window !== 'undefined') window.alert(t('slow'))
        return
      }
      if (body === null || body.ok !== true) throw new Error(body?.message ?? 'reload')
      if (body.restartReason || (Array.isArray(body.pending) && body.pending.length > 0)) {
        if (typeof window !== 'undefined') window.alert(t('restartNeeded'))
        return
      }
      if (store.settings.rebuildAfterReload) {
        window.setTimeout(() => window.location.reload(), 350)
      }
    }

    const findBrandRow = () => {
      if (typeof document === 'undefined') return null
      const row = document.querySelector('[class*="logoRow"]')
      // Duck-typed on purpose: the shell's DOM may be a fake in tests, and a
      // shadow-DOM host would fail an `instanceof HTMLElement` check here.
      return row !== null && typeof row === 'object' && typeof row.appendChild === 'function' ? row : null
    }

    /**
     * The shell paints the brand row from React, so appended nodes survive only
     * until the next render. Re-attach on a slow interval instead of a subtree
     * observer: the row is cheap to find and the page repaints often.
     */
    const mountBrandButtons = () => {
      if (typeof document === 'undefined') return () => {}
      let host = null
      let timer = null

      // 同名旧实例（例如包名变更后残留在客户端图里的旧模块）也会往这里挂一组按钮。
      // 用一个窗口级 owner token 做「最后挂载者生效」：自己不是最新就不再挂，
      // 并把其它实例挂出来的 host 隐藏（旧代码不认识这个 token，只能这样压住）。
      const OWNER_KEY = '__dshBetterReloadBrandOwner'
      const token = Math.random().toString(36).slice(2) + Date.now()
      try { window[OWNER_KEY] = token } catch (error) {}

      const isOwner = () => {
        try { return window[OWNER_KEY] === token } catch (error) { return true }
      }

      const hideStaleHosts = () => {
        try {
          document.querySelectorAll('[data-dsh-better-reload-brand]').forEach((node) => {
            if (node !== host) {
              node.style.setProperty('display', 'none', 'important')
              node.setAttribute('aria-hidden', 'true')
            }
          })
        } catch (error) {}
      }

      const create = () => {
        const host = document.createElement('span')
        // Nudged down a hair so the glyphs sit on the wordmark's optical centre.
        host.style.cssText =
          'display:inline-flex;align-items:center;gap:2px;margin-left:8px;transform:translateY(3px)'
        host.dataset.dshBetterReloadBrand = 'true'

        const refresh = createIconButton({
          icon: ICON_REFRESH,
          label: t('reload'),
          hint: t('reloadHint'),
          shortcut: () => shortcutLabels.refresh,
          confirmTitle: t('reloadConfirmTitle'),
          confirmText: t('reloadConfirmText'),
          confirmOk: t('reloadConfirmOk'),
          onRun: reloadAction,
          id: 'dshBetterReloadRefresh',
          align: 'left',
          skipConfirm: () => store.settings.confirmReload !== true,
        })
        const restart = createIconButton({
          icon: ICON_RESTART,
          label: t('restart'),
          shortcut: () => shortcutLabels.restart,
          confirmTitle: t('restartConfirmTitle'),
          confirmText: t('restartConfirmText'),
          confirmOk: t('restartConfirmOk'),
          onRun: restartAction,
          id: 'dshBetterReloadRestart',
          align: 'right',
        })
        host.appendChild(refresh.wrap)
        host.appendChild(restart.wrap)
        host.disposeChildren = () => {
          refresh.dispose()
          restart.dispose()
        }
        return host
      }

      const attach = () => {
        // Two gates before anything is drawn: the state must have been read, and
        // it must say this is the desktop app. In `dsh web` the parent process is
        // the terminal, so "restart" could not work there — and pretending it
        // could is worse than not offering the buttons at all.
        if (!store.loaded) return false
        if (!store.desktop) {
          if (host !== null) {
            if (typeof host.disposeChildren === 'function') host.disposeChildren()
            if (host.parentElement !== null) host.remove()
            host = null
          }
          return false
        }
        if (!isOwner()) {
          if (host !== null) {
            if (typeof host.disposeChildren === 'function') host.disposeChildren()
            if (host.parentElement !== null) host.remove()
            host = null
          }
          return false
        }
        const row = findBrandRow()
        if (row === null) return false
        if (host === null) host = create()
        if (host.parentElement !== row) row.appendChild(host)
        hideStaleHosts()
        return true
      }

      attach()
      // The first `/state` answer arrives after `apply`; mounting on that change
      // means the buttons appear at once instead of on the next interval tick.
      store.listeners.add(attach)
      timer = setInterval(attach, 1500)
      return () => {
        store.listeners.delete(attach)
        if (timer !== null) clearInterval(timer)
        timer = null
        if (host !== null) {
          if (typeof host.disposeChildren === 'function') host.disposeChildren()
          if (host.parentElement !== null) host.remove()
        }
        host = null
      }
    }

    // ---------------------------------------------------------------- settings page

    const ROW_STYLE = {
      display: 'flex',
      alignItems: 'flex-start',
      gap: '10px',
      padding: '12px 0',
      borderBottom: '1px solid rgba(127,127,127,.18)',
    }

    function SettingsRow({ label, hint, checked, onChange }) {
      return h(
        'label',
        { style: ROW_STYLE },
        h('input', {
          type: 'checkbox',
          checked,
          onChange: (event) => onChange(event.target.checked),
          style: { marginTop: '2px' },
        }),
        h(
          'span',
          { style: { display: 'flex', flexDirection: 'column', gap: '2px' } },
          h('span', { style: { fontSize: '13px' } }, label),
          h('span', { style: { fontSize: '12px', opacity: 0.7 } }, hint),
        ),
      )
    }

    function SettingsPanel() {
      const [, force] = React.useReducer((value) => value + 1, 0)
      const [status, setStatus] = React.useState('')

      React.useEffect(() => {
        store.listeners.add(force)
        if (!store.loaded) void refreshState()
        return () => {
          store.listeners.delete(force)
        }
      }, [])

      const change = async (key) => {
        const next = { ...store.settings, [key]: !store.settings[key] }
        store.settings = next
        force()
        try {
          await saveSettings({ [key]: next[key] })
          setStatus(t('saved'))
        } catch (error) {
          setStatus(`${t('saveFailed')}：${String(error?.message ?? error)}`)
        }
      }

      return h(
        'section',
        { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
        h('h3', { style: { margin: '0 0 4px', fontSize: '14px', fontWeight: 600 } }, t('settings')),
        h('p', { style: { margin: '0 0 8px', fontSize: '12px', opacity: 0.7 } }, t('settingsIntro')),
        h(SettingsRow, {
          label: t('confirmDangerLabel'),
          hint: t('confirmDangerHint'),
          checked: store.settings.confirmRestart !== false,
          onChange: () => change('confirmRestart'),
        }),
        h(SettingsRow, {
          label: t('confirmReloadLabel'),
          hint: t('confirmReloadHint'),
          checked: store.settings.confirmReload === true,
          onChange: () => change('confirmReload'),
        }),
        h(SettingsRow, {
          label: t('rebuildLabel'),
          hint: t('rebuildHint'),
          checked: store.settings.rebuildAfterReload !== false,
          onChange: () => change('rebuildAfterReload'),
        }),
        h(
          'p',
          { style: { margin: '10px 0 0', fontSize: '12px', opacity: 0.7 } },
          `${t('logLabel')}：%TEMP%\\dsh-better-reload.log`,
        ),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        // Ask the Host what it is before drawing anything: `/state` decides whether
        // the power buttons exist at all (they only make sense in the desktop app).
        refreshState().catch(() => {})
        // Mount the brand buttons first and on their own: they need no slot, and
        // a slot that refuses registration must not take them down with it.
        try {
          ctx.effect(() => mountBrandButtons(), 'dsh-better-reload: brand buttons')
        } catch (error) {
          console.warn('[dsh-better-reload] brand buttons not mounted:', error)
        }
        // Settings → 「刷新与重启」.
        try {
          ctx.slots.inject('settings.section', () =>
            ctx.slots.register(
              {
                name: 'settings.section',
                id: 'dsh-better-reload',
                order: 100,
                label: () => t('settings'),
              },
              SettingsPanel,
            ),
          )
        } catch (error) {
          console.warn('[dsh-better-reload] settings page not registered:', error)
        }
        // 快捷键：F5 = 刷新，Ctrl/Cmd+F5 = 重启。走 DSH 自己的 shortcuts 服务注册，
        // 会出现在「设置 → 快捷键」里并能改键位，也参与 DSH 的默认键位冲突校验
        // （0.3 的默认键位里 F5 与 primary+F5 都未被占用；桌面主菜单也没有这两个 accelerator）。
        // shortcuts 是可选服务：0.2.2 的 DeskMate 若没有它，就只是没有快捷键，其余照常。
        // 注意：不能在 apply 的当下用 ctx.get('shortcuts') 取一次——本插件是
        // immediately 行，apply 时 shortcuts 服务可能还没注册，拿到 undefined 就
        // 永远没快捷键了（0.1.2 的 F5 无反应就是这个原因）。改用 ctx.inject：
        // 服务一就绪回调就会跑（已就绪则立即跑）；没有这个服务就永远不跑，其余功能不受影响。
        try {
          const registerShortcuts = (scope) => {
            const shortcuts =
              typeof scope.get === 'function' ? scope.get('shortcuts') : scope.shortcuts
            if (shortcuts === undefined || shortcuts === null || typeof shortcuts.register !== 'function') return
            // 悬停提示里的快捷键取自 shortcuts 服务的 catalog：keys 已经按当前平台
            // 格式化好了（Windows 是 ['Ctrl','+','F5']，macOS 是 ['⌘','F5']）。
            // 用户在设置里改键位、或清除绑定时，catalog 会通知我们刷新这里。
            const readShortcutLabels = () => {
              try {
                const catalog = shortcuts.catalog && typeof shortcuts.catalog.getSnapshot === 'function'
                  ? shortcuts.catalog.getSnapshot()
                  : null
                if (!Array.isArray(catalog)) return
                const keysOf = (id) => {
                  const row = catalog.find((item) => item && item.id === id)
                  return row && Array.isArray(row.keys) ? row.keys.join('') : ''
                }
                shortcutLabels.refresh = keysOf('better-reload.refresh')
                shortcutLabels.restart = keysOf('better-reload.restart')
              } catch (error) {}
            }
            readShortcutLabels()
            try {
              if (shortcuts.catalog && typeof shortcuts.catalog.subscribe === 'function') {
                scope.effect(
                  () => shortcuts.catalog.subscribe(readShortcutLabels),
                  'dsh-better-reload: shortcut labels',
                )
              }
            } catch (error) {}
            // 默认键位必须过 DSH 的 bindingIssue / isWebBindingAllowed 校验，否则
            // register() 会抛错（0.1.2/0.1.3 的 F5 无反应就是这里：给 web 端也写了
            // 无修饰的 F5 → "Reserved shortcut default" 被 catch 掉，两条命令都没注册上）：
            //  - desktop:windows / desktop:macos 允许无修饰的 F5；desktop:linux 不允许
            //    （modifier-required），所以 Linux 桌面不给默认、留给用户自己绑。
            //  - web 端的默认要落在 isWebBindingAllowed 的白名单里：无修饰 F5 不行，
            //    得带 primary+alt（三个修饰键也可以）。web:linux 只接受 3 个固定组合，也不给默认。
            const DEFAULTS_REFRESH = {
              'desktop:windows': { code: 'F5', modifiers: [] },
              'desktop:macos': { code: 'F5', modifiers: [] },
              'web:windows': { code: 'F5', modifiers: ['primary', 'alt'] },
              'web:macos': { code: 'F5', modifiers: ['primary', 'alt'] },
            }
            const DEFAULTS_RESTART = {
              'desktop:windows': { code: 'F5', modifiers: ['primary'] },
              'desktop:macos': { code: 'F5', modifiers: ['primary'] },
              'web:windows': { code: 'F5', modifiers: ['primary', 'alt', 'shift'] },
              'web:macos': { code: 'F5', modifiers: ['primary', 'alt', 'shift'] },
            }
            try {
              scope.effect(
                () => shortcuts.register({
                  id: 'better-reload.refresh',
                  label: () => t('shortcutRefresh'),
                  aliases: ['refresh', 'reload', 'hot reload', '刷新', '重载'],
                  defaults: DEFAULTS_REFRESH,
                  regions: ['page', 'editable', 'terminal'],
                  modals: [],
                  resolve: () => ({ status: 'handled', run: () => { void reloadAction() } }),
                }),
                'dsh-better-reload: refresh shortcut',
              )
            } catch (error) {
              console.warn('[dsh-better-reload] refresh shortcut not registered:', error)
            }
            try {
              scope.effect(
                () => shortcuts.register({
                  id: 'better-reload.restart',
                  label: () => t('shortcutRestart'),
                  aliases: ['restart', 'reboot', '重启'],
                  defaults: DEFAULTS_RESTART,
                  regions: ['page', 'editable', 'terminal'],
                  modals: [],
                  resolve: () => ({
                    status: 'handled',
                    run: () => {
                      if (store.settings.confirmRestart !== false && typeof window !== 'undefined' && typeof window.confirm === 'function') {
                        const ok = window.confirm(`${t('restartConfirmTitle')}\n${t('restartConfirmText')}`)
                        if (!ok) return
                      }
                      void restartAction().catch((error) => {
                        if (typeof window !== 'undefined') window.alert(`${t('actionFailed')}：${String(error?.message ?? error)}`)
                      })
                    },
                  }),
                }),
                'dsh-better-reload: restart shortcut',
              )
            } catch (error) {
              console.warn('[dsh-better-reload] restart shortcut not registered:', error)
            }
          }
          if (typeof ctx.inject === 'function') ctx.inject(['shortcuts'], registerShortcuts)
          else registerShortcuts(ctx)
        } catch (error) {
          console.warn('[dsh-better-reload] shortcuts setup failed:', error)
        }
      },
    }
  },
})
