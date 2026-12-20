# Performance Guide

Patterns for large lists, virtual scrolling, and high-frequency updates. The framework's defaults are fine for most UIs - this guide is for the hard cases: thousands of editable items, 60fps state, unbounded data. Everything here was distilled from a production music player (windowed browsing of a full library, a drag-reorderable queue of thousands of songs, a WebGL visualizer), so these are battle-tested patterns rather than theory.

## Table of Contents

- [The Performance Ladder](#the-performance-ladder)
- [Choosing a memoEach Invalidation Strategy](#choosing-a-memoeach-invalidation-strategy)
- [Windowed (Virtual) Scrolling](#windowed-virtual-scrolling)
- [High-Frequency State](#high-frequency-state)
  - [Heavy readers: a lagging copy](#heavy-readers-a-lagging-copy)
- [Inline ternaries](#inline-ternaries)
- [Keeping Large Data Out of the Proxy System](#keeping-large-data-out-of-the-proxy-system)
- [Events at Scale](#events-at-scale)
- [How Updates Are Scheduled](#how-updates-are-scheduled)

## The Performance Ladder

The framework provides a graded sequence of escape hatches. Start at the top; move down a rung only when you've measured a problem.

1. **Default deep reactivity** - correct for most components. Fine-grained rendering already means state changes update only the bindings that read them.
2. **Keyed `each()` / `memoEach()`** - when list rendering itself is the cost. Keys preserve DOM; memoization skips re-running item templates.
3. **`versionedList()` / `untracked()`** - when proxying a large array costs more than it buys. `versionedList()` keeps structural edits (push/splice/index writes) reactive through a single version cell while items stay raw - it is the preferred packaging of the old untracked-array-plus-version-counter pattern. Plain `untracked()` makes the value fully inert; you update by replacing the whole array.
4. **`contain()`** - when one high-frequency value (playback position, progress) would otherwise re-run an expensive template.
5. **`flushSync()`** - when a batch of updates must be in the DOM before your code continues (measure-after-write, virtual scroll window commits).
6. **Non-reactive islands** - for 60fps+ render loops (WebGL, canvas, DSP visualization), skip reactivity entirely: read `store.state` directly without subscribing, and update the few DOM nodes you own with `querySelector`. The framework deliberately supports opting out - components are the boundary, and inside your own island you own the DOM.

Each rung trades convenience for control. The rungs compose: a windowed list typically uses 2 + 3 + 5 together.

**Give list items an element root.** `item => html\`<li>...</li>\`` is the
cheapest item shape: the row is one node, and any slot inside it moves with it.
An item whose root is itself a slot - `html\`${when(...)}\``, or an element
followed by a nested `each()` - can change node count after instantiation, so
the renderer gives it a trailing comment anchor and reads its DOM range live
instead of caching it (`makeItemRecord` in `lib/core/template-renderer.js`).
Correct either way, but one extra comment node per row and a short DOM walk per
move is worth avoiding on a 10k-row list.

## Choosing a memoEach Invalidation Strategy

`memoEach(array, mapFn, keyFn, options)` caches each rendered item by key and skips `mapFn` when the cached entry is still valid. "Valid" means: same key AND same item reference (or same key alone with `trustKey`). When rendering depends on more than the item object itself, you must tell the cache - state read inside `mapFn` is **not tracked** (the callback runs deferred). Pick the cheapest tool that matches your situation:

| Situation | Tool |
|-----------|------|
| Immutable updates - editing an item replaces it | Plain `keyFn`; nothing extra needed |
| Every item object is rebuilt on every render, and rows never change under one key | `{ trustKey: true }` - an edited or refetched item then keeps its old text |
| External state affects a FEW items (selection, now-playing highlight) | `{ memo: item => ... }` |
| External state affects ALL items (display mode, edit mode, theme) | `{ deps: [...] }` |
| In-place structural edits at scale (drag-reorder, splice) | `versionedList` - fold `.version` into the key |

**`memo`** - a per-row value; a row re-renders when its value changes, and only that row. When selection moves, only the newly-selected and newly-deselected rows recompute, and in an ordinary slot, with the same template shape, each keeps its DOM node (focus, scroll position and in-row state survive). Inside `contain()` a re-run renders the list whole - `contain()` has no keyed reconciliation of its own - so unchanged rows get new DOM nodes too:

```javascript
const selectedKey = this.state.selectedKey;  // read OUTSIDE mapFn and memo: both run deferred

${memoEach(visibleItems, item => html`
    <div class="${keyFn(item) === selectedKey ? 'selected' : ''}">...</div>`,
    keyFn,
    { memo: item => keyFn(item) === selectedKey })}
```

`memo` is called with `(item, index)` on every render and compared with `Object.is`, so return a primitive (or a stable reference): a fresh object or array each call re-renders the row every time.

**Composite key** - the older form of the same thing: fold the per-item flag into the key. It works, but a changed key is a different row, so the row's DOM is replaced rather than updated:

```javascript
const selectedKey = this.state.selectedKey;  // read OUTSIDE mapFn

${memoEach(visibleItems, item => {
    const isSelected = keyFn(item) === selectedKey;
    return html`<div class="${isSelected ? 'selected' : ''}">...</div>`;
}, item => {
    const key = keyFn(item);
    return key === selectedKey ? `${key}-selected` : key;
})}
```

**`deps`** - bust every item's cache when any dep changes. Simple, but re-renders the whole window; use when the change really does affect every row:

```javascript
${memoEach(items, item => html`...`, keyFn, { deps: [this.state.displayMode] })}
```

**versionedList version in the key** - for editable windowed lists where immutable updates are too expensive (you cannot afford to copy a 5,000-item array on every drag-over event). Keep the array in a `versionedList()`, mutate it in place - structural edits bump the list's reactive `.version` automatically - and fold that version into the key:

```javascript
state = {
    songs: versionedList([])   // large, mutated in place; items stay raw
};

moveSong(from, to) {
    const [song] = this.state.songs.splice(from, 1);
    this.state.songs.splice(to, 0, song);   // splice bumps .version -> invalidates every cached row
}

// In the template:
${memoEach(visible, song => html`...`,
    (song, i) => `${song.uuid}-${i}-${this.state.songs.version}`)}
```

This is the sanctioned pattern for this case, not a hack: a windowed, drag-editable list over thousands of items is exactly where automatic deep reactivity costs more than version-based invalidation. The version is one integer standing in for "the list's structure changed"; everything else stays fine-grained. `versionedList` packages what used to be a hand-rolled `untracked()` array plus a manual counter - no forgotten bump, no forced version read. Two things stay manual: in-place **item-field** edits are not tracked (call `list.touch()` when a row must re-render for one), and the key must include the version, as above.

**Keep version bumps for STRUCTURAL changes only.** It is tempting to
`touch()` the list for every list-adjacent change (selection, highlight, mode)
because it always works - but each bump replaces every rendered row. Use
`memo` for per-row state instead (above) so a selection toggle re-renders one
row, not the whole window. This is not just wasted work:
replacing every rendered row in a scroll container triggers **browser scroll
anchoring** adjustments (worst on Android Chrome), which can walk the scroll
position up by the entire rendered window per toggle. A real bug: a playlist
page keyed rows as `uuid-index-version` and bumped the version on selection
toggles - on Android, each checkbox tap scrolled the view up by ~55 rows
(visible + buffer, i.e. exactly the rows that were torn down).

**The mapFn tracking rule** (worth repeating): `memoEach` defers `mapFn`, so reactive state read inside the callback does NOT become a dependency of the component. Read external state into a local *before* the `memoEach` call and use the captured value inside - that read is what makes the template re-evaluate. The same holds for `memo`.

## Windowed (Virtual) Scrolling

For lists past ~50-100 items, render only the visible window. Use [`cl-virtual-list`](componentlib.md) when its feature set fits (fixed item height; self/parent/window scroll modes; keyboard nav; selection). When you need custom markup, gestures, or loading behavior, use **`createWindowing()`** from `lib/windowing.js` - the shared windowing math (range calculation, bottom-locking, frame-atomic commits, scroll-mode plumbing, `scrollToIndex`) with your own template. cl-virtual-list itself is built on it.

```javascript
import { Component, defineComponent, html, memoEach, versionedList } from './vdx/lib/framework.js';
import { createWindowing } from './vdx/lib/windowing.js';

class SongList extends Component {
    constructor(props) {
        super(props);
        // Created in the constructor so windowing state exists for the first render
        this._win = createWindowing(this, {
            itemHeight: 52,
            buffer: 10,
            count: () => this.state.songs.length,
            scrollContainer: 'self',    // 'self' | 'parent' | 'window' | selector
            onRange: (start, end) => this.maybeLoadMore(end)  // on-demand loading hook
        });
        this.state = { songs: versionedList([]) };
    }

    mounted() {
        this._win.attach();     // re-arms after a move; a no-op on first mount
    }

    unmounted() {
        this._win.destroy();    // release until next use
    }

    maybeLoadMore(end) {
        // end nears this.state.songs.length: fetch the next page here
    }

    template() {
        const win = this._win;
        return html`
            <div class="spacer" style="height: ${win.totalHeight}px;"></div>
            <div class="window" style="transform: translateY(${win.offsetY}px);">
                ${memoEach(this.state.songs.slice(win.visibleStart, win.visibleEnd),
                    song => html`<div class="row" style="height: 52px;">${song.title}</div>`,
                    song => song.uuid)}
            </div>
        `;
    }
}

defineComponent('song-list', SongList);
```

The controller's getters (`visibleStart`, `visibleEnd`, `offsetY`, `totalHeight`) are reactive - reading them in the template tracks them. With a `versionedList` (or fully reactive) item source, `count: () => this.state.songs.length` is a reactive read, so the controller picks up structural changes automatically - no manual `refresh()` calls. `refresh()` remains only for plain `untracked()` sources mutated in place; `scrollToIndex`/`scrollToTop`/`scrollToBottom` handle position math per scroll mode; `setScrollContainer()` re-wires the scroll mode; `attach()`/`detach()` support element reconnection; `destroy()` releases listeners and the count subscription until the next `attach()`.

**Scroll anchoring**: windowed rows are constantly replaced, and browser
scroll anchoring (worst on Android Chrome) compensates for replaced anchor
content by moving the scroll position. The controller defends automatically:
it sets `overflow-anchor: none` on element scroll targets AND on the measured
items container (`measureElement`, defaulting to the host) - the latter
excludes the whole row subtree from anchor candidacy even when the real
scroller is unknown to it. One case still deserves app attention: with
`scrollContainer: 'window'`, if an intermediate `overflow: auto` ancestor is
the actual scroller, put `overflow-anchor: none` on that scroller too so
non-row content changes near the list can't anchor-shift it.

**What the controller does for you** (and the rules to follow if you ever hand-roll):

- **rAF-throttled scroll handling** - at most one range update per frame.
- **`flushSync` range commits** - the window's position (`translateY`) and contents (the slice) are committed before the scroll handler returns, so code after it can measure the rows. (Commits run on a microtask, before paint, so position and contents land in the same frame either way.)
- **Bottom-locking** - clamps the window start so the rendered range never extends past the list end (prevents blank space and scroll-height jumps at the bottom).
- **Passive scroll listeners** and ResizeObserver-driven re-measurement.

`.slice()` hands `memoEach()` the same item objects, so unchanged rows are not rendered again and keep their DOM. If your app builds new item objects on every render, all visible rows render again each time: keep the objects, or use `trustKey` ([above](#choosing-a-memoeach-invalidation-strategy)) if a row never changes under one key.

**Sparse arrays and on-demand loading.** For unbounded lists (a whole music library), don't fetch everything: allocate a sparse array of the known total length, fetch chunks as the window approaches them, and render placeholders for missing rows:

```javascript
// The controller's onRange hook triggers loading as the window approaches the frontier:
onRange: (start, end) => {
    if (end >= this._loadedCount - 50) {
        this.loadMoreItems();   // cursor-paginated fetch filling the sparse array
    }
}

// In mapFn - item may not have arrived yet:
item => item ? html`<div>${item.title}</div>` : html`<div class="placeholder">Loading…</div>`
```

Guard async fills against staleness: capture a request id (or route epoch) before the fetch and discard the response if it no longer matches - a slow chunk from the previous album must not clobber a new sparse array. (For full *replacement* flows - re-fetching the list on navigation - `createTask` gives you this guard for free via abort propagation. Overlapping chunk **appends** are not a createTask: aborting a superseded page would lose data, so keep the request-id/busy-guard discipline here. See [components.md](components.md#async-tasks-createtask).)

## High-Frequency State

Values that change many times per second (audio position, progress, animation state) must never be read in an expensive template's main body - every change re-runs `template()`. Quarantine them with `contain()`:

```javascript
template() {
    // currentTime is accessed ONLY inside contain() blocks below -
    // never in this outer template body
    return html`
        ${memoEach(this.state.queue, song => html`...`, s => s.uuid)}

        ${contain(() => {
            const t = this.stores.player.currentTime;   // read INSIDE the boundary
            return html`<div class="time">${formatTime(t)}</div>`;
        })}
    `;
}
```

Each `contain()` block re-renders independently; the queue above never re-renders on a time tick. Give the seek bar and the time display their own separate boundaries so they update independently too.

**Beyond ~10-20 updates/sec, leave reactivity entirely.** A WebGL visualizer or canvas render loop should not flow through the framework at all:

- Do NOT `subscribe()` to the store - subscriptions re-run on changes and will interrupt your animation loop.
- Read `store.state.whatever` directly inside your `requestAnimationFrame` loop - plain non-reactive reads (outside any effect) cost a proxy `get` and nothing more.
- Update the few DOM nodes you own imperatively (`this.refs.fps.textContent = ...`). This is safe for nodes whose content the template never binds.

This is a supported mode, not a workaround. The component boundary is the contract: inside your island, you own the DOM.

### Heavy readers: a lagging copy

There is about one commit per microtask turn the writes span: each task that writes state gets its own commit, before that frame paints, and so do writes separated by an `await` in one task. A value written from many tasks a frame (a burst of messages, pointer or audio events), or in a loop with an `await` between writes, re-renders its readers once per commit - measured with 300 children: 20 writing tasks a frame, 36 fps; awaited writes in one task, 150 `propsChanged` calls a write (1.2: 300 calls in all for 1000 writes). Past about 250 such writes in one task the framework yields, and the rest land together in the next task ([the loop stop](reactivity.md)). Typing into a field that filters a large list is the common case: every key re-renders the list.

Give the expensive reader a lagging copy instead of the value: `debounced()` from `lib/utils.js`. The field stays live; the heavy reader reads the copy.

```javascript
import { debounced } from './vdx/lib/utils.js';

class Search extends Component {
    constructor(props) {
        super(props);
        this.state = { q: '', shown: debounced(() => this.state.q, { delay: 150 }) };
    }
    get rows() { return filterRows(this.state.shown); }   // re-runs when the copy lands
    template() {
        return html`<input x-model="q">
            <ul>${each(this.rows, r => html`<li>${r.text}</li>`, r => r.id)}</ul>`;
    }
}
```

- **When it lands.** With no `delay`, after the next paint: the waiting copies land together in one task after it, so the input generally paints first. Not always: a key typed between the frame and that task joins the landing, and its letter paints after one render of the heavy list. That is not a debounce in the timer sense - a heavy list still re-renders while keys come (6-9 times in 18 keys on the typing bench), but the field no longer waits for each render. With `{ delay }`, `delay` ms after the followed value last changed: the list renders once when typing stops. A `delay` is opt-in. It suits typing into a big list when keys come faster than the delay: on the bench at 80 ms keys, `{ delay: 150 }` renders the list once, against 6-9 renders on the paint default and 18 with no copy. Typing slower than the delay, each key lands on its own just before the next one and the list falls further behind than on the paint default, which is why the paint clock is the default. Its neighbour `debounce(fn, delay = 300)` wraps a function (a handler, a server call); `debounced(read)` is a value. A value that never stops changing (a playback position, a level meter) wants the paint default, and lands about every other frame: a `delay` restarts on each change, so it lands only when the changes pause. A cheap reader of such a value (the meter's own display) reads the source, not the copy.
- **Follow the cheap input, not the heavy result.** `read` runs on every change of what it reads: `debounced(() => this.state.q)` and filter from `this.state.shown`, never `debounced(() => this.rows)`.
- **A value changed in place is never late.** If `read` returns the same array or object, mutated, readers see that one object; only a new value lags.
- **Where it is declared decides how long it lives.** As a top-level key of a component's initial state it follows from its first read while connected, and is kept across moves; it stops when the component is removed; it cannot be written, and a write in the constructor replaces it with plain state. In a store or a module it is the standalone form: read `.value`; it follows from the first read until `dispose()`, which is final. In a component use the field form. A component that needs the standalone form creates it in `mounted()` and disposes it in `unmounted()`: one created in the constructor and disposed in `unmounted()` stays stopped after a move, and one never disposed keeps following after the component is gone.
- **Debounce in the component that owns the value.** A component's `template()` re-runs on any prop change, so a list component that debounces its own prop still re-renders per key (19 filter runs against 1 on the bench). Debounce on the page that passes the prop, and pass the copy: `<big-list q="${this.state.shown}">`.
- **It does not throttle a server request by itself.** A `watch()` on the copy does: `watch(() => this.state.shown, (q) => this.search(q))`, started in `mounted()` and stopped in `unmounted()`.
- **The copy is for the heavy reader: never bind it back into an input's value.** A reader that writes what the copy follows (it reads the copy, then writes the input from it) loops at frame rate, or once per `delay`. The framework does not stop it, as it does not stop any loop that waits for a frame or a timer ([the loop stop](reactivity.md#what-flushsync-guarantees)), and nothing warns.

## Inline ternaries

`${this.state.open ? html`…` : html`…`}` renders correctly, but the template evaluates it: state read in its branches re-runs the whole template. The function form of `when()` re-runs only its slot ([templates.md](templates.md#when---conditional-rendering)):

```javascript
${when(this.state.open, () => html`<p>${this.state.time}</p>`, () => html`<p>Closed</p>`)}
```

The template lint warns about the ternary for this reason (`t8-list-control`).

`${n && html`…`}` is different: when `n` is `0` or `NaN`, it prints that. Use `when(n, () => html`…`)`.

## Keeping Large Data Out of the Proxy System

- **`versionedList(bigArray)`** - the preferred wrapper when you mutate a large list in place: structural edits (mutating methods, index/length writes) bump one reactive version cell, reads of `length`/indices/iteration subscribe to it, and items are returned raw (no per-item proxying). `.touch()` covers in-place item-field edits, `.replace(arr)` swaps contents wholesale (safe at 100k+ items). This replaces the hand-rolled untracked-array-plus-version-counter pattern. See [reactivity.md](reactivity.md#versionedlist---reactive-structure-raw-items).
- **`untracked(bigArray)`** - contents are not proxied or tracked; only replacing the whole value signals change. Use for data you update by wholesale replacement where per-item reactivity buys nothing. Assignments to a key that started untracked stay untracked automatically.
- **Proxy identity is stable** - repeated reads like `state.items[0] === state.items[0]` return the same cached proxy (and `memo()`/`memoEach` rely on this for reference checks). If you're on an older vendored build and see identity-based caches missing, update the bundle before adding wrapper-object workarounds.
- **Strip proxies before structured clone** - IndexedDB, `postMessage`, and Web Workers can't serialize proxies. `JSON.parse(JSON.stringify(data))` is the blunt reliable tool for snapshots.
- **O(1) list tracking** - iterating a reactive array tracks its `length`, not each index, so rendering 5,000 items creates one dependency. `trackMutations(obj)` gives an O(1) "anything in here changed" dependency when you need coarse invalidation without walking properties.

## Events at Scale

- **Listeners attach once and stay attached.** Handlers that come from template slots resolve the *current* closure at dispatch time, so re-renders neither rebind listeners nor capture stale state. Inline arrows per row (`on-click="${() => this.play(song)}"`) are fine within a window.
- **Prefer string method names when no per-item closure is needed** (`on-dragend="handleDragEnd"`) - one bound method instead of a fresh closure per row per render.
- **Windowing is the listener budget.** Fifty visible rows with ten handlers each is trivial; the same list unwindowed at 5,000 rows is 50,000 listeners and, worse, 5,000 row instantiations. Window first - event costs follow.
- **Touch handlers on scrollable lists**: bind them `-passive` (`on-touchstart-passive`, `on-touchmove-passive`, [templates.md](templates.md)) so the browser does not wait for your handler before it scrolls - unless the handler must call `preventDefault()`, which a passive listener ignores. A non-passive one makes every scroll wait for it: keep it trivial (read coordinates, set a flag) and defer real work. Gate native drag-and-drop off for touch devices to avoid gesture conflicts.
- **`on-click-outside`** attaches one capture-phase document listener per element and cleans up on unmount - use freely for menus/popovers; don't hand-roll document listeners.

## How Updates Are Scheduled

Understanding the pipeline explains when you need `flushSync`:

1. **State write** → dependent effects are queued; computed invalidation runs immediately (computed reads are never stale).
2. **Microtask** → all queued effects run once, batched (multiple writes in one handler = one flush). This uses a microtask, not rAF, so **effects keep running in background tabs** - which is why audio state keeps flowing when the tab is hidden.
3. **DOM commit** → the attribute/prop writes the flush queued are committed on the next microtask (a flush that created components commits at its own end, so their `mounted()` sees it), drained until nothing is pending - before the browser paints, and in hidden tabs too. There is about one commit per microtask turn the writes span: a page that writes props from many tasks in one frame (5 or more), or between `await`s in one task, renders more than once a frame; see [Heavy readers](#heavy-readers-a-lagging-copy).
4. **`flushSync(fn)`** → runs `fn`, then forces steps 2-3 synchronously. Use it before reading layout (measure after write). What it guarantees: [reactivity.md](reactivity.md#what-flushsync-guarantees).
5. **`await nextRender()`** → the async counterpart: resolves once steps 2-3 have settled, including newly mounted conditional branches. Prefer it whenever you do not need the result synchronously.

## See Also

- [reactivity.md](reactivity.md) - reactive state, computed, untracked
- [templates.md](templates.md) - memoEach, contain, when/each
- [componentlib.md](componentlib.md) - cl-virtual-list
- [optimization.md](optimization.md) - production build and linting
