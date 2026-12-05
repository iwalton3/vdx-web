/**
 * Framework-owned DOM moves (keyed each()/memoEach() reorders, and moveNode()).
 *
 * Where the browser has Element.prototype.moveBefore (Chromium 133+, Firefox
 * 144+), a connected node moves atomically: VDX elements define a no-op
 * connectedMoveCallback, so no unmounted()/mounted() fires and the browser keeps
 * focus and popover state. Scroll is the browser's: Chromium keeps a moved
 * element's scrollTop, Firefox's moveBefore resets it, and an insert resets it.
 * A list that wants it kept opts in (each()/memoEach() `onReorder`, keepScroll
 * in lib/utils.js; review r4, owner S1).
 *
 * Otherwise an ordinary insert, and the lifecycle fires as it always has:
 * unmounted() then mounted(). There is deliberately no suppression of that pair
 * (v2 had one; docs/tasklists/2026-11-29-v1x-path/owner.md, O3) - components
 * must survive a reconnect. The fallback puts back focus when the focused
 * element survives the move (docs/api-reference.md, moveNode); open popovers are left to their components, whose unmounted() already closed
 * them.
 */

const HAS_MOVE_BEFORE = typeof Element !== 'undefined' &&
    typeof Element.prototype.moveBefore === 'function';

/** Public (lib/framework.js): force the fallback path in a browser that has moveBefore. */
let forceMoveFallback = false;
export function setForceMoveFallback(v) { forceMoveFallback = !!v; }
/** Public: whether moves take the moveBefore path. */
export function usesMoveBefore() { return HAS_MOVE_BEFORE && !forceMoveFallback; }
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
    if (HAS_MOVE_BEFORE && !forceMoveFallback) {
        try {
            parent.moveBefore(node, before);
            return;
        } catch (_) { /* e.g. a cross-tree target: fall back */ }
    }
    const doc = node.ownerDocument;
    const active = doc.activeElement;
    const hadFocus = active && active !== doc.body && node.contains(active);
    parent.insertBefore(node, before);
    if (hadFocus && doc.activeElement !== active && active.isConnected) {
        active.focus({ preventScroll: true });
    }
}

/** The keyed-list form: move `node` to just after `ref`. */
export function moveNodeAfter(ref, node) {
    moveNode(node, ref.parentNode, ref.nextSibling);
}
