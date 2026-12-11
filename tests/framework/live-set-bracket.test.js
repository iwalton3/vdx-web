// `live` set-trap bracket: the review-r7 D-LIVE pin shape, an accessor whose
// setter writes two keys, and the throw path (the drain must sit in a finally).
import { describe, assert } from './test-runner.js';
import { reactive, computed, STATE_FIELD, createEffect, flushEffects } from '../../lib/core/reactivity.js';
import { linked, isWritten } from '../../lib/utils.js';
import { trackMutations, withoutTracking } from '../../lib/framework.js';

const host = { mounted: () => true, track() {}, onProps() {}, onConnect() {} };

describe('1.4 live set-trap bracket', function (it) {
    it('pin shape: writing a linked() field A that live field B follows through two computeds keeps B', () => {
        const raw = {};
        linked(() => 0)[STATE_FIELD](raw, 'a', host);
        const st = reactive(raw);
        const c1 = computed(() => st.a), c2 = computed(() => { trackMutations(st); return withoutTracking(() => st.a); });
        const rawB = {};
        linked(() => c1.get() - c2.get(), { live: true })[STATE_FIELD](rawB, 'v', host);
        rawB.v = 99; st.a = 7;
        assert.deepEqual([rawB.v, isWritten(rawB, 'v')], [99, true]);
    });
    it('an accessor whose setter writes lo then hi is one change: hi - lo unchanged keeps the value', () => {
        const st = reactive({ lo: 0, hi: 0, set both(n) { this.lo = n; this.hi = n; } });
        const lo = computed(() => st.lo), hi = computed(() => st.hi);
        const raw = {};
        linked(() => hi.get() - lo.get(), { live: true })[STATE_FIELD](raw, 'v', host);
        raw.v = 99; st.both = 5;
        assert.deepEqual([raw.v, isWritten(raw, 'v')], [99, true]);
    });
    it('control: a real change through the accessor still ends the held value', () => {
        const st = reactive({ lo: 0, hi: 0, set hiOnly(n) { this.hi = n; } });
        const lo = computed(() => st.lo), hi = computed(() => st.hi);
        const raw = {};
        linked(() => hi.get() - lo.get(), { live: true })[STATE_FIELD](raw, 'v', host);
        raw.v = 99; st.hiOnly = 5;
        assert.deepEqual([raw.v, isWritten(raw, 'v')], [5, false]);
    });
    it('throw: a setter that writes then throws - the compare for its write has run when the error arrives', () => {
        const st = reactive({ hi: 0, set bad(n) { this.hi = n; throw new Error('setter'); } });
        const hi = computed(() => st.hi);
        const raw = {};
        linked(() => hi.get(), { live: true })[STATE_FIELD](raw, 'v', host);
        raw.v = 99;
        let caught = 'none';
        try { st.bad = 5; } catch (e) { caught = e.message; }
        assert.deepEqual([caught, raw.v, isWritten(raw, 'v')], ['setter', 5, false]);
    });
    it('throw: after a throwing setter, a later write still wakes an effect reading the live field (red without finally)', () => {
        const st = reactive({ x: 0, set bad(n) { throw new Error('setter'); } });
        const x = computed(() => st.x);
        const raw = {};
        linked(() => x.get(), { live: true })[STATE_FIELD](raw, 'v', host);
        raw.v = 99;
        let runs = 0;
        const fx = createEffect(() => { runs++; return raw.v; });
        try { st.bad = 5; } catch (e) { /* expected */ }
        const before = runs;
        st.x = 3;          // ends the held value: the compare must run now and wake the effect
        flushEffects();
        fx.dispose();
        assert.equal(runs - before, 1);
    });
    it('throw: after a throwing setter, A -> B -> A on the followed state still ends the value (red without finally)', () => {
        const st = reactive({ x: 0, set bad(n) { throw new Error('setter'); } });
        const x = computed(() => st.x);
        const raw = {};
        linked(() => x.get(), { live: true })[STATE_FIELD](raw, 'v', host);
        raw.v = 99;
        try { st.bad = 5; } catch (e) { /* expected */ }
        st.x = 3; st.x = 0;     // each write is compared when it happens: the first ends the held value
        assert.deepEqual([raw.v, isWritten(raw, 'v')], [0, false]);
    });
    it('throw: a later, unrelated write is still compared (the bracket is not left open)', () => {
        const st = reactive({ hi: 0, x: 0, set bad(n) { throw new Error('setter'); } });
        const x = computed(() => st.x);
        const raw = {};
        linked(() => x.get(), { live: true })[STATE_FIELD](raw, 'v', host);
        raw.v = 99;
        try { st.bad = 5; } catch (e) { /* expected */ }
        st.x = 3;
        assert.deepEqual([raw.v, isWritten(raw, 'v')], [3, false]);
    });
});
