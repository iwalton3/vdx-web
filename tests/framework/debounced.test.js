/**
 * debounced() (lib/utils.js): a value that follows its function late - after the next paint, or
 * `delay` ms after the followed value last changed. Plan: triage/2026-12-19-v1-4-deferred-review, B2/B3.
 */
import { describe, assert } from './test-runner.js';
import { defineComponent, html, Component, flushSync, createStore, watch } from '../../lib/framework.js';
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

    it('a reader that writes what the field follows: one warning, and the field keeps landing', async () => {
        const warns = [];
        const ow = console.warn;
        console.warn = (...a) => { warns.push(String(a[0])); };
        let renders = 0;
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { k: 0, shown: debounced(() => this.state.k) }; }
            template() {
                renders++;
                const v = this.state.shown;
                if (this.go) this.state.k = v + 1;
                return html`<b>${v}</b>`;
            }
        });
        try {
            el.go = true;
            el.state.k = 1;
            await sleep(2000);
            const r1 = renders, v1 = +el.querySelector('b').textContent;
            await sleep(500);
            const w = warns.filter(x => x.includes('debounced'));
            assert.equal(w.length, 1, `warnings: ${JSON.stringify(w)}`);
            assert.ok(w[0].includes('"shown"'), 'names the field');
            assert.ok(renders > r1 && +el.querySelector('b').textContent > v1, 'still lands after the warning');
        } finally {
            el.go = false;
            console.warn = ow;
            el.remove();
        }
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
        await sleep(0);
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

    it('removed while waiting: nothing lands, and a watch() on it hears nothing', async () => {
        const seen = [];
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { q: '', shown: debounced(() => this.state.q, { delay: 60 }) }; }
            mounted() { this._w = watch(() => this.state.shown, (v) => seen.push(v)); }
            unmounted() { this._w(); }
            template() { return html`<b>${this.state.q}</b>`; }
        });
        for (const c of ['a', 'ab', 'abc']) { el.state.q = c; await sleep(20); }
        await sleep(120);
        let heard = 0;
        const stop = watch(() => el.state.shown, () => heard++);
        el.state.q = 'x';
        await sleep(0);
        el.remove();
        await sleep(120);
        stop();
        assert.deepEqual(seen, ['abc']);
        assert.equal(heard, 0, 'nothing landed after removal');
    });
});
