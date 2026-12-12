/** The function form of when() isolates its branch - documented, so pinned here (docs/templates.md, when()). */
import { describe, assert } from './test-runner.js';
import { defineComponent, html, when, each, Component, nextRender } from '../../lib/framework.js';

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
