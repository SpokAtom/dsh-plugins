//#region lib/types/client/index.js
/**
 * dsh-think-out (browser half).
 *
 * DSH renders each assistant reasoning block as a collapsed disclosure row
 * (`div[data-variant="think"][data-state=running|ok]` wrapping a
 * `[data-disclosure-row]` with `aria-expanded`). While the model is thinking the
 * reader has to open the row by hand to watch the reasoning stream, and close it
 * again afterwards.
 *
 * This plugin watches the conversation DOM and:
 *   1. opens a reasoning row as soon as it starts streaming (`data-state="running"`,
 *      collapsed) — once per block, so a manual collapse is respected;
 *   2. closes it again shortly after the reasoning settles (`data-state="ok"`) —
 *      only for rows it opened itself, never for rows the reader opened;
 *   3. animates both directions (height + opacity) in every case — automatic or
 *      manual — unless the reader asked for reduced motion, so the block never
 *      flashes open or shut.
 *   4. keeps an auto-opened block open once the reader engages with it: a
 *      click inside the block, hovering over it, or keyboard focus marks the
 *      block as stay-open and cancels the pending fold.
 *
 * There is no toggle: the automation is always on. Derived from
 * yezitotempeace/dsh-auto-think 0.1.2 (MIT); see CREDITS.md.
 *
 * It touches nothing else: no host code, no network, no data collection.
 */
window.__ModuleLoader__.load({
	id: "@spokatom/dsh-think-out",
	factory: () => {
		"use strict";

		/** Wait this long after reasoning settles before folding it back. */
		const COLLAPSE_DELAY_MS = 350;
		/** Reasoning row root rendered by the chat plugin. */
		const REASONING_SELECTOR = '[data-variant="think"]';
		/** Clickable disclosure header inside a reasoning row. */
		const ROW_SELECTOR = "[data-disclosure-row]";
		/** Unfolding animation length. */
		const ANIM_OPEN_MS = 200;
		/** Folding animation length. */
		const ANIM_CLOSE_MS = 180;
		/** Easing used for both directions. */
		const ANIM_EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";
		/** Marks a row whose click must not be intercepted again. */
		const PASS_FLAG = "thinkOutPass";

		//#region reasoning auto open/close
		/** Per-block bookkeeping: only rows this plugin opened are folded back. */
		const records = new WeakMap();
		/** Pending collapse timers, keyed by block. */
		const timers = new WeakMap();
		let observer = null;
		let scheduled = false;

		/** True when the disclosure row currently reports itself open. */
		function isOpen(row) {
			return row !== null && row.getAttribute("aria-expanded") === "true";
		}

		/** Readers who asked for reduced motion get the instant toggle. */
		function prefersReducedMotion() {
			try {
				return window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true;
			} catch {
				return false;
			}
		}

		/** The expanded body sitting right after the disclosure row, if any. */
		function contentOf(row) {
			if (row === null) return null;
			const content = row.nextElementSibling;
			if (content === null || content === undefined) return null;
			return typeof content.getBoundingClientRect === "function" ? content : null;
		}

		/** Run a callback on the next frame (twice: after the style write is flushed). */
		function nextFrame(callback) {
			if (typeof window.requestAnimationFrame === "function") {
				window.requestAnimationFrame(() => window.requestAnimationFrame(callback));
			} else {
				setTimeout(callback, 0);
			}
		}

		/**
		 * Unfold a freshly mounted reasoning body: height + opacity from closed to
		 * open, then hand the height back to the browser so streaming text can grow.
		 * Called synchronously from the mutation callback (before paint), so the
		 * body never flashes at full height.
		 * @param content - the body element the disclosure just mounted.
		 */
		function animateOpen(content) {
			if (content === null || prefersReducedMotion()) return;
			const style = content.style;
			if (style === undefined) return;
			const height = content.getBoundingClientRect().height;
			style.overflow = "hidden";
			style.height = "0px";
			style.opacity = "0";
			style.transition = `height ${ANIM_OPEN_MS}ms ${ANIM_EASE}, opacity ${ANIM_OPEN_MS}ms ease`;
			nextFrame(() => {
				style.height = `${height}px`;
				style.opacity = "1";
			});
			const finish = () => {
				style.height = "";
				style.overflow = "";
				style.opacity = "";
				style.transition = "";
				content.removeEventListener?.("transitionend", finish);
			};
			content.addEventListener?.("transitionend", finish, { once: true });
			setTimeout(finish, ANIM_OPEN_MS + 80);
		}

		/**
		 * Fold a reasoning body before React unmounts it: height + opacity down to
		 * zero, then run the callback that actually clicks the row.
		 * @param content - the body element about to be unmounted.
		 * @param done - runs once the shrink animation has played.
		 */
		function animateCollapse(content, done) {
			const style = content?.style;
			if (content === null || style === undefined || prefersReducedMotion()) {
				done();
				return;
			}
			const height = content.getBoundingClientRect().height;
			style.overflow = "hidden";
			style.height = `${height}px`;
			style.transition = `height ${ANIM_CLOSE_MS}ms ease, opacity ${ANIM_CLOSE_MS}ms ease`;
			nextFrame(() => {
				style.height = "0px";
				style.opacity = "0";
			});
			setTimeout(done, ANIM_CLOSE_MS + 20);
		}

		/** Click a row outside the manual-click interception below. */
		function clickRow(row) {
			try {
				row.dataset[PASS_FLAG] = "1";
			} catch {
				// Detached or exotic nodes still take a plain click.
			}
			row.click();
			setTimeout(() => {
				try {
					delete row.dataset[PASS_FLAG];
				} catch {
					// Ignore: the row may be gone already.
				}
			}, 0);
		}

		/** A block that the reader closed by hand must not be re-opened by us. */
		function recordOf(block) {
			let record = records.get(block);
			if (record === undefined) {
				record = { opened: false, closed: false, keepOpen: false };
				records.set(block, record);
			}
			return record;
		}

		/** Cancel a pending auto-collapse (the block started streaming again). */
		function cancelCollapse(block) {
			const timer = timers.get(block);
			if (timer !== undefined) {
				clearTimeout(timer);
				timers.delete(block);
			}
		}

		/**
		 * The reader touched this block (clicked it, hovered it, or focused it):
		 * it becomes stay-open and any pending automatic fold is cancelled.
		 * @param event - a bubbling/capture DOM event whose target is inside a block.
		 */
		function markEngaged(event) {
			const target = event?.target;
			if (!target || typeof target.closest !== "function") return;
			const block = target.closest(REASONING_SELECTOR);
			if (block === null) return;
			const record = recordOf(block);
			record.keepOpen = true;
			cancelCollapse(block);
		}

		/** Pointer hover / keyboard focus handler: any engagement keeps the block open. */
		function onDocumentEngage(event) {
			markEngaged(event);
		}

		/** Open one reasoning row; marks it so a later settle folds it back. */
		function openRow(block, row, record) {
			record.opened = true;
			clickRow(row);
		}

		/** Fold a settled row back after a short beat, re-checking it is still ours to close. */
		function scheduleCollapse(block, row, record) {
			cancelCollapse(block);
			const timer = setTimeout(() => {
				timers.delete(block);
				if (record.closed || record.keepOpen) return;
				// The row may have been replaced, closed by hand, or resumed meanwhile.
				if (typeof document.contains === "function" && !document.contains(block)) return;
				const current = block.querySelector(ROW_SELECTOR);
				if (current === null || !isOpen(current)) return;
				if (block.getAttribute("data-state") !== "ok") return;
				// The pointer may have been resting on the block without generating a new
				// event; `:hover` / focus-within cover that case as well.
				if (typeof block.matches === "function" && (block.matches(":hover") || block.matches(":focus-within"))) {
					record.keepOpen = true;
					return;
				}
				const active = document.activeElement;
				if (active !== null && active !== undefined && typeof block.contains === "function" && block.contains(active)) {
					record.keepOpen = true;
					return;
				}
				record.closed = true;
				animateCollapse(contentOf(current), () => {
					const fresh = block.querySelector(ROW_SELECTOR);
					if (fresh !== null && isOpen(fresh)) clickRow(fresh);
				});
			}, COLLAPSE_DELAY_MS);
			timers.set(block, timer);
		}

		/**
		 * Capture-phase listener: a reader folding an open reasoning row gets the
		 * same shrink animation the automatic fold uses. The click is held back
		 * until the animation ends, then re-dispatched with the pass flag so this
		 * listener steps aside and React's own onClick toggles the row.
		 * @param event - the click event on the document.
		 */
		function onDocumentClick(event) {
			markEngaged(event);
			const target = event.target;
			if (!target || typeof target.closest !== "function") return;
			const row = target.closest(ROW_SELECTOR);
			if (row === null) return;
			const block = typeof row.closest === "function" ? row.closest(REASONING_SELECTOR) : null;
			if (block === null) return;
			if (row.dataset?.[PASS_FLAG] === "1") return;
			// Opening: let React mount the body; the mutation callback animates it.
			if (!isOpen(row)) return;
			const content = contentOf(row);
			if (content === null || prefersReducedMotion()) return;
			// A hidden/zero-height body has nothing to animate; let React close it.
			if (content.getBoundingClientRect().height === 0) return;
			event.preventDefault();
			event.stopPropagation();
			event.stopImmediatePropagation?.();
			animateCollapse(content, () => {
				// React may have replaced the row while the body shrank; fall back to
				// the original node when it is still in the document.
				const fresh = block.querySelector(ROW_SELECTOR);
				const target = fresh !== null ? fresh : row.isConnected === true ? row : null;
				if (target !== null && isOpen(target)) clickRow(target);
			});
		}

		/** Run one pass over every reasoning block in the document. */
		function sweep() {
			const blocks = document.querySelectorAll(REASONING_SELECTOR);
			for (const block of blocks) {
				const row = block.querySelector(ROW_SELECTOR);
				if (row === null) continue;
				const record = recordOf(block);
				const state = block.getAttribute("data-state");
				if (state === "running") {
					cancelCollapse(block);
					if (!record.opened && !isOpen(row)) openRow(block, row, record);
				} else if (state === "ok" && record.opened && !record.closed && !record.keepOpen && isOpen(row)) {
					scheduleCollapse(block, row, record);
				}
			}
		}

		/** Coalesce bursts of DOM mutations into one sweep per frame. */
		function schedule() {
			if (scheduled) return;
			scheduled = true;
			const run = () => {
				scheduled = false;
				sweep();
			};
			if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(run);
			else setTimeout(run, 16);
		}

		/**
		 * Mutation callback: animate bodies React just mounted, then sweep.
		 * Runs as a microtask before paint, which is what keeps a freshly expanded
		 * body from flashing at its full height for one frame.
		 * @param mutations - records delivered by the observer.
		 */
		function onMutations(mutations) {
			for (const mutation of mutations) {
				if (mutation.type !== "childList") continue;
				for (const node of mutation.addedNodes) {
					if (!node || typeof node.getBoundingClientRect !== "function") continue;
					const parent = node.parentElement;
					if (parent === null || parent === undefined) continue;
					const first = parent.firstElementChild;
					if (first === null || first === undefined || typeof first.matches !== "function") continue;
					if (!first.matches(ROW_SELECTOR)) continue;
					if (typeof parent.closest !== "function" || parent.closest(REASONING_SELECTOR) === null) continue;
					animateOpen(node);
				}
			}
			schedule();
		}

		/** Remove every capture listener installed by start(). */
		function removeDocumentListeners() {
			document.removeEventListener?.("click", onDocumentClick, true);
			document.removeEventListener?.("pointerover", onDocumentEngage, true);
			document.removeEventListener?.("mouseover", onDocumentEngage, true);
			document.removeEventListener?.("focusin", onDocumentEngage, true);
		}

		/** Start observing the document; returns the dispose function. */
		function start() {
			document.addEventListener?.("click", onDocumentClick, true);
			document.addEventListener?.("pointerover", onDocumentEngage, true);
			document.addEventListener?.("mouseover", onDocumentEngage, true);
			document.addEventListener?.("focusin", onDocumentEngage, true);
			if (typeof MutationObserver !== "function") {
				return removeDocumentListeners;
			}
			observer = new MutationObserver(onMutations);
			observer.observe(document.body, {
				subtree: true,
				childList: true,
				attributes: true,
				attributeFilter: ["data-state", "data-expanded", "data-open", "aria-expanded"]
			});
			sweep();
			return () => {
				observer?.disconnect();
				observer = null;
				removeDocumentListeners();
			};
		}
		//#endregion

		//#region plugin body
		/**
		 * Start the DOM observer. There is no UI to register and no switch to read.
		 * @param ctx - Client root context carrying effects.
		 */
		function apply(ctx) {
			ctx.effect(() => start(), "think-out: reasoning observer");
		}

		/** Services this plugin needs — none. */
		const inject = [];

		// Debug hook for the smoke test and live troubleshooting; opt-in, so the
		// page keeps a clean global namespace by default.
		if (window.__DSH_THINK_OUT_DEBUG__ === true) {
			window.__dshThinkOut = { sweep };
		}
		return { inject, apply };
	}
});
//#endregion
