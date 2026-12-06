# Changelog

All notable changes to VDX are documented here. VDX is distributed by
vendoring — check the banner comment at the top of your `dist/*.js` bundles
(or `import { VERSION } from './vdx/lib/framework.js'`) to see which version
you have.

## 1.3.0 — unreleased

A correctness release that keeps 1.x's data flow. Bound fields stay uncontrolled - the DOM leads
while the user types, as in Svelte, Vue and Lit - and the three bugs that made that feel broken are
fixed: a re-render overwriting what you are typing, a `<select>` showing the wrong option when its
options arrive late, and components that lose their state or stop working when the DOM moves them.
One authoring helper comes with it: **`linked()` state fields** (`lib/utils.js`) - a value the user
changes and the page may also set, written `state = { value: linked(() => this.props.value) }`.
The `cl-*` components use it.

The framework stays compatible with 1.2: each change outside the `cl-*` components fixes behaviour
that was broken, or is listed in Upgrading with what to change (Upgrading 14 lists the minor ones,
and Upgrading 15 the template and router changes). The `cl-*` components take small breaks where
their data model was inconsistent (Upgrading 5 and 6, and the minor ones in 14). What a `cl-*`
component promises, subclassing included, is in
[componentlib.md](docs/componentlib.md#subclassing-cl--components).

**Read [Upgrading](#upgrading) first.** A few shapes of code that relied on the framework re-syncing
a text field now need a one-line change. The per-case detail behind each item, with what each case
was measured on, is in [upgrade-edge-cases.md](docs/upgrade-edge-cases.md#12-to-13).

### Upgrading

Ordered by how likely your app is to hit it.

1. **A raw `value="${}"` on a text input or textarea is written only when its bound value
   changes.** Before, every re-render of the component rewrote the field from state, which is what
   overwrote typing (a debounced search box lost keystrokes when anything else re-rendered).
   `x-model` is unchanged. "Text input" means a `<textarea>` or any `<input>` except checkbox,
   radio and range, so number and date inputs are included; checkbox and radio `checked=` bindings
   and range inputs keep 1.2's rule, and a `<select>` has its own (Form fields). **Code that resets
   a field by writing state a value it already holds now keeps the typed text** - a handler that
   clears, clamps or trims to the current value, or a reset with no handler (`state.q = ''` while
   it was already `''`). Fix: write the field in the handler (`e.target.value = rest`), or bind
   with `x-model`. This applies inside your own components too: a component that binds an inner
   text field to a prop its parent may clamp keeps the value in a `linked()` field (Components).

2. **Keyed list reorders keep components alive where the browser supports atomic moves.** In
   Chromium 133+ and Firefox 144+ a keyed `each()`/`memoEach()` reorder moves rows with
   `moveBefore()`: no `unmounted()`/`mounted()` pair fires, and focus and open popovers are kept.
   In other browsers (Safari today) the move disconnects and reconnects as before. **Write
   components to handle both:** set state once in the constructor, and only acquire/release
   resources in `mounted()`/`unmounted()`. **Scroll is the browser's**; a list that wants a moved
   row's scroll kept opts in: `each(rows, row, keyFn, { onReorder: keepScroll })` (Templates).
   Without `moveBefore`, focus is put back as
   [api-reference.md, moveNode](docs/api-reference.md#movenodenode-parent-before) describes, and
   the element gets `blur` then `focus`, so `on-focus` handlers run during a keyed reorder. To run
   on the fallback path in a browser that has `moveBefore` (testing, or opting out), call
   `setForceMoveFallback(true)`; `usesMoveBefore()` reports the path. **Your own `moveBefore()` on
   a VDX element** is atomic too: the element defines `connectedMoveCallback`, so it gets no
   `unmounted()`/`mounted()` either.

3. **`destroy()` on an overlay, gesture or windowing controller means "release until next use".**
   Before, a destroyed controller was dead: a `createAnchoredOverlay` overlay destroyed in `unmounted()`
   never opened again, so a `cl-dropdown` (or any of the 8 popover-style `cl-*`) stopped opening
   after being moved, or from the second open of an enclosing `cl-dialog`. Now the next `open()` /
   handler call / `attach()` re-arms it. Code that destroyed a controller *to* disable it for good
   should stop using it instead.

4. **Computed getters are lazy.** A class getter, an options-format `computed:` member and a
   `Store` getter run at their first read, not once at connect. The docs already said getters must
   be pure; only a getter with a side effect (or one reading something non-reactive) can tell.
   `node tools/scripts/getters.mjs <dir>` lists class getters (`get name() {`) that read a
   non-reactive field.

5. **`propsChanged` is not called for a change made while a component is detached**, as in 1.2: the
   next render reads the new value. One window differs from 1.2: a write from an ancestor's
   `disconnectedCallback`, made after the component left the page, reached its `propsChanged` on
   1.2 and is now stored only
   ([upgrade-edge-cases.md](docs/upgrade-edge-cases.md#13-upgrading-5)). Reads do see it now: a getter read while detached returns the
   current value, and an effect or `linked()` field reading a prop sees the change. **The `cl-*`
   props read once** - `cl-splitter` `panelsizes`, `cl-calendar` and `cl-colorpicker` `inline`,
   `cl-code-runner` `persistKey` - keep their first-rendered value. Set them before the element is
   connected (before `appendChild`, or in the template): one set by script right after
   `appendChild` comes after the first render and is ignored
   ([componentlib.md](docs/componentlib.md#values-the-user-and-the-page-share)). Re-key the
   component to start over.

6. **Values the user changes in 24 `cl-*` components are now `linked()` fields**
   ([componentlib.md](docs/componentlib.md#values-the-user-and-the-page-share) lists them), read as
   `el.state.value` (the prop, `el.value`, stays what the page wrote), and each of these
   components has **`reset(name?)`**, which drops the user's value(s) and follows the page again.
   What that changes:
   - **A different value from the page replaces the user's**, also after mount; an equal value,
     an equal copy of an array or object included, does not.
   - **`cl-textarea` shows the page's value after the user typed, and a native `form.reset()` now
     empties it**, as it already emptied `cl-input-text`: no event is sent and the page keeps its
     value, so call `el.reset('value')` after it. `cl-*` form reset comes in 1.4.
   - **1.2's own state keys for these values are gone** - undocumented, but readable as
     `el.state.*`: `internalValue`, `internalChecked`, `internalSelectedKey`, `activeTab`,
     `activeTabs`, `currentStep`, `isCollapsed`, `sortBy`/`sortDirection`,
     `selectedDate`/`rangeStart`/`rangeEnd`. Read the linked field instead, `el.state.<prop>`
     ([upgrade-edge-cases.md](docs/upgrade-edge-cases.md#13-upgrading-6) maps each); see
     [componentlib.md](docs/componentlib.md#subclassing-cl--components) for what a `cl-*`
     component promises.
   - **`cl-accordion` reports "nothing open" as `null`** in `change`'s `detail.value` (it was
     `undefined`).
   - **`cl-input-text` no longer ignores a page write while it is focused** (an Enter or Escape
     handler that clears the field now clears it). In `cl-input-text` and `cl-textarea`, a late
     write of an older value (`await save(v); state.text = v`) can replace what the user typed
     since; a trailing debounce that writes the latest value is safe.
   - **To filter or reject a value, a page writes its own state in the field's `change`
     listener**, and the field shows the page's value. With `value=` + `on-change`, also call
     `e.currentTarget.reset('value')` after the write; `cl-checkbox` and `cl-input-number` gain
     `reset(name?)` for this. **What this breaks:**
     - **A `change` listener that normalizes on every keystroke now rewrites the text as it is
       typed** under `x-model` (a text field's `change` fires per key): `Number(v)` turns a typed
       `1.5` into `15`. The `cl-*` field now behaves as a native `<input x-model>` with the same
       normalizer in `on-input` already did. Normalize on blur, Enter or submit instead.
     - **A child that clamps a value the page insists on** (child emits 10, the page writes 50
       back) now loops, and the loop is stopped (Upgrading 10).

7. **A getter read inside `propsChanged` sees the new value**, for every prop of a `setProps`
   batch; 1.2 returned the value from before the write. A getter read while the component is
   detached is current too (Upgrading 5).

8. **A component prop's change is one call, not two or every render.**
   - Except under `x-model`, when the page rewrites the value in its `change` listener: the
     component gets two `propsChanged` calls, first the value it sent and then the page's, so a
     `propsChanged` with a side effect runs for a value that is replaced at once
     ([templates.md](docs/templates.md#using-x-model-with-custom-components)).
   - A template that writes `undefined` or `false` to a component's prop (`x="${maybe}"`) calls
     `propsChanged` once with the resolved value. When the value resolves to what is already
     stored, nothing is called and the attribute is removed.
   - A re-delivered `NaN` is not a change. `0` -> `-0` stays no change.

9. **Keyed-list items are disposed in one order.** Two dispose paths disagreed on the order of
   `unmounted()` within one item whose template changes under the same key (a component in the
   item and one inside a `when()` of that item); they are now one path. Removing keyed items is
   unchanged. Only code that depends on that order can tell.

10. **Prop and attribute writes are committed on a microtask, before paint, and a parent's render
    reaches its children as one batch, the whole tree in one commit.**
   - **The commit runs on the microtask after the render, not at the next animation frame.** A
     value written in an event handler is in every component's props and DOM before that frame
     paints. Fixed by it: a field cleared by an Enter handler right after a burst of keys in one
     frame (a barcode scanner, paste + Enter, a busy page) now clears. A read of a bound text
     field's `value`, or a checkbox's `checked`, one microtask after the state write sees the old
     value; `await nextRender()` sees the new one.
   - **Hidden tabs commit.** On the frame clock a hidden tab had no frames, so child props, their
     `propsChanged` and attribute writes waited until the tab was visible again. Now they run
     while hidden - work a background tab did not do before, and what background playback that
     drives components through props needs.
   - **There is about one commit per microtask turn the writes span.** Each task that writes props
     gets its own commit, and so do writes separated by an `await` in one task: K writes, each
     followed by an `await`, get about K/2 commits (1.2: one). From about 5 prop-writing tasks a
     frame this costs more than 1.2 did - with 300 children reading one value, 20 writing tasks a
     frame dropped to 36 fps (60 on 1.2) - and a layout read in `propsChanged` becomes one forced
     layout per commit. A reader that is expensive to render should follow a lagging copy
     ([performance.md, Heavy readers](docs/performance.md#heavy-readers-a-lagging-copy));
     throttle utilities are planned for 1.4.
   - **`propsChanged` runs after every prop of a render is stored**, as `setProps` always did, so a
     handler reading a sibling prop sees the new one.
   - **A value reaches every level in the commit it is delivered in**, not one component level per
     frame.
   - **Loops are stopped.** If your app has a loop of writes that never settles - a child that
     reports to a parent whose write-back makes it report again - break the loop (compare before
     you write back) rather than relying on the framework to stop it. What 1.3 does
     ([reactivity.md, The loop stop](docs/reactivity.md)):
     - A circuit breaker counts the framework's three loops - the effect flush, the commit and
       the settle queue (`mounted()` hooks and other continuations) - once per pass. Work past
       1,000 passes of one loop, or a second from its 20th pass, in one task **yields**: the rest
       runs in the next task, with one `console.warn`, and the browser paints and handles input in
       between. A `flushSync()` in a task that has yielded returns with the DOM not yet current;
       `await nextRender()` waits for the held work. Time only yields, so a breakpoint, an
       `alert()` or a slow device never stops finite work.
     - **The stop** is a count: 50,000 passes of the three loops together without the framework
       once ending a task quiet (a loop with no work per pass is stopped in about 20-150 ms; at
       11 ms a pass, in about nine minutes, after a "probably a loop" `console.error`), or a chain
       of `mounted()` hooks 1,500 links deep. A microtask hop or an `await nextRender()` is not a
       turn; input from the user is, even in a queued burst: a key, pointer, mouse or touch press
       or release, a wheel scroll, or text input (`beforeinput`, `compositionend`), but not
       `click` or `input`. One `console.error` (`[VDX] loop stopped: ...`, naming which loop ran
       last and no component), and the `Error` is thrown on a timer, never to a caller.
     - Every pending effect, render, prop write and `mounted()` hook is dropped, from every
       component, and every queued `propsChanged` call, detached or not; nothing is repaired;
       native DOM writes still apply.
     - The stop names and disposes nothing, and calls no `renderError()`: code that writes again
       after a stop restarts the loop, which is stopped again on a fresh count. What holds after a
       stop, and when a restart is stopped, is in [reactivity.md](docs/reactivity.md), **The loop
       stop**; nothing else is promised.
     - A built-in message is shown at the top of the page until reload: "A critical error in the
       application occurred. ..." (`[data-vdx-loop-stop]`).
     - **New: `onLoopStop(fn)`** - replaces the built-in message: called for every stop, on a
       timer, with the error. If it throws or its promise rejects, the message is shown.
     - Rendering one component row by row with `flushSync()` for over a second yields, so the
       later measurements read stale layout: yield to the browser every half second yourself
       ([the recipe](docs/reactivity.md)).
   - **An error in `propsChanged` or in a commit no longer stops the rest of the work**: every
     handler of the batch runs and every component and attribute of the commit is written. Then
     `flushSync()`, `flushRenders()`, `setProps()` and a direct `el.x = v` throw the first error to
     their caller, and later errors are reported on a timer (`window.onerror`)
     ([components.md, propsChanged](docs/components.md#propschangedprop-newvalue-oldvalue)).
   - **A `flushSync()` nested more than 10 deep**, counting the outermost flush, does not nest
     further: it returns without flushing and the enclosing flush finishes its work, with one
     `console.error` (`[VDX] flushSync: flushSync nested more than 10 deep - finished without
     nesting further`).
   - **A prop written from outside a component before its `mounted()` is stored at once and
     delivered after it.** Script writes (setter, `setAttribute`, `setProps`) and the parent's
     render alike: `mounted()` reads the latest value, then each change reaches `propsChanged()`
     in write order with its own `oldValue` (1.2 delivered some of these before `mounted()`, and
     `mounted()` read the older value). The setter's caller sees the handler's effects at the
     next microtask or `flushSync()`, and a handler's error goes to a timer. A write to a
     component's prop during its constructor or first render - its own, or a child's its render
     creates - still reaches `propsChanged()` before `mounted()`, as on 1.2. A component that subscribes in `mounted()` and re-subscribes in
     `propsChanged()` can subscribe twice when the value changed before its hook, as on 1.2
     ([components.md, writes before mounted()](docs/components.md#writes-before-mounted)).
   - **A component created and removed within one commit never runs `mounted()`**, nor
     `propsChanged()` or `unmounted()`, as `append(el); el.remove()` in one task.
   - **`flushSync()` runs the `mounted()` hooks queued before it first**: the hooks queued before
     the `flushSync()` run before the effects queued after them, so a component connected before
     a `flushSync()` mounts before that flush's effects run (1.2 ran them first) ([reactivity.md](docs/reactivity.md#what-flushsync-guarantees)).

11. **Fixes you may have worked around** - check for a workaround that now double-applies:
   `flushSync()` runs until nothing is pending (a wrapper's inner control is written once; effects
   that keep re-scheduling each other are stopped by the loop stop, with a `console.error`);
   `cl-input-number` emits only parsable, in-range values while typing; `optimize.js` exits non-zero
   when its output does not parse (a build script that ignored its output now fails); `cl-*` keep
   their state across a move instead of re-reading props; `pruneTemplateCache()` does nothing (the
   cache is a `WeakMap`); a `<select>` takes its bound value when matching options are inserted.

12. **An `x-model` with `${...}` in its path throws.** `x-model="items.${id}.name"` used to bind
   only the last static piece of the path (`.name`), silently. Typing then wrote somewhere
   unexpected, and the tutorial's keyed-list example did exactly this. Bind a row with
   `value="${...}"` and an `on-input`/`on-change` handler. The template lint reports it as
   `t2-xmodel`, in any context.

13. If you vendor `dist/` or the tools, **re-vendor both**: fixes land in the compiler, the renderer,
   both minifiers and `optimize.js`. **The `cl-*` components now import `lib/utils.js`** (for
   `linked()`): a vendored componentlib needs `utils.js` beside `framework.js`. Importing it runs
   its module code once, which reads and writes one localStorage key for the theme store
   (`<prefix>_dark`).

14. **Minor changes to undocumented behaviour.** The undocumented `el._vdxStyle` setter is gone;
   `reactive()` no longer runs an object's own getters while wrapping it; `cl-code-runner`'s Reset
   button and `reset()` drop the edits and go to the page's `activeFile`, else the first file
   (`reset('files')` keeps the open tab); `setDebugComponentHooks`' `propSet` hook is called
   `(tag, prop, value, isMounted)` (1.2 passed the value twice); some error and warning texts are
   reworded. Code matching a message text should match less of it.

15. **Two template and router changes outside `cl-*`.**
   - `router-link` in HTML5 mode now leaves alone a click something else already cancelled
     (`preventDefault()`), and a synthetic `new Event('click')`, as hash mode did. A card link
     whose inner control calls `preventDefault()` without `stopPropagation()` no longer navigates.
     To follow a link from script, click its inner `<a>`
     ([routing.md](docs/routing.md#declarative-navigation)).
   - A mismatched close tag now closes the element it names, also across an omitted optional end
     tag (`<li>a<li>b</ul>`, `<p>` without `</p>`): what follows the container lands outside it.
     Write `</li>` and `</p>`; implied end tags are not implemented.

### Form fields

- **Typing is never overwritten by an unrelated re-render** (Upgrading 1).
- **A bound `<select>` follows state** - at every re-render, as in 1.2, and now also whenever its
  options change (options that load late or reload show state's value again). A user's pick that
  the page never writes back is overwritten then too: write the pick back in the handler,
  synchronously.
- **A non-binary `cl-checkbox` now decides its tick from `value` and `checkbox-value` before
  `checked`** ([the rule](docs/componentlib.md#cl-checkbox)); under `x-model`, start the model at
  `null`.
- Fixed:
  - A bound `<select>` shows its bound value at first render; 1.2 showed the markup default (the
    option marked `selected`, else the first). State decides: marking an option `selected` as
    well conflicts with the binding, and the binding wins. An empty, `null`, `undefined` or
    `false` value still leaves the markup default at first render
    ([the rule](docs/templates.md#select-dropdowns)).
  - `x-model` on a radio with `value="${v}"` is checked from state (it was never checked).
  - `cl-input-number` no longer clamps every keystroke, and an emptied field ends at `min`, not `0`.
  - `cl-chips` clears its box after a pasted list becomes chips.
  - `cl-input-mask` accepts pasted, dropped and IME input through its mask, and keeps its
    required error when the user empties it under `x-model` or `value=` + `on-change`.
  - A `cl-*` literal starting value is read as a number where the value is numeric
    (`activeindex="0"` opened no accordion tab).
  - `cl-otp`: Backspace on a filled box sends `change` once.
  - `cl-tree` treats keys `0` and `''` as keys.
  - `cl-input-password` `show-strength` takes effect when it changes.
  - `cl-autocomplete` shows the label of the value's suggestion, and keeps a pick made while a
    keystroke's debounce is pending.
  - `cl-calendar` re-formats when `date-format` or `selection-mode` changes.
  - A half-typed `cl-calendar` date or `cl-input-mask` value survives a move.
  - `cl-inplace` keeps a page change made while its editor is open.

### Components and lifecycle

- **New: `linked()` state fields** (`lib/utils.js`). In a component's initial state,
  `value: linked(() => this.props.value)` reads the prop until the component writes
  `this.state.value = v`, then the written value until the prop changes, then the prop again.
  `delete this.state.value` (or `resetLinked(this.state, 'value')`) goes back to following it;
  `deps()` and `keep(written, value)` refine what "changed" means, and
  `linked(value, { deps, live: true })` also follows state, not only props
  ([components.md](docs/components.md#values-the-user-and-the-page-share-linked)).
  `optimize.js --lint-only` reports a constructor write to a linked key, which replaces the
  marker and leaves plain state.
- **`super.mounted()`, `super.unmounted()`, `super.afterRender()` and `super.propsChanged()`**
  run from any subclass: `Component` has them as empty methods (a subclass of a `cl-*` class
  threw when the class did not define the hook). In `framework.d.ts` the four hooks stay
  optional, so under TypeScript's `--strict` write `super.mounted?.()`.
- For information: undocumented `cl-*` methods were removed or renamed, so a subclass's override
  of one is no longer called: `ClInputPassword.calculateStrength` (now the read-only getter
  `strengthInfo`), `ClCalendar.syncValueToState`, `ClInputNumber.emitValue`,
  `ClToggle._getCheckedState` and `ClVirtualList._initializeSelection`
  ([componentlib.md](docs/componentlib.md#subclassing-cl--components)).
- **`json-*` hydration of a declared prop on a reconnect** is committed like any prop write, so a
  new value replaces the user's; the first connect is unchanged.
- **`cl-code-runner`'s Reset button resets the editor**: `reset('activeFile')` drops the open tab
  only and keeps the edits, `reset('files')` the edits only, `reset()` both.
- Fixed: `cl-autocomplete` no longer commits a pending keystroke over a page write or `reset()`
  made before its debounce runs; `cl-calendar` compares a `Date` value by its time, so a fresh but
  equal `Date` at each render keeps the user's month, day and typing.
- **Keyboard navigation in `cl-dropdown` and `cl-autocomplete` keeps the active option in view**
  past the visible ones; `cl-multiselect`, `cl-dialog`, `cl-sidebar`, `cl-inplace` and
  `cl-code-runner` wait for the render, not a frame, before they scroll or focus.
- `moveNode()` is exported for app-made moves that should keep components alive; it keeps focus
  where the focused element survives the move
  ([api-reference.md](docs/api-reference.md#movenodenode-parent-before)), and scroll with
  `keepScroll` (`const restore = keepScroll([node]); moveNode(...); restore();`).
  `setForceMoveFallback()` and `usesMoveBefore()` are exported too (Upgrading 2).
- `cl-dialog` gains `dialog-style`; `style` keeps landing on the host. `defineComponent` warns
  when a component declares a `style` prop: `style=""` lands on the host element, so the prop is
  never delivered. In `componentlib.d.ts`, `ClDialogProps.style` is now `dialogStyle` and
  `ClAccordionProps.activeindex` no longer takes an array (neither worked at runtime); an object
  typed as `ClDialogProps` with `style`, or an array `activeindex`, no longer compiles.
- **`styles/theme.css` now defines `--primary-text`**, which some `cl-*` labels use for contrast.
  If you set `--primary-color`, set `--primary-text` too
  ([componentlib.md](docs/componentlib.md#creating-custom-themes)).
- **SVG attributes keep their case** (`gradientUnits`, `viewBox`...) when an SVG element is built
  outside an `<svg>` (an inner template's root, or under a dynamic `<svg>`); they were lowercased
  and ignored.

### Templates, lists, reactivity (unreleased on main since 1.2.0)

- **New: `onReorder`** on keyed `each(items, row, keyFn, { onReorder })` and `memoEach()`'s
  options: called once per update that moves a row, before the first move, with the reused rows'
  nodes; a function it returns runs after the last move. **`keepScroll`** (`lib/utils.js`) is the
  one that keeps scrolled elements in moved rows where they were (Upgrading 2).
- `memoEach()` that first renders empty populates later (`763b9e5`).
- Scoped styles: `:host-context(X)` (new, `774b07d`); `:host(X)` matches parentheses by depth
  (`9ede2ad`); styles no longer lose their tail when `:host` is expanded (`1310098`).
- Router: an outlet attached before the first navigation resolves renders (`ea1f05e`);
  `router-link` leaves modified and non-primary clicks to the browser (`f1b3546`). Cancelled and
  synthetic clicks: Upgrading 15.
- Template parser: static text after a leading `${}` in an attribute is kept (`href="${id}/edit"`
  dropped `/edit`; on a component the prop now arrives as the string). Mismatched close tags:
  Upgrading 15.
- `scrollToIndex` measures `measureElement` (a header above the items shifted the target).
- A static element nested in an `<svg>` with a dynamic attribute
  (`<svg width="${w}"><g><circle r="5"/></g></svg>`) no longer hangs the page; pre-existing in
  1.2.
- `versionedList` mutators that return the array (`sort`, `reverse`) return the tracked list.
- `0 in arr` re-runs after a push; `Object.keys(o)` re-runs after adding a key whose value is
  `undefined`.
- Two stacked modals (`cl-dialog`, `cl-sidebar`) share one counted body scroll lock: closing one
  no longer unlocks the page under the other. **Vendored componentlib copies need the new
  `ui/overlay/scroll-lock.js`** beside `dialog.js`/`sidebar.js`.
- `memoEach()` renders rows pushed onto its array in an ordinary slot (it needed another read of
  the array's length to notice), and reuses a valid cached row instead of recomputing it.
- Scoped styles pass `@font-face`, `@property`, `@page`, `@import` and `@layer a, b;` through
  unscoped, and a `}` inside a string no longer ends a rule.
- `memoize()` recomputes when its array/object argument was mutated in place since the last call.
- Docs: `store.subscribe()` re-runs when what the callback reads changes (a callback that reads no
  key never re-runs - the tutorial example did that); the "inline handlers capture a stale
  closure" warning is removed (they do not).

### Size

- `dist/framework.js` gzip (stdin, GNU gzip default level, one machine): 31,766 B (1.2.0) ->
  37,475 B (1.3.0), **+5,709 B (+18.0%)**. `dist/utils.js`: 3,028 -> 4,256 B (`linked()`,
  `keepScroll`). Per commit in each commit message.
- Slower than 1.2.0 (headless Chromium and Chrome, median of five runs;
  [docs/tasklists/2026-12-03-v1x-review-r6/bench-r6-summary.md](docs/tasklists/2026-12-03-v1x-review-r6/bench-r6-summary.md)):
  a `cl-input-text` keystroke, reordering `cl-*` rows on the remount path (no `moveBefore`), a
  bound select's first render, adding an option to a bound select (up to 1.32x), and many
  prop-writing tasks a frame or awaited writes in one task (Upgrading 10). The benches ran on the
  frame clock, before the microtask commit, whose cost is in Upgrading 10.

### Deprecated (still working in all of 1.x)

- `opt()`, `createMemoCache()` / `{ itemCache }`, `emitChange`'s third argument.
- `pruneTemplateCache()` is a no-op: the template cache is now a `WeakMap`.

### Tooling

- `optimize.js` exits non-zero when its output does not parse (it printed "Done!").
- Both minifiers keep the newline between class fields separated by a comment. A field ending in a
  number or identifier directly before the next (`x = 1\n y = 2`) still minifies to a syntax error;
  that is fixed in 1.4.
- `vdx-tools.zip` includes `tools/js-scan.js`, so the released lint loads; and
  `tools/parse-check.js`, which `optimize.js` and `bundler-esm.js` now import - **copy it when you
  vendor `optimize.js`**.
- Unchanged, known: `optimize.js`'s `contain()` wrap and `--auto-fix` can mis-inline a local
  (a reassigned `let`, a shadowed callback parameter); fixing it is planned after 1.3.
- The debug formatter no longer throws on BigInt or cyclic values.
- The template lint's `t13` and `optimize.js`'s prop-shadow and linked-key checks see a component
  class written inline in `defineComponent('tag', class extends Component {...})` (they skipped
  it), and the linked-key check reads a class-field `state = {...}`.
- Template lint: a subclass that redeclares a flag as a string prop is classified as the runtime
  does (`t13` flagged it); a report lands on its own element's line, not on an earlier element
  with the same attribute text that was skipped, nor on a commented-out copy.
- Template lint: `t5-props` no longer warns on `children=` or `slots=` passed to a component; both
  are reserved props, never declared.
- `lib/framework.js` exports `STATE_FIELD`, the symbol `linked()` (in `lib/utils.js`) uses to
  install itself in a component's state. It is how utils reaches core, not documented API.

## 1.2.0 — 2026-09-23

A large correctness release. The headline feature is top-layer overlay
anchoring; the bulk of the work is the **attribute contract** — one stated rule
for what a template's literal text and its `${}` values mean on a native
element and on a component — arrived at by generating the cross product of that
space (3528 cells) instead of hand-writing assertions, and fixing everything it
disagreed with. Most entries below are cases that previously rendered silently
wrong DOM or delivered a silently wrong prop.

**Read [Upgrading](#upgrading) first** if you have an app on 1.1.0: a handful of
these fixes change behaviour that existing code may have been written around.

### Overlays escape clipping (top-layer anchoring)

- **New framework primitive: `createAnchoredOverlay`** (`lib/overlay.js`,
  imported directly like `createWindowing` / `createRowGestures`). Positions a
  floating panel against an anchor — a DOM element, anything with
  `getBoundingClientRect()`, or a `{ x, y }` point — and promotes it to the
  browser **top layer** via the native Popover API. That escapes ancestor
  `overflow` clipping, `transform`/`contain` containing blocks, and z-index
  stacking all at once, with **no DOM move** — so template diffing, refs,
  reactivity, and any enclosing focus trap (e.g. `cl-dialog`'s) keep working.
  Handles flip on all four sides, viewport clamp, `matchAnchorWidth`, max-height
  with internal scroll, and outside-pointerdown / Escape / scroll dismissal.
  Feature-degrades to plain `position: fixed` where the Popover API is absent.
- **Every popover-style `cl-*` component now uses it** — `cl-dropdown`,
  `cl-multiselect`, `cl-autocomplete`, `cl-calendar`, `cl-popover`, `cl-tooltip`,
  `cl-action-menu`, and `cl-context-menu`. Opening one inside a `cl-dialog` (or
  any `overflow:auto` / transformed ancestor) no longer clips the panel — the
  reported `cl-dropdown`-in-`cl-dialog` clipping bug. This retires the
  per-component backdrop divs, global Escape listeners, and the duplicated
  fixed-position/flip math in the two menu components.
- **No API changes.** Props, events, and documented public methods are
  unchanged. `cl-popover.show()`, `cl-tooltip.show()`, and
  `cl-context-menu.open()` are now `async` (they return a promise; the open
  state is still set synchronously, so callers observe no difference).
- **Dark mode fix**: overlay panels no longer render black text. Promoting a
  panel to a popover makes the UA `[popover]` rule force `color: CanvasText`,
  overriding the inherited theme color; panels now set `color: inherit`.

### The attribute contract

The rule, now stated in [docs/templates.md](docs/templates.md) and
[FRAMEWORK.md](FRAMEWORK.md): **literal template text is HTML and follows HTML
rules; an interpolated `${}` value is JavaScript and reaches the component with
its type intact.** The two attribute sinks (the compiler's static path and the
renderer's dynamic one) disagreed about this in a dozen ways, and neither
implemented the component half at all.

- **`${}` values reach a component's prop losslessly.** Numbers stay numbers,
  objects stay objects, functions stay functions. Roughly half of
  `HTMLElement`'s surface collides with ordinary prop names (`id`, `title`,
  `lang`, `dir`, `slot`, `translate`, `spellcheck`, `tabindex`…), and those props
  used to be routed through the inherited DOM property, where `'false'` became
  `true` and an object became `"[object Object]"`. Ownership — does this
  element's own class declare the name? — now decides, so a name a component
  declares goes to the prop and an inherited DOM name keeps native semantics.
- **The attribute is a devtools mirror, not the transport.** A string prop still
  shows up as an attribute; a non-string one no longer stringifies into the DOM
  (`title="${obj}"` used to produce that object's text as a real tooltip, and a
  function wrote its whole body into an attribute).
- **Registration timing no longer changes what a prop is.** A lazily
  `import()`ed component that registers after its call site rendered now
  receives the same values as one registered up front — previously it got the
  *string form* of everything (`${5}` → `"5"`, `${obj}` → `"[object Object]"`,
  `${false}` → the declared default). Values are held in a side channel and
  drained when the element upgrades. The template compiler no longer freezes
  "is this a component?" into its cache at compile time, which also fixes an
  `on-*` handler and an `on*`-named prop being refused on a not-yet-registered
  component, and `on-change` handing the handler `e.target.value` instead of
  `e.detail.value`.
- **Enumerated attributes speak their own vocabulary.** `spellcheck`,
  `draggable`, `contenteditable` and `translate` are not boolean attributes:
  removing one means *inherit*, and `spellcheck`/`translate` default to **on**.
  `spellcheck="${false}"` therefore used to turn spellcheck **on** — the exact
  inversion. They now write the word each attribute actually speaks (`translate`
  spells off as `"no"`), and nullish still removes the attribute, which is what
  "unspecified, inherit" means.
- **Boolean-attribute names on a component are just prop names.**
  `<cl-toggle checked="false">` used to arrive as boolean `true`, because a set
  of *native HTML* attribute names was being applied to custom elements. Strings
  now arrive as authored — read them with **`boolProp()`**, exported from
  `lib/framework.js` and `lib/utils.js`, which is also what the `cl-*` library
  now uses at 109 read sites across 31 components (including forwards into real
  `<button disabled=…>` attributes, the half that gets missed). Four different
  hand-rolled coercions are gone.
- **`undefined` means "not provided" on updates too**, resolving to the prop's
  declared default, so `${maybeMissing}` can no longer blow past the default the
  second time it evaluates. `null` stays an explicit `null`, and neither is ever
  stringified into the DOM (`id="${null}"` used to produce `id="null"`).
- **A valueless attribute parses to `""`, not to its own name.** `<div class>`
  rendered `class="class"`, and `<div contenteditable>` was not editable.
- **A host-applied name that a class also declares now reaches both.**
  `class`, `style`, `aria-*`, `data-*`, the global booleans (`hidden`,
  `itemscope`, `autofocus`, `inert`) and the enumerated names act on the host
  element whatever the tag — but if the component declares one as a prop, it now
  hears the value with its type intact as well. `el.hidden = true` on such a
  component hides it exactly as a template would.
- **`allowfullscreen`, `nomodule`, `playsinline` and `inert`** are recognised as
  boolean attributes. They took the plain-attribute path before, so a falsy
  `${}` *wrote* them — an `<iframe allowfullscreen="${0}">` was permitted
  fullscreen. `inert`'s absence also let a component declaring an `inert` prop
  shadow the native property so host inertness never activated.
- **Attribute names are matched case-insensitively.**
  `<div SPELLCHECK="${false}">` missed the enumerated branch entirely.
- **A native form control's nullish binding clears the live value**, not just
  the attribute — a control's `value` property does not track its attribute, so
  the old text stayed on screen and stayed reachable through `el.value`. Only a
  value this renderer actually set is cleared, so uncontrolled inputs and
  `x-model` on an unset key keep what the user typed.
- **`data-*` no longer stringifies an object** into the DOM and hands it to the
  component in place of the declared default.
- **SVG**: a hyphenated tag inside `<svg>` is an SVG element, not a component
  (it was losing its attributes and stranding its children); SVG has no boolean
  attributes, so those are presence-only there rather than expando properties.
- **`propsChanged` fires once per change.** `count="${'5'}"` → `${6}` fired
  twice — `('count', null, '5')` then `('count', 6, null)` — and the documented
  `propsChanged(prop, newValue)` pattern processed the `null`.
- **A kebab-spelled attribute for a camelCase prop updates.** It delivered on
  the first render and never again, so a stale object looked like it worked.

### Templates, slots and lists

- **`each()` no longer silently discards `when()` / `contain()` / `memoEach()`
  items.** A lazy directive kept its payload on a marker that `each()` flattened
  away, so the item vanished with no error. `when()` now resolves to its branch;
  `contain()`/`memoEach()` and non-template item values (string, number, array,
  `raw()`, function) throw a describing error, and the new **`t9-list-item`**
  lint catches them at the source line. `null`/`undefined`/`false` still skip.
- **A `when()` branch that returns an array is its items**, in a slot, as an
  array item, and in attribute position (where a function-form `when()` used to
  stringify to `"[when]"`). Arrays are now flattened *after* each item resolves,
  so the array-of-templates and marker refusals cannot be escaped one `when()`
  deep.
- **`contain()` renders array items in order.** `['A','B','C']` came out `CBA` —
  every item was inserted directly after the same placeholder.
- **`contain()` parses `raw()`** instead of stringifying the marker, for a
  contained single value and a contained array item alike.
- **`memoEach()` inside a `contain()` boundary renders** instead of printing
  `[memoEach]`; a `contain()`, `memoEach()` or array used as an *item* of a slot
  array is refused by name rather than rendering `[object Object]`.
- **A `contain()` boundary's DOM is disposed with the slot that owns it.**
  Hiding a `when()` branch containing a boundary that had replaced its content
  left orphaned nodes on the page, and re-showing the branch rendered a second
  copy beside them. (Pre-existing since 2025-12-26.)
- **Keyed list items track their DOM live.** An item whose root contains a slot
  can change node count later, so a move re-inserted detached nodes and stranded
  live ones. Also, an all-empty keyed list no longer trips the "created 0 nodes"
  sanity check, which was discarding all DOM reuse on every update.
- **Object-form `style` clears keys the new object omits**, and a preceding
  `cssText` string no longer leaks its declarations into the next object. A
  refused (dangerous) style value now clears rather than leaving the previous
  render's style on screen.
- **A function passed into a slot no longer freezes at first render.** It gets a
  stable-identity wrapper that dispatches to the latest closure, created lazily
  so a value that stops being a function still propagates. **Classes are handed
  over unwrapped** — the wrapper called through `.apply()`, which a constructor
  refuses, and it hid `.name`, `.prototype`, statics and `instanceof`.
- **A `DocumentFragment` returned into a slot or an array** is cleaned up
  correctly (it empties on insert and has neither `.after()` nor `.remove()`).
- **Dynamic SVG children render in the SVG namespace.** Static SVG already
  worked, but `raw('<circle …/>')` inside an `<svg>` parsed in the HTML
  namespace and inserted non-painting `HTMLUnknownElement`s, and a multi-root
  static `html\`\`` fragment interpolated into an `<svg>` skipped the
  namespace-correction guard, which only handled single-element roots.
  `each(items, item => html\`<circle …/>\`)` is the supported way to render
  data-driven SVG children.
- **A literal attribute is written the same way from both sinks.** A literal
  `<input value="x">` set the live *property* on the renderer's path and the
  *attribute* (the form's default) on the compiler's static path, so which one
  you got depended on an unrelated `${}` elsewhere in the template.
- **Deferred DOM writes are dropped if the effect that queued them was
  disposed**, so a custom element's property setter can no longer run against a
  torn-down binding.
- **A bare array in non-attribute markup is documented as an anti-pattern.** It
  is `String(array)` — comma-joined, with no keyed placeholders — so a stable
  array mutated in place and interpolated bare goes stale. Use `each()` for a
  list, `join()` for joined text. `each()`, `memoEach()`, arrays in attribute
  position, `props.children`, named slots and an inline `${[a, b]}` are all
  unaffected.

### Components and lifecycle

- **Light-DOM children are adopted live** instead of being serialised through
  `innerHTML` and re-parsed. A listener attached to a child survives, a nested
  component stays the same instance, and the comment anchors a parent's bindings
  need are kept — a slot written straight between a not-yet-registered
  component's tags used to go blank on the first update.
- **A `connectedCallback` on a detached element is not a connect.** Adopting an
  already-upgraded nested child rendered it once in limbo, building a ghost
  grandchild that never got `mounted()`/`unmounted()`, then again on the real
  connect.
- **`cl-code-editor`** binds its textarea's `spellcheck` to the prop instead of
  forcing it imperatively.
- **`cl-*` flags honour `="false"`.** `cl-code-block` declares `copyable: true`
  and read it with plain truthiness, so `copyable="false"` was showing a copy
  button on 15 tutorial pages — one of 18 live call sites the new type-aware
  lint found.

### Reactivity

- **`computed()` no longer strands its dependents after a getter throws.** A
  getter that threw and later healed left dependents holding the error forever:
  the lazy `get()` path never set `failed`, then never cleared it, then cleared
  it without waking anyone. Fixed across three rounds, and the flag machine is
  now enumerated cell by cell in `tests/node/computed-cells.mjs` (14 cells, in
  node, ~0.1s) so the next change to it is visible rather than silent.
- **`setEffectErrorHandler()` returns the previous handler**, so save/restore
  works.

### Router

- **A `:param*` wildcard following a named param no longer swaps values.**
  Patterns like `/u/:universe/tree/:path*/` collected param names in two passes
  (all wildcards, then all single segments), desyncing the name order from the
  regex capture-group order — `#/u/demo/tree/file.js/` bound
  `{ universe: 'file.js', path: 'demo' }`. Compilation now scans left-to-right
  in a single pass (`{ universe: 'demo', path: 'file.js' }`).
- `setProps()` — the path the router uses to hand route params to a component —
  resolves `undefined` to the declared default, the same as the property setter.

### Security

- **A literal inline handler is refused in fully static markup too.** A static
  `onclick="fn()"` in a subtree with no `${}` anywhere reached the DOM and ran,
  while the same text next to a dynamic binding was refused — the compiler's
  static path had no guard. Both sinks now share one refusal rule, and the
  **`t10-inline-events`** lint reports both forms at the source line.
- **A blocked URL renders as `about:blank`** rather than `''`. An empty `href`
  resolves to the current document, so a blocked link silently reloaded the page
  (and inside a frame, re-entered the frame's own document); an empty `src`
  re-requests the current page in some browsers. *Absent* bindings still produce
  `''` so the attribute is dropped. Tradeoff: a blocked `<img>`/`<audio>`/
  `<video>` src now also logs one `net::ERR_UNKNOWN_URL_SCHEME` in Chrome
  alongside the existing `[VDX Security]` warning.
- `sanitizeUrl()` no longer decodes HTML entities — sanitized URLs are set as
  attributes or properties and never re-parsed as HTML, so the decode was
  defending against a parser that is not in the path (and was incomplete anyway:
  `&#058;` and `&#x003a;` never matched its fixed list). Its documented scope is
  now explicit: it answers "can this URL execute code", not "where does this URL
  point" — it is not, and cannot be, an origin check.

### Tooling

- **Template lint gains six checks** — `t9-list-item`, `t10-inline-events`,
  `t11-attr-stringify`, `t12-manual-bind`, `t13-bool-false` (error) and
  `t14-bool-string` (warn) — for patterns the docs already banned but nothing
  enforced. `t13`/`t14` are **type-aware**: they read the component's declared
  prop default, so `flag: false` makes `flag="false"` an error while a prop
  declared `text: ''` is left alone. Static `.html` pages are exempt from `t14`;
  that case is exactly what `boolProp()` exists for.
- **A lint run that checked nothing now fails.** An existing directory with no
  lintable files printed "✓ No template binding issues found" and exited 0 —
  indistinguishable from a clean run over a thousand files. The runner reports
  the file count and exits 1 on zero.
- **The scanner reads code, not prose.** Both scanners misread `n++ / 2` as the
  start of a regex and blanked the rest of the line, silently suppressing
  `t3`/`t9`/`t12` — whether a violation was reported depended on where the line
  break fell. The regex-vs-division rule now lives once, in `tools/js-scan.js`,
  shared by the linter, the optimizer and `convert-to-class`.
- **The bundler refuses to ship a broken bundle.** It now runs `node --check` on
  what it is about to write (a duplicate top-level `const` across two `lib/core/`
  modules is a `SyntaxError` in `dist/` that no suite running `lib/` can see),
  verifies every relative import left in `dist/` resolves *inside* `dist/`, and
  masks comments before scanning imports — a JSDoc `@example` line naming a real
  sibling module was creating a dependency edge and could reorder the bundle.
- **New checks you can run:** `node tests/node/dist-check.mjs` (dist/ parses and
  is not stale — the framework runner runs it first), `node
  tests/node/computed-cells.mjs`, `node tools/scripts/test-bundler-scan.mjs`,
  and `cd tests/e2e && node run-attr-matrix.js` for the attribute-contract
  matrix. The in-browser test runner now takes its verdict from page state
  rather than console ordering, and reports a module that 404s or throws on
  import as a failure instead of a short run.
- Test counts at this point: 785 framework tests, 18 component E2E suites, 3528
  matrix cells with 0 disagreements, 202 files linted clean.

### Docs

- **The attribute contract** is written up in
  [docs/templates.md](docs/templates.md), with the two new guarantees
  (lossless props, registration-timing independence) linked from FRAMEWORK.md's
  "Passing Props".
- **A Banned Patterns section** in [docs/tutorial.md](docs/tutorial.md) names
  what each banned pattern does at runtime and which lint check catches it, with
  callouts in the interactive tutorial where each feature is introduced.
- `boolProp()` is documented as a footgun preventer in FRAMEWORK.md,
  [docs/api-reference.md](docs/api-reference.md) (with the full input table) and
  [docs/componentlib.md](docs/componentlib.md) (the rule for `cl-*` authors).
- `class`, `style`, `aria-*`, `data-*` and the global booleans are consumed by
  the host element before reaching props, so `${}` does not preserve their type
  there; ARIA in particular is defined in terms of literal strings.

### Upgrading

Everything here was previously wrong in a way that produced silently incorrect
DOM or a silently mistyped prop, so no correct code should need changing. The
cases worth checking:

1. **`<el boolattr="false">` written as literal text is ON.** Literal text is
   HTML, and presence wins. This was inconsistent before (a fully static
   element disagreed with one that had a dynamic sibling). Write
   `disabled="${false}"`, or omit the attribute — `t13-bool-false` flags every
   occurrence for you.
2. **A flag prop on a component arrives as the string you wrote.** If you read
   one with `props.x === true` or bare truthiness, switch to `boolProp(props.x)`.
   Bare truthiness makes the string `"false"` true.
3. **`spellcheck` / `draggable` / `contenteditable` / `translate` with `${}`
   now do what you wrote.** If you compensated for the old inversion (e.g. wrote
   `spellcheck="${true}"` to get it off), remove the workaround.
4. **A lazily registered component now receives real values.** Code that
   defensively parsed a stringified prop (`Number(props.count)`,
   `props.flag === 'true'`) will now see a number or a boolean. `boolProp()`
   handles both spellings; `Number()` on a number is a no-op.
5. **`undefined` on an update resolves to the declared default.** If you used
   `${undefined}` to mean "clear this prop", use `${null}`.
6. **`contain()` array order changed** from reversed to source order. Any layout
   that looked right because of the reversal will now be reversed.
7. **A static `onclick="…"` no longer runs.** It is refused with a console
   warning, like the interpolated form. Use `on-click`.
8. **`each()` items that are `contain()` / `memoEach()` / plain values now
   throw** instead of rendering nothing. Wrap them in a template:
   `html\`<li>${…}</li>\``.
9. If you vendor `dist/`, **regenerate it** (`node tools/bundler-esm.js`) —
   several fixes are in the compiler and the renderer.

## 1.1.0 — 2026-07-13

### Safeguards (fail fast on common footguns)

- **Lit/Vue attribute syntax now throws.** The template parser rejects binding
  sigils — `?attr`, `@event`, `.prop`, `:attr` — pointing at the VDX equivalent
  (`disabled="${cond}"`, `on-*`, plain attributes). Previously they became
  silent dead attributes.
- **DOM-method name collisions now throw.** `defineComponent` rejects a method
  or computed named after a structural/attribute/event DOM method (`remove`,
  `append`, `closest`, `getAttribute`, `addEventListener`, …) — these are bound
  onto the element and would shadow the native method, breaking rendering and
  teardown. Behavioral names (`focus`, `click`, `scrollIntoView`, …) are still
  allowed. A method whose name collides with a prop is rejected too.
- **A raw array / `.map()` of templates in a slot now throws** with an `each()`
  hint, instead of silently rendering unkeyed nodes that desync when the list
  changes.
- **Template lint T8** flags `.map()` / ternary returning `html\`\`` in a slot;
  T7 now also covers `:attr`.

### Fixes

- `cl-toast`: `remove()` → `dismiss()`. As `remove` it shadowed
  `Element.remove()`, so a toast placed inside `when()`/`each()` could fail to
  unmount.
- `cl-input-password`: strength-feedback list switched from `.map()` to `each()`
  (it would otherwise trip the new slot guard when feedback is shown).

### Tooling

- New `vdx-tools.zip` release asset — the bundler, the `opt()` optimizer +
  template linter, the dependency spider, and the generic PWA service worker.

## 1.0.0 — 2026-07-12

First stable release. Everything below is the v1 baseline.

### The framework

- **Zero dependencies, no build step** — ES6 modules served straight to the
  browser. Vendor `lib/` (readable source) or `dist/` (minified bundles with
  source maps); both are first-class.
- **Components are web components** — `class X extends Component` +
  `defineComponent('tag-name', X)`. Class fields, getters as cached computeds,
  auto-bound methods, `constructor(props)` running at first connect with real
  prop values. The options-object format remains supported for existing code.
- **Fine-grained reactivity** — Vue-3-style proxies with per-binding effects;
  no virtual DOM. Enumeration (`Object.keys`, `for..in`, spread) and `in`
  checks are tracked. Effects drop stale dependencies per run.
- **Compile-once templates** — `html\`\``, `when()`, `each()`/`memoEach()`,
  `contain()` reactive boundaries, `x-model` two-way binding, `on-*` events
  with `-prevent`/`-stop`/`-passive`/`-delegate` modifiers.
- **Router** — hash or HTML5 mode, nested routes, params/wildcards, redirects
  with param substitution, lazy loading, fail-closed `require` capability
  checks, and address-bar consistency (a cancelled navigation rolls the URL
  back).
- **Windowed lists and gestures** — `createWindowing`, `createRowGestures`,
  and the `cl-virtual-list` component for large lists.
- **UI library** — 63 `cl-*` components in `ui/` (forms, overlays, data
  tables, virtual lists, context menus), scoped styles, no shadow DOM.

### v1 additions

- `VERSION` export from `framework.js`; dist bundles carry a version banner.
- `nextRender()` / `this.nextRender()` — resolves after effects flush AND the
  DOM commit, including newly mounted branches and `mounted()` cascades.
- `whenMounted(selectorOrElement)` — resolves when a child exists, is defined,
  and has completed first render + `mounted()`; resolves `null` if the waiter
  unmounts.
- `createTask(fn)` / `this.createTask(fn)` — latest-wins async with
  AbortSignal supersession; reactive `pending`/`error`; component-bound tasks
  cancel on unmount and survive reconnects.
- `versionedList(array)` — structural reactivity for huge lists (one version
  cell, raw items) replacing the hand-rolled untracked-plus-counter pattern.
- `class Store` — class-authored stores: `super(); this.state = {...}`,
  promoted state fields, getters as cached computeds, auto-bound methods.
- `localStore` key prefix default is now `vdx` (was `swapi`). Deployments
  with existing persisted data must set `window.__VDX_LS_PREFIX` in a plain
  script before module load.

### Security posture (enforced, not opt-in)

- Context-aware escaping in templates; trusted HTML only via `raw()`.
- Trust markers are private Symbols — external data (JSON, postMessage) can
  never forge a template vnode.
- URL scheme allowlisting on `href`/`src`/`action`/`formaction`/`object data`/
  `xlink:href`; `javascript:`/`data:text/html` blocked.
- Dangerous sinks refused from templates: `innerHTML`/`srcdoc`/inline `on*`
  handlers; dangerous CSS constructs in style values; interpolation into
  `<script>`; `<script>` elements are dropped from templates entirely.
- Prototype-pollution filtering on stores, props, and `x-model` paths.

### Notable pre-release hardening (July 2026)

An adversarial review pass (five specialized reviewers: XSS, reactivity,
memory, lifecycle/router, windowing/gestures) plus two full core
read-throughs preceded this release; all findings fixed with regression
tests (635 framework tests, 15 component e2e suites at cut). Highlights: statics-anchored template identity
(cache eviction can no longer re-instantiate live components), per-connect
generation counters for every queued lifecycle continuation, raw-text parsing
for `script`/`style`/`textarea`/`title`, React-like `when()` semantics
(`0`/`''` render; `null`/`undefined`/`false` hide), single-pass list keying,
and router URL rollback on cancelled navigations.
