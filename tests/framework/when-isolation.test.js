/** The function form of when() isolates its branch - documented, so pinned here (docs/templates.md, when()). */
import { describe, assert } from './test-runner.js';
import { defineComponent, html, when, each, contain, memoEach, Component, nextRender, reactive } from '../../lib/framework.js';
import { instantiateTemplate, VALUE_GETTER } from '../../lib/core/template-renderer.js';

let n = 0;
async function mount(render) {
    const tag = `when-iso-${++n}`;
    const el0 = { runs: 0 };
    defineComponent(tag, class extends Component {
        state = { on: true, t: 0, label: 'a', items: [{ id: 1 }] };
        template() { el0.runs++; const label = this.state.label; return render(this, label); }
    });
    const el = document.body.appendChild(document.createElement(tag));
    await nextRender();
    const write = async (fn) => { el0.runs = 0; fn(el.state); await nextRender(); return { runs: el0.runs, text: el.textContent.trim() }; };
    return { el, write };
}

describe('when() - function form isolates its branch', function (it) {
    it('state read in the branch re-runs its slot, not the template', async () => {
        const { el, write } = await mount(s => html`${when(s.state.on, () => html`<b>${s.state.t}</b>`)}`);
        const b = el.querySelector('b');
        assert.deepEqual(await write(s => { s.t = 1; }), { runs: 0, text: '1' });
        assert.equal(el.querySelector('b'), b, 'the branch is updated in place');
        el.remove();
    });
    it('so does the else branch, and a branch in an attribute', async () => {
        const { el, write } = await mount(s => html`<i title="${when(s.state.on, () => s.state.t)}">${when(!s.state.on, null, () => s.state.t)}</i>`);
        assert.deepEqual(await write(s => { s.t = 1; }), { runs: 0, text: '1' });
        assert.equal(el.querySelector('i').title, '1');
        el.remove();
    });
    it('a name captured outside the branch still updates', async () => {
        const { el, write } = await mount((s, label) => html`${when(s.state.on, () => html`<b>${s.state.t}${label}</b>`)}`);
        assert.equal((await write(s => { s.label = 'z'; })).text, '0z');
        assert.deepEqual(await write(s => { s.t = 1; }), { runs: 0, text: '1z' });
        el.remove();
    });
    it('what does not isolate: the condition, the value form, each(), a when() that is a whole each() item', async () => {
        const cases = {
            condition: [s => html`${when(s.state.on, () => html`<b>x</b>`, () => html`<b>y</b>`)}`, s => { s.on = false; }, 'y'],
            'value form': [s => html`${when(s.state.on, html`<b>${s.state.t}</b>`)}`, s => { s.t = 1; }, '1'],
            'each()': [s => html`${each(s.state.items, () => html`<b>${s.state.t}</b>`, i => i.id)}`, s => { s.t = 1; }, '1'],
            'each() item': [s => html`${each(s.state.items, () => when(true, () => html`<b>${s.state.t}</b>`), i => i.id)}`, s => { s.t = 1; }, '1'],
        };
        for (const [name, [render, change, text]] of Object.entries(cases)) {
            const { el, write } = await mount(render);
            assert.deepEqual(await write(change), { runs: 1, text }, name);
            el.remove();
        }
    });
});

describe('when() - function form over contain()', function (it) {
    const shows = async (render) => {
        const { el, write } = await mount(render);
        const seen = [el.textContent.trim()];
        for (const step of [s => { s.on = false; }, s => { s.t = 1; }, s => { s.on = true; }, s => { s.label = 'z'; }]) seen.push((await write(step)).text);
        el.remove();
        return seen;
    };
    // on: the label, off: t
    for (const [name, render] of Object.entries({
        'two contain() branches': s => html`<p>${when(s.state.on, () => contain(() => s.state.label), () => contain(() => s.state.t))}</p>`,
        'one branch a contain() in value form': s => html`<p>${when(s.state.on, () => contain(() => s.state.label), contain(() => s.state.t))}</p>`,
        'a when() in the branch': s => html`<p>${when(true, () => when(s.state.on, () => contain(() => s.state.label), () => contain(() => s.state.t)))}</p>`,
        'inside a contain()': s => html`<p>${contain(() => when(s.state.on, () => contain(() => s.state.label), () => contain(() => s.state.t)))}</p>`,
    })) it(`flipping the condition replaces the boundary: ${name}`, async () => {
        assert.deepEqual(await shows(render), ['a', '0', '1', 'a', 'z']);
    });
    for (const [name, wrap] of Object.entries({ 'in a slot': v => v(), 'in a contain()': v => contain(v) }))
        it(`flipping between two memoEach() over the same items renders the other rows: ${name}`, async () => {
            const { el, write } = await mount(s => html`<p>${wrap(() => when(s.state.on,
                () => memoEach(s.state.items, i => html`<b>row ${i.id}</b>`, i => i.id), () => memoEach(s.state.items, i => html`<i>tile ${i.id}</i>`, i => i.id)))}</p>`);
            assert.equal((await write(s => { s.on = false; })).text, 'tile 1');
            assert.equal((await write(s => { s.on = true; })).text, 'row 1');
            el.remove();
        });
    const rows = (text) => memoEach([1], () => html`<b>${text}</b>`, i => i);
    for (const [name, render] of Object.entries({
        'contain(), each returning the list': s => when(s.state.on, () => contain(() => rows('A')), () => contain(() => rows('B'))),
        'the same inside a contain()': s => contain(() => when(s.state.on, () => contain(() => rows('A')), () => contain(() => rows('B')))),
        'a list and a contain() returning one': s => when(s.state.on, () => rows('A'), () => contain(() => rows('B'))),
    })) it(`flipping does not keep the rows of the other branch: ${name}`, async () => {
        const { el, write } = await mount(s => html`<p>${render(s)}</p>`);
        const seen = [el.textContent.trim()];
        for (const on of [false, true]) seen.push((await write(s => { s.on = on; })).text);
        el.remove();
        assert.deepEqual(seen, ['A', 'B', 'A']);
    });
    it('the slot holds the branch, not the marker: one marker in two slots', async () => {
        const a = contain(() => 'A'), b = contain(() => 'B');
        const { el, write } = await mount(s => html`${when(s.state.on, () => a, () => b)}${when(false, null, () => a)}`);
        const seen = [el.textContent.trim()];
        for (const on of [false, true]) seen.push((await write(s => { s.on = on; })).text);
        el.remove();
        assert.deepEqual(seen, ['AA', 'BA', 'AA']);
    });
    it('a frozen marker renders', async () => {
        const marker = Object.freeze(contain(() => 'F'));
        const { el } = await mount(s => html`<p>${when(s.state.on, () => marker)}</p>`);
        assert.equal(el.textContent.trim(), 'F');
        el.remove();
    });
    it('a replaced boundary is not kept in the effects of its template', async () => {
        const state = reactive({ on: true }), value = () => when(state.on, () => contain(() => 'A'), () => contain(() => 'B'));
        value[VALUE_GETTER] = true;
        const { fragment, effects, cleanup } = instantiateTemplate(html`<p>${0}</p>`._compiled, [value], {});
        const p = fragment.firstChild, before = effects.length;
        document.body.appendChild(p);
        for (let i = 0; i < 5; i++) { state.on = !state.on; await nextRender(); }
        assert.equal(p.textContent, 'B');
        assert.equal(effects.length, before);
        cleanup();
        assert.equal(p.textContent, '', 'the slot disposed its boundary');
        p.remove();
    });
    it('the same branch keeps its boundary when the template re-runs', async () => {
        let runs = 0;
        const { el, write } = await mount((s, label) => html`<i>${label}</i>${when(s.state.on, () => contain(() => { runs++; return html`<b>${s.state.t}</b>`; }), () => contain(() => 'off'))}`);
        const b = el.querySelector('b');
        runs = 0;
        assert.deepEqual(await write(s => { s.label = 'z'; }), { runs: 1, text: 'z0' });
        assert.equal(runs, 0, 'not re-run');
        assert.equal(el.querySelector('b'), b, 'same node');
        el.remove();
    });
});

// A flip replaces what the branch showed, also where one helper wrote both branches: each way to write
// the when(), in each place it can stand. The same branch, rendered again, is kept.
const card = (v) => html`<label>${contain(() => v)}${memoEach([1], () => html`<b>${v}</b>`, i => i)}<input></label>`;
const A = () => card('a'), B = () => card('b');
const shapes = {
    'functions': on => when(on, A, B),
    'values': on => when(on, A(), B()),
    'a when() in a value': on => when(on, when(true, A), when(true, B)),
    'a value in a function': on => when(true, () => when(on, A(), B())),
    'one branch deeper': on => when(on, when(false, null, A), B()),
};
defineComponent('when-iso-child', class extends Component { template() { return html`<i>${this.props.children}</i>`; } });
describe('when() - a flip replaces the branch', function (it) {
    for (const [place, render] of Object.entries({
        'in a slot': (s, show) => html`<p>${show(s.state.on)}</p>`,
        'in a contain()': (s, show) => html`<p>${contain(() => show(s.state.on))}</p>`,
        'in a contain() in a contain()': (s, show) => html`<p>${contain(() => contain(() => show(s.state.on)))}</p>`,
        'as a whole each() item': (s, show) => html`${each(s.state.items, () => show(s.state.on), i => i.id)}`,
        'as the whole template': (s, show) => show(s.state.on),
        'as the children of a component': (s, show) => html`<when-iso-child>${show(s.state.on)}</when-iso-child>`,
    })) it(place, async () => {
        for (const [shape, show] of Object.entries(shapes)) {
            const { el, write } = await mount(s => { void s.state.t; return render(s, show); });
            const seen = [el.textContent.trim()], inputs = [el.querySelector('input')];
            for (const step of [s => { s.on = false; }, s => { s.t = 1; }, s => { s.on = true; }]) {
                seen.push((await write(step)).text);
                inputs.push(el.querySelector('input'));
            }
            el.remove();
            assert.deepEqual([seen, inputs.map((x, i) => !!x && x === inputs[i - 1]), inputs.filter(Boolean).length], [['aa', 'bb', 'bb', 'aa'], [false, false, true, false], 4], shape);
        }
    });
    it('a whole template with one branch, and a renderError() that is one', async () => {
        const { el, write } = await mount(s => when(s.state.on, () => html`<p>shown</p>`));
        assert.deepEqual([el.textContent.trim(), (await write(s => { s.on = false; })).text, (await write(s => { s.on = true; })).text], ['shown', '', 'shown']);
        el.remove();
        defineComponent('when-iso-error', class extends Component { template() { throw new Error('expected by the test'); } renderError() { return when(true, () => html`<p>sorry</p>`); } });
        const bad = document.body.appendChild(document.createElement('when-iso-error'));
        await nextRender();
        assert.equal(bad.textContent.trim(), 'sorry');
        bad.remove();
    });
    // What a list keeps is kept for one path of branches: whose branch it was counts
    const rows = (text) => memoEach([1], () => html`<b>${text}</b>`, i => i), no = (fn) => when(false, null, fn);
    const around = on => on ? no(() => contain(() => rows('A'))) : contain(() => no(() => rows('B')));
    for (const [name, render] of Object.entries({
        'a when() around a contain(), and in one': s => when(true, () => around(s.state.on)),
        'the same, in a contain()': s => contain(() => around(s.state.on)),
        'a list, and one in a contain()': s => when(true, () => s.state.on ? no(() => rows('A')) : contain(() => no(() => rows('B')))),
    })) it(`the rows are the branch's own: ${name}`, async () => {
        const { el, write } = await mount(s => html`<p>${render(s)}</p>`);
        const seen = [el.textContent.trim()];
        for (const on of [false, true]) seen.push((await write(s => { s.on = on; })).text);
        el.remove();
        assert.deepEqual(seen, ['A', 'B', 'A']);
    });
    it('a contain() that runs again on the same branch keeps its row cache', async () => {
        let runs = 0, boundary = 0;
        const list = [{ id: 1 }];
        const { el, write } = await mount(s => html`<p>${contain(() => { boundary++; void s.state.t; return when(true, () => memoEach(list, () => { runs++; return html`<b>x</b>`; }, i => i.id)); })}</p>`);
        for (const t of [1, 2, 3]) await write(s => { s.t = t; });
        el.remove();
        assert.deepEqual([boundary, runs], [4, 1]);
    });
    it('a list written straight into the slot takes no rows from the contain() that was there', async () => {
        const list = (label) => memoEach([1], () => html`<b>${label}</b>`, i => i);
        const { el, write } = await mount(s => html`<p>${s.state.on ? contain(() => list('old')) : list('new')}</p>`);
        const seen = [el.textContent];
        await write(s => { s.on = false; });
        seen.push(el.textContent);
        el.remove();
        assert.deepEqual(seen, ['old', 'new']);
    });
    it('what the rows of a hidden branch held is released while it is hidden', async () => {
        // The runners start the browser with gc(); a browser opened by hand has none and shows nothing here
        if (typeof gc !== 'function') { assert.ok(!navigator.webdriver, 'the runner did not expose gc()'); return; }
        const pause = () => new Promise(r => setTimeout(r, 10));
        for (const wrap of [v => v(), v => contain(v)]) {
            let ref;
            const row = () => { const input = document.createElement('input'); ref = new WeakRef(input); return html`<b>${input}</b>`; };
            const { el, write } = await mount(s => html`<p>${wrap(() => when(s.state.on, () => memoEach([1], row, i => i)))}</p>`);
            await pause(); gc();
            const shown = !!ref.deref();
            await write(s => { s.on = false; });
            await pause(); gc(); await pause(); gc();
            const hidden = !!ref.deref();
            el.remove();
            assert.deepEqual([shown, hidden], [true, false]);
        }
    });
    it('what a row made goes with its branch, also when the branch between is empty', async () => {
        for (const wrap of [v => v(), v => contain(v)]) {
            const { el, write } = await mount(s => html`<p>${wrap(() => when(s.state.on, () => memoEach([1], () => html`<b>${document.createElement('input')}</b>`, i => i)))}</p>`);
            const first = el.querySelector('input');
            await write(s => { s.on = false; });
            await write(s => { s.on = true; });
            const again = el.querySelector('input');
            el.remove();
            assert.deepEqual([!!first, !!again, again === first], [true, true, false]);
        }
    });
});
