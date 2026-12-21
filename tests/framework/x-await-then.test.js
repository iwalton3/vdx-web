/**
 * <x-await-then> is not a thenable, and a component with a member named `then` gets a warning:
 * awaiting such an element, or whenMounted() on it, calls then(resolve, reject).
 */
import { describe, assert } from './test-runner.js';
import { defineComponent, Component, html, awaitThen } from '../../lib/framework.js';

const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
const race = (p, ms) => Promise.race([p.then(() => 'settled', () => 'rejected'), new Promise(r => setTimeout(() => r('pending'), ms))]);
const thenWarnings = (fn) => {
    const warns = [], ow = console.warn;
    console.warn = (...a) => { warns.push(String(a[0])); };
    try { fn(); } finally { console.warn = ow; }
    return warns.filter(w => w.includes('member named "then"')).length;
};

describe('x-await-then: not a thenable', function (it) {
    it('awaitThen(): the callback gets only the value, and whenMounted("x-await-then") settles', async () => {
        const calls = [], rejections = [];
        const h = (e) => { rejections.push(String(e.reason)); e.preventDefault(); };
        window.addEventListener('unhandledrejection', h);
        defineComponent('xat-host', class extends Component {
            template() { return html`${awaitThen(Promise.resolve({ name: 'n' }), (d) => { calls.push(typeof d); return html`<i>${d.name.toUpperCase()}</i>`; }, html`<s>…</s>`)}`; }
        });
        const el = document.createElement('xat-host'); document.body.append(el);
        await frame();
        const mounted = await race(el.whenMounted('x-await-then'), 300);
        await frame(); await frame();
        window.removeEventListener('unhandledrejection', h);
        const text = el.textContent.trim(); el.remove();
        const got = { valueOnly: calls.length > 0 && calls.every(t => t === 'object'), mounted, rejections, text };
        assert.deepEqual(got, { valueOnly: true, mounted: 'settled', rejections: [], text: 'N' }, JSON.stringify(calls));
    });
});

describe('defineComponent: a member named then warns', function (it) {
    it('a prop named then', () => {
        assert.equal(thenWarnings(() => defineComponent('xat-prop', class extends Component { static props = { then: null }; })), 1);
    });
    it('a method named then', () => {
        assert.equal(thenWarnings(() => defineComponent('xat-method', class extends Component { then() { return 1; } })), 1);
    });
    it('a method named then: at defineComponent only, not again at an instance', () => {
        let atDefine = 0, atInstances = 0;
        atDefine = thenWarnings(() => defineComponent('xat-method2', class extends Component { then() { return 1; } }));
        const a = document.createElement('xat-method2'), b = document.createElement('xat-method2');
        atInstances = thenWarnings(() => { document.body.append(a); document.body.append(b); });
        a.remove(); b.remove();
        assert.deepEqual({ atDefine, atInstances }, { atDefine: 1, atInstances: 0 });
    });
    it('a getter named then', () => {
        assert.equal(thenWarnings(() => defineComponent('xat-getter', class extends Component { get then() { return 1; } })), 1);
    });
    it('the options format: a method named then', () => {
        assert.equal(thenWarnings(() => defineComponent('xat-options', { methods: { then() { return 1; } }, template() { return html`<i></i>`; } })), 1);
    });
    it('a class field named then: at the first instance, once per class', async () => {
        let atDefine = 0, atFirst = 0, atSecond = 0;
        atDefine = thenWarnings(() => defineComponent('xat-field', class extends Component { then = () => 1; }));
        const a = document.createElement('xat-field'), b = document.createElement('xat-field');
        atFirst = thenWarnings(() => document.body.append(a));
        atSecond = thenWarnings(() => document.body.append(b));
        a.remove(); b.remove();
        assert.deepEqual({ atDefine, atFirst, atSecond }, { atDefine: 0, atFirst: 1, atSecond: 0 });
    });
    it('no warning without one', () => {
        assert.equal(thenWarnings(() => defineComponent('xat-none', class extends Component { thenFn() { return 1; } })), 0);
    });
});

// A hand-written <x-await-then then="${fn}"> (the 1.2 prop name) renders nothing; it says so, once
// per page. The warning latch is module state: these rows assume no earlier file resolved an
// <x-await-then> with no then-fn (the suite has none; a new one would turn the first row red).
describe('x-await-then: resolved with no then-fn', function (it) {
    async function mountWarn(tag, tpl) {
        const warns = [], ow = console.warn;
        console.warn = (...a) => { warns.push(String(a[0])); };
        defineComponent(tag, class extends Component { template() { return tpl(); } });
        const el = document.createElement(tag); document.body.append(el);
        try { await frame(); await frame(); await frame(); } finally { console.warn = ow; }
        const got = { text: el.textContent.trim(), warns: warns.filter(w => w.includes('x-await-then')) };
        el.remove();
        return got;
    }
    it('an element made by hand, props set after connect: no warning before anything resolved', async () => {
        const warns = [], ow = console.warn;
        console.warn = (...a) => { warns.push(String(a[0])); };
        const el = document.createElement('x-await-then'); document.body.append(el);
        try {
            await frame();
            el.thenFn = (v) => html`<i>got ${v}</i>`; el.promise = Promise.resolve(5);
            await frame(); await frame();
        } finally { console.warn = ow; }
        const got = { text: el.textContent.trim(), warns: warns.filter(w => w.includes('x-await-then')).length };
        el.remove();
        assert.deepEqual(got, { text: 'got 5', warns: 0 });
    });
    it('then="${fn}" warns once and names then-fn / awaitThen()', async () => {
        const got = await mountWarn('xat-nothen-1', () => html`<x-await-then promise="${Promise.resolve(1)}" then="${(v) => html`<i>got ${v}</i>`}"></x-await-then>`);
        assert.deepEqual({ text: got.text, warns: got.warns.length }, { text: '', warns: 1 }, JSON.stringify(got));
        assert.ok(/then-fn/.test(got.warns[0]) && /awaitThen/.test(got.warns[0]), got.warns[0]);
    });
    it('a second instance does not warn again', async () => {
        const got = await mountWarn('xat-nothen-2', () => html`<x-await-then promise="${Promise.resolve(1)}" then="${(v) => html`<i>got ${v}</i>`}"></x-await-then>`);
        assert.deepEqual({ text: got.text, warns: got.warns.length }, { text: '', warns: 0 }, JSON.stringify(got));
    });
    it('then-fn="${fn}" by hand renders and is silent', async () => {
        const got = await mountWarn('xat-nothen-3', () => html`<x-await-then promise="${Promise.resolve(2)}" then-fn="${(v) => html`<i>got ${v}</i>`}"></x-await-then>`);
        assert.deepEqual({ text: got.text, warns: got.warns.length }, { text: 'got 2', warns: 0 }, JSON.stringify(got));
    });
    it('awaitThen() renders and is silent', async () => {
        const got = await mountWarn('xat-nothen-4', () => html`${awaitThen(Promise.resolve(3), (v) => html`<i>got ${v}</i>`)}`);
        assert.deepEqual({ text: got.text, warns: got.warns.length }, { text: 'got 3', warns: 0 }, JSON.stringify(got));
    });
});

// A never-settling promise's .then closure used to hold the element, so a removed <x-await-then>
// (and its host) stayed alive while the app held the promise. Needs gc(): run-framework-tests.js
// and run-framework-file.mjs launch with --expose-gc.
let retainSeq = 0;
async function leakCheck(box, sameTask = false) {
    const tag = `xat-retain-${++retainSeq}`;
    defineComponent(tag, class extends Component { template() { return html`${awaitThen(box.p, () => html`<i>x</i>`, html`<s>wait</s>`)}`; } });
    let host = document.createElement(tag); document.body.append(host);
    if (!sameTask) { await frame(); await frame(); }
    const refs = { inner: new WeakRef(host.querySelector('x-await-then')), host: new WeakRef(host) };
    host.remove(); host = null; box.p = null;
    for (let i = 0; i < 6; i++) { await frame(); globalThis.gc(); }
    return { innerAlive: !!refs.inner.deref(), hostAlive: !!refs.host.deref() };
}

describe('x-await-then: a removed element is let go while its promise is pending', function (it) {
    it('needs gc()', () => assert.equal(typeof globalThis.gc, 'function'));
    it('control: a pending promise nobody else holds - the element is collected', async () => {
        const got = await leakCheck({ p: new Promise(() => {}) });
        assert.deepEqual(got, { innerAlive: false, hostAlive: false });
    });
    it('a pending promise the app still holds - the removed element is collected', async () => {
        window.__held = new Promise(() => {});
        const got = await leakCheck({ p: window.__held });
        assert.deepEqual(got, { innerAlive: false, hostAlive: false });
    });
    it('a pending promise the app still holds - removed in the task that appended it (before mounted()): collected', async () => {
        window.__held3 = new Promise(() => {});
        const got = await leakCheck({ p: window.__held3 }, true);
        assert.deepEqual(got, { innerAlive: false, hostAlive: false });
    });
    it('removed and re-attached while pending: still renders when the promise settles', async () => {
        let resolve; const p = new Promise(r => { resolve = r; });
        defineComponent('xat-retain-move', class extends Component { template() { return html`${awaitThen(p, (v) => html`<i>got ${v}</i>`, html`<s>wait</s>`)}`; } });
        const host = document.createElement('xat-retain-move'); document.body.append(host);
        await frame(); await frame();
        const before = host.textContent.trim();
        host.remove(); await frame(); document.body.append(host); await frame();
        resolve(7); await frame(); await frame();
        const after = host.textContent.trim(); host.remove();
        assert.deepEqual({ before, after }, { before: 'wait', after: 'got 7' });
    });
    it('the promise prop swapped while the first, app-held promise is pending - then removed: collected', async () => {
        window.__held2 = new Promise(() => {});
        defineComponent('xat-retain-swap', class extends Component {
            constructor(p) { super(p); this.state = { p: window.__held2 }; }
            template() { return html`${awaitThen(this.state.p, (v) => html`<i>got ${v}</i>`, html`<s>wait</s>`)}`; }
        });
        let host = document.createElement('xat-retain-swap'); document.body.append(host);
        await frame(); await frame();
        const before = host.textContent.trim();
        host.state.p = Promise.resolve(4);
        await frame(); await frame();
        const after = host.textContent.trim();
        const inner = new WeakRef(host.querySelector('x-await-then'));
        host.state.p = null; await frame();
        host.remove(); host = null;
        for (let i = 0; i < 6; i++) { await frame(); globalThis.gc(); }
        assert.deepEqual({ before, after, innerAlive: !!inner.deref() }, { before: 'wait', after: 'got 4', innerAlive: false });
    });
    for (const how of ['sync move (insertBefore)', 'removed, a frame later re-attached']) {
        it(`the x-await-then element itself, ${how}, while pending: still renders`, async () => {
            let resolve; const p = new Promise(r => { resolve = r; });
            const tag = `xat-retain-inner-${++retainSeq}`;
            defineComponent(tag, class extends Component { template() { return html`<b></b>${awaitThen(p, (v) => html`<i>got ${v}</i>`, html`<s>wait</s>`)}`; } });
            const host = document.createElement(tag); document.body.append(host);
            await frame(); await frame();
            const inner = host.querySelector('x-await-then'), b = host.querySelector('b');
            if (how.startsWith('sync')) host.insertBefore(inner, b);
            else { inner.remove(); await frame(); host.append(inner); }
            await frame();
            resolve(9); await frame(); await frame();
            const after = inner.textContent.trim(), same = inner.isConnected; host.remove();
            assert.deepEqual({ after, same }, { after: 'got 9', same: true });
        });
    }
    it('removed and re-attached after it settled: keeps its content', async () => {
        const p = Promise.resolve(8);
        defineComponent('xat-retain-move2', class extends Component { template() { return html`${awaitThen(p, (v) => html`<i>got ${v}</i>`, html`<s>wait</s>`)}`; } });
        const host = document.createElement('xat-retain-move2'); document.body.append(host);
        await frame(); await frame();
        host.remove(); await frame(); document.body.append(host); await frame(); await frame();
        const after = host.textContent.trim(); host.remove();
        assert.equal(after, 'got 8');
    });
});
