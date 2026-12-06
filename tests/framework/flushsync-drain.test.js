/**
 * flushSync() drains until nothing is pending (plan 2026-11-29-v1x-path, D1; F6).
 * Ported from controlled-vdx:tests/framework/v2-round.test.js (S16, S16b, A2 contract).
 */
import { describe, assert } from './test-runner.js';
import { defineComponent, Component, html, when, flushSync, nextRender, reactive, createEffect } from '../../lib/framework.js';

const tick = (ms = 60) => new Promise(r => setTimeout(r, ms));
let n = 0;
async function mount(Cls) {
    const tag = `fsd-${++n}`;
    defineComponent(tag, Cls);
    const el = document.createElement(tag);
    document.body.appendChild(el);
    await tick();
    return el;
}

describe('D1: flushSync drains', function (it) {
    it('flushSync leaves the child DOM current', async () => {
        class Child extends Component { static props = { n: 0 }; template() { return html`<output>${this.props.n}</output>`; } }
        defineComponent('fsd-s16-child', Child);
        const p = await mount(class extends Component {
            state = { n: 0 };
            template() { return html`<fsd-s16-child n="${this.state.n}"></fsd-s16-child>`; }
        });
        flushSync(() => { p.state.n = 1; });
        const got = p.querySelector('output').textContent; p.remove();
        assert.equal(got, '1', 'child DOM after flushSync');
    });

    it('flushSync leaves a grandchild DOM current', async () => {
        class G extends Component { static props = { n: 0 }; template() { return html`<output>${this.props.n}</output>`; } }
        defineComponent('fsd-s16-g', G);
        class C extends Component { static props = { n: 0 }; template() { return html`<fsd-s16-g n="${this.props.n}"></fsd-s16-g>`; } }
        defineComponent('fsd-s16-c', C);
        const p = await mount(class extends Component {
            state = { n: 0 };
            template() { return html`<fsd-s16-c n="${this.state.n}"></fsd-s16-c>`; }
        });
        flushSync(() => { p.state.n = 1; });
        const got = p.querySelector('output').textContent; p.remove();
        assert.equal(got, '1', 'grandchild DOM after flushSync');
    });

    it('a newly shown when() branch is in the DOM right after', async () => {
        const el = await mount(class extends Component { state = { show: false }; template() { return html`<div>${when(this.state.show, () => html`<b class="nb">x</b>`)}</div>`; } });
        flushSync(() => { el.state.show = true; });
        const found = !!el.querySelector('.nb'); el.remove();
        assert.equal(found, true, 'branch node present right after flushSync');
    });

    it('a branch shown in a child component by a prop change is in the DOM right after', async () => {
        class C extends Component { static props = { show: false }; template() { return html`<div>${when(this.props.show, () => html`<b class="nb2" ref="nb">x</b>`)}</div>`; } }
        defineComponent('fsd-br-c', C);
        const el = await mount(class extends Component { state = { show: false }; template() { return html`<fsd-br-c show="${this.state.show}"></fsd-br-c>`; } });
        flushSync(() => { el.state.show = true; });
        const c = el.querySelector('fsd-br-c');
        const r = [!!el.querySelector('.nb2'), !!(c.refs && c.refs.nb)]; el.remove();
        assert.deepEqual(r, [true, true], 'branch node and ref right after flushSync');
    });

    // flushSync() settles the switch too (overnight settle model; cfb75e8 left it to a microtask)
    it('a whole-template switch is mounted by flushSync', async () => {
        const el = await mount(class extends Component {
            state = { alt: false };
            template() { return this.state.alt ? html`<b class="alt">b</b>` : html`<i class="main">i</i>`; }
        });
        flushSync(() => { el.state.alt = true; });
        const sync = !!el.querySelector('.alt');
        await nextRender();
        const later = !!el.querySelector('.alt');
        el.remove();
        assert.deepEqual([sync, later], [true, true], 'present right after flushSync, and after nextRender');
    });

    it('flushSync inside an effect (a re-entrant flush) returns without spinning or logging', async () => {
        const s = reactive({ x: 0, y: 0 });
        let other = 0;
        const errs = []; const e = console.error; console.error = (...a) => { errs.push(a.join(' ')); };
        const e1 = createEffect(() => { if (s.x) { s.y = 1; flushSync(() => {}); } });
        const e2 = createEffect(() => { s.y; other++; });
        try {
            s.x = 1;
            await tick(20);
        } finally { console.error = e; e1.dispose(); e2.dispose(); }
        assert.deepEqual([errs.filter(m => m.includes('not quiet')).length, other], [0, 2], '[not-quiet logs, runs of the other effect]');
    });
});
