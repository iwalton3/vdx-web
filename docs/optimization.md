# Optimization & Linting Guide

This guide covers the build-time optimizer, the lints it runs, and production builds.

## Quick Reference

```bash
# Lint (CI: exit code 2 on an error)
node vdx/tools/optimize.js -i ./app -l

# Build with optimization
node vdx/tools/optimize.js -i ./app -o ./dist

# Build with minification + source maps
node vdx/tools/optimize.js -i ./app -o ./dist -m -s
```

## What the Optimizer Is For

A component's `template()` re-runs when any state it read changes. In most apps that is cheap, and
where it is not, splitting the template into components isolates each part for free: a component
re-renders on its own state and props.

`contain()` and the optimizer are for the other case: one big template that is too expensive to
re-run and that you do not want to refactor. Try these first, in this order:

1. **Split it into components.**
2. **Put the expensive part in a `contain()` by hand**, so the rest of the template can re-run
   without it:

   ```javascript
   ${contain(() => html`<ul>${each(this.state.items, i => html`<li>${i.name}</li>`, i => i.id)}</ul>`)}
   ```

   Keep the `html` wrapper inside: a list directly in `contain()` is rebuilt whole on every change.
3. **Run the optimizer**, which isolates slots without any change to your source.

### What It Does

1. **Isolates slots.** A `${}` that reads `this.state`, `this.stores` or `this.props` directly, or a
   member of a local that holds one (`const cart = this.stores.cart` ... `${cart.count}`), no longer
   re-runs the template when that state changes: only the slot is evaluated again.
2. **Strips `eval(opt())`** wrappers, which become redundant.
3. **Optionally minifies**, with source maps.

It only inserts the wrappers. Nothing in your code is renamed, moved or removed:

```javascript
// Source
template() {
    const { label } = this.state;
    return html`<div title="${label}">${this.state.count}</div>`;
}

// Built
template() {
    const { label } = this.state;
    return html`<div title="${label}">${html.live(() => (this.state.count))}</div>`;
}
```

In the output, `html.live(() => ...)` marks a slot the build has isolated; it is internal, so write
`contain()` in your own code. The output needs a framework build that has it: copy the tools and the
framework from the same release.

State read in the template body, such as `label` above, still re-runs the template. That is correct,
only coarse; to isolate it, read `this.state.label` in the slot. Slots that are a whole `when()`,
`each()`, `memoEach()`, `contain()` or `raw()`, and event handlers, are left as written; the slots
inside their templates are isolated like any other.

### Where a Build Can Differ From Its Source

An isolated slot is evaluated less often than the template was, and apart from it. Four things follow:

- **Non-reactive values are refreshed less.** `untracked()` data, `Date.now()` or a module variable
  elsewhere in the template was refreshed whenever any state re-ran the template. It no longer is when
  that state is read only in isolated slots. The same holds beside any `contain()`.
- **An error thrown in an isolated slot does not reach `renderError()`.** The slot keeps its last value
  (or stays empty), the error is logged, and the slot recovers when its state does. The same holds in
  any `contain()`.
- **A `let` reassigned after the template literal** is read with its later value.
- **A `memoEach()` row that reads state or a prop in a slot updates in the build.** In the source the
  row keeps its text until its key or memo changes.

## CLI Options

| Option | Short | Description |
|--------|-------|-------------|
| `--input` | `-i` | Input directory (required) |
| `--output` | `-o` | Output directory (required for build) |
| `--minify` | `-m` | Minify JavaScript output |
| `--sourcemap` | `-s` | Generate source maps (implies --minify) |
| `--wrapped-only` | | Only optimize `eval(opt())` wrapped templates |
| `--lint-only` | `-l` | Check for issues without transforming |
| `--strict` | | Accepted and changes nothing: `--lint-only` runs every check |
| `--templates-only` | | Run only the template binding lint (implies --lint-only) |
| `--disable` | | Skip template-lint checks by id, e.g. `--disable t1-handler` |
| `--include-tests` | | Template-lint `tests/` trees too (skipped by default) |
| `--verbose` | `-v` | Show detailed processing info, and the lint's advice |
| `--dry-run` | | Preview without writing files |
| `--help` | `-h` | Show help message |

## Linting

```bash
node vdx/tools/optimize.js -i ./app -l
```

Exit codes: `0` when there are no errors, `2` when there are. Warnings and advice never affect the
exit code; advice is shown with `--verbose`.

### Captured Names

A name captured outside a hand-written `contain()` is an **error**. The boundary re-runs without the
template, so the name freezes there, in the source and in the build:

```javascript
const { count } = this.state;
// error - this will never update
${contain(() => html`<p>${count}</p>`)}
// correct - read it inside
${contain(() => html`<p>${this.state.count}</p>`)}
```

A value computed from state is the same case: compute it inside the `contain()`, or make it a getter.
The lint looks at the first `template()` in a file.

A name captured in the template body and read in an ordinary slot, or in a `when()` or `each()`
callback, is correct. With `--verbose` the lint mentions the ordinary slots as advice: the template
re-runs when that state changes, and reading the state in the slot isolates it.

### Class Components

Two checks, both errors:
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

### Template Binding Lint

TypeScript (with class components) checks every `${...}` interpolation, but the
template HTML itself is an opaque string to it. The template lint covers the
string-form bindings TS cannot reach. It runs with
`--lint-only`, or by itself:

```bash
node vdx/tools/optimize.js -i ./app --templates-only
# or standalone (multiple directories allowed):
node vdx/tools/template-lint.js ./app
```

Checks (design spec: `docs/proposals/template-lint-spec.md`). Severities:
**error** fails the run, **warn** is printed but never affects exit codes,
**info** is shown only with `--verbose` (always shown by the standalone CLI):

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
  declared prop (kebab-case `max-count` → `maxCount`, legacy smushed
  `maxcount` too) or be a global HTML attribute / `data-*` / `aria-*`.
  Components declaring zero props are skipped.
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
  A raw `.map()` (error) builds no keyed placeholders, and the runtime throws:
  use `each(items, item => html\`…\`)`. An inline ternary or `||` (warn) renders
  correctly but re-runs the whole template; `&&` (warn) also prints its left side
  when that is `0` or `NaN`. Use `when(cond, () => html\`…\`[, () => html\`…\`])`
  ([performance.md](performance.md#inline-ternaries)).
- **t9-list-item** (error) — an `each()` / `memoEach()` item template that
  returns `contain()` or `memoEach()` directly, or a bare string. Those
  directives keep their state on the slot they occupy and a list item root is
  not a slot (`toKeyedChild` throws); a string has no compiled template and
  renders nothing. Wrap the item: `item => html\`<li>${contain(…)}</li>\``.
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

Suppress a finding with a comment on the line above it, naming the check id
(or bare, to suppress all checks):

```html
<!-- vdx-lint-disable-next-line t1-handler -->
<button on-click="attachedAtRuntime">OK</button>
```

Fixture suite: `node tools/scripts/test-template-lint.mjs`.

## Build Commands

### Development Build

Optimize without minification:

```bash
node vdx/tools/optimize.js -i ./app -o ./dist
```

### Production Build

Optimize with minification and source maps:

```bash
node vdx/tools/optimize.js -i ./app -o ./dist -m -s
```

### Wrapped-Only Mode

Only optimize templates explicitly wrapped in `eval(opt())`:

```bash
node vdx/tools/optimize.js -i ./app -o ./dist --wrapped-only
```

Use this when migrating incrementally or when some templates shouldn't be optimized.

## Runtime vs Build-Time Optimization

### Runtime (`eval(opt())`)

**Deprecated** (still working in all of 1.x): use the build-time optimizer above. For development without a build step:

```javascript
import { opt } from './vdx/lib/opt.js';

// Legacy options format:
template: eval(opt(() => html`<div>${this.state.count}</div>`))

// Class components: assign to the PROTOTYPE after the class declaration.
// A `template = eval(opt(...))` class FIELD will silently not render:
// the framework harvests template() from the prototype at registration
// time, and instance fields don't exist until construction.
MyComponent.prototype.template = eval(opt(function() {
    return html`<div>${this.state.count}</div>`;
}));
```

**Requires:** `'unsafe-eval'` in Content-Security-Policy

### Build-Time (Recommended)

Run the optimizer as a build step:

```bash
node vdx/tools/optimize.js -i ./src -o ./dist -m -s
```

**Benefits:**
- No `'unsafe-eval'` CSP requirement
- Smaller bundle (no runtime optimizer)
- Better error detection at build time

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
2. Original source is embedded in `sourcesContent`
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

- JavaScript code is fully minified
- Whitespace in `html`` templates is collapsed (multiple spaces/newlines → single space)
- CSS in `styles:` blocks remains readable (full CSS minification skipped)
- Source maps accurately point to original source positions

Without `--sourcemap`, all content (JS, CSS, HTML templates) is fully minified for smallest size.

## Troubleshooting

### "could not be tokenized, nothing written"

The optimizer refuses a file it cannot read rather than guess at it. If the file runs in a browser,
exclude it with `--exclude` and report it.

### CSP "unsafe-eval" Required

If using runtime `eval(opt())`, you need:

```html
<meta http-equiv="Content-Security-Policy" content="script-src 'self' 'unsafe-eval'">
```

To avoid this, use build-time optimization instead.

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
