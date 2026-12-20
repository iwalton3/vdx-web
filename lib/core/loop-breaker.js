/**
 * The loop breaker: one circuit breaker on the
 * framework's three loops - the effect flush, the commit drain and the settle queue - counted once
 * per pass, never per item. It names and disposes nothing.
 *
 * - trigger(key, depth, counts): one pass of a loop. Opens the window when it is closed. Returns
 *   0 (go on), LOOP_STOP (it tripped: the caller unwinds) or LOOP_DEFER (over budget for this task:
 *   the caller leaves its work queued, and onResume's functions run it on a later task).
 * - a turn (a macrotask, or trusted input) closes the window: every per-task count starts over.
 * - holdForQuiet(): a nextRender() waiter in a task that has yielded is held until a task ends
 *   with the framework quiet (onQuiet's functions release it), so a loop that awaits
 *   nextRender() between steps starts each step on a fresh count and is never stopped.
 * - onTrip(fn): fn(error) at each trip, in registration order; a trip none reported goes to
 *   unreported(error).
 *
 * Imports nothing from lib/core: reactivity.js must not import component.js. Top-level names here
 * are concatenated into dist/ with the rest of lib/core, so they must stay unique there.
 */

// Two kinds of limit:
// - Yields (never fatal): a count past DEFER_AT passes in one task, or DEFER_MS from its CLOCK-th
//   pass, defers the rest to the next task with a warning. Time only ever yields: alert(),
//   breakpoints and slow devices stretch it, so it decides nothing fatal.
// - The stop (a count, never time): STOP_AT productive passes, all loops together, without the
//   framework once ending a task quiet. Finite work goes quiet when it is done; a loop does not,
//   whichever queue it moves through. Plus the depth cap below. A settle job counts toward the
//   yield's budget and the stop only when it was queued into an empty queue: the mounts one render
//   queues at once are one pass of both, a chain that queues one at a time is counted per link.
//   The clock still sees every job, so a render whose hooks run past DEFER_MS yields.
// - The escalation (a console.error, nothing stops): ESCALATE_AT yields in a row and
//   ESCALATE_PASSES counted passes, so finite mounts (uncounted) never escalate. Known false alarm
//   (documented in docs/reactivity.md, known limits): without scheduler.postTask (Safari) the closer runs behind a backlog of
//   tasks, so a finite stream of app tasks reads as one long window and can still escalate.
const DEFER_AT = 1000, DEFER_MS = 1000, STOP_AT = 50000, ESCALATE_AT = 10, ESCALATE_PASSES = 10000;
const CLOCK = 20;
export const LOOP_STOP = 1, LOOP_DEFER = 2;
// The depth cap: a chain this deep trips at once, no clock - below Chrome 158's paint limit for
// block content (1700-1800 levels) when each link adds one level, above the 1100-link row. A link
// that adds wrappers still reaches the limit
const DEPTH_CAP = 1500;

let loopOpen = false, loopWindow = 0, loopPort = null, inputTurns = false;
// The stop epoch: a trip clears the shared stores, but a loop already iterating its
// own snapshot (a commit pass, an effect batch, a propsChanged batch, a replay) would go on. Each
// captures the epoch when it takes its snapshot and ends the rest once it moved.
let stopEpoch = 0;
export const getStopEpoch = () => stopEpoch;

// The chain depth of the running settle job: a job it queues is one deeper. Read through the
// epoch: a job queued after a trip, from the stack of the chain it stopped, starts a chain of its
// own.
let runDepth = 0, runEpoch = 0;
export const getRunDepth = () => runEpoch === stopEpoch ? runDepth : 0;
/** Run `fn` at chain depth `d` */
export function atRunDepth(d, fn) {
    const outer = runDepth, outerEpoch = runEpoch;
    runDepth = d; runEpoch = stopEpoch;
    try { return fn(); } finally { runDepth = outer; runEpoch = outerEpoch; }
}

// Since the framework last ended a task quiet: productive passes, and windows that deferred
let unsettled = 0, deferStreak = 0, escalated = false;
// A loop over await nextRender(): the quiet end that releases its waiter resets the streak, so
// the yield warning, once logged, is not logged again until a task ends quiet with no waiter held,
// or the framework is idle on the task after a release (a trusted-input turn clears it neither way)
let yieldWarned = false;
const loopIdle = () => { if (!loopOpen && !resumeQueued && !quietHeld) yieldWarned = false; };
const loopIdleLater = () => { const t = setTimeout(loopIdle); if (t && t.unref) t.unref(); };
// The quiet reset. `taskEnd`: the closer, where no waiter can have been resolved earlier in the task
function quietReset(taskEnd) {
    unsettled = 0; deferStreak = 0; escalated = false;
    if (quietHeld) releaseQuiet();
    else if (taskEnd) yieldWarned = false;
}
// Deferral: once anything deferred in this window, every count does (a refused pass is not
// counted), and every door - a microtask flush, the commit frame, a settle job, nextRender - asks
// isDeferred() before its next pass. A pass already running finishes first: its sibling effects
// run and its commit applies its writes. One later task runs the onResume functions; it is a turn
// of its own.
let deferWin = -1, resumeQueued = false, resumePort = null;
const resumeFns = [];
export const isDeferred = () => loopOpen && deferWin === loopWindow;
/** A resume is queued and has not run: nextRender() waits for it */
export const isResumePending = () => resumeQueued;
function runResume() {
    resumeQueued = false;
    if (resumePort && resumePort.port1.unref) resumePort.port1.unref();
    loopOpen = false; deferWin = -1;   // the resume is a task: a window of its own
    for (const fn of resumeFns) fn();
    // nothing was left to run: no window opened, so no closer will see the framework quiet
    // a waiter resolved by the functions above continues in this task: idle is known only on the next
    if (!loopOpen && !resumeQueued) { quietReset(false); if (yieldWarned) loopIdleLater(); }
}
// A port message, not a timer: nested timers are clamped to 4ms, and hidden tabs throttle them
function queueResume() {
    if (resumeQueued) return;
    resumeQueued = true;
    if (!resumePort && typeof MessageChannel === 'function') {
        resumePort = new MessageChannel();
        resumePort.port1.onmessage = runResume;
    }
    // node: held work keeps the process up until it has run (unref'd again in runResume)
    if (resumePort && resumePort.port1.ref) resumePort.port1.ref();
    if (resumePort) resumePort.port2.postMessage(0);
    else setTimeout(runResume);
}
function defer(what) {
    if (deferWin !== loopWindow) {
        deferWin = loopWindow;
        if (++deferStreak === 1) {
            if (!yieldWarned) { yieldWarned = true; console.warn('[VDX] ' + what + ' without the browser getting a turn: the rest continues in the next task. Long work belongs in a worker or yielded tasks.'); }
        }
        else if (!escalated && deferStreak >= ESCALATE_AT && unsettled >= ESCALATE_PASSES) {
            escalated = true;
            console.error('[VDX] the framework has not settled after ' + deferStreak + ' yields (' + unsettled + ' passes): this is probably a loop. It is stopped at ' + STOP_AT + ' passes.');
        }
    }
    queueResume();
    return LOOP_DEFER;
}
// A count reads the clock from its CLOCK-th pass in a window - from its first while the framework
// is deferring, so a slow loop's later chunks are DEFER_MS long
const overTime = (key, runs) => {
    const start = deferStreak ? 1 : CLOCK;
    if (runs === start) { key._deferSince = performance.now(); return false; }
    return runs > start && performance.now() - key._deferSince >= DEFER_MS;
};

function openLoopWindow() {
    if (!inputTurns) listenInputTurns();
    loopOpen = true; loopWindow++;
    // The turn signal: a user-blocking task runs ahead of tasks already queued, so each of 120
    // queued port messages is its own turn.
    // Without postTask, a message posted now runs after those queued before it: they count as one.
    if (typeof scheduler === 'object' && scheduler && typeof scheduler.postTask === 'function') {
        scheduler.postTask(drainLoops, { priority: 'user-blocking' });
        return;
    }
    if (!loopPort && typeof MessageChannel === 'function') {
        loopPort = new MessageChannel();
        loopPort.port1.onmessage = drainLoops;
        if (loopPort.port1.unref) loopPort.port1.unref();   // node: do not hold the process
    }
    if (loopPort) loopPort.port2.postMessage(0);
    else setTimeout(drainLoops);
}
// The end of a task: quiet unless a deferral left work for a resume (the framework queues no
// macrotask of its own otherwise)
function drainLoops() {
    loopOpen = false;
    if (!resumeQueued) quietReset(true);
}
// nextRender() across a yield: the waiter is held until a task ends with the framework quiet, and
// released after the reset above, so the app's next write opens a window on a fresh count. Without
// the hold, a loop of `write; await nextRender()` reopens the window inside the resume task and is
// stopped; with it, the quiet test stays the stop's only reset.
let quietHeld = false;
const quietFns = [];
/** In a task that has yielded, hold a nextRender() waiter for the next quiet task end: true if held */
export function holdForQuiet() {
    if (!loopOpen || deferStreak === 0) return false;
    quietHeld = true;
    if (loopPort && loopPort.port1.ref) loopPort.port1.ref();   // node: a held waiter keeps the process up
    return true;
}
function releaseQuiet() {
    if (!quietHeld) return;
    quietHeld = false;
    loopIdleLater();   // a task: the waiters' continuations run before it
    if (loopPort && loopPort.port1.unref) loopPort.port1.unref();
    for (const fn of quietFns) fn();
}
// A trusted input event is a turn too: the browser runs queued input ahead of the
// user-blocking closer, so a burst of 145 queued key or click handlers read as one loop.
// `beforeinput` is text input; not `input` or `click`: a script's checkbox
// click, execCommand() and (Chromium 121) a label click fire those trusted, and could loop.
// `wheel`: no script fires it trusted, and a burst whose handler renders was stopped.
function listenInputTurns() {
    inputTurns = true;
    if (typeof addEventListener !== 'function') return;
    const turn = (e) => { if (e.isTrusted) { loopOpen = false; if (!resumeQueued) quietReset(false); } };   // the same quiet test as the closer
    for (const type of ['keydown', 'keyup', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'compositionend', 'beforeinput', 'wheel'])
        addEventListener(type, turn, { capture: true, passive: true });
}

const tripListeners = [];
function tripLoops(what) {
    const error = new Error('[VDX] loop stopped: ' + what + '. Pending renders, prop writes and mounted() hooks were dropped.');
    unsettled = 0; deferStreak = 0; escalated = false; deferWin = -1; yieldWarned = false;
    stopEpoch++;
    // every count starts over, the window still open: a restart costs a fresh count, and the
    // app's own recovery later in this task is not stopped at once (mount-order "D2 same task")
    loopWindow++;
    let reported = false;
    for (const fn of tripListeners) if (fn(error) === true) reported = true;
    if (!reported) loopBreaker.unreported(error);   // no component.js loaded (a node probe)
    return LOOP_STOP;
}

export const loopBreaker = {
    /** One pass of the loop `key` ({ _loopName }, or { _loopName, _jobs } for a settle job, with
     *  its chain `depth` and whether it `counts` toward the stop): 0, LOOP_STOP or LOOP_DEFER */
    trigger(key, depth = 0, counts = true) {
        if (!loopOpen) openLoopWindow();
        if (deferWin === loopWindow) return LOOP_DEFER;   // refused: not a pass
        if (key._loopWin !== loopWindow) { key._loopWin = loopWindow; key._loopRuns = 0; key._loopPasses = 0; }
        const runs = ++key._loopRuns;   // the clock's count: every call
        const passes = counts ? ++key._loopPasses : key._loopPasses;   // the budget's: counted passes
        if (depth >= DEPTH_CAP) return tripLoops('a chain of mounted() hooks ' + depth + ' deep (the depth cap)');
        const what = key._jobs ? ' jobs' : ' passes';
        if (passes > DEFER_AT) return defer(key._loopName + ' ran ' + DEFER_AT + ' passes');
        if (overTime(key, runs)) return defer(key._loopName + ' ran ' + runs + what + ' over ' + DEFER_MS + 'ms');
        // counted when it runs: a pass that yields runs (and is counted) on the resume
        if (counts && ++unsettled >= STOP_AT) return tripLoops('the framework ran ' + unsettled + ' passes without settling (' + key._loopName + ' last)');
        return 0;
    },
    /** fn() on the task after a deferral, to run what was left */
    onResume(fn) { resumeFns.push(fn); },
    /** fn() at the quiet task end that releases what holdForQuiet() held */
    onQuiet(fn) { quietFns.push(fn); },
    /** fn(error) at every trip, after the epoch moved and the counts started over; a listener
     *  that reported the error returns true, or it goes to `unreported` */
    onTrip(fn) { tripListeners.push(fn); },
    /** where a trip no listener reported goes (reactivity.js loaded without component.js): a
     *  timer, like every stop */
    unreported: (error) => { setTimeout(() => { throw error; }); },
};
