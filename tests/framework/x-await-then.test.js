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
