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
- **`cl-markdown`** (after 1.4) - renders markdown from a parser's tokens as templates, without `raw()`. The app
  passes the parser, so VDX takes no dependency. Working version: codemap `web/markdown.js` (`7cfc9be`, ~120
  lines); the pattern is in docs/security.md. Build it when a second app needs it. Not planned: a `safeHtml()`
  that lets listed tags through. Owner (2026-12-23): "I don't want to maintain a "safe html" escaper right now."
- **`resource(depsFn, fetcher)`** (async computed, Solid-style) — buildable on
  createTask additively; not freezing a third async idiom at v1.
- **Draft controllables + `x-model:<prop>`** (1.4 direction) — expose a component's
  editing draft (a date picker's typed text, a mask's buffer) as its own controllable,
  bindable two-way with `x-model:text="..."`, `x-model` becoming an alias of
  `x-model:value`. The parser already accepts a mid-name colon; `emitChange` already
  takes a prop name. Deferred to 1.4 together with **form reset** (formResetCallback),
  built on the components' `reset()` (1.3 replaced controllables with `linked()` fields
  in round 4). Whatever form reset adds, `reset('value')` must keep meaning "show the
  page's value at the next render" when called inside a field's own `change` listener:
  1.3's documented way to filter or reject typed text depends on it (round
  2026-12-03-v1x-review-r8, direction A). A reset needs its own signal - re-running the
  ordinary "does the draft stand" check was measured not to be enough. Cost: parser, renderer, a per-prop change event, docs,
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
  that bind: can be used for other fields too." Without it, a page filters typed text
  through a cl-* text field in its `change` listener: write the state, then
  `reset('value')` (docs/componentlib.md); a native field filters by writing
  `e.target.value` in its input handler.
- **How a page corrects a text field from its `change` listener** (1.4, decided with
  `model-filter` and the x-model rework). 1.3 shipped neither of round 8's mechanisms:
  the listener answers on the event (`framing C`: the event carries the question, only the
  listener writes the answer) or the field filters before it emits (`D`, which is
  `model-filter`). Owner: "Agree with A, and defer the improved mechanism to the backlog,
  want to decide what to do along with all the other 1.4 features." Rounds 6-7's adopt (the
  field reading back what the listener wrote) was backed out in round 8 for producing
  findings each round. Also open from that round: a deferred reset write puts the caret at the end, and no direction handles IME
  composition.
- **Default option for a bound `<select>`** (opt-in) - let the page choose the option
  shown for `null`/initial instead of blank or the first option. 1.3 matches 1.2 there
  (owner Q-SEL2, round 2026-12-02-v1x-review-r3).
- [x] **Done as a lint rule** (1.4, run `2026-12-20-v1-4-pre-bind`; owner: "A lint rule"): a misplaced
  `linked()` or `debounced()` marker - nested in the initial state, in a `createStore({...})`, or written to
  `this.state` after construction - is `optimize.js --lint-only`'s `c3-linked-marker`, a warning
  (docs/optimization.md). No runtime refusal; the constructor write that replaces one stays the sibling error.
- **`linked()`'s live arm asks "still wanted?", not "still mine?"** (`arm()` in lib/utils.js: the
  `if (!has)` check after `createEffect`), the shape `debounced()` had before its owner rule.
  Reproducible only by a `deps()` that moves its host, which linked's contract ("value(), deps()
  and keep() only read") rules out. If ever needed, the fix is debounced()'s owner rule (round
  2026-12-20-v1-4-debounced-narrow-review, L2).

## 1.4: deferred from the 1.3.0 review (round 2026-12-03-v1x-review-r7)

- [x] **A per-element write stamp** (1.4, run `2026-12-20-v1-4-pre-bind`). D-HOSTATTR landed (owner: "Take
  it"): the outer host write is skipped when a newer commit of the prop landed while the owner was told; a
  third-party owner whose setter `flushSync()`s still ends with the older attribute (a row pins it). D-SELF
  is left as documented (owner: "Leave it as documented"; "A component shouldn't update it's own props.").
  CLAUDE.md's settled note on `applyAttributeDirect` records the change.
- [x] **C15's speed fix** (1.4, 8a0a5711): the props version bump became an always-run untracked write
  (8879cd8), +18-31% on changed-value prop commits from script; `el._propsVersion.v =
  ++el._propsBumps` measured 0.87-0.98x of 1eba7fe (2026-12-03). Owner: "I'd say leave it for v1.4".
- **`live`: a set-trap bracket** around the whole proxy set, so writing a `linked()` field or an
  accessor whose setter writes other keys is compared once (about 10% on a subscribed set, in
  node). A user setter then runs inside the bracket, so the after-invalidate drain needs a
  `finally`. The pin row in `tests/framework/review-r7.test.js` (D-LIVE, "pin: writing a
  linked() field A ...") flips when this lands. Owner: "Log set trap as possible v1.4 addition".
- [x] **The reset-recipe residuals** (1.4, run `2026-12-20-v1-4-pre-bind`). `cl-textarea` now resizes on
  `reset()`. `cl-input-mask` never kept a stale message (blur validates before `change` fires); what it
  lacked was "required" on an empty field the user left after the page rejected the entry and called
  `reset('value')`, and it now shows it (owner: "Show it right away"). Writing the `value` prop alone still
  shows nothing until the next blur.

## 1.4: deferred from the 1.3.0 review (round 2026-12-03-v1x-review-r8)

- [x] **Two older `finally` blocks that could replace an error in flight** (1.4, run
  `2026-12-20-v1-4-pre-bind`): the keyed reorder's `afterMoves()` and the host-rule write now throw the first
  error and send a later one to a timer, as `flushThen` does.

## 1.4: deferred from the r9 field model (2026-12-04)

**Source.** The owner's words, 2026-12-04, turns 7 and 8 of the field-model discussion.

**Owner, turn 8:** "Let's log the svelte v5 features to the v1.4 backlog and consider enhancements
then, and keep the distinction we have now of x-model and value+on-change are different. I'd take the
same style syntax svelte v5 uses wholesale most likely."

**What 1.3 keeps:** x-model is controlled, and `value=` + `on-change` is uncontrolled.

**Shelved 2026-12-21: `bind:` is not in 1.4.** Owner: "Yes let's shelve bind: for now, only a few components would
benefit from it much beyond x-model, which solves most trivial binding issues with forms." And, before that:
"two-way binding in svelte forming a cursed and buggy form of bidirectional prop drilling." Pick it up when a real
page is awkward without it; mrepo-web had none on that day. Record: `plan/2026-12-21-v1-4-bind/` in the git dir.

- [ ] **`bind:name`, binding any prop by name** (`bind:selection`, `bind:visible`); `x-model` stays, never
      deprecated (owner, turn 3). Where to start: one system, not a second one beside `x-model`. `emitChange`'s third
      argument names the prop again; there is still one `change`, and its detail does not change (the framework
      remembers the name privately); `bind:x` hears only a change named `x`. Not built. By reading, a wrapper that
      hands the event on then runs the page's `on-change` once.
      What failed: the name in `detail.prop` sent a calendar's half-typed text to every `x-model`
      (`spike/1.4-binding`); a separate `change:<prop>` event ran a wrapper's `on-change` twice
      (`spike/1.4-bindchannel`). A private setter for each bound prop was set aside as a system parallel to `x-model`.
- [ ] **Function bindings**, `bind:value="${[get, set]}"`: a row in `each()`, or a value drilled through several
      components. The spike has it. Until then a row uses `value="${...}"` with `on-input`/`on-change`.
- [ ] **`$bindable`-style pass-through**: goes with `bind:name`.
- [ ] **What `bind:` means beyond "syntactic sugar for value syncing".** Owner, turn 7: "In a way I
      think bind: in thr future might want to get away from that, but am not certain yet of the
      specifics".

## 1.4: text-field items that never reached this file (added 2026-12-15)

- [ ] **Does `cl-textarea` still need to send `change` again on blur?** Owner, 2026-12-03
      (`triage/2026-12-03-v1x-review-r9/owner.md`), on "cl-textarea's blur re-emit redundant;
      cl-input-text/-password correct only on blur": "Agree, those items can get addressed in v1.4 unless
      something severe is found in review." The textarea's field follows the page's value, so a correction
      shows while typing and the re-send (`handleBlur()` in `ui/form/textarea.js`) may have no job left.
      `cl-input-text` and `cl-input-password` still need theirs while they correct only on blur. Removing it
      changes documented behaviour (`docs/componentlib.md`, the paragraph on a `change` listener that writes
      the inner field).
- [x] **`cl-input-mask`: a rejected clear left the field empty** (fixed in 1.4; trusted row `mask6:M6-cleared`).
- [x] **`cl-input-mask`: clearing a mask that starts with a literal reported the literal** (fixed in 1.4; trusted row
      `mask6:M6-literal`).

## 1.4: deferred value updates (r9, 2026-12-04)

**Why it is needed.** 1.3 moves prop commits from the animation frame to a microtask. The rAF clock
used to collapse keystrokes within a frame into one render for free; a heavy reader of a typed value
(a large list filtered as you type) now renders per keystroke, as in Vue and Svelte.

**Owner, turn 11:**
"add a throttled feature for v1.4 since that deserves a brief discussion of how it combined with
other options".

- [x] **Done as `debounced()`** (`lib/utils.js`, 1.4): the heavy reader follows a lagging copy while
      the field stays live. Owner, 2026-12-19: "Debounce makes more sense I think"; "Default to after
      next paint"; "Yeah keep it in utils, with the same name"; "One name, two uses". It is also the
      answer to 1.3's known limit that a page heavy enough to yield can tear typed input
      (docs/reactivity.md, The loop stop; owner, 2026-12-09, "The deferred feature planned for 1.4
      would be the correct solution ... not a smarter yield"): `node tests/bench-typing/run-tear.mjs
      ... base f`.
- **Shape (a)**, an option on `linked()`: not built; `debounced()` is its own field.
- **Shape (b)**, "usable in any value passed into another component across a render boundary": not
  built. That was `deferred()`'s reach, backlogged below.
- **Not built, each with its reason:**
      - a pending/"behind" signal: no known user; `this.state.q !== this.state.shown` gives it;
      - a test helper that lands every waiting value now: no known user outside this repository's
        tests, which wait for the paint or the delay; `flushSync()` does not land one (it would undo
        the delay);
      - sliced or dropped rendering (spike idea 2, React's thrown-away renders): the spike's verdict
        and numbers (`plan/2026-12-13-v1-4-deferred/spike-fable.md`, "Idea 2"), not taken;
      - skipping kept rows whose values are the same: that is K (P3, dropped in the 1.4 triage), and
        it fails the trusted-input row o1:S2 (owner 2026-12-19, "Drop it again").
- [ ] **The gap key** (deferred, untested): a key typed between the paint batch's frame callback and its
      landing joins that landing, so its letter paints after one render of the heavy list
      (docs/performance.md, When it lands). Refinement left out: a field that joins after the frame
      callback moves once to a fresh batch, so that key paints before the list (Fable's sketch,
      `triage/2026-12-20-v1-4-debounced-impl-review/measure.md`). Pick it up only if a real page shows the
      gap key lagging.

## deferred(): backlogged 2026-12-19

`deferred(fn[, { delay }])`, a `contain()` whose re-run lands after the next paint, was built for 1.4
and taken out before release. Kept on branch `archive/deferred-1.4` (ac334df2). Record:
`$(git rev-parse --git-common-dir)/triage/2026-12-19-v1-4-deferred-review/`. Its debounce half
shipped as `debounced()` in `lib/utils.js`.

**Owner, 2026-12-19:** "it gets pulled out of backlog only if a real downstream need for it surfaces
somewhere".

**What `debounced()` does not cover** (superseded with a caveat): "a component could no longer
debounce its own prop by itself (the page that passes the prop would, or the component keeps the
paint clock)" (fable-shape-report.md). Measured there: with a 150 ms delay, a `debounced()` in the
reading component still runs its filter 19 times against 1 in the passer; on the paint clock,
371-628 ms key-to-paint median against deferred()'s 112-190 ms.

**Repairs it would need before shipping** (the round's sort.md items):
- the getter restart (item 1): the owner picked `proto`, "I agree let's build against proto";
  `save2` and `cut` are in fable-d1-report.md;
- scheduler states and a paint generation (item 6, L1);
- a disposed place stays parked (item 5, L2);
- an attribute deferred() re-parks on every parent re-render, and one clock per binding (items 8,
  10; L3, L4);
- a `contain()` inlining a deferred() loses its lateness (item 12, L5);
- the `when()` guard reads properties off any condition (item 4, L6);
- the loop bound sees only re-parks on the place's own stack (item 7, D2; owner "I lean b");
- `when()`/`contain()` nested in a deferred() are not parked (item 11, D3; owner "I lean towards a
  as well");
- F15, a getter switching branch while parked: a docs line.

Those leans were given for deferred(), not for `debounced()`.

**Fable's ranking** (fable-shape-report.md, Recommendations): keep deferred() on the paint clock and
drop `{ delay }` from it.

**Nothing waits on it.** bind:'s 2026-12-10 condition, "only after the performance and gate fixes
plus the deferred() feature" (`plan/2026-12-10-v1-4-triage/owner.md`), was dropped by the owner on
2026-12-19: "The wait condition is dropped."

## 1.4: deferred from the 1.3 break sweep (2026-12-05)

- **`mounted()` before a prop change made later in the same commit** (owner: "If too costly,
  definitely defer to 1.4 as this is a rare edge case"). A component that a handler creates
  partway through a commit, whose prop then changes later in that commit, gets `propsChanged`
  before `mounted()`; 1.2 ran `mounted()` first. A row on the fallback move path (Safari) that
  remounts in such a commit does the same. Target, owner's rule: a change made before
  `mounted()` is the starting value, never delivered to `propsChanged`, on a first mount and a
  remount alike. The 1.3 spike (skip `propsChanged` while the mount hook is pending) got it, but
  also dropped `propsChanged` for a prop script writes in the connect task (`append(el); el.v =
  x`), which 1.2 delivers - 6 framework rows, and `cl-dialog`/`cl-sidebar` lost their scroll
  lock. A narrower gate (renderer batches only) misses the case. Pin:
  `tests/framework/review-f16.test.js`, q5z. Record and probes:
  `docs/upgrade-edge-cases-probes/s1/s1.md`.
- [x] **Types for `reset(name?)` / `state`, and props types for the six untyped `cl-*` tags** (1.4, run
  `2026-12-20-v1-4-pre-bind`; owner: "Ship it in the tag map, document the breaks"): `ClResettable` in the tag
  map, the six tags, `ClSegmentedOption`, `cl-radio-button` as one radio; the compile breaks are in the
  CHANGELOG. `options` on `cl-dropdown`/`cl-multiselect` takes any object shape (owner: "Widen it in 1.4").
  `reset('unknown')`'s two behaviours are documented in docs/componentlib.md.

## 1.4: a component effect hook (2026-12-06)

**Why it is needed.** 1.3 replays every write made from outside a component before its `mounted()`
after it, in order, each with its old value. `mounted()` sees the latest value and is then told each
change, so a component that sets up from a prop in both `mounted()` and `propsChanged` can do it
twice (for example, it subscribes twice when the write comes from the flush that creates it, or from
another component's hook calling `flushSync()`; 1.2 does the same). Most of that code wants "keep X
in step with these props", not "react to this edge".

**Owner** (verbatim in `triage/2026-12-06-loop-stop-r4/owner.md` in the git dir): "keep the effect
idea in the back pocket for 1.4. That might get a bunch of code off of propsChanged and make the
biting cases less common in practice"; and, ruling on the early-write rule: "I think A is the least
evil here, probably won't change that in 1.4, instead opting to add the effect feature so less
depends on propsChanged in practice."

- [ ] **Shape:** a component-owned effect, level-triggered like Svelte 5's `$effect`: it runs after
      mount, re-runs when the props or state it read change, gets no old value, and its cleanup runs
      before each re-run and at unmount.
- [ ] **To settle:** its name and where it is declared (a method or a constructor call), whether it
      re-runs on reconnect, and how it is ordered against `mounted()` and `propsChanged` (a loop in
      it is stopped like any effect loop: the stop names no component).
- [ ] **Then:** move the `cl-*` components whose `mounted()` and `propsChanged` repeat one setup
      onto it, and document it as the default for "keep X in step with props".
- [ ] **Supersedes the target** of the break-sweep entry above ("a change made before `mounted()`
      is the starting value, never delivered to `propsChanged`"): 1.3 delivers it after `mounted()`
      instead, and the owner does not plan to change that in 1.4.

## 1.4: deferred from the 1.3 rc1 review (2026-12-09)

Records for each, in the git dir: `triage/2026-12-09-v13-rc1-fable-pass/` (`owner.md`,
`fable-arch.md`).

- [x] **Count nested mounts toward the stop** - not built: a documented limit of the loop stop
      (docs/reactivity.md, "Known limits"; run `2026-12-20-v1-4-pre-bind`, T7). Owner: "Known limit, 1.4
      backlog".
- [x] **One yield warning per awaited loop** (1.4, run `2026-12-20-v1-4-pre-bind`): a latch keeps the
      warning to one per loop; a yield elsewhere while such a loop runs logs none of its own.
- [x] **Why does an inline ternary over component templates work?** The docs call it broken
      ("throws or renders silently wrong DOM"); it does not reproduce on 1.2.0 or 1.3-rc1 - 7
      shapes (`zz-plan-d7-ternary.test.js`) and the owner's own
      `<div>${x ? html`<cc-1/><cc-2/>` : html`<cc-3/>`}</div>`, self-closing and explicit-close
      (`zz-plan-d7-selfclose.test.js`): the DOM and the mount/unmount order match `when()`, 3/3.
      1.3 keeps it unsupported and lint-enforced (`t8`). Owner (2026-12-10): "Keep it as
      unsupported and lint-enforced, add a v1.4 backlog item to look at this deeper, when() uses
      a special mechanism for branching so I am curious what hardened pathway is letting
      ternaries work now and when it got fixed..." Both probes are kept in the git dir at
      `triage/2026-12-09-v13-rc1-fable-pass/probes/`.
      **Answered (2026-12-10, `plan/2026-12-10-v1-4-triage/loopstop-ternary.md`):** ternaries and
      `when()` share one pathway (every content slot gets its own placeholder); the DOM has matched
      `when()` since 1105dc69 (2025-12-26). What differs: a ternary re-runs the whole `template()`
      where a thunk `when()` re-runs only its slot, and `${n && html...}` prints `0`/`NaN`.
      **Owner (2026-12-10):** "They work, but they basically cache bust the entire template. Them
      not working in the past is a pre-1.0 memory but them being discouraged is real. So it should
      stay a performance lint but not be banned." To do: move the ternary out of the banned lists
      (CLAUDE.md, docs/tutorial.md) into a performance note, and make t8's ternary message say
      why (it re-runs the template); keep `&&` flagged for the `0`/`NaN` output. **Done
      (2026-12-12):** docs/performance.md, "Inline ternaries"; t8 gives the true reason.

## 1.4: deferred from the 1.3.0 final review (2026-12-10)

Records in the git dir: `triage/2026-12-10-v13-final-fable-pass/` (`plan.md`, `owner.md`). Owner
(2026-12-10), on tagging with the attribute matrix red: "Same as 1.2 bar, backlog analysis to 1.4".
That ruling rested on the matrix being red on v1.2.0 too. It is not: the v1.2.0 run served 1.3's
`lib/`. The analysis, in the git dir: `plan/2026-12-10-v1-4-triage/attrmatrix.md`.

- [x] **Land the attribute-matrix harness fix** (1.4, 4837130d). On v1.2.0 the matrix is green: 3,528 cells, 0
      disagreements. On 1.3 its 25,820 disagreements come from the harness, not the framework. It
      walks every cell in one task, and past 1,000 passes in a task 1.3 yields, so every later
      `flushSync()` returns without flushing (docs/reactivity.md, "What flushSync guarantees").
      Its log filter did not match the yield warning. With a task between jobs (branch
      `spike/1.4-attrmatrix`, tests only) 1.3.0 is green too and the empty baseline stands. Until
      it lands the matrix gates nothing.
- [x] **Add the matrix axis for D5's default-prop branch** (1.4, 7cffde0c). `lib/core/template-renderer.js:2093`
      (the `resolved.value === stored` check in the defaulted prop's host-attribute branch) is
      live: D5's own framework test reaches it. The matrix lacks a default-then-`undefined`
      transition and a NaN-default prop; the same branch adds both.

## Deferred from the 1.4 tokenizer regroup (2026-12-12)

Records in the git dir: `plan/2026-12-12-v1-4-tokenizer-regroup/` (`plan.md`, `progress.md`,
`consult/`), and the spike's, `triage/2026-12-11-v1-4-tiers-1-3-codex/spike-report.md`.

- [ ] **A template compiler, after 1.4.** Owner (2026-12-12): "let's leave the compiler idea as a
      backlog item for after v1.4". It replaces any idea of a smarter optimizer. First step, no code:
      hand-compile the music app's three slowest templates. Stop if none improves by a frame, or if
      inlining by hand does as well (`consult/fable-2-compiler.md`).
      **Isolating slots in the build goes with it** (owner, 2026-12-12: "Drop optimization for now then
      and backlog it, it's not worth pursuing a half working approach when full compiler may be
      considered in the near future"). It was built twice, as `contain()` with names rewritten and as an
      internal `html.live()` (6e324f17, 86501984; removed since). What a third try has to answer, each
      with a probe in `triage/2026-12-12-v1-4-regroup-review/`: a slot evaluated later than its source
      reads a reassigned variable (F1) and an older closure in a render callback (F12); a marker in an
      attribute skips the stable function prop (F10), the nested reactive proxy (F11) and the re-apply
      of `value` after `max` (F19). What a compiler would win back, measured with and without
      isolation: on the music app no frame-level difference (p95 16.8 ms in both), but 18-26% less
      script time with it, median ms per second, isolated / not: now playing, time ticks 2.15 / 2.64,
      play/pause 19.8 / 24.2, scroll 71.4 / 94.8; browse, ticks 1.44 / 1.80, play/pause 3.36 / 4.52
      (`measurements/README.md` there; a desktop, not a phone). At the far end, a fast value above 500
      keyed rows, 300 writes: 0 template runs and 0 row callbacks isolated, 300 and 150,000 not
      (6e324f17).
- [ ] **`contain()` in an attribute has three of those faults too** (F10, F11, F19), so a template under
      `opt()` has them. 0 hand-written sites in ui, site, examples and the music app.
- [ ] **A check at runtime for a copy of state a `contain()` uses.** It would see what the lint cannot: run
      the old and the new callback when the template hands a live `contain()` a new one, and compare.
      Owner (2026-12-12): "backlog, it's probably pretty heavy". Spike:
      `triage/2026-12-12-v1-4-regroup-review-r2/fable-lint/runtime-probe.diff`.
- [x] **A list update during a drag wipes the drag classes** (fixed in 1.4, `mark()` in lib/gestures.js) (`dragging`, `drag-over`) in a windowed list:
      the row's class binding writes over the gesture controller's. The drop still reports right. Older
      than 1.4. Probe C22 in the same `probe-critical.test.js`.
- [ ] **`<style>${[css]}</style>` and `<style>${html`${css}`}</style>` pass a CSS construct the plain
      string is refused for** (`@import`, `expression()`), in any slot. Owner (2026-12-12): "backlog is
      fine for the other two style forms, someone putting content into <style> like that is already
      odd". Where to start: `slotInSvg` is handed down through `materialize()` and
      `materializeArray()` in `template-renderer.js`; an under-`<style>` flag can follow it.
- [ ] **Token shapes the tools still misread.** 0 live instances in lib, ui, examples, site and the
      music app. A concise arrow's `await`/`yield` reading carried across a ternary; `*if(){}` as a
      method; `extends /re/`; `class C{async` newline `*f(){}}` merged silently; `()=>{}/*` newline
      `*/++x`. The limits are listed at the top of `tools/js-tokens.js`.
- [ ] **Make the build shrink pages.** 1.4 copies a `.html` file as it is: a browser reads it, and nothing in the
      build can say that a changed page still means the same. Owner (2026-12-13): "Whole html pages can probably be
      backlogged, it's a different dialect from our component HTML parser and usually html pages don't weigh that much
      in an SPA anyways." Cost, gzip: the music app 0.7 KB, the site 2.8 KB over all its pages. What was tried and why it
      failed: `triage/2026-12-13-v1-4-regroup-review-r4/parser-spike/` (report.md, astra/report.md).
- [ ] **A comment between two texts of a template stays in the build**, also where both are only whitespace (a
      comment on a line of its own): without it the two are one text, and a component counts its children. Taking
      those out again is 1.0 KB of 305 (gzip) in the music app.
- [ ] **Small build faults, 0 sites each**: the bundler's `--tabs` turns the indentation of a template's text into
      tabs too; a source map counts only LF as a line; `evalOptCalls()` takes a method named `eval` whose brace is
      on the next line for a call; a failed build leaves the files it had written before the one it refused.
- [ ] **The lint takes `<font-face>` and the three other dead SVG names with a hyphen for components** (F30 of
      `triage/2026-12-13-v1-4-regroup-review-r4/findings.md`): one warning, `t11-attr-stringify`.
- [ ] **`renderError()` after an error on an update is final but for a prop change**, and the documents now
      say so: a state write brings the template back only after a first-render error. Also from that round
      (`triage/2026-12-13-v1-4-regroup-review-r4/findings.md`, F1, F5, F10, F11): a whole template that
      changes twice before one commit is built twice (a ternary, a value-form `when()`); a component whose
      build throws leaves its compute effect running; a build that throws when the whole template is replaced
      is uncaught. Each is its own fix in `component-render.js`, not a routing rule (CLAUDE.md, Settled).
- [ ] **What a place shows after its build threw** (F48, F49 there; `fable/fb-probe-2.test.js`): a slot, a `when()`
      branch or a whole template whose build throws is empty until another branch or template is shown, also when
      its state has come right; a `contain()` and an `each()` come back. And a component whose first build throws
      shows its `renderError()` once, then empties itself. Needs a binding that cannot be made; 0 sites.
- [ ] **Render-error logs** (`plan-review-2/report-framework.md` there, F12, F14): with `setEffectErrorHandler()` installed a
      `contain()` error reaches the handler and not the console; a class getter that throws on first read
      is logged twice.
- [ ] **A list that throws while it is built, or updated, leaves rows on the page that belong to neither list** (F6 of that round's
      `findings.md`; `materializeKeyed()`, `materializeArray()`, `updateKeyedList()`), for good where its `when()` then
      hides it. 0 sites.
- [ ] **One false error in the console when a `when()` takes out a component that reads what just went**:
      `when(store.user, …)` around a child that reads `store.user.name`, or a `contain()` between a component's
      tags (F52 there). The child's effect runs once before it is removed; the page is right.
- [ ] **Build, from `plan-review-2/report-tools.md`** (numbers there), all older than 1.4
      (1, 4 and 7 fixed in 1.4, plan 2026-12-13-v1-4-deferred; a fragment built elsewhere and placed in a
      `<pre>` is a documented limit, docs/optimization.md):
      code inside a multi-line `${}` maps to the line of its `${` (9);
      two semicolon-free shapes come out unparseable and are refused: a regex statement after a bare
      `import "x"`, a field named `default` before a computed field (10);
      `-m` takes out a line break that made the source invalid (`(x)⏎=> x`) and builds it (12).
- [ ] **`cooked()` evaluates a template's text with `new Function`** behind a test that it holds no `${` and no
      backtick. The outside review did not assess that guard; it has one test and one
      mutant of ours, and 400,000 random texts ran nothing (2026-12-13).
- [ ] **`flushSync()` inside a render function, on a component's first render, can make two boundaries.**
      A `contain()` whose first run flips its own `when()` that way leaves the old text up once, and the new
      branch runs twice per write. Older than 1.4, 0 sites. Probe:
      `triage/2026-12-13-v1-4-regroup-review-r3/fable/zz-probe-slot-4.test.js`.
- [ ] **A template handed to a component as a prop can run its old `when()` branch once more**, on state the
      condition now excludes: one logged error, the page is right. Older than 1.4, 0 sites. Probe:
      `zz-probe-slot-6.test.js` there.
- [ ] **Compare minified output with its source by parse tree** (dev-time, TypeScript from another
      checkout, as `tools/scripts/oracle-js-tokens.mjs`). It would check what the line-break flags
      assume.
- [ ] **A look, not a build: lint an undeclared but passed prop** (owner, run `2026-12-20-v1-4-pre-bind`,
      S2): "May be work looking into if our optimizer can lint undefined but passed props."
- [ ] **The capture lint does not know names read from `this.props`.** One captured by a `contain()` is
      not reported. Older than this round.

## 1.4: deferred from the pre-bind review (round 2026-12-20-v1-4-pre-bind-review)

- **Tooling: the bundler's import scan reads into a string literal.** `'we import things'` in a `lib/` string
  makes it refuse the bundle (its guard holds; `'an import'` and `'re-import it'` pass). Found while drafting the
  round's plan: the second-copy warning in component.js first said "cl-* components import ../../lib/framework.js".
- **`_suppressAttributeChange` is not re-entrant.** A nested mirror (component-props.js `mirrorAttribute`, which
  clears it at its end) clears it while `applyAttributeDirect`'s window is still open, so the host write's
  `attributeChangedCallback` commits from the attribute text. The round made that commit a no-op for `undefined`
  (C12) and removed the observed lowercase name through which it defeated the stale-write skip (C6), but the
  cause stays: any later host write that disagrees with the stored prop is re-committed from its string form.
  Not fixed: restructuring the flag inside `applyAttributeDirect` is what CLAUDE.md's settled note says not to do
  first. Trace: the round's decisions.md (C6) and its drafter's probe-c6.test.js on a1785f60.
- **Under node, a loop started from `setImmediate` before the idle timer shares the previous loop's yield
  warning** (C8, Astra: 1 warning for 8 loops). Browsers measured clean: four loops a MessageChannel message,
  `setTimeout(0)`, a frame or 30 ms apart log 4 (`loop-stop-awaited.test.js` pins the first). One missing
  duplicate diagnostic, node only: not fixed (principle 1).

## 1.4: deferred from the pre-bind review (round 2026-12-21-v1-4-pre-bind-review-r3)

- [ ] **An `onReorder` that throws after a row was created in the same keyed update** leaves that row untracked, and
      the next update duplicates it (`xxabc`). Older than 1.4. Evidence: D1 in
      `triage/2026-12-21-v1-4-pre-bind-review-r2/exec/evidence.md`.
- [ ] **`cl-calendar`'s `value` type is wrong, and correcting it is a TypeScript break.** It says
      `Date | Date[] | null`. `calendar.js` takes an ISO string; a `Date`, in single mode only; in range mode
      `{ start, end }` of ISO strings, `"start/end"` or a lone start. `change` sends an ISO string, or `{ start, end }`. A `Date[]`
      selects nothing in either mode. Even adding the missing forms breaks code that reads `value`. With it: a `Date`
      inside `{ start, end }` works in New York and lands a day early in Berlin (`parseISO` treats it as an ISO
      date); undocumented.
- [x] **`on-click="${fn} "`** (a space after the slot) bound nothing, silently (CR13; fixed in 1.4).
- [ ] **23 cl-* tags type props that no component declares**, and `dts-props.mjs` says all is well (CR14).
- [ ] **`<${Tag} …>` renders as text** without a warning (CR18).
- [ ] **`<div ariaLabel="${null}">` leaves the attribute**: a native element removes `arialabel`, not `aria-label`.
      `t16-native-case` reports the spelling (CR12; fixed on components).

## Post-v1: known small issues (LOW, from the 2026-07-12 review)

- Parser edges (the `/` in an unquoted value, and a `${x}` after a bare attribute, were fixed in 1.4):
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
- Misc (x-await-then's retention of a removed element was fixed in 1.4): utils
  `fetchJSON` forces Content-Type on GETs (extra CORS preflights); utils
  `throttle()` drops the trailing call; debug.js vnodeToString/diffVNodes expect
  a vnode shape the framework never produces.
