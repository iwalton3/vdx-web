# Upgrade edge cases

The cases behind the release notes in [CHANGELOG.md](../CHANGELOG.md) and the migration guides,
for review and for a reader deciding whether a change reaches their code; the release note names
each change, the migration guide says what to change, and this page holds its case-by-case detail. Each entry says what was measured, on what, and states nothing about
cases it was not measured on: "not measured against 1.2" means the 1.2 side is the release note's
reading, not a measurement. The probes are in
[docs/upgrade-edge-cases-probes](upgrade-edge-cases-probes/README.md),
with how to build the 1.2 tree and run each one; unless an entry says otherwise, they ran in the
bundled Chrome 121, which has no `moveBefore`.

## 1.2 to 1.3

The per-case detail behind the 1.3.0 release note. "Upgrading N" is item N of
[v1.3-migrate.md](v1.3-migrate.md). "Form fields" and "Components and lifecycle" were sections of
the release note as it was first written. Their breaking items are now in v1.3-migrate.md
under the smaller changes, and the rest under the release note's Fixed. "The earlier release note"
cites that wording, quoted whole in
[earlier-release-note.md](upgrade-edge-cases-probes/earlier-release-note.md).

### 1.3 Upgrading 1

#### The rule: a re-render does not rewrite a text field
- 1.3: a number input bound with `value="${}"`, typed 77 while state holds 50, keeps 77 through an
  unrelated re-render. 1.2: the re-render wrote 50 back. A checkbox `checked=` and a native
  `x-model` behave the same on both.
- Measured on: one number input, Chrome 121. Not covered: the shapes below, one by one.
- Evidence: measured on both trees, [`p04-suspects.test.js`](upgrade-edge-cases-probes/lib/p04-suspects.test.js) `DBG fieldRules`.

#### A handler that resets a field to the value state already holds
- 1.3: a tag input parses `a,b,`, adds the chips and sets the remainder to `''` when it was already
  `''`; the field keeps the typed text. 1.2: the next re-render cleared it. Fix: write the field in
  the handler (`e.target.value = rest`). `cl-chips` had this shape and is fixed in 1.3.
- Measured on: not measured; the rule above.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### A field with no handler, reset to the value state already holds
- 1.3: `state.q = ''` while it was `''`, after the user typed, leaves the typed text; so does
  replacing the parent object (`state.draft = { name: '' }` while `draft.name` was already `''`).
  1.2: the re-render cleared it. Fix: use `x-model`, or write the element in the reset.
- Measured on: not measured; the rule above.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### A handler that sets a field's value and resets it in the same handler
- 1.3: with no `on-input` keeping state in step, `state.x = e.target.value; addTag(state.x); state.x = ''`
  on Enter ends where it started, so the field keeps the typed text. 1.2: cleared at the re-render.
  Fix: `e.target.value = ''` in the handler, or bind with `x-model`. No downstream binding had this
  shape.
- Measured on: not measured; the rule above.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### An `on-input` / `on-change` handler that clamps, trims or rejects to a value state already holds
- 1.3: `Math.min(10, ...)` with state at 10, `v.trim()` of a value that only gained spaces, or a
  number input clamped to its current value: the field keeps the typed text, and stays so at the
  next unrelated re-render. 1.2: the next unrelated re-render corrected the field. Fix: write the
  field in the handler, `e.target.value = ...`, then state; writing state alone is not enough.
- Measured on: the rule's number input above (state holds 50, the field typed 77, an unrelated
  re-render) - the state a clamp to the current value leaves. Not covered: a handler that clamps,
  trims or rejects, run as such.
- Evidence: measured on both trees, [`p04-suspects.test.js`](upgrade-edge-cases-probes/lib/p04-suspects.test.js) `DBG fieldRules`.

#### A range input and attribute order
- 1.3: a range input is still rewritten at every re-render. The browser clamps it to `min`/`max`
  without telling state, and raising `max` alone shows the bound value only when `max=` comes
  before `value=` in the tag: value 150, max 100 -> 300 shows 150 at once with `max=` first, and
  100 with `value=` first until the next re-render. 1.2: 100 in both orders.
- Measured on: one range input, value 150, `max` 100 raised to 300, both attribute orders.
- Evidence: measured on both trees, [`p08-claims.test.js`](upgrade-edge-cases-probes/lib/p08-claims.test.js) `DBG rangeOrder`.

#### Components that bind an inner text field to a prop
- `cl-input-number` and `cl-input-mask` had this shape and are fixed in 1.3: they keep the value in
  a `linked()` field.
- Measured on: not measured.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

### 1.3 Upgrading 2

#### Focus in a keyed reorder without `moveBefore`
| where the focus is | 1.2 | 1.3 |
|---|---|---|
| a native row (`keyedNative`) | lost | kept |
| a focused component host | lost | kept |
| an input inside a component row's template | lost, with its typed text | lost, with its typed text |
| an input inside a component that a native `<li>` row wraps (`keyedNativeWrapsComp`, and `moveNodeNativeWrapsComp` for `moveNode()`) | lost, with its typed text | lost, with its typed text |
- Measured on: a keyed `each()` reorder, Chrome 121.
- Evidence: measured on both trees, [`p06-focus.test.js`](upgrade-edge-cases-probes/lib/p06-focus.test.js) `DBG keyedNative`,
  [`p06b-hostfocus.test.js`](upgrade-edge-cases-probes/lib/p06b-hostfocus.test.js) `DBG hostFocus`,
  [`n02-focus-wrapped.test.js`](upgrade-edge-cases-probes/lib/n02-focus-wrapped.test.js) `DBG keyedNativeWrapsComp`.
- Rule: [api-reference.md, moveNode](api-reference.md#movenodenode-parent-before)

#### Scroll in a moved row
- 1.3: Chromium's `moveBefore` keeps a moved element's `scrollTop`; Firefox's `moveBefore` and the
  plain insert reset it. 1.2: the insert reset it.
- Measured on: not measured.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### The lifecycle docs' promise on a move
- The lifecycle docs used to promise a balanced `unmounted()`/`mounted()` pair on "list
  re-keying"; they now say a move may or may not deliver one.
- Measured on: not measured (a docs change).
- Evidence: read: `docs/components.md:1030`.

#### `setForceMoveFallback()` and your own `moveBefore()`
- 1.3, in a browser with `moveBefore`: an unforced reorder fires no hooks; the flag set after a
  first reorder takes effect at the next move (it is read at each move, so "before the first
  reorder" is advice); while it is set, an app's own `el.moveBefore()` on a VDX element still fires
  no hooks. 1.2 has no such export.
- Measured on: Chrome 158 (`VDX_BROWSER=/usr/bin/google-chrome`).
- Evidence: measured on 1.3, [`n05-mflag.test.js`](upgrade-edge-cases-probes/lib/n05-mflag.test.js) `DBG mflag` (1.2 has no export).

#### Downstream
- No keyed row in mrepo-web, codemap or the examples relies on remount-on-move.
- Measured on: a reading of those apps' keyed rows.
- Evidence: not measured against 1.2 (survey at the 1.3 review).

### 1.3 Upgrading 4

#### A getter runs at its first read
- 1.3: a `Store` getter has run 0 times after the constructor; 1.2: once.
- Measured on: one `Store` with one getter.
- Evidence: measured on both trees, [`n04-store-lazy.test.js`](upgrade-edge-cases-probes/lib/n04-store-lazy.test.js) `DBG storeLazy` (`afterCtor`); class and `computed:` getters: [`p01b-options.test.js`](upgrade-edge-cases-probes/lib/p01b-options.test.js).

#### A store getter read after `dispose()`
- 1.3: **A store getter read after `dispose()` returns `undefined`**, cached or not. 1.2: it
  returned its value (4 in the probe). No caller of a store's `dispose()` in vdx-web, mrepo-web or
  codemap.
- Measured on: one `Store` getter, read after `dispose()`.
- Evidence: measured on both trees, [`n04-store-lazy.test.js`](upgrade-edge-cases-probes/lib/n04-store-lazy.test.js) `DBG storeLazy` (`afterDispose`).

#### Downstream getters
- `getters.mjs` run on mrepo-web and codemap finds no class getter reading a non-reactive field in
  app code. Options-format `computed:` members, counted by grep: none in mrepo-web app code; the
  codemap count was not re-checked in the last sweep. No tool lists getters with side effects.
- Measured on: those two apps' source, at the 1.3 review.
- Evidence: not measured against 1.2 (a survey; [the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

### 1.3 Upgrading 5

#### A getter read while detached
- 1.3: current (`dbl=198` for `v=99`). 1.2: `undefined`.
- Measured on: a child component written while removed, then reattached.
- Evidence: measured on both trees, [`p01-lifecycle.test.js`](upgrade-edge-cases-probes/lib/p01-lifecycle.test.js) `DBG detached`.

#### A component that reacts to a prop only in `propsChanged`
- It still misses a detached change, as on 1.2 - `cl-dialog` and `cl-sidebar` lock page scroll from
  `propsChanged`, which a detached one must not.
- Measured on: not measured.
- Evidence: read: `ui/overlay/dialog.js`, `ui/overlay/sidebar.js` (`propsChanged`).

#### A write from an ancestor's `disconnectedCallback`
- The child is already detached there, but its own `unmounted()` has not run yet. 1.2: the write
  reached `propsChanged` on the detached child (`[[5,false]]`: value, `isConnected`), its
  `mounted()` done or pending. 1.3: it is stored and not delivered, as any detached write; a
  re-append's `mounted()` reads it, and a call queued for that prop before it (mount pending) is
  skipped.
- Measured on: a parent custom element whose `disconnectedCallback` sets `child.v = 5`, Chrome 121.
- Evidence: 1.2, [`a3-ancestor-write.test.js`](upgrade-edge-cases-probes/lib/a3-ancestor-write.test.js)
  on `v1.2.0` ([output](upgrade-edge-cases-probes/lib/a3-ancestor-write-v1.2.0.txt));
  1.3, `tests/framework/live-element.test.js` (the "ancestor inside" cells).

#### The `cl-*` props read once, set by script right after `appendChild`
- 1.3: ignored. `cl-splitter` `panelsizes` stays `[50,50]`; `cl-colorpicker` and `cl-calendar`
  `inline` stay off; `cl-code-runner` `persistKey` loads the original files. 1.2: used at a later
  render (`[20,80]`; inline on; the saved files). Set before the append, `cl-colorpicker`'s
  `inline` is on on both; `cl-calendar`'s set before the append is not measured.
- 1.2's history: `cl-splitter` re-read `panelsizes` in `mounted()` at every reconnect;
  `cl-calendar` and `cl-colorpicker` read `inline` at every render, so switching it while connected
  changed the layout - half-working: a colorpicker switched to inline lost its trigger and showed no
  panel, and a calendar lost its input and showed no picker; `cl-code-runner` read `persistKey` at
  every save and load, so a change moved where edits were saved.
- Measured on: an append into the document; `inline` also switched while connected, after the
  first render, by prop and by attribute; Chrome 121. Not covered: an append into a detached parent.
- Evidence: measured on both trees, [`set-after-append.js`](upgrade-edge-cases-probes/ui/set-after-append.js),
  [`read-once-paths.js`](upgrade-edge-cases-probes/ui/read-once-paths.js); 1.2's `inline` history: measured on both trees,
  [`switch-inline-connected.js`](upgrade-edge-cases-probes/ui/switch-inline-connected.js); the `panelsizes` and
  `persistKey` history: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)). That a script set comes after the first render: [`conn.test.js`](upgrade-edge-cases-probes/lib/conn.test.js)
  `DBG conn`, identical on both trees.
- Rule: [componentlib.md](componentlib.md#values-the-user-and-the-page-share)

#### `cl-accordion` given `multiple` by script right after `appendChild`
- 1.3: starts with the first tab open (`[a]`, then `[a,b]` after a click), as a single-mode
  accordion does. 1.2: none open (`[]`, then `[b]`).
- Measured on: three tabs, Chrome 121.
- Evidence: measured on both trees, [`read-once-paths.js`](upgrade-edge-cases-probes/ui/read-once-paths.js).

#### Props applied at reconnect, as on 1.2
- A change made while detached to `cl-calendar` `date-format` / `selection-mode`, `cl-input-mask`
  `mask` and `cl-virtual-list` `selected-index` is applied at reconnect, on both.
- Measured on: not measured.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### `cl-accordion` `multiple` and `activeindex`
- `cl-accordion` `multiple` is read at each click, as in 1.2: a change takes effect at the next
  click, starting from the tabs open then; so after `multiple` turns off, a page `activeindex`
  applies from the next click. `reset()` returns the open tabs and the mode to what a new element
  with the same props shows - in multiple mode, no tab open.
- Measured on: not measured.
- Evidence: read: `ui/panel/accordion.js:30,36`.

### 1.3 Upgrading 6

#### Which components and props are linked
- `cl-tabview` `activeindex`, `cl-accordion` `activeindex`, `cl-stepper` `activeIndex`,
  `cl-fieldset` `collapsed`, `cl-tree` `selection`, `cl-datatable` `sortfield` and `sortorder`,
  `cl-virtual-list` `selectedKey`, `cl-code-runner` `files` and `activeFile`, `cl-code-editor`,
  `cl-otp`, `cl-calendar`, `cl-input-mask`, `cl-input-text`, `cl-textarea`, `cl-input-password`,
  `cl-input-search`, `cl-inplace`, `cl-rating`, `cl-slider`, `cl-colorpicker`, `cl-chips`,
  `cl-segmented` and `cl-autocomplete` `value`, `cl-toggle` `checked` and `value`.
- Measured on: counted from the declarations.
- Evidence: read: `ui/` (the `linked()` declarations).
- Rule: [componentlib.md](componentlib.md#values-the-user-and-the-page-share)

#### A page value after mount
- 1.3: a different value from the page replaces the user's. 1.2 read `cl-fieldset` `collapsed`,
  `cl-tabview`/`cl-accordion` `activeindex`, `cl-autocomplete` `value`, `cl-datatable`
  `sortfield`/`sortorder`, `cl-tree` `selection` and `cl-code-runner` `activeFile` only at connect.
  New `files` from the page keep the tab the user opened when the new set has it (1.2 opened the
  page's `activeFile`, else the first file).
- An equal copy of an array or object passed on every render is no change (1.2 re-seeded
  `cl-chips` from it).
- Measured on: not measured.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### `cl-textarea` and a native `form.reset()`
- 1.3, under `x-model` and `value=` + `on-change`: after the reset the field is `""`, the page
  keeps `page text`, no event is sent; an unrelated re-render and a write of the same value leave
  `""`; `reset('value')` brings back `page text`. 1.2: `page text` throughout (it bound the value as
  the textarea's text, which the field stops showing once edited, so `t = ''` did not clear it).
  `cl-input-text` is `""` after the reset on both.
- Measured on: one textarea in a form, both bindings, Chrome 121.
- Evidence: measured on both trees, [`tfr.js`](upgrade-edge-cases-probes/ui/tfr.js), [`tfr2.js`](upgrade-edge-cases-probes/ui/tfr2.js).

#### A move keeps the user's value
- 1.3: `cl-toggle`, `cl-virtual-list`, `cl-otp`, `cl-code-editor` and `cl-code-runner` keep it.
  1.2 re-read the prop in `mounted()`. Across a move `cl-otp` no longer re-grabs focus, and
  `cl-code-block` fetches its `src` once.
- Measured on: not measured.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### 1.2's state keys, by component
- `internalValue` (`cl-input-text`, `cl-input-password`, `cl-input-search`, `cl-slider`,
  `cl-rating`, `cl-colorpicker`, `cl-segmented`, `cl-chips`, `cl-inplace`), `internalChecked`
  (`cl-toggle`), `internalSelectedKey` (`cl-virtual-list`), `activeTab` (`cl-tabview`),
  `activeTabs` (`cl-accordion`), `currentStep` (`cl-stepper`), `isCollapsed` (`cl-fieldset`),
  `sortBy`/`sortDirection` (`cl-datatable`), `selectedDate`/`rangeStart`/`rangeEnd`
  (`cl-calendar`: read `el.state.value`, and `el.valueRange` for the range as times).
  `cl-tree`'s `selectedKeys` and `cl-input-password`'s `strength`/`strengthLabel` are now derived
  (`el.selectedKeys`, `el.strengthInfo`, which is `{ strength, label }`).
- Measured on: the derived getters (`selectedKeys`, `strengthInfo`, `valueRange`): every exported
  `cl-*` class's prototype members, on both trees. Not covered: the state keys, which are not
  prototype members.
- Evidence: the getters: measured on both trees, [`methods.js`](upgrade-edge-cases-probes/ui/methods.js) + [`methods-diff.mjs`](upgrade-edge-cases-probes/ui/methods-diff.mjs);
  the state keys: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### A literal starting value
- 1.3: given `activeindex="1"`, `active-index="1"` or `value="3"`, the component reads them as
  numbers where the value is numeric (`el.state.activeindex`; the prop itself keeps the string).
  1.2 used the string, so `activeindex="0"` opened no accordion tab and highlighted no stepper step.
- Measured on: not measured.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### `cl-accordion`'s "nothing open"
- 1.3: `null` in `change`'s `detail.value`. 1.2: `undefined`, which the framework then turned
  into tab 0 on a write-back.
- Measured on: not measured.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### A late write of an older value
- 1.3: `cl-input-text` and `cl-textarea` end at `abeh` when a page writes back each value after an
  `await` while the user types on. 1.2: `abcdefgh` (it kept the typed text). A trailing debounce
  that writes the latest value ends at `abcdefgh` on both.
- Measured on: those two fields, typing `abcdefgh`, Chrome 121.
- Evidence: measured on both trees, [`stale-writeback.js`](upgrade-edge-cases-probes/ui/stale-writeback.js),
  [`debounce-writeback.js`](upgrade-edge-cases-probes/ui/debounce-writeback.js).

#### A page that filters a text field in its `change` listener
- 1.3: typing `a1` with a listener that strips digits shows `a` under `x-model`, `a1` with
  `value=` + `on-change`, and `a` with `value=` + `on-change` + `reset('value')`. 1.2: `a1` in all
  three. Same for `cl-input-text`, `cl-textarea`, `cl-input-password` and `cl-input-search`.
- How: under `x-model` the commit first gives the field's `value` what the field sent and then,
  after the field has rendered, the page's value, so the page's write - even back to the value
  before the event - is a change, and the field shows it (stripping a digit, writing 6 over a typed
  7, refusing a checkbox untick). Both steps are in one commit, before paint; the field's
  `propsChanged` for its own value runs at the commit, as on 1.2 for an accepted value; a value
  the page rewrites runs it twice (Upgrading 8).
- Measured on: the four fields, three bindings, Chrome 121.
- Evidence: measured on both trees, [`filter-fields.js`](upgrade-edge-cases-probes/ui/filter-fields.js); the `propsChanged`
  count: [`n01-xmodel-variants.test.js`](upgrade-edge-cases-probes/lib/n01-xmodel-variants.test.js) `DBG xmodelVariants`.

#### A per-keystroke normalizer
- 1.3: a `cl-*` field under `x-model` whose `change` listener applies `Number(v)` to a typed `1.5`
  shows `15` (`1.` becomes `1`); a trim removes the space in `a b`; "at least 10, else 6" turns
  `12` into `62`. 1.2: the `cl-*` field kept `1.5`, `a b` and `12`. A native `<input x-model>`
  with the same normalizer in `on-input` shows `15` and `ab` on both.
- Measured on: `cl-input-text` and a native input; `Number`, trim and the clamp; Chrome 121.
- Evidence: measured on both trees, [`xnorm.test.js`](upgrade-edge-cases-probes/lib/xnorm.test.js) `DBG xnorm` (`Number`, native)
  and [`norm-cl.js`](upgrade-edge-cases-probes/ui/norm-cl.js) (trim, the clamp).

#### A child that clamps a value the page insists on
- 1.3: child emits 10, the page writes 50 back; each side's write is delivered, they loop, and the
  loop stop stops it with its `console.error` (see below). 1.2: a silent disagreement.
- Measured on: not measured.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### The fields' events
- `input`, validation, `search` and `complete` describe the text as typed, as on 1.2. `cl-otp` is
  accepted or cleared as a whole code (check it on `complete`; clear it by setting the state to
  `''`, plus `reset('value')` with `value=`), not rejected key by key.
- Measured on: not measured.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).
- Rule: [componentlib.md](componentlib.md#values-the-user-and-the-page-share)

#### `cl-otp` Backspace
- 1.3: Backspace on a filled box sends `change` once and `complete` at most once. 1.2: twice (from
  the browser's `input` and a timed re-read).
- Measured on: not measured here.
- Evidence: pinned on 1.3 by `tests/e2e/run-trusted.mjs` (`adopt7:otp-backspace-correct`).

#### `reset()` writes the field at the next render
- `reset()` with no name resets every linked field, which for `cl-calendar` and `cl-autocomplete`
  includes the draft (a half-typed date, typed text).
- It writes the field also when the value it goes back to is the one the field was last written with (a `change`
  listener that rejects a key with `reset('value')`); until that render the field may still show
  the old text.
- Measured on: not measured.
- Evidence: not measured against 1.2 (new API).

#### No re-emit of the browser's `change`
- `cl-input-text`, `cl-input-password`, `cl-input-number` and `cl-textarea` no longer re-emit the
  browser's own `change` on blur or Enter with a value typing already emitted (`cl-input-number`
  still emits when its commit clamps the value). The repeat raced a key handler that cleared the
  field - Enter on the inputs, Tab-away on `cl-textarea`: it arrived before the cleared value
  reached the component and x-model wrote the typed text back (1.2 too).
- Instead, after typing, `cl-input-text`, `cl-input-password` and `cl-textarea` send `change` once
  more after blur, once the render that follows it has committed, only while the page has not
  changed its value since: a `change` listener that wrote the inner field (a digits-only filter
  writing `1` over `1a`) is still corrected on blur, as on 1.2, and a field the page cleared stays
  clear. Under x-model the blur adds no `change`. With `pattern` the correction now holds (1.2 kept
  the typed text), and "Invalid format" can show until that re-send. `cl-textarea` and
  `cl-code-editor` show such a write while typing, as on 1.2: their field follows the page's value,
  never the typed text.
- Measured on: typing `12` then Enter or blur in `cl-input-text` and `cl-input-password`, with no
  binding, `value=` + `on-change` and `x-model`: 1.2 sent a third `change` on Enter in each; 1.3
  sends none on Enter, and one on blur only with no binding. Typing `12` then blur in `cl-textarea`:
  1.2 sent a `change` on blur in each binding; 1.3 only with no binding. Typing `12` then Enter in
  `cl-input-number`: 1.2 sent a `change` on Enter in each binding; 1.3 none. Not covered: the
  digits filter and the `pattern` case.
- Evidence: measured on both trees, [`event-matrix.js`](upgrade-edge-cases-probes/ui/event-matrix.js); the rest: not measured against 1.2
  ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### Known: `cl-input-mask` under `x-model` reports its value on blur
- So an Enter handler that "clears" it sets state to the `''` it already holds and the typed text
  stays, and a clear in a Tab keydown is followed by the blur's report of the typed text.
  Unchanged from 1.2.
- Measured on: not measured.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### `cl-inplace`
- A page change while the editor is open is the value when it closes.
- Measured on: not measured.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### `cl-autocomplete` labels and picks
- It shows the picked suggestion's label while the value is that pick, else the label of the
  suggestion with that value, else the value - at construction too (1.2 showed the raw value there
  and on a page change), and again when `suggestions` arrive after the value (1.2 kept the raw
  value); new `suggestions` re-filter an open list at once. Text the user typed stays as typed
  while it stands for the value (`apple` is not relabelled `Apple`).
- Picking a suggestion while the last keystroke's debounce is pending keeps the pick (1.2 then
  overwrote it with the typed text); text typed just before the component is moved is committed
  after the move (1.2 dropped it); a numeric value no longer throws when the list re-filters.
- Measured on: not measured.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### `cl-calendar` re-formats
- On a `date-format` or `selection-mode` change. A half-typed date is replaced when `date-format`
  changes (1.2 kept the old-format text in the new mask). A page write clears the typed text's
  error (1.2 kept "Invalid date format" under a valid value).
- Measured on: not measured. (`calendar-diff.js` runs the typing and page-write paths without a
  format change; there the trees differ only when the page writes an invalid date: 1.2 kept the
  old text, 1.3 shows the empty mask.)
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### Half-typed values across a move
- A half-typed date or half-picked range (`cl-calendar`), or a half-typed mask (`cl-input-mask`),
  survives a move and the page's re-renders; 1.2 cleared it at reconnect. It is replaced when the
  value changes to one it no longer stands for, or by the component's `reset()`.
- Measured on: not measured.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### `cl-input-mask`'s required error
- 1.3: after blurring an emptied field, under `x-model` or `value=` + `on-change`, it reads "This
  field is required". 1.2: `""` (it cleared it on the write-back).
- Measured on: both bindings, Chrome 121.
- Evidence: measured on both trees, [`mask-empty.js`](upgrade-edge-cases-probes/ui/mask-empty.js).

#### When a script write reaches the DOM
- 1.3: `cl-otp` and `cl-code-runner` write a new value from the page into their own DOM at the
  next render, not inside the prop write: right after `el.value = x` (`cl-otp`) or `el.files = x`
  (`cl-code-runner`) the boxes show `""` and the editor `OLD`. 1.2: `1234`, `NEW` (it wrote them in
  `propsChanged`, during the write). `cl-code-editor` still writes during the prop write and
  `cl-input-mask` after it, on both. Template writes are unaffected - they reach the component at
  the render anyway.
- Measured on: one script write each, read synchronously, Chrome 121.
- Evidence: measured on both trees, [`sync-write.js`](upgrade-edge-cases-probes/ui/sync-write.js),
  [`sync-write-runner.js`](upgrade-edge-cases-probes/ui/sync-write-runner.js).

#### `cl-tree` keys and `cl-input-password` `show-strength`
- `cl-tree` treats keys `0` and `''` as keys (1.2 treated them as "nothing selected").
  `show-strength` takes effect when it changes, with the meter for the current value (1.2 showed an
  empty meter until the next keystroke).
- Measured on: not measured.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

### 1.3 Form fields

#### A bound `<select>`'s pick and its options
- A user's pick that the page never writes back is overwritten at the next re-render, as in 1.2,
  and when the options reload (cleared and refilled; new in 1.3).
- Measured on: not measured.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### `''`, `null`, `undefined` and `false` on a bound `<select>`
- They behave as in 1.2: at first render they leave the browser default; after a value they
  select a `value=""` option, else show blank (a `''` that arrives before its options still leaves
  the first option, as in 1.2). So a select bound to `''` whose `value=""` option is not first
  shows the first option at first render and the `""` option from the component's next re-render
  on, as in 1.2.
- Measured on: not measured.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### Known: the select's `MutationObserver`
- A bound `<select>` watches its options with a `MutationObserver` that is not disconnected when
  the binding is disposed; only a select element reused after its component is gone (DOM pooling)
  can tell.
- Measured on: not measured.
- Evidence: read: the `<select>` binding in `lib/core/template-renderer.js`.

#### Known limitation, unchanged from 1.2: refusing a `cl-checkbox` tick
- With `checked=` + `on-change` and no `reset()`, a parent that refuses a `cl-checkbox` tick
  cannot untick it back. Under `x-model`, or with `reset()`, it unticks. 1.3 gives false / true /
  false for `x-model` / `checked=` + `on-change` / with `reset()`; 1.2 gives true in all three.
- Measured on: one checkbox, the three bindings, Chrome 121.
- Evidence: measured on both trees, [`reject-tick.js`](upgrade-edge-cases-probes/ui/reject-tick.js).
- Rule: [templates.md](templates.md#refusing-or-delaying-a-toggle)

#### A non-binary `cl-checkbox`: the cells that changed
| `value` | `checkbox-value` | `checked` | 1.2 | 1.3 |
|---|---|---|---|---|
| `'a'` | `'a'` | false | unticked | ticked |
| `''` | `''` | false | unticked | ticked |
| `'b'`, `''`, `0` or `1` | `'a'` | true | ticked | unticked |
- 6 of 72 cells differ, all with `binary=false`; `value=null` is the same on both. The probe sets
  `checkbox-value` to `''` (its default) or `'a'`, and never leaves it unset by omission.
- Measured on: 72 cells, Chrome 121.
- Evidence: measured on both trees, [`checkbox-matrix.js`](upgrade-edge-cases-probes/ui/checkbox-matrix.js); the rule's
  36 non-binary cells: [`checkbox-doc-check.mjs`](upgrade-edge-cases-probes/ui/checkbox-doc-check.mjs).
- Rule: [componentlib.md](componentlib.md#cl-checkbox)

#### `cl-input-number` while typing
- Typing `25` with `min="10"` gives 25 (1.2 gave 100); clearing the field leaves it empty while
  focused, and leaving it empty ends at `min` (1.2 ended at `0`, below `min`). A value past `max`
  typed or pasted while the parent already holds `max` is clamped in the field on change.
- Measured on: not measured here.
- Evidence: pinned on 1.3 by `tests/e2e/run-trusted.mjs` (rows `f32:F32b-1` to `F32b-5`); 1.2 not measured.

#### `cl-input-mask` paste
- It accepts pasted, dropped and IME input through its mask (1.2 showed the raw text, then lost it
  at the next re-render).
- Measured on: not measured (`mask-diff.js` types, it does not paste).
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

### 1.3 Upgrading 7

#### Why a getter in `propsChanged` was stale
- 1.2 created getters at connect and invalidated them after the hook; 1.3 bumps the version first.
- Measured on: not measured.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### Downstream
- In vdx-web only `cl-autocomplete` reads one there (its label, to re-filter an open list), and
  wants the current value; a scan of mrepo-web, codemap, mod-viz and vdx-private finds none (class
  getters and options-format `computed:`; a getter reached through a helper method is not
  followed).
- Measured on: those repositories' source, at the 1.3 review.
- Evidence: not measured against 1.2 (a survey; [the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

### 1.3 Upgrading 8

#### Two `propsChanged` calls under `x-model`, against 1.2
Under `x-model`, the child sends 7 and its `propsChanged` runs:

| the page's `change` listener | 1.2 | 1.3 |
|---|---|---|
| accepts it (`accept`, `same`) | `5->7` | `5->7` |
| writes back the old value (`refuse`) | none | `5->7`, `7->5` |
| writes a third value (`other`) | `5->107` | `5->7`, `7->107` |
- Measured on: one app-authored child, Chrome 121.
- Evidence: measured on both trees, [`n01-xmodel-variants.test.js`](upgrade-edge-cases-probes/lib/n01-xmodel-variants.test.js) `DBG xmodelVariants`.
- Rule: [templates.md](templates.md#using-x-model-with-custom-components)

#### `undefined` or `false` written to a component prop
- 1.3: one `propsChanged` with the resolved value (`"a"->"dflt"` for `undefined`, `"b"->false`).
  1.2: first called it with `null` (`"a"->null`, then `null->"dflt"`; `"b"->null`, then
  `null->false`). The attribute ends the same on both.
- A value that resolves to what is already stored: 1.3 calls nothing and removes the attribute,
  as for a child never handed the prop; 1.2 left the attribute.
- Measured on: a component prop with default `"dflt"`, written `undefined` then `false`. Not
  covered: a value that resolves to what is stored.
- Evidence: measured on both trees, [`p08-claims.test.js`](upgrade-edge-cases-probes/lib/p08-claims.test.js) `DBG undefinedProp`; the second
  point: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### A re-delivered `NaN`
- 1.3: no change. 1.2: called `propsChanged(NaN, NaN)` on every render that passed it.
- Measured on: not measured.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

### 1.3 Upgrading 10

#### When a bound field's value can be read
- A component's own `x-model` text field: 1.2 showed the new value after 1 microtask, 1.3 after 2.
- A child's `value="${this.props.v}"`: 1.2 still showed the old value after 50 microtasks and the
  new one after a frame; 1.3 after 2 microtasks.
- A checkbox's `checked`: as the component's own text field.
- `await nextRender()` shows it on both. Code that waited a single microtask (`await Promise.resolve()`,
  `queueMicrotask`) and then read its own component's box saw the new value on 1.2 and sees the old one on 1.3.
- How: 1.2 wrote a native `value`/`checked` at the render, one microtask after the state write,
  and a child's at the next frame's commit; 1.3 writes both at the commit.
- Measured on: one text field and one checkbox, Chrome 121. Not covered: a bound `<select>`
  (which keeps the render-time write, queued: a re-applied `''` blanks a select whose options
  arrive late).
- Evidence: measured on both trees, [`n03-timing.test.js`](upgrade-edge-cases-probes/lib/n03-timing.test.js) `DBG timing`;
  `checked`: [`xchk.test.js`](upgrade-edge-cases-probes/lib/xchk.test.js) `DBG xchk` (saved output, not re-run).

#### 1.2's two exceptions to the frame clock
- 1.2 applied a native `value`/`checked` at the render, not the commit, and a render that created
  elements committed at once. Both are gone, and so is `nextRender()`'s wait for a frame after a
  stop. A value written in an event handler is also in the DOM before a `setTimeout(0)` the
  handler schedules. On 1.2 and earlier 1.3 builds, the Enter-clear after a burst of keys kept
  the typed text.
- Measured on: the Enter-clear: trusted input.
- Evidence: pinned on 1.3 by `tests/e2e/run-trusted.mjs` (`fm:K2`); the rest: not measured
  against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### The cost of a commit per microtask turn
- One write a frame costs the same or less. With 300 children reading one value: 20 writing tasks
  a frame ran at 36 fps (60 on 1.2). `cl-code-editor` reads scroll metrics in `propsChanged`.
  Writes in one task, each followed by an `await`, beside 300 children reading the value, run
  `propsChanged` 150 times a write (1.2: 300 times in all for 1000 writes, about 0.65 s). Past
  about 250 writes the framework yields and the rest land together in the next task: on 1.3.0,
  1000 such writes run it 37,800 times in about 0.3 s, with the yield warning.
- Measured on: the perf probe (300 children; K = 1, 5, 20 tasks a frame), headless Chrome.
- Evidence: measured on both trees in the 1.3 microtask-commit spike (2026-12-04), [`perf.mjs`](upgrade-edge-cases-probes/s1/perf.mjs);
  not re-run since; the awaited-write figure: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### `propsChanged` after every prop is stored
- A parent template that changes two props of a child stores both, then calls `propsChanged` once
  per change; 1.2 called it after each, so a handler reading a sibling prop saw the old one. The
  `linked()` settle runs once per render too, so a draft that stands for the new pair (`2 km` for
  value 2, unit km) is kept. A survey of the `cl-*` handlers, mrepo-web and codemap found none that
  wanted the old sibling.
- Measured on: not measured.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### A value reaches every level in one commit
- 1.2 committed one component level per frame (a value five components deep showed on the fifth
  frame); the commit now runs the renders that queued and commits again until nothing is pending -
  the loop `flushSync()` uses. A pass is one round of running the pending renders and committing
  the prop and attribute writes they queued: a value handed down costs one pass per component
  level whose props are delivered at the commit, and a child that reports back to a parent that
  writes back costs one pass per round. The longest chain found in `ui/`, mrepo-web and codemap
  forwards a value 2 levels.
- Measured on: not measured.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### How a loop is stopped
- A circuit breaker counts the effect flush, the commit and the settle queue once per pass. Past
  1,000 passes of one loop, or a second from its 20th, in one task, the rest yields to the next
  task with one `console.warn`. A loop is stopped at 50,000 passes of the three together without
  the framework once ending a task quiet, or at a chain of `mounted()` hooks 1,500 links deep,
  with one `console.error` (`[VDX] loop stopped: ...`) and an `Error` thrown on a timer, never to a
  caller. In the settle queue the `mounted()` hooks one render queues are one pass, toward the
  yield as toward the stop; the second is timed over every hook. A microtask hop is not a turn, so
  a loop that only hops a microtask between rounds is counted too. In a task that has yielded,
  `nextRender()` resolves when a task ends with the framework quiet, so a loop that awaits it
  between rounds starts each round on a fresh count and is never stopped; it logs one
  `console.warn` at each yield.
- Every pending effect, render, prop write and `mounted()` hook is dropped, from any component,
  including finite work in flight beside the loop, and every queued `propsChanged` call, detached
  or not; nothing is repaired: a component can be left with a prop its DOM does not show. Native
  DOM writes still apply. A pending `await nextRender()` resolves.
- The stop names and disposes nothing: code that writes again after it starts the loop again,
  which is stopped again on a fresh count ([reactivity.md](reactivity.md), **The loop stop**). It
  calls no `renderError()`, and a `flushSync()` inside a `template()` that meets it does not put the
  component in its error state. A built-in
  message (`[data-vdx-loop-stop]`) is shown at the top until reload - or `onLoopStop(fn)`'s
  handler is called instead, with the error, for every stop; the message shows when it throws or
  its promise rejects.
- 1.2: a loop under `nextRender()` spun without a frame (a prop echo) or ended in a `RangeError`
  (nested `flushSync()`). Earlier 1.3 builds stopped a loop within one commit at 50 passes and did not stop one that went quiet
  between rounds.
- Measured on: the rows below.
- Evidence: pinned on 1.3 by `tests/framework/loop-stop.test.js` and `loop-stop-banner.test.js`.
- Rule: [reactivity.md](reactivity.md), **The loop stop**

#### A loop that connects a component every round
| variant | 1.2 | 1.3 before the loop stop |
|---|---|---|
| plain write | 34 rounds, no error line; prop 2, DOM 1 | 68 rounds, `[Reactivity] Max flush iterations exceeded`; prop 2, DOM 1 |
| inside `flushSync()` | 67 rounds, `[Reactivity] Max flush iterations exceeded`; prop 1, DOM 2 | 68 rounds, the same line; prop 2, DOM 1 |
| re-emit after a microtask | 3001 rounds (the probe's cap), no line | the same |
- 1.3 now: each round is at least one effect pass and one commit, and a microtask hop is not a
  turn, so the loop stop counts each of these and stops it with `[VDX] loop stopped: ...`; the
  rounds and the prop/DOM split were not re-measured under it.
- Measured on: the 1.2 and earlier-1.3 columns, a child that reports from `propsChanged` while its
  parent flips its prop and appends a keyed row component each round, Chrome 121.
- Evidence: measured on both trees, [`q8.mjs`](upgrade-edge-cases-probes/s1/q8.mjs);
  1.3 now: not re-measured.

#### Errors and the batch
- A handler that disconnects its own element ends that element's batch: the remaining props are
  stored, but their `propsChanged` is not called. 1.2 called them on the detached element.
- A `flushSync()` inside a handler throws into that handler. A `flushSync()` throws the first
  `propsChanged` or commit error of everything it drained, from any component, as on 1.2. Errors
  after the first, the commit's errors and those of a commit nobody waited for synchronously -
  including `await nextRender()` - are reported on a timer (`window.onerror`); so are the later
  errors of a `setProps()` or direct set made inside a running `flushSync()`, which never join
  that `flushSync()`'s. A render error (the component's error state) and an effect error
  (`[Effect Error]`) never reach a caller, as on 1.2. 1.2 threw at the first error and skipped the
  rest of that batch; a frame commit's remaining writes waited for the next frame.
- The windowing controller's `refresh()` and `scrollToIndex()` now report the range to `onRange`
  and scroll before such an error reaches their caller; on 1.2 another component's error skipped
  both.
- Measured on: the disconnect rule: one component whose `propsChanged('a')` removes it, batch
  `{ a, b }`.
- Evidence: the disconnect rule: measured on both trees, [`p04-suspects.test.js`](upgrade-edge-cases-probes/lib/p04-suspects.test.js)
  `DBG pcDisconnect` (saved output); the rest: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).
- Rule: [components.md, propsChanged](components.md#propschangedprop-newvalue-oldvalue)

#### A queued `propsChanged` whose prop changed since
- It is skipped, so `newValue` always equals the prop. A prop that changes and changes back
  before the call runs (A -> B -> A, in the component's own handler) is delivered again, with the
  older `oldValue`. A component that writes its own prop `b` in `propsChanged('a')` is told about
  its own write, not the parent's earlier value for `b`; the prop keeps the component's value until
  the parent's changes again.
- Measured on: not measured.
- Evidence: pinned on 1.3 by `tests/framework/review-r6.test.js` (`D-SELF`); 1.2 not measured.
- Rule: [components.md, propsChanged](components.md#propschangedprop-newvalue-oldvalue)

#### A `propsChanged` that calls `flushSync()` during a commit
- It gets its own writes committed (its DOM is current after the call), and a waiting component it
  wrote again is committed inside the call, all of that component's props as one batch, as on 1.2.
  Other components still waiting in that commit are written after it returns, in the same commit -
  on 1.2 they were written inside the call - so a handler that flushSyncs and then reads such a
  sibling's DOM sees it stale. No such handler in `ui/`, mrepo-web or codemap (the only nested
  `flushSync()` there, `cl-virtual-list`'s, is 1 deep).
- Measured on: not measured.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).
- Rule: [reactivity.md](reactivity.md#what-flushsync-guarantees)

#### `flushSync()` nested more than 10 deep
- Handlers that each `flushSync()` a change the others receive, more than 10 deep, finish in the
  same commit, before paint; 1.2 finished small ones in the frame, overflowed the stack from about
  200 and left about 3,000 stale. A loop that never settles through nested `flushSync()` calls is
  stopped by the loop stop (above); on 1.2 it ended in a `RangeError`.
- Measured on: not measured.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### A host-applied name that is also a prop
- A host-applied name (`hidden`, `spellcheck`, `class`) that a VDX component also declares as a prop
  could end with the older value when the component's `propsChanged` wrote the prop back
  (`this.hidden = false`) or ran a nested `flushSync()`: the prop and the attribute disagreed, and
  the element stayed hidden while the parent said visible. Unchanged from 1.2; fixed in 1.4, for both
  triggers.
- `undefined` from a template on such a prop with a default (`static props = { hidden: true }`) removed
  the attribute, and the prop was re-read from it as `null`. Fixed in 1.4: the prop keeps its default
  and the attribute shows it.
- A built-in name declared in camelCase (`contentEditable`) is an ordinary prop in 1.4: a JS write
  mirrors to `content-editable` and never touches the built-in `contenteditable` (it used to remove
  it), and so does a template's camelCase `contentEditable="${x}"`, which on 1.2 also set the built-in.
  Declare the HTML spelling (`contenteditable`) for the built-in; `contenteditable`, in a template or on
  a page, is the built-in and binds no prop.
- Known in 1.4: a component that declares `className` or `tabIndex` and registers after its parent
  rendered keeps the first value on the real `class` or `tabindex`. Until it registers nobody can know
  that it declares the name, so the template writes it where a component without the prop needs it. The
  prop itself follows the parent.
- Known in 1.4: a third-party owner (a custom element that is not a VDX component) whose `hidden`
  setter runs a nested `flushSync()` still ends with the older attribute.
- Measured on: not measured.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### Mount order: `propsChanged` before `mounted()`
| case | 1.2 | 1.3 |
|---|---|---|
| a handler opens the component in a later pass of the commit, and its prop changes in a pass after that (q5z, plain write or `flushSync()`) | `mounted`, then `propsChanged` | `mounted` (reads the latest value), then `propsChanged` |
| the same, a keyed row remounting on the fallback move path (q5r `later`) | `mounted`, then `propsChanged` | not re-measured under the early-write rule |
| the render that begins the commit opens it (q5, q5x) | `mounted` first | `mounted` first |
| one top-level `flushSync()` creates it and changes its prop (q5y FS; q5r `same flushSync`) | `propsChanged`, then `mounted` | `mounted`, then `propsChanged` |
| script writes a prop in the same task as the connect: setter, `setAttribute`, `setProps`, inside `flushSync()`, or a parent's `flushSync()` (q5s) | `propsChanged`, then `mounted` | `mounted`, then one `propsChanged` per change |
| the component writes its own prop in its constructor or first render (Astra r3 `early`) | `propsChanged`, then `mounted` | the same |
| created and removed in later passes of one commit (q5z `remove`) | not measured | never mounted: no hook runs |
- Measured on: Chrome 121; q5r with `setForceMoveFallback(true)` on 1.3 (1.2 has no flag and no
  `moveBefore` in Chrome 121). The 1.3 column is the early-write rule (variant A,
  `tests/framework/mount-order.test.js`).
- Evidence: measured on both trees, [`q5z.mjs`](upgrade-edge-cases-probes/s1/q5z.mjs), [`q5r.mjs`](upgrade-edge-cases-probes/s1/q5r.mjs),
  [`q5.mjs`](upgrade-edge-cases-probes/s1/q5.mjs), [`q5x.mjs`](upgrade-edge-cases-probes/s1/q5x.mjs), [`q5y.mjs`](upgrade-edge-cases-probes/s1/q5y.mjs),
  [`q5s.mjs`](upgrade-edge-cases-probes/s1/q5s.mjs). Why it is not fixed in 1.3: [s1.md](upgrade-edge-cases-probes/s1/s1.md).

### 1.3 Upgrading 14

#### `cl-code-runner`'s Reset
- Three files, page `activeFile="b.css"`; the user opens `c.js` and types. 1.3: `reset()` and the
  Reset button go to `b.css`, or to the first file (`index.html`) when there is no `activeFile`;
  `reset('files')` stays on `c.js`; the edits are dropped in every case. 1.2: stays on `c.js` with
  the text still edited, in every case.
- Measured on: three files, Chrome 121.
- Evidence: measured on both trees, [`cr-reset2.js`](upgrade-edge-cases-probes/ui/cr-reset2.js).

#### `_vdxStyle` and `reactive()` getters
- The undocumented `el._vdxStyle` setter: 1.2 `"X"`, 1.3 `undefined`. `reactive()` running an
  object's own getters while wrapping it: 1.2 once, 1.3 never.
- Measured on: one element, one object with a getter.
- Evidence: measured on both trees, [`p04-suspects.test.js`](upgrade-edge-cases-probes/lib/p04-suspects.test.js) `DBG styleProp`, `DBG reactiveAccessor`.

### 1.3 Upgrading 15

#### `router-link` and cancelled or synthetic clicks
- HTML5 mode. A child that calls `preventDefault()`: 1.2 navigated (`["/x"]`), 1.3 does not (`[]`).
  A plain `new Event('click')`: 1.2 navigated (`["/y"]`), 1.3 does not. A `MouseEvent` click
  navigates on both. Hash mode: a cancelled child click does not navigate on either; a plain
  `Event` in hash mode was read, not run.
- The `<router-link>` host's own `.click()` navigates on neither tree; a click on its inner `<a>`
  does (`["/y"]`) on both.
- Measured on: Chrome with `moveBefore` for p05 (HTML5 mode), Chrome 121 for p05b and n06.
- Evidence: measured on both trees, [`p05-router-move.test.js`](upgrade-edge-cases-probes/lib/p05-router-move.test.js) `DBG routerLink`,
  [`p05b-router-hash.test.js`](upgrade-edge-cases-probes/lib/p05b-router-hash.test.js) `DBG hashChildPrevented`,
  [`n06-routerlink-host.test.js`](upgrade-edge-cases-probes/lib/n06-routerlink-host.test.js) `DBG routerLinkHost`.
- Rule: [routing.md](routing.md#declarative-navigation)

#### An omitted optional end tag
- `<li>a<li>b</ul>`, `<p>` without `</p>`, and a mismatched close tag: what follows the container
  is outside it on 1.3 (as the author wrote), inside it on 1.2. The second `li` is nested in the
  first on both: implied end tags are not implemented.
- Measured on: the parser corpus (`unclosed_li`, `unclosed_p`, `mismatch`).
- Evidence: measured on both trees, [`p02-corpus.test.js`](upgrade-edge-cases-probes/lib/p02-corpus.test.js).

### 1.3 Components and lifecycle

#### `linked()`: its details and limits
- `linked()` compares the prop one level deep. A move keeps the written value, and `x-model` binds
  to the field like any state key. A throw in `deps` or `keep` is logged and the field keeps its
  previous value. `resetLinked(this.state)` resets every linked field.
- Limits: top-level keys of the initial state only; the constructor itself reads the marker
  object, not the value (the field is installed when the constructor returns); a followed array or
  object comes back wrapped by the state proxy (`!==` the prop, and a `change` detail carries the
  proxy). Something to run when the value changes goes in `propsChanged`, or in a `watch()`
  started in `mounted()`. New `children` or `slots` settle a field that follows them, as a
  declared prop does (no `propsChanged`, as in 1.2).
- `live`: while a written value is held and the component is connected, each write to what
  `deps()` reads (`value()` without `deps`) is compared, so a store or the component's own state
  going A -> B -> A in one tick ends the user's value; an equal copy does not. The compare runs
  once per proxy mutation, after all of it (adding a key, a `push()`). Writing another `linked()`
  field, or an accessor whose setter writes other reactive keys, is several writes: the compare
  after the first can end the held value. Without `live`, a field settles on a prop change, or at
  its next read for other sources (an A -> B -> A between reads keeps the user's value). `deps`,
  `keep` and `value` must not write the field they guard. A user effect that loops through a live
  field is stopped by the loop stop, like any effect loop.
- Measured on: not measured (new API).
- Evidence: pinned on 1.3 by `tests/framework/linked.test.js` and `review-r7.test.js`; 1.2 has no `linked()`.
- Rule: [components.md](components.md#values-the-user-and-the-page-share-linked)

#### The linked-key lint
- `optimize.js --lint-only` reports a constructor write to a linked key in the constructor or in a
  method it calls, in a named class or one written inline in
  `defineComponent('tag', class extends Component {...})`, with state set in the constructor or as
  a class field. It does not see a write inside a synchronous callback (`forEach`), through an
  alias of `this.state`, a compound write (`+=`), or code without semicolons.
- Measured on: not measured here.
- Evidence: pinned on 1.3 by `tools/scripts/test-optimize.mjs` (`linked-ctor`); 1.2 has no such check.
- Rule: [optimization.md](optimization.md)

#### `cl-autocomplete` and `cl-calendar` fixes
- `cl-autocomplete` commits a pending keystroke only while the typed text stands: a page write or
  `reset()` before the debounce runs (connected, or while detached) is not overwritten by it.
- `cl-calendar`: `value="${new Date(...)}"`, fresh but equal at each render, keeps the month the
  user navigated to, the day they picked and the date they are typing (each unrelated parent
  render reset them on 1.2).
- Measured on: not measured.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### `cl-dialog` `style` and `dialog-style`
- `style="width: 321px"` on a `cl-dialog`, in static HTML or a template, lands on the host and the
  dialog box keeps its default width, on both trees: the prop was never delivered, so 1.3 only adds
  the warning. `dialog-style="width: 345px"` sizes the box on 1.3; 1.2 has no such prop.
- Measured on: static HTML and a component template, Chrome 121.
- Evidence: measured on both trees, [`dialog-style.js`](upgrade-edge-cases-probes/ui/dialog-style.js).

#### `componentlib.d.ts`: `dialogStyle` and `activeindex`
- 1.3, `tsc --strict`: TS2353 on `{ style }` typed as `ClDialogProps`, TS2322 on an array
  `activeindex`. 1.2: no errors. `querySelector('cl-dialog').style = '...'` compiles on both (the
  element's own `style`).
- Measured on: [`use.ts`](upgrade-edge-cases-probes/ui/dts/use.ts), tsc 5.9.3.
- Evidence: measured on both trees (saved output, not re-run).

#### `--primary-text`
- 1.3: a page that loads `styles/theme.css` and sets its own `--primary-color` (green) gets a blue
  label (`rgb(10, 88, 202)`; `#0a58ca` light, `#6ea8fe` dark) on outlined and text primary buttons.
  1.2: the label followed `--primary-color` (`rgb(0, 128, 0)`). The filled button's background is
  green on both.
- Measured on: `cl-button` outlined and text, light theme, Chrome 121. Not covered: the
  `cl-code-runner` tab labels (read: `ui/misc/code-runner.js:409,422`).
- Evidence: measured on both trees, [`button-brand.js`](upgrade-edge-cases-probes/ui/button-brand.js).
- Rule: [componentlib.md](componentlib.md#creating-custom-themes)

#### `flushSync()` called from inside an effect
- It does one pass, as before; elsewhere `flushSync()` runs until nothing is pending (Upgrading 11).
- Measured on: not measured.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### Known: an overlay moved while open
- An overlay `cl-*` that is open while it is moved in a browser without `moveBefore` comes back
  with its panel out of the top layer; toggling it closes and reopens it normally. Unchanged from
  1.2.
- Measured on: not measured.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).

#### Keyboard navigation
- `cl-dropdown` and `cl-autocomplete`: 1.2 scrolled to the previous option.
- Measured on: not measured.
- Evidence: not measured against 1.2 ([the earlier release note](upgrade-edge-cases-probes/earlier-release-note.md)).
