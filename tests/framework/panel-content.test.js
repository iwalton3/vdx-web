/**
 * cl-card, cl-tabview and cl-accordion: a prop is text, markup goes in a slot.
 */

import { describe, assert } from './test-runner.js';
import { defineComponent, html, Component } from '../../lib/framework.js';
import '../../ui/panel/card.js';
import '../../ui/panel/tabview.js';
import '../../ui/panel/accordion.js';

const settle = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 20)));
const MARKUP = '<img src="data:," onerror="window.__panelPwn = 1"> & <b>x</b>';
let seq = 0;

async function mount(tpl) {
    const tag = `panel-host-${++seq}`;
    defineComponent(tag, class extends Component {
        state = { n: 0 };
        template() { return tpl(this); }
    });
    const el = document.createElement(tag);
    document.body.appendChild(el);
    await settle();
    return el;
}

async function isText(el, sel) {
    const box = el.querySelector(sel);
    assert.equal(box.textContent.trim(), MARKUP, 'shown as written');
    assert.equal(box.querySelectorAll('img, b').length, 0, 'no element made from it');
    await settle();
    assert.equal(window.__panelPwn, undefined, 'nothing ran');
}

describe('Panel components: props are text, slots are markup', function(it) {
    it('cl-card footer', async () => {
        const el = await mount(() => html`<cl-card footer="${MARKUP}">body</cl-card>`);
        await isText(el, '.card-footer');
        el.remove();
    });

    it('cl-card footer slot', async () => {
        const el = await mount(() => html`<cl-card>body<b slot="footer">f</b></cl-card>`);
        assert.equal(el.querySelector('.card-footer b').textContent, 'f');
        el.remove();
    });

    for (const [tag, content, header] of [
        ['cl-tabview', '.tab-content', '.tab-header'],
        ['cl-accordion', '.accordion-content', '.accordion-header']
    ]) {
        const tpl = {
            'cl-tabview': (tabs, kids) => html`<cl-tabview tabs="${tabs}">${kids}</cl-tabview>`,
            'cl-accordion': (tabs, kids) => html`<cl-accordion tabs="${tabs}">${kids}</cl-accordion>`
        }[tag];

        it(`${tag} content`, async () => {
            const el = await mount(() => tpl([{ header: 'a', content: MARKUP }], null));
            await isText(el, content);
            el.remove();
        });

        it(`${tag} with no content and no slot is empty`, async () => {
            const el = await mount(() => tpl([{ header: 'a' }], null));
            assert.equal(el.querySelector(content).textContent.trim(), '');
            el.remove();
        });
    }

    it('cl-tabview: slot tab-N is tab N, before its content text, and stays live', async () => {
        const tabs = [{ header: 'a', content: 'hidden' }, { header: 'b', content: 'text b' }, { header: 'c' }];
        const el = await mount(h => html`<cl-tabview tabs="${tabs}">
            <b slot="tab-0">zero ${h.state.n}</b><i slot="tab-2">two</i></cl-tabview>`);
        const shown = () => el.querySelector('.tab-content');
        assert.equal(shown().querySelector('b').textContent, 'zero 0');
        assert.ok(!shown().textContent.includes('hidden'), 'the slot replaces the text');
        el.state.n = 1; await settle();
        assert.equal(shown().querySelector('b').textContent, 'zero 1', 'follows the page');
        for (const [i, want] of [[1, 'text b'], [2, 'two'], [0, 'zero 1']]) {
            el.querySelectorAll('.tab-header')[i].click(); await settle();
            assert.equal(shown().textContent.trim(), want, `tab ${i}`);
        }
        el.remove();
    });

    it('cl-accordion: slot tab-N is panel N, also with several open', async () => {
        const tabs = [{ header: 'a' }, { header: 'b', content: 'text b' }, { header: 'c' }];
        const el = await mount(() => html`<cl-accordion tabs="${tabs}" multiple="${true}">
            <b slot="tab-0">zero</b><i slot="tab-2">two</i></cl-accordion>`);
        const heads = () => el.querySelectorAll('.accordion-header');
        const open = () => [...el.querySelectorAll('.accordion-content')].map(c => c.textContent.trim()).join('|');
        heads()[0].click(); await settle();
        assert.equal(open(), 'zero');
        heads()[1].click(); await settle();
        heads()[2].click(); await settle();
        assert.equal(open(), 'zero|text b|two');
        heads()[0].click(); await settle();
        heads()[0].click(); await settle();
        assert.equal(open(), 'zero|text b|two', 'closed and opened again');
        el.remove();
    });
});
