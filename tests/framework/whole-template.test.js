/** What template() may return besides a plain html`` template: a helper, text, nothing (docs/templates.md). */
import { describe, assert } from './test-runner.js';
import { defineComponent, html, Component, when, each, memoEach, contain, raw, reactive, nextRender } from '../../lib/framework.js';

let n = 0;
/** Mount a component whose template() is `T`, run the steps, and give the text after each and what was logged */
const run = async (T, ...steps) => {
    const tag = 'whole-' + (++n), logs = [], oe = console.error, seen = [];
    defineComponent(tag, T.prototype instanceof Component ? T : class extends Component { template() { return T(this); } });
    console.error = (...a) => { logs.push(a.map(x => x && x.message || String(x)).join(' ')); };
    const el = document.createElement(tag);
    try {
        document.body.appendChild(el); await nextRender();
        seen.push(el.textContent.trim());
        for (const step of steps) { step(el); await nextRender(); seen.push(el.textContent.trim()); }
    } finally { console.error = oe; el.remove(); }
    return { el, seen, logs };
};

describe('a whole template that is a helper', function (it) {
    const s = reactive({ ids: [1, 2], t: 0, x: 0 });
    const forms = {
        'contain()': [() => contain(() => html`<b>${s.ids.join()}</b>`), '1,2', '1,2,3'],
        'memoEach()': [() => memoEach(s.ids, i => html`<b>${i}</b>`, i => i), '12', '123'],
        'each()': [() => each(s.ids, i => html`<b>${i}</b>`, i => i), '12', '123'],
        'when() over a helper': [() => when(s.ids.length > 2, () => contain(() => html`<b>many</b>`), () => each(s.ids, i => html`<b>${i}</b>`)), '12', 'many'],
        'nothing, then a template': [() => s.ids.length > 2 ? html`<b>many</b>` : null, '', 'many'],
        'text': [() => 'n' + s.ids.length, 'n2', 'n3'],
        'raw()': [() => raw(`<b>${s.ids.length}</b>`), '2', '3'],
    };
    for (const [name, [T, a, b]] of Object.entries(forms)) it(name + ' renders, updates, and goes back', async () => {
        s.ids = [1, 2];
        const r = await run(T, () => { s.ids = [1, 2, 3]; }, () => { s.ids = [1, 2]; });
        assert.deepEqual([r.seen, r.logs], [[a, b, a], []]);
    });
    it('a row keeps its element; a contain() runs without template()', async () => {
        s.ids = [1, 2]; let runs = 0, kept;
        const r = await run(() => each(s.ids, i => html`<b>${i}</b>`, i => i), (el) => { el._b = el.querySelector('b'); s.ids = [1, 3]; }, (el) => { kept = el.querySelector('b') === el._b; });
        assert.deepEqual([r.seen[1], kept], ['13', true]);
        s.t = 0;
        const q = await run(() => { runs++; return contain(() => html`<b>${s.t}</b>`); }, () => { runs = 0; s.t = 1; });
        assert.deepEqual([q.seen, runs], [['0', '1'], 0]);
    });
    it('template() is called without an argument', async () => {
        const args = [];
        await run(class extends Component { template() { args.push(arguments.length); void s.x; return html`x`; } }, () => { s.x++; });
        assert.ok(args.length >= 2 && args.every(a => a === 0), String(args));
    });
});
