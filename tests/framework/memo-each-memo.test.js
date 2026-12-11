/**
 * memoEach's `memo` option: a row whose memo value changes re-renders, the others do not, and the
 * re-rendered row keeps its DOM node (a composite key would replace it).
 */
import { describe, assert } from './test-runner.js';
import { Component, defineComponent, html, memoEach, flushSync } from '../../lib/framework.js';

let calls = [];
class MeList extends Component {
    state = { sel: 1, items: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }] };
    template() {
        const sel = this.state.sel;
        return html`<ul>${memoEach(this.state.items, item => {
            calls.push(item.id);
            return html`<li data-id="${item.id}" class="${item.id === sel ? 'on' : 'off'}">${item.id}</li>`;
        }, item => item.id, { memo: item => item.id === sel })}</ul>`;
    }
}
defineComponent('me-list', MeList);

describe('memoEach memo option', function (it) {
    it('a changed memo value re-renders that row only, in place', () => {
        calls = [];
        const el = document.createElement('me-list');
        document.body.appendChild(el);
        flushSync(() => {});
        assert.deepEqual(calls, [1, 2, 3, 4], 'first render maps every row');
        const li2 = el.querySelector('li[data-id="2"]');

        calls = [];
        flushSync(() => { el.state.sel = 2; });
        assert.deepEqual(calls.slice().sort(), [1, 2], 'only the rows whose memo changed are mapped again');
        assert.equal(el.querySelector('li[data-id="2"]'), li2, 'the re-rendered row is the same node');
        assert.equal(li2.className, 'on');
        assert.equal(el.querySelector('li[data-id="1"]').className, 'off');

        calls = [];
        flushSync(() => { el.state.sel = 2; });
        assert.deepEqual(calls, [], 'an unchanged memo maps nothing');
        el.remove();
    });
});
