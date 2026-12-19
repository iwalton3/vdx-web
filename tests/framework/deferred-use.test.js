// deferred() at the place of use. Each row reads the DOM right after a flushSync() ("early": the
// wrapped place must still show the old value) and after the landing ("late").
import { describe, assert } from './test-runner.js';
import { defineComponent, html, when, each, memoEach, Component, flushSync, deferred, landDeferred, createStore, onLoopStop } from '../../lib/framework.js';
import { lateParkedCount } from '../../lib/core/template-renderer.js';
import { reactive, createEffect } from '../../lib/core/reactivity.js';

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const land = () => { landDeferred(); flushSync(() => {}); };
let n = 0;
const mount = async (Cls) => { const tag = 'du-' + (++n); defineComponent(tag, Cls); const el = document.createElement(tag); document.body.appendChild(el); await sleep(0); flushSync(() => {}); return el; };
const txt = (el, sel) => [...el.querySelectorAll(sel)].map(e => e.textContent).join(',');

describe('deferred() at the place of use', (it) => {
    it('text slot: lags, lands on its own after a paint, and the template does not re-run', async () => {
        let runs = 0;
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { q: 'a' }; }
            template() { runs++; return html`<i>${this.state.q}</i><b>${deferred(() => this.state.q)}</b>`; }
        });
        const first = txt(el, 'i,b'); runs = 0;
        el.state.q = 'b'; flushSync(() => {});
        const early = txt(el, 'i,b'), parked = lateParkedCount();
        await sleep(120);
        assert.deepEqual([first, early, parked, txt(el, 'i,b'), runs], ['a,a', 'b,a', 1, 'b,b', 1]);
        el.remove();
    });

    it('alone in the template: the template does not re-run at all', async () => {
        let runs = 0;
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { q: 'a' }; }
            template() { runs++; return html`<b>${deferred(() => this.state.q)}</b>`; }
        });
        runs = 0;
        for (const v of ['b', 'c', 'd']) { el.state.q = v; flushSync(() => {}); }
        const early = txt(el, 'b');
        land();
        assert.deepEqual([early, txt(el, 'b'), runs], ['a', 'd', 0]);
        el.remove();
    });

    it('attribute and a child component prop; the child renders once per landing', async () => {
        let childRenders = 0;
        defineComponent('du-kid', class extends Component {
            static props = { q: '' };
            template() { childRenders++; return html`<em>${this.props.q}</em>`; }
        });
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { q: 'a' }; }
            template() {
                return html`<p id="f" title="${deferred(() => this.state.q)}" class="x ${deferred(() => this.state.q)} y"></p>
                    <du-kid id="kf" q="${deferred(() => this.state.q)}"></du-kid>`;
            }
        });
        const read = () => [el.querySelector('#f').title, el.querySelector('#f').className, txt(el, 'em')].join('|');
        childRenders = 0;
        for (const v of ['b', 'c']) { el.state.q = v; flushSync(() => {}); }
        const early = read(), earlyRenders = childRenders;
        land();
        assert.deepEqual([early, earlyRenders, read(), childRenders], ['a|x a y|a', 0, 'c|x c y|c', 1]);
        el.remove();
    });

    // the switch itself lands with the paint: the binding was late when the template re-ran
    it('an attribute that stops being deferred() is not late after that', async () => {
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { q: 'a', late: true }; }
            template() { return html`<p title="${this.state.late ? deferred(() => this.state.q) : this.state.q}"></p>`; }
        });
        el.state.late = false; flushSync(() => {}); land();
        el.state.q = 'b'; flushSync(() => {});
        assert.equal(el.querySelector('p').title, 'b');
        el.remove();
    });

    it('a whole segment: the list inside keeps its rows (keyed) and lags', async () => {
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { q: '' }; }
            get rows() { return ['ka', 'ke', 'no'].filter(t => t.includes(this.state.q)); }
            template() { return html`<input x-model="q">${deferred(() => html`<p>${this.rows.length}</p><ul>${each(this.rows, r => html`<li>${r}</li>`, r => r)}</ul>`)}`; }
        });
        const ka = el.querySelector('li');
        el.state.q = 'k'; flushSync(() => {});
        const early = txt(el, 'p,li');
        land();
        assert.deepEqual([early, txt(el, 'p,li'), el.querySelector('li') === ka], ['3,ka,ke,no', '2,ka,ke', true]);
        el.remove();
    });

    it('one value wrapped in two places never shows two values in one frame (paint clock)', async () => {
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { q: 0 }; }
            template() { return html`<b>${deferred(() => this.state.q)}</b><b>${deferred(() => this.state.q)}</b><b title="${deferred(() => this.state.q)}"></b>`; }
        });
        const seen = new Set();
        let stop = false;
        (function frame() { const b = el.querySelectorAll('b'); seen.add(b[0].textContent + '/' + b[1].textContent + '/' + b[2].title); if (!stop) requestAnimationFrame(frame); })();
        for (let i = 1; i <= 12; i++) { el.state.q = i; await sleep(13); }
        await sleep(150); stop = true;
        const split = [...seen].filter(s => { const [a, b, c] = s.split('/'); return a !== b || b !== c; });
        assert.deepEqual([split, txt(el, 'b')], [[], '12,12,']);
        el.remove();
    });

    it('two clocks ({ delay: 60 } and paint) do show two values', async () => {
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { q: 0 }; }
            template() { return html`<b>${deferred(() => this.state.q, { delay: 60 })}</b><b>${deferred(() => this.state.q)}</b>`; }
        });
        el.state.q = 1; await sleep(35);
        const mid = txt(el, 'b');
        await sleep(80);
        assert.deepEqual([mid, txt(el, 'b')], ['0,1', '1,1']);
        el.remove();
    });

    // Five writes 40 ms apart with { delay: 100 }: one run, about 100 ms after the last write.
    // Through a getter: a computed that is already dirty must still pass the later writes on
    const restartRow = (viaGetter) => async () => {
        const at = [];
        let t0 = 0;
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { q: '' }; }
            get rows() { return this.state.q.length; }
            template() {
                return html`<b>${deferred(() => { at.push(performance.now() - t0); return viaGetter ? this.rows : this.state.q.length; }, { delay: 100 })}</b>`;
            }
        });
        at.length = 0;
        t0 = performance.now();
        for (let i = 1; i <= 5; i++) { el.state.q += 'x'; flushSync(() => {}); if (i < 5) await sleep(40); }
        const last = performance.now() - t0;
        await sleep(250);
        const ran = at.map(t => Math.round(t - last));
        assert.equal(at.length, 1, 'one run, ms after the last write: ' + ran.join(', '));
        assert.ok(ran[0] >= 95 && ran[0] < 200, 'about 100 ms after the last write: ' + ran[0]);
        assert.equal(txt(el, 'b'), '5');
        el.remove();
    };
    it('{ delay } restarts on each change: a direct read', restartRow(false));
    it('{ delay } restarts on each change: through a getter', restartRow(true));

    it('{ delay } through a getter over a getter restarts too; nothing kept after it lands', async () => {
        let runs = 0;
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { q: '' }; }
            get len() { return this.state.q.length; }
            get twice() { return this.len * 2; }
            template() { return html`<b>${deferred(() => { runs++; return this.twice; }, { delay: 60 })}</b>`; }
        });
        runs = 0;
        for (let i = 0; i < 4; i++) { el.state.q += 'x'; flushSync(() => {}); await sleep(25); }
        await sleep(120);
        const first = [runs, txt(el, 'b')];
        el.state.q += 'x'; flushSync(() => {}); await sleep(120);
        assert.deepEqual([first, runs, txt(el, 'b')], [[1, '8'], 2, '10']);
        el.remove();
    });

    // The lifetime rows (roadmap R2 + R4 for this form)
    it('inside each() rows: state goes with the row on reorder; a removed row and a switched branch land nothing', async () => {
        const errors = []; const onErr = (e) => errors.push(String(e.message || e)); window.addEventListener('error', onErr);
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { rows: [{ id: 1, t: 'a' }, { id: 2, t: 'b' }, { id: 3, t: 'c' }], show: true }; }
            template() {
                return html`<ul>${each(this.state.rows, r => html`<li>${deferred(() => r.t)}</li>`, r => r.id)}</ul>
                    ${when(this.state.show, () => html`<s>${deferred(() => this.state.rows[0].t)}</s>`, () => html`<s>off</s>`)}`;
            }
        });
        const s = el.state;
        s.rows[0].t = 'A'; s.rows[1].t = 'B'; s.rows[2].t = 'C'; flushSync(() => {});
        const early = txt(el, 'li,s'), parked = lateParkedCount();
        s.rows = [s.rows[2], s.rows[0]];      // reorder, and row 2 is removed while parked
        s.show = false;                        // its branch goes while parked
        flushSync(() => {});
        const moved = txt(el, 'li,s');
        land(); await sleep(20);
        assert.deepEqual([early, parked, moved, txt(el, 'li,s'), lateParkedCount(), errors], ['a,b,c,a', 4, 'c,a,off', 'C,A,off', 0, []]);
        window.removeEventListener('error', onErr);
        el.remove();
    });

    it('removed while parked: nothing runs; reconnected: current at once', async () => {
        let reads = 0;
        const store = createStore({ n: 0 });
        const el = await mount(class extends Component {
            template() { return html`<b>${deferred(() => { reads++; return store.state.n; })}</b>`; }
        });
        store.state.n = 1; flushSync(() => {});
        el.remove(); reads = 0;
        land(); store.state.n = 2; land(); await sleep(60);
        const whileOut = reads;
        document.body.appendChild(el); await sleep(0); flushSync(() => {});
        assert.deepEqual([whileOut, txt(el, 'b'), lateParkedCount()], [0, '2', 0]);
        el.remove();
    });

    it('a value copied outside the function goes stale, as with contain()', async () => {
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { q: 'a', other: 0 }; }
            template() { const q = this.state.q; return html`<b>${deferred(() => q)}</b>`; }
        });
        el.state.q = 'b'; flushSync(() => {}); land(); await sleep(60);
        assert.equal(txt(el, 'b'), 'a');
        el.remove();
    });

    it('as an argument: each(), memoEach() and when() refuse it where they are called; as a list item it is named', () => {
        const msg = (f) => { try { f(); return 'no error'; } catch (e) { return e.message; } };
        const rows = deferred(() => [1, 2]);
        const got = [
            msg(() => each(rows, i => html`<li>${i}</li>`)),
            msg(() => memoEach(rows, i => html`<li>${i}</li>`, i => i)),
            msg(() => when(deferred(() => false), 'yes', 'no')),
            msg(() => each([1], () => deferred(() => html`<li></li>`), i => i)),
        ];
        assert.ok(/^deferred\(\) cannot be the list of each\(\).*deferred\(\(\) => each/.test(got[0]), got[0]);
        assert.ok(/^deferred\(\) cannot be the list of memoEach\(\)/.test(got[1]), got[1]);
        assert.ok(/^deferred\(\) cannot be the condition of when\(\).*deferred\(\(\) => when/.test(got[2]), got[2]);
        assert.ok(/^deferred\(\) cannot be a list item template/.test(got[3]), got[3]);
    });

    it('when()\'s guard reads no marker off a reactive condition (no dependency on it)', () => {
        const s = reactive({ user: { name: 'a' } });
        const { effect, dispose } = createEffect(() => { when(s.user, 'yes', 'no'); });
        const deps = effect.deps.size;
        dispose();
        assert.equal(deps, 1, 'only s.user');
    });

    it('given a value, not a function: a warning, and the value as it is', () => {
        const warns = [], ow = console.warn;
        console.warn = (...a) => warns.push(String(a[0]));
        let v;
        try { v = deferred('x'); } finally { console.warn = ow; }
        assert.deepEqual([v, warns], ['x', ['[deferred] Expected a function, got:']]);
    });

    it('a place that writes what it reads is stopped as a loop, through the app\'s handler', async () => {
        const stops = [];
        onLoopStop((e) => { stops.push(e.message); });
        const errors = []; const onErr = (e) => { errors.push(String(e.error ? e.error.message : e.message)); e.preventDefault(); };
        window.addEventListener('error', onErr);
        const oe = console.error; console.error = () => {};
        let runs = 0;
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { n: 0 }; }
            template() { return html`<b>${deferred(() => { runs++; return this.state.n++; })}</b>`; }
        });
        try {
            const t0 = performance.now();
            while (!stops.length && performance.now() - t0 < 4000) await sleep(50);
            const atStop = runs;
            await sleep(200);
            assert.equal(stops.length, 1, 'one stop: ' + stops.join(' | '));
            assert.ok(/loop stopped: a deferred\(\) place/.test(stops[0]), stops[0]);
            assert.ok(errors.some(e => /loop stopped/.test(e)), 'and an Error on a timer');
            assert.ok(atStop >= 50 && atStop < 60 && runs === atStop, `runs ${atStop}, then ${runs}`);
        } finally {
            onLoopStop(null); console.error = oe;
            window.removeEventListener('error', onErr);
            el.remove();
        }
    });

    it('a place that writes what it reads through a getter is stopped too', async () => {
        const stops = [];
        let outside = 0;   // the write reads nothing: only the getter hears it
        onLoopStop((e) => { stops.push(e.message); });
        const onErr = (e) => e.preventDefault(); window.addEventListener('error', onErr);
        const oe = console.error; console.error = () => {};
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { n: 0 }; }
            get twice() { return this.state.n * 2; }
            template() { return html`<b>${deferred(() => { const v = this.twice; this.state.n = ++outside; return v; })}</b>`; }
        });
        try {
            const t0 = performance.now();
            while (!stops.length && performance.now() - t0 < 4000) await sleep(50);
            assert.equal(stops.length, 1, 'one stop');
        } finally {
            onLoopStop(null); console.error = oe; window.removeEventListener('error', onErr); el.remove();
        }
    });

    it('a place that re-parks itself a few times and then settles is not stopped', async () => {
        const stops = [];
        onLoopStop((e) => { stops.push(e.message); });
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { n: 0 }; }
            template() { return html`<b>${deferred(() => { if (this.state.n < 10) this.state.n++; return this.state.n; })}</b>`; }
        });
        try {
            for (let round = 0; round < 8; round++) { el.state.n = 0; flushSync(() => {}); await sleep(250); }
            assert.deepEqual([stops, txt(el, 'b')], [[], '10']);
        } finally { onLoopStop(null); el.remove(); }
    });

    it('a one-way field inside the segment it drives is not torn by a landing (it reads the value as it is then)', async () => {
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { q: '' }; }
            onInput(e) { this.state.q = e.target.value; }
            template() { return html`${deferred(() => html`<input value="${this.state.q}" on-input="onInput"><b>${this.state.q}</b>`)}`; }
        });
        const box = el.querySelector('input'); const type = (v) => { box.value = v; box.dispatchEvent(new Event('input', { bubbles: true })); flushSync(() => {}); };
        type('a'); land(); type('ab'); type('abc');
        const early = [box.value, txt(el, 'b')];
        land();
        assert.deepEqual([early, box.value, txt(el, 'b')], [['abc', 'a'], 'abc', 'abc']);
        el.remove();
    });

    it('flushSync() and a wait of one microtask do not land it; landDeferred() does', async () => {
        const el = await mount(class extends Component {
            constructor(p) { super(p); this.state = { q: 'a' }; }
            template() { return html`<b>${deferred(() => this.state.q)}</b>`; }
        });
        el.state.q = 'b'; flushSync(() => {}); await Promise.resolve();
        const early = txt(el, 'b');
        landDeferred(); flushSync(() => {});
        assert.deepEqual([early, txt(el, 'b')], ['a', 'b']);
        el.remove();
    });
});
