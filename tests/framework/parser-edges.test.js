/**
 * Parser edges, as rendered DOM: what lib/core/html-parser.js makes of a template, checked against what
 * HTML's own tokenizer does with the same text.
 */
import { describe, assert } from './test-runner.js';
import { defineComponent, Component, html, flushSync } from '../../lib/framework.js';

let seq = 0;
function render(tpl) {
    const tag = `pe-host-${++seq}`;
    defineComponent(tag, class extends Component { template() { return tpl(); } });
    const el = document.createElement(tag); document.body.append(el);
    flushSync(() => {});
    return { el, q: (s) => el.querySelector(s) };
}

describe('Parser edges: an unquoted attribute value', function(it) {
    it('keeps its / - it ends only at whitespace or > (HTML)', () => {
        const x = 'intro';
        const got = {};
        for (const [k, tpl] of [
            ['/docs', () => html`<a href=/docs>x</a>`],
            ['a/b', () => html`<a href=a/b>x</a>`],
            ['/', () => html`<a href=/>x</a>`],
            ['/docs/${x}', () => html`<a href=/docs/${x}>x</a>`],
        ]) {
            const { el, q } = render(tpl);
            const a = q('a');
            got[k] = { href: a.getAttribute('href'), attrs: a.attributes.length, text: a.textContent };
            el.remove();
        }
        assert.deepEqual(got, {
            '/docs': { href: '/docs', attrs: 1, text: 'x' },
            'a/b': { href: 'a/b', attrs: 1, text: 'x' },
            '/': { href: '/', attrs: 1, text: 'x' },
            '/docs/${x}': { href: '/docs/intro', attrs: 1, text: 'x' },
        });
    });
    it('a self-closing tag after a value is unchanged: <br/>, <div/>, <input value=${x}/>', () => {
        const { el, q } = render(() => html`<p>a<br/>b</p><div/><input value=${'v'}/><span>after</span>`);
        const got = { br: !!q('p br'), p: q('p').textContent, input: q('input').value, span: q('span').textContent };
        el.remove();
        assert.deepEqual(got, { br: true, p: 'ab', input: 'v', span: 'after' });
    });
});
