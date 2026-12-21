/**
 * Parser edges, as rendered DOM: what lib/core/html-parser.js makes of a template, checked against what
 * HTML's own tokenizer does with the same text. One difference on purpose: `/>` after an unquoted value closes the
 * tag (owner, 2026-12-20: "`/>` always closes"), where HTML keeps the `/` in the value.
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
    it('keeps a / that is not before > - it ends only at whitespace or > (HTML)', () => {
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
            '/': { href: '', attrs: 1, text: '' },
            '/docs/${x}': { href: '/docs/intro', attrs: 1, text: 'x' },
        });
    });
    it('a nonbreaking space after a ${} is value text (HTML whitespace is not)', () => {
        const x = 'v';
        const { el, q } = render(() => html`<div title="${x}&nbsp;" lang="${x} ">t</div>`);
        const got = { title: q('div').getAttribute('title'), lang: q('div').getAttribute('lang') };
        el.remove();
        assert.deepEqual(got, { title: 'v\u00a0', lang: 'v' });
    });
    it('a self-closing tag after a value is unchanged: <br/>, <div/>, <input value=${x}/>', () => {
        const { el, q } = render(() => html`<p>a<br/>b</p><div/><input value=${'v'}/><span>after</span>`);
        const got = { br: !!q('p br'), p: q('p').textContent, input: q('input').value, span: q('span').textContent,
            divNext: q('div').nextElementSibling === q('input'), inputNext: q('input').nextElementSibling === q('span') };
        el.remove();
        assert.deepEqual(got, { br: true, p: 'ab', input: 'v', span: 'after', divNext: true, inputNext: true });
    });
    it('/> closes after any unquoted value: literal, mixed, on a component, type=checkbox/, src=a.png/', () => {
        const x = 'v', got = {};
        for (const [k, tpl, sel, attr] of [
            ['lit', () => html`<div title=av/><span>s</span>`, 'div', 'title'],
            ['mixed', () => html`<div title=a${x}/><span>s</span>`, 'div', 'title'],
            ['comp', () => html`<pe-x b=c/><pe-x b=d/><span>s</span>`, 'pe-x', 'b'],
        ]) {
            const { el, q } = render(tpl);
            const n = q(sel);
            got[k] = { v: n.getAttribute(attr), next: n.nextElementSibling && n.nextElementSibling.tagName.toLowerCase() };
            el.remove();
        }
        { const { el, q } = render(() => html`<input type=checkbox/>`); got.checkbox = q('input').type; el.remove(); }
        { const { el, q } = render(() => html`<img src=a.png/>`); got.img = q('img').getAttribute('src'); el.remove(); }
        assert.deepEqual(got, {
            lit: { v: 'av', next: 'span' }, mixed: { v: 'av', next: 'span' }, comp: { v: 'c', next: 'pe-x' },
            checkbox: 'checkbox', img: 'a.png',
        });
    });
    it('a form feed is whitespace (HTML): it ends a value, and after a bare attribute it throws as a space does', () => {
        const { el, q } = render(() => html`<a href=/docs\fid=x>t</a>`);
        const got = { href: q('a').getAttribute('href'), id: q('a').getAttribute('id') };
        el.remove();
        let msg = null;
        try { html`<input disabled\f${false}>`; } catch (e) { msg = e.message; }
        assert.deepEqual({ got, throws: /after the bare attribute 'disabled'/.test(msg || '') },
            { got: { href: '/docs', id: 'x' }, throws: true });
    });
});

describe('Parser edges: a ${} after a bare attribute is refused', function(it) {
    const watchErrors = () => {
        const logged = []; const oe = console.error;
        console.error = (...a) => logged.push(a.map(x => (x && x.message) || String(x)).join(' '));
        return { logged, off() { console.error = oe; } };
    };
    it('<input disabled ${false}> renders no input, and the logged render error names disabled', () => {
        const w = watchErrors();
        let r;
        try { r = render(() => html`<input disabled ${false}>`); } finally { w.off(); }
        const inputs = r.el.querySelectorAll('input').length;
        r.el.remove();
        assert.equal(inputs, 0, 'no input rendered');
        assert.ok(w.logged.some(m => /after the bare attribute 'disabled'/.test(m)), `logged: ${JSON.stringify(w.logged)}`);
    });
    const thrownBy = (fn) => { try { fn(); } catch (e) { return e.message; } return null; };
    it('throws at the html`` call: on a native tag, a component, and with attributes after it', () => {
        assert.deepEqual({
            native: thrownBy(() => html`<input disabled ${false}>`),
            component: thrownBy(() => html`<pe-any flag ${'x'}></pe-any>`),
            after: thrownBy(() => html`<input disabled ${true} id=a>`),
        }, {
            native: `[VDX] a \${...} value after the bare attribute 'disabled' - write disabled="\${value}" (on <input>)`,
            component: `[VDX] a \${...} value after the bare attribute 'flag' - write flag="\${value}" (on <pe-any>)`,
            after: `[VDX] a \${...} value after the bare attribute 'disabled' - write disabled="\${value}" (on <input>)`,
        });
    });
    it('a ${} where an attribute name was expected throws: <div ${x}>, <div id=a ${x}>', () => {
        const msg = (tag) => `[VDX] a \${...} value where an attribute name was expected - interpolated values cannot spread attributes (on <${tag}>)`;
        assert.deepEqual({
            bare: thrownBy(() => html`<div ${'x'}>a</div>`),
            after: thrownBy(() => html`<div id=a ${'x'}>a</div>`),
        }, { bare: msg('div'), after: msg('div') });
    });
    it('a spaced = is a value, not a bare attribute: <div class = ${x}>', () => {
        const { el, q } = render(() => html`<div class = ${'c'}>x</div>`);
        const cls = q('div').className; el.remove();
        assert.equal(cls, 'c');
    });
});

describe('Parser edges: a < in text', function(it) {
    it('is text unless a letter, /, ! or ? follows it (HTML): 1 < 2, x <2, a <= b', () => {
        const x = 'v', got = {}, oe = console.error;
        console.error = () => {};
        try {
            for (const [k, tpl] of [
                ['space', () => html`<p>1 < 2 ${x} y</p>`],
                ['digit', () => html`<p>x <2 ${x}</p>`],
                ['eq', () => html`<p>a <= ${x}</p>`],
                ['tag', () => html`<p>a <b>${x}</b></p>`],
                ['comment', () => html`<p>a <!-- c --> ${x}</p>`],
            ]) {
                const { el, q } = render(tpl);
                got[k] = q('p') ? q('p').innerHTML.replace(/<!--[^>]*-->/g, '') : null;
                el.remove();
            }
        } finally { console.error = oe; }
        assert.deepEqual(got, { space: '1 &lt; 2 v y', digit: 'x &lt;2 v', eq: 'a &lt;= v', tag: 'a <b>v</b>', comment: 'a  v' });
    });
    it('is text at the end of a static string: before a ${}, and at the template\'s end', () => {
        const x = 'v', got = {}, oe = console.error;
        console.error = () => {};
        try {
            for (const [k, tpl] of [
                ['slot', () => html`<p>1 <${x}</p>`],
                ['slots', () => html`<p>${x}<${x}</p>`],
                ['end', () => html`<p>a</p>a <`],
            ]) {
                const { el } = render(tpl);
                got[k] = el.innerHTML.replace(/<!--[^>]*-->/g, '');
                el.remove();
            }
        } finally { console.error = oe; }
        assert.deepEqual(got, { slot: '<p>1 &lt;v</p>', slots: '<p>v&lt;v</p>', end: '<p>a</p>a &lt;' });
    });
});
