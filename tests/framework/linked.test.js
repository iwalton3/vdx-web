/**
 * linked() - a state field that follows a value until the component writes it
 * (lib/utils.js; the marker protocol is STATE_FIELD in lib/core/reactivity.js).
 * Round 2's `static controllable` rows, ported to the state form (review r4, 1.3).
 */

import { describe, assert } from './test-runner.js';
import { defineComponent, html, Component, flushSync, watch } from '../../lib/framework.js';
import { linked, resetLinked, isWritten } from '../../lib/utils.js';
import { reactive, createEffect, flushEffects } from '../../lib/core/reactivity.js';

function mount(tag) {
    const el = document.createElement(tag);
    document.body.appendChild(el);
    return el;
}
const tick = () => new Promise(r => setTimeout(r, 0));

let seq = 0;
function defineLinked() {
    const tag = `lk-${++seq}`;
    class C extends Component {
        static props = { activeindex: 0, tabs: [], list: null };
        constructor(props) {
            super(props);
            this.state = {
                other: 0,
                activeindex: linked(() => this.props.activeindex),
                list: linked(() => this.props.list)
            };
        }
        template() { return html`<b>${this.state.activeindex}</b>`; }
    }
    defineComponent(tag, C);
    return tag;
}
const shown = el => el.querySelector('b').textContent;

describe('linked(): follows a value until the component writes it', function(it) {
    it('reads the prop until the component writes, then the written value', () => {
        const el = mount(defineLinked());
        el.activeindex = 1;
        flushSync(() => {});
        assert.equal(el.state.activeindex, 1, 'follows the prop');
        flushSync(() => { el.state.activeindex = 2; });
        assert.equal(el.state.activeindex, 2, 'the written value');
        assert.equal(el.props.activeindex, 1, 'props keeps the page value');
        assert.equal(shown(el), '2', 'the write re-renders');
        assert.equal(isWritten(el.state, 'activeindex'), true, 'isWritten');
        el.remove();
    });

    it('an equal re-pass keeps the written value (identity-new, shallow-equal array included)', () => {
        const el = mount(defineLinked());
        el.activeindex = 1;
        el.list = ['a', 'b'];
        el.state.activeindex = 2;
        el.state.list = ['z'];
        el.activeindex = 1;
        el.list = ['a', 'b'];
        assert.equal(el.state.activeindex, 2, 'same primitive: kept');
        assert.deepEqual([...el.state.list], ['z'], 'new array, same contents: kept');
        el.remove();
    });

    it('a changed prop replaces the written value; another prop changing does not', () => {
        const el = mount(defineLinked());
        el.state.activeindex = 2;
        el.tabs = [{ header: 'x' }];
        assert.equal(el.state.activeindex, 2, 'tabs change keeps the pick');
        el.state.list = ['z'];
        el.activeindex = 3;
        assert.equal(el.state.activeindex, 3, 'its own prop changed: replaced');
        assert.deepEqual([...el.state.list], ['z'], 'a sibling field keeps its written value');
        el.list = ['a'];
        assert.deepEqual([...el.state.list], ['a'], 'array with new contents replaces');
        el.remove();
    });

    it('propsChanged reads the field and sees the new prop', () => {
        const seen = [];
        const tag = defineLinked();
        const el = document.createElement(tag);
        document.body.appendChild(el);
        el.propsChanged = function (p) { if (p === 'activeindex') seen.push(this.state.activeindex); };
        el.state.activeindex = 2;
        el.activeindex = 5;
        flushSync(() => {});   // settle model: delivered after mounted(); flushSync() settles it at once
        assert.deepEqual(seen, [5], 'the written value is gone before propsChanged');
        el.remove();
    });

    it('delete and resetLinked go back to the prop; resetLinked() with no key resets every field', () => {
        const el = mount(defineLinked());
        el.activeindex = 1;
        el.state.activeindex = 2;
        el.state.list = ['z'];
        flushSync(() => { delete el.state.activeindex; });
        assert.equal(el.state.activeindex, 1, 'delete follows the prop again');
        assert.equal(shown(el), '1', 'and re-renders');
        assert.ok('activeindex' in el.state, 'the key stays');
        assert.deepEqual([...el.state.list], ['z'], 'only that field');
        el.state.activeindex = 4;
        resetLinked(el.state, 'activeindex');
        assert.equal(el.state.activeindex, 1, 'resetLinked(state, key)');
        el.state.activeindex = 4;
        resetLinked(el.state);
        assert.equal(el.state.activeindex, 1, 'no key: activeindex reset');
        assert.equal(el.state.list, null, 'no key: list reset');
        assert.equal(el.state.other, 0, 'an ordinary key is left alone');
        let threw = null;
        try { resetLinked(el.state, 'other'); } catch (e) { threw = e.message; }
        assert.ok(threw && /other/.test(threw), 'a key that is not linked throws');
        el.remove();
    });

    it('an undefined write is honoured', () => {
        const el = mount(defineLinked());
        el.activeindex = 1;
        el.state.activeindex = undefined;
        assert.equal(el.state.activeindex, undefined, 'undefined is a real value');
        el.remove();
    });

    it('detached: a changed prop is adopted at reattach, an unchanged one keeps the pick', async () => {
        const a = mount(defineLinked());
        a.state.activeindex = 2;
        a.remove();
        a.activeindex = 1;
        document.body.appendChild(a);
        await tick();
        assert.equal(a.state.activeindex, 1, 'new value while detached is adopted');
        assert.equal(shown(a), '1', 'and shown');
        a.remove();

        const b = mount(defineLinked());
        b.state.activeindex = 2;
        b.remove();
        b.activeindex = 0;   // unchanged
        document.body.appendChild(b);
        await tick();
        assert.equal(b.state.activeindex, 2, 'unchanged prop keeps the pick');
        b.remove();
    });

    it('reset while detached applies at once, and the written value survives a move', async () => {
        const el = mount(defineLinked());
        el.activeindex = 1;
        el.state.activeindex = 2;
        el.remove();
        document.body.appendChild(el);
        await tick();
        assert.equal(el.state.activeindex, 2, 'a move keeps the written value');
        el.remove();
        resetLinked(el.state, 'activeindex');
        document.body.appendChild(el);
        await tick();
        assert.equal(shown(el), '1', 'reset while detached: the prop shows');
        el.remove();
    });

    it('a getter reading only a linked field invalidates on a write and on the prop', () => {
        const tag = `lk-get-${++seq}`;
        class G extends Component {
            static props = { n: 1 };
            state = { n: linked(() => this.props.n) };
            get doubled() { return this.state.n * 2; }
            template() { return html`<b>${this.doubled}</b>`; }
        }
        defineComponent(tag, G);
        const el = mount(tag);
        assert.equal(shown(el), '2', 'from the prop');
        flushSync(() => { el.state.n = 5; });
        assert.equal(shown(el), '10', 'from the written value');
        flushSync(() => { el.n = 7; });
        assert.equal(shown(el), '14', 'a prop change ends the written value');
        el.remove();
    });

    it('the options format takes it in data()', () => {
        const tag = `lk-opt-${++seq}`;
        defineComponent(tag, {
            props: { v: 'a' },
            data() { return { v: linked(() => this.props.v) }; },
            template() { return html`<i>${this.state.v}</i>`; }
        });
        const el = mount(tag);
        assert.equal(el.state.v, 'a', 'follows');
        el.state.v = 'b';
        assert.equal(el.state.v, 'b', 'written');
        el.v = 'c';
        assert.equal(el.state.v, 'c', 'replaced');
        el.remove();
    });

    it('deps and keep: a draft that follows its value and stands while it still matches', () => {
        const tag = `lk-draft-${++seq}`;
        class D extends Component {
            static props = { value: '' };
            constructor(props) {
                super(props);
                this.state = {
                    text: linked(() => String(this.props.value).toUpperCase(), {
                        deps: () => [this.props.value],
                        keep: (t, v) => t.toUpperCase() === v
                    })
                };
            }
            template() { return html`<b>${this.state.text}</b>`; }
        }
        defineComponent(tag, D);
        const el = mount(tag);
        el.value = 'ab';
        assert.equal(el.state.text, 'AB', 'follows value()');
        el.state.text = 'cd';
        el.value = 'ab';
        assert.equal(el.state.text, 'cd', 'deps unchanged: the draft stands');
        el.value = 'CD';
        assert.equal(el.state.text, 'cd', 'deps changed, keep() says it still stands');
        el.value = 'x';
        assert.equal(el.state.text, 'X', 'deps changed and keep() refuses: follows again');
        el.remove();
    });

    it('the compare does not subscribe the prop writer to the array it passes', () => {
        const tag = `lk-track-${++seq}`;
        class C extends Component {
            static props = { list: null };
            state = { list: linked(() => this.props.list) };
            template() { return html`<i></i>`; }
        }
        defineComponent(tag, C);
        const el = mount(tag);
        const src = reactive({ list: ['a'] });
        el.state.list = ['z'];
        let runs = 0;
        const stop = createEffect(() => { runs++; el.list = src.list; });
        src.list = ['b'];
        flushEffects();
        const before = runs;
        src.list.push('c');
        flushEffects();
        assert.equal(runs, before, 'an in-place push does not re-run the writer');
        if (typeof stop === 'function') stop(); else stop?.dispose?.();
        el.remove();
    });

    it('filling an array hole is a change; a re-delivered NaN is not (round 3, C8 and C10)', () => {
        const tag = `lk-cmp-${++seq}`;
        class C extends Component {
            static props = { list: Array(1), n: 0 };
            state = { list: linked(() => this.props.list), n: linked(() => this.props.n) };
            template() { return html`<i></i>`; }
        }
        defineComponent(tag, C);
        const el = mount(tag);
        el.state.list = ['local'];
        el.list = [42];
        el.n = NaN;
        el.state.n = 7;
        el.n = NaN;
        const got = [[...el.state.list], el.state.n];
        el.remove();
        assert.deepEqual(got, [[42], 7]);
    });

    it('a throw in deps or keep is logged, the previous value kept, and the prop writer never sees it (L5)', () => {
        const tag = `lk-throw-${++seq}`;
        let throwIn = null;
        class C extends Component {
            static props = { v: 'a', w: 0 };
            state = {
                text: linked(() => this.props.v, {
                    deps: () => { if (throwIn === 'deps') throw new Error('DEPS'); return [this.props.v]; },
                    keep: () => { if (throwIn === 'keep') throw new Error('KEEP'); return false; }
                })
            };
            template() { return html`<b>${this.state.text}</b>`; }
        }
        defineComponent(tag, C);
        const el = mount(tag);
        const errors = [];
        const oe = console.error;
        console.error = (...a) => errors.push(String(a[0]));
        let writerThrew = null;
        try {
            el.state.text = 'user';
            throwIn = 'deps';
            try { el.v = 'b'; } catch (e) { writerThrew = e.message; }
            const afterDeps = el.state.text;
            throwIn = 'keep';
            try { el.v = 'c'; } catch (e) { writerThrew = e.message; }
            const afterKeep = el.state.text;
            throwIn = null;
            el.v = 'd';
            assert.deepEqual([writerThrew, afterDeps, afterKeep, el.state.text], [null, 'user', 'user', 'd']);
            assert.ok(errors.some(m => m.includes('deps() threw')) && errors.some(m => m.includes('keep() threw')), errors.join(' | '));
        } finally { console.error = oe; el.remove(); }
    });

    it("A->B->A while detached: the prop wins (round 2's row, review-round2.test.js F2)", async () => {
        const c = mount(defineLinked());
        c.state.activeindex = 2;
        c.remove();
        c.activeindex = 1;
        c.activeindex = 0;   // back to the original: the prop changed twice
        document.body.appendChild(c);
        await tick();
        assert.equal(c.state.activeindex, 0, 'A->B->A while detached: the prop wins');
        c.remove();
    });

    it('a watcher started in mounted() sees writes, prop-driven changes and resets', async () => {
        const tag = `lk-watch-${++seq}`;
        const log = [];
        class W extends Component {
            static props = { value: 'a' };
            state = { text: linked(() => this.props.value) };
            mounted() { this._stop = watch(() => this.state.text, (v, o) => log.push(`${o}->${v}`)); }
            unmounted() { this._stop(); }
            template() { return html`<b>${this.state.text}</b>`; }
        }
        defineComponent(tag, W);
        const el = mount(tag);
        await tick();
        el.state.text = 'typed'; await tick();
        el.value = 'page'; await tick();
        el.state.text = 'again'; await tick();
        delete el.state.text; await tick();
        assert.deepEqual(log, ['a->typed', 'typed->page', 'page->again', 'again->page'], 'watch log');
        el.remove();
    });
});
