/**
 * Security Tests
 * Tests for prototype pollution prevention and other security measures
 */

import { describe, assert } from './test-runner.js';
import { flushSync, defineComponent, html, contain, when, each, memoEach, createStore, Component } from '../../lib/framework.js';

describe('Prototype Pollution Prevention', function(it) {
    it('blocks __proto__ in x-model paths', (done) => {
        const originalProto = Object.prototype.polluted;

        const TestComponent = defineComponent('test-proto-xmodel', {
            data() {
                return {
                    nested: { value: 'safe' }
                };
            },
            template() {
                return html`
                    <input type="text" id="safe-input" x-model="nested.value">
                    <input type="text" id="dangerous-input" x-model="__proto__.polluted">
                `;
            }
        });

        const el = document.createElement('test-proto-xmodel');
        document.body.appendChild(el);

        setTimeout(() => {
            const dangerousInput = el.querySelector('#dangerous-input');

            // Try to pollute via input
            dangerousInput.value = 'POLLUTED';
            dangerousInput.dispatchEvent(new Event('input', { bubbles: true }));

            setTimeout(() => {
                // Verify Object.prototype was NOT polluted
                assert.equal(Object.prototype.polluted, originalProto,
                    'Object.prototype should not be polluted via x-model');
                assert.equal({}.polluted, originalProto,
                    'New objects should not have polluted property');

                document.body.removeChild(el);
                done();
            }, 50);
        }, 100);
    });

    it('blocks constructor in x-model paths', (done) => {
        const TestComponent = defineComponent('test-constructor-xmodel', {
            data() {
                return { value: 'safe' };
            },
            template() {
                return html`
                    <input type="text" x-model="constructor.prototype.polluted">
                `;
            }
        });

        const el = document.createElement('test-constructor-xmodel');
        document.body.appendChild(el);

        setTimeout(() => {
            const input = el.querySelector('input');
            input.value = 'POLLUTED';
            input.dispatchEvent(new Event('input', { bubbles: true }));

            setTimeout(() => {
                assert.equal(Object.prototype.polluted, undefined,
                    'Object.prototype should not be polluted via constructor path');

                document.body.removeChild(el);
                done();
            }, 50);
        }, 100);
    });

    it('blocks nested __proto__ in x-model paths', (done) => {
        const TestComponent = defineComponent('test-nested-proto', {
            data() {
                return {
                    deep: { nested: { value: 'safe' } }
                };
            },
            template() {
                return html`
                    <input type="text" x-model="deep.__proto__.polluted">
                `;
            }
        });

        const el = document.createElement('test-nested-proto');
        document.body.appendChild(el);

        setTimeout(() => {
            const input = el.querySelector('input');
            input.value = 'POLLUTED';
            input.dispatchEvent(new Event('input', { bubbles: true }));

            setTimeout(() => {
                assert.equal({}.polluted, undefined,
                    'Object.prototype should not be polluted via nested path');

                document.body.removeChild(el);
                done();
            }, 50);
        }, 100);
    });

    it('blocks prototype pollution in store.set()', () => {
        const store = createStore({ count: 0 });

        // Try to pollute via set
        store.set({
            count: 1,
            __proto__: { polluted: 'via-set' }
        });

        assert.equal({}.polluted, undefined,
            'Object.prototype should not be polluted via store.set()');
        assert.equal(store.state.count, 1, 'Normal properties should still work');
    });

    it('blocks prototype pollution in store.update()', () => {
        const store = createStore({ count: 0 });

        // Try to pollute via update
        store.update(() => ({
            count: 2,
            __proto__: { polluted: 'via-update' }
        }));

        assert.equal({}.polluted, undefined,
            'Object.prototype should not be polluted via store.update()');
        assert.equal(store.state.count, 2, 'Normal properties should still work');
    });

    it('blocks constructor.prototype in store operations', () => {
        const store = createStore({ data: {} });

        store.set({
            data: { value: 'test' },
            constructor: { prototype: { polluted: 'via-constructor' } }
        });

        assert.equal({}.polluted, undefined,
            'Object.prototype should not be polluted via constructor path in store');
    });

    it('allows safe nested property updates', (done) => {
        const TestComponent = defineComponent('test-safe-nested', {
            data() {
                return {
                    user: {
                        profile: {
                            name: 'Alice'
                        }
                    }
                };
            },
            template() {
                return html`
                    <input type="text" x-model="user.profile.name">
                    <span id="output">${this.state.user.profile.name}</span>
                `;
            }
        });

        const el = document.createElement('test-safe-nested');
        document.body.appendChild(el);

        setTimeout(() => {
            const input = el.querySelector('input');
            input.value = 'Bob';
            input.dispatchEvent(new Event('input', { bubbles: true }));

            setTimeout(() => {
                assert.equal(el.state.user.profile.name, 'Bob',
                    'Safe nested updates should work');

                document.body.removeChild(el);
                done();
            }, 50);
        }, 100);
    });
});

describe('XSS Prevention', function(it) {
    it('escapes HTML in template interpolation', (done) => {
        const TestComponent = defineComponent('test-xss-escape', {
            data() {
                return {
                    userInput: '<script>alert("XSS")</script>'
                };
            },
            template() {
                return html`<div id="output">${this.state.userInput}</div>`;
            }
        });

        const el = document.createElement('test-xss-escape');
        document.body.appendChild(el);

        setTimeout(() => {
            const output = el.querySelector('#output');
            // Should be escaped, not executed
            assert.ok(!output.innerHTML.includes('<script>'),
                'Script tags should be escaped');
            assert.ok(output.textContent.includes('<script>'),
                'Script text should be visible as text');

            document.body.removeChild(el);
            done();
        }, 100);
    });

    it('escapes HTML attributes', (done) => {
        const TestComponent = defineComponent('test-xss-attr', {
            data() {
                return {
                    userAttr: '" onclick="alert(1)"'
                };
            },
            template() {
                return html`<div id="output" title="${this.state.userAttr}">Test</div>`;
            }
        });

        const el = document.createElement('test-xss-attr');
        document.body.appendChild(el);

        setTimeout(() => {
            const output = el.querySelector('#output');
            // Should not have onclick attribute
            assert.ok(!output.hasAttribute('onclick'),
                'Should not create onclick attribute from escaped value');

            document.body.removeChild(el);
            done();
        }, 100);
    });
});

describe('XSS Prevention - attribute sink hardening (adversarial review)', function(it) {
    const mount = (tag) => { const el = document.createElement(tag); document.body.appendChild(el); return el; };
    const settle = () => new Promise(r => setTimeout(r, 60));

    it('refuses innerHTML/srcdoc set from a template', async () => {
        defineComponent('sec-inner', class extends Component {
            constructor(p){ super(p); this.state = { h: '<img src=x onerror="window.__secInner=1">' }; }
            template(){ return html`<div innerHTML="${this.state.h}"></div><iframe srcdoc="${this.state.h}"></iframe>`; }
        });
        window.__secInner = 0;
        const el = mount('sec-inner'); await settle(); await settle();
        assert.ok(!el.querySelector('div').querySelector('img'), 'innerHTML refused');
        assert.equal(el.querySelector('iframe').getAttribute('srcdoc'), null, 'srcdoc refused');
        assert.equal(window.__secInner, 0, 'no script executed');
    });

    it('sanitizes javascript: on formaction/object-data/xlink:href (string AND non-string)', async () => {
        defineComponent('sec-url', class extends Component {
            constructor(p){ super(p); this.state = {
                s: 'javascript:alert(1)',
                arr: ['javascript:alert(2)']          // non-string from JSON
            }; }
            template(){ return html`
                <form><button formaction="${this.state.s}">a</button><button formaction="${this.state.arr}">b</button></form>
                <object data="${this.state.s}"></object>`; }
        });
        const el = mount('sec-url'); await settle();
        const btns = el.querySelectorAll('button');
        assert.ok(!(btns[0].getAttribute('formaction') || '').includes('javascript:'), 'string formaction sanitized');
        assert.ok(!(btns[1].getAttribute('formaction') || '').includes('javascript:'), 'non-string formaction sanitized');
        assert.ok(!(el.querySelector('object').getAttribute('data') || '').includes('javascript:'), 'object data sanitized');
    });

    it('sanitizes a URL attribute in any case, single and mixed slots', async () => {
        defineComponent('sec-url-case', class extends Component {
            constructor(p){ super(p); this.state = { u: 'javascript:void 0', scheme: 'javascript', ok: 'https://example.com/a' }; }
            template(){ return html`
                <a HREF="${this.state.u}">a</a><a Href="${this.state.scheme}:void 0">b</a>
                <form ACTION="${this.state.u}"></form><iframe SRC="${this.state.u}"></iframe>
                <a class="ok" HREF="${this.state.ok}">c</a>`; }
        });
        const el = mount('sec-url-case'); await settle();
        const [a, b] = el.querySelectorAll('a');
        assert.equal(a.getAttribute('href'), 'about:blank', 'HREF');
        assert.equal(b.getAttribute('href'), 'about:blank', 'Href, mixed');
        assert.equal(el.querySelector('form').getAttribute('action'), 'about:blank', 'ACTION');
        assert.equal(el.querySelector('iframe').getAttribute('src'), 'about:blank', 'SRC');
        assert.equal(el.querySelector('.ok').getAttribute('href'), 'https://example.com/a', 'a safe URL is kept');
    });

    it('refuses dangerous CSS in STYLE as in style', async () => {
        defineComponent('sec-style-case', class extends Component {
            constructor(p){ super(p); this.state = { bad: "color: red; background: url('javascript:alert(1)')", ok: 'color: red' }; }
            template(){ return html`<p STYLE="${this.state.bad}">a</p><b STYLE="${this.state.ok}">b</b>`; }
        });
        const el = mount('sec-style-case'); await settle();
        assert.equal(el.querySelector('p').getAttribute('style') || '', '', 'refused');
        assert.equal(el.querySelector('b').style.color, 'red', 'a safe style is kept');
    });

    it('does NOT mangle a data property on a non-object element/component', async () => {
        if (!customElements.get('sec-data-recv')) {
            customElements.define('sec-data-recv', class extends HTMLElement {
                set data(v){ this._d = v; } get data(){ return this._d; }
            });
        }
        defineComponent('sec-data-host', class extends Component {
            constructor(p){ super(p); this.state = { rows: [1, 2, 3] }; }
            template(){ return html`<sec-data-recv data="${this.state.rows}"></sec-data-recv>`; }
        });
        const el = mount('sec-data-host'); await settle();
        assert.deepEqual(el.querySelector('sec-data-recv').data, [1, 2, 3], 'array data prop passes through untouched');
    });
});

describe('XSS Prevention - style and script sinks (pre-v1 hardening)', function(it) {
    const tick = (ms = 60) => new Promise(r => setTimeout(r, ms));

    it('refuses style values with dangerous CSS constructs', async () => {
        defineComponent('sec-style-inject', {
            data() {
                return { css: "color: red; background: url('javascript:alert(1)')" };
            },
            template() {
                return html`<div class="target" style="${this.state.css}">x</div>`;
            }
        });
        const warns = [];
        const origWarn = console.warn;
        console.warn = (...a) => warns.push(a.join(' '));
        const el = document.createElement('sec-style-inject');
        document.body.appendChild(el);
        await tick();
        console.warn = origWarn;

        const target = el.querySelector('.target');
        assert.equal(target.getAttribute('style') || '', '',
            'the whole dangerous style value is refused');
        assert.ok(warns.some(w => w.includes('[VDX Security]')), 'refusal is warned about');

        // Benign strings still work
        el.state.css = 'color: rgb(1, 2, 3);';
        await tick();
        assert.equal(target.style.color, 'rgb(1, 2, 3)', 'benign string styles still apply');
        el.remove();
    });

    for (const [name, slot] of Object.entries({
        'a plain slot': c => c.state.css,
        'contain()': c => contain(() => c.state.css),
        'contain() returning a when() thunk': c => contain(() => when(true, () => c.state.css)),
        'a nested contain()': c => contain(() => contain(() => c.state.css)),
    })) it(`refuses a dangerous <style> text value through ${name}`, async () => {
        const tag = `sec-style-text-${name.replace(/\W+/g, '-')}x`;
        defineComponent(tag, class extends Component {
            state = { css: '@import url(x.css);' };
            template() { return html`<style>${slot(this)}</style>`; }
        });
        const el = document.body.appendChild(document.createElement(tag));
        flushSync(() => {});
        const text = () => el.querySelector('style').textContent;
        assert.equal(text(), '', 'refused at mount');
        flushSync(() => { el.state.css = 'b{order:1}'; });
        assert.equal(text(), 'b{order:1}', 'a benign value shows');
        flushSync(() => { el.state.css = '@import url(x.css);'; });
        assert.equal(text(), '', 'refused on update, and the benign rule is gone');
        el.remove();
    });

    it('refuses a dangerous <style> text value inside an <svg>', async () => {
        defineComponent('sec-svg-style', class extends Component {
            state = { css: '@import url(x.css);' };
            template() { return html`<svg><style>${this.state.css}</style><x:style>${this.state.css}</x:style></svg>`; }
        });
        const el = document.body.appendChild(document.createElement('sec-svg-style'));
        flushSync(() => {});
        assert.equal(el.textContent, '');
        flushSync(() => { el.state.css = 'b{order:1}'; });
        assert.equal(el.textContent, 'b{order:1}b{order:1}', 'a benign value shows');
        el.remove();
    });

    it('refuses a dangerous <style> text value inside an <svg> through contain()', async () => {
        defineComponent('sec-svg-style-contain', class extends Component {
            state = { css: '@import url(x.css);' };
            template() { return html`<svg><style>${contain(() => this.state.css)}</style><x:style>${contain(() => this.state.css)}</x:style></svg>`; }
        });
        const el = document.body.appendChild(document.createElement('sec-svg-style-contain'));
        flushSync(() => {});
        assert.equal(el.textContent, '');
        flushSync(() => { el.state.css = 'b{order:1}'; });
        assert.equal(el.textContent, 'b{order:1}b{order:1}', 'a benign value shows');
        el.remove();
    });

    for (const [name, render] of Object.entries({
        'a value': v => html`<svg><svg:script>${v}</svg:script></svg>`,
        'a value, any prefix': v => html`<svg><x:script>${v}</x:script></svg>`,
        'a value in contain()': v => html`<svg><svg:script>${contain(() => v)}</svg:script></svg>`,
        'static text': () => html`<svg><svg:script>window.__secRan = 1</svg:script></svg>`,
        'static text beside a slot': v => html`<svg><g id="${v}"><svg:script>window.__secRan = 1</svg:script></g></svg>`,
    })) it(`a prefixed <script> in an <svg> never runs: ${name}`, async () => {
        window.__secRan = 0;
        const tag = `sec-svg-script-${name.replace(/\W+/g, '-')}`;
        defineComponent(tag, class extends Component { template() { return render('window.__secRan = 1'); } });
        const el = document.body.appendChild(document.createElement(tag));
        flushSync(() => {});
        assert.equal(window.__secRan, 0);
        el.remove();
    });

    it('refuses @import and expression() in style strings', async () => {
        defineComponent('sec-style-inject2', {
            data() { return {}; },
            template() {
                return html`
                    <div id="a" style="${"@import url('https://evil.example/x.css'); color: red"}">a</div>
                    <div id="b" style="${"width: expression(alert(1))"}">b</div>
                `;
            }
        });
        const origWarn = console.warn;
        console.warn = () => {};
        const el = document.createElement('sec-style-inject2');
        document.body.appendChild(el);
        await tick();
        console.warn = origWarn;

        assert.equal(el.querySelector('#a').getAttribute('style') || '', '', '@import refused');
        assert.equal(el.querySelector('#b').getAttribute('style') || '', '', 'expression() refused');
        el.remove();
    });

    it('a refused style update does not leave the previous one applied', async () => {
        // Refusing the new value is right; keeping the old one on screen is
        // not. The DOM then shows a style the template no longer says, and the
        // existing refusal test only ever goes dangerous-then-benign, so it
        // could not see this.
        defineComponent('sec-style-stale', {
            data() { return { s: 'color: rgb(255, 0, 0)' }; },
            template() { return html`<div id="s" style="${this.state.s}">x</div>`; }
        });
        const el = document.createElement('sec-style-stale');
        document.body.appendChild(el);
        await tick();
        const div = el.querySelector('#s');
        assert.equal(div.style.color, 'rgb(255, 0, 0)', 'the benign style applied first');

        const origWarn = console.warn;
        console.warn = () => {};
        flushSync(() => { el.state.s = "width: expression(alert(1))"; });
        console.warn = origWarn;

        assert.equal(div.style.color, '', 'the refused update cleared the stale style');
        assert.equal(div.style.width, '', 'and did not apply the dangerous one');
        el.remove();
    });

    it('refuses interpolation into an inline <script>', async () => {
        window.__vdxScriptPwned = false;
        defineComponent('sec-script-slot', {
            data() { return { code: 'window.__vdxScriptPwned = true;' }; },
            template() {
                return html`<div><script>${this.state.code}</script></div>`;
            }
        });
        const origWarn = console.warn;
        const warns = [];
        console.warn = (...a) => warns.push(a.join(' '));
        const el = document.createElement('sec-script-slot');
        document.body.appendChild(el);
        await tick();
        console.warn = origWarn;

        assert.equal(window.__vdxScriptPwned, false, 'interpolated script text did NOT execute');
        const script = el.querySelector('script');
        assert.ok(!script || !script.textContent.includes('Pwned'),
            'no interpolated content landed inside the script element');
        el.remove();
        delete window.__vdxScriptPwned;
    });
});

describe('Security - literal script sinks', function(it) {
    const mount = (tag) => { const el = document.createElement(tag); document.body.appendChild(el); return el; };
    const settle = () => new Promise(r => requestAnimationFrame(r));
    it('refuses literal on* and srcdoc in a static subtree as well as a dynamic one', async () => {
        // The compiler's static-DOM path and the renderer's literal path are
        // two sinks for the same source text. An inline handler written as
        // literal text is still an inline handler: it runs outside the
        // framework and outside CSP, and only one of the two sinks refused it.
        window.__secLit = 0;
        defineComponent('sec-literal', class extends Component {
            constructor(p) { super(p); this.state = { x: 'dyn' }; }
            template() {
                return html`
                    <div id="static"><button onclick="window.__secLit = 1">s</button>
                        <iframe srcdoc="<b>x</b>"></iframe></div>
                    <div id="dynamic"><button onclick="window.__secLit = 2">${this.state.x}</button>
                        <iframe srcdoc="<b>x</b>"></iframe></div>
                    <svg><rect onclick="window.__secLit = 3"></rect></svg>`;
            }
        });
        const el = mount('sec-literal'); await settle();

        for (const scope of ['#static', '#dynamic']) {
            const btn = el.querySelector(`${scope} button`);
            assert.equal(btn.getAttribute('onclick'), null, `${scope}: literal onclick refused`);
            assert.equal(btn.onclick, null, `${scope}: no handler compiled`);
            btn.click();
            assert.equal(el.querySelector(`${scope} iframe`).getAttribute('srcdoc'), null,
                `${scope}: literal srcdoc refused`);
        }
        assert.equal(el.querySelector('rect').getAttribute('onclick'), null, 'svg: literal onclick refused');
        el.querySelector('rect').dispatchEvent(new MouseEvent('click', { bubbles: true }));
        assert.equal(window.__secLit, 0, 'no literal handler ran');
        el.remove();
    });
});

describe('Security - data that reaches the DOM by another door', function(it) {
    const settle = (ms = 60) => new Promise(r => setTimeout(r, ms));
    const RUN = 'window.__secRan = (window.__secRan || 0) + 1';
    let seq = 0;
    async function mount(template, extra = {}) {
        const tag = `sec-door-${++seq}`;
        class C extends Component { template() { return template(this); } }
        if (extra.props) C.props = extra.props;
        if (extra.renderError) C.prototype.renderError = extra.renderError;
        defineComponent(tag, C);
        const el = document.createElement(tag);
        document.body.appendChild(el);
        await settle();
        return el;
    }
    // What JSON.parse gives: a compiled <script>, without the marker
    const forged = () => JSON.parse(JSON.stringify({
        type: 'constructor',
        _compiled: { op: 3, type: 'element', tag: 'script', staticProps: {}, dynamicProps: [], events: [],
            children: [{ op: 2, type: 'text', value: RUN }] }
    }));

    it('a data object with _compiled is not a list item template', async () => {
        const renderers = { text: b => html`<p>${b.text}</p>` };
        const good = { type: 'text', text: 'ok' };
        for (const [name, tpl] of [
            ['each', b => html`<div>${each(b, i => renderers[i.type](i))}</div>`],
            ['keyed each', b => html`<div>${each(b, i => renderers[i.type](i), i => i.type)}</div>`],
            ['memoEach', b => html`<div>${memoEach(b, i => renderers[i.type](i), i => i.type)}</div>`],
            ['when() item', b => html`<div>${each(b, i => when(true, () => renderers[i.type](i)))}</div>`]
        ]) {
            window.__secRan = 0;
            const el = await mount(() => tpl([good]));
            assert.equal(el.querySelector('p').textContent, 'ok', `${name}: valid data renders`);
            const bad = await mount(() => tpl([forged()]));
            assert.equal(window.__secRan, 0, `${name}: nothing ran`);
            assert.equal(bad.querySelector('script'), null, `${name}: no element made`);
            el.remove(); bad.remove();
        }
    });

    it('a data object with _compiled is not a renderError() template', async () => {
        window.__secRan = 0;
        const el = await mount(() => { throw new Error('expected by this test'); }, { renderError: () => forged() });
        assert.equal(window.__secRan, 0);
        el.remove();
        const ok = await mount(() => { throw new Error('expected by this test'); }, { renderError: () => html`<em>sorry</em>` });
        assert.equal(ok.querySelector('em')?.textContent, 'sorry', 'a real one shows');
        ok.remove();
    });

    it('setProps() does not write HTML sinks or a prototype, and still sets other names', async () => {
        const el = await mount(c => html`<b>${c.props.name}</b>`, { props: { name: '' } });
        const proto = Object.getPrototypeOf(el);
        const pick = () => {};
        el.setProps(JSON.parse('{"name":"n","innerHTML":"<i>x</i>","outerHTML":"<i>x</i>","__proto__":{"a":1}}'));
        el.setProps({ params: { id: 1 }, onPick: pick });
        await settle();
        assert.equal(el.querySelector('i'), null, 'no markup');
        assert.ok(el.isConnected, 'not replaced');
        assert.equal(Object.getPrototypeOf(el), proto, 'same prototype');
        assert.equal(el.querySelector('b').textContent, 'n', 'the declared prop is set');
        assert.deepEqual(el.params, { id: 1 }, 'an undeclared name is set, as the router needs');
        assert.equal(el.onPick, pick);
        el.remove();
    });

    it('a string prop named as a native handler is delivered, not written as a handler', async () => {
        const inner = `sec-handler-${++seq}`;
        defineComponent(inner, class extends Component {
            static props = { onclick: null, onselect: null, online: '' };
            template() { return html`<i>x</i>`; }
        });
        window.__secRan = 0;
        const el = document.createElement(inner);
        document.body.appendChild(el);
        el.setProps({ onclick: RUN, onselect: RUN, online: 'yes' });
        await settle();
        el.click(); el.dispatchEvent(new Event('select'));
        assert.equal(window.__secRan, 0, 'nothing ran');
        assert.equal(el.props.onclick, RUN, 'the prop has the value');
        assert.equal(el.getAttribute('onclick'), null);
        assert.equal(el.getAttribute('online'), 'yes', 'a prop that is no handler keeps its mirror');
        el.remove();
    });

    it('refuses a string on a handler attribute that has no DOM property', async () => {
        const names = ['onfocusin', 'onfocusout', 'ontouchstart', 'ontouchend', 'ontouchmove', 'ontouchcancel'];
        window.__secRan = 0;
        const el = await mount(() => html`<sec-undeclared onfocusin="${RUN}" onfocusout="${RUN}" ontouchstart="${RUN}"
            ontouchend="${RUN}" ontouchmove="${RUN}" ontouchcancel="${RUN}" onward="kept"></sec-undeclared>`);
        const t = el.firstElementChild;
        for (const n of names) {
            t.dispatchEvent(new Event(n.slice(2)));
            assert.equal(t.getAttribute(n), null, n);
        }
        assert.equal(window.__secRan, 0, 'nothing ran');
        assert.equal(t.getAttribute('onward'), 'kept');
        el.remove();
    });

    it('refuses a script URL in the values of an SVG animation', async () => {
        const js = 'java\tscript:void 0';
        const el = await mount(() => html`<svg><a href="#">
            <set attributeName="href" to="${js}"></set>
            <animate attributeName="href" values="${'#a; ' + js}" from="${js}" by="${js}"></animate>
            <animate class="ok" attributeName="class" values="${'md:flex;b'}" to="${'#fff'}"></animate></a></svg>`);
        for (const a of el.querySelectorAll('set, animate:not(.ok)')) {
            for (const n of ['to', 'from', 'by', 'values']) {
                assert.ok([null, 'about:blank'].includes(a.getAttribute(n)), `${a.localName} ${n}`);   // '' would be this page
            }
        }
        const ok = el.querySelector('.ok');
        assert.equal(ok.getAttribute('values') + ' ' + ok.getAttribute('to'), 'md:flex;b #fff', 'other values are kept');
        el.remove();
    });

    it('a slot named after an Object.prototype member is a slot', async () => {
        const inner = `sec-slots-${++seq}`;
        defineComponent(inner, class extends Component {
            template() { return html`<p>${this.props.slots.constructor}${this.props.children}</p>`; }
        });
        const page = document.createElement('div');
        page.innerHTML = `<${inner}><b slot="constructor">c</b><b slot="__proto__">p</b><i>rest</i></${inner}>`;
        document.body.appendChild(page);
        await settle();
        assert.equal(page.querySelector('p')?.textContent, 'crest', 'light DOM');
        const el = await mount(() => html`<div>${html([`<${inner}><b slot="constructor">c</b><i>rest</i></${inner}>`])}</div>`);
        assert.equal(el.querySelector('p')?.textContent, 'crest', 'template');
        page.remove(); el.remove();
    });
});
