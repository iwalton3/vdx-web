/**
 * Framework-owned DOM moves (keyed each()/memoEach() reorders, and moveNode()).
 *
 * Where the browser has Element.prototype.moveBefore (Chromium 133+, Firefox
 * 144+), a connected node moves atomically: VDX elements define a no-op
 * connectedMoveCallback, so no unmounted()/mounted() fires and the browser keeps
 * focus and popover state. Not scroll everywhere: Firefox's moveBefore resets
 * scrollTop, so scroll positions are saved and restored on both paths.
 *
 * Otherwise an ordinary insert, and the lifecycle fires as it always has:
 * unmounted() then mounted(). There is deliberately no suppression of that pair
 * (v2 had one; docs/tasklists/2026-11-29-v1x-path/owner.md, O3) - components
 * must survive a reconnect. The fallback puts back focus and scroll, which
 * removal loses; open popovers are left to their components, whose unmounted()
 * already closed them.
 */

const HAS_MOVE_BEFORE = typeof Element !== 'undefined' &&
    typeof Element.prototype.moveBefore === 'function';

/** Test hook (A2): force the fallback path in a browser that has moveBefore. */
let forceMoveFallback = false;
export function setForceMoveFallback(v) { forceMoveFallback = !!v; }
/** Test hook: whether this browser takes the moveBefore path. */
export function usesMoveBefore() { return HAS_MOVE_BEFORE && !forceMoveFallback; }
/** Test hook: how many elements the scroll tracking holds. */
export function trackedScrollerCount() { return scrolledEls.size; }

// Elements that have scrolled, from a passive capture listener: a move checks
// only these instead of reading scrollTop on every descendant, which forces a
// layout per moved row. A scrollTop written in the same task as the move,
// before its scroll event, is not seen. Pruned of disconnected entries.
const scrolledEls = new Set();
if (typeof document !== 'undefined') {
    document.addEventListener('scroll', (e) => {
        // Prune first: a document scroll (target not an element) must prune too
        for (const s of scrolledEls) if (!s.isConnected) scrolledEls.delete(s);
        const el = e.target;
        if (!el || el.nodeType !== 1 || scrolledEls.has(el)) return;
        scrolledEls.add(el);
    }, { capture: true, passive: true });
}

function scrolledDescendants(node) {
    if (node.nodeType !== 1 || scrolledEls.size === 0) return null;
    let out = null;
    for (const el of scrolledEls) {
        if (!el.isConnected) { scrolledEls.delete(el); continue; }
        if (el !== node && !node.contains(el)) continue;
        const top = el.scrollTop, left = el.scrollLeft;
        if (top || left) (out ??= []).push([el, top, left]);
        else scrolledEls.delete(el);
    }
    return out;
}

function restoreScroll(scrolled) {
    if (!scrolled) return;
    for (const [el, top, left] of scrolled) {
        if (el.scrollTop !== top) el.scrollTop = top;
        if (el.scrollLeft !== left) el.scrollLeft = left;
    }
}

/**
 * Move `node` into `parent` before `before` (null: at the end). Components in
 * it stay mounted where the browser supports atomic moves; elsewhere they get
 * unmounted() then mounted(), as with parent.insertBefore(node, before).
 */
export function moveNode(node, parent, before = null) {
    if (!node.isConnected || !parent.isConnected || parent.ownerDocument !== node.ownerDocument) {
        parent.insertBefore(node, before);
        return;
    }
    const scrolled = scrolledDescendants(node);
    if (HAS_MOVE_BEFORE && !forceMoveFallback) {
        try {
            parent.moveBefore(node, before);
            restoreScroll(scrolled);
            return;
        } catch (_) { /* e.g. a cross-tree target: fall back */ }
    }
    const doc = node.ownerDocument;
    const active = doc.activeElement;
    const hadFocus = active && active !== doc.body && node.contains(active);
    parent.insertBefore(node, before);
    restoreScroll(scrolled);
    if (hadFocus && doc.activeElement !== active && active.isConnected) {
        active.focus({ preventScroll: true });
    }
}

/** The keyed-list form: move `node` to just after `ref`. */
export function moveNodeAfter(ref, node) {
    moveNode(node, ref.parentNode, ref.nextSibling);
}
