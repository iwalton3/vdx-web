# Changelog

All notable changes to VDX are documented here. VDX is distributed by
vendoring — check the banner comment at the top of your `dist/*.js` bundles
(or `import { VERSION } from './vdx/lib/framework.js'`) to see which version
you have.

## 1.4.0 — unreleased

**Upgrading from 1.3: read [Migrating to 1.4](docs/v1.4-migrate.md).** It has each breaking change below, with how to
tell and what to write.

### Breaking changes

- **The build no longer isolates slots.** `optimize.js` minifies and lints; a built page re-renders when
  its source does.
  In 1.2 and 1.3 the build wrapped each reactive `${}` in a `contain()`, which could also freeze a
  name or show a row the source did not. Check a built app for:
  - **a `memoEach()` row that reads state or a prop in a slot.** It updated in a 1.2 or 1.3 build and
    never did in the source. Now it updates in neither: give the value to `memo` or `deps`, or put it in
    the key ([performance.md](docs/performance.md#choosing-a-memoeach-invalidation-strategy)).
  - **a big template with fast-changing state.** State a slot reads re-runs the whole template
    again. Where that shows, split the template or put the part in a `contain()`
    ([optimization.md](docs/optimization.md#when-a-template-is-too-expensive-to-re-run)).
- **`optimize.js` no longer strips `eval(opt())`.** It leaves each one as it is, and names
  every call written `eval(…)`. A built app that has one now needs `'unsafe-eval'` in its CSP and the `opt` import, and its template is isolated
  as in the source. `tools/scripts/remove-opt.mjs` takes it out of your source
  ([optimization.md](docs/optimization.md#opt-deprecated)). `--wrapped-only` is accepted and does nothing.
- **A `when()` that switches branch replaces what it showed**, in both forms and wherever it stands, except
  when it is handed to a component as a prop. Two
  branches made by one helper used to be patched into each other: focus, typed text and child components
  were kept, and a `contain()` or `memoEach()` row in them could keep the old branch. Put a field that has
  to live through the switch outside the `when()`
  ([templates.md](docs/templates.md#when---conditional-rendering)).
- **A suppression is a JavaScript comment.** `<!-- vdx-lint-disable-next-line … -->` no longer hides a finding:
  write `// vdx-lint-disable-next-line …` above the template, or `${/* vdx-lint-disable-next-line … */ ''}` in its
  text. The second is a slot, and between a component's tags one more child.
- **The tools refuse a source file that is not UTF-8**, with the line and the command that converts it. They used
  to write its accented letters back as `\ufffd`. The lints report such a file as `t0-scan`.
- **`optimize.js --auto-fix` is gone**: it edited source by name. `--lint-only` names each line.
- **`optimize.js --lint-only` exits 1 when it found no JavaScript file**, and `--strict` changes
  nothing: every check always runs. A name read in an ordinary slot is no longer reported. State
  copied outside a hand-written `contain()` and used inside it is reported, `c1-capture`: an error for the plain
  mistake (`const n = this.state.n`), else a warning ([optimization.md](docs/optimization.md#captured-names)).
- **A `/` inside an unquoted attribute value is text**, as in HTML. `href=/docs` used to become
  `href="" docs=""`, `href=a/b` became `href="a" b=""`, and `href=/docs/${x}` lost the slot. A `/` directly before
  `>` still closes the tag after any unquoted value, as in 1.3, so `<a href=/>` is `href=""` and `<a href=/docs/>`
  is `href="/docs"` (a browser would keep that `/`): quote a value that ends in `/`. `<br/>`, `<img src=a.png/>`
  and `<input value=${x}/>` are unchanged.
- **A `${}` after a bare attribute throws**: `<input disabled ${x}>`, `<x-c flag ${x}>`. The slot used to become
  that attribute's whole value, so `<input disabled ${false}>` rendered an enabled input. Write
  `disabled="${x}"`. The error is thrown when the template is built, so it is a logged render error; the
  template lint reports it, `t15-attr-slot`.
- **A `${}` where an attribute name goes throws**: `<div ${x}>`, `<div id=a ${x}>`. It used to be dropped with a
  console warning; VDX has no attribute spread. (The session's decision, for consistency with the bare-attribute
  throw above; run `2026-12-20-v1-4-pre-bind`.) The template lint reports it, `t15-attr-slot`. A suppression
  slot `${/* vdx-lint-disable-next-line … */ ''}` is such a `${}` inside a tag: put it above the tag.
- **`iconPos` in a template no longer reaches a prop declared `iconpos`.** `iconPos="right"` or `iconPos="${x}"` on
  `cl-button` reached it, as a string, through HTML's lowercasing. It is written as `icon-pos` now (below), and
  `t5-props` reports it. A prop declared all-lowercase is spelled as declared: `iconpos`. On a static page the
  browser's lowercasing still reaches it.
- **A template's camelCase built-in name on a component is the component's prop only** ("you get what you
  write"): `contentEditable="${x}"` on a component that declares `contentEditable` sets the prop and its mirror
  `content-editable`, and no longer the built-in `contenteditable`; a declared `className` sets the prop and
  `class-name`, not `class`. Write the HTML spelling (`contenteditable`, `class`) for the built-in.
- **The lowercase attribute of a prop declared with a built-in name is HTML's**: a component that declares
  `contentEditable`, `tabIndex` or `onClick` no longer gets a value from `contenteditable`, `tabindex` or `onclick`,
  on a page, through `setAttribute` or in a template. 1.3 gave it one. Write the kebab form (`content-editable`). Any other
  prop's lowercase form (`fromunit` for `fromUnit`) is still read, as text.
- **Of two props with one lowercase form, the attribute sets one.** Where a component declares both `fooBar` and
  `foobar`, `foobar="x"` on a page sets `foobar` only; at connect 1.3 set both.
- **A camelCase name that is no declared prop is written as its kebab attribute, never as a DOM property**, on a component that
  does not declare it and on an unregistered or third-party element: `fooBar="${v}"` gives `foo-bar`, where it
  gave `foobar`, so a component registered later reads the attribute it would have mirrored. `ariaLabel` gives
  `aria-label`, but `ariaValueNow` gives `aria-value-now`, which is no ARIA attribute: write `aria-valuenow`; `contentEditable` and `spellCheck` give `content-editable` and `spell-check`, which mean nothing to the
  browser, so write the HTML spelling (`t5-props` reports them). Three kinds of name differ:
  - React's `className` and `tabIndex` go to `class` and `tabindex`. A component that declares one of them and
    registers after its parent rendered keeps the first value there.
  - A capital-first name (`Hidden`) and a name with a dash (`aria-labelledBy`, `data-testId`) are written as spelled,
    and HTML lowercases them.
  - A string for a real event handler in any casing (`OnClick="${text}"`, `OnClick="save()"`) is refused with a console
    warning, as `onclick` already was. This is also in 1.3 (**Security**, there).

  For a third-party element that expects an all-lowercase attribute, write it lowercase in the template.
- **`componentlib.d.ts` types each cl-* prop under its declared name**, a TypeScript break: `renderitem` ->
  `renderItem`, and `slotChar`, `selectionMode` and `dateFormat` (`cl-calendar`), `activeIndex` (`cl-stepper`),
  `itemHeight`, `bufferSize`, `keyFn`, `emptyMessage`, `selectedIndex`, `scrollContainer`, `sidebarWidth`;
  `cl-textarea`'s `autoResize` and `showCount` -> `autoresize` and `showcount`, as it declares them. Code that
  used an old typed name stops compiling; the old name never set the prop. Under the new names, `renderItem`'s
  second argument is the key (`string | number`), which it always was, and `cl-calendar`'s `selectionMode` is
  `'single'` or `'range'`: there is no `'multiple'`.
- **`componentlib.d.ts` types more, and three things that compiled stop compiling.** It types `reset(name?)` and
  `state` on the cl-* tags that have them, the six tags it lacked (`cl-otp`, `cl-rating`, `cl-segmented`,
  `cl-code-editor`, `cl-inplace`, `cl-code-runner`), `cl-segmented`'s options as it reads them, and
  `cl-radio-button` as one radio. Likeliest first:
  1. An app that typed one of the six tags itself gets TS2717. `--skipLibCheck` does not hide it: delete the
     app's own declaration.
  2. `options` or `optionlabel` on `cl-radio-button` gets TS2339: it is one radio and never had them.
  3. An app that re-declared one of the 20 tags whose type changed gets TS2717.

  Re-vendoring `componentlib.d.ts` conflicts with any `HTMLElementTagNameMap` entry you wrote by hand for a cl-*
  tag (TS2717): delete yours.
- **Props of `cl-tabview`, `cl-accordion` and `cl-card` are text.** A tab's `content` and the card's `footer` were
  put in the page as HTML, so user data in them could run a script. Markup in them is now shown as written. Put it in a slot:
  `slot="tab-0"`, `slot="tab-1"`, … (new) in the first two, `slot="footer"` in the card
  ([componentlib.md](docs/componentlib.md#cl-accordion)).
- **A nested route inherits `require`.** `require` on a parent route did not guard the routes in its `routes`: a user
  denied `/admin/` could open `/admin/users/`. A child's own `require` replaces the parent's, and `require: null` or
  `false` opens it, as for a login page ([routing.md](docs/routing.md#capability-based-access-control)).

### Fixed

- **Security: a URL or style attribute is checked in any case.** `<a HREF="${url}">`, `SRC` and `ACTION` let a
  `javascript:` URL through, and `STYLE` skipped the CSS check. The lowercase names were always checked.
- **Security: JSON cannot pass for a template in a list.** An `each()` or `memoEach()` callback that returned a data
  object (`renderers[block.type](block)` with `type: "constructor"`) rendered it as a compiled template when it had
  a `_compiled` field, a `<script>` included. It throws now, as for any value that is no template. A `renderError()`
  that returns such an object shows nothing. Also in 1.3.1, as are the other security fixes here.
- **Security: `setProps()` refuses `innerHTML`, `outerHTML`, `srcdoc` and `__proto__`** and the like among names the
  component does not declare, with a console warning. Other undeclared names are still set on the element.
- **Security: a string for a prop named as a native handler (`onclick`) is no longer mirrored to the attribute**, where
  the browser ran it. The prop still has the value. `onfocusin`, `onfocusout` and `ontouch…` strings are refused on a
  component that does not declare them, as `onclick` was.
- **Security: a `javascript:` URL in `to`, `from`, `by` or `values` of an SVG animation is refused.**
- **Security: a `data:` URL of any `+xml` type is blocked**, as `image/svg+xml` was.
- A slot named `constructor`, `__proto__` or another object member works. The component did not render.
- A row keeps its drag classes (`dragging`, `drag-over`, ...) when it renders again during a drag
  (`createRowGestures`, `cl-virtual-list`). Its `class` binding used to write over them.
- `on-click="${fn} "`, with whitespace beside the handler, binds. It bound nothing, silently; so did `on-click=" save "`.
- `cl-input-mask`: a page that refuses an emptied field with `reset('value')` gets its value shown again. The field
  stayed empty.
- `cl-input-mask`: an emptied field whose mask starts with a literal, as `(999) 999-9999`, reports `''`. It reported
  `(`, which `x-model` stored; a page that tests for that `(` has to test for `''`.
- `cl-virtual-list` shows an item replaced or refetched under the same key; it kept the old row. If
  your app builds new item objects on every render, the visible rows now render each time.
- `return when(…)`, `contain(…)`, `each(…)` or `memoEach(…)` as a whole `template()` renders and updates; the first
  was blank, two more showed nothing, and `each()` looped. A `template()` that returned
  nothing the first time shows what it returns later, and one that returns text shows it.
- Every error a component's `template()` throws is logged. Only the first was, also after the component had
  rendered well in between.
- `framework.d.ts` declares `contain()`, and lets `template()` return what it can: a helper, text, `null`. Code
  that calls `x.template()` itself and needs an `HtmlTemplate` has to check for one.
- A `contain()` in an element that is taken out of the page and put back goes on updating. A template
  whose first build throws no longer leaves the `contain()`s before the throw running.
- `optimize.js -m` copies a page as it is, with its scripts and styles, so nothing in it can be lost; pages come out
  larger. CSS loses only
  comments and excess whitespace: `calc(1px + 2px)`, `.a :hover`, strings, escapes, an unquoted `url()` and `/*! licences */` come out
  right. A `styles:` block with a backslash in it is left as written.
- `optimize.js -m` changes the text of an `html`` template only where VDX's own parser reads the same from the
  result: attribute values, nonbreaking spaces, `<pre>` and `<textarea>` cut by a `${}` are kept, and so is one
  space or line break between two elements (`<b>a</b> <i>b</i>` showed `ab`) and a comment between two texts. With
  `-s` too. Only a tag named `html` is a template.
- Source maps point to the right place after a `${}` and on each line of a template. With `-s`, a map in the input
  no longer replaces the one the build wrote for the same file.
- What a `memoEach()` row made itself (an element of your own) goes with the `when()` branch it was in, also when
  nothing was shown in between, and is released while the branch is hidden.
- `<p>&nbsp;</p>` shows its nonbreaking space, also between the tags of a component.
- An `.mjs` file that only parses as a classic script fails the build, and so does a file with a top-level
  `return`. A classic script with an `import()` in it passes. A file that does not parse is not written.
- `remove-opt.mjs` follows no link, also one named outright, and reads only `.js` and `.mjs` files.
- The lints ask the framework's parser where a `${}` stands, also after an unquoted `O'Reilly`, in a
  `<textarea>`, after a stray `<`, or with an escaped quote before it, and JavaScript what an escape in a template
  is. `--disable t13-bool-false` turns it off with `t14-bool-string` on. `t8-list-control` no longer reports a
  `.map()` or a ternary that is inside a template nested in the slot, sees a template tagged `vdx.html`, and is an
  error only where the `.map()` call that returns templates is the whole slot or a whole branch of it: else a warning.
- When a keyed list's move and its `onReorder` after-hook both throw, or a component's setter for `hidden`/`class`
  (any host-applied name) and the attribute write both throw, the first error is the one thrown and the later one
  goes to a timer. The later error used to replace the first.
- A component that declares a host-applied name (`hidden`, `class`, `spellcheck`) as a prop and writes it back in
  `propsChanged`, or runs a nested `flushSync()` there, ends with the newer value on both the prop and the
  attribute. The older attribute used to land last, so the element stayed hidden while the parent said visible.
  A third-party element whose setter does the same still ends with the older attribute.
- A removed `<x-await-then>` (and what holds it) can be garbage-collected while its promise is pending and the
  app still holds that promise; the promise's callbacks kept it alive. Moved or re-attached while pending, it
  still renders when the promise settles.
- A loop over `await nextRender()` logs the yield warning once, not at every yield: 59 times in a 30,000-round
  blink, and more than a thousand with real clicks in between. While such a loop runs, a yield elsewhere on the
  page logs no warning of its own; one after the loop ends still does.
- `cl-input-mask`, and `cl-calendar`'s text field, show a partial entry as it is sent when not focused: `12/`,
  not `12//`.
- `cl-textarea` with `autoresize` takes the height of the text `reset()` shows: after the page clears a long text
  in its `change` listener, it shrank only at the next input.
- A required `cl-input-mask` the page empties in its `change` listener (with `reset('value')`) after the user left
  it shows "This field is required"; it showed no message. A page that empties it by writing the `value` prop
  alone still shows nothing until the next blur.
- `componentlib.d.ts` accepts options of any object shape on `cl-dropdown` and `cl-multiselect` (the fields
  `optionlabel`/`optionvalue` name): an app's `interface Country { name; code }` did not compile.
- `framework.d.ts` says what `propsChanged` sees since 1.3: `this.props` is current there, sibling props included.
  It said to use `newValue`, not `this.props`.
- The `raw()` example in docs/components.md (`PasswordGenerator`) has the `copyPassword` method its button calls.
- A form feed in a tag is whitespace, as in HTML: `href=/docs\fid=x` is two attributes, and `<input disabled\f${x}>`
  throws as `<input disabled ${x}>` does. It was part of the name or value.
- A `<` in text that starts no tag (`1 < 2`, `x <2`, `a <= b`) is text, as in HTML. It swallowed the rest of the
  text up to the next `>`, and with a `${}` there the template threw at render.
- Setting a prop declared with a built-in name in camelCase (`el.contentEditable = …` on a component that declares
  `contentEditable`) no longer removes the built-in `contenteditable` attribute; it mirrors to `content-editable`
  only.
- A component prop with a host-applied name and a default (`static props = { hidden: true }`) handed `undefined`
  from a template keeps its default and its attribute. The attribute was removed and the prop re-read from it as
  `null`, with a second `propsChanged`.
- A second framework copy on a page (`lib/` and `dist/`, or two paths) logs one console warning when it loads. A
  page loads one copy; cl-* components use the one their `../../lib/framework.js` imports resolve to
  ([bundles.md](docs/bundles.md)). Two copies keep two registries and two write counters, so a write from one could
  land after a newer one from the other.
- A component registered after its template rendered, handed `undefined` for a prop with a default, gets the
  default as one registered first does, and the mirror shows it: `hidden="${undefined}"` with `hidden: true`
  hides it. An attribute left out is unchanged, and a value the page itself gave the prop before the component's first
  connect (`el.count = 1`, `setAttribute`) is kept.
- A JS write to a prop whose name starts with a capital (`el.Weird = 'q'`) no longer throws in a browser that
  refuses `-weird` as an attribute name, nor leaves the component deaf to later attribute changes.
- A falsy thrown value (`throw 0`) from an `onReorder` after-hook, or from a component during a windowing
  controller's flush, reaches the caller; it was swallowed.
- An `each()` or `memoEach()` whose `onReorder` after-hook throws renders the next update in the order asked for.
  The rows had moved, but the list kept the old order on record, so the next update came out wrong (`abc` showed
  `cab`).

### Added

- **`debounced(read, { delay })`** in `lib/utils.js`: a value that follows `read()` late - after the next
  paint, or `delay` ms after it last changed - for a heavy reader of a value that changes often (a list
  filtered as you type). A top-level state field (`this.state.shown`) or, in a store or module, `.value`
  and `dispose()` ([performance.md](docs/performance.md#heavy-readers-a-lagging-copy)). Nothing in the
  framework bundle changes.
- The template lint reports `t15-attr-slot`, an error: a `${}` after a bare attribute or where an attribute name
  goes, which throws when the template renders. It is reported at the template's first line.
- The template lint reports `t16-native-case`, an error: a DOM-property or React name on a native HTML element
  (`<div tabIndex>`, `<label htmlFor>`, `<p className>`, also `<input maxLength=5>`, which HTML accepts). Write the
  platform's spelling; the runtime converts nothing. Only names on its list are judged, and none inside an SVG or MathML element.
- `t5-props` accepts a prop's own spelling or its kebab form. It reports `iconPos` for `iconpos`, the lowercase form
  (`fromunit`, which takes text only) and a half-converted `max-rowCount`, both of which bind; suggests the declared spelling
  for an `on…`/`json…` prop; and names the built-in for a DOM-property or React name the component does not declare
  (`spellCheck` -> `spellcheck`, `className` -> `class`).
- `t2-xmodel` warns about `x-model` on a `cl-*` component whose `change` reports another prop than `value`, and names
  the prop: on `cl-datatable` and `cl-tree` a selection replaced the bound data, and `cl-dialog` never opened
  ([componentlib.md](docs/componentlib.md#where-x-model-does-not-fit)).
- `optimize.js --lint-only --fail-on <checks>`: findings of those checks fail the run whatever their level.
- **The warning at define moved to the build's lint.** A prop, class field or `this.<name> =` write named
  after a framework internal (`_isMounted`, `_ready`, ...) is reported by `optimize.js --lint-only` as
  `c2-internal-name`, a warning ([optimization.md](docs/optimization.md#class-components)). The framework
  no longer warns at define or first construction (about 350 bytes gzip less): an app that does not run the
  lint is not told.
- `optimize.js --lint-only` reports `c3-linked-marker`, a warning: a `linked()` or `debounced()` marker nested in
  a component's initial state, in a `createStore({...})` argument, or written to `this.state` after construction.
  It is installed only as a top-level key of the initial state; elsewhere it renders as `[object Object]`
  ([optimization.md](docs/optimization.md#class-components)).
- `<x-await-then>` that resolves with no `then-fn` warns once per page, naming `then-fn` and `awaitThen()`: a
  hand-written `then="${fn}"` (the 1.2 name) rendered nothing, silently. It does not warn while `promise` is
  still null, as on an element made by hand whose props come after connect.

## 1.3.1 — 2026-12-23

Security fixes, no new features. Upgrade if your app shows data it does not control.

### Security

- **JSON cannot pass for a template.** An `each()` or `memoEach()` callback that returned a data object
  (`renderers[block.type](block)` with `type: "constructor"`) rendered it as a compiled template when it had a
  `_compiled` field, a `<script>` included. It throws now, as for any value that is no template. A `renderError()`
  or a component's `template()` that returns such an object shows nothing; `awaitThen(promise, data => data)` is one.
- **A URL or style attribute is checked in any case.** `<a HREF="${url}">`, `SRC` and `ACTION` let a `javascript:`
  URL through, and `STYLE` skipped the CSS check.
- **`setProps()` refuses `innerHTML`, `outerHTML`, `srcdoc` and `__proto__`** and the like among names the component
  does not declare, with a console warning. Other undeclared names are still set on the element.
- **A string for a prop named as a native handler (`onclick`) is no longer mirrored to the attribute**, where the
  browser ran it. The prop still has the value. `onfocusin`, `onfocusout` and `ontouch…` strings are refused on a
  component that does not declare them, as `OnClick` was.
- **A `javascript:` URL in `to`, `from`, `by` or `values` of an SVG animation is refused.**
- **A `data:` URL of any `+xml` type is blocked**, as `image/svg+xml` was.

### Fixed

- A slot named `constructor`, `__proto__` or another object member works. The component did not render.

### Know before you upgrade

Two things are unchanged here, because changing them would break apps, and differ in 1.4:

- **The `content` of a tab in `cl-tabview` and `cl-accordion`, and `cl-card`'s `footer` prop, are HTML.** Never pass text
  from a user in them.
- **A nested route does not inherit `require`.** Set it on each route.

## 1.3.0 — 2026-12-22

1.3 makes form fields, moved components and prop timing predictable:
- A re-render no longer overwrites what the user is typing.
- A bound `<select>` shows its value when its options arrive late.
- A keyed reorder keeps components alive.
- Prop and attribute writes commit on a microtask, before paint, instead of at the next animation
  frame.
- A runaway write loop is stopped instead of hanging the page.

New in 1.3: **`linked()` state fields**, a value the user changes and the page may also set, which
the `cl-*` components now use for theirs.

**Upgrading from 1.2: read [Migrating to 1.3](docs/v1.3-migrate.md).** Each breaking change below
links to its full entry there, with what to change. The measured cases behind each are in
[upgrade-edge-cases.md](docs/upgrade-edge-cases.md#12-to-13).

### Breaking changes

#### Lifecycle rework

- **Prop and attribute writes commit on a microtask**, before paint, as one batch for the whole
  tree. Hidden tabs commit too. Many prop-writing tasks a frame now cost more than in 1.2.
  [10](docs/v1.3-migrate.md#10-prop-and-attribute-writes-commit-on-a-microtask)
- **A loop of writes that never settles is stopped.** Past a budget (1,000 passes, or a second of
  rendering), work yields to the next task with a `console.warn`. At 50,000 passes without a quiet
  task it is stopped, with a `console.error` and a message at the top of the page.
  `onLoopStop(fn)` replaces the message. A loop that awaits a timer, a frame or `nextRender()`
  between steps lets a task end quiet and is not stopped.
  [10](docs/v1.3-migrate.md#10-prop-and-attribute-writes-commit-on-a-microtask)
- **An error in `propsChanged` or a commit no longer stops the rest of the work.** The first error
  goes to the caller and later ones to a timer.
  [10](docs/v1.3-migrate.md#10-prop-and-attribute-writes-commit-on-a-microtask)
- **`flushSync()` runs `mounted()` of the components it creates before it returns**, and mounts a
  whole-template switch; 1.2 ran both on a microtask after it returned. A `flushSync()`
  nested more than 10 deep returns without nesting further, with a `console.error`.
  [10](docs/v1.3-migrate.md#10-prop-and-attribute-writes-commit-on-a-microtask)
- **A prop written before `mounted()` is delivered after it**, in order, each with its `oldValue`;
  `mounted()` reads the latest value.
  [10](docs/v1.3-migrate.md#10-prop-and-attribute-writes-commit-on-a-microtask)
- **Keyed reorders keep components alive** where the browser has `moveBefore()` (Chromium 133+,
  Firefox 144+): no `unmounted()`/`mounted()` pair. Safari still remounts.
  [2](docs/v1.3-migrate.md#2-keyed-reorders-keep-components-alive)
- **Computed getters are lazy**: they run at first read, not at connect.
  [4](docs/v1.3-migrate.md#4-computed-getters-are-lazy)
- **`propsChanged` is one call per change**, made after every prop of the update is stored, and a
  getter read inside it sees the new value. A change made while detached is not delivered; reads
  see it. In a `setProps()` batch, a stale queued call is skipped when an earlier handler rewrote
  that prop. [5](docs/v1.3-migrate.md#5-changes-made-while-a-component-is-detached),
  [7](docs/v1.3-migrate.md#7-a-getter-read-inside-propschanged-sees-the-new-value),
  [8](docs/v1.3-migrate.md#8-a-props-change-is-one-propschanged-call)
- Keyed-list items are disposed in one order; `json-*` hydration on a reconnect is committed like
  any prop write. [9](docs/v1.3-migrate.md#9-keyed-list-items-are-disposed-in-one-order),
  [smaller changes](docs/v1.3-migrate.md#smaller-lifecycle-changes)

#### `cl-*` components

- **Values the user changes in 24 components are `linked()` fields**, read as `el.state.<prop>`,
  with `reset(name?)`. A different value from the page replaces the user's. 1.2's internal state
  keys (`internalValue`, `activeTab`, ...) are gone.
  [6](docs/v1.3-migrate.md#6-user-changed-values-are-linked-fields)
- **A page filters a value by writing its state in the field's `change` listener.** A listener
  that normalizes on every keystroke now rewrites the text as it is typed: normalize on blur
  instead. [6](docs/v1.3-migrate.md#6-user-changed-values-are-linked-fields)
- **A native `form.reset()` empties `cl-textarea`.** `cl-input-text` takes a page write while
  focused. [6](docs/v1.3-migrate.md#6-user-changed-values-are-linked-fields)
- **Read-once props** (`panelsizes`, `inline`, `persistKey`) must be set before the element is
  connected. [5](docs/v1.3-migrate.md#5-continued-cl--props-read-once)
- **A vendored componentlib needs `lib/utils.js` and `ui/overlay/scroll-lock.js`**; re-vendor
  `dist/` and the tools together.
  [13](docs/v1.3-migrate.md#13-re-vendor-dist-the-tools-and-the-componentlib-together)
- `cl-accordion` reports "nothing open" as `null`
  ([6](docs/v1.3-migrate.md#6-user-changed-values-are-linked-fields)), and `cl-code-runner`'s Reset
  drops edits and the open tab ([14, continued](docs/v1.3-migrate.md#14-continued-cl-code-runners-reset)).
- Smaller: `cl-checkbox`'s tick rule, `cl-dialog`'s `dialog-style`, removed undocumented methods,
  and `--primary-text`. [Smaller `cl-*` changes](docs/v1.3-migrate.md#smaller-cl--changes)

#### Fixes to previously broken behaviour

- **A re-render no longer rewrites a text field.** A raw `value="${}"` is written only when its
  value changes, so a reset to the value state already holds keeps the typed text.
  [1](docs/v1.3-migrate.md#1-a-re-render-no-longer-rewrites-a-text-field)
- **A bound `<select>` follows state when its options change**, and shows its bound value at first
  render. [Smaller fixes](docs/v1.3-migrate.md#smaller-fixes-that-change-output)
- **`destroy()` on an overlay, gesture or windowing controller releases until the next use**,
  instead of killing it. [3](docs/v1.3-migrate.md#3-destroy-on-a-controller-means-release-until-next-use)
- **An `x-model` with `${...}` in its path throws**; it bound the wrong path silently.
  [12](docs/v1.3-migrate.md#12-an-x-model-with--in-its-path-throws)
- **`router-link` ignores cancelled and synthetic clicks in HTML5 mode**, and a mismatched close tag
  closes the element it names. [15](docs/v1.3-migrate.md#15-two-template-and-router-changes)
- Workarounds that may now double-apply, and minor undocumented changes.
  [11](docs/v1.3-migrate.md#11-fixes-you-may-have-worked-around),
  [14](docs/v1.3-migrate.md#14-minor-changes-to-undocumented-behaviour)

### New

- **`linked()` state fields** (`lib/utils.js`): `value: linked(() => this.props.value)` follows the
  prop until the component writes it, then the written value until the prop changes.
  `resetLinked()`, `deps`, `keep` and `live` refine it
  ([components.md](docs/components.md#values-the-user-and-the-page-share-linked)).
- **`onLoopStop(fn)`** replaces the built-in loop-stop message.
- **`onReorder`** on keyed `each()` and `memoEach()`, with **`keepScroll`** (`lib/utils.js`) to keep
  scrolled elements in moved rows where they were.
- **`moveNode()`** for app-made moves that keep components alive, and `setForceMoveFallback()` /
  `usesMoveBefore()`.
- `Component` has empty `mounted()`, `unmounted()`, `afterRender()` and `propsChanged()`, so
  `super.mounted()` works from any subclass.
- `reset(name?)` on 26 `cl-*` components (the 24 with `linked()` fields, plus `cl-checkbox` and
  `cl-input-number`); `cl-dialog` `dialog-style`; scoped styles'
  `:host-context(X)`.

### Fixed

- **Form fields:** `x-model` on a radio with `value="${v}"` is checked from state. Also fixed:
  - `cl-input-number` no longer clamps every keystroke.
  - `cl-chips` clears its box after a paste.
  - `cl-input-mask` takes pasted, dropped and IME input.
  - A numeric `cl-*` literal (`activeindex="0"`) is read as a number.
  - `cl-autocomplete` shows a suggestion's label for a value the page sets (`value="us"` shows
    "United States"), and keeps pending picks.
  - `cl-otp`'s `autofocus` applies at first mount only, so a move no longer takes focus.
  - `cl-otp`, `cl-tree` key `0`, `cl-input-password` `show-strength`, `cl-calendar` format changes
    and `Date` compares, and `cl-inplace`.
  - A half-typed `cl-calendar` or `cl-input-mask` value survives a move.
- **Components:** keyboard navigation in `cl-dropdown`, `cl-autocomplete` and `cl-multiselect`
  keeps the active option in view. Two stacked modals share one body scroll lock. A defaulted
  prop's host attribute is no longer removed when a render passes `undefined` for it.
- **Templates and lists:**
  - `memoEach()` that first renders empty populates later.
  - `memoEach()` renders pushed rows and reuses valid cached rows.
  - A static element nested in a dynamic `<svg>` no longer hangs the page.
  - `scrollToIndex` measures `measureElement`.
  - `versionedList`'s `sort`/`reverse` return the tracked list.
  - `0 in arr` and `Object.keys()` re-run when they should.
  - `memoize()` sees in-place mutation.
  - `awaitThen()`'s callback no longer runs an extra time with `(resolve, reject)`, and
    `whenMounted()` on an `<x-await-then>` settles. A component member named `then` warns
    ([14](docs/v1.3-migrate.md#14-minor-changes-to-undocumented-behaviour)).
- **Security:** inside an `<svg>`, a `<script>` with a prefix (`<svg:script>`) is dropped like any
  other; it ran, a value in it included. A string in a `<style>` there is checked for `@import` and
  the like, as in an HTML `<style>`. 1.2 and earlier have both.
- **Security:** a string for an event handler attribute in another case (`OnClick="${text}"`) on a
  custom element that declares no such prop is refused with a console warning. The browser compiled
  it and ran it on the event. 1.2 and earlier have it too.
- **Scoped styles:** `:host(X)` matches nested parentheses. Also fixed:
  - Styles keep their tail when `:host` is expanded.
  - `@font-face`, `@property`, `@page`, `@import` and `@layer a, b;` pass through unscoped.
  - A `}` inside a string no longer ends a rule.
- **Router:** an outlet attached before the first navigation resolves no longer shows
  page-not-found first, and `router-link` leaves
  modified and non-primary clicks to the browser.
- **Template parser and SVG:** static text after a leading `${}` in an attribute is kept, and SVG
  attributes built outside an `<svg>` keep their case
  ([smaller fixes](docs/v1.3-migrate.md#smaller-fixes-that-change-output)).

### Browsers

- The JavaScript floor is Chrome/Edge 80, Firefox 75 and Safari 16
  ([README](README.md#browser-compatibility)).

### Size and speed

- `dist/framework.js` gzip (stdin, GNU gzip default level, one machine): 31,766 B (1.2.0) ->
  38,207 B (1.3.0), **+6,441 B (+20.3%)**. `dist/utils.js`: 3,028 -> 4,256 B (`linked()`,
  `keepScroll`).
- Slower than 1.2.0 (measured 2026-12-10 in headless Chromium 121 and Chrome 158, median of five
  interleaved runs; 1.3.0-rc1 in brackets):
  - a `cl-input-text` keystroke: 25 us against 16 (Chromium) and 23 against 15 (Chrome), 1.5-1.6x
    [rc1 1.5-1.6x];
  - reordering 50 rows of `cl-*` components without `moveBefore`: 1.10-1.13x [rc1 1.09-1.12x];
  - a bound select's first render (1,000 selects): 1.15-1.30x [rc1 1.08-1.18x]; adding an option to
    each: 1.19x in Chromium, level in Chrome [rc1 1.10-1.17x].

  The microtask commit's own cost is in
  [10](docs/v1.3-migrate.md#10-prop-and-attribute-writes-commit-on-a-microtask).

### Deprecated (still working in all of 1.x)

- `opt()` and `createMemoCache()` / `{ itemCache }`.
- `emitChange`'s third argument is ignored in 1.3; passing it is harmless.
- `pruneTemplateCache()` is a no-op: the template cache is now a `WeakMap`.

### Tooling

- **`optimize.js`** exits non-zero when its output does not parse. Its prop-shadow check, its
  linked-key check and the lint's `t13` see a class written inline in `defineComponent()`.
  `--lint-only` reports a constructor write to a `linked()` key.
- **Template lint:**
  - a subclass that redeclares a flag as a string prop is classified as the runtime does;
  - reports land on the right line;
  - `t5-props` accepts `children=` and `slots=`.
- **Minifiers:** both keep the newline between class fields separated by a comment.
- **Release zip:** `vdx-tools.zip` includes `tools/js-scan.js` and `tools/parse-check.js`.
- **Debug formatter:** no longer throws on BigInt or cyclic values.
- **Known, unchanged:** a class field ending in a number or identifier directly before the next
  (`x = 1\n y = 2`) still minifies to a syntax error; a fix is planned for 1.4. `optimize.js`'s
  `contain()` wrap and `--auto-fix` can mis-inline a reassigned `let` or a shadowed callback
  parameter.
- `lib/framework.js` exports `STATE_FIELD`, which `linked()` uses to reach core. It is not
  documented API.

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
