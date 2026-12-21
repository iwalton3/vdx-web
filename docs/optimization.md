# Optimization & Linting Guide

This guide covers `optimize.js`, which builds a production copy of your source, and the lints it runs.

## Quick Reference

```bash
# Lint (CI: exit code 2 on an error)
node vdx/tools/optimize.js -i ./app -l

# Production build: minified, with source maps
node vdx/tools/optimize.js -i ./app -o ./dist -m -s
```

## What the Build Does

`optimize.js` copies a source tree and:

1. **Minifies** (`-m`). A `.js` file is fully minified. CSS loses its comments (not a `/*!` licence),
   indentation, blank lines and repeated spaces. An `html`` template loses its comments, and each run of
   whitespace becomes one space or one line break: only where VDX's own template parser reads the same
   from the result, node for node, else that template is written as it is. So a comment between two texts
   stays (without it they would be one text), and attribute values, nonbreaking spaces and the text of
   `<pre>`, `<code>`, `<textarea>`, `<title>`, `<style>` and `<script>` are kept, also in a template
   written in a `${}` inside one (`<pre>${html`…`}</pre>`, or a row of an `each()` there). The build cannot
   see your CSS or your code: text styled `white-space: pre`, read with `textContent`, or in a template
   built elsewhere and placed in a `<pre>` (`const row = html`…`;` then `<pre>${row}</pre>`), has its
   whitespace collapsed too. **A page (`.html`) is copied as it is**, its scripts and styles included.
   `-s` writes source maps for the `.js` files too.
2. **Checks that each `.js` file parses**, an `.mjs` as a module. One that does not is not written, and the build
   exits non-zero.
   The script of a page is not checked.
3. **Names each `opt()` in a call written `eval(…)`**, which is [deprecated](#opt-deprecated), and leaves
   it as it is.

Without `-m` every byte is copied as it is. The build does not change when anything re-renders.
(Builds made by earlier releases also isolated slots; what that means for an upgrade is in the
[changelog](../CHANGELOG.md).)

## When a Template Is Too Expensive to Re-run

A component's `template()` re-runs when any state it read changes. In most apps that is cheap. Where
it is not:

1. **Split it into components.** Each re-renders on its own state and props.
2. **For a big template you do not want to split, put the expensive or the fast-changing part in a
   `contain()`**, which re-runs apart from the rest:

   ```javascript
   ${contain(() => html`<ul>${each(this.state.items, i => html`<li>${i.name}</li>`, i => i.id)}</ul>`)}
   ```

   Keep the `html` wrapper inside: a list directly in `contain()` is rebuilt whole on every change.
   Two things differ inside it: a name captured outside can be old ([below](#captured-names)), and an
   error thrown there does not reach `renderError()` - the boundary keeps its last content and the
   error is logged.

## CLI Options

| Option | Short | Description |
|--------|-------|-------------|
| `--input` | `-i` | Input directory (required) |
| `--output` | `-o` | Output directory (required for build) |
| `--minify` | `-m` | Minify ([what](#what-the-build-does)) |
| `--sourcemap` | `-s` | Generate source maps (implies --minify) |
| `--lint-only` | `-l` | Check for issues without transforming |
| `--strict`, `--wrapped-only` | | Accepted and change nothing |
| `--templates-only` | | Run only the template binding lint (implies --lint-only) |
| `--disable` | | Skip checks by id, e.g. `--disable t1-handler` |
| `--fail-on` | | Let a finding of these checks fail the lint, warnings too, e.g. `--fail-on c1-capture` |
| `--include-tests` | | Template-lint `tests/` trees too (skipped by default) |
| `--verbose` | `-v` | Show detailed processing info, and `info` findings |
| `--dry-run` | | Preview without writing files |
| `--help` | `-h` | Show help message |

## Linting

```bash
node vdx/tools/optimize.js -i ./app -l
```

Exit codes: `0` when there are no errors, `2` when there are, `1` when there was no JavaScript file to
check. Warnings and `info` findings do not affect the exit code; `info` is shown with `--verbose`. To let
the findings of one check fail your CI whatever their level, name it: `--fail-on c1-capture`.

### Captured Names

`c1-capture`: state copied into a name outside a hand-written `contain()` and used inside it. The
boundary re-runs without the template, so the copy can be old there:

```javascript
const { count } = this.state;
// error - copied outside, used inside
${contain(() => html`<p>${count}</p>`)}
// correct - read it inside
${contain(() => html`<p>${this.state.count}</p>`)}
```

**What it says.** An error says the pattern is there, not that the text will go stale. Reading the
state inside the `contain()` is always a safe fix; so is a getter, for a computed value.

| Inside the `contain()` | |
|---|---|
| the plain mistake: a `const` that is a value of `this.state` or a store, or is destructured out of one (`const n = this.state.n`, `const { n } = this.state`), shown or computed with | **error** |
| the same, where the `contain()` also reads that state itself (one key of `this.state`, one store) | warning |
| anything more than that: a value computed from state (`this.state.n * 2`, a ternary, a template string), one reached through another copy (`this.state.rows[i]`), a `let`, a name that a function or class has too | warning |
| what a call or a tag returned (`pick(this.state.n)`, `items.filter(…)`, `` format`${this.state.n}` ``) | warning |
| a member of the name (`user.name`: an edit shows, another user does not), or the name handed to a call, a tag, a handler or a component's prop (`each(items, …)`) | warning |
| a name bound more than once in that `template()`, or made from another such name | warning |
| the item or index of an `each()` or `memoEach()` row, in a `contain()` inside that row: a row replaced under its key keeps the old one | warning |
| the whole of `this.state` or of a store (`cart`, then `cart.count`), a name that is called, a function that reads state when it is called, a `contain()` in an attribute or where the framework shows nothing (after a stray `<`) | nothing |

**Not seen**, so silence proves nothing: a name from `this.props` or a getter; a read behind a local
function (`contain(draw)`, `contain(() => draw())`); a name declared further down than the
`contain(`; `contain` under another name; a copy made by
`({ n } = this.state)`, by a default (`{ n = this.state.n } = this.props`) or by `for (… of …)`; a
factory store's own field named `state`; anything outside `template()`.

**What counts as a bug in this check:** a crash, or an error on something that is not a copy of state
taken outside. An error on a copy that happens to keep up (two `when()` branches on the same condition,
a row key that holds the name) is the rule working: follow it, or say it is meant with
`vdx-lint-disable-next-line c1-capture` on the line above the `contain(`. A spelling it misses goes on
the list above; it is not a bug.

In an ordinary slot, a `when()` or an `each()` callback a captured name is correct. A `memoEach()` row
keeps the names it captured until it renders again ([templates.md](templates.md#important-reactive-access-inside-contain)),
and the deprecated [`opt()`](templates.md#opt---automatic-fine-grained-reactivity) puts slots in a `contain()`.

### Class Components

`c2-internal-name`, a warning: a name the framework keeps on a component element
(`tools/internal-names.js`: `_isMounted`, `_ready`, `_cleanups`, ...) used as a `static props` key, an
options-format `props:` key, a class field, or written as `this.<name> =` (or `+=`, `??=`, ...) anywhere
in a component class's body. The framework's value and yours overwrite each other. The framework does
not check this at runtime; the build's lint is the only place it is reported. A component class is one
whose `extends` chain reaches `Component` in the same file, as for the checks below. Not seen: a write
through another name (`const el = this; el._ready = 1`), a computed key, and a class from another file.

Two more checks, both errors:
- a class field that shadows a declared prop (or `children`/`slots`/`style`) - put the default
  in `static props`;
- **a constructor write to a `linked()` key** - the marker is installed when the constructor
  returns, so the write replaces it and the field is plain state. It finds a write to a key the
  constructor's `this.state = { ... }` literal declares with `linked(`, in the constructor body
  or in a method of the class (or its same-file parent chain) the constructor calls as
  `this.m(...)`. A write or call inside a callback the constructor creates (an arrow or a
  `function` it passes on, or a method of an object literal) runs later and is not reported.
  The class may be named or written inline (`defineComponent('tag', class extends Component
  {...})`), and the state may be a class field (`state = { ... }`). Not seen: deeper calls,
  writes made through another module, a write inside a callback that runs synchronously
  (`items.forEach(...)`), a write through an alias (`const s = this.state; s.value = 1`), a
  compound write (`this.state.value += 1`), and code written without semicolons.

`c3-linked-marker`, a warning: a `linked()` or `debounced()` marker where it is not installed. It is
installed only as a top-level key of a component's initial state (`this.state = { ... }` in the
constructor, a `state = { ... }` class field, or what an options-format `data()` returns); anywhere
else it renders as `[object Object]`. Reported: a marker as a property value nested in that state
(`{ form: { q: linked(...) } }`), a marker as a property value in a `createStore({ ... })` argument,
and `this.state.<key> = linked(...)` in a component class outside the constructor and the methods it
calls (`mounted()`, a handler, or a callback the constructor hands on). A warning because its
positions are textual; `--fail-on c3-linked-marker` makes it fail the run, and
`// vdx-lint-disable-next-line c3-linked-marker` silences one. The standalone forms are not reported:
`const m = linked(...)` and `this._x = debounced(...)` in `mounted()`. Not seen: a marker made in a
helper function, a marker held in a variable and placed somewhere it is not installed, a method found
only by a deeper call, and another module. Like the check above, it finds methods that start a line.

### Template Binding Lint

TypeScript (with class components) checks every `${...}` interpolation, but the
template HTML itself is an opaque string to it. The template lint covers the
string-form bindings TS cannot reach. It runs with
`--lint-only`, or by itself:

```bash
node vdx/tools/optimize.js -i ./app --templates-only
# or standalone (several directories or files; .html pages get t17 only):
node vdx/tools/template-lint.js ./app ./index.html
```

In this repo the standing command is `node tools/template-lint.js lib ui site examples index.html`: the
landing page at the root is in no directory it scans.

Checks (design spec: `docs/proposals/template-lint-spec.md`). Severities:
**error** fails the run, **warn** is printed and **info** is shown with `--verbose` (always by the
standalone CLI), and neither fails the run unless `--fail-on` names the check:

- **t0-scan** (error) — the file could not be tokenized, so nothing in it was
  checked. The message names the line. The optimizer and the bundler refuse the
  same files.
- **t1-handler** (error) — `on-*="name"` string handlers must name a callable
  member of the enclosing component: a method, a class field / `this.x =`
  assignment, a declared prop (props may hold functions), or a framework/native
  element method. Computed getters and lifecycle hooks get dedicated error
  messages since the runtime silently binds nothing for them.
- **t2-xmodel** (error) — the root key of `x-model="a.b.c"` must be a declared
  state key. Bails whenever state isn't statically knowable (dynamic
  `this.state[key] =` anywhere, non-literal state initialization).
- **t3-refs** (warn/info) — `this.refs.X` read with no `ref="X"` in any of the
  component's templates → warn; a declared ref never read → info. Bails on
  computed access (`this.refs[expr]`) or `this.refs` handed off wholesale.
- **t4-modifiers** (error) — contradictory modifier combinations
  (`-passive` with `-prevent`). Applies to every template, even detached ones.
- **t5-props** (warn) — attributes on a registered component tag must map to a
  declared prop - its own spelling, or kebab-case `max-count` → `maxCount`, nothing else - or be a
  global HTML attribute in its HTML spelling (`tabindex`, not `tabIndex`) / `data-*` / `aria-*`.
  The smushed-lowercase `maxcount` binds nothing since 1.4, nor does `iconPos` for a prop declared
  `iconpos`; the finding says what to write. For an `on…`/`json…` prop, or one starting with a
  capital, it suggests the declared spelling only (`on-retry` would bind an event). Components
  declaring zero props are skipped. `t17-page-props` is the same check on a static page.
- **t6-events** (info) — only for components documented with JSDoc `@fires`:
  binding `on-<custom-event>` not in `@fires` ∪ `CustomEvent('...')` literals
  ∪ native events. No JSDoc → no output.
- **t6-prop-docs** (warn) — JSDoc `@prop` names that don't match any declared
  prop (doc drift).
- **t7-binding** (error) — Lit-style binding syntax, which VDX does not
  support: `?attr="${x}"`, `@event="${fn}"`, `.prop="${x}"`. VDX keeps the
  prefix in the attribute name, so `?disabled` reaches
  `setAttribute('?disabled', …)` and the DOM throws at render. Use
  `attr="${x}"` (booleans set/removed by value), `on-event="handler"`, and
  plain attribute binding instead. Applies to every element.
- **t8-list-control** (error/warn) — what a content slot returns html`` through.
  A raw `.map()` builds no keyed placeholders, and the runtime throws: an error where that call is
  the whole slot or a whole branch of it, a warning where it is only part of one. Use `each(items, item => html\`…\`)`. An inline ternary or `||` (warn) renders
  correctly but re-runs the whole template; `&&` (warn) also prints its left side
  when that is `0` or `NaN`. Use `when(cond, () => html\`…\`[, () => html\`…\`])`
  ([performance.md](performance.md#inline-ternaries)).
- **t9-list-item** (error) — an `each()` / `memoEach()` item template that
  returns `contain()` or `memoEach()` directly, or a bare string. Those
  directives keep their state on the slot they occupy and a list item root is
  not a slot; a string has no compiled template. Both throw at render. Wrap the item: `item => html\`<li>${contain(…)}</li>\``,
  and read nothing of the row inside that `contain()` ([Captured Names](#captured-names)).
  `when()` as a whole item is fine — `each()` resolves it to the branch
  template.
- **t10-inline-events** (error) — inline DOM handler attributes (`onclick=`,
  `oninput=`, …). VDX routes every handler through `on-*`. Both the dynamic
  `onclick="${this.fn}"` form and the static `onclick="fn()"` form are refused
  at render by the shared `isRefusedAttr` security rule (console warning,
  handler never binds). Lint is what reports it at the source line, before
  anything renders.
- **t11-attr-stringify** (warn) — `JSON.stringify()` bound to a component
  **prop**. VDX passes objects and arrays through as real values, so
  stringifying forces the receiver to parse them back and defeats
  reference-based change detection. Only props are flagged (the parser marks
  those `custom-element-attr`): on a native element an attribute *is* a string,
  so `title="${JSON.stringify(x)}"` is correct. `data-*` / `json-*` stay string
  payloads by design even on a component.
- **t12-manual-bind** (warn) — `this.method.bind(this)` inside a component,
  where `method` is a harvested **method**. Methods (class prototype methods
  included) are already bound onto the element, and the copy is a *different*
  function from `this.method`, so anything matching on identity —
  `removeEventListener`, a handler-equality check — has to hold on to the copy.
  Pass `this.method` directly. A function-valued class *field* is not
  auto-bound, so binding one is legitimate and is not flagged.
- **t15-attr-slot** (error) — a `${}` after a bare attribute (`<input disabled ${x}>`) or where an
  attribute name goes (`<div ${x}>`). The template throws when it renders. Reported at the template's
  first line, with the tag and attribute.
- **t16-native-case** (error) — a capital letter in an attribute name on a native HTML element
  (`<div tabIndex>`, `<label htmlFor>`, `<div ariaLabel>`, also `<input maxLength=5>`, which HTML
  itself accepts). A native element takes the platform's spelling and the runtime converts nothing;
  the message gives it (`class`, `for`, `aria-label`, `data-foo-bar`, otherwise the lowercased name).
  SVG and MathML are not judged, inside an `<svg>`/`<math>` or as a template's root SVG-only tag;
  `<foreignObject>`'s content is HTML again.
- **t17-page-props** (warn) — t5 for a static `.html` page. A page's attributes reach a component
  through HTML, which lowercases them, so on a page a prop is its kebab form (`active-file`) or its
  exact declared name when that is all-lowercase (`iconpos`); anything else on a registered tag is
  reported, with the spelling to write (`activeFile` there is `activefile`, which is no prop). It
  reads the source, before the browser lowercases anything. Limits: it judges only tags this lint
  registers from the `.js` it was given - not a docs example's tag, a vendored or third-party
  component, or one defined in the page's own `<script>`. Standalone CLI only: `optimize.js --lint-only`
  reads no pages.

Template HTML is parsed with the framework's own parser (`htmlParse`), so event
name and modifier parsing (`on-status-change-prevent` → event `status-change` +
`prevent`) cannot diverge from runtime behavior.

The lint never guesses: components whose shape isn't statically knowable
(spread into `methods`, inheritance chains that leave the analyzed file set,
dynamic member names) are skipped entirely, as are templates rendered in
another component's context (e.g. `render-item=${(item) => html\`...\`}`
factories) and `tests/` trees (deliberate error cases; use `--include-tests`
to check them). Imports are followed for `defineComponent('tag', Imported)`
and for superclass chains across files.

`--emit-registry registry.json` writes the component registry (tag → props,
methods, getters, state keys, `@fires`/CustomEvent names) as JSON — the
groundwork for future editor tooling.

Suppress a finding of this lint, or of `c1-capture`, with a comment on the line above it, naming the
check id (or bare, to suppress all checks but `t0-scan`, which is about the whole file). It is a
JavaScript comment. An HTML comment suppresses nothing. Where the markup can start on the line of the
`html``, put the comment above the template:

```javascript
// vdx-lint-disable-next-line t1-handler
return html`<button on-click="attachedAtRuntime">OK</button>`;
```

Further down in a template's text the comment goes in a `${}`. That `${}` is a slot: it shows nothing, but
between a component's tags it is **one more child** (`this.props.children.length` counts it). Where a
component counts or indexes its children, use the form above, or move that element into a template of
its own. It is content, so it cannot go inside a tag: there it is a `${}` in an attribute's place, and the
template throws (`t15-attr-slot`). Put it above the tag, with the attribute on the tag's first line, or
above the template.

```javascript
html`<div>
    ${/* vdx-lint-disable-next-line t1-handler */ ''}
    <button on-click="attachedAtRuntime">OK</button></div>`
```

Fixture suite: `node tools/scripts/test-template-lint.mjs`.

## Build Commands

```bash
node vdx/tools/optimize.js -i ./app -o ./dist -m -s
```

Exclude directories to copy them as they are: `-x vendor,tests`.

## `opt()` (Deprecated)

Still working in all of 1.x, with no build-time replacement: use components or `contain()` instead.
`eval(opt(fn))` puts the `${}` of one template in `contain()` at runtime and needs `'unsafe-eval'`.
The build leaves it as it is and names the file and the line of every call written `eval(…)`. A codemod takes it out of your source:

```bash
node vdx/tools/scripts/remove-opt.mjs [--dry-run] ./app
```

It rewrites the documented form, `eval(opt(fn))` as a whole value after `=` or a key's `:`, with `fn`
written in place as `function() { … }` or `() => …`. Any other call written `eval(…)` with an `opt()` in it is listed and left to you; `(eval)(opt(…))` is not seen. It reads
`.js` and `.mjs` files, not pages, and follows no link. The template is then an ordinary one: state re-runs all of it.
What `opt()` does, and its limits: [templates.md](templates.md#opt---automatic-fine-grained-reactivity).

## Workflow Recommendations

### Development

1. Write code normally with `this.state.x` in templates
2. Run linting periodically: `node vdx/tools/optimize.js -i ./app -l`
3. Fix the errors as they arise

### Pre-Commit

Add to your pre-commit hook:

```bash
node vdx/tools/optimize.js -i ./app -l || exit 1
```

### CI/CD

```yaml
# In your CI config
- run: node vdx/tools/optimize.js -i ./app -l
- run: node vdx/tools/optimize.js -i ./app -o ./dist -m -s
```

## Source Maps

When using `--sourcemap`:

1. Source maps are generated alongside minified files (`.js.map`)
2. The source is embedded in `sourcesContent`
3. Identifier names are tracked in the `names` array for debugger support
4. Debuggers can map minified code back to original source

**Validation:** Use the included validation tool to check source maps:

```bash
node tests/e2e/validate-sourcemaps.js                    # Validate all dist/ files
node tests/e2e/validate-sourcemaps.js --verbose file.js  # Detailed validation
```

**To use source maps in the browser:**
- Chrome/Firefox DevTools automatically load `.map` files
- Enable "Enable JavaScript source maps" in DevTools settings

### Source Map Trade-offs

When `--sourcemap` is enabled:

- JavaScript code and `html`` templates are minified as without it
- CSS in `styles:` blocks is left as written; without `--sourcemap` it loses its comments and excess whitespace
- Source maps point to original source positions, to the line inside a template
- An `a.js.map` in the input is not copied over the map the build writes for `a.js`. A file the build leaves byte
  for byte (a bundle that was minified before) keeps the map it came with

## Troubleshooting

### "file(s) refused, nothing written for them"

The optimizer refuses a file it cannot read rather than guess at it. If the file runs in a browser,
exclude it with `--exclude` and report it.

**"is not UTF-8 text"**: a `.js`, `.mjs`, `.css` or `.html` file in another encoding. A browser reads every
module as UTF-8, so its accented letters are wrong there too. Convert it; the message has the command for
a Windows "ANSI" file, `iconv -f WINDOWS-1252 -t UTF-8`. If it is another encoding, name that one.

### CSP "unsafe-eval" Required

If using runtime `eval(opt())`, you need:

```html
<meta http-equiv="Content-Security-Policy" content="script-src 'self' 'unsafe-eval'">
```

The built copy needs it too. To avoid it, [drop `opt()`](#opt-deprecated).

## Framework Internals

These notes are for framework development and maintenance.

### Bundler Implementation Notes

**Source Map Line Counts Must Match Output:**
Any transformation that changes line counts must happen BEFORE position tracking:
```javascript
// ✅ Safe - removes trailing whitespace, preserves line count
code = code.replace(/^[ \t]+$/gm, '');

// ❌ Unsafe before source map generation - changes line count
code = code.replace(/\n{3,}/g, '\n\n');
```

**Arrow Function End Detection:**
Arrow functions with implicit returns spanning multiple lines need special handling:
```javascript
const foo = x =>
  x + 1;  // Don't stop parsing here!
```
Track `sawArrow` state and look for proper terminators (`;`, `}`), not newlines.

**Re-Export Chain Resolution:**
When file A re-exports from B which re-exports from C, trace the chain to find the actual binding:
```javascript
// framework.js: export { h } from './preact/index.js'
// preact/index.js: export { createElement as h }
// Actual binding is: createElement
```

**Import Alias Generation:**
When stripping imports during bundling, generate alias declarations:
```javascript
// Original: import { render as preactRender } from './render.js';
// Bundle needs: const preactRender = render;
```

**One tokenizer:**
`tools/js-tokens.js` decides what is a regex, a string, a template or code for the lint, the optimizer
and both minifiers. Its header lists the known limits.

### Template Compiler Internals

**Custom Elements Cannot Be Static:**
Custom elements must NEVER be marked as fully static, even with no slots or events. They use special `_vdxChildren` property for children handling that requires dynamic rendering.

**Elements with Events Cannot Be Static:**
Any event binding (including method-based handlers) prevents static marking. Check for `eventDef.slot`, `eventDef.xModel`, AND `eventDef.method`.

**Template Literal Array Reference Identity:**
Each call site of a tagged template literal produces the SAME array reference every call. This enables O(1) cache lookup using the array itself as the WeakMap key.

**HTML Entity Decoding Must Precede URL Sanitization:**
Malicious URLs can hide schemes with entities: `javascript&#58;alert(1)`. Decode entities during parsing, then sanitize URLs.

**Boolean Attributes Have Complex Rules:**
- `undefined`/`null`/`false` → Remove attribute
- `true` → Set to `true`
- String `"false"` → Coerces to `true` (non-empty string!)
- Number `0` → `false`

### Component System Internals

**Synchronous Renders in Effects Prevent Infinite Loops:**
Async renders (`queueMicrotask`) from reactive effects can cause infinite loops. Keep renders synchronous within the effect context.

**Property Name Collisions:**
Before adding internal properties, check for existing usage:
- `_vdxChildren` is used for props.children
- `_vdxDomChildren` is for parent-child component tracking

**Parent-Child Component Tracking Pattern:**
Track hierarchy in `connectedCallback`, clean up in `disconnectedCallback`:
```javascript
let parent = this.parentElement;
while (parent) {
    if (parent._isVdxComponent) {
        this._vdxParent = parent;
        parent._vdxDomChildren ??= new Set();
        parent._vdxDomChildren.add(this);
        break;
    }
    parent = parent.parentElement;
}
```

## See Also

- [docs/performance.md](performance.md) - Runtime performance patterns (virtual scroll, memoEach invalidation, high-frequency state)
- [docs/reactivity.md](reactivity.md) - Reactive state patterns
- [docs/templates.md](templates.md) - Template syntax and helpers
- [docs/bundles.md](bundles.md) - Pre-bundled framework files
