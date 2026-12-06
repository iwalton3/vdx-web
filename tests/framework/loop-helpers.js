/**
 * A loop stop at a chosen point, without a real loop. The stop is 50,000 counted passes (lib/core/
 * loop-breaker.js STOP_AT) and has no knob, so these feed the breaker's count directly: one
 * trigger per fresh key, so no key reaches the yield budget or the clock.
 *
 * Rows that test whether a loop shape is stopped run a real loop instead: these skip the path to
 * 50,000.
 */
import { loopBreaker, getStopEpoch, LOOP_STOP, LOOP_DEFER } from '../../lib/core/loop-breaker.js';

const PRIME = 49999;

/** Count passes so that the `left`-th counted pass from here stops (default: the next). Call it at
 *  the start of a task (after an await): passes already counted in this task make it trip here,
 *  and it throws */
export function primeStop(left = 1) {
    const epoch = getStopEpoch();
    for (let i = 0; i < PRIME + 1 - left; i++) {
        const r = loopBreaker.trigger({ _loopName: 'primeStop' });
        if (r !== 0) throw new Error(`primeStop: pass ${i + 1} returned ${r === LOOP_STOP ? 'a stop' : 'a yield'}; prime at the start of a quiet task`);
    }
    if (getStopEpoch() !== epoch) throw new Error('primeStop: the epoch moved while priming');
}

/** One loop stop, now, in this task: its listeners run here, wherever the caller is (inside an
 *  effect flush, a commit, a hook). Passes already counted in this task only make it trip sooner.
 *  Throws if no stop happened */
export function stopNow() {
    const epoch = getStopEpoch();
    for (let i = 0; i <= PRIME; i++) {
        const r = loopBreaker.trigger({ _loopName: 'stopNow' });
        if (r === LOOP_DEFER) throw new Error('stopNow: the window is yielding, so no pass is counted');
        if (r === LOOP_STOP) break;
    }
    if (getStopEpoch() !== epoch + 1) throw new Error(`stopNow: expected one stop, the epoch moved ${getStopEpoch() - epoch}`);
}
