/**
 * Mount order: mounted() is a step of the settle - it runs in its own turn, once the commit that
 * connected its component is quiet, and nothing is delivered to the component before it: a write
 * from outside (script or the parent's render) is stored at once, so mounted() sees the latest
 * value, and each change is replayed after it (variant A). flushSync() is that settle, run now, in
 * the same order. Rows are the shapes the three Fable passes broke, from the
 * tractability spike (docs/tasklists/2026-12-05-fable3-mount-order/tractability/); most are red on
 * cfb75e8.
 */
import { describe, assert } from './test-runner.js';
import { defineComponent, html, Component, each, when, flushSync, nextRender, reactive, createEffect } from '../../lib/framework.js';
import '../../ui/misc/code-block.js';
import { stopNow } from './loop-helpers.js';
import '../../ui/data/virtual-list.js';

const settle = async () => { for (let i = 0; i < 4; i++) await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); };
const mount = (tag) => { const el = document.createElement(tag); document.body.appendChild(el); return el; };
function capture() {
    const lines = [], oe = console.error, on = (e) => { lines.push('onerror: ' + e.message); e.preventDefault(); };
    console.error = (...a) => { lines.push(String(a[0])); };
    window.addEventListener('error', on);
    return { lines, stop() { console.error = oe; window.removeEventListener('error', on); return lines; } };
}
const log = [];
defineComponent('mo-src', class extends Component {
    static props = { n: 0, ev: 'loaded' };
    propsChanged(name) { if (name === 'n' && this.props.n) this.dispatchEvent(new CustomEvent(this.props.ev, { bubbles: true, detail: 'doc' + this.props.n })); }
    template() { return html`<s>${this.props.n}</s>`; }
});
defineComponent('mo-ed', class extends Component {
    static props = { value: '' };
    mounted() { this.ed = { text: this.props.value }; log.push('mounted ' + this.props.value + (this.props.field ? ', field ' + document.querySelector(this.props.field).value : '')); }
    propsChanged(name, v, old) { if (name === 'value') { log.push((this.ed ? '' : 'BEFORE mounted: ') + `propsChanged ${old}->${v}`); this.ed.text = v; } }
    template() { return html`<b>${this.props.value}</b>`; }
});
defineComponent('mo-pg', class extends Component {
    constructor(p) { super(p); this.state = { open: false, src: 0, text: 'a', busy: false, sync: false }; }
    onLoaded(e) { if (this.state.sync) flushSync(() => { this.state.text = e.detail; }); else this.state.text = e.detail; }
    load() { this.state.open = true; this.state.src++; }
    async awaitResolved() { this.state.busy = true; await Promise.resolve(); this.load(); }
    thenMicrotask() { this.state.busy = true; queueMicrotask(() => this.load()); }
    async awaitResolvedSync() { this.state.sync = true; this.state.busy = true; await Promise.resolve(); this.load(); }
    template() { return html`<div class="${this.state.busy ? 'busy' : ''}"><mo-src n="${this.state.src}" on-loaded="onLoaded"></mo-src>${when(this.state.open, () => html`<mo-ed value="${this.state.text}"></mo-ed>`)}</div>`; }
});
describe('mount order: a render pulled into a commit that was already pending (third pass, r7)', function (it) {
    for (const how of ['awaitResolved', 'thenMicrotask', 'awaitResolvedSync']) it(`a handler writes, hops one microtask, then opens the component (${how})`, async () => {
        const p = mount('mo-pg'); await settle(); log.length = 0;
        const c = capture();
        p[how](); await settle();
        const lines = c.stop(), ed = p.querySelector('mo-ed');
        const got = { log: log.slice(), text: ed.ed && ed.ed.text, shown: ed.textContent, errors: lines.length };
        p.remove(); await settle();
        assert.deepEqual(got, { log: ['mounted doc1', 'propsChanged a->doc1'], text: 'doc1', shown: 'doc1', errors: 0 });
    });
    it('await nextRender() resolves after mounted() and after the early change is replayed', async () => {
        const p = mount('mo-pg'); await settle(); log.length = 0;
        p.awaitResolved(); await nextRender();
        const ed = p.querySelector('mo-ed'), got = { log: log.slice(), shown: ed.textContent };
        p.remove(); await settle();
        assert.deepEqual(got, { log: ['mounted doc1', 'propsChanged a->doc1'], shown: 'doc1' });
    });
});
defineComponent('mo-zpg', class extends Component {
    constructor(p) { super(p); this.state = { open: false, a: 0, b: 0, c: 0, text: 'a', then: '' }; }
    onA() { this.state.open = true; this.state.b++; }
    onB(e) { this.state.text = e.detail; if (this.state.then) this.state.c++; }
    onC() { if (this.state.then === 'remove') this.state.open = false; else if (this.state.then === 'direct') this.querySelector('mo-ed').value = 'direct'; else this.state.text = 'second'; }
    template() { return html`<mo-src ev="a" n="${this.state.a}" on-a="onA"></mo-src><mo-src ev="b" n="${this.state.b}" on-b="onB"></mo-src><mo-src ev="c" n="${this.state.c}" on-c="onC"></mo-src>${when(this.state.open, () => html`<mo-ed value="${this.state.text}"></mo-ed>`)}`; }
});
describe('mount order: a component created in a later pass of a commit (q5z)', function (it) {
    const run = async (then) => { const p = mount('mo-zpg'); await settle(); p.state.then = then; await settle(); log.length = 0; const c = capture(); p.state.a++; await settle(); const lines = c.stop(); const got = { log: log.slice(), errors: lines.length }; p.remove(); await settle(); return got; };
    it('mounted() first, then the change', async () => { assert.deepEqual(await run(''), { log: ['mounted doc1', 'propsChanged a->doc1'], errors: 0 }); });
    // each value is its own change, replayed after mounted() (which reads the last)
    it('two values in later passes: both delivered, after mounted()', async () => { assert.deepEqual(await run('again'), { log: ['mounted second', 'propsChanged a->doc1', 'propsChanged doc1->second'], errors: 0 }); });
    // created and removed within one commit drain: it never mounts, as append(el); el.remove() in
    // one task (owner, 2026-12-06: such a component "shouldn't be depended on for anything meaningful")
    it('removed in a later pass of the same commit: never mounted, nothing delivered', async () => { assert.deepEqual(await run('remove'), { log: [], errors: 0 }); });
    // A script write is stored at once (the setter reads it back); its propsChanged waits for the hook
    it('a handler in a later pass sets the prop directly: stored now, delivered after mounted()', async () => {
        assert.deepEqual(await run('direct'), { log: ['mounted doc1', 'propsChanged a->direct', 'propsChanged direct->doc1'], errors: 0 });
    });
});
// script writes and flushSync() from script: mounted() runs first, inside the write (1.2 and cfb75e8
// delivered first; overnight RESIDUALS R2)
defineComponent('mo-host', class extends Component {
    constructor(p) { super(p); this.state = { v: 'a' }; }
    template() { return html`<mo-ed value="${this.state.v}"></mo-ed>`; }
});
describe('mount order: script writes and flushSync() from script reach the component after mounted()', function (it) {
    it('append(el); el.value = x', async () => {
        log.length = 0; const e = document.createElement('mo-ed'); e.ed = {}; document.body.append(e); e.value = 'b'; await settle(); e.remove();
        assert.deepEqual(log.slice(0, 2), ['mounted b', 'propsChanged ->b']);
    });
    it('append(host); flushSync(() => host.state.v = x)', async () => {
        log.length = 0; const h = mount('mo-host'); h.querySelector('mo-ed').ed = {}; flushSync(() => { h.state.v = 'b'; }); const sync = log.slice(); await settle(); h.remove();
        assert.deepEqual({ sync, log: log.slice(0, 2) }, { sync: ['mounted a', 'propsChanged a->b'], log: ['mounted a', 'propsChanged a->b'] });
    });
});
// flushSync() settles: what it wrote is in the DOM when it returns, and a component its render
// connected has had mounted() first (1.2 and cfb75e8 ran propsChanged() first here, q5y FS).
defineComponent('mo-fs', class extends Component {
    constructor(p) { super(p); this.state = { open: false, src: 0, text: 'a' }; }
    onLoaded(e) { this.state.text = e.detail; }
    template() { return html`<mo-src n="${this.state.src}" on-loaded="onLoaded"></mo-src>${when(this.state.open, () => html`<mo-ed value="${this.state.text}"></mo-ed>`)}`; }
});
describe('mount order: flushSync()', function (it) {
    it('one flushSync() creates the component and changes its prop: current at return, mounted() first', async () => {
        const p = mount('mo-fs'); await settle(); log.length = 0;
        const c = capture();
        try { flushSync(() => { p.state.open = true; p.state.src++; }); } catch (e) { /* mo-ed's propsChanged uses this.ed */ }
        const ed = p.querySelector('mo-ed'), atReturn = { state: p.state.text, prop: ed.props.value, shown: ed.textContent };
        await settle(); c.stop();
        const got = { atReturn, log: log.slice() }; p.remove(); await settle();
        assert.deepEqual(got, { atReturn: { state: 'doc1', prop: 'doc1', shown: 'doc1' }, log: ['mounted doc1', 'propsChanged a->doc1'] });
    });
    it('a flushSync() from a microtask between the creating render and its hook: mounted() first, then the change', async () => {
        const p = mount('mo-fs'); await settle(); log.length = 0;
        const c = capture();
        p.state.open = true; p.state.src++;
        await Promise.resolve();                      // the creating flush has run; its commit has not
        queueMicrotask(() => flushSync(() => {}));    // somebody else's flushSync(), as lib/windowing.js does at setup
        await settle();
        const lines = c.stop(), got = { log: log.slice(), errors: lines.length }; p.remove(); await settle();
        assert.deepEqual(got, { log: ['mounted doc1', 'propsChanged a->doc1'], errors: 0 });
    });
});
// the other promise: mounted() sees the whole commit, x-model's second step included (r2 H6)
defineComponent('mo-field', class extends Component {
    static props = { value: 0 };
    send(v) { this.emitChange(null, v); }
    template() { return html`<b class="f">${this.props.value}</b>`; }
});
defineComponent('mo-new', class extends Component {
    mounted() { log.push('mounted, field shows ' + document.querySelector('#mo-f .f').textContent); }
    template() { return html`<u>n</u>`; }
});
defineComponent('mo-fpg', class extends Component {
    constructor(p) { super(p); this.state = { f: 0, open: false }; }
    onF(e, v) { if (v === 7) { this.state.f = 6; this.state.open = true; } }
    template() { return html`<mo-field id="mo-f" x-model="f" on-change="onF"></mo-field>${when(this.state.open, () => html`<mo-new></mo-new>`)}`; }
});
describe('mount order: mounted() after the whole commit (x-model\'s second step, r2 H6)', function (it) {
    it('a change handler rejects 7 by writing 6 and opens a component: its mounted() reads 6', async () => {
        const p = mount('mo-fpg'); await settle(); log.length = 0;
        p.querySelector('#mo-f').send(7);
        await settle(); const got = { log: log.slice(), field: p.querySelector('#mo-f .f').textContent }; p.remove(); await settle();
        assert.deepEqual(got, { log: ['mounted, field shows 6'], field: '6' });
    });
});

// cl-code-block given its code before mounted() (1.2 too: round 2026-12-05-fable3, cbq5s): the
// change is kept and painted at mount; src, when set, still wins (mounted() fetches it)
describe('mount order: cl-code-block keeps code written before mounted()', function (it) {
    for (const how of ['setter', 'setAttribute', 'flushSync']) it(`append(el), then code by ${how}`, async () => {
        const el = document.createElement('cl-code-block');
        el.setAttribute('language', 'js'); el.setAttribute('code', '// initial');
        if (how === 'flushSync') flushSync(() => { document.body.append(el); el.code = 'let x = 1;'; });
        else { document.body.append(el); if (how === 'setter') el.code = 'let x = 1;'; else el.setAttribute('code', 'let x = 1;'); }
        await settle();
        const shown = el.querySelector('code').textContent.trim(); el.remove();
        assert.equal(shown, 'let x = 1;');
    });
});

// Round 3 of the overnight settle spike: flushSync() keeps the microtask order, and a script write
// waits for mounted()
let moShown = 0;
const moS = { v: 0 };
defineComponent('mo-r3-child', class extends Component {
    mounted() { log.push('child sees ' + moShown); }
    template() { return html`<i></i>`; }
});
defineComponent('mo-r3-parent', class extends Component {
    constructor(p) { super(p); this.state = { v: 0 }; }
    mounted() { this.append(document.createElement('mo-r3-child')); this.state.v = 1; }
    template() { moShown = this.state.v; return html`<b>${this.state.v}</b>`; }
});
defineComponent('mo-r3-dialog', class extends Component {
    static props = { visible: false };
    mounted() { log.push('mounted ' + this.props.visible); }
    propsChanged(name, v, old) { log.push(`${name} ${old}->${v}`); }
    template() { return html`<i></i>`; }
});
describe('mount order: round 3 (flushSync in microtask order; script writes wait)', function (it) {
    for (const sync of [false, true]) it(`a hook connects a child, then writes state: the child mounts first (${sync ? 'flushSync' : 'microtasks'})`, async () => {
        log.length = 0; moShown = 0;
        const el = document.createElement('mo-r3-parent');
        if (sync) flushSync(() => document.body.append(el)); else document.body.append(el);
        await settle(); const got = log.slice(); el.remove(); await settle();
        assert.deepEqual(got, ['child sees 0']);
    });
    // one call per change, in write order, each with its own old value (variant A; was one coalesced call)
    it('append(d); d.visible = true, false, true: mounted() first, then each change; flushSync() settles them at once', async () => {
        log.length = 0;
        const d = mount('mo-r3-dialog');
        d.visible = true; d.visible = false; d.visible = true;
        const atReturn = log.slice();
        flushSync(() => {});
        const got = { atReturn, afterFlush: log.slice() }; d.remove(); await settle();
        assert.deepEqual(got, { atReturn: [], afterFlush: ['mounted true', 'visible false->true', 'visible true->false', 'visible false->true'] });
    });
});

// Variant A (owner, 2026-12-06): a write from outside a component, made before its mounted(), is
// stored at once and replayed after mounted(), one call per change in write order, each with its
// own old value. Rows are Astra round 3's probes (triage/2026-12-06-astra-mount-hold, rounds/3).
defineComponent('mo-a-span', class extends Component {
    static props = { a: 0, v: 0 };
    propsChanged(k) { if (k === 'a') this.v = 2; }
    template() { return html`<i></i>`; }
});
defineComponent('mo-a-spanhost', class extends Component {
    constructor(p) { super(p); this.state = { x: 0 }; }
    template() { return html`<mo-a-span v="${this.state.x}"></mo-a-span>`; }
});
defineComponent('mo-a-aba', class extends Component {
    static props = { a: 0, b: 0 };
    propsChanged(k, v, old) { log.push(`${k} ${old}>${v}`); if (k === 'a') { this.b = 2; this.b = 1; } }
    template() { return html`<i></i>`; }
});
defineComponent('mo-a-throws', class extends Component {
    static props = { v: 0 };
    mounted() { throw new Error('mount failed'); }
    propsChanged(k, v) { log.push('delivered ' + v); }
    template() { return html`<i></i>`; }
});
let moRecover = 0;
defineComponent('mo-a-recover', class extends Component {
    static props = { v: 0 };
    template() { throw new Error('unavailable'); }
    renderError() { moRecover++; return html`<i></i>`; }
});
let moReRenders = 0;
defineComponent('mo-a-reconnect', class extends Component {
    static props = { x: 0 };
    template() { if (++moReRenders === 1) { this.disconnectedCallback(); this.connectedCallback(); } return html`<i></i>`; }
    mounted() { log.push('mounted ' + this.props.x); }
    propsChanged(k, v) { log.push('changed ' + v); }
});
defineComponent('mo-a-detach', class extends Component {
    static props = { v: 0 };
    mounted() { log.push('mounted ' + this.props.v); }
    propsChanged(k, v, old) { log.push(old + '>' + v); }
});
describe('mount order: early writes are replayed after mounted(), each with its own old value (variant A)', function (it) {
    for (const sync of [false, true]) it(`the parent's later write wins over a replayed handler's write (span, ${sync ? 'flushSync' : 'microtasks'})`, async () => {
        const h = mount('mo-a-spanhost'), c = h.querySelector('mo-a-span');
        c.a = 1; h.state.x = 1;
        if (sync) flushSync(() => {});
        await settle(); const got = c.props.v; h.remove(); await settle();
        assert.equal(got, 1);
    });
    it('a handler\'s own writes make the queued change stale; old values follow the writes (aba)', async () => {
        log.length = 0; const c = mount('mo-a-aba');
        c.a = 1; c.b = 1; await settle(); c.remove(); await settle();
        assert.deepEqual(log.slice(), ['a 0>1', 'b 1>2', 'b 2>1']);
    });
    it('a throwing mounted() still replays what waited for it (throws)', async () => {
        log.length = 0; const k = capture(); const c = mount('mo-a-throws');
        c.v = 1; await settle(); c.v = 2; await settle();
        const lines = k.stop(); c.remove(); await settle();
        assert.deepEqual({ log: log.slice(), errors: lines.length }, { log: ['delivered 1', 'delivered 2'], errors: 1 });
    });
    it('props settle once: an early write to a failing template retries it once (recover)', async () => {
        moRecover = 0; const k = capture(); const c = mount('mo-a-recover');
        c.v = 1; await settle(); k.stop(); c.remove(); await settle();
        assert.equal(moRecover, 2);
    });
    it('cl-virtual-list: selectedIndex 0 then -1 before mount selects A (list)', async () => {
        const el = document.createElement('cl-virtual-list');
        el.items = [{ id: 'A' }]; el.keyFn = (i) => i.id; el.selectable = true; el.height = '100px';
        el.renderItem = (i) => html`<div>${i.id}</div>`;
        document.body.append(el); el.selectedIndex = 0; el.selectedIndex = -1;
        await settle(); const got = el.state.selectedKey; el.remove(); await settle();
        assert.equal(got, 'A');
    });
    it('cl-code-block: a code write between two moves is kept (code)', async () => {
        const el = document.createElement('cl-code-block'); el.setAttribute('code', 'first');
        document.body.append(el); await settle();
        const move = () => { el.remove(); document.body.append(el); };
        move(); el.code = 'second'; move(); await settle();
        const got = [el.code, el.querySelector('code').textContent.trim()]; el.remove(); await settle();
        assert.deepEqual(got, ['second', 'second']);
    });
    // r3's reconnect probe (the stale mount-job pointer): the write comes after the reconnect, so
    // no queue exists at the move - the row below is the one that carries a queue (F18)
    it('a reconnect inside the first render: mounted() once, then the later change (reconnect)', async () => {
        log.length = 0; moReRenders = 0; const c = mount('mo-a-reconnect');
        c.x = 1; await settle(); c.remove(); await settle();
        assert.deepEqual(log.slice(), ['mounted 1', 'changed 1']);
    });
    // F18: written after connect, moved before the mount job runs - the queue goes with it (guard;
    // break: `this._early = null;` at the top of disconnectedCallback)
    it('the queue is carried across a reconnect before mounted(): mounted() then 0>1 (F18)', async () => {
        log.length = 0; const c = mount('mo-a-detach');
        c.v = 1; c.remove(); document.body.appendChild(c);
        await settle(); c.remove(); await settle();
        assert.deepEqual(log.slice(), ['mounted 1', '0>1']);
    });
    // I8 (F3; components.md, Writes before mounted()): a write made while detached is not in the
    // queue, so the prop's earlier queued calls are stale - dropped at that write
    it('a write while detached drops the prop\'s earlier queued calls (F3)', async () => {
        log.length = 0; const c = mount('mo-a-detach');
        c.v = 1; c.remove(); c.v = 2; document.body.appendChild(c); c.v = 3;
        await settle(); c.remove(); await settle();
        assert.deepEqual(log.slice(), ['mounted 3', '2>3']);
    });
    // D3 (owner, "Fix the second place"): the same rule inside the replay. A replayed handler that
    // detaches, writes, reconnects and writes again leaves the rest of the queue in el._early,
    // where the detached write drops the stale entry (red when the replay held the rest locally)
    const d3log = [];
    for (const [tag, detachedWrite] of [['mo-d3-w', true], ['mo-d3-g', false]]) defineComponent(tag, class extends Component {
        static props = { kick: 0, v: 0 };
        propsChanged(k, v, old) {
            if (k !== 'kick') { d3log.push(k + ' ' + old + '>' + v); return; }
            const p = this.parentNode; this.remove(); if (detachedWrite) this.v = 2; p.appendChild(this); this.v = 3;
        }
        template() { return html`<i></i>`; }
    });
    it('a replayed handler\'s write while detached drops the replay\'s stale queued call (D3)', async () => {
        d3log.length = 0; const c = mount('mo-d3-w');
        c.kick = 1; c.v = 1;
        await settle(); c.remove(); await settle();
        assert.deepEqual(d3log.slice(), ['v 2>3']);
    });
    // guard (break: the naive fix, re-queueing only calls whose prop still holds the queue's last value)
    it('a replayed handler that reconnects with no detached write: both changes are delivered (D3 guard)', async () => {
        d3log.length = 0; const c = mount('mo-d3-g');
        c.kick = 1; c.v = 1;
        await settle(); c.remove(); await settle();
        assert.deepEqual(d3log.slice(), ['v 0>1', 'v 1>3']);
    });
    // A stop drops every queued write and replay, detached or not (owner, round r4-pair Q1)
    const d2log = [];
    const d2stop = stopNow;
    for (const [tag, reattach] of [['mo-d2-late', false], ['mo-d2-same', true]]) defineComponent(tag, class extends Component {
        static props = { kick: 0, v: 0 };
        propsChanged(k, v, old) {
            if (k !== 'kick') { d2log.push(k + ' ' + old + '>' + v); return; }
            const p = this.parentNode; this.remove(); d2stop();
            if (reattach) { p.appendChild(this); this.v = 3; }
        }
        template() { return html`<i></i>`; }
    });
    const stopped = (lines) => lines.filter(l => l.startsWith('[VDX] loop stopped')).length;
    it('D2 late: a replayed handler detaches and a stop comes; reconnected in a later task, only the write after the stop is delivered', async () => {
        d2log.length = 0; const k = capture(); const c = mount('mo-d2-late');
        c.kick = 1; c.v = 1;
        await settle(); const detached = d2log.slice(); document.body.appendChild(c); c.v = 3;
        await settle(); const lines = k.stop(); c.remove(); await settle();
        assert.deepEqual({ detached, log: d2log.slice(), stops: stopped(lines) }, { detached: [], log: ['v 1>3'], stops: 1 });
    });
    it('D2 same task: a replayed handler detaches, a stop comes, it reconnects and writes; only the write after the stop is delivered', async () => {
        d2log.length = 0; const k = capture(); const c = mount('mo-d2-same');
        c.kick = 1; c.v = 1;
        await settle(); const lines = k.stop(); c.remove(); await settle();
        assert.deepEqual({ log: d2log.slice(), stops: stopped(lines) }, { log: ['v 1>3'], stops: 1 });
    });
    // I9 (F4): a stop retires the pending mount job of an element already detached, and drops its
    // queue (round r4-pair Q1): re-appended, it mounts with the value stored and no propsChanged.
    // The stop is stopNow(), not a flushSync(): flushSync()'s entry would run the mount job first
    it('a stop while detached with a write pending drops the queue: re-appended, mounted() sees the value, no propsChanged (F4)', async () => {
        log.length = 0; const k = capture(); const c = mount('mo-a-detach');
        c.v = 1; c.remove();
        stopNow();
        await new Promise(r => setTimeout(r, 0));
        document.body.appendChild(c); await settle(); const lines = k.stop(); c.remove(); await settle();
        assert.deepEqual({ log: log.slice(), stops: lines.filter(l => l.startsWith('[VDX] loop stopped')).length }, { log: ['mounted 1'], stops: 1 });
    });
    // I3 (round r4-pair): `_isMounted` lags a detach still running its disconnect callbacks; the
    // replay and the mount job test the real connection (probes/tri/a2.test.js)
    for (const mode of ['retire', 'replay']) it(`an ancestor's disconnect callback that ${mode === 'retire' ? 'stops a loop drops' : 'flushes keeps'} the queued writes for the next connection (${mode})`, async () => {
        const seen = [], k = capture();
        customElements.define('mo-i3-parent-' + mode, class extends HTMLElement {
            disconnectedCallback() {
                if (mode === 'retire') stopNow();
                else flushSync(() => {});
            }
        });
        defineComponent('mo-i3-child-' + mode, class extends Component {
            static props = { v: 0 };
            propsChanged(k, v) { seen.push([v, this.isConnected]); }
        });
        const parent = document.createElement('mo-i3-parent-' + mode), child = document.createElement('mo-i3-child-' + mode);
        document.body.append(parent); parent.append(child);
        child.v = 1; child.v = 2; parent.remove();
        await new Promise(r => setTimeout(r, 0));
        document.body.append(child); flushSync(() => {}); child.remove();
        await settle(); const lines = k.stop();
        assert.deepEqual({ seen, stops: lines.filter(l => l.startsWith('[VDX] loop stopped')).length },
            mode === 'retire' ? { seen: [], stops: 1 } : { seen: [[1, true], [2, true]], stops: 0 });
    });
});

// A for both (owner, 2026-12-06): a parent's render write to a component whose mounted() is
// pending follows the same rule as a script write - stored at once, replayed after the hook
// (Astra round 3 held, model)
let moHeldC = null;
defineComponent('mo-h-child', class extends Component {
    static props = { v: 0 };
    template() { return html`<i></i>`; }
});
defineComponent('mo-h-host', class extends Component {
    constructor(p) { super(p); this.state = { x: 0 }; }
    template() { return html`<mo-h-child v="${this.state.x}"></mo-h-child>`; }
});
defineComponent('mo-h-writer', class extends Component {
    mounted() { const h = document.querySelector('mo-h-host'); flushSync(() => { h.state.x = 1; }); }
    template() { return html`<i></i>`; }
});
defineComponent('mo-h-peer', class extends Component {
    mounted() { log.push('peer sees ' + moHeldC.props.v); }
    template() { return html`<i></i>`; }
});
defineComponent('mo-m-field', class extends Component {
    static props = { value: 0 };
    propsChanged(k, v, old) { if (k === 'value') log.push(`${old}>${v}`); }
    template() { return html`<b>${this.props.value}</b>`; }
});
defineComponent('mo-m-page', class extends Component {
    constructor(p) { super(p); this.state = { v: 0 }; }
    template() { return html`<mo-m-field x-model="v"></mo-m-field>`; }
});
defineComponent('mo-m-emitter', class extends Component {
    mounted() { const f = document.querySelector('mo-m-field'); flushSync(() => f.emitChange(null, 7)); f.value = 2; }
    template() { return html`<i></i>`; }
});
describe('mount order: a parent\'s render write follows the early-write rule (A for both)', function (it) {
    for (const sync of [false, true]) it(`another hook's flushSync() writes a pending child's prop: a later hook reads it (held, ${sync ? 'flushSync' : 'microtasks'})`, async () => {
        log.length = 0;
        const w = document.createElement('mo-h-writer'), h = document.createElement('mo-h-host'), p = document.createElement('mo-h-peer');
        document.body.append(w, h); moHeldC = h.querySelector('mo-h-child'); document.body.append(p);
        if (sync) flushSync(() => {});
        await settle(); const got = log.slice(); w.remove(); h.remove(); p.remove(); await settle();
        assert.deepEqual(got, ['peer sees 1']);
    });
    it('x-model\'s mark does not survive a hook\'s write: one later change, from 2 (model)', async () => {
        log.length = 0;
        const e = document.createElement('mo-m-emitter'), pg = document.createElement('mo-m-page');
        document.body.append(e, pg); flushSync(() => {}); await settle(); log.length = 0;
        pg.state.v = 9; await settle(); const got = log.slice(); e.remove(); pg.remove(); await settle();
        assert.deepEqual(got, ['2>9']);
    });
});

// flushSync() runs, at its entry, the continuations queued ahead of its effect flush, as the
// microtask path would (Astra round 3 order; owner, with the held-write ruling). On 1.2 a component
// connected before flushSync() ran mounted() after that flush's effects.
let moOrderShown = 0;
defineComponent('mo-o-c', class extends Component {
    mounted() { log.push('sees ' + moOrderShown); }
    template() { return html`<i></i>`; }
});
describe('mount order: flushSync() runs a mounted() queued ahead of its effects first (order)', function (it) {
    for (const sync of [false, true]) it(`connect, write state, ${sync ? 'flushSync()' : 'microtasks'}: mounted() sees the effect's old value`, async () => {
        log.length = 0; moOrderShown = 0;
        const s = reactive({ v: 0 }), stop = createEffect(() => { moOrderShown = s.v; });
        const c = mount('mo-o-c'); s.v = 1;
        if (sync) flushSync(() => {});
        await settle(); const got = log.slice(); c.remove(); stop.dispose(); await settle();
        assert.deepEqual(got, ['sees 0']);
    });
});
