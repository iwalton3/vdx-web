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

1. **Minifies** JavaScript, CSS and HTML (`-m`), with source maps (`-s`).
2. **Strips `eval(opt())`**, so the output needs no `'unsafe-eval'`.
3. **Checks that the JavaScript parses**: every `.js` file, and each page script it changed. It exits
   non-zero if one does not.

Without `-m`, every byte that is not an `eval(opt())` is copied as it is. The build does not change
when anything re-renders, with one exception: a template wrapped in the deprecated `eval(opt())` is an
ordinary template in the build ([templates.md](templates.md#opt---automatic-fine-grained-reactivity)).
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
   Two things differ inside it: a name captured outside freezes ([below](#captured-names)), and an
   error thrown there does not reach `renderError()` - the boundary keeps its last content and the
   error is logged.

## CLI Options

| Option | Short | Description |
|--------|-------|-------------|
| `--input` | `-i` | Input directory (required) |
| `--output` | `-o` | Output directory (required for build) |
| `--minify` | `-m` | Minify JavaScript output |
| `--sourcemap` | `-s` | Generate source maps (implies --minify) |
| `--lint-only` | `-l` | Check for issues without transforming |
| `--strict`, `--wrapped-only` | | Accepted and change nothing |
| `--templates-only` | | Run only the template binding lint (implies --lint-only) |
| `--disable` | | Skip template-lint checks by id, e.g. `--disable t1-handler` |
| `--include-tests` | | Template-lint `tests/` trees too (skipped by default) |
| `--verbose` | `-v` | Show detailed processing info, and `info` findings |
| `--dry-run` | | Preview without writing files |
| `--help` | `-h` | Show help message |

## Linting

```bash
node vdx/tools/optimize.js -i ./app -l
```

Exit codes: `0` when there are no errors, `2` when there are, `1` when there was no JavaScript file to
check. Warnings and `info` findings never affect the exit code; `info` is shown with `--verbose`.

### Captured Names

A name `template()` takes from state and a hand-written `contain()` reads is an **error**. The boundary
re-runs without the template, so the name freezes there:

```javascript
const { count } = this.state;
// error - this will never update
${contain(() => html`<p>${count}</p>`)}
// correct - read it inside
${contain(() => html`<p>${this.state.count}</p>`)}
```

A value computed from state is the same case: compute it inside the `contain()`, or make it a getter.
So is an object: `const user = this.state.user` and `${user.name}` inside shows an edit of the name,
but not another user.

It is only a **warning** when the lint cannot be sure, because it does not resolve scopes: the name is
bound or written more than once in that `template()` (a callback parameter of the same name, say), or
the state is read in a function or handed over whole (`pick(this.state)`). Not reported: the whole of
`this.state` or of a store, which is read where it is used (`const cart = this.stores.cart`, then
`${cart.count}`), and a name that is called. Not seen: a name read from `this.props` or a getter, and
captures outside `template()`.

Anywhere else a captured name is correct, except under the deprecated
[`opt()`](templates.md#opt---automatic-fine-grained-reactivity).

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
  not a slot; a string has no compiled template. Both throw at render. Wrap the item: `item => html\`<li>${contain(…)}</li>\``.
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

Suppress a finding of this lint with a comment on the line above it, naming the
check id (or bare, to suppress all checks but `t0-scan`, which is about the whole file):

```html
<!-- vdx-lint-disable-next-line t1-handler -->
<button on-click="attachedAtRuntime">OK</button>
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
The build strips it, and the built template is then an ordinary one. What it does, its limits, and how
built and unbuilt can differ: [templates.md](templates.md#opt---automatic-fine-grained-reactivity).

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
2. The source is embedded in `sourcesContent`, as it is once `eval(opt())` is stripped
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

To avoid this, drop `opt()`, or ship the built copy, which has no `eval()`.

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
