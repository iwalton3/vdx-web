# The 1.3 release note as it was written at 98c2c14

[upgrade-edge-cases.md](../upgrade-edge-cases.md) cites this wording as "the earlier release note":
where an entry says "not measured against 1.2", the 1.2 side is this note's reading. It is quoted
here whole because the commit, `98c2c14`, is only on the local branch
`archive/defer-spike-2026-12-09`. The current note is [CHANGELOG.md](../../CHANGELOG.md); its
"Form fields" and "Components and lifecycle" sections below were later folded into
[v1.3-migrate.md](../v1.3-migrate.md) and the note's Fixed list. Links in the quote are as they
were then, relative to the repository root.

---

> ## 1.3.0 — unreleased
>
> A correctness release that keeps 1.x's data flow. Bound fields stay uncontrolled - the DOM leads
> while the user types, as in Svelte, Vue and Lit - and the three bugs that made that feel broken are
> fixed: a re-render overwriting what you are typing, a `<select>` showing the wrong option when its
> options arrive late, and components that lose their state or stop working when the DOM moves them.
> One authoring helper comes with it: **`linked()` state fields** (`lib/utils.js`) - a value the user
> changes and the page may also set, written `state = { value: linked(() => this.props.value) }`.
> The `cl-*` components use it.
>
> The framework stays compatible with 1.2: each change outside the `cl-*` components fixes behaviour
> that was broken, or is listed in Upgrading with what to change (Upgrading 14 lists the minor ones).
> The `cl-*` components take small breaks where their data model was inconsistent (Upgrading 5 and 6,
> and the minor ones in 14). What a `cl-*` component promises, subclassing included, is in
> [componentlib.md](docs/componentlib.md#subclassing-cl--components).
>
> **Read [Upgrading](#upgrading) first.** A few shapes of code that relied on the framework re-syncing
> a text field now need a one-line change.
>
> ### Upgrading
>
> Ordered by how likely your app is to hit it.
>
> 1. **A raw `value="${}"` on a text input or textarea is written only when its bound value
>    changes.** Before, every re-render of the component rewrote the field from state - which is what
>    overwrote typing (a debounced search box lost keystrokes when anything else re-rendered).
>    `x-model` is unchanged: it already re-ran only when its own key changed. Checkbox and radio
>    `checked=` bindings are unchanged; a `<select>` has its own rule (Form fields). "Text input" means
>    a `<textarea>` or any `<input>` except checkbox, radio and range, so number and date inputs are
>    included. A range input is rewritten on every re-render, as in 1.2: the browser clamps it to
>    `min`/`max` without telling state, and only a re-render after `max` is raised shows the bound
>    value again - raising `max` alone does not when `value=` comes before `max=` in the tag
>    (measured: value 150, max 100 -> 300 shows 100 until the next re-render, then 150; with `max=`
>    first it shows 150 at once). Code that
>    relied on the framework re-syncing the field:
>    - **A handler that resets a field to the value state already holds** while changing other state
>      (a tag input: parse `a,b,`, add the chips, set the remainder to `''` when it was already `''`).
>      The field keeps the typed text. Fix: write the field in the handler (`e.target.value = rest`).
>      `cl-chips` had this shape and is fixed in this release.
>    - **A field with no handler, reset to the value state already holds** (`state.q = ''` while it
>      was `''`, after the user typed). Fix: use `x-model`, or write the element in the reset.
>    - **A field with no handler, reset by replacing its parent object** (`state.draft = { name: '' }`
>      while `draft.name` was already `''`). Fix: use `x-model`, or write the element in the reset.
>     
>    - **A handler that sets a field's value and resets it in the same handler**, with no `on-input`
>      keeping state in step (`state.x = e.target.value; addTag(state.x); state.x = ''` on Enter).
>      State ends where it started, so the field keeps the typed text. Fix: `e.target.value = ''` in
>      the handler, or bind with `x-model`. No downstream binding had this shape.
>    - **An `on-input` / `on-change` handler that clamps, trims or rejects to a value state already
>      holds** (`Math.min(10, ...)` with state at 10; `v.trim()` of a value that only gained spaces;
>      a number input clamped to its current value). Fix: write the field in the handler,
>      `e.target.value = ...`, then state. Writing state alone is not enough: with a `value=` binding
>      and an `on-input` that writes only the clamped state, 1.2 corrected the field at the next
>      unrelated re-render and 1.3 does not (measured).
>    - **This applies inside your own components too.** A component that binds an inner text field to
>      a prop follows the same rule. If its parent may clamp or reject, keep the value in a `linked()`
>      field (Components). `cl-input-number` and `cl-input-mask` had this shape and are fixed in this
>      release. A parent filters a `cl-*` text field in its `change` listener (Upgrading 6); with
>      `value=` + `on-change`, also call `reset('value')`.
>
> 2. **Keyed list reorders keep components alive where the browser supports atomic moves.** In
>    Chromium 133+ and Firefox 144+ a keyed `each()`/`memoEach()` reorder moves rows with
>    `moveBefore()`: no `unmounted()`/`mounted()` pair fires, and focus and open popovers are kept.
>    In other browsers (Safari today) the move disconnects and reconnects as before. **Scroll is the
>    browser's**: Chromium's `moveBefore` keeps a moved element's `scrollTop`; Firefox's and the
>    plain insert reset it, as 1.2's insert did. A list that wants it kept opts in:
>    `each(rows, row, keyFn, { onReorder: keepScroll })` (Templates). The
>    lifecycle docs used to promise a balanced `unmounted()`/`mounted()` pair on "list re-keying";
>    they now say a move may or may not deliver one. **Write components to handle both:** set state
>    once in the constructor, and only acquire/release resources in `mounted()`/`unmounted()`.
>    In browsers without `moveBefore`, a focused row that moves gets `blur` then `focus` (focus is
>    put back on a native row or a focused component host, not inside a component row's template;
>    [api-reference.md, moveNode](docs/api-reference.md#movenodenode-parent-before)), so `on-focus`
>    handlers run during a keyed reorder; 1.2 lost the focus instead. To run on the fallback path in
>    a browser that has `moveBefore` (testing, or opting out), call `setForceMoveFallback(true)`
>    before the first reorder; `usesMoveBefore()` reports the path. It does not change your own
>    `el.moveBefore()` calls.
>   
>    Downstream: no keyed row in mrepo-web, codemap or the examples relies on remount-on-move.
>    **Your own `moveBefore()` on a VDX element** is atomic too: the element defines
>    `connectedMoveCallback`, so it gets no `unmounted()`/`mounted()` either. An enhancement that
>    could need handling, but probably won't.
>   
>
> 3. **`destroy()` on an overlay, gesture or windowing controller means "release until next use".**
>    Before, a destroyed controller was dead: a `createAnchoredOverlay` overlay destroyed in `unmounted()`
>    never opened again, so a `cl-dropdown` (or any of the 8 popover-style `cl-*`) stopped opening
>    after being moved, or from the second open of an enclosing `cl-dialog`. Now the next `open()` /
>    handler call / `attach()` re-arms it. Code that destroyed a controller *to* disable it for good
>    should stop using it instead.
>
> 4. **Computed getters are lazy.** A class getter, an options-format `computed:` member and a
>    `Store` getter run at their first read, not once at connect. The docs already said getters must
>    be pure; only a getter with a side effect (or one reading something non-reactive) can tell.
>    `node tools/scripts/getters.mjs <dir>` lists class getters (`get name() {`) that read a
>    non-reactive field; run on mrepo-web and codemap it finds none in app code. Options-format
>    `computed:` members were counted by grep: there are none in mrepo-web or codemap app code. No
>    tool lists getters with side effects.
>    **A store getter read after `dispose()` returns `undefined`** (1.2 returned its value). No
>    caller of a store's `dispose()` in vdx-web, mrepo-web or codemap.
>
> 5. **`propsChanged` is not called for a change made while a component is detached**, as in 1.2: the
>    next render reads the new value. Reads do see it: a getter read while detached returns the
>    current value (1.2 returned `undefined`), and an effect or `linked()` field reading a prop sees
>    the change. A component that reacts to a prop only in `propsChanged` still misses a detached change
>    - `cl-dialog` and `cl-sidebar` lock page scroll from there, which a detached one must not. What differs from 1.2 is the `cl-*` props read once, which 1.3 keeps as first rendered:
>    `cl-splitter` `panelsizes` (1.2 re-read it in `mounted()` at every reconnect), `cl-calendar` and
>    `cl-colorpicker` `inline` (1.2 read it at every render, so switching it while connected changed
>    the layout - half-working: a colorpicker switched to inline lost its trigger and showed no
>    panel) and `cl-code-runner` `persistKey` (1.2 read it at every save and load, so a change moved
>    where edits were saved). Re-key the component to start over. Set them before the element is
>    connected (before `appendChild`, or in the template): a value set by script right after
>    `appendChild` comes after the first render and is ignored, where 1.2 used it at a later render
>    ([componentlib.md](docs/componentlib.md#values-the-user-and-the-page-share)). A `cl-accordion`
>    given `multiple` that way starts with the first tab open, as a single-mode accordion does (1.2:
>    none). As on 1.2, a change made while detached to
>    `cl-calendar` `date-format` / `selection-mode`, `cl-input-mask` `mask` and `cl-virtual-list`
>    `selected-index` is applied at reconnect. `cl-accordion` `multiple` is read at each click, as in 1.2:
>    a change takes effect at the next click, starting from the tabs open then; so after `multiple`
>    turns off, a page `activeindex` applies from the next click. `reset()` returns the open tabs
>    and the mode to what a new element with the same props shows - in multiple mode, no tab open.
>
> 6. **Values the user changes in 24 `cl-*` components are now `linked()` fields**
>    ([componentlib.md](docs/componentlib.md#values-the-user-and-the-page-share)), read as
>    `el.state.value` (the prop, `el.value`, stays what the page wrote), and each of these
>    components has **`reset(name?)`**, which drops the user's value(s) and follows the page again:
>    `cl-tabview` `activeindex`, `cl-accordion` `activeindex`, `cl-stepper` `activeIndex`,
>    `cl-fieldset` `collapsed`, `cl-tree` `selection`, `cl-datatable` `sortfield` and `sortorder`,
>    `cl-virtual-list` `selectedKey`, `cl-code-runner` `files` and `activeFile`, `cl-code-editor`,
>    `cl-otp`, `cl-calendar`, `cl-input-mask`, `cl-input-text`, `cl-textarea`, `cl-input-password`,
>    `cl-input-search`, `cl-inplace`, `cl-rating`, `cl-slider`, `cl-colorpicker`, `cl-chips`,
>    `cl-segmented` and `cl-autocomplete` `value`, `cl-toggle` `checked` and `value` (27 props,
>    counted from the declarations). What that changes from 1.2:
>    - **A different value from the page replaces the user's**, also after mount. 1.2 read
>      `cl-fieldset` `collapsed`, `cl-tabview`/`cl-accordion` `activeindex`, `cl-autocomplete` `value`,
>      `cl-datatable` `sortfield`/`sortorder`, `cl-tree` `selection` and `cl-code-runner` `activeFile`
>      only at connect. New `files` from the page keep the tab the user opened when the new set has
>      it (1.2 opened the page's `activeFile`, else the first file).
>    - **`cl-textarea` shows the page's value after the user typed** (1.2 bound it as the textarea's
>      text, which the field stops showing once edited, so `t = ''` did not clear it). A native
>      `form.reset()` now empties it, as it already emptied `cl-input-text`: no event is sent, the
>      page and the component keep the text, and writing the same value does not bring it back.
>      Call `el.reset('value')` after it. `cl-*` form reset comes in 1.4.
>    - **An equal value does not** - including an equal copy of an array or object passed on every
>      render (1.2 re-seeded `cl-chips` from it).
>    - **A move keeps the user's value** for `cl-toggle`, `cl-virtual-list`, `cl-otp`,
>      `cl-code-editor` and `cl-code-runner` (1.2 re-read the prop in `mounted()`).
>    - **1.2's own state keys for these values are gone** - undocumented, but readable as
>      `el.state.*`: `internalValue` (`cl-input-text`, `cl-input-password`, `cl-input-search`,
>      `cl-slider`, `cl-rating`, `cl-colorpicker`, `cl-segmented`, `cl-chips`, `cl-inplace`),
>      `internalChecked` (`cl-toggle`), `internalSelectedKey` (`cl-virtual-list`), `activeTab`
>      (`cl-tabview`), `activeTabs` (`cl-accordion`), `currentStep` (`cl-stepper`), `isCollapsed`
>      (`cl-fieldset`),
>      `sortBy`/`sortDirection` (`cl-datatable`), `selectedDate`/`rangeStart`/`rangeEnd`
>      (`cl-calendar`). Read the linked field instead, `el.state.<prop>` (`cl-calendar`:
>      `el.state.value`, and `el.valueRange` for the range as times); `cl-tree`'s `selectedKeys` and
>      `cl-input-password`'s `strength`/`strengthLabel` are now derived (`el.selectedKeys`,
>      `el.strengthInfo`, which is `{ strength, label }`). See
>      [componentlib.md](docs/componentlib.md#subclassing-cl--components) for what a `cl-*` component promises.
>    - **A literal starting value works**: given `activeindex="1"`, `active-index="1"` or
>      `value="3"`, the component reads them as numbers where the value is numeric
>      (`el.state.activeindex`; the prop itself keeps the string). 1.2 used the string, so
>      `activeindex="0"` opened no accordion tab and highlighted no stepper step.
>    - **`cl-accordion` reports "nothing open" as `null`** in `change`'s `detail.value` (it was
>      `undefined`, which the framework then turned into tab 0 on a write-back).
>    - **`cl-input-text` no longer ignores a page write while it is focused** (an Enter or Escape
>      handler that clears the field now clears it). Write the value back synchronously in the event
>      handler. In `cl-input-text` and `cl-textarea`, a late write of an older value (`await save(v);
>      state.text = v`) can arrive after the user typed on and replace what they typed since (1.2
>      kept it); a trailing debounce that writes the latest value is safe.
>    - **To filter or reject a value, a page writes its own state in the field's `change`
>      listener.** Under `x-model` that is enough: the commit first gives the field's `value` what
>      the field sent and then, after the field has rendered, the page's value, so the page's write -
>      even back to the value before the event - is a change, and the field shows it (stripping a
>      digit, writing 6 over a typed 7, refusing a checkbox untick; 1.2 kept what the user typed).
>      Both steps are in one commit, before paint; the field's `propsChanged` for its own value runs
>      at the commit, as on 1.2 for an accepted value; a value the page rewrites runs it twice
>      (Upgrading 8). With `value=` + `on-change`,
>      also call `e.currentTarget.reset('value')` after the write: the field shows the page's value
>      at the next render. `cl-checkbox` and `cl-input-number` gain `reset(name?)` for this
>      (docs/componentlib.md). **What this breaks:**
>      - **A `change` listener that normalizes on every keystroke now rewrites the text as it is
>        typed** under `x-model` (a text field's `change` fires per key): `Number(v)` turns a typed
>        `1.5` into `15` (`1.` becomes `1`), a trim removes the space in `a b`, "at least 10, else
>        6" turns `12` into `62`. The `cl-*` field now behaves as a native `<input x-model>` with
>        the same normalizer in `on-input` already did on 1.2; 1.2's `cl-*` field kept the typed
>        text. Normalize on blur, Enter or submit instead.
>      - **A child that clamps a value the page insists on** (child emits 10, the page writes 50
>        back) was a silent disagreement on 1.2; now each side's write is delivered, they loop, and
>        the cap drops the loop with its `console.error`.
>      The fields' events are 1.2's: `input`, validation,
>      `search` and `complete` describe the text as typed. `cl-otp` is accepted or cleared as a
>      whole code (check it on `complete`; clear it by setting the state to `''`, plus
>      `reset('value')` with `value=`), not rejected key by key.
>      Known: after `reset('value')`, `cl-textarea`'s autoresize height and `cl-input-mask`'s
>      "required" message stay as they were until the next input or blur.
>    - **`cl-otp`: Backspace on a filled box sends `change` once** (1.2 sent it twice: from the
>      browser's `input` and a timed re-read) and `complete` at most once.
>    - **`reset()` writes the field, at the next render**, also when the value it goes back to is
>      the one the field was last written with (a `change` listener that rejects a key with
>      `reset('value')`); until that render the field may still show the old text.
>    - **`cl-input-text`, `cl-input-password`, `cl-input-number` and `cl-textarea` no longer re-emit
>      the browser's own `change`** on blur or Enter with a value typing already emitted
>      (`cl-input-number` still emits when its commit clamps the value). The repeat raced a key
>      handler that cleared the field - Enter on the inputs, Tab-away on `cl-textarea`: it arrived
>      before the cleared value reached the component and x-model wrote the typed text back (1.2
>      too). Instead, after typing, `cl-input-text`, `cl-input-password` and `cl-textarea` send
>      `change` once more after blur, once the render that follows it has committed, only while
>      the page has not changed its value
>      since: a `change` listener that wrote the inner field (a digits-only filter writing `1`
>      over `1a`) is still corrected on blur, as on 1.2, and a field the page cleared stays clear.
>      Under x-model the blur adds no `change`. With `pattern` the correction now holds (1.2 kept
>      the typed text), and "Invalid format" can show until that re-send. `cl-textarea` and
>      `cl-code-editor` show such a write while typing, as on 1.2: their field follows the page's
>      value, never the typed text.
>    - **Known: `cl-input-mask` under `x-model` reports its value on blur**, so an Enter handler
>      that "clears" it sets state to the `''` it already holds and the typed text stays, and a
>      clear in a Tab keydown is followed by the blur's report of the typed text. Unchanged from 1.2.
>    - **`cl-inplace`**: a page change while the editor is open is the value when it closes.
>    - **`cl-autocomplete`** shows the picked suggestion's label while the value is that pick, else
>      the label of the suggestion with that value, else the value - at construction too (1.2 showed
>      the raw value there and on a page change), and again when `suggestions` arrive after the
>      value (1.2 kept the raw value); new `suggestions` re-filter an open list at once. Text the
>      user typed stays as typed while it stands for the value (`apple` is not relabelled `Apple`).
>    - **`cl-calendar`** re-formats when `date-format` or `selection-mode` changes. A half-typed
>      date is replaced when `date-format` changes (1.2 kept the old-format text in the new mask).
>      A page write clears the typed text's error (1.2 kept "Invalid date format" under a valid
>      value).
>    - **`cl-autocomplete`**: picking a suggestion while the last keystroke's debounce is pending
>      keeps the pick (1.2 then overwrote it with the typed text); text typed just before the
>      component is moved is committed after the move (1.2 dropped it); a numeric value no longer
>      throws when the list re-filters.
>    - **A half-typed date or half-picked range (`cl-calendar`), or a half-typed mask
>      (`cl-input-mask`), survives a move** and the page's re-renders; 1.2 cleared it at reconnect. It is replaced when the value changes to
>      one it no longer stands for, or by the component's `reset()`.
>    - **`cl-input-mask` keeps its required error under `x-model` or `value=` + `on-change`** when
>      the user empties it (1.2 cleared it on the write-back).
>    - **`cl-otp` and `cl-code-runner` write a new value from the page into their own DOM at the
>      next render**, not inside the prop write: after `el.value = x` (`cl-otp`) or `el.files = x`
>      (`cl-code-runner`) in script, the boxes or the editor show the old text until the render (1.2
>      wrote it in `propsChanged`, during the write). `cl-code-editor` still writes during the
>      prop write and `cl-input-mask` after it, as on 1.2. Template writes are unaffected - they reach the
>      component at the render anyway.
>    - **`cl-tree`** treats keys `0` and `''` as keys (1.2 treated them as "nothing selected").
>    - **`cl-input-password` `show-strength` takes effect when it changes**, with the meter for the
>      current value (1.2 showed an empty meter until the next keystroke).
>    - **Two components write back another shape**, so "`prop` + `on-change` stays in step" needs
>      the right field: `cl-stepper`'s `change` carries `detail.value = { step, previousStep,
>      direction }` (write `step` to `activeIndex`; writing `detail.value` itself breaks the stepper,
>      as on 1.2), and `cl-code-runner`'s carries `detail.files`. Unchanged shapes, documented.
>   
>
> 7. **A getter read inside `propsChanged` sees the new value.** 1.2 returned the value from
>    before the write (getters were created at connect and invalidated after the hook). Now the
>    version is bumped first, so `propsChanged` reads current getters, for every prop of a
>    `setProps` batch - and a getter read while the component is detached is current too
>    (Upgrading 5). In vdx-web only `cl-autocomplete` reads one there (its
>    label, to re-filter an open list), and wants the current value; a scan of mrepo-web, codemap,
>    mod-viz and vdx-private finds none (class getters and options-format `computed:`; a getter
>    reached through a helper method is not followed).
>
> 8. **A component prop's change is one call, not two or every render.**
>    - Except under `x-model`, when the page rewrites a value in its `change` listener: that is two
>      `propsChanged` calls, the value the component sent and then the page's; 1.2 called neither
>      ([templates.md](docs/templates.md#using-x-model-with-custom-components)). A `propsChanged`
>      with a side effect runs for a value that is replaced at once.
>    - A template that writes `undefined` or `false` to a component's prop (`x="${maybe}"`) calls
>      `propsChanged` once with the resolved value; 1.2 first called it with `null`. When the value
>      resolves to what is already stored, nothing is called and the attribute is removed - as for
>      a child never handed the prop (1.2 left the attribute).
>    - A re-delivered `NaN` is not a change: 1.2 called `propsChanged(NaN, NaN)` on every render
>      that passed it. `0` -> `-0` stays no change.
>
> 9. **Keyed-list items are disposed in one order.** Two dispose paths disagreed on the order of
>    `unmounted()` within one item whose template changes under the same key (a component in the
>    item and one inside a `when()` of that item); they are now one path. Removing keyed items is
>    unchanged. Only code that depends on that order can tell.
>
> 10. **Prop and attribute writes are committed on a microtask, before paint, and a parent's render
>     reaches its children as one batch, the whole tree in one commit.**
>    - **The commit runs on the microtask after the render, not at the next animation frame.** A
>      value written in an event handler is in every component's props and DOM before that frame
>      paints, and before a `setTimeout(0)` the handler schedules. Fixed by it: a field cleared by
>      an Enter handler right after a burst of keys in one frame (a barcode scanner, paste + Enter, a
>      busy page) now clears - on 1.2 and earlier 1.3 builds the box kept the typed text. 1.2's two
>      exceptions to the frame clock are gone with it - native `value`/`checked` applied at the
>      render, not the commit (`<select>` keeps it: queued, a re-applied `''` blanks a select whose
>      options arrive late), and a render that created elements committing at once - and so is
>      `nextRender()`'s wait for a frame after a stop (below). 1.2 wrote a native `value`/`checked`
>      at the render, one microtask after the state write; 1.3 writes it at the commit, one
>      microtask later. On both, a read right after the state write sees the old value. Code that
>      waited a single microtask (`await Promise.resolve()`, `queueMicrotask`) and then read the box
>      saw the new value on 1.2 and sees the old one now; `await nextRender()` works on both.
>    - **Hidden tabs commit.** On the frame clock a hidden tab had no frames, so child props, their
>      `propsChanged` and attribute writes waited until the tab was visible again (effects already
>      ran). Now they run while hidden - work a background tab did not do before, and what
>      background playback that drives components through props needs.
>    - **There is about one commit per microtask turn the writes span.** On the frame clock writes
>      from several tasks in one frame shared one commit. Now each task that writes props gets its
>      own, and so do writes separated by an `await` in one task: K writes, each followed by an
>      `await`, get about K/2 commits (1.2: one). One write a frame costs the same or less; from about
>      5 prop-writing tasks a frame it costs more - measured with 300 children reading one value: 20
>      writing tasks a frame dropped to 36 fps (60 on 1.2), and a layout read in `propsChanged`
>      becomes one forced layout per commit instead of one per frame (`cl-code-editor` reads scroll
>      metrics there). Awaited writes cost the same way: 1000 writes in one task, each followed by an
>      `await`, beside 300 children reading the value, run `propsChanged` 150,000 times in about 1 s
>      (1.2: 300 times, about 0.65 s). A reader that is expensive to render should follow a lagging
>      copy ([performance.md, Heavy readers](docs/performance.md#heavy-readers-a-lagging-copy));
>      throttle utilities are planned for 1.4.
>    - **`propsChanged` runs after every prop of a render is stored**, as `setProps` always did:
>      a parent template that changes two props of a child stores both, then calls `propsChanged`
>      once per change. 1.2 called it after each, so a handler reading a sibling prop saw the old
>      one. The `linked()` settle runs once per render too, so a draft that stands for the new pair
>      (`2 km` for value 2, unit km) is kept. A survey of the `cl-*` handlers, mrepo-web and codemap
>      found none that wanted the old sibling.
>    - **A value reaches every level in the commit it is delivered in.** 1.2 committed one
>      component level per frame (a value five components deep showed on the fifth frame); the
>      commit now runs the renders that queued and commits again until nothing is pending - the loop
>      `flushSync()` uses. A pass is one round of running the pending renders and committing the
>      prop and attribute writes they queued: a value handed down costs one pass per component level
>      whose props are delivered at the commit, and a child that reports back to a parent that
>      writes back costs one pass per round. The longest chain found in `ui/`, mrepo-web and codemap
>      forwards a value 2 levels.
>    - **A loop that never settles is stopped, at most twice per chain of work.** The outermost flush (the
>      commit, a `flushSync()`, an awaited `nextRender()`'s commit) has 50 passes, carried across the
>      microtask commits of one chain of work until it goes quiet; a `flushSync()` nested in a
>      commit, or called from an effect (the windowing controller does), counts its own. Stops are
>      counted once for the chain, nested `flushSync()` calls included; a later top-level
>      `flushSync()` that finds the loop again starts a new chain. At 50 passes every component
>      first renders what it holds. Then, if the same components were written in each of the last 3
>      passes - the loop - their undelivered writes are dropped with one `console.error` (`[VDX]
>      commit: still not quiet after 50 passes - the loop is dropped (a loop that never settles?)`,
>      or `flushSync:`, `nextRender:`) and the flush goes on. A loop not kept to one component (two
>      parents echoing each other), or a second stop in the chain, drops every undelivered write to
>      a component (`... still not quiet after 50 passes - everything pending is dropped`) and ends
>      the flush, and the `flushSync()` that met the cap throws an `Error` with that text; inside a
>      handler a commit called, the commit also reports that handler's error on a timer, so it shows
>      twice. A stop that drops only the loop throws nothing. A loop whose every round creates a
>      component is not seen by this stop: it is cut by the effect flush's own limit (`[Reactivity]
>      Max flush iterations exceeded`) as in 1.2, and can leave a component's DOM behind its prop;
>      planned for 1.4. Nothing carries to a later frame, and a pending `await
>      nextRender()` resolves. A component shows the prop it holds, but a dropped write is
>      undelivered: after a parent-child echo is stopped the parent's state is ahead of the child's
>      prop, and writing that same value again delivers nothing - the next write must be a
>      different value. On 1.2 a loop under `nextRender()` spun without a
>      frame (a prop echo) or ended in a `RangeError` (nested `flushSync()`); earlier 1.3 builds ran
>      it 50 passes a frame and made later `nextRender()` awaits wait for a frame.
>    - **A loop that goes quiet between rounds is not stopped**: a handler that re-emits after a
>      microtask or an `await`, in a loop that never settles, starts a fresh budget every round and,
>      with no frame between commits, holds the tab. VDX warns once a page past 10000 commits in one
>      second (`[VDX] more than 10000 commits in one second - ...`). That catches a loop of cheap
>      commits, not one beside components that read the value: measured, a loop beside 30 readers
>      ran about 7,500 rounds a second and beside 300 about 740, frozen, with no warning; and finite
>      work can spend the warning (30000 awaited writes to one reader trip it). For the same reason
>      a loop of `write; await nextRender()` does not yield to the browser.
>    - **An error in `propsChanged` or in a commit no longer stops the rest of the work**: every
>      handler of the batch runs and every component and attribute of the commit is written. (A
>      handler that disconnects its own element ends that element's batch: the remaining props are
>      stored, but their `propsChanged` is not called. 1.2 called them on the detached element.) Then
>      `flushSync()`, `flushRenders()`, `setProps()` and a direct `el.x = v` throw the first error to
>      their caller (a `flushSync()` inside a handler throws into that handler). A `flushSync()`
>      throws the first `propsChanged` or commit error of everything it drained, from any component,
>      as on 1.2. Errors after the first, the commit's errors and those of a commit nobody waited
>      for synchronously - including `await nextRender()` - are reported on a timer
>      (`window.onerror`); so are the later errors of a `setProps()` or direct set made inside a
>      running `flushSync()`, which never join that `flushSync()`'s. A render error (the component's
>      error state) and an effect error (`[Effect Error]`) never reach a caller, as on 1.2. 1.2 threw
>      at the first error and skipped the rest of that batch; a frame commit's remaining writes
>      waited for the next frame. The windowing controller's `refresh()` and `scrollToIndex()` now
>      report the range to `onRange` and scroll before such an error reaches their caller; on 1.2
>      another component's error skipped both.
>    - **A queued `propsChanged` call whose prop no longer holds the queued value is skipped**, so
>      `newValue` always equals the prop. A prop that changes and changes back before the call runs
>      (A -> B -> A, in the component's own handler) is delivered again, with the older `oldValue`.
>      A component that writes its own prop `b` in `propsChanged('a')` is told about its own write,
>      not the parent's earlier value for `b`; the prop keeps the component's value until the
>      parent's changes again.
>    - **A `propsChanged` that calls `flushSync()` during a commit** gets its own writes
>      committed (its DOM is current after the call), and a waiting component it wrote again is
>      committed inside the call, all of that component's props as one batch, as on 1.2. Other
>      components still waiting in that commit are written after it returns, in the same commit - on
>      1.2 they were written inside the call - so a handler that flushSyncs and then reads such a
>      sibling's DOM sees it stale. No such handler in `ui/`, mrepo-web or codemap (the only nested
>      `flushSync()` there, `cl-virtual-list`'s, is 1 deep).
>    - **A `flushSync()` nested more than 10 deep, counting the outermost flush (the commit's, a
>      `flushSync()` or an awaited `nextRender()`), does not nest further**: it returns without
>      flushing and the enclosing flush finishes its work, with one `console.error` when the
>      outermost flush ends (`[VDX] flushSync: flushSync nested more than 10 deep - finished without
>      nesting further`). Handlers that each `flushSync()` a change the others receive, more than 10
>      deep, therefore finish in the same commit, before paint; 1.2 finished small ones in the frame,
>      overflowed the stack from about 200 and left about 3,000 stale. A loop that never settles
>      through nested `flushSync()` calls is stopped as above - the nested calls share the stop
>      count, so it is stopped at most twice in that chain; on 1.2 it ended in a `RangeError`.
>    - **Known: a host-applied name (`hidden`, `spellcheck`, `class`) that a component also
>      declares as a prop can end with the older value after a nested `flushSync()`**: the prop and
>      the attribute disagree. Unchanged from 1.2; fixed in 1.4.
>    - **Known: a component a handler opens partway through a commit can get that commit's later
>      prop changes in `propsChanged()` before `mounted()`** (1.2 committed a level a frame, so
>      `mounted()` ran in between). A component opened by the render that begins the commit gets
>      `mounted()` first. Check in `propsChanged()` for what `mounted()` sets up.
>    - **Known: the loop a stop drops is every component written in each of the last 3 passes**,
>      so a component whose parent re-renders with the loop is dropped with it, and finite work in
>      flight beside a loop is cut short (a 30-link chain under an echoing parent ended at link 25).
>      Narrowing it to writes whose value changed is planned for 1.4.
>
> 11. **Fixes you may have worked around** - check for a workaround that now double-applies:
>    `flushSync()` runs until nothing is pending (a wrapper's inner control is written once; it
>    stops after 50 passes with a `console.error`, for effects that keep re-scheduling each other);
>    `cl-input-number` emits only parsable, in-range values while typing; `optimize.js` exits non-zero
>    when its output does not parse (a build script that ignored its output now fails); `cl-*` keep
>    their state across a move instead of re-reading props; `pruneTemplateCache()` does nothing (the
>    cache is a `WeakMap`); a `<select>` takes its bound value when matching options are inserted.
>
> 12. **An `x-model` with `${...}` in its path throws.** `x-model="items.${id}.name"` used to bind
>    only the last static piece of the path (`.name`), silently. Typing then wrote somewhere
>    unexpected, and the tutorial's keyed-list example did exactly this. Bind a row with
>    `value="${...}"` and an `on-input`/`on-change` handler. The template lint reports it as
>    `t2-xmodel`, in any context.
>
> 13. If you vendor `dist/` or the tools, **re-vendor both**: fixes land in the compiler, the renderer,
>    both minifiers and `optimize.js`. **The `cl-*` components now import `lib/utils.js`** (for
>    `linked()`): a vendored componentlib needs `utils.js` beside `framework.js`. Importing it runs
>    its module code once, which reads and writes one localStorage key for the theme store
>    (`<prefix>_dark`).
>
> 14. **Minor changes to undocumented behaviour.** The undocumented `el._vdxStyle` setter is gone;
>    `reactive()` no longer runs an object's own getters while wrapping it; `cl-code-runner`'s Reset
>    button and `reset()` also go back to the first tab (`reset('files')` keeps the tab); some
>    error and warning texts are reworded. Code matching a message text should match less of it.
>
> ### Form fields
>
> - **Typing is never overwritten by an unrelated re-render** (Upgrading 1).
> - **A bound `<select>` follows state** - at every re-render, as in 1.2, and now also whenever its
>   options change: options that load late or reload (cleared and refilled) show state's value
>   again, with `x-model` or `value=` + `on-change`. A user's pick that the page never writes back is
>   overwritten at the next re-render, as in 1.2, and when the options reload (new). Write the pick
>   back in the handler, synchronously.
> - **Changed: a bound `<select>` shows its bound value at first render.** 1.2 applied the value
>   before the template's options existed and never again, so a bound select first showed its markup
>   default (the option marked `selected`, else the first) whatever the value. Now a value no option
>   matches shows blank, then and whenever the options change.
> - **`''`, `null`, `undefined` and `false` behave as in 1.2**: at first render they leave the
>   browser default; after a value they select a `value=""` option, else show blank (a `''` that
>   arrives before its options still leaves the first option, as in 1.2). So a select bound to `''`
>   whose `value=""` option is not first shows the first option at first render and the `""`
>   option from the component's next re-render on, as in 1.2.
> - **Known:** a bound `<select>` watches its options with a `MutationObserver` that is not
>   disconnected when the binding is disposed; only a select element reused after its component is
>   gone (DOM pooling) can tell.
> - **Refusing a checkbox toggle** is documented, using the platform's cancel. This is how 1.2 already
>   works; nothing needs to change. Refuse with `preventDefault()` in `on-click` (works inside a
>   clickable row and with `x-model`); a deferred accept with `preventDefault()`, then the state write
>   after the `await`; or accept and revert state if the `await` refuses (the last two are written
>   from the design and are not yet run). A `<select>`
>   choice is refused by writing `e.target.value` back. No framework machinery is involved.
> - **Known limitation, unchanged from 1.2:** with `checked=` + `on-change` and no `reset()`, a
>   parent that refuses a `cl-checkbox` tick cannot untick it back. Under `x-model`, or with
>   `reset()`, it unticks (Upgrading 6).
> - **`x-model` on a radio with `value="${v}"`** is checked from state (it was never checked).
>  
> - **`cl-input-number`** no longer clamps every keystroke: typing `25` with `min="10"` gives 25
>   (it gave 100); clearing the field leaves it empty while focused, and leaving it empty ends at
>   `min` (it ended at `0`, below `min`). A value past `max` typed or pasted while the parent
>   already holds `max` is clamped in the field on change.
> - **`cl-checkbox` with non-boolean values under `x-model`** ticks correctly. For a non-binary box
>   under `x-model`, start the model at `null` ([componentlib.md](docs/componentlib.md#cl-checkbox)).
> - **`cl-chips`** clears its box after a pasted list becomes chips.
> - **`cl-input-mask`** accepts pasted, dropped and IME input through its mask (it showed the raw
>   text, then lost it at the next re-render).
>
> ### Components and lifecycle
>
> - **New: `linked()` state fields** (`lib/utils.js`). In a component's initial state,
>   `value: linked(() => this.props.value)` reads the prop until the component writes
>   `this.state.value = v`, then the written value until the prop changes (compared one level
>   deep), then the prop again. `delete this.state.value` (or `resetLinked(this.state, 'value')`)
>   goes back to following it; `resetLinked(this.state)` resets every linked field. Options:
>   `deps()` (what "changed" means, when it is not the value itself) and `keep(written, value)`
>   (the written value still stands). A move keeps the written value, and `x-model` binds to the
>   field like any state key. A throw in `deps` or `keep` is logged and the field keeps its
>   previous value. Limits: top-level keys of the initial state only; the constructor itself
>   reads the marker object, not the value (the field is installed when the constructor returns);
>   a followed array or object comes back wrapped by the state proxy (`!==` the prop, and a
>   `change` detail carries the proxy). Something to run when the value changes goes in
>   `propsChanged`, or in a `watch()` started in `mounted()`. New `children` or `slots` settle a
>   field that follows them, as a declared prop does (no `propsChanged`, as in 1.2).
>   **A constructor write to a linked key** replaces the marker and leaves plain state;
>   `optimize.js --lint-only` reports one in the constructor or in a method it calls, in a named
>   class or one written inline in `defineComponent('tag', class extends Component {...})`, with
>   state set in the constructor or as a class field. It does not see a write inside a synchronous
>   callback (`forEach`), through an alias of `this.state`, a compound write (`+=`), or code without
>   semicolons.
> - **`linked(value, { deps, live: true })`** also follows state, not only props: while a written
>   value is held and the component is connected, each write to what `deps()` reads (`value()`
>   without `deps`) is compared, so a store or the component's own state going A -> B -> A in one
>   tick ends the user's value; an equal copy does not. The compare runs once per proxy mutation,
>   after all of it (adding a key, a `push()`). Writing another `linked()` field, or an accessor
>   whose setter writes other reactive keys, is several writes: the compare after the first can
>   end the held value. Without `live`, a field settles on a prop
>   change, or at its next read for other sources (an A -> B -> A between reads keeps the user's
>   value). `deps`, `keep` and `value` must not write the field they guard. A user effect that
>   loops through a live field is disposed and logged, like any effect loop.
> - **`super.mounted()`, `super.unmounted()`, `super.afterRender()` and `super.propsChanged()`**
>   run from any subclass: `Component` has them as empty methods (a subclass of a `cl-*` class
>   threw when the class did not define the hook). A component that declares none is still never
>   called. In `framework.d.ts` the four hooks stay optional, as in 1.2, so under TypeScript's
>   `--strict` write `super.mounted?.()`.
> - For information: undocumented `cl-*` methods were removed or renamed, so a subclass's override
>   of one is no longer called: `ClInputPassword.calculateStrength` (now the read-only getter
>   `strengthInfo`), `ClCalendar.syncValueToState`, `ClInputNumber.emitValue`,
>   `ClToggle._getCheckedState` and `ClVirtualList._initializeSelection`
>   ([componentlib.md](docs/componentlib.md#subclassing-cl--components)).
> - **`cl-*` `reset(name?)`** drops the user's value and follows the page's props again; with no
>   name, every linked field, which for `cl-calendar` and `cl-autocomplete` includes the draft (a
>   half-typed date, typed text). `cl-input-mask`'s partial text is re-seeded only if the value it
>   goes back to differs. There is no form reset; it comes in 1.4.
> - **`json-*` hydration of a declared prop on a reconnect** is committed like any prop write, so a
>   new value replaces the user's; the first connect is unchanged. 
> - `cl-*` components keep their state and the user's values across a move (`cl-otp` no longer
>   re-grabs focus; `cl-code-block` fetches its `src` once).
> - **`cl-code-runner`'s Reset button resets the editor** (1.2 left the typed text in the editor
>   while the preview ran the original). `reset('activeFile')` drops the open tab only and keeps
>   the edits, `reset('files')` the edits only, `reset()` both.
> - **`cl-autocomplete`** commits a pending keystroke only while the typed text stands: a page write
>   or `reset()` before the debounce runs (connected, or while detached) is not overwritten by it.
> - **`cl-calendar`** compares a `Date` value by its time: `value="${new Date(...)}"`, fresh but
>   equal at each render, keeps the month the user navigated to, the day they picked and the date
>   they are typing (each unrelated parent render reset them).
> - **Keyboard navigation in `cl-dropdown` and `cl-autocomplete` keeps the active option in view**
>   past the visible ones (1.2 scrolled to the previous option); `cl-multiselect`, `cl-dialog`,
>   `cl-sidebar`, `cl-inplace` and `cl-code-runner` wait for the render, not a frame, before they
>   scroll or focus.
> - **Known limitation, unchanged from 1.2:** an overlay `cl-*` that is open while it is moved in a
>   browser without `moveBefore` comes back with its panel out of the top layer; toggling it closes
>   and reopens it normally.
> - `moveNode()` is exported for app-made moves that should keep components alive; it keeps focus
>   where the focused element survives the move
>   ([api-reference.md](docs/api-reference.md#movenodenode-parent-before)), and scroll with `keepScroll` (`const restore = keepScroll([node]); moveNode(...); restore();`).
>   `setForceMoveFallback()` and `usesMoveBefore()` are exported too (Upgrading 2).
> - `flushSync()` runs until nothing is pending, so a wrapper's inner control is not written wrong
>   then right (called from inside an effect it does one pass, as before).
> - Getters are lazy: a component or store getter runs at its first read, not at connect.
> - `cl-dialog` gains `dialog-style`; `style` keeps landing on the host. `defineComponent` warns
>   when a component declares a `style` prop: `style=""` lands on the host element, so the prop is
>   never delivered (on 1.2 it was not delivered either, without the warning). In
>   `componentlib.d.ts`, `ClDialogProps.style` is now `dialogStyle`, and
>   `ClAccordionProps.activeindex` no longer takes an array. Neither worked at runtime, but
>   TypeScript code that used them stops compiling.
> - **`cl-button`'s text and outlined buttons and `cl-code-runner`'s active tab** colour their label
>   with `--primary-text`, which `styles/theme.css` now defines (`#0a58ca` light, `#6ea8fe` dark)
>   for contrast. A page that loads theme.css and sets its own `--primary-color` therefore gets a
>   blue label on outlined and text primary buttons and on `cl-code-runner`'s active tab. If you set
>   `--primary-color`, set `--primary-text` too: a shade of your brand readable as text on your page
>   background, and a lighter one under `body.dark`
>   ([componentlib.md](docs/componentlib.md#creating-custom-themes)).
> - **SVG attributes keep their case** (`gradientUnits`, `viewBox`...) when an SVG element is built
>   outside an `<svg>` (an inner template's root, or under a dynamic `<svg>`); they were lowercased
>   and ignored.
>
> ### Templates, lists, reactivity (unreleased on main since 1.2.0)
>
> - **New: `onReorder`** on keyed `each(items, row, keyFn, { onReorder })` and `memoEach()`'s
>   options: called once per update that moves a row, before the first move, with the reused rows'
>   nodes; a function it returns runs after the last move. **`keepScroll`** (`lib/utils.js`) is the
>   one that keeps scrolled elements in moved rows where they were (Upgrading 2).
> - `memoEach()` that first renders empty populates later (`763b9e5`).
> - Scoped styles: `:host-context(X)` (new, `774b07d`); `:host(X)` matches parentheses by depth
>   (`9ede2ad`); styles no longer lose their tail when `:host` is expanded (`1310098`).
> - Router: an outlet attached before the first navigation resolves renders (`ea1f05e`);
>   `router-link` leaves modified and non-primary clicks to the browser (`f1b3546`), and leaves
>   alone a click something else already cancelled (`preventDefault()`) or a synthetic
>   `new Event('click')`, so HTML5 mode now behaves as hash mode already did. A card link whose
>   inner control calls `preventDefault()` without `stopPropagation()` no longer navigates. Use
>   `el.click()` to trigger a link from script.
> - Template parser: static text after a leading `${}` in an attribute is kept (`href="${id}/edit"`
>   dropped `/edit`; on a component the prop now arrives as the string); a mismatched close tag
>   closes the element it matches, which also applies to an omitted optional end tag
>   (`<li>a<li>b</ul>`, `<p>` without `</p>`): what follows the container is now outside it, as the
>   author wrote, where 1.2 left it inside. Implied end tags are still not implemented: write
>   `</li>` and `</p>`. `scrollToIndex` measures `measureElement` (a header above the
>   items shifted the target).
> - A static element nested in an `<svg>` with a dynamic attribute
>   (`<svg width="${w}"><g><circle r="5"/></g></svg>`) no longer hangs the page; pre-existing in
>   1.2.
> - `versionedList` mutators that return the array (`sort`, `reverse`) return the tracked list.
> - `0 in arr` re-runs after a push; `Object.keys(o)` re-runs after adding a key whose value is
>   `undefined`.
> - Two stacked modals (`cl-dialog`, `cl-sidebar`) share one counted body scroll lock: closing one
>   no longer unlocks the page under the other. **Vendored componentlib copies need the new
>   `ui/overlay/scroll-lock.js`** beside `dialog.js`/`sidebar.js`.
> - `memoEach()` renders rows pushed onto its array in an ordinary slot (it needed another read of
>   the array's length to notice), and reuses a valid cached row instead of recomputing it.
>  
> - Scoped styles pass `@font-face`, `@property`, `@page`, `@import` and `@layer a, b;` through
>   unscoped, and a `}` inside a string no longer ends a rule.
> - `memoize()` recomputes when its array/object argument was mutated in place since the last call.
>  
> - Docs: `store.subscribe()` re-runs when what the callback reads changes (a callback that reads no
>   key never re-runs - the tutorial example did that); the "inline handlers capture a stale
>   closure" warning is removed (they do not).
>
> ### Size
>
> - `dist/framework.js` gzip (stdin, GNU gzip default level, one machine): 31,766 B (1.2.0) ->
>   35,094 B (1.3.0), **+3,328 B (+10.5%)**. Review round 4 took out `controllable`, `propmap` and its
>   refused-write error state, `model-filter` and default scroll preservation (35,566 B before it)
>   and added the `linked()` seam (installing state fields, a settle after a prop commit, `delete` as
>   reset), the `onReorder` hook and readable detached getters; round 5 added `live`, the one-batch
>   commit and the drain to quiet (+249 B); round 6 the ordered nested commit, the drain's single
>   stop and the error rule (+622 B); round 7 nextRender's cap and the per-mutation `live` compare
>   (+236 B); round 8 the bounded frame wait after a stop, the post-commit branch check and the
>   single `live` compare (+256 B); the x-model `${}` refusal +98 B; the microtask commit (plan
>   2026-12-04-microtask-commit-1-3) +368 B - the loop stop, the rate warning, the mount hold and
>   x-model's write-through, less the frame wait, the native-input bypass and the instantiation
>   fast path; review round 2026-12-04-fable-f16-microtask +222 B - one stop count and the stop that
>   renders first (-59 B), `mounted()` after its commit by 1.2's fast path for creations (+11 B),
>   x-model's mark (+270 B); review round 2026-12-05-break-audit-1-3 -3 B - exporting the move
>   fallback flag (`setForceMoveFallback`, `usesMoveBefore`).
>   `dist/utils.js`: 3,028 -> 4,256 B (`linked()`, `keepScroll`). Per commit in each commit message.
> - Speed against 1.2.0 (headless Chromium and Chrome, median of five runs; the review's benches,
>   [docs/tasklists/2026-12-03-v1x-review-r6/bench-r6-summary.md](docs/tasklists/2026-12-03-v1x-review-r6/bench-r6-summary.md)):
>   `setProps`, a re-render of 1000 children, mounting 1000 component rows and the commit loop per
>   write are level with 1.2 (0.97-1.12x). Slower: a changed prop value written from script
>   1.08-1.29x, a `cl-input-text` keystroke 21 us against 12-16 us, reordering `cl-*` rows on the
>   remount path (no `moveBefore`) 1.11-1.17x, a bound select's first render 1.11-1.22x and adding
>   an option 1.07-1.32x, a million plain state writes 1.03-1.05x. Faster: a keyed reorder of
>   component rows where `moveBefore` exists 0.43x (no remount), a `cl-datatable` re-sort
>   0.63-0.65x. These were measured on the frame clock, before the microtask commit; its cost is
>   in Upgrading 10 (from about 5 prop-writing tasks a frame, or awaited writes in one task). Layout: a value five components deep
>   is current in the first frame (one level per frame in 1.2; 20 layouts for 20 updates against 100), and a parent updating sparse children
>   lays out once per update, not twice.
>
> ### Deprecated (still working in all of 1.x)
>
> - `opt()`, `createMemoCache()` / `{ itemCache }`, `emitChange`'s third argument.
> - `pruneTemplateCache()` is a no-op: the template cache is now a `WeakMap`.
>
> ### Tooling
>
> - `optimize.js` exits non-zero when its output does not parse (it printed "Done!").
> - Both minifiers keep the newline between class fields separated by a comment. A field ending in a
>   number or identifier directly before the next (`x = 1\n y = 2`) still minifies to a syntax error;
>   that is fixed in 1.4.
> - `vdx-tools.zip` includes `tools/js-scan.js`, so the released lint loads; and
>   `tools/parse-check.js`, which `optimize.js` and `bundler-esm.js` now import - **copy it when you
>   vendor `optimize.js`**.
> - Unchanged, known: `optimize.js`'s `contain()` wrap and `--auto-fix` can mis-inline a local
>   (a reassigned `let`, a shadowed callback parameter); fixing it is planned after 1.3.
> - The debug formatter no longer throws on BigInt or cyclic values.
> - The template lint's `t13` and `optimize.js`'s prop-shadow and linked-key checks see a component
>   class written inline in `defineComponent('tag', class extends Component {...})` (they skipped
>   it), and the linked-key check reads a class-field `state = {...}`.
> - Template lint: a subclass that redeclares a flag as a string prop is classified as the runtime
>   does (`t13` flagged it); a report lands on its own element's line, not on an earlier element
>   with the same attribute text that was skipped, nor on a commented-out copy.
> - Template lint: `t5-props` no longer warns on `children=` or `slots=` passed to a component; both
>   are reserved props, never declared.
> - `lib/framework.js` exports `STATE_FIELD`, the symbol `linked()` (in `lib/utils.js`) uses to
>   install itself in a component's state. It is how utils reaches core, not documented API.
> - `setDebugComponentHooks`' `propSet` hook is called `(tag, prop, value, isMounted)`; 1.2 passed
>   the value twice. Undocumented debug hooks are outside the 1.x promise.
>
