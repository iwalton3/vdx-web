/**
 * Review round 8 (1.3.0): rows for the plan's items, each added with its item.
 * Record: triage/2026-12-03-v1x-review-r8 (plan.md, Appendix B).
 */
import { describe, assert } from './test-runner.js';
import { reactive, STATE_FIELD } from '../../lib/core/reactivity.js';
import { linked } from '../../lib/utils.js';
import { defineComponent, html, Component, flushSync, nextRender, when, untracked } from '../../lib/framework.js';
import { hasPendingDOMUpdates } from '../../lib/core/template-renderer.js';
import { hasPendingEffects } from '../../lib/core/reactivity.js';
import { createWindowing } from '../../lib/windowing.js';
import { primeStop } from './loop-helpers.js';

const settle = async () => { for (let i = 0; i < 4; i++) { await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); } };
const mount = (tag) => { const el = document.createElement(tag); document.body.appendChild(el); return el; };
const watch = () => { const errs = []; const h = (e) => { errs.push(e.error ? e.error.message : e.message.replace(/^(Uncaught )?Error: /, '')); e.preventDefault(); }; window.addEventListener('error', h); return { errs, off: () => window.removeEventListener('error', h) }; };

// F10 (C9): a second await right after a stop: the stop drops the rest, so there is nothing to
// wait for - no frame wait
{
    const STOP = 2e6; let mode = 'off', calls = 0;
    defineComponent('r8-l-c', class extends Component {
        static props = { n: 0 };
        propsChanged() { calls++; if (calls > STOP) mode = 'off'; if (mode === 'echo') this.dispatchEvent(new CustomEvent('bump', { bubbles: true })); }
        template() { return html`<s>${this.props.n}</s>`; }
    });
    defineComponent('r8-l-p', class extends Component {
        constructor(p) { super(p); this.state = { n: 0 }; }
        bump() { this.state.n = this.state.n === 1 ? 2 : 1; }
        template() { return html`<r8-l-c n="${this.state.n}" on-bump="bump"></r8-l-c>`; }
    });
    describe('r8 C9: after a stop, a later await has nothing to wait for', function (it) {
        it('F10: a second await resolves with no further handler calls, before any frame', async () => {
            const p = mount('r8-l-p'); await settle();
            const oe = console.error; console.error = () => {};
            const w = watch();
            calls = 0; mode = 'echo'; let atStop = -1, after = -1, frameAt2 = null;
            try {
                primeStop(100);   // the echo runs a few dozen rounds, then is stopped
                let frameRan = false; requestAnimationFrame(() => { frameRan = true; });
                p.state.n = 1;
                await nextRender(); atStop = calls;
                await nextRender(); after = calls; frameAt2 = frameRan;
            } finally { mode = 'off'; console.error = oe; await settle(); w.off(); p.remove(); }
            assert.ok(atStop > 0 && after === atStop && !frameAt2 && w.errs.length === 1, `${atStop} -> ${after}, frame ran: ${frameAt2}, errors ${w.errs.length}`);
        });
        // Each await is bounded and the stop leaves nothing pending. A write after a stop restarts
        // the echo, and the restart costs a fresh count (nothing disposed, every count starts over)
        it('a loop of write + await nextRender() over a non-settling echo: each await is stopped, nothing left pending', async () => {
            const p = mount('r8-l-p'); await settle();
            const oe = console.error; let stops = 0; console.error = (...a) => { if (String(a[0]).includes('loop stopped')) stops++; };
            const w = watch();
            calls = 0; mode = 'echo'; const per = []; let pend = null;
            try {
                for (let i = 0; i < 3; i++) { const t = performance.now(); p.state.n = 10 + i; await nextRender(); per.push(Math.round(performance.now() - t)); }
                pend = [hasPendingDOMUpdates(), hasPendingEffects()];
            } finally { mode = 'off'; console.error = oe; await settle(); w.off(); p.remove(); }
            assert.deepEqual([per.every(ms => ms < 3000), stops, calls < STOP, pend], [true, 3, true, [false, false]], JSON.stringify({ per, stops, calls, pend }));
        });
    });
}

// F11 (C10): a flushSync in a child's propsChanged during nextRender's commit opens a branch
{
    defineComponent('r8-nr-leaf', class extends Component {
        constructor(p) { super(p); this.state = { m: 'pre' }; }
        mounted() { this.state.m = 'mounted'; }
        template() { return html`<i class="leaf">${this.state.m}</i>`; }
    });
    defineComponent('r8-nr-kid', class extends Component {
        static props = { open: false };
        propsChanged() { flushSync(() => {}); }
        template() { return html`<p>${when(this.props.open, () => html`<r8-nr-leaf></r8-nr-leaf>`)}</p>`; }
    });
    defineComponent('r8-nr-par', class extends Component {
        constructor(p) { super(p); this.state = { open: false }; }
        template() { return html`<r8-nr-kid open="${this.state.open}"></r8-nr-kid>`; }
    });
    describe('r8 C10: nextRender waits for a branch a nested flushSync opened', function (it) {
        it('F11: the leaf reads mounted at resolve', async () => {
            const el = mount('r8-nr-par'); await settle();
            el.state.open = true;
            await nextRender();
            const leaf = el.querySelector('.leaf'); const got = leaf ? leaf.textContent : 'no leaf';
            el.remove();
            assert.equal(got, 'mounted');
        });
    });
}

// F15 (C5): the drain's error reaches the caller when onRange throws too
{
    defineComponent('r8-w-bad-c', class extends Component {
        static props = { n: 0 };
        propsChanged() { throw new Error('row bug'); }
        template() { return html`<s>${this.props.n}</s>`; }
    });
    defineComponent('r8-w-bad-p', class extends Component {
        constructor(p) { super(p); this.state = { n: 0 }; }
        template() { return html`<r8-w-bad-c n="${this.state.n}"></r8-w-bad-c>`; }
    });
    let seq = 0;
    const list = (onRange) => {
        const tag = 'r8-w-list-' + (++seq);
        defineComponent(tag, class extends Component {
            constructor(p) { super(p); this.win = createWindowing(this, { itemHeight: 50, buffer: 0, count: () => 200, fallbackHeight: 200, onRange }); this.state = { items: untracked(Array.from({ length: 200 }, (_, i) => i)) }; }
            unmounted() { this.win.destroy(); }
            template() { const w = this.win; return html`<div style="height:${w.totalHeight}px"></div><div style="transform:translateY(${w.offsetY}px)">${w.visibleStart}-${w.visibleEnd}</div>`; }
        });
        const el = document.createElement(tag); el.style.cssText = 'display:block;height:200px;overflow-y:auto;position:relative;'; document.body.appendChild(el); return el;
    };
    describe('r8 C5: windowing keeps the drain error when its own work throws', function (it) {
        it('F15: refresh() - the caller gets row bug, range bug goes to a timer', async () => {
            let armed = false; const el = list(() => { if (armed) throw new Error('range bug'); }); await settle();
            const w = watch();
            // 1.3 (plan F8): the failing write in the same synchronous block as the call
            const bad = mount('r8-w-bad-p'); await settle();
            armed = true; el.scrollTop = 1000; let threw = null;
            bad.state.n = 1;
            try { el.win.refresh(); } catch (e) { threw = e.message; }
            armed = false; await settle(); w.off(); el.remove(); bad.remove();
            assert.deepEqual([threw, w.errs.includes('range bug')], ['row bug', true], JSON.stringify(w.errs));
        });
        it('F15b: scrollToIndex() - the caller gets row bug, height bug goes to a timer', async () => {
            let armed = false;
            const tag = 'r8-w-list-h';
            defineComponent(tag, class extends Component {
                constructor(p) { super(p); this.win = createWindowing(this, { itemHeight: () => { if (armed) throw new Error('height bug'); return 50; }, buffer: 0, count: () => 200, fallbackHeight: 200 }); }
                unmounted() { this.win.destroy(); }
                template() { const w = this.win; return html`<div style="height:${w.totalHeight}px"></div>`; }
            });
            const el = document.createElement(tag); el.style.cssText = 'display:block;height:200px;overflow-y:auto;position:relative;'; document.body.appendChild(el); await settle();
            const w = watch();
            const bad = mount('r8-w-bad-p'); await settle();
            armed = true; let threw = null;
            bad.state.n = 1;
            try { el.win.scrollToIndex(20); } catch (e) { threw = e.message; }
            armed = false; await settle(); w.off(); el.remove(); bad.remove();
            assert.deepEqual([threw, w.errs.includes('height bug')], ['row bug', true], JSON.stringify(w.errs));
        });
    });
}

// F16 (C7): one plain write runs a held field's live compare once
{
    const host = { mounted: () => true, track() {}, onProps() {}, onConnect() {} };
    describe('r8 C7: a live compare runs once per write', function (it) {
        it('F16: releasing A does not run B twice', () => {
            const s = reactive({ n: 0 }), a = {}, b = {};
            let reads = 0;
            linked(() => s.n, { live: true })[STATE_FIELD](a, 'v', host);
            a.v = 'held A';
            linked(() => { reads++; void s.n; void a.v; return 0; }, { live: true })[STATE_FIELD](b, 'v', host);
            b.v = 'held B';
            reads = 0; s.n = 1;
            assert.equal(reads, 1);
        });
    });
}

// F1 (C1, A2): cl-otp, a Backspace the page rejects with reset('value') emits once
describe('r8 C1: cl-otp rejected Backspace', function (it) {
    it('F1: no change/input/complete after the restore; the boxes are back', async () => {
        await import('../../ui/form/otp.js');
        const el = document.createElement('cl-otp'); el.length = 4; el.value = '1234';
        document.body.appendChild(el); await nextRender();
        const events = [];
        for (const type of ['change', 'input', 'complete']) el.addEventListener(type, e => events.push([type, e.detail.value]));
        el.addEventListener('change', e => { if (e.detail.value !== '1234') el.reset('value'); });
        const box = el.querySelectorAll('.otp-box')[3];
        box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }));
        box.value = ''; box.dispatchEvent(new Event('input', { bubbles: true }));
        await nextRender(); await new Promise(r => setTimeout(r, 0)); await nextRender();
        const boxes = [...el.querySelectorAll('.otp-box')].map(b => b.value).join('');
        el.remove();
        // as 1.2: change then input for the typed code; nothing after the page's reset
        assert.deepEqual([events, boxes], [[['change', '123'], ['input', '123']], '1234']);
    });
});

// A1: the recipe "write your state, then reset('value')" - an accepted key still sends input,
// and the field ends at the page's value (synthetic keys a frame apart)
const TPL = {
    'cl-input-text': (c) => html`<cl-input-text value="${c.state.v}" on-change="fix"></cl-input-text>`,
    'cl-input-password': (c) => html`<cl-input-password value="${c.state.v}" on-change="fix"></cl-input-password>`,
    'cl-textarea': (c) => html`<cl-textarea value="${c.state.v}" on-change="fix"></cl-textarea>`,
    'cl-code-editor': (c) => html`<cl-code-editor value="${c.state.v}" on-change="fix"></cl-code-editor>`,
    'cl-input-search': (c) => html`<cl-input-search debounce="${0}" value="${c.state.v}" on-change="fix"></cl-input-search>`,
};
for (const tag of Object.keys(TPL)) {
    defineComponent('r8-recipe-' + tag, class extends Component {
        constructor(p) { super(p); this.state = { v: '' }; }
        fix(e) { this.state.v = String(e.detail.value).replace(/[^0-9]/g, ''); e.currentTarget.reset('value'); }
        template() { return TPL[tag](this); }
    });
}
describe('r8 A1: the recipe on the text fields', function (it) {
    for (const [tag, sel] of [['cl-input-text', 'input'], ['cl-input-password', 'input'], ['cl-input-search', 'input'], ['cl-textarea', 'textarea'], ['cl-code-editor', 'textarea']]) {
        it(`${tag}: '1', 'a', '2' a frame apart - a follow-up for every key; the field shows 1, 1, 12`, async () => {
            await import(`../../ui/form/${tag.slice(3)}.js`);
            const p = mount('r8-recipe-' + tag); await settle();
            const el = p.querySelector(tag), f = el.querySelector(sel), inputs = [];
            // the follow-up: input on the two fields that send one, else change
            const ev = sel === 'input' ? 'input' : 'change';
            el.addEventListener(ev, e => { if (e instanceof CustomEvent) inputs.push(e.detail.value); });
            const shown = [];
            for (const ch of ['1', 'a', '2']) {
                f.focus(); f.value = f.value + ch; f.dispatchEvent(new Event('input', { bubbles: true }));
                await settle(); shown.push(f.value);
            }
            const got = [inputs.length, shown, p.state.v]; p.remove();
            assert.deepEqual(got, [3, ['1', '1', '12'], '12']);
        });
    }
});

// C9 bound, 1.3 (F6): the frame wait and its escape hatches (hidden page, visibilitychange, the
// backstop) are gone with awaitFrameAfterStop. Kept: with the page hidden at the stop, the second
// await resolves - no separate red: the same claim as F10, under document.hidden.
{
    const STOP = 2e6; let mode = 'off', calls = 0;
    defineComponent('r8-bg-c', class extends Component {
        static props = { n: 0 };
        propsChanged() { calls++; if (calls > STOP) mode = 'off'; if (mode === 'echo') this.dispatchEvent(new CustomEvent('bump', { bubbles: true })); }
        template() { return html`<s>${this.props.n}</s>`; }
    });
    defineComponent('r8-bg-p', class extends Component {
        constructor(p) { super(p); this.state = { n: 0 }; }
        bump() { this.state.n = this.state.n === 1 ? 2 : 1; }
        template() { return html`<r8-bg-c n="${this.state.n}" on-bump="bump"></r8-bg-c>`; }
    });
    const setHidden = (h) => { if (h) Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); else delete document.hidden; };
    describe('r8 C9: an await after a stop, page hidden', function (it) {
        it('hidden at the stop: the second await resolves with no further handler calls', async () => {
            const p = mount('r8-bg-p'); await settle();
            const oe = console.error; console.error = () => {};
            setHidden(true); calls = 0; mode = 'echo'; let got;
            try {
                p.state.n = 1;
                await nextRender(); const atStop = calls;
                const second = nextRender().then(() => 'resolved');
                got = [await Promise.race([second, new Promise(r => setTimeout(() => r('pending'), 1500))]), calls - atStop];
            } finally { mode = 'off'; console.error = oe; setHidden(false); await settle(); p.remove(); }
            assert.deepEqual(got, ['resolved', 0], JSON.stringify(got));
        });
    });
}

// Owner, after step 4.4: cl-textarea / cl-code-editor show a change listener's write to the inner
// field while typing, as 1.2 did (1.2 never wrote the field after typing; 1.3's linked value
// wrote the typed text back). The field follows the page's value, not the typed text.
{
    const TPLW = {
        'cl-textarea': (c) => html`<cl-textarea value="${c.state.v}" on-change="fix"></cl-textarea>`,
        'cl-code-editor': (c) => html`<cl-code-editor value="${c.state.v}" on-change="fix"></cl-code-editor>`,
    };
    for (const tag of Object.keys(TPLW)) {
        defineComponent('r8-write-' + tag, class extends Component {
            constructor(p) { super(p); this.state = { v: '' }; }
            fix(e) { const out = String(e.detail.value).replace(/[^0-9]/g, ''); const f = e.currentTarget.querySelector('textarea'); if (f.value !== out) f.value = out; this.state.v = out; }
            template() { return TPLW[tag](this); }
        });
    }
    describe('r8 field write: cl-textarea and cl-code-editor show the listener\'s write while typing', function (it) {
        for (const tag of Object.keys(TPLW)) {
            it(`${tag}: '1', 'a', '2' a frame apart, the listener writes digits - the field shows 1, 1, 12 and stays after a re-render`, async () => {
                await import(`../../ui/form/${tag.slice(3)}.js`);
                const p = mount('r8-write-' + tag); await settle();
                const el = p.querySelector(tag), f = el.querySelector('textarea'), shown = [];
                for (const ch of ['1', 'a', '2']) {
                    f.focus(); f.value = f.value + ch; f.dispatchEvent(new Event('input', { bubbles: true }));
                    await settle(); shown.push(f.value);
                }
                p.state.v = p.state.v; el.setAttribute('data-x', '1'); await settle(); shown.push(f.value);
                const got = [shown, el.state.value, p.state.v]; p.remove();
                assert.deepEqual(got, [['1', '1', '12', '12'], '12', '12'], JSON.stringify(got));
            });
        }
        // x-model and a page clear still reach the field (review r5 C16)
        for (const tag of Object.keys(TPLW)) {
            it(`${tag}: x-model, typed 'ab', then the page clears - the field is empty`, async () => {
                await import(`../../ui/form/${tag.slice(3)}.js`);
                const name = 'r8-xm-' + tag;
                if (!customElements.get(name)) defineComponent(name, new Function('Component', 'html', `return class extends Component {
                    constructor(p) { super(p); this.state = { t: '' }; }
                    template() { return html\`<${tag} x-model="t"></${tag}>\`; } }`)(Component, html));
                const p = mount(name); await settle();
                const el = p.querySelector(tag), f = el.querySelector('textarea');
                for (const ch of ['a', 'b']) { f.focus(); f.value += ch; f.dispatchEvent(new Event('input', { bubbles: true })); await settle(); }
                const typed = [f.value, p.state.t];
                p.state.t = ''; await settle();
                const got = [typed, f.value]; p.remove();
                assert.deepEqual(got, [['ab', 'ab'], ''], JSON.stringify(got));
            });
        }
    });
}
