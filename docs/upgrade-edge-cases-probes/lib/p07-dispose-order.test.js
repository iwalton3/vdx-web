/**
 * Keyed items are disposed in one order (plan 2026-11-29-v1x-path, E4 T4, a NAMED CHANGE):
 * effects first, then the nodes - on removal and on a same-key structure change alike.
 * On 1.2 the structure-change path removed the nodes first, so a component inside a
 * when() in the item unmounted after its sibling instead of before.
 */
import { describe, assert } from '/tests/framework/test-runner.js';
import { defineComponent, Component, html, each, when, flushSync } from '/lib/framework.js';

const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
const log = [];
class A extends Component { unmounted() { log.push('a'); } template() { return html`<i>a</i>`; } }
class C extends Component { unmounted() { log.push('c'); } template() { return html`<i>c</i>`; } }
defineComponent('t4-a', A);
defineComponent('t4-c', C);
class L extends Component {
    state = { items: [{ id: 1, alt: true }] };
    template() {
        return html`<div>${each(this.state.items, it => it.alt
            ? html`<div><t4-a></t4-a>${when(true, () => html`<t4-c></t4-c>`)}</div>`
            : html`<p>replaced</p>`, it => it.id)}</div>`;
    }
}
defineComponent('t4-list', L);

describe('E4 T4: keyed dispose order', function (it) {
    it('removing an item: the when() child unmounts first', async () => {
        const el = document.createElement('t4-list'); document.body.appendChild(el); await frame();
        log.length = 0;
        flushSync(() => { el.state.items = []; }); await frame();
        const got = [...log]; el.remove();
        assert.deepEqual(got, ['c', 'a'], 'removal order');
    });
    it('same key, new structure: the same order as removal', async () => {
        const el = document.createElement('t4-list'); document.body.appendChild(el); await frame();
        log.length = 0;
        flushSync(() => { el.state.items = [{ id: 1, alt: false }]; }); await frame();
        const got = [...log]; el.remove();
        assert.deepEqual(got, ['c', 'a'], 'replace order');
    });
});
