/**
 * html.live(() => v), what tools/optimize.js and opt() emit, must show what a plain ${v} shows:
 * a name captured outside it never freezes, and state read inside it re-runs the slot only.
 */
import { describe, assert } from './test-runner.js';
import { defineComponent, html, raw, when, each, memoEach, contain, Component, nextRender } from '../../lib/framework.js';

const plain = fn => fn();
let n = 0;

async function mount(shape, w) {
    const tag = `live-slot-${++n}`;
    const runs = { template: 0 };
    defineComponent(tag, class extends Component {
        state = { t: 0, label: 'L0', items: [{ id: 1, name: 'a' }, { id: 2, name: 'b' }] };
        template() { runs.template++; const label = this.state.label; return shape(this, w, label); }
    });
    const el = document.body.appendChild(document.createElement(tag));
    await nextRender();
    const write = async (fn) => { runs.template = 0; fn(el.state); await nextRender(); return runs.template; };
    return { el, write };
}

// shape: (component, wrapper under test, captured local) => template
const SHAPES = {
    'text': (s, w, l) => html`<p>${w(() => s.state.t + l)}</p>`,
    'attr': (s, w, l) => html`<p title="${w(() => s.state.t + l)}"></p>`,
    'attr multi': (s, w, l) => html`<p class="a ${w(() => s.state.t + l)} b ${l}"></p>`,
    'boolean attr': (s, w, l) => html`<button disabled="${w(() => l === 'L1' && s.state.t >= 0)}"></button>`,
    'url attr': (s, w, l) => html`<a href="${w(() => '/x/' + s.state.t + l)}"></a>`,
    'input value': (s, w, l) => html`<input value="${w(() => s.state.t + l)}">`,
    'svg text': (s, w, l) => html`<svg><text>${w(() => s.state.t + l)}</text></svg>`,
    'style text': (s, w, l) => html`<style>${w(() => `.${l} { order: ${s.state.t} }`)}</style>`,
    'in when thunk': (s, w, l) => html`${when(s.state.t >= 0, () => html`<b>${w(() => s.state.t + l)}</b>`)}`,
    'in when value': (s, w, l) => html`${when(s.state.t >= 0, html`<b>${w(() => s.state.t + l)}</b>`)}`,
    'in each row': (s, w, l) => html`${each(s.state.items, i => html`<li>${w(() => i.name + s.state.t + l)}</li>`, i => i.id)}`,
    'in each row attr': (s, w, l) => html`${each(s.state.items, i => html`<li class="${w(() => i.name + s.state.t + l)}"></li>`, i => i.id)}`,
    'html value': (s, w, l) => html`<div>${w(() => html`<b>${s.state.t}</b>${l}`)}</div>`,
    'each value': (s, w, l) => html`<ul>${w(() => each(s.state.items, i => html`<li>${i.name + l}</li>`, i => i.id))}</ul>`,
    'when value': (s, w, l) => html`<ul>${w(() => when(s.state.t % 2, () => html`<b>${l}</b>`, () => html`<i>${l}</i>`))}</ul>`,
    'array value': (s, w, l) => html`<ul>${w(() => [s.state.t, l])}</ul>`,
    'raw value': (s, w, l) => html`<ul>${w(() => raw(`<b>${s.state.t}${l}</b>`))}</ul>`,
    'null then value': (s, w, l) => html`<ul>${w(() => l === 'L0' ? null : s.state.t)}</ul>`,
    'nested boundary': (s, w, l) => html`<ul>${w(() => w(() => s.state.t + l))}</ul>`,
    'boundary in when thunk result': (s, w, l) => html`<ul>${when(true, () => w(() => s.state.t + l))}</ul>`,
};
const CONDITION_READS_T = ['in when thunk', 'in when value'];

async function steps(shape, w) {
    const { el, write } = await mount(shape, w);
    const seen = [];
    const snap = () => seen.push(el.innerHTML.replace(/<!--.*?-->/g, '') +
        [...el.querySelectorAll('input, button')].map(i => `|${i.value}|${i.disabled}`).join(''));
    snap();
    await write(s => { s.t++; }); snap();
    await write(s => { s.label = 'L1'; }); snap();
    await write(s => { s.items = s.items.map(i => ({ ...i, name: i.name.toUpperCase() })); }); snap();
    await write(s => { s.label = 'L2'; s.t++; }); snap();
    const templateRuns = await write(s => { s.t++; }); snap();
    el.remove();
    return { seen, templateRuns };
}

describe('html.live() - shows what the plain slot shows', function (it) {
    for (const [name, shape] of Object.entries(SHAPES)) it(name, async () => {
        const want = await steps(shape, plain), got = await steps(shape, html.live);
        assert.deepEqual(got.seen, want.seen);
        assert.equal(got.templateRuns, CONDITION_READS_T.includes(name) ? 1 : 0, 'template runs on a state write');
    });

    it('a helper\'s keyed list keeps its nodes and the typed text when a row is pushed', async () => {
        const { el, write } = await mount((s, w) => html`<div>${w(() =>
            each(s.state.items, () => html`<input>`, i => i.id))}</div>`, html.live);
        const input = el.querySelector('input');
        input.value = 'typed';
        assert.equal(await write(s => { s.items.push({ id: 3, name: 'c' }); }), 0);
        assert.equal(el.querySelectorAll('input').length, 3);
        assert.ok(el.querySelector('input') === input, 'same node');
        assert.equal(input.value, 'typed');
        el.remove();
    });

    it('a component prop gets the same object and function, with no extra propsChanged', async () => {
        const changes = { plain: [], live: [] };
        const seen = {};
        const obj = { a: 1 }, fn = () => 7;
        for (const [kind, w] of Object.entries({ plain, live: html.live })) {
            const tag = `live-slot-child-${kind}`;
            defineComponent(tag, class extends Component {
                static props = { obj: null, fn: null, t: 0 };
                propsChanged(prop) { changes[kind].push(prop); }
                template() { return html`<i>${this.props.t}</i>`; }
            });
            const shape = kind === 'plain'
                ? s => html`<live-slot-child-plain obj="${w(() => obj)}" fn="${w(() => fn)}" t="${w(() => s.state.t)}"></live-slot-child-plain>`
                : s => html`<live-slot-child-live obj="${w(() => obj)}" fn="${w(() => fn)}" t="${w(() => s.state.t)}"></live-slot-child-live>`;
            const { el, write } = await mount(shape, w);
            const child = el.querySelector(tag);
            changes[kind].length = 0;
            await write(s => { s.t++; });
            await write(s => { s.label = 'L1'; });
            seen[kind] = [child.props.obj === obj, typeof child.props.fn, child.props.fn(), child.textContent];
            el.remove();
        }
        assert.deepEqual(seen.live, seen.plain);
        assert.deepEqual(seen.live, [true, 'function', 7, '1']);
        assert.deepEqual(changes.live, changes.plain);
    });

    it('a prop read only inside the slot updates it', async () => {
        defineComponent('live-slot-prop', class extends Component {
            static props = { text: '' };
            template() { return html`<i>${html.live(() => this.props.text)}</i>`; }
        });
        const { el, write } = await mount(s => html`<live-slot-prop text="${s.state.t}"></live-slot-prop>`);
        await write(s => { s.t++; });
        assert.equal(el.textContent.trim(), '1');
        const child = el.querySelector('live-slot-prop');
        child.text = 'own';
        await nextRender();
        assert.equal(child.textContent, 'own');
        el.remove();
    });

    it('a refused <style> value is emptied, and the next good one shows', async () => {
        let css = 'a{x:expression(1)}';
        const { el, write } = await mount((s, w) => html`<style>${w(() => (s.state.t, css))}</style>`, html.live);
        assert.equal(el.querySelector('style').textContent, '');
        css = 'b{order:1}';
        await write(s => { s.t++; });
        assert.equal(el.querySelector('style').textContent, 'b{order:1}');
        el.remove();
    });

    it('an app object with a _live key is a value, not a marker', async () => {
        const shape = (s, w) => html`<p>${w(() => ({ _live: true }))}</p>`;
        const { el } = await mount(shape, plain);
        assert.equal(el.querySelector('p').textContent, String({}));
        el.remove();
    });
});

describe('html.live() - beside the other boundaries', function (it) {
    it('in a memoEach() row: state updates, a captured name waits for the row\'s key or memo', async () => {
        const { el, write } = await mount((s, w, l) => html`${memoEach(s.state.items,
            i => html`<li>${w(() => i.name + s.state.t + l)}</li>`, i => i.id)}`, html.live);
        await write(s => { s.t++; });
        assert.equal(el.textContent.trim(), 'a1L0b1L0');
        await write(s => { s.label = 'L1'; });
        assert.equal(el.textContent.trim(), 'a1L0b1L0');
        el.remove();
    });

    it('in a memoEach() row: a prop read only in the slot updates it, though the row is not called again', async () => {
        let rows = 0;
        const items = [{ id: 1 }];
        defineComponent('live-slot-memo-prop', class extends Component {
            static props = { text: '' };
            template() { return html`${memoEach(items, i => { rows++; return html`<li>${html.live(() => this.props.text)}</li>`; }, i => i.id)}`; }
        });
        const el = document.createElement('live-slot-memo-prop');
        el.text = 'a';
        document.body.appendChild(el);
        await nextRender();
        assert.equal(el.textContent.trim(), 'a');
        rows = 0;
        el.text = 'b';
        await nextRender();
        assert.equal(el.textContent.trim(), 'b');
        assert.equal(rows, 0, 'row callbacks');
        el.remove();
    });

    it('in a hand-written contain(): a captured name is stale until the boundary re-runs', async () => {
        const shape = (s, w, l) => html`${contain(() => html`<b>${s.state.items.length}</b><i>${w(() => s.state.t + l)}</i>`)}`;
        const { el, write } = await mount(shape, html.live);
        assert.equal(await write(s => { s.t++; }), 0);
        assert.equal(el.querySelector('i').textContent, '1L0');
        await write(s => { s.label = 'L1'; });
        assert.equal(el.querySelector('i').textContent, '1L0');
        await write(s => { s.items.push({ id: 3, name: 'c' }); });
        assert.equal(el.querySelector('i').textContent, '1L1');
        el.remove();
    });

    it('returned directly by contain(), it resolves there', async () => {
        const { el, write } = await mount((s, w) => html`<p>${contain(() => w(() => s.state.t))}</p>`, html.live);
        assert.equal(el.querySelector('p').textContent, '0');
        assert.equal(await write(s => { s.t++; }), 0);
        assert.equal(el.querySelector('p').textContent, '1');
        el.remove();
    });

    it('a fast value above 500 keyed rows runs no template and no row callback', async () => {
        const counts = {};
        for (const [kind, w] of Object.entries({ plain, live: html.live })) {
            let rows = 0, templates = 0;
            const items = Array.from({ length: 500 }, (_, i) => i);
            const { el, write } = await mount((s, w) =>
                html`<b>${w(() => s.state.t)}</b>${each(items, i => { rows++; return html`<li>${i}</li>`; }, i => i)}`, w);
            rows = 0;
            for (let i = 0; i < 300; i++) templates += await write(s => { s.t++; });
            assert.equal(el.querySelector('b').textContent, '300');
            counts[kind] = [templates, rows];
            el.remove();
        }
        assert.deepEqual(counts, { plain: [300, 150000], live: [0, 0] });
    });
});
