# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

**VDX - Vanilla Developer Experience** consists of:
- **vdx-web**: Core framework (in `lib/`) - Zero-dependency reactive web framework
- **vdx-ui**: Component library (in `ui/`) - Professional UI components (cl-* prefix)

The framework requires **no build step** - it runs directly in the browser using ES6 modules.

## Quick Start

```bash
python3 tools/test-server.py
# Open http://localhost:9000/
```

## Running Tests

Both test suites require the test server running first.

```bash
# Framework unit tests (~620 tests)
cd tests/e2e && node run-framework-tests.js
# Or open http://localhost:9000/tests/framework/

# Component library E2E tests (~260 tests)
# PREFER --only-errors: it runs the files in parallel (~10x faster) and only
# prints output from failing tests. Use the bare command only when you need the
# full passing-test output for debugging.
cd tests/e2e && node test-runner.js --only-errors

# Full output (slower, sequential)
node test-runner.js

# Template lint - banned patterns (no server needed)
node tools/template-lint.js lib ui site examples
node tools/scripts/test-template-lint.mjs   # its own fixture suite

# Bundler scans code, not prose - a JSDoc @example import must not become a
# dependency edge (it reorders the bundle), and a real one still must
node tools/scripts/test-bundler-scan.mjs

# computed() flag machine - every cell, in node, no server (~0.1s)
node tests/node/computed-cells.mjs

# lib/componentlib.d.ts types each cl-* prop under its declared name (renderItem, not renderitem).
# No server; run-framework-tests.js runs it after internal-names
node tests/node/dts-props.mjs

# computed()/createEffect on 2000 random graphs, hashes pinned - node, no server (~0.3s).
# A change on purpose re-pins both with the reason in the commit. run-framework-tests.js
# runs it after internal-names
node tests/node/computed-identity.mjs

# reactivity.js alone (not a supported entry; the node probes load it): a loop still ends in one
# stop, on a timer - node, no server
node tests/node/reactivity-alone.mjs

# dist/ parses and is fresh - in node, no server. run-framework-tests.js runs
# this first; the suite itself also renders through the real bundle
node tests/node/dist-check.mjs

# Size/component-count figures in index.html, site/, README.md, docs/ must be
# wrapped in <span data-measure="key"> and match dist/ and ui/ (10%). No server.
# run-framework-tests.js runs this (and its --self-test) after dist-check
node tests/node/site-numbers.mjs

# INTERNAL_NAMES (tools/internal-names.js: the `_` names the framework keeps on an
# element, which the build's lint c2-internal-name warns on) matches the code. No
# server; run-framework-tests.js runs it after site-numbers
node tests/node/internal-names.mjs

# Attribute contract matrix - the cross product, in a browser
cd tests/e2e && node run-attr-matrix.js

# Trusted-input suite (real clicks/keys/IME via CDP), no server. Rows tagged
# known-fail are the refusal shapes 1.x does not reconcile; --strip-recipes
# must turn every recipe row red. --tree <dir> runs another checkout
node tests/e2e/run-trusted.mjs

# Keyed moves have two paths: the bundled Chrome 121 has no Element.moveBefore,
# so run the suites once more on a browser that has it (Chrome 133+)
VDX_BROWSER=/usr/bin/google-chrome node tests/e2e/run-framework-tests.js

# One framework test file, no server, against any tree (red-first on main)
node tests/e2e/run-framework-file.mjs [tree] tests/framework/x.test.js

# Entity table - node, no server
node tests/node/entities.mjs

# The tools, no server. run-framework-tests.js runs these, and test-template-lint and
# test-bundler-scan above, after computed-identity
node tools/scripts/test-js-tokens.mjs       # the tokenizer under the lint, optimizer and bundler
node tools/scripts/test-optimize.mjs        # optimize.js: what the build changes, and its lints
node tools/scripts/test-tool-fixtures.mjs   # minifier output, run against its source
node tools/scripts/test-bundler-asi.mjs     # the bundler's class-field line breaks
node tools/scripts/test-tool-closure.mjs    # what optimize.js/template-lint.js import: the release zip and the mrepo vendoring ship it all
```

## Regenerating Bundles

The pre-bundled files in `dist/` (framework, router, utils, gestures, opt) are
build artifacts. After changing anything under `lib/`, regenerate them by running
the bundler with **no arguments** from the repo root:

```bash
node tools/bundler-esm.js
```

The no-arg mode rebuilds the standard set of `dist/*` bundles (and source maps).
The bundler concatenates modules, so a top-level name must be unique across
`lib/core/` - two `const X` in different files is a SyntaxError in `dist/` that
the suites (which run `lib/`) never see. The bundler refuses to write a bundle
that does not parse, and `node tests/node/dist-check.mjs` fails on a stale one.

## Required Reading (VERY IMPORTANT)

**You MUST read these docs before starting work** - this CLAUDE.md is a summary only:

| Before doing... | Read this first |
|-----------------|-----------------|
| Writing/modifying ANY VDX component | [FRAMEWORK.md](FRAMEWORK.md) |
| Working on componentlib (cl-*) | [docs/componentlib.md](docs/componentlib.md) |

**FRAMEWORK.md is essential** - it contains component construction, event binding, templates, reactivity, stores, and router patterns that are NOT in this file. Do not attempt component work without reading it first.

## Documentation Reference

| Doc File | When to Read |
|----------|--------------|
| [docs/components.md](docs/components.md) | Component lifecycle, props, children, slots |
| [docs/templates.md](docs/templates.md) | html\`\`, x-model, event binding, helpers |
| [docs/reactivity.md](docs/reactivity.md) | Reactive state, stores, computed properties |
| [docs/routing.md](docs/routing.md) | Router setup, redirects, params, navigation |
| [docs/security.md](docs/security.md) | XSS protection, input validation, CSRF |
| [docs/performance.md](docs/performance.md) | Large/editable lists, virtual scroll, memoEach invalidation, high-frequency state |
| [docs/testing.md](docs/testing.md) | Writing and running tests |
| [docs/optimization.md](docs/optimization.md) | Production build, linting, source maps |
| [docs/componentlib.md](docs/componentlib.md) | cl-* UI components |
| [docs/typescript.md](docs/typescript.md) | TypeScript support and type checking |
| [docs/api-reference.md](docs/api-reference.md) | Complete API reference |
| [docs/tutorial.md](docs/tutorial.md) | Learning VDX from scratch |

## Key Framework Conventions

1. **New components are classes** - `class X extends Component` + `defineComponent('tag', X)`. The options-object format is legacy: fully supported, but don't write new code in it. Props go in `static props`, NEVER class fields; getters are cached computeds (read only state/stores/props)
2. **Use `on-*` for ALL events** - Never use inline `onclick` or `addEventListener`
3. **Use `x-model` for form inputs** - Two-way binding
4. **Use `when()` and `each()`** - Not manual loops; an inline ternary works, but re-runs the whole template ([docs/performance.md](docs/performance.md#inline-ternaries))
5. **Call factory-store methods on `.state`** (`store.state.method()`); a class store's methods are on the store.
6. **Clean up in `unmounted()`** - Unsubscribe from stores, clear timers
7. **Windowed lists**: use `createWindowing` (or `<cl-virtual-list>`) - never hand-roll spacer/range math
8. **Row gestures** (drag-reorder, long-press): use `createRowGestures` and respect its passive-safety table
9. **Touch/wheel handlers in scrollable UIs**: bind `-passive` unless the handler must preventDefault

## Banned Patterns

Not style preferences, though not all of them break: most throw or render silently wrong DOM. The
full table with fixes in [docs/tutorial.md](docs/tutorial.md#banned-patterns) says what each one
does and what catches it. The static check is `node tools/template-lint.js <dirs>`.

- `items.map(i => html\`...\`)` in a slot -> `each()` (`t8-list-control`)
- `contain()` / `memoEach()` / a plain value as a whole `each()` item -> wrap in `html\`<li>...</li>\`` (`t9-list-item`).
  `when()` as a whole item is fine.
- `onclick="..."` -> `on-click="handler"` (`t10-inline-events`). Both the static and the `${fn}`
  form are refused at render with a console warning (one rule, `isRefusedAttr`, in both sinks);
  the lint is what tells you at the source line
- Lit/Vue sigils `?attr @evt .prop :attr` -> plain attributes / `on-*` (`t7-binding`)
- `x-model="items.${i}.name"` (a `${}` in the path) -> throws; bind a row with `value="${...}"` + an
  `on-input`/`on-change` handler (`t2-xmodel`)
- `<input disabled ${x}>` (a `${}` after a bare attribute) -> `disabled="${x}"`; throws
  (`t15-attr-slot`)
- `<div ${x}>` (a `${}` where an attribute name goes; no spread) -> one attribute per value; throws
  (`t15-attr-slot`)
- `JSON.stringify()` into a prop -> pass the object (`t11-attr-stringify`)
- A DOM-property or React name on a native HTML element (`<div tabIndex>`, `<label htmlFor>`,
  `<div ariaLabel>`) -> the platform spelling: `tabindex`, `for`, `aria-label` (`t16-native-case`).
  The runtime converts nothing; SVG and MathML are not judged
- `this.method.bind(this)` -> `this.method`, already bound (`t12-manual-bind`)
- `disabled="false"` on a boolean attribute or a flag prop -> `disabled="${false}"` or omit
  (`t13-bool-false`). Literal text is HTML, so the flag is ON; on a component it arrives as the
  truthy string "false". Read flags with `boolProp()`; declaring the prop's default as
  `true`/`false` is what makes the lint treat it as a flag
- `disabled="true"` -> `disabled="${true}"` (`t14-bool-string`, warn). It works - `boolProp()`
  reads it as true - but the value is a string. Static HTML pages have no `${}` and are
  exempt; that is what `boolProp()` is for
- Methods named after structural DOM methods (`remove`, `append`, ...) -> throws at `defineComponent`

## Common Gotchas

### Reactive Proxies
- **Identity is stable for repeated reads**: `state.x === state.x` holds (cached proxies), but a raw object captured before insertion `!==` its proxied read - compare primitives when mixing raw and proxied references
- **Can't be stored in IndexedDB**: Use `JSON.parse(JSON.stringify(data))` to strip proxy

### propsChanged Timing
Since 1.3 every prop of one update is stored before the first `propsChanged` call, so `this.props`
is current there, sibling props included. It runs only while connected: a change made while
detached is never delivered - read it in a getter or a `linked()` field instead
([docs/components.md](docs/components.md#propschangedprop-newvalue-oldvalue)).

### data() and props (legacy options format only)
`this.props` exists during `data()` (safe for controller option factories like `itemHeight: () => this.props.itemHeight`), but attribute/property values arrive later - use function-form options, never read prop values eagerly in `data()`. Class components don't have this problem: the constructor runs at first connect and `constructor(props)` sees real values.

### Reactive Boundaries
Variables captured outside `contain()` won't update:
```javascript
// ❌ count captured before contain, won't react
const count = this.state.count;
${contain(() => html`<p>${count}</p>`)}

// ✅ Access state inside contain
${contain(() => html`<p>${this.state.count}</p>`)}
```

### Component-Level Router Outlets
Call `router.setOutlet()` in `mounted()` if component has its own `<router-outlet>`.

### Error Boundary Prop Availability
Props may be `null` in `renderError()` - use CustomEvents for recovery actions.

### No Shadow DOM
This framework does not use shadow DOM. Light-DOM children are captured at mount, exposed as `this.props.children` / `this.props.slots`, and rendered by the framework's own fine-grained template renderer (no virtual DOM library involved).

## Reviewing Changes Here

What a reviewer or a repair plan needs that is specific to this repo. The general
method - group findings by the rule they violate, count the sites, give each repair
an exit predicate - is not written down here; what follows is only what that method
needs to know about *this* codebase to produce a count that is not quietly wrong.

### What the suites do not see

Green suites are not coverage of these. Each has cost a real defect.

- **`dist/`.** Every suite runs `lib/`. A `dist/` that does not even parse was
  shipped under a fully green run - the bundler concatenates, so two `const X` in
  different `lib/core/` files is a SyntaxError only in the bundle. `node
  tests/node/dist-check.mjs` and the bundler's own `node --check` refusal are the
  guards; regenerate and check the bundle before believing a green suite.
- **Vendored copies downstream.** Other repos carry their own snapshot of
  `tools/template-lint.js`, `tools/optimize.js` and the framework bundle, with
  known one-line divergences. A fix here does not reach them, so a search scoped
  to this repo reads 0 while a sibling copy still has the defect. Say so rather
  than counting it as done.
- **The checkers themselves.** `maskStringsAndComments` has twice had a bug that
  silently *suppressed* lint rules rather than failing them. A checker reporting
  clean is a claim that needs its own evidence: the lint prints how many files it
  checked and exits 1 on zero (`bd02166`), and `tools/scripts/test-template-lint.mjs`
  is the fixture suite. **Prove a checker works by injecting a defect it must
  catch - every time.**

### Which instrument counts what

**For anything inside an `html\`\`` template, `tools/template-lint.js` is the
counting instrument and grep is only the sanity check.** Source text cannot decide
the questions these rules are actually about, so a grep here does not undercount -
it answers a different question and returns a confident small number:

- position, not spelling: `title="${JSON.stringify(x)}"` is correct on a native
  element and a defect on a component, and the characters are identical (`t11`
  keys off the parse tree's `context: 'custom-element-attr'`);
- declaration, not name: `t13` reads the component's declared default to tell a
  flag from a string prop, because no name-based rule can - it found 18 live sites
  a name-based grep could not see;
- nesting: `findTemplates` yields nested `html\`\`` literals as templates of their
  own, so a whole-range scan sees an inner call once per enclosing template. Dedupe
  by position or the count comes out high instead.

The other structural counter is the metric this repo actually refactors against:
**answerers per question** (`rg -n "componentDefinitions.has" lib/core/*.js`), not
lines or branches or cells.

`/usr/bin/grep` on at least one machine used for this repo is **ugrep**, not GNU
grep; check before trusting a count. Counts have agreed with `rg` in spot checks
there, but the output shapes differ (`grep -c` prints a `file:0` line for
every non-matching file; `rg -c` prints nothing), so a predicate written as
`-> 0` is ambiguous between them. Pin the tool in the predicate; prefer `rg`.

### Settled - do not re-litigate

These look like defects to anyone who has not read the reasoning, so an outside
report will raise them again. Each is a decision, and the reasoning is written down.

- **The boolean-attribute contract**: literal template text is a string and follows
  HTML, `${}` passes the JS value, and a component gets a boolean-attribute *name*
  as an ordinary prop with nothing re-coercing it. So `<button disabled="false">`
  is disabled, and that is correct. Runtime coercion by declared type was weighed
  and rejected - `boolProp()` and the type-aware `t13` lint are what shipped
  instead. Do not propose coercion again without new evidence. (A per-prop opt-in,
  `static propmap`, was built for 1.3 and taken out before release in review
  round 4 - owner: "Drop propmap, use getters".)
- **`tests/framework/class-component.test.js:269`** (`title = 'field-value'`)
  trips the prop-shadow guard on purpose. It is reported by
  `node tools/optimize.js --lint-only -i tests/framework` as `[TcShadow]`, which
  exits 2; `tools/template-lint.js` is a different checker and does not flag it.
  The non-zero exit is tolerated rather than suppressed.
- **The capture lint (`c1-capture`) reports a pattern**: state copied outside a `contain()` and used
  inside it, an error only for the plain shape (a `const` that is a path of state) and a warning for the rest,
  which its walk cannot be sure of: teach it no more JavaScript. A bug in it is a crash, or an error on something that is not a copy of state taken
  outside. An error on a copy that happens to keep up is the rule working, and a spelling it misses
  goes on the "Not seen" list in [docs/optimization.md](docs/optimization.md#captured-names); do not
  report either as a defect. Proving that the text goes stale was tried and rejected: it needs a guard
  per shape, and then never fires on real code.
- **The build leaves `eval(opt())` as written**. It names every call written `eval(…)`, and
  `tools/scripts/remove-opt.mjs` rewrites the documented form in the source and lists the rest of those;
  `(eval)(opt(…))` is seen by neither. Deprecated, no known uses: teach neither another
  spelling.
- **A page is copied as written, and an `html`` template is changed only where what reads it agrees**
  (`templateEdits()` in `tools/js-tokens.js`): JavaScript itself says what the edited text is (`cooked()`), and
  `lib/core/html-parser.js` must read the same tree from it, node for node. What `propose()` there misreads costs a
  few bytes and is no defect; do not give the comparison an exception to win them back. CSS loses only comments and
  excess whitespace. Three rounds of pattern matching over pages each lost something; shrinking them is in BACKLOG.
- **A `when()` that switches branch replaces, never patches**, also where both branches share a template.
  Documented (docs/templates.md), not defects: a ternary cannot tell its branches apart, and a `when()`
  handed to a component as a prop still patches.
- **A render error is logged to the console and everything else keeps rendering.** `renderError()` is asked
  only for its own component's `template()`; an error in a `contain()`, a slot or a child component does
  **not** go up to a parent's `renderError()`. Routing errors to the nearest boundary above was built twice
  for 1.4 and taken out both times: each version needed a recovery policy that either retried without end
  (a child that loads when it mounts) or stayed down when the data had come right, and both changed error-free
  pages. Owner (2026-12-13): "I agree with dropping the error rule, this is the second time trying to implement error
  boundary bubble-up has failed", and: "The error handling should just be a console error log, keep everything else
  rendering like it was." So do not propose it again. (With `setEffectErrorHandler()` installed, a slot's error goes
  to that handler.) Record: `triage/2026-12-13-v1-4-regroup-review-r4/` (`plan-review/`, `plan-review-2/`).
- **`applyAttributeDirect` is not to be restructured first** - its side-effect ordering (deliver
  to the owner, host write, clear `_suppressAttributeChange`) is load-bearing and restructuring it
  would not have prevented any finding so far. 1.4 changed it in three places, all inside that
  order (run `2026-12-20-v1-4-pre-bind`): the owner's error and a host-rule error no longer
  replace each other - the first is thrown, a later one goes to a timer (M3); the host write
  is skipped, for a host-applied name, when a newer commit of that prop landed while the owner
  was told (M2-HOST, owner: "Take it"); and for `undefined` the host write shows a VDX owner's
  resolved value (C12, same run). A third-party owner whose setter `flushSync()`s still ends
  with the older attribute; a row pins it. On a component a name is host-applied in its HTML
  spelling, or with a dash in any case (`aria-Hidden`): a template's `contentEditable`, when the
  component declares it, is the component's prop and nothing else (owner, run
  `2026-12-21-v1-4-pre-bind-review-r2`: "You get what you write"). The skip applies only to a name
  in its HTML spelling (`name === lname`), whose mirror is the host attribute; the prop behind
  `data-testId` mirrors to `data-test-id`. React's `className` and `tabIndex`, where no prop has the
  name, are redirected in `attrNameFor()`, not in the host table.

Round records are written to the review and planning skills' stores,
`$(git rev-parse --git-common-dir)/triage/` and `/plan/`: shared across worktrees,
never versioned or pushed, and the input the next round reads. Use
`--git-common-dir`, never `--git-dir`: this checkout is a worktree, so `--git-dir`
is per-worktree and a record written there is invisible from a sibling checkout.

## Getting Help

- `tests/framework/` - Working examples
- `lib/core/` - Framework internals (~8200 lines); `lib/windowing.js` + `lib/gestures.js` are the list controllers
- `examples/personal/components/` - Component patterns
- `ui/` - UI component library source
- Read the docs/ folder for detailed information
