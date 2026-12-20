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
- **`linked()`'s live arm asks "still wanted?", not "still mine?"** (`arm()` in lib/utils.js: the
  `if (!has)` check after `createEffect`), the shape `debounced()` had before its owner rule.
  Reproducible only by a `deps()` that moves its host, which linked's contract ("value(), deps()
  and keep() only read") rules out. If ever needed, the fix is debounced()'s owner rule (round
  2026-12-20-v1-4-debounced-narrow-review, L2).

## 1.4: deferred from the 1.3.0 review (round 2026-12-03-v1x-review-r7)

- **A per-element write stamp**, designed once for two items. D-SELF: a queued `propsChanged`
  is skipped by comparing values, so A -> B -> A in the component's own handler is delivered
  again; the stamp would skip "changed since queued" instead (owner: "Value compare is
  *probably* fine for now, am inclined to revisit in 1.4"). D-HOSTATTR: a host-applied name a
  component also declares as a prop can end with the older value after a nested `flushSync()`;
  the stamp would skip the outer host write when a newer one landed (owner: "Defer to 1.4,
  since 1.2 has it"). This is the first finding in `applyAttributeDirect`'s ordering:
  CLAUDE.md's settled note on it stays for 1.3 and is revisited with this item.
- **C15's speed fix**: the props version bump became an always-run untracked write
  (8879cd8), +18-31% on changed-value prop commits from script; `el._propsVersion.v =
  ++el._propsBumps` measured 0.87-0.98x of 1eba7fe (2026-12-03). Owner: "I'd say leave it for v1.4".
- **`live`: a set-trap bracket** around the whole proxy set, so writing a `linked()` field or an
  accessor whose setter writes other keys is compared once (about 10% on a subscribed set, in
  node). A user setter then runs inside the bracket, so the after-invalidate drain needs a
  `finally`. The pin row in `tests/framework/review-r7.test.js` (D-LIVE, "pin: writing a
  linked() field A ...") flips when this lands. Owner: "Log set trap as possible v1.4 addition".
- **The reset-recipe residuals**: under 1.3's documented recipe (a `change` listener writes the
  page's state, then calls `reset('value')`), `cl-textarea`'s autoresize height and
  `cl-input-mask`'s "required" message stay as they were until the next input or blur. A fix re-runs autoresize and validation at the next render (a new hook in two
  components; not measured).

## 1.4: deferred from the 1.3.0 review (round 2026-12-03-v1x-review-r8)

- **Two older `finally` blocks that can replace an error in flight**, the shape the windowing
  controller's `flushThen` fixed in round 8: in `lib/core/template-renderer.js`, the keyed
  reorder's `afterMoves()` (an `onReorder` hook such as `keepScroll`) and a host attribute
  rule's write. Each needs two faults in one update (a throwing keyed reconcile and a throwing
  `onReorder`; a third-party accessor whose setter throws and a throwing host rule) and costs
  one lost error report, with no wrong DOM - by reading, not measured. The rule: the drain's
  first error reaches the caller, and a later one goes to a timer.

## 1.4: deferred from the r9 field model (2026-12-04)

**Source.** The owner's words, 2026-12-04, turns 7 and 8 of the field-model discussion.

**Owner, turn 8:** "Let's log the svelte v5 features to the v1.4 backlog and consider enhancements
then, and keep the distinction we have now of x-model and value+on-change are different. I'd take the
same style syntax svelte v5 uses wholesale most likely."

**What 1.3 keeps:** x-model is controlled, and `value=` + `on-change` is uncontrolled.

The features below are from recall of Svelte 5; check them against its docs before designing:
- [ ] **`bind:name`, binding any prop by name.** Examples: `bind:checked`, `bind:selection`,
      `bind:visible`. x-model becomes a legacy alias for `bind:value` that is never deprecated
      (owner, turn 3). This also fixes x-model on cl-datatable and cl-tree, whose `change` is a
      selection, not their `value`.
- [ ] **Function bindings:** `bind:value={() => get(), (v) => set(v)}`. This is the controlled
      spelling for the bindings a literal state path cannot express. The owner names two:
      - a form with a variable number of fields (a row in `each()`);
      - drilling a value through several components without event passing.
- [ ] **`$bindable`-style pass-through.** A wrapper component re-exposes a bindable prop, so `bind:`
      chains through layers. In 1.3 a wrapper x-models its inner field onto its own state.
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
- [ ] **`cl-input-mask`: a rejected clear seems to leave the field empty.** By reading, not run: clear a
      complete value, blur, and have the page's `change` listener call `reset('value')`. `reset()` in
      `ui/form/input-mask.js` re-seeds only when every slot is filled, so an emptied field is not put back to
      the page's value. A partial draft staying is documented; an emptied one is not. Start with a real-key row.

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
- **Types for `reset(name?)` / `state`, and props types for the six untyped `cl-*` tags**
  (owner, 2026-12-05-f3-recheck D1: "Move all to 1.4"; it carries the earlier rulings "One shared
  interface" and "20, plus 6 with full props", 2026-12-05-break-sweep-f3-sweep). Built for 1.3 as
  `ca3fb09` and reverted by `aac314d`: `ClResettable` intersected into 26 tag-map entries;
  `ClCodeEditorProps`, `ClInplaceProps`, `ClOtpProps`, `ClRatingProps`, `ClCodeRunnerProps`,
  `ClSegmentedProps`; fixtures `tests/types/cl-reset.ts`, `cl-six.ts`. Until then a TS reader of
  `el.state.value` (the 1.3 note, Upgrading 6) gets TS2339 and casts, as on 1.2. Known before it
  ships again:
  - Any change to an existing tag-map entry's type is TS2717 for an app that re-declares that tag
    in its own `HTMLElementTagNameMap` - all 26 entries, not only the six new ones. The note's
    `componentlib.d.ts` paragraph lists the other type changes that no longer compile; this one
    belongs there with them.
  - `cl-segmented` reads options as `{ value, label?, icon? }`, a string or a number
    (`normalize()`, `ui/selection/segmented.js:8-14`; a missing label falls back to the value), not
    as `SelectOption` (required `label`, a per-option `disabled` it drops).
  - `SelectOption` requires `label` and types a per-option `disabled`; `cl-dropdown` and
    `cl-multiselect` read the label through `optionlabel` and neither reads a per-option
    `disabled`. Changing `SelectOption` is a type change for apps compiling against 1.2's.
  - `ClRadioButtonProps` types `options`, `optionlabel` and `optionvalue`, but `cl-radio-button` is
    one radio (`static props`: `value`, `modelvalue`, `name`, `disabled`, `label`); the entry has
    been wrong since 1.2.
  - `reset('unknown')`: `cl-checkbox` and `cl-input-number` ignore the name and resync
    (`ui/form/checkbox.js:31`, `ui/form/input-number.js:198`), where `resetLinked` throws
    (`lib/utils.js:1161`) - one `ClResettable` contract covers two behaviours.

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

- [ ] **Count nested mounts toward the stop.** A recursive fan-out in `mounted()` (each mount adds
      more children) is counted on neither 1.3-rc1 nor 1.3.0: children queued from inside a
      running settle job never find the queue empty, so they are never a counted pass (8,000 jobs,
      2 counted, `zz-fable-arch-uncounted.test.js`). It yields on the one-second clock and is never
      stopped. Owner: "Known limit, 1.4 backlog".
- [ ] **One yield warning per awaited loop, not one per yield.** A loop over `await nextRender()`
      logs a warning at every yield (59 in a 30,000-round blink), because the quiet task end that
      releases its `nextRender()` also resets the yield streak. Keeping the streak across the
      release hung the "echo 1 hop + loop" row in the Fable reader's try (`fable-arch.md` finding
      1), so it needs its own design.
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

- [ ] **Land the attribute-matrix harness fix.** On v1.2.0 the matrix is green: 3,528 cells, 0
      disagreements. On 1.3 its 25,820 disagreements come from the harness, not the framework. It
      walks every cell in one task, and past 1,000 passes in a task 1.3 yields, so every later
      `flushSync()` returns without flushing (docs/reactivity.md, "What flushSync guarantees").
      Its log filter did not match the yield warning. With a task between jobs (branch
      `spike/1.4-attrmatrix`, tests only) 1.3.0 is green too and the empty baseline stands. Until
      it lands the matrix gates nothing.
- [ ] **Add the matrix axis for D5's default-prop branch.** `lib/core/template-renderer.js:2093`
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
- [ ] **A list update during a drag wipes the drag classes** (`dragging`, `drag-over`) in a windowed list:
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
- [ ] **The capture lint does not know names read from `this.props`.** One captured by a `contain()` is
      not reported. Older than this round.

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
