/**
 * debounced() (lib/utils.js): a value that follows its function late - after the next paint, or
 * `delay` ms after the followed value last changed. Plans: triage/2026-12-19-v1-4-deferred-review, B2/B3;
 * triage/2026-12-20-v1-4-debounced-review, part B (rows D1-D4, L1, L2, L8, N, P).
 */
import { describe, assert } from './test-runner.js';
import { defineComponent, html, Component, flushSync, createStore, watch, createEffect, reactive, computed, setEffectErrorHandler } from '../../lib/framework.js';
import { debounced } from '../../lib/utils.js';

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
// One frame, then a task: the paint clock's landing has run by then
const paint = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 20)));
let n = 0;
async function mount(Cls) {
    const tag = 'dbn-' + (++n);
    defineComponent(tag, Cls);
    const el = document.createElement(tag);
    document.body.appendChild(el);
    await sleep(0);
    flushSync(() => {});
    return el;
}
const quiet = async (fn) => { const oe = console.error; const errs = []; console.error = (...a) => errs.push(String(a[0])); try { await fn(errs); } finally { console.error = oe; } };
async function move(el) {
    const box = document.createElement('div'); document.body.appendChild(box);
    box.appendChild(el); await sleep(0); flushSync(() => {});
    return box;
}

// A landing that runs code: an error handler calling flushSync() re-runs a follower inside the landing loop
async function handlerLanding(stopB) {
    const s = reactive({ a: 0, b: 0 });
    const a = debounced(() => s.a);
    const b = debounced(() => ({ n: s.b }));
    const seen = [];
    const fx = createEffect(() => seen.push(b.value.n));
    let calls = 0;
    const oe = console.error; console.error = () => {};
    const prev = setEffectErrorHandler(() => { if (++calls === 2) { flushSync(() => { s.b = 2; }); if (stopB) b.dispose(); } });
    let c;
    try {
        c = computed(() => { void a.value; throw Error('test'); });
        flushSync(() => { s.a = 1; s.b = 1; });
        await paint(); await paint();
    } finally { setEffectErrorHandler(prev); console.error = oe; }
    c?.dispose?.(); fx.dispose(); a.dispose(); b.dispose();
    return seen;
}

describe('debounced()', (it) => {
    it('a state field lags the value it follows and lands after the next paint', async () => {
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { q: 'a', shown: debounced(() => this.state.q) }; }
            template() { return html`<i>${this.state.q}</i><b>${this.state.shown}</b>`; }
        });
        assert.equal(el.querySelector('b').textContent, 'a', 'the first value is not late');
        el.state.q = 'b';
        flushSync(() => {});
        assert.equal(el.querySelector('i').textContent, 'b');
        assert.equal(el.querySelector('b').textContent, 'a', 'still the old value before the paint');
        assert.equal(el.state.shown, 'a');
        await paint();
        flushSync(() => {});
        assert.equal(el.querySelector('b').textContent, 'b');
        el.remove();
    });

    it('with { delay } it lands once, delay ms after the last change', async () => {
        const shown = [];
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { q: '', shown: debounced(() => this.state.q, { delay: 60 }) }; }
            template() { shown.push(this.state.shown); return html`<b>${this.state.shown}</b>`; }
        });
        shown.length = 0;
        for (const c of ['a', 'ab', 'abc']) { el.state.q = c; flushSync(() => {}); await sleep(25); }
        assert.equal(el.querySelector('b').textContent, '', 'nothing landed while the keys came');
        await sleep(100);
        flushSync(() => {});
        assert.equal(el.querySelector('b').textContent, 'abc');
        assert.deepEqual(shown.filter(v => v !== ''), ['abc'], 'one landing');
        el.remove();
    });

    it('R11: following a getter over a getter that another reader also reads, it lands delay after the last key', async () => {
        const lands = [];
        const el = await mount(class extends Component {
            constructor(p) {
                super(p);
                this.state = { q: '', rows: ['ab', 'b', 'abc', 'c', 'bc'], shown: debounced(() => this.sorted.join(','), { delay: 101 }) };
            }
            get filtered() { return this.state.rows.filter(r => r.includes(this.state.q)); }
            get sorted() { return [...this.filtered].sort(); }
            template() {
                const s = this.state.shown;
                lands.push([performance.now(), s]);
                return html`<i>${this.filtered.length}</i><b>${s}</b>`;
            }
        });
        await sleep(150);
        flushSync(() => {});
        lands.length = 0;
        let last;
        // Each key gives a distinct followed value
        for (const c of ['b', 'bc', 'c', 'ab', 'abc']) { el.state.q = c; flushSync(() => {}); last = performance.now(); await sleep(40); }
        await sleep(200);
        flushSync(() => {});
        assert.equal(el.querySelector('b').textContent, 'abc');
        const early = lands.filter(l => l[1] !== lands[0][1] && l[0] - last < 95);
        assert.equal(early.length, 0, `landed ${early.length ? Math.round(early[0][0] - last) : 0} ms after the last key`);
        el.remove();
    });

    it('P2: a read while detached returns the followed value and starts nothing', async () => {
        const s = createStore({ q: 'a' });
        let runs = 0;
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { shown: debounced(() => { runs++; return s.state.q; }) }; }
            template() { return html`<b>${this.state.shown}</b>`; }
        });
        el.remove();
        await sleep(20);
        s.state.q = 'b';
        assert.equal(el.state.shown, 'b', 'detached: the value now');
        runs = 0;
        for (const c of ['c', 'd', 'e']) { s.state.q = c; await paint(); }
        assert.equal(runs, 0, 'follower runs after a detached read and 3 store writes');
    });

    it('P2b: a detached read inside an effect tracks the followed source in that effect', async () => {
        const s = createStore({ q: 'a' });
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { shown: debounced(() => s.state.q) }; }
            template() { return html`<b>${this.state.shown}</b>`; }
        });
        el.remove();
        await sleep(20);
        const seen = [];
        const stop = watch(() => el.state.shown, (v) => seen.push(v));
        s.state.q = 'b';
        await sleep(0);
        stop();
        assert.deepEqual(seen, ['b']);
    });

    it('P4: a prop change that leaves the followed value as it was does not restart the delay', async () => {
        defineComponent('dbn-child', class extends Component {
            static props = { q: '', n: 0 };
            constructor(p) { super(p); this.state = { shown: debounced(() => this.props.q, { delay: 100 }) }; }
            template() { return html`<b>${this.state.shown}</b>`; }
        });
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { q: 'a', n: 0 }; }
            template() { return html`<dbn-child q="${this.state.q}" n="${this.state.n}"></dbn-child>`; }
        });
        await sleep(150);
        el.state.q = 'b';
        flushSync(() => {});
        for (let i = 1; i <= 6; i++) { await sleep(40); el.state.n = i; flushSync(() => {}); }
        assert.equal(el.querySelector('b').textContent, 'b', 'shown while n keeps changing');
        el.remove();
    });

    it('a write to the field throws, naming it; delete leaves it as it is', async () => {
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { q: 'a', shown: debounced(() => this.state.q) }; }
            template() { return html`<b>${this.state.shown}</b>`; }
        });
        let err = null;
        try { el.state.shown = 'z'; } catch (e) { err = e; }
        assert.ok(err instanceof TypeError, 'a TypeError');
        assert.equal(err.message, 'state.shown is a debounced() field: it follows its function and cannot be written');
        delete el.state.shown;
        el.state.q = 'b';
        await paint();
        flushSync(() => {});
        assert.equal(el.state.shown, 'b', 'still following after delete');
        assert.equal(el.querySelector('b').textContent, 'b');
        el.remove();
    });

    it('D1a: one field throwing at the paint does not hold up another', async () => quiet(async (errs) => {
        const s = createStore({ sel: { name: 'a' }, q: 'a' });
        const bad = debounced(() => s.state.sel.name), good = debounced(() => s.state.q);
        void bad.value; void good.value;
        s.state.sel = { name: 'b' }; s.state.q = 'b'; await sleep(0);
        s.state.sel = null; await paint(); await sleep(300);
        const g = good.value, b = bad.value; bad.dispose(); good.dispose();
        assert.equal(g, 'b', 'the other field landed');
        assert.equal(b, 'b', 'the failing field keeps the last value its function returned');
        assert.ok(errs.some(e => e.includes('[VDX] debounced (.value): read() threw')), 'the throw is logged, naming the form');
    }));

    it('D1b: with a delay, a throw at the landing does not freeze the field', async () => quiet(async () => {
        const s = createStore({ sel: { name: 'a' } });
        const d = debounced(() => s.state.sel.name, { delay: 40 });
        void d.value;
        const b = { name: 'b' };
        s.state.sel = b; await sleep(0);
        s.state.sel = null; await sleep(100);
        s.state.sel = b; await sleep(100);
        const v = d.value; d.dispose();
        assert.equal(v, 'b');
    }));

    it('L8: a first read() that throws: logged and undefined while connected; thrown to a reader while detached', async () => quiet(async (errs) => {
        let boom = true;
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { q: 'a', shown: debounced(() => { if (boom) throw new Error('x'); return this.state.q; }) }; }
            template() { return html`<b>${this.state.shown}</b>`; }
        });
        assert.equal(el.state.shown, undefined);
        assert.ok(errs.some(e => e.includes('[VDX] debounced "shown": read() threw - keeping the previous value')), 'logged, naming the field');
        el.remove(); await sleep(0);
        let thrown = null;
        try { void el.state.shown; } catch (e) { thrown = e; }
        boom = false;
        assert.ok(thrown && thrown.message === 'x', 'detached: thrown to the reader');
    }));

    it('L2: a change after the frame callback joins that landing', async () => {
        const s = createStore({ q: 'a' });
        const d = debounced(() => s.state.q);
        void d.value;
        await paint();
        s.state.q = 'b'; flushSync(() => {});
        const inMsg = await new Promise(r => requestAnimationFrame(() => {
            s.state.q = 'c'; flushSync(() => {});
            const ch = new MessageChannel();
            ch.port1.onmessage = () => { ch.port1.close(); r(d.value); };
            ch.port2.postMessage(0);
        }));
        await paint(); await paint();
        const after = d.value; d.dispose();
        assert.equal(inMsg, 'c', 'the value seen after the frame callback lands with the batch');
        assert.equal(after, 'c');
    });

    it('P: it lands after the paint, not in the frame callback before it', async () => {
        const s = createStore({ q: 'a' });
        const d = debounced(() => s.state.q);
        void d.value;
        await paint();
        s.state.q = 'b'; flushSync(() => {});
        const inFrame = await new Promise(r => requestAnimationFrame(() => r(d.value)));
        await paint();
        const after = d.value; d.dispose();
        assert.equal(inFrame, 'a', 'still the old value inside the frame');
        assert.equal(after, 'b');
    });

    it('L1: a tab that does not paint lands on the 250 ms timer and leaves no frame callback behind', async () => {
        await paint(); await sleep(300);
        const orig = window.requestAnimationFrame, origC = window.cancelAnimationFrame;
        // Held, not run: a hidden tab. Every held callback goes back to the real rAF at the end (the test
        // driver polls on rAF). flushSync runs the follower now, so the id registered right after a write is the field's
        const pending = new Map(); let id = 0;
        window.requestAnimationFrame = (f) => { pending.set(++id, f); return id; };
        window.cancelAnimationFrame = (i) => { pending.delete(i); };
        const s = createStore({ q: 0 });
        const d = debounced(() => s.state.q); void d.value;
        const mine = [];
        let landed = [];
        try {
            for (let i = 1; i <= 5; i++) {
                const before = id;
                s.state.q = i; flushSync(() => {});
                if (id > before) mine.push(id);
                await sleep(320); landed.push(d.value);
            }
        } finally {
            window.requestAnimationFrame = orig; window.cancelAnimationFrame = origC; d.dispose();
            for (const f of pending.values()) orig(f);
        }
        assert.deepEqual(landed, [1, 2, 3, 4, 5], 'each landed on the timer');
        assert.equal(mine.length, 5, 'one frame callback a change');
        const left = mine.filter(i => pending.has(i)).length;
        assert.equal(left, 0, `frame callbacks left: ${left}`);
    });

    it('N: NaN that stays NaN does not restart the delay', async () => {
        const s = createStore({ x: 0, n: 0 });
        const d = debounced(() => { void s.state.n; return s.state.x; }, { delay: 80 });
        void d.value;
        s.state.x = NaN; await sleep(0);
        for (let i = 0; i < 6; i++) { await sleep(30); s.state.n++; await sleep(0); }
        const v = d.value; d.dispose();
        assert.ok(Number.isNaN(v), 'landed while n kept changing, got ' + v);
    });

    it('D2c: a field that was following keeps following across a move: a watch() started in mounted() hears the landing', async () => {
        const heard = [];
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { q: 'a', shown: debounced(() => this.state.q, { delay: 40 }) }; }
            mounted() { if (!this._w) this._w = watch(() => this.state.shown, (v) => heard.push(v)); }
            template() { return html`<i>${this.state.q}</i>`; }
        });
        el.state.q = 'b'; await sleep(100);
        const box = await move(el);
        el.state.q = 'c'; await sleep(100);
        el._w(); box.remove();
        assert.deepEqual(heard, ['b', 'c'], 'heard after the move');
    });

    it('D2d: across a move, a field that follows a getter keeps following it', async () => {
        const heard = [];
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { q: 'a', shown: debounced(() => this.up, { delay: 40 }) }; }
            get up() { return this.state.q.toUpperCase(); }
            mounted() { if (!this._w) this._w = watch(() => this.state.shown, (v) => heard.push(v)); }
            template() { return html`<i>${this.state.q}</i>`; }
        });
        const box = await move(el);
        el.state.q = 'c'; await sleep(100);
        el._w(); box.remove();
        assert.deepEqual(heard, ['C'], 'heard the getter after the move');
    });

    it('D2f: adopted as light DOM by a component connected later (a skipped connect, then a second disconnect), a following field keeps following', async () => {
        const heard = [];
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { q: 'a', shown: debounced(() => this.state.q, { delay: 40 }) }; }
            mounted() { if (!this._w) this._w = watch(() => this.state.shown, (v) => heard.push(v)); }
            template() { return html`<i>${this.state.q}</i>`; }
        });
        el.state.q = 'b'; await sleep(100);
        const tag = 'dbn-outer-' + (++n);
        defineComponent(tag, class extends Component {
            template() { return html`<div>${this.props.children}</div>`; }
        });
        const outer = document.createElement(tag);
        outer.appendChild(el);                  // disconnect 1
        document.body.appendChild(outer);       // outer takes its light DOM: el's connect is skipped, disconnect 2
        await sleep(0); flushSync(() => {}); await sleep(20);
        assert.ok(el.isConnected, 'el is back on the page inside outer');
        el.state.q = 'c'; await sleep(100);
        el._w(); outer.remove();
        assert.deepEqual(heard, ['b', 'c'], 'heard after the adoption');
    });

    it('D2e: a field never read stays idle across a reconnect', async () => {
        let runs = 0;
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { q: 'a', shown: debounced(() => { runs++; return this.state.q; }, { delay: 40 }) }; }
            template() { return html`<i>${this.state.q}</i>`; }
        });
        const box = await move(el);
        for (const c of ['b', 'c']) { el.state.q = c; await sleep(0); flushSync(() => {}); }
        box.remove();
        assert.equal(runs, 0, 'read() runs of a field never read');
    });

    it('D2b: options format: a field that follows a computed follows it', async () => {
        const el = await mount({
            data() { return { q: 'a', shown: debounced(() => this.up, { delay: 40 }) }; },
            computed: { up() { return this.state.q.toUpperCase(); } },
            template() { return html`<i>${this.up}</i><b>${this.state.shown}</b>`; }
        });
        const first = el.querySelector('b').textContent;
        el.state.q = 'b'; await sleep(120); flushSync(() => {});
        const after = el.querySelector('b').textContent;
        el.remove();
        assert.equal(first, 'A', 'the first value');
        assert.equal(after, 'B', 'follows the computed');
    });

    it('D4: a reader that writes what the field follows: no warning, and the field keeps landing', async () => {
        const warns = []; const ow = console.warn; console.warn = (...a) => { warns.push(String(a[0])); };
        let renders = 0;
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { k: 0, shown: debounced(() => this.state.k) }; }
            template() { renders++; const v = this.state.shown; if (this.go) this.state.k = v + 1; return html`<b>${v}</b>`; }
        });
        try {
            el.go = true; el.state.k = 1;
            await sleep(1500);
            const r1 = renders; await sleep(300);
            assert.equal(warns.filter(x => x.includes('debounced')).length, 0, 'no warning');
            assert.ok(renders > r1, 'still lands');
        } finally { el.go = false; console.warn = ow; el.remove(); }
    });

    for (const kind of ['strings', 'objects']) {
        it(`S: no stale landing: a change after the frame callback is never rendered behind an older value (${kind})`, async () => {
            const mk = kind === 'objects' ? (q) => ({ q }) : (q) => q;
            const s = createStore({ q: mk('a') });
            const d = debounced(() => s.state.q);
            const seen = [];
            const fx = createEffect(() => { const v = d.value; seen.push(kind === 'objects' ? v.q : v); });
            await paint();
            s.state.q = mk('b'); flushSync(() => {});
            // Registered after the batch's frame callback: runs after it, before the landing message
            await new Promise(r => requestAnimationFrame(() => { s.state.q = mk('c'); flushSync(() => {}); r(); }));
            await paint(); await paint();
            fx.dispose(); d.dispose();
            assert.deepEqual(seen, ['a', 'c'], 'values the reader saw');
        });
    }

    // Guards the frame callback's clearTimeout of the 250 ms timer: deleting it lands the object twice
    it('T: the frame callback retires the timer: an object lands once', async () => {
        const s = createStore({ q: { q: 'a' } });
        const d = debounced(() => s.state.q);
        let runs = 0;
        const fx = createEffect(() => { void d.value; runs++; });
        await paint();
        runs = 0;
        s.state.q = { q: 'b' }; flushSync(() => {});
        await paint(); await sleep(300);
        fx.dispose(); d.dispose();
        assert.equal(runs, 1, 'reader runs after one change');
    });

    it('E: a read() that reads its own field: one follower, and the inner read gets the field', async () => {
        // Bounded at 50: before the fix each inner read started a follower (a RangeError unbounded)
        let runs = 0;
        const inner = [];
        const el = await mount(class extends Component {
            constructor(p) {
                super(p);
                this.state = { q: 'a', shown: debounced(() => { runs++; if (runs < 50) inner.push(this.state.shown); return this.state.q; }) };
            }
            template() { return html`<b>${this.state.shown}</b>`; }
        });
        const first = runs;
        el.state.q = 'b'; flushSync(() => {});
        const afterChange = runs - first;
        el.remove();
        // The follower reads its own field, so its first value's write re-runs it once
        assert.ok(first <= 2, `read() runs at the first read: ${first}`);
        assert.equal(inner[0], undefined, 'the inner read returns the field (nothing landed yet)');
        assert.equal(afterChange, 1, 'read() runs for one change (one follower)');
    });

    it('D2g: removed during the follower\'s first run, no follower runs after', async () => {
        const s = createStore({ q: 'a' });
        let runs = 0, kill = null;
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { shown: debounced(() => { runs++; if (kill) { const k = kill; kill = null; k(); } return s.state.q; }) }; }
            template() { return html`<i></i>`; }
        });
        kill = () => el.remove();
        void el.state.shown;
        await sleep(0);
        const at = runs;
        s.state.q = 'b'; flushSync(() => {}); await paint();
        assert.equal(at, 1, 'the first run');
        assert.equal(runs - at, 0, 'read() runs after a change of the source');
    });

    it('B2: dispose() before any read is final: .value is undefined and read() never runs', async () => {
        const s = createStore({ q: 'a' });
        let runs = 0;
        const d = debounced(() => { runs++; return s.state.q; });
        d.dispose();
        const v = d.value;
        s.state.q = 'b'; flushSync(() => {}); await paint(); await paint();
        const v2 = d.value;
        assert.equal(runs, 0, 'read() runs after dispose()');
        assert.equal(v, undefined);
        assert.equal(v2, undefined);
    });

    it('standalone: .value lags, dispose() stops it, and one never read starts nothing', async () => {
        const s = createStore({ q: 'a' });
        let idle = 0;
        debounced(() => { idle++; return s.state.q; });
        const d = debounced(() => s.state.q);
        const seen = [];
        const stop = watch(() => d.value, (v) => seen.push(v));
        assert.equal(d.value, 'a');
        s.state.q = 'b';
        // flushSync, not sleep(0): a frame can come inside a clamped sleep(0), and then it has landed
        flushSync(() => {});
        assert.equal(d.value, 'a', 'late until the paint');
        await paint();
        assert.equal(d.value, 'b');
        d.dispose();
        s.state.q = 'c';
        await paint();
        assert.equal(d.value, 'b', 'disposed: follows no more');
        stop();
        assert.deepEqual(seen, ['b']);
        assert.equal(idle, 0, 'never read: its function never ran');
    });

    // Guards the landing's owner check (and stop() retiring the owner): deleting either lands after
    // removal. On the paint clock a connected sibling lands in the same batch, so the wait ends only
    // once that batch has closed: a fixed sleep shorter than a slow frame passed with the check deleted
    for (const delay of [60, undefined]) it(`removed while waiting: nothing lands, and a watch() on it hears nothing (${delay ? 'delay' : 'paint'})`, async () => {
        const seen = [];
        const mk = (rec) => class extends Component {
            constructor(p) { super(p); this.state = { q: '', shown: debounced(() => this.state.q, { delay }) }; }
            mounted() { if (rec) this._w = watch(() => this.state.shown, (v) => seen.push(v)); }
            unmounted() { if (this._w) this._w(); }
            template() { return html`<b>${this.state.q}</b>`; }
        };
        const el = await mount(mk(true));
        const sib = delay ? null : await mount(mk(false));
        if (sib) void sib.state.shown;
        for (const c of ['a', 'ab', 'abc']) { el.state.q = c; await sleep(20); }
        await sleep(120);
        let heard = 0;
        const stop = watch(() => el.state.shown, () => heard++);
        el.state.q = 'x';
        if (sib) sib.state.q = 'x';
        flushSync(() => {});
        el.remove();
        let landed = 'x';
        if (sib) {
            for (let t = 0; sib.state.shown !== 'x' && t < 50; t++) await sleep(20);
            landed = sib.state.shown;
            sib.remove();
        } else await sleep(120);
        stop();
        assert.equal(landed, 'x', 'the connected copy landed');
        if (delay) assert.deepEqual(seen, ['abc']); else assert.equal(seen[seen.length - 1], 'abc');
        assert.equal(heard, 0, 'nothing landed after removal');
    });

    it('M: moved during the first run: one follower, none after removal', async () => {
        const s = createStore({ q: 'a' });
        let runs = 0, act = null;
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { shown: debounced(() => { runs++; if (act) { const k = act; act = null; k(); } return s.state.q; }) }; }
            template() { return html`<i></i>`; }
        });
        const box = document.createElement('div'); document.body.appendChild(box);
        act = () => box.appendChild(el);
        void el.state.shown; await sleep(0);
        const at = runs;
        s.state.q = 'b'; flushSync(() => {});
        const perChange = runs - at; await paint();
        let heard = 0; const w = watch(() => el.state.shown, () => heard++);
        el.remove();
        const before = runs;
        s.state.q = 'c'; flushSync(() => {});
        const after = runs - before; await paint();
        w(); box.remove();
        assert.deepEqual([perChange, after, heard], [1, 0, 0], '[read() runs per change, read() runs after removal, landings heard after removal]');
    });

    it('H: a copy disposed while a landing runs code (a handler\'s flushSync) never lands', async () => {
        assert.deepEqual(await handlerLanding(true), [0]);
    });

    it('H2: a field changed again during its landing renders once, at the newest value', async () => {
        assert.deepEqual(await handlerLanding(false), [0, 2]);
    });

    // Pins the accepted behaviour (owner, 2026-12-20, G1 of round 2026-12-20-v1-4-debounced-narrow-review):
    // a start stopped in its own first run writes nothing, so its first value is never seen
    it('SD1: a read() that disposes its own copy in its first run leaves it undefined', async () => {
        const s = createStore({ q: 7 });
        const d = debounced(() => { d.dispose(); return s.state.q; });
        assert.equal(d.value, undefined);
    });

    for (const delay of [10, undefined]) it(`SD: a read() that disposes its own copy lands nothing (${delay ? 'delay' : 'paint'})`, async () => {
        const s = createStore({ q: 0 });
        const d = debounced(() => { const q = s.state.q; if (q) d.dispose(); return q; }, { delay });
        void d.value;
        flushSync(() => { s.state.q = 1; });
        await sleep(50); await paint(); await paint();
        assert.equal(d.value, 0);
    });

    // Guards the check when read() returns: a stopped-and-restarted run must not write. Deleting it
    // leaves the field at 0: the outer, retired run's first-value write overwrites the new start's
    for (const delay of [undefined, 60]) it(`R: a move inside the first run that changes the source: the field ends on the new value (${delay ? 'delay' : 'paint'})`, async () => {
        const s = createStore({ q: 0 });
        let act = null;
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { shown: debounced(() => { const q = s.state.q; if (act) { const k = act; act = null; k(); } return q; }, { delay }) }; }
            template() { return html`<i></i>`; }
        });
        const box = document.createElement('div'); document.body.appendChild(box);
        act = () => { s.state.q = 1; box.appendChild(el); };
        void el.state.shown; await sleep(0); flushSync(() => {});
        await paint(); await sleep(100);
        const v = el.state.shown;
        el.remove(); box.remove();
        assert.equal(v, 1);
    });
});
