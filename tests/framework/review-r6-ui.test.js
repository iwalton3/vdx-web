/**
 * Review round 6 (1.3.0), phase 4: rows for the cl-* items, each added with its item.
 * Record: triage/2026-12-03-v1x-review-r6 (plan.md; the rows began as plan-checks/zz6p-ui and the coverage reader's probes).
 */
import { describe, assert } from './test-runner.js';
import { defineComponent, html, Component } from '../../lib/framework.js';
import { isWritten } from '../../lib/utils.js';
import '../../ui/form/input-text.js';
import '../../ui/form/input-password.js';
import '../../ui/form/textarea.js';
import '../../ui/form/input-search.js';
import '../../ui/form/input-number.js';
import '../../ui/form/otp.js';
import '../../ui/form/code-editor.js';
import '../../ui/panel/accordion.js';
import '../../ui/selection/autocomplete.js';
import '../../ui/misc/code-runner.js';
import '../../ui/form/calendar.js';
import '../../ui/form/checkbox.js';

const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
const settle = async () => { for (let i = 0; i < 3; i++) await frame(); };
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true }));
async function mountWith(tag, props) {
    const el = document.createElement(tag); Object.assign(el, props);
    document.body.appendChild(el); await settle(); return el;
}

const tabs = [{ header: 'A', content: 'a' }, { header: 'B', content: 'b' }, { header: 'C', content: 'c' }];
const open = (el) => JSON.stringify([...el.querySelectorAll('.accordion-tab')].map((t, i) => t.classList.contains('active') ? i : -1).filter(i => i >= 0));
const click = async (el, i) => { el.querySelectorAll('.accordion-header')[i].click(); await settle(); };
// What the constructor gives for these props: a second element, never clicked
const fresh = async (props) => { const el = await mountWith('cl-accordion', { tabs, ...props }); const o = open(el); el.remove(); return o; };

describe('review r6 C12a: cl-accordion reset() returns the open tabs and mode to the constructor state', function (it) {
    it('R3 multiple, user opens 0 and 2: reset() shows what a new element with the same props shows', async () => {
        const el = await mountWith('cl-accordion', { tabs, activeindex: 0, multiple: true });
        await click(el, 0); await click(el, 2);
        const before = open(el);
        el.reset(); await settle();
        const after = open(el), want = await fresh({ activeindex: 0, multiple: true });
        el.remove();
        assert.equal(before, '[0,2]', 'setup');
        assert.equal(after, want);
    });
    it('R4 multiple {0,2}, the page sets multiple=false (no click): reset() shows the page activeindex', async () => {
        const el = await mountWith('cl-accordion', { tabs, activeindex: 0, multiple: true });
        await click(el, 0); await click(el, 2);
        el.multiple = false; await settle();
        const before = open(el);
        el.reset(); await settle();
        const after = open(el), want = await fresh({ activeindex: 0, multiple: false });
        el.remove();
        assert.equal(before, '[0,2]', 'setup');
        assert.equal(after, want);
    });
    it('R4 mode: after that reset() the element is in single mode - a page activeindex is shown', async () => {
        const el = await mountWith('cl-accordion', { tabs, activeindex: 0, multiple: true });
        await click(el, 0); await click(el, 2);
        el.multiple = false; await settle();
        el.reset(); await settle();
        const atReset = open(el);
        el.activeindex = 1; await settle();
        const after = open(el);
        el.remove();
        assert.equal(after, '[1]');
    });
});

describe('review r6 C13: cl-autocomplete reset("value") also drops the typed draft', function (it) {
    it('delay 100, value "apple", type "applex", reset("value") at 20 ms: at 250 ms the field shows "apple"', async () => {
        const ac = await mountWith('cl-autocomplete', { delay: 100, value: 'apple' });
        const changes = []; ac.addEventListener('change', e => changes.push(e.detail && e.detail.value));
        const i = ac.querySelector('input');
        const f0 = i.value;
        i.value = 'applex'; fire(i, 'input'); await wait(20);
        ac.reset('value'); await frame(); await frame();
        const f1 = i.value;
        await wait(250); await frame(); await frame();
        const got = [f0, f1, i.value, ac.state.inputValue, ac.state.value, changes];
        ac.remove();
        assert.deepEqual(got, ['apple', 'apple', 'apple', 'apple', 'apple', []], JSON.stringify(got));
    });
});

describe('review r6 C14: cl-code-runner reset("activeFile") with no page activeFile opens the first file', function (it) {
    for (const name of ['activeFile', undefined]) it(`files {a.js,b.js}, no activeFile; selectFile("b.js"); reset(${name === undefined ? '' : '"activeFile"'})`, async () => {
        const r = await mountWith('cl-code-runner', { files: { 'a.js': 'A', 'b.js': 'B' } });
        const tab = () => r.querySelector('.cl-tab.active')?.textContent.trim();
        const ta = () => r.querySelector('cl-code-editor textarea');
        const t0 = tab();
        r.selectFile('b.js'); await settle();
        const t1 = tab();
        r.reset(name); await settle();
        const got = [t0, t1, tab(), r.state.active, ta()?.value];
        r.remove();
        assert.deepEqual(got, ['a.js', 'b.js', 'a.js', 'a.js', 'A'], JSON.stringify(got));
    });
});

// The coverage reader's rows against 1.2 (reviews/cover-probes/cover-ui.test.js): D-RANGE, D-CHECK
const mountHTML = async (markup) => {
    const wrap = document.createElement('div'); wrap.innerHTML = markup;
    document.body.appendChild(wrap); await frame(); await frame();
    return [wrap, wrap.firstElementChild];
};

describe('review r6 D-RANGE: a start-only range value seeds the pick, so the next click completes it (as 1.2)', function (it) {
    it('C-RANGE calendar: a start-only range value, then one click', async () => {
        const [wrap, el] = await mountHTML('<cl-calendar selection-mode="range" value="2024-01-10"></cl-calendar>');
        const seen = [];
        el.addEventListener('range-change', (e) => seen.push(e.detail));
        el.selectRangeDate(new Date(2024, 0, 15)); await frame();
        wrap.remove();
        assert.deepEqual(seen, [{ start: '2024-01-10', end: '2024-01-15' }], 'range-change after one click: ' + JSON.stringify(seen));
    });
});

describe('review r6 D-CHECK: non-binary cl-checkbox honours checked when checkboxValue is unset', function (it) {
    it('C-CHECKBOX non-binary with a legacy value= and checked', async () => {
        const [wrap, el] = await mountHTML('<cl-checkbox></cl-checkbox>');
        el.binary = false; el.value = 'opt1'; el.checked = true; await frame(); await frame();
        const ticked = el.querySelector('input').checked;
        wrap.remove();
        assert.equal(ticked, true, 'input.checked = ' + ticked);
    });
    // With checkboxValue unset a tick emits '', so x-model holds '' for ticked: that value still decides
    defineComponent('r6-check-xm', class extends Component {
        constructor(p) { super(p); this.state = { v: null }; }
        template() { return html`<cl-checkbox binary="${false}" x-model="v"></cl-checkbox>`; }
    });
    it('x-model, binary false, no checkboxValue: a click ticks it and it stays ticked', async () => {
        const host = await mountWith('r6-check-xm', {});
        const input = host.querySelector('cl-checkbox input');
        input.click(); await settle();
        const got = [host.state.v, host.querySelector('cl-checkbox input').checked];
        host.remove();
        assert.deepEqual(got, ['', true], JSON.stringify(got));
    });
});

// ---- O3 adopt / D-RESETNOW: a page that filters in its change listener (plan-checks/zz6p-field) ----
// A digits-only page; keys split by frames (the timing P13 loses). Values: [field, component state, page state, change count]
{
// A digits-only page; keys split by frames (the timing P13 loses). Values: [field, component state, page state, change count].
let recipe = 'write', changes = 0;
const onChange = function (e, v) {
    changes++;
    const out = recipe === 'format' ? String(v).replace(/\D/g, '').replace(/(\d)(?=(\d{3})+$)/g, '$1,') : String(v).replace(/\D/g, '');
    this.state.v = recipe === 'format' ? out.replace(/,/g, '') : out;
    const i = e.currentTarget.querySelector('input, textarea');
    if (recipe === 'reset' || recipe === 'both') e.currentTarget.reset('value');
    if (recipe !== 'reset' && i.value !== out) i.value = out;
};
for (const tag of ['cl-input-text', 'cl-input-password', 'cl-textarea']) {
    defineComponent(`r6-f-${tag}`, new Function('Component', 'html', 'onChange', `return class extends Component {
        constructor(p) { super(p); this.state = { v: '' }; }
        change(e, v) { onChange.call(this, e, v); }
        template() { return html\`<${tag} value="\${this.state.v}" on-change="change"></${tag}>\`; }
    }`)(Component, html, onChange));
}
const type = (i, ch) => { i.value += ch; i.dispatchEvent(new Event('input', { bubbles: true })); };
async function run(tag, r, keys, split) {
    recipe = r; changes = 0;
    const p = document.createElement(`r6-f-${tag}`); document.body.appendChild(p); await frame(); await frame();
    const el = p.querySelector(tag), i = el.querySelector('input, textarea');
    i.focus();
    for (const ch of keys) { type(i, ch); if (split) { await frame(); await frame(); } }
    await frame(); await frame();
    const mid = [i.value, el.state.value, p.state.v, changes];
    i.blur(); i.dispatchEvent(new Event('change', { bubbles: true })); await frame(); await frame();
    const got = JSON.stringify(mid) + ' blur ' + JSON.stringify([i.value, el.state.value, p.state.v]);
    p.remove(); return got;
}
describe('review r6 O3 / D-RESETNOW: a page that filters in its change listener', function (it) {
    for (const tag of ['cl-input-text', 'cl-input-password', 'cl-textarea']) {
        for (const split of [false, true]) {
            const when = split ? 'a frame between keys' : 'keys in one frame';
            it(`${tag} O3: the listener writes the inner field (${when}) - the field shows the filtered value`, async () => {
                const got = await run(tag, 'write', '1a', split);
                assert.equal(got, '["1","1","1",2] blur ["1","1","1"]');
            });
            it(`${tag} D-RESETNOW: the listener calls reset('value') only (${when}) - the field shows the page's value`, async () => {
                const got = await run(tag, 'reset', '1a', split);
                assert.equal(got, '["1","1","1",2] blur ["1","1","1"]');
            });
            it(`${tag} both: reset('value') and the inner-field write (${when})`, async () => {
                const got = await run(tag, 'both', '1a', split);
                assert.equal(got, '["1","1","1",2] blur ["1","1","1"]');
            });
        }
        it(`${tag} O3 pin: a listener that reformats the field - once the page's own value arrives, field and state show it`, async () => {
            const got = await run(tag, 'format', '1234', true);
            assert.ok(got.startsWith('["1234","1234","1234",4]'), got);
        });
    }
});
}

// ---- The same shape on the other per-keystroke fields (plan-checks/zz6p-field2; cl-input-mask is a trusted row) ----
// The page accepts the first key, rejects the second, and writes the field back or calls reset('value')
{
// first key, then rejects the second (keeps its value) and either writes the field back or calls reset('value').
// A frame between the keys. Values: [field text(s), component state.value, page state] then the same after blur.
let recipe = 'write', locked = false, last = null, changes = 0;
const CASES = { 'cl-input-text': ['', '1', 'a'], 'cl-input-search': ['', '1', 'a'], 'cl-input-number': ['', '3', '9'], 'cl-otp': [' length="4"', '1', '2'], 'cl-code-editor': ['', 'a', 'b'] };
for (const tag of Object.keys(CASES)) {
    defineComponent(`r6-g-${tag}`, new Function('Component', 'html', 'hook', `return class extends Component {
        constructor(p) { super(p); this.state = { v: ${tag === 'cl-input-number' ? 0 : "''"} }; }
        change(e, v) { hook(this, e, v); }
        template() { return html\`<${tag}${CASES[tag][0]} value="\${this.state.v}" on-change="change"></${tag}>\`; }
    }`)(Component, html, (page, e, v) => {
        changes++;
        if (!locked) { page.state.v = v; return; }
        if (recipe === 'reset') e.currentTarget.reset('value');
        else if (last && last.field.value !== last.before) last.field.value = last.before;
    }));
}
const fieldsOf = (el) => [...el.querySelectorAll('input, textarea')].filter(f => f.type !== 'hidden');
const type = (f, ch) => { last = { field: f, before: f.value }; f.focus(); f.value += ch; f.dispatchEvent(new InputEvent('input', { bubbles: true, data: ch, inputType: 'insertText' })); };
async function run(tag, r) {
    recipe = r; locked = false; changes = 0;
    const p = document.createElement(`r6-g-${tag}`); document.body.appendChild(p); for (let i = 0; i < 4; i++) await frame();
    const el = p.querySelector(tag); const [, k1, k2] = CASES[tag];
    const f0 = fieldsOf(el)[0]; if (tag === 'cl-input-number') f0.value = '';
    type(f0, k1); await frame(); await frame();
    const want = fieldsOf(el).map(f => f.value).join('|');
    locked = true; const f1 = tag === 'cl-otp' ? fieldsOf(el)[1] : fieldsOf(el)[0];
    type(f1, k2); await frame(); await frame(); await frame();
    const snap = () => JSON.stringify([fieldsOf(el).map(f => f.value).join('|'), el.state ? el.state.value : undefined, p.state.v]);
    const mid = snap(); f1.blur(); f1.dispatchEvent(new Event('change', { bubbles: true })); await frame(); await frame();
    const got = `after-key1 fields=${JSON.stringify(want)} | after rejected key ${mid} | after blur ${snap()} | changes=${changes}`;
    const ok = JSON.parse(mid)[0] === want;
    p.remove(); return { got, ok };
}
describe('review r6 O3 / D-RESETNOW, the other per-keystroke fields: the page rejects the second key', function (it) {
    for (const tag of Object.keys(CASES)) for (const r of (tag === 'cl-input-number' ? ['write'] : ['write', 'reset'])) {   // cl-input-number has no reset(): its field is bound to the prop
        it(`${tag}: the listener ${r === 'write' ? 'writes the field back' : "calls reset('value')"} - the field shows what the page holds`, async () => {
            const { got, ok } = await run(tag, r);
            assert.ok(ok, got);
        });
    }
});
}

// ---- O3 pin: a listener that calls reset('value') and writes the same text leaves the value following the page ----
// The adopt's second test (the field already shows the component's value) is what keeps reset()'s
// unwritten state; comparing against the typed text alone re-marks it as the user's
{
    for (const tag of ['cl-input-text', 'cl-input-password', 'cl-textarea']) {
        defineComponent(`r6-pin-${tag}`, new Function('Component', 'html', `return class extends Component {
            constructor(p) { super(p); this.state = { v: '' }; }
            change(e, v) { const out = String(v).replace(/\\D/g, ''); this.state.v = out; e.currentTarget.reset('value');
                const i = e.currentTarget.querySelector('input, textarea'); if (i.value !== out) i.value = out; }
            template() { return html\`<${tag} value="\${this.state.v}" on-change="change"></${tag}>\`; }
        }`)(Component, html));
    }
    describe('review r6 O3 pin: reset(\'value\') plus the field write keeps the value following the page', function (it) {
        for (const tag of ['cl-input-text', 'cl-input-password', 'cl-textarea']) it(`${tag}: a frame between keys, then isWritten is false`, async () => {
            const p = document.createElement(`r6-pin-${tag}`); document.body.appendChild(p); await settle();
            const el = p.querySelector(tag), i = el.querySelector('input, textarea'); i.focus();
            for (const ch of '1a') { i.value += ch; i.dispatchEvent(new Event('input', { bubbles: true })); await frame(); await frame(); }
            const got = [i.value, el.state.value, p.state.v, isWritten(el.state, 'value')];
            p.remove();
            assert.deepEqual(got, ['1', '1', '1', false], JSON.stringify(got));
        });
    });
}
