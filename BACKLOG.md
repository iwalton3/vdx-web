# Backlog

Working notes for maintainers — not shipped documentation. The full pre-v1
design rationale (API shape decisions, adversarial-review history, hardening
notes) lived in `V1-PLAN.md`, closed out at v1; see git history for the final
version.

## v1 release-cut checklist

The code, docs, and tutorial are release-ready; these are the remaining
mechanics for cutting the tag:

- [x] `export const VERSION` from framework.js; version banner comment in dist
      bundles (bundler stamps it from the framework.js export; source maps
      line-shifted to stay valid)
- [x] `CHANGELOG.md` (first entry: v1.0.0)
- [x] Git tag `v1.0.0` — annotated, local, on `c0bafa7`; both downstreams
      verified at that commit (mrepo-web `7aeb970` e2e 394/0, private
      `da3ffc5` 635/635 + music smoke)
- [ ] Push the tag + GitHub release (Izzie):
      `node tools/make-release-zips.js && gh release create v1.0.0 release/*.zip
      --title "VDX v1.0.0" --notes-file CHANGELOG.md`
- [x] Targeted zips: `tools/make-release-zips.js` → release/ (gitignored) —
      vdx-core / vdx-framework (+router+utils+windowing+gestures+opt) /
      vdx-ui (pairs with vdx-framework; showcase example files excluded) /
      vdx-full. Each unpacks to `vdx/` with LICENSE, CHANGELOG, README.txt.
- [x] Landing quickstart points at `releases/latest/download/vdx-full.zip`
      (clone + copy kept as the alternative)
- [x] Private deployment `__VDX_LS_PREFIX = 'swapi'` guard — already in both
      apps' index.html (public mrepo-web + private music) since the v1 adopt
      sync; kept here as a reminder for any OTHER deployment with pre-v1
      persisted data

## Post-v1: consciously deferred features

- **Class-store persistence** (`static persist = 'cart-v1'`, opt-in cross-tab
  sync via `static persistSync`) — phase 2 of class stores; additive.
- **`onFulfill` / settle-gate kernel and a `mode:` option for `createTask`**
  (`'latest' | 'drop' | 'queue'`, the ember-concurrency taxonomy) — reserved
  extension points; ship when something real asks. Two open policy questions
  for any queue mode: reject-skips-or-halts, and queued runs being blind to
  predecessors' failures.
- **`resource(depsFn, fetcher)`** (async computed, Solid-style) — buildable on
  createTask additively; not freezing a third async idiom at v1.
- **Draft controllables + `x-model:<prop>`** (1.4 direction) — expose a component's
  editing draft (a date picker's typed text, a mask's buffer) as its own controllable,
  bindable two-way with `x-model:text="..."`, `x-model` becoming an alias of
  `x-model:value`. The parser already accepts a mid-name colon; `emitChange` already
  takes a prop name. Deferred to 1.4 together with **reset**: in 1.3
  `resetControllable` drops overrides only - it does not re-seed a draft, and there is
  no form reset (formResetCallback). 1.4 builds both on a `controllableReset(name)`
  hook, which 1.3 reserves (props/getters refused, methods pass): called after every
  reset, for every declared controllable when there is no argument, each component
  dropping its draft and cancelling pending work (autocomplete's debounce). A reset
  needs its own signal - re-running the ordinary "does the draft stand" check was
  measured not to be enough. Cost: parser, renderer, a per-prop change event, docs,
  lint. A one-way `text="${x}"` cannot reset (an equal write is no change), so the
  sugar is part of the feature, not optional (round 2026-12-02-v1x-review-r3).
- **`model-filter`** (1.4, with an x-model rework) - a per-keystroke filter on an x-model
  text field (`model-filter="${fn}"`: the field keeps the filter's previous text when it
  refuses one). Built for 1.3 and taken out before release (round 2026-12-02-v1x-review-r4);
  its implementation, tests and docs are on branch `model-filter-1.4`. Owner: "Move
  model-filter to a branch, will revisit for v1.4. There are some changes I want to do to
  x-model there anyways, so it deserves consideration there." The x-model idea, in the
  owner's words and marked by them as *an idea that needs more iteration, not a final
  concept*: "I may consider renaming x-model to bind:value and aliasing the old name, so
  that bind: can be used for other fields too." Without it, 1.3 has no way to filter typed
  text through a cl-* text field (none on 1.2 either); a native field filters by writing
  `e.target.value` in its input handler.
- **Default option for a bound `<select>`** (opt-in) - let the page choose the option
  shown for `null`/initial instead of blank or the first option. 1.3 matches 1.2 there
  (owner Q-SEL2, round 2026-12-02-v1x-review-r3).
- **Refuse a misplaced `linked()` marker** (1.4) - a marker assigned after construction,
  nested inside an object, or put into a store renders as "[object Object]" with no warning;
  so does a constructor write that replaces one (the cl-virtual-list case; `optimize.js
  --lint-only` catches the direct and one-hop shapes in 1.3). Owner: "Let's do the marker
  refusal in 1.4, not now as it touches a bunch of machinery from the sound of it." Shape
  proposed (round 2026-12-02-v1x-review-r5, C6c/F6, Fable's A6 rows in that round's
  `reviews/fable-core-probes/r5f-linked.test.js`): `linked()` throws when called outside a
  component's construction scope - a depth-counted scope around `runClassConstructor` and
  options `data()` in component.js; at the end of construction, a marker created during it but
  not installed as a top-level state field throws, which catches nesting and a constructor
  write that replaced the marker. No cost on the write path. In round 3 the owner said code that
  mishandles its own data should fail loudly; a check on the write path was not measured.

## Post-v1: known small issues (LOW, from the 2026-07-12 review)

- Parser edges: unquoted attr values containing `/` truncate (`href=/docs`);
  a `${x}` after a bare boolean attribute becomes that attribute's value;
  `</div junk>` never closes the element; multiline templates keep boundary
  whitespace text nodes (defeats toKeyedChild's single-element unwrap for
  multiline each() items — falls back to the fragment path, works but skips
  the keyed-element optimization).
- opt.js: default-param arrows (`${(a = f()) => ...}`) get wrapped as contain
  vnodes (breaks the handler); dead `inString` tracking in extractExpressions;
  a regex literal containing `//` is misparsed as a comment.
- Duplication worth consolidating: store.js re-implements component-class.js's
  prototype scan + dep-free-getter fallback; utils `memoize` vs reactivity
  `memo`; windowing/gestures' identical `resolve()`/`resolveNum()` helpers.
- Misc: x-await-then retains a detached element via a never-settling promise's
  .then closure; utils `fetchJSON` forces Content-Type on GETs (extra CORS
  preflights); utils `throttle()` drops the trailing call; debug.js
  vnodeToString/diffVNodes expect a vnode shape the framework never produces.
