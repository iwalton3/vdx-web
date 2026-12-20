# Reactive State Management

Complete guide to the reactivity system, stores, and computed properties.

## Table of Contents

- [Reactive State](#reactive-state)
  - [Automatic Render Batching](#automatic-render-batching)
  - [nextRender() - Waiting for the DOM](#nextrender---waiting-for-the-dom)
  - [flushSync() - Synchronous Rendering](#flushsync---synchronous-rendering)
  - [flushRenders() - For Testing](#flushrenders---for-testing)
- [Effect System](#effect-system)
  - [createEffect with Cleanup](#createeffect-with-cleanup)
  - [Effect Ownership](#effect-ownership)
  - [createRoot for Scopes](#createroot-for-scopes)
  - [Error Handling](#error-handling)
- [Critical Gotchas](#critical-gotchas)
  - [Large Arrays - untracked()](#untracked---skip-reactive-proxying)
  - [versionedList() - Reactive Structure, Raw Items](#versionedlist---reactive-structure-raw-items)
- [Stores](#stores)
  - [Class Stores (Store)](#class-stores-store)
  - [createStore() - Factory Stores](#createstore---factory-stores)
- [Computed Properties](#computed-properties)
- [Memo](#memo)
- [Memoize (Argument-Based)](#memoize-argument-based)
- [Watch](#watch)
- [Dark Theme](#dark-theme)
- [Notifications](#notifications)

## Reactive State

State changes automatically trigger re-renders through Vue 3-style proxy-based reactivity:

```javascript
state = {
    count: 0
};

increment() {
    this.state.count++; // Auto re-renders
}
```

### How Reactivity Works

1. **Proxy-based** - State wrapped in reactive proxies
2. **Automatic tracking** - Dependencies tracked during render
3. **Efficient updates** - Only changed components re-render
4. **Deep reactivity** - Nested objects are automatically reactive
5. **Automatic batching** - Multiple state changes in the same function are batched into a single render

```javascript
state = {
    user: {
        name: 'Alice',
        settings: {
            theme: 'dark'
        }
    }
};

updateTheme() {
    // Deep reactivity - this triggers re-render
    this.state.user.settings.theme = 'light';
}
```

### Automatic Render Batching

Multiple state changes within the same synchronous execution are automatically batched into a single render:

```javascript
updateMultiple() {
    // All these changes result in ONE render, not three
    this.state.a = 1;
    this.state.b = 2;
    this.state.c = 3;
    // Effects run after this function completes (via queueMicrotask)
}
```

This batching happens automatically via `queueMicrotask`, so renders are deferred until the current synchronous code completes. This is similar to React 18's automatic batching. The DOM writes they queue are committed on the microtask after that, before the browser paints - see [the timing contract](#what-flushsync-guarantees).

### nextRender() - Waiting for the DOM

When you need to touch the DOM your state change just produced - focus an element that was just made visible, scroll to a row that was just added, measure something after an update - the default tool is `await nextRender()`. It resolves after the effect flush AND the DOM commit, **including newly mounted conditional branches**:

```javascript
import { defineComponent, Component, html, when, nextRender } from './vdx/lib/framework.js';

class MyComponent extends Component {
    state = {
        showInput: false
    };

    async showAndFocus() {
        this.state.showInput = true;
        await nextRender();               // DOM committed, new branches mounted
        this.querySelector('input').focus();
    }

    template() {
        return html`
            <button on-click="showAndFocus">Show Input</button>
            ${when(this.state.showInput, html`
                <input type="text">
            `)}
        `;
    }
}

defineComponent('my-component', MyComponent);
```

**Key points:**
- If no flush is pending, one is scheduled - `mutate; await nextRender()` always works.
- Waits through `mounted()` hooks of newly mounted children: state they write during `mounted()` is rendered by the time the promise resolves.
- Newly mounted conditional branches are present when the promise resolves, including a component that switched to a different whole template (as after `flushSync()`: see [What flushSync guarantees](#what-flushsync-guarantees)).
- Also available as `this.nextRender()` on components. It delegates to the global function - rendering is globally batched, so there is no per-component variant.
- Prefer `this.querySelector(...)` over `this.refs` for nodes in a freshly shown branch (see [Refs in components.md](components.md#refs-dom-references)).
- To wait for a **child component** (including one whose definition lazy-loads), use `this.whenMounted('child-tag')` instead - see [components.md](components.md#waiting-for-the-dom-nextrender--whenmounted).

### flushSync() - Synchronous Rendering

`flushSync()` forces the pending render to commit before it returns. Use it for genuinely **synchronous** needs - code that must read the result before it returns, such as measure-after-write sequences or a scroll handler that measures the rows it just rendered. For ordinary "update then touch the DOM" flows, prefer `await nextRender()`.

```javascript
import { defineComponent, Component, html, flushSync } from './vdx/lib/framework.js';

class MyList extends Component {
    state = { items: [] };

    addItemAndScroll(newItem) {
        flushSync(() => {
            this.state.items.push(newItem);
        });
        // Scroll to bottom after item is rendered
        this.refs.container.scrollTop = this.refs.container.scrollHeight;
    }
}

defineComponent('my-list', MyList);
```

#### What flushSync guarantees

It renders until nothing is pending: the change, the child
components it reaches through props (and their children), the `when()` branches they show, and a
component whose `template()` switches to a *different whole template*
(`return a ? html\`...\` : html\`...\``) are all in the DOM when it returns, refs included, and
the `mounted()` hooks of the components the flush created have run. (On 1.2, `mounted()` ran on a
microtask after it returned, and a whole-template switch mounted on a microtask.) Use
`await nextRender()` whenever you don't need synchronous rendering.

One boundary: in a task that has already rendered a lot - past 1,000 flushes, or a second of
rendering - the rest is held for the next task (a yield, see **The loop stop**). `flushSync()`
still returns its callback's value, but the DOM is not current when it returns, and a measurement,
`focus()` or `scrollTop` read after it sees the old DOM. `await nextRender()` waits for the held
work.

Order: `flushSync()` first runs the `mounted()` hooks (and other continuations) that were queued
before it was called, then the pending effects and the commit, as the microtask path would. So
the hooks queued before the `flushSync()` run before the effects queued after them: a component
connected before a `flushSync()` runs `mounted()` before that flush's effects (on 1.2, after
them).

A second boundary: a `flushSync()` called from a `propsChanged` while a commit is running. Its
own writes are in the DOM when it returns, and so is any waiting component it wrote again (all
of that component's props, as one batch); other components still waiting in the running commit
are written after the handler returns, in the same commit. Such calls nested more than 10
deep, counting the outermost flush (the commit's, a `flushSync()` or an awaited `nextRender()`),
do not nest further: they return without flushing and the enclosing flush finishes their work,
with one `console.error` when the outermost flush ends (`flushSync nested more than 10 deep -
finished without nesting further`).

**The loop stop.** The framework runs three loops: the effect flush (each pass runs the
effects pending at its start, renders included), the commit (each pass writes the pending DOM
updates and delivers props), and the settle queue (`mounted()` hooks and the other continuations
that run after a commit). A circuit breaker counts each of them once per pass, never per
component or effect. It has two kinds of limit:
- **Yields, which are never fatal.** When one loop runs past 1,000 passes in one task, or for a
  second from its 20th pass, the rest of the work continues in the next task, with one
  `console.warn` (`[VDX] ... the rest continues in the next task`). The browser gets a turn in
  between: it paints and runs input. Time only ever yields: a breakpoint, an `alert()` or a slow
  device can make work yield sooner, never stop it. In the settle queue the `mounted()` hooks one
  render queues are one pass, so one render mounts any number of components without a yield, but
  the second is timed over every hook: a render whose hooks take longer yields partway, and work
  that keeps mounting fresh batches yields about once a second, sometimes two. What this means for
  `flushSync()` is under
  **What flushSync guarantees**; `await nextRender()` waits for the held work.
- **The stop.** 50,000 passes of the three loops together, without the framework once ending a
  task with nothing left to do, is a loop, and it is stopped. Finite work goes quiet when it is
  done, however many tasks it yields across; a loop does not. A loop with no work per pass is
  stopped in about 20 to 150 ms; one at 11 ms a pass takes about nine minutes, and after 10
  yields and 10,000 passes logs one `console.error` that it is probably a loop
  (`[VDX] the framework has not settled after ...`), which stops nothing. In the settle queue the
  `mounted()` hooks one render queues count as one pass, and a chain, each job queued by the one
  before (a `mounted()` that mounts the next component, say), counts each link.

  Whether a task ends quiet decides it. A loop that lets the framework go quiet between steps -
  it awaits a timer, a frame or `nextRender()` - is never stopped, however much it builds: an
  animation blinking a component on and off is such a loop. A loop that never lets a task end
  quiet is stopped, including one that pages in fresh batches of components from a promise a
  `mounted()` resolves.
- **The depth cap.** A chain 1,500 links deep is stopped, with no count; so is a finite chain that
  long, such as rows each added from the previous row's `mounted()`. A chain counts each link, so
  it yields at 1,000 links, and such a chain is stopped in the task after its first yield.

A turn is a `setTimeout`, `requestAnimationFrame` or event callback between rounds. Input from the
user is always a turn, however many events are queued: a key, pointer, mouse or touch press or
release, a wheel or trackpad scroll, or text input (`keydown`, `keyup`, `pointerdown`, `pointerup`,
`mousedown`, `mouseup`, `touchstart`, `touchend`, `wheel`, `compositionend`, and `beforeinput` for
text typed, dictated, pasted or committed by an IME). An event a script dispatches is not, nor is `click` or `input`: a script's
`label.click()`, `checkbox.click()` or `execCommand()` fires those as trusted. An `await` of a
promise that is already resolved is not a turn either, and neither is `await nextRender()` itself.
But in a task that has yielded, `nextRender()` resolves only when a task ends with the framework
quiet, one task later than it would before the yield, so a loop that awaits it starts each step on
a fresh count and is never stopped. Such a loop logs one `console.warn` in all, at its first yield.
While it runs, a yield elsewhere on the page logs no warning of its own; one after the loop ends
does. While another loop keeps every task from ending quiet, a `nextRender()` waiter in a task that
has yielded waits for that loop's stop. A loop that runs none
of the three - a synchronous recursion, or the app's own microtasks writing nothing that renders -
is not counted. Three things hide a turn, so that several tasks of finite work count as one run:
it then yields sooner, and can log the escalation line:
- where `scheduler.postTask` is missing (Safari), tasks queued before the count began count as one
  turn; where it exists, so do tasks the app queued at `'user-blocking'` priority before the count
  began;
- `await scheduler.yield()` inside a task the app runs at `'user-blocking'` priority is not a turn:
  the continuation runs ahead of the framework's own check for one (Chrome 129+);
- a capture listener on `window`, registered before the framework's first render, that calls
  `stopImmediatePropagation()` on these input events hides the turn.

When a loop is stopped:
- `[VDX] loop stopped: ...` is logged, naming which of the three loops ran last and no component,
  and the `Error` is thrown on a timer, where `window.onerror` sees it. It is never thrown to a
  caller: a `flushSync()`, `flushRenders()` or the windowing controller's `refresh()` that ran the
  loop returns, and the code after it runs in the same task. The stop calls no `renderError()`, and
  a `flushSync()` inside a `template()` that meets it does not put the component in its error
  state;
- a handler given to `onLoopStop(fn)` is called with the error, on a timer (see the
  [API reference](api-reference.md#onloopstopfn)); without one, or when it throws or its promise
  rejects, the built-in message is shown at the top of the page, in the top layer where the
  browser has the Popover API (a modal dialog opened later covers it): "A critical error in the
  application occurred. If you are an end user, try reloading the page or contact the website
  owner if this continues. (Details are in the console.)" It is one element,
  `[data-vdx-loop-stop]`, and it stays until reload; the app may remove it;
- every pending effect, render, prop write and `mounted()` hook is dropped, and so is every queued
  `propsChanged` call, for an element detached or not: its value stays stored. The rest of a
  running `propsChanged` batch is not delivered ("every handler runs", below, is the rule for
  errors). Native DOM writes still apply, and a pending `await nextRender()` resolves.

A stop names and disposes nothing, so every count starts over after it and **a restart is stopped
again by the same rule**: code that writes again after each stop - a handler that writes again
after its `flushSync()`, a loop of writes and `await nextRender()` over an echo that never
settles, a microtask the app queued before the stop - is stopped again each time, on a fresh
count. Between stops it yields, so the page stays responsive, but it behaves badly until the app
stops writing. Work begun after a stop runs: a component created after it mounts and renders, a
write to a component that looped renders it again, and a router can navigate (from `onLoopStop`,
for example). Anything else about the page is undefined: reload.

Known limits:
- a loop in the page's first task, ahead of the component that calls `enableRouting()`: no router
  starts. Enable the router on a plain outlet before any component mounts, or reload;
- an error page whose own render loops: your handler is called for each of its stops (see the
  restart above), and the built-in message does not show. Keep the error page plain;
- an effect that reads a getter (`computed()`, a class getter) whose source the loop wrote in its
  last round, and is still pending when the stop comes: it is dropped with the rest, and it stays
  stale - later writes to that source do not run it again - until something reads the getter;
- a recursive fan-out in `mounted()` - each mount adding more children, whose `mounted()` adds
  more - is not counted: hooks queued while a hook runs never find the settle queue empty, so they
  are never a pass of their own. It is never stopped. It yields about once a second, so the page
  is not hung;
- a recursive fan-out rendered from state - each component's template renders children whose
  templates render more - is never stopped either, because each level is finite work that goes
  quiet. A tree of 400,000 of them took 15.8 s, with a worst gap of 8.1 s between turns (an earlier
  measurement, not re-run for 1.4);
- an endless loop over `await nextRender()` (`while (on) { write(); await nextRender(); }`) is
  never stopped: each step lets a task end quiet. Its cost is high when each round renders a lot.
  Measured on one machine (2026-12-20), with 3,000 rows re-rendered per round, the page painted
  about 1 frame a second and answered clicks after a median of about 0.7 s (up to about 1.1 s); the
  same work driven by `requestAnimationFrame` ran at 30 frames a second with clicks answered in
  about 13 ms. Drive an endless animation with `requestAnimationFrame`, not `nextRender()`;
- after a yield, held work resumes in the framework's order, not the order it was asked for: an
  effect can run before an earlier component's `mounted()`, and the app's own microtasks after a
  child's `mounted()`. Every hook still runs once, and effects read the final state;
- a pass already running when a yield is decided finishes first: its sibling effects run and its
  commit applies its writes;
- a page heavy enough to yield can tear what the user types: a field bound one way
  (`value="${...}"`, on a native field or a wrapper such as `cl-input-text`) whose page write is
  held by the yield shows that older value over what the user typed in between - for example, a
  form's state bound into a thousand components that all update at once. `x-model` on a native
  field is not affected. Keep typed input out of renders that heavy (a field should not wait on
  them): give the heavy readers a lagging copy, `debounced()`
  ([performance.md, Heavy readers](performance.md#heavy-readers-a-lagging-copy));
- where `scheduler.postTask` is missing (Safari), a long stream of the app's own tasks can log the
  "probably a loop" escalation line; it stops nothing;
- the browser's own limit on deep trees: a recursion with little work per link - each `mounted()`
  appending the next copy of its component, or writing state that reveals it - can build a tree
  too deep to paint. The 1,500-link cap stops the append shape at 1,500 levels when each link
  adds one element. A link that adds wrapper elements, or the state-write shape (stopped by the
  count), can leave the tab frozen in the browser's paint after the stop. Chrome 158 freezes
  painting nested block elements between 1700 and 1800 levels. That is the browser's limit, not a
  loop the framework runs: reload.

**Doing a lot of rendering in one task.** Setting state and calling `flushSync()` once per row to
measure 500 rows is finite work, and it is never stopped. Past 1,000 flushes or a second, though,
the task yields, and the `flushSync()` calls after that return with the DOM not yet current, so
the measurements read stale layout. Yield by time yourself to keep every measurement current:

```javascript
let last = performance.now();
for (let i = 0; i < rows.length; i++) {
    flushSync(() => { this.state.probe = rows[i]; });
    heights.push(this.refs.probe.offsetHeight);
    if (performance.now() - last > 500) {                // the browser gets a turn
        await new Promise(r => setTimeout(r));
        last = performance.now();
    }
}
```

A long loop of renders, such as an animation, belongs on `requestAnimationFrame` or `setTimeout`,
or awaits one of them every few hundred rounds: `nextRender()` does not wait for a frame (so tests
stay fast), so a loop over it alone toggles as fast as the CPU allows and the browser paints only
at the yields. It is never stopped (see **The loop stop**).

Not once per item in a large render, either: each `flushSync()` is two or more passes toward the
stop (three from a `mounted()` hook that writes state and flushes it), so about 17,000 such
hooks are stopped as a loop. Write the state and let the render batch it.

**Long synchronous work.** Keep a long stretch of your own synchronous code - parsing, building a
search index - out of a task that also renders heavily: give it a task of its own
(`await new Promise(r => setTimeout(r))` before it), or move it to a Web Worker. It is never
stopped, but a second of rendering in the same task makes the rest of the task's rendering yield
to the next.

**Errors.** An error thrown in `propsChanged` or in a commit does not stop the rest: every
handler of the batch runs and every write of the commit is made. Then `flushSync()`,
`flushRenders()`, `setProps()` and a direct `el.prop = v` throw the first error to their caller;
a `flushSync()` inside a handler throws into that handler. A `flushSync()` throws the first
`propsChanged` or commit error of everything it drained, from any component, not only those its
callback wrote (as on 1.2). Errors after the first, and those of a commit nobody waited for
synchronously - the commit's, or one during `await nextRender()` - are reported on a timer,
where `window.onerror` sees them; so are the later errors of a `setProps()` or direct set made
inside a running `flushSync()`, which never join that `flushSync()`'s. A render error puts the
component in its error state and an effect error is logged (`[Effect Error]`): neither ever
reaches a caller, as before. The windowing controller's `refresh()` and `scrollToIndex()`
finish their own work (`onRange`, the scroll) before such an error reaches their caller.
A loop stopped while `await nextRender()` is pending makes it resolve after the
`console.error`, with the loop's last values undelivered; an `await nextRender()` begun after
resolves once its own work is committed.

**The timing contract.** After a state or prop write, `await nextRender()` (or
`this.nextRender()`) resolves when `propsChanged` has run and the DOM is current at every
component level - unless a loop was stopped first (see **The loop stop**). Without that,
the write is committed on a microtask after the code that made it - before the next paint, every
level in that commit, and a component's props as one batch: `propsChanged` runs after every prop
of a render is stored. In a task that has yielded (see **The loop stop**), the commit runs in the
next task instead, after the browser's turn. The commit runs in a hidden page too (1.2 waited until the page was
visible). **Wait for a render with `await nextRender()`**, not a bare `requestAnimationFrame` or
`setTimeout`: it also waits for newly mounted branches and their `mounted()` hooks.

**Use `flushSync()` sparingly** - it bypasses batching and forces immediate rendering, which can hurt performance if overused.

### flushRenders() - For Testing

In tests, you may need to verify DOM state immediately after state changes. Use `flushRenders()`:

```javascript
import { flushRenders } from './vdx/lib/framework.js';

// In a test:
component.state.count = 5;
flushRenders();  // Force pending renders to complete
expect(component.textContent).toBe('5');
```

In normal application code, you don't need `flushRenders()` - use `await nextRender()` (or `flushSync()` for genuinely synchronous needs) instead.

## Effect System

The framework uses a fine-grained effect system for reactive updates. Effects track dependencies and re-run when those dependencies change.

### createEffect with Cleanup

Effects can return a cleanup function that runs before the effect re-runs or when it's disposed:

```javascript
import { createEffect, reactive } from './vdx/lib/framework.js';

const state = reactive({ count: 0 });

const { dispose } = createEffect(() => {
    // Setup
    const timer = setInterval(() => console.log(state.count), 1000);

    // Return cleanup function (optional)
    return () => {
        clearInterval(timer);
        console.log('Cleaned up!');
    };
});

state.count = 5;  // Cleanup runs, then effect runs again with new interval

dispose();  // Final cleanup runs, effect stops tracking
```

**When to use cleanup:**
- Clearing timers and intervals
- Removing event listeners
- Canceling network requests
- Cleaning up subscriptions

**In components**, cleanup in `unmounted()` is still recommended for most cases. Effect cleanup is useful for effects that need to reset when their dependencies change.

### Effect Ownership

Effects form a parent-child tree. When a parent effect is disposed, all its children are automatically disposed:

```javascript
const { dispose: disposeParent } = createEffect(() => {
    console.log('Parent running');

    // Child effect - automatically becomes a child of the parent
    createEffect(() => {
        console.log('Child running');
    });
});

// Disposing parent also disposes child
disposeParent();  // Both effects are cleaned up
```

**This is automatic** - effects created while another effect is running become children of that effect. Component effects use this to ensure all template effects are cleaned up when the component unmounts.

### createRoot for Scopes

Use `createRoot()` to create an isolated scope for effects. All effects created inside the callback become children of the root and are disposed together:

```javascript
import { createRoot, createEffect, reactive } from './vdx/lib/framework.js';

const state = reactive({ count: 0 });

// Create a scope for multiple effects
const disposeAll = createRoot(() => {
    createEffect(() => {
        console.log('Effect 1:', state.count);
    });

    createEffect(() => {
        console.log('Effect 2:', state.count * 2);
    });
});

state.count = 5;  // Both effects run

// Dispose all effects in the scope at once
disposeAll();
```

**Use cases:**
- Grouping related effects for batch disposal
- Creating isolated effect scopes in modules
- Testing - easily clean up all effects after each test

### Error Handling

Effects catch errors and report them without breaking other effects. You can set a global error handler:

```javascript
import { setEffectErrorHandler, createEffect, reactive } from './vdx/lib/framework.js';

// Set global error handler
setEffectErrorHandler((error, context) => {
    console.error(`Effect ${context} failed:`, error);
    // context is 'effect' or 'cleanup'
    errorReportingService.report(error);
});

const state = reactive({ value: 0 });

// This effect will error but won't break other effects
createEffect(() => {
    if (state.value > 0) {
        throw new Error('Something went wrong');
    }
});

// This effect continues to work normally
createEffect(() => {
    console.log('Value:', state.value);
});

state.value = 1;
// Error is logged, but second effect still runs
```

**Per-effect error handling:**

```javascript
createEffect(() => {
    // Effect code that might throw
    riskyOperation();
}, {
    onError: (error, context) => {
        // Handle error for just this effect
        console.warn('Expected error:', error);
    }
});
```

**Note:** Errors are caught and reported, but the effect continues tracking dependencies. This prevents one broken effect from cascading failures to unrelated effects.

## Critical Gotchas

### Array .sort() and .reverse() are Atomic

**Good news:** `.sort()` and `.reverse()` on reactive arrays are automatically made atomic and safe!

```javascript
// ✅ Both work correctly now
this.state.items.sort((a, b) => a.time - b.time);  // Atomic - one update
this.state.items.reverse();  // Atomic - one update

// ✅ Also still works (creates a copy)
const sorted = [...this.state.items].sort((a, b) => a.time - b.time);
```

The framework automatically copies, sorts, and commits back in a single operation to prevent infinite loops.

**Safe methods** (return new arrays):
- `.filter()`, `.map()`, `.slice()`, `.concat()` - Always safe, create new arrays

**Mutating methods** (trigger updates):
- `.sort()`, `.reverse()` - Safe, made atomic automatically
- `.push()`, `.pop()`, `.shift()`, `.unshift()`, `.splice()` - OK in event handlers

### Reactive Sets and Maps

**Sets and Maps are automatically reactive!** When you use a Set or Map in reactive state, the framework automatically wraps them to trigger updates on mutations:

```javascript
import { defineComponent, Component, html } from './vdx/lib/framework.js';

class MyComponent extends Component {
    state = {
        selectedIds: new Set(),      // ✅ Auto-wrapped as reactive!
        userScores: new Map()        // ✅ Auto-wrapped as reactive!
    };

    toggleSelection(id) {
        // ✅ Automatically triggers re-render!
        if (this.state.selectedIds.has(id)) {
            this.state.selectedIds.delete(id);
        } else {
            this.state.selectedIds.add(id);
        }
    }

    updateScore(userId, score) {
        // ✅ Automatically triggers re-render!
        this.state.userScores.set(userId, score);
    }

    template() {
        return html`
            <p>Selected: ${this.state.selectedIds.size}</p>
            <p>Alice's score: ${this.state.userScores.get('alice') || 0}</p>
        `;
    }
}

defineComponent('my-component', MyComponent);
```

**Supported operations (all trigger re-renders):**
- Set: `add`, `delete`, `has`, `clear`, `size`, `forEach`, `keys()`, `values()`, `entries()`, `for...of`, `[...set]`
- Map: `set`, `get`, `delete`, `has`, `clear`, `size`, `forEach`, `keys()`, `values()`, `entries()`, `for...of`, `[...map]`

**Batch operations (single trigger for multiple items):**

Use these when adding/removing multiple items to avoid triggering multiple re-renders:

```javascript
// ✅ Set batch operations - triggers once, not N times
this.state.selectedIds.addAll([1, 2, 3, 4, 5]);
this.state.selectedIds.deleteAll([2, 3]);

// ✅ Map batch operations - triggers once, not N times
this.state.userScores.setAll([['alice', 100], ['bob', 85], ['carol', 92]]);
this.state.userScores.deleteAll(['alice', 'bob']);
```

**API:**
- `set.addAll(iterable)` - Add multiple values, returns the set
- `set.deleteAll(iterable)` - Delete multiple values, returns count deleted
- `map.setAll(entries)` - Set multiple key-value pairs, returns the map
- `map.deleteAll(keys)` - Delete multiple keys, returns count deleted

**Opt-out with `untracked()`:**

If you have a large Set/Map that doesn't need reactivity, wrap it with `untracked()`:

```javascript
import { defineComponent, Component, html, untracked } from './vdx/lib/framework.js';

class MyComponent extends Component {
    state = {
        // Large Set - not reactive, must reassign to trigger updates
        cachedIds: untracked(new Set()),
    };

    updateCache(newIds) {
        // Must reassign to trigger re-render
        this.state.cachedIds = untracked(new Set(newIds));
    }
}

defineComponent('my-component', MyComponent);
```

**Advanced: Manual wrapping with `reactiveSet()` / `reactiveMap()`:**

These explicit functions are available for advanced use cases (e.g., creating reactive collections outside of component state):

```javascript
import { reactiveSet, reactiveMap, createEffect } from './vdx/lib/framework.js';

// Create reactive collections outside components
const globalSelectedIds = reactiveSet([1, 2, 3]);
const globalScores = reactiveMap([['alice', 100]]);

// Effects will track and re-run on changes
createEffect(() => {
    console.log('Selected count:', globalSelectedIds.size);
});

globalSelectedIds.add(4);  // Effect re-runs
```

### Safe Array Mutations

**OK in event handlers** (not during render):
```javascript
addItem(item) {
    // ✅ OK - Mutation in event handler
    this.state.items.push(item);
}

removeItem(index) {
    // ✅ OK - Mutation in event handler
    this.state.items.splice(index, 1);
}
```

**NOT OK in template getters:**
```javascript
// ❌ WRONG - Called during render: sorts the state array in place, a state write during render
getSortedItems() {
    return this.state.items.sort((a, b) => a.time - b.time);
}

// ✅ CORRECT - Create copy first
getSortedItems() {
    return [...this.state.items].sort((a, b) => a.time - b.time);
}
```

### Array Iteration is O(1)

Array index access is optimized to track `length` instead of individual indices. This means iterating over large arrays during rendering is efficient:

```javascript
// Iterating 2000 items creates 1 dependency (on 'length'), not 2000
each(this.state.items, item => html`<div>${item.name}</div>`)
```

You no longer need `untracked()` just for array iteration performance.

### untracked() - Skip Reactive Proxying

Use `untracked()` when you want to **completely skip reactive proxying** for an object:

```javascript
import { defineComponent, Component, html, untracked } from './vdx/lib/framework.js';

class PlaylistView extends Component {
    state = {
        // Skip proxying: 2000 items × 50 properties = expensive
        songs: untracked([]),

        // Normal reactivity for simple values
        currentIndex: 0
    };

    loadSongs(newSongs) {
        // Reassign to trigger update (items aren't individually reactive)
        this.state.songs = newSongs;
    }
}

defineComponent('playlist-view', PlaylistView);
```

**When to use `untracked()`:**
- Large arrays where items have many properties you never read individually
- Third-party objects with custom getters/proxies (avoid double-proxying)
- Immutable API responses where you replace the whole object on change

**When NOT to use:**
- Normal arrays - iteration is already O(1)
- Objects where you need `item.property = value` to trigger updates
- Form data with two-way binding on nested properties

**How it works:**
1. Mark a key with `untracked()` in your initial state
2. Future assignments to that key are auto-untracked
3. Items aren't wrapped in reactive proxies
4. Must reassign the whole array/object to trigger updates

> **Frozen objects:** auto-untracking works by defining a hidden marker property on the assigned value, which throws for `Object.freeze()`d objects. If you assign frozen data to an untracked key, call `untracked(obj)` on it *before* freezing (already-marked objects are skipped).

### versionedList() - Reactive Structure, Raw Items

For large arrays you mutate **in place**, `versionedList()` is the preferred middle ground between full reactivity and `untracked()`. It wraps a raw array in a thin proxy: structural edits (mutating methods like `push`/`splice`/`sort`, index or length writes, `delete`) bump a single reactive version, and reads of `length`, numeric indices, and iteration subscribe to it. Items are returned **raw** - item fields are not proxied or tracked, which is the same performance contract as `untracked()`:

```javascript
import { defineComponent, Component, html, versionedList } from './vdx/lib/framework.js';

class PlaylistView extends Component {
    state = {
        songs: versionedList([]),   // structure reactive, items raw
        currentIndex: 0
    };

    addSong(track) {
        this.state.songs.push(track);        // structural edit -> auto version bump
    }

    moveSong(from, to) {
        const [song] = this.state.songs.splice(from, 1);
        this.state.songs.splice(to, 0, song);  // re-renders, no manual counter
    }

    renameSong(i, title) {
        this.state.songs[i].title = title;   // item fields NOT tracked...
        this.state.songs.touch();            // ...bump manually
    }

    loadSongs(newSongs) {
        this.state.songs.replace(newSongs);  // wholesale swap, single bump
    }
}

defineComponent('playlist-view', PlaylistView);
```

**Wrapper API** (everything else behaves like the array):
- `.touch()` - manual version bump, for in-place item-field edits
- `.replace(arr)` - replace all contents in one operation with a single bump (safe at 100k+ items, where spreading `push(...arr)` would overflow the call stack)
- `.version` - the reactive version integer; rarely read directly (its main use is `memoEach` keys like `item.id + ':' + list.version` - see [performance.md](performance.md#choosing-a-memoeach-invalidation-strategy))

**Differences from a plain array.** The read methods (`map`, `filter`, `slice`, `find`, `values()`, ...) subscribe once and then run `Array.prototype`'s method on the backing array, so:
- A callback's third argument (`list.map((item, i, arr) => ...)`) is the backing array, not the list.
- `list.map !== Array.prototype.map` - the read methods are the list's own wrappers.
- A write through that third argument (`arr.push(x)`, `arr[i] = x`) is not seen: nothing re-renders. Write through the list.
- An own method assigned on the list (`list.map = ...`) is never called, and `list.map.call(other, fn)` maps the list, not `other`.
- An index getter you define on the list (`Object.defineProperty(list, '0', { get() { ... } })`) runs with the backing array as `this`.

`versionedList(arr)` copies `arr`: later writes to `arr` itself are not seen.

This packages the older hand-rolled "untracked array + manual version counter" pattern into an object that can't be half-applied - no forgotten bump, no forced version read, no forgotten windowing refresh. Windowing integration is automatic: `count: () => this.state.songs.length` is now a reactive read, so `createWindowing` picks up structural changes with no manual `refresh()` call.

**Choosing between the two escape hatches:**
- `untracked()` - data you update by **replacing the whole value** (immutable API responses, snapshots)
- `versionedList()` - large lists you **mutate in place** (push, splice, drag-reorder)

### memoEach() for Cached Rendering

For large lists, use `memoEach()` to cache rendered items:

```javascript
import { defineComponent, Component, html, memoEach } from './vdx/lib/framework.js';

class SongList extends Component {
    state = {
        songs: [],  // Normal reactive array is fine now
        visibleStart: 0,
        visibleEnd: 50
    };

    template() {
        const visible = this.state.songs.slice(
            this.state.visibleStart,
            this.state.visibleEnd
        );

        return html`
            ${memoEach(visible, song => html`
                <div class="song">${song.title}</div>
            `, song => song.uuid)}
        `;
    }
}

defineComponent('song-list', SongList);
```

`memoEach()` caches rendered templates so unchanged items don't re-render. Combined with O(1) array tracking, large lists are efficient by default.

### withoutTracking() - Read Without Creating Dependencies

Use `withoutTracking()` to read reactive state without creating a dependency. The effect won't re-run when those values change.

```javascript
import { defineComponent, Component, withoutTracking } from './vdx/lib/framework.js';

class MyComponent extends Component {
    state = { count: 0, name: '' };

    mounted() {
        // Read initial value without tracking - effect won't re-run when count changes
        const initialCount = withoutTracking(() => this.state.count);
        console.log('Initial count:', initialCount);
    }

    logState() {
        // Log without creating dependencies
        withoutTracking(() => {
            console.log('Current state:', this.state.count, this.state.name);
        });
    }
}

defineComponent('my-component', MyComponent);
```

**When to use `withoutTracking()`:**
- Reading initial values in `mounted()` without subscribing to changes
- Logging/debugging without affecting reactivity
- Accessing state in event handlers where you don't want to create effect dependencies

### untracked() vs withoutTracking() - Key Differences

| | `untracked(obj)` | `withoutTracking(fn)` |
|---|---|---|
| **What it does** | Marks object to prevent deep proxying | Temporarily disables dependency tracking |
| **Scope** | Permanent (object-level) | Temporary (during fn execution) |
| **Use case** | Large arrays/objects | Reading without subscribing |
| **Affects** | How the object is stored | How reads are tracked |

```javascript
// untracked() - object won't be deeply proxied
state = {
    songs: untracked([])  // Array items won't become reactive proxies
};

// withoutTracking() - reads won't create dependencies
mounted() {
    const value = withoutTracking(() => this.state.count);  // No dependency on count
}
```

## Stores

Stores hold reactive state shared across components, with pub/sub and optional localStorage persistence. There are two authoring forms: **class stores** (extend `Store` - the primary form for new code) and the older **`createStore()` factory**. Both wire into components via `static stores` and coexist in the same app.

### Class Stores (Store)

Author stores as classes: methods on the instance, reactive data in `this.state`, ordinary fields for non-reactive internals (audio nodes, sockets):

```javascript
import { Store } from './vdx/lib/framework.js';

class UserStore extends Store {
    constructor() {
        super();
        this.state = { name: '', capabilities: [] };   // reactive, like a component
    }

    _client = new ApiClient();   // plain field: NOT reactive

    async logout() {
        await this._client.logout();
        this.state.name = '';
    }

    get isAdmin() {              // getter -> cached computed
        return this.state.capabilities.includes('admin');
    }
}

export const userStore = new UserStore();
```

**State promotion.** The first `this.state = {...}` assignment wraps the object reactively and promotes each top-level key onto the instance as a forwarding accessor (`userStore.name` reads/writes `userStore.state.name`). Existing template syntax is unchanged - and state fields, computed getters, AND methods now all hang off the same object:

```javascript
class MyComponent extends Component {
    static stores = { user: userStore };

    template() {
        return html`
            <p>${this.stores.user.name}</p>
            ${when(this.stores.user.isAdmin, () => html`<admin-tools></admin-tools>`)}
            <button on-click="${() => this.stores.user.logout()}">Log out</button>
        `;
    }
}
```

**Rules:**

- **Assign `this.state` in the constructor - never as a class field.** A `state = {...}` CLASS FIELD uses `[[Define]]` semantics, silently shadowing the reactive setter and skipping the reactive wrapping entirely. The framework detects this and **throws at first use**:

  ```javascript
  // ❌ THROWS at first use - class field bypasses the reactive setter
  class BadStore extends Store {
      state = { count: 0 };
  }

  // ✅ CORRECT - assign in the constructor
  class GoodStore extends Store {
      constructor() {
          super();
          this.state = { count: 0 };
      }
  }
  ```

- **Declare top-level keys up front.** Keys added later are reactive but not promoted onto the instance - reach them via `store.state.x`. (Same discipline as component state.)
- **Collisions throw at construction.** A state key that would shadow an existing member - a method, a getter, or a reserved name (`state`, `subscribe`, `set`, `update`, `dispose`) - throws immediately, loud and early. Rename the state field or the member.
- **`subscribe()` before the first `this.state = {...}` assignment throws** - there is nothing reactive to track yet, so the subscriber could never fire. Seed state in the constructor first.
- **Getters are cached computeds** - lazy, invalidated synchronously on dependency writes, never stale. A getter that tracks no reactive dependency at all is re-evaluated on every read instead of cached. A setter paired with a getter is ignored with a warning - computed store getters are read-only.
- **Methods are auto-bound** to the instance, so `on-click="${store.add}"` works detached.
- Subsequent `this.state = {...}` assignments merge into the existing reactive state (like `set()`), keeping the promoted accessors valid.

Class stores keep the full store API: `subscribe(fn)` returns an unsubscribe function (fine-grained - the callback re-runs only when state it actually reads changes), plus `set(newState)`, `update(fn)`, and `dispose()` (disposes the computed getters; rarely needed since stores are usually singletons).

### createStore() - Factory Stores

The older factory form. It still works unchanged and coexists with class stores; the key practical difference is that its methods are defined in the initial state object, so they live on `.state`:

```javascript
import { createStore } from './vdx/lib/framework.js';

const counterStore = createStore({
    count: 0
});
```

### Using Factory Stores in Components

For factory stores, always call methods on `store.state`, not the original object (class store methods live on the instance instead):

```javascript
import login from './auth/auth.js';

class MyComponent extends Component {
    // this.stores.login is the store's reactive state: template reads track it, and the
    // framework cleans up at unmount - no subscribe(), no copy into this.state
    static stores = { login };

    template() {
        return html`<p>${this.stores.login.user ? this.stores.login.user.name : 'Signed out'}</p>`;
    }

    async logoff() {
        // ✅ Call methods on .state (this.stores.login is the same object)
        await login.state.logoff();
    }
}

export default defineComponent('my-component', MyComponent);
```

### Store Methods

**subscribe(callback)** - Runs the callback now and again whenever the state *it reads* changes (it is an effect: a callback that reads no key, like `s => this.data = s`, never runs again). Factory stores pass the state; class stores pass the store instance (equivalent reads in practice, since state keys are promoted onto it):
```javascript
const unsubscribe = myStore.subscribe(state => {
    console.log('count:', state.count);  // Runs now, then whenever count changes
});

// Later: cleanup
unsubscribe();
```

**set(newState)** - Merge new values into state (keys not in `newState` are kept):
```javascript
myStore.set({ count: 10 });
```

**update(fn)** - Update state via function:
```javascript
myStore.update(state => ({
    ...state,
    count: state.count + 1
}));
```

### localStorage Persistence

```javascript
import { localStore } from './vdx/lib/utils.js';

// Create persistent store (automatically syncs to localStorage)
const userPrefs = localStore('user-prefs', { theme: 'light' });

// Subscribe to changes
userPrefs.subscribe(state => {
    console.log('Theme:', state.theme);  // reads theme, so it re-runs when theme changes
});

// Update store (automatically persists)
userPrefs.state.theme = 'dark';
```

**Note:** `localStore()` creates a reactive store that automatically:
- Loads initial state from localStorage (key `vdx_<name>`; claim your own prefix with `setLocalStorePrefix()` before creating stores, or `window.__VDX_LS_PREFIX` in a pre-module script)
- Saves changes to localStorage on every update
- Handles errors gracefully

## Computed Properties

The framework provides `computed()` for creating reactive computed values that automatically track dependencies:

```javascript
import { computed, reactive } from './vdx/lib/framework.js';

const state = reactive({ a: 1, b: 2 });

// Create a computed value - dependencies are auto-tracked
const sum = computed(() => state.a + state.b);

console.log(sum.get()); // 3

state.a = 5;
console.log(sum.get()); // 7 (automatically recomputed)

// Clean up when done
sum.dispose();
```

**Key features:**
- **Automatic dependency tracking** - No need to list dependencies manually
- **Lazy evaluation** - Only recomputes when `get()` is called and dependencies have changed
- **Always consistent** - Invalidation happens synchronously on dependency writes, so reading a computed immediately after a mutation is never stale (safe for "mutate then emit event with derived value" patterns)
- **Cleanup** - Call `dispose()` when no longer needed to stop tracking

### A value that follows another until written: linked()

A component's state field can follow a value - usually a prop - until the component writes it:
`state = { value: linked(() => this.props.value) }` (from `lib/utils.js`). Reading it tracks
what it follows, writing it is an ordinary state write, and `delete this.state.value` follows
again. It is the writable counterpart of a getter; see
[components.md](components.md#values-the-user-and-the-page-share-linked).

### Using Computed Values in Components

The easiest way is a `get` accessor - lifecycle (creation, disposal) is handled automatically and values are exposed as plain instance properties:

```javascript
import { defineComponent, Component, html } from './vdx/lib/framework.js';

class CounterSum extends Component {
    state = { a: 1, b: 2 };

    get sum() { return this.state.a + this.state.b; }

    template() {
        return html`
            <div>
                <input type="number" x-model="a">
                <input type="number" x-model="b">
                <p>Sum: ${this.sum}</p>
            </div>
        `;
    }
}

defineComponent('counter-sum', CounterSum);
```

Computed properties are lazy and cached (the getter only re-runs when a dependency changed and the value is read again), invalidate on state, store, and prop changes, and are disposed on unmount. (In the legacy options format, the equivalent is the `computed: { sum() {...} }` option, which requires plain functions rather than `get` accessors.)

## Memo

The `memo()` function memoizes a function result based on explicit dependencies. Pass a **function returning the dependency array** - it is re-evaluated on every call, so current state is compared each time:

```javascript
import { memo } from './vdx/lib/framework.js';

// Memoize based on explicit dependencies
const expensiveRender = memo(() => {
    console.log('Computing...');
    return someExpensiveOperation();
}, () => [this.state.items, this.state.filter]);

expensiveRender(); // Logs "Computing..."
expensiveRender(); // No log - uses cached result
// After this.state.items is reassigned:
expensiveRender(); // Logs "Computing..." - dependency changed
```

**Use case:** When you need explicit control over what triggers recomputation.

> **Note:** Passing a plain array (`memo(fn, [dep1, dep2])`) snapshots the values once at creation and never sees later changes. Use the function form for anything reactive.

## Memoize (Argument-Based)

For memoization based on function arguments (not reactive dependencies), use `memoize()` from utils:

```javascript
import { memoize } from './vdx/lib/utils.js';

class ProductList extends Component {
    state = {
        items: [...], // 1000 items
        searchQuery: '',

        // Memoize based on arguments passed at call time
        filteredItems: memoize((items, query) => {
            console.log('[Memoize] Filtering...');  // Only logs when args change!
            return items.filter(item =>
                item.name.toLowerCase().includes(query.toLowerCase())
            );
        })
    };

    template() {
        // Pass current values as arguments - cached if same as last call
        const filtered = this.state.filteredItems(
            this.state.items,
            this.state.searchQuery
        );

        return html`
            <input type="text" x-model="searchQuery" placeholder="Search...">
            <div>${filtered.length} items found</div>
            <ul>
                ${each(filtered, item => html`
                    <li>${item.name} - $${item.price}</li>
                `)}
            </ul>
        `;
    }
}

defineComponent('product-list', ProductList);
```

**How it works:**
- First call: Executes function and caches result
- Subsequent calls: Returns cached result if arguments haven't changed
- Argument change: Executes function again and updates cache

**Perfect for:**
- Expensive filtering operations
- Sorting large lists
- Complex calculations
- Derived data transformations

**Example with sorting:**
```javascript
import { memoize } from './vdx/lib/utils.js';

state = {
    items: [...],  // 1000 items
    sortBy: 'name',
    sortDirection: 'asc',

    sortedItems: memoize((items, sortBy, direction) => {
        const sorted = [...items].sort((a, b) => {
            if (a[sortBy] < b[sortBy]) return direction === 'asc' ? -1 : 1;
            if (a[sortBy] > b[sortBy]) return direction === 'asc' ? 1 : -1;
            return 0;
        });
        return sorted;
    })
};

template() {
    const sorted = this.state.sortedItems(
        this.state.items,
        this.state.sortBy,
        this.state.sortDirection
    );

    return html`
        <select x-model="sortBy">
            <option value="name">Name</option>
            <option value="price">Price</option>
        </select>
        <button on-click="${() => this.state.sortDirection = this.state.sortDirection === 'asc' ? 'desc' : 'asc'}">
            Toggle Direction
        </button>
        <ul>
            ${each(sorted, item => html`
                <li>${item.name} - $${item.price}</li>
            `)}
        </ul>
    `;
}
```

### Choosing Between computed(), memo(), and memoize()

| Function | Import | Tracks | Best For |
|----------|--------|--------|----------|
| `computed()` | framework.js | Reactive dependencies automatically | Values derived from reactive state |
| `memo()` | framework.js | Explicit dependency array | When you control what triggers recompute |
| `memoize()` | utils.js | Arguments passed at call time | Caching expensive pure functions |

## Watch

The `watch()` function monitors reactive values and executes a callback when they change:

```javascript
import { watch, reactive } from './vdx/lib/framework.js';

const state = reactive({ count: 0 });

// Watch a value and react to changes
const stopWatching = watch(
    () => state.count,  // Getter function returning value to watch
    (newValue, oldValue) => {
        console.log(`Count changed from ${oldValue} to ${newValue}`);
    }
);

state.count = 5;  // Logs: Count changed from 0 to 5
state.count = 10; // Logs: Count changed from 5 to 10

// Stop watching when done
stopWatching();

state.count = 15; // No log - watcher has been disposed
```

### Use Cases

**1. Side Effects on State Changes**
```javascript
mounted() {
    this._unwatch = watch(
        () => this.state.selectedItem,
        async (itemId) => {
            if (itemId) {
                this.state.itemDetails = await fetchItemDetails(itemId);
            }
        }
    );
}

unmounted() {
    if (this._unwatch) this._unwatch();
}
```

**2. Cross-Component Coordination**
```javascript
import cartStore from './cart-store.js';

mounted() {
    this._unwatch = watch(
        () => cartStore.state.items.length,
        (count) => {
            if (count > 10) {
                notify('Cart is getting full!', 'warning');
            }
        }
    );
}
```

**3. Analytics/Logging**
```javascript
watch(
    () => router.currentRoute.state.path,
    (newPath) => {
        analytics.trackPageView(newPath);
    }
);
```

**4. Watching Nested Properties**
```javascript
const state = reactive({ user: { settings: { theme: 'light' } } });

watch(
    () => state.user.settings.theme,
    (newTheme) => {
        document.body.classList.toggle('dark', newTheme === 'dark');
    }
);
```

### Important Notes

- **Always dispose watchers** - Call the returned dispose function in `unmounted()` to prevent memory leaks
- **Prefer props for derived values** - Use props directly in templates for reactive URL params (automatic re-renders)
- **Avoid unnecessary watchers** - Computed properties are often better for derived values

## Dark Theme

A global theme store, `darkTheme` (`{ mode: 'auto' | 'light' | 'dark' }`), and
`startThemeSync()`, which keeps `<body>`'s `dark` class in step with it:

```javascript
import { cycleThemeMode, startThemeSync } from './vdx/lib/utils.js';

mounted() { this._stopTheme = startThemeSync(); }
unmounted() { this._stopTheme(); }

toggleDarkMode() {
    cycleThemeMode();   // auto -> light -> dark -> auto (setThemeMode(mode) sets one)
}
```

**In component styles:**
```javascript
static styles = /*css*/`
    :host-context(body.dark) .element {
        background: #333;
        color: #ccc;
    }

    :host-context(body.dark) button {
        background: #444;
        border: 1px solid #666;
    }
`;
```

**The dark theme store automatically:**
- Adds/removes `dark` class on `<body>`
- Persists preference to localStorage
- Applies theme on page load

## Notifications

Toast notification system with severity levels:

```javascript
import { notify } from './vdx/lib/utils.js';

async save() {
    try {
        await this.saveData();
        notify('Saved!', 'info', 3); // message, severity, seconds
    } catch (error) {
        notify('Error saving!', 'error', 5);
    }
}
```

**Available severity levels:**
- `'info'` - Blue informational message
- `'success'` - Green success message
- `'warning'` - Yellow warning message
- `'error'` - Red error message

**Parameters:**
- `message` (string) - Notification text
- `severity` (string) - One of: 'info', 'success', 'warning', 'error'
- `ttl` (number) - Time to live in seconds (default: 5)

**Accessing notifications store:**
```javascript
import { notifications } from './vdx/lib/utils.js';

// Subscribe to all notifications
notifications.subscribe(({ list }) => {
    console.log('Current notifications:', list.length);  // reads list, so it re-runs on a change
});
```

## Best Practices

### Use Reactive State for UI State

```javascript
// ✅ GOOD - Reactive state for UI
state = {
    isOpen: false,
    selectedTab: 'profile',
    loading: false
};
```

### Use Stores for Shared State

```javascript
// ✅ GOOD - Store for shared state
class AuthStore extends Store {
    constructor() {
        super();
        this.state = { user: null, isAuthenticated: false };
    }
}
export const authStore = new AuthStore();
```

### Read Stores Through `static stores`; Clean Up a Hand-Made subscribe()

`static stores = { my: myStore }` needs no cleanup, and the template reads `this.stores.my.data`
directly - copying store state into `this.state` from a `subscribe()` is the old way. Subscribe by
hand only for a side effect, and undo it in `unmounted()`:

```javascript
// ✅ GOOD - a side effect, cleaned up in unmounted()
mounted() {
    this.unsubscribe = myStore.subscribe(state => { document.title = state.title; });
}

unmounted() {
    if (this.unsubscribe) this.unsubscribe();
}
```

### Avoid Reactive State for Constants

```javascript
// ❌ BAD - No need for reactivity
state = {
    API_URL: 'https://api.example.com'  // Constant, not reactive
};

// ✅ GOOD - Use const outside component
const API_URL = 'https://api.example.com';

class MyComponent extends Component {
    async fetchData() {
        const response = await fetch(API_URL);
        // ...
    }
}

defineComponent('my-component', MyComponent);
```

## See Also

- [components.md](components.md) - Component development patterns
- [templates.md](templates.md) - Template system and helpers
- [api-reference.md](api-reference.md) - Complete API reference
