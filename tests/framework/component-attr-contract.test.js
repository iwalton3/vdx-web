/**
 * What a component is handed, and what the attribute is for.
 *
 * The prop is the contract: an interpolated value reaches the component with
 * its type intact. The attribute is a devtools mirror, and a mirror can only
 * hold strings - a non-string shows no attribute rather than a lossy rendering
 * of one, because the place to inspect a non-string is the node itself.
 *
 * The trap this pins: roughly half of HTMLElement's surface (id, title, lang,
 * dir, slot, translate, spellcheck) collides with ordinary prop names, and
 * routing a prop through the inherited DOM property silently coerces it.
 */

import { describe, assert } from './test-runner.js';
import { defineComponent, html, Component, flushSync } from '../../lib/framework.js';

function mount(tag) {
    const el = document.createElement(tag);
    document.body.appendChild(el);
    return el;
}

describe('Component Attribute Contract', function(it) {
    it('a prop colliding with an inherited DOM property is not coerced', () => {
        const obj = { a: 1 };
        class CacRecv extends Component {
            static props = { title: null, lang: null };
            template() { return html`<i></i>`; }
        }
        defineComponent('cac-recv', CacRecv);

        class CacHost extends Component {
            constructor(p) { super(p); this.state = { o: obj, s: 'false' }; }
            template() {
                return html`<div>
                    <cac-recv id="o" title="${this.state.o}"></cac-recv>
                    <cac-recv id="s" lang="${this.state.s}"></cac-recv>
                </div>`;
            }
        }
        defineComponent('cac-host', CacHost);
        const el = mount('cac-host');

        const withObj = el.querySelector('#o');
        const withStr = el.querySelector('#s');
        // el.title = {a:1} would stringify to "[object Object]"; the prop must
        // carry the object itself.
        // deepEqual, not equal: reading a prop returns a reactive proxy, which
        // is never identical to the raw object that went in.
        assert.deepEqual(withObj.props.title, obj, 'an object reaches the prop unchanged');
        assert.equal(withObj.hasAttribute('title'), false,
            'and leaves no attribute, rather than a lossy rendering of one');
        assert.equal(withStr.props.lang, 'false', "the string 'false' stays a string");
        assert.equal(withStr.getAttribute('lang'), 'false', 'and is mirrored verbatim');

        document.body.removeChild(el);
    });

    it('the mirror never outlives the value it mirrors', () => {
        class CacSwap extends Component {
            static props = { data: null };
            template() { return html`<i></i>`; }
        }
        defineComponent('cac-swap', CacSwap);

        const arr = [1, 2, 3];
        class CacSwapHost extends Component {
            constructor(p) { super(p); this.state = { v: 'text' }; }
            template() { return html`<cac-swap data="${this.state.v}"></cac-swap>`; }
        }
        defineComponent('cac-swap-host', CacSwapHost);
        const el = mount('cac-swap-host');
        const recv = el.querySelector('cac-swap');
        assert.equal(recv.getAttribute('data'), 'text', 'a string is mirrored');

        // Writing the attribute fires attributeChangedCallback, which re-derives
        // the prop from the attribute's string form. The attribute is written
        // FIRST and the property second so the lossless value lands last.
        el.state.v = arr;
        return Promise.resolve().then(() => new Promise(r => requestAnimationFrame(r))).then(() => {
            assert.deepEqual(recv.props.data, arr, 'the array survives the mirror update');
            assert.equal(recv.hasAttribute('data'), false, 'and the stale string mirror is gone');
            document.body.removeChild(el);
        });
    });

    it('a third-party custom element still receives its declared properties', () => {
        // Not a VDX component - just an element with its own accessor. The
        // own-property test is what keeps this working while still refusing to
        // write inherited HTMLElement properties.
        if (!customElements.get('cac-vanilla')) {
            customElements.define('cac-vanilla', class extends HTMLElement {
                set items(v) { this._items = v; }
                get items() { return this._items; }
            });
        }
        const rows = ['a', 'b'];
        class CacVanillaHost extends Component {
            constructor(p) { super(p); this.state = { rows }; }
            template() { return html`<cac-vanilla items="${this.state.rows}"></cac-vanilla>`; }
        }
        defineComponent('cac-vanilla-host', CacVanillaHost);
        const el = mount('cac-vanilla-host');

        assert.deepEqual(el.querySelector('cac-vanilla').items, rows,
            'an own accessor receives the real value');

        document.body.removeChild(el);
    });

    it('inherited DOM attributes keep native semantics on a plain custom tag', () => {
        class CacIdHost extends Component {
            constructor(p) { super(p); this.state = { n: 5 }; }
            template() { return html`<cac-unknown id="${this.state.n}"></cac-unknown>`; }
        }
        defineComponent('cac-id-host', CacIdHost);
        const el = mount('cac-id-host');

        // id identifies the host element; it is not a prop for a component that
        // does not exist. A non-string must not make it vanish.
        assert.equal(el.querySelector('cac-unknown').id, '5',
            '${5} still produces id="5" on an unregistered tag');

        document.body.removeChild(el);
    });

    it('an attribute the component does not declare keeps native semantics', () => {
        // A registered component does not own every name that appears on it.
        // Treating "is a component" as "has a property channel for this name"
        // removed the mirror for undeclared names, and nothing carried them:
        // tabindex="${0}" left the element unfocusable.
        class CacUndeclared extends Component {
            static props = { declared: null };
            template() { return html`<i></i>`; }
        }
        defineComponent('cac-undeclared', CacUndeclared);

        class CacUndeclaredHost extends Component {
            constructor(p) { super(p); this.state = { z: 0 }; }
            template() {
                return html`<cac-undeclared tabindex="${this.state.z}"></cac-undeclared>`;
            }
        }
        defineComponent('cac-undeclared-host', CacUndeclaredHost);
        const el = mount('cac-undeclared-host');
        const recv = el.querySelector('cac-undeclared');

        assert.equal(recv.getAttribute('tabindex'), '0', 'the attribute survives');
        assert.equal(recv.tabIndex, 0, 'and the element is still focusable');

        document.body.removeChild(el);
    });

    it('a declared prop changes once, with no null in between', () => {
        const calls = [];
        class CacOnce extends Component {
            static props = { count: null };
            propsChanged(name, nv, ov) { calls.push([name, nv, ov]); }
            template() { return html`<i></i>`; }
        }
        defineComponent('cac-once', CacOnce);

        class CacOnceHost extends Component {
            constructor(p) { super(p); this.state = { c: '5' }; }
            template() { return html`<cac-once count="${this.state.c}"></cac-once>`; }
        }
        defineComponent('cac-once-host', CacOnceHost);
        const el = mount('cac-once-host');
        calls.length = 0;

        el.state.c = 6;
        return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))).then(() => {
            // The prop setter already mirrors the value to the attribute under
            // _suppressAttributeChange. Doing it again in the renderer fired
            // attributeChangedCallback, so propsChanged saw ('count', null, '5')
            // before ('count', 6, null) - and a component following the
            // documented `propsChanged(prop, newValue)` pattern processes null.
            assert.equal(calls.length, 1, 'exactly one propsChanged call');
            assert.equal(calls[0][1], 6, 'with the new value');
            assert.equal(calls[0][2], '5', 'and the old one');
            document.body.removeChild(el);
        });
    });

    it('nullish on an undeclared name is not stringified onto the host', () => {
        class CacNullish extends Component {
            static props = { declared: null };
            template() { return html`<i></i>`; }
        }
        defineComponent('cac-nullish', CacNullish);

        class CacNullishHost extends Component {
            constructor(p) { super(p); this.state = { n: null }; }
            template() { return html`<cac-nullish id="${this.state.n}"></cac-nullish>`; }
        }
        defineComponent('cac-nullish-host', CacNullishHost);
        const el = mount('cac-nullish-host');

        // `el.id = null` reflects the string "null". The rule says null and
        // undefined are never stringified into the DOM.
        assert.equal(el.querySelector('cac-nullish').hasAttribute('id'), false,
            'null does not become id="null"');

        document.body.removeChild(el);
    });

    it('a lazily-registered component receives its props with the type intact', () => {
        // Registration timing must not change what a prop IS. Routing the value
        // through the attribute cannot do that - an attribute holds a string -
        // so the real value goes through a side channel that _parseAttributes
        // drains on upgrade (lib/core/pending-props.js).
        //
        // The attribute stays as a devtools mirror for primitives, and is NOT
        // written for an object or a function: String()-ing those put
        // "[object Object]" and a whole function body into the DOM, and handed
        // the component that text as its prop.
        const cfg = { retries: 3 };
        const onPick = function onPick() { return 'PICKED'; };

        class CacLazyHost extends Component {
            constructor(p) {
                super(p);
                this.state = { n: 5, f: false, s: 'hi', c: cfg, h: onPick };
            }
            template() {
                return html`<cac-lazy count="${this.state.n}" flag="${this.state.f}"
                                      label="${this.state.s}" config="${this.state.c}"
                                      handler="${this.state.h}"></cac-lazy>`;
            }
        }
        defineComponent('cac-lazy-host', CacLazyHost);
        const el = mount('cac-lazy-host');
        const recv = el.querySelector('cac-lazy');

        assert.equal(recv.getAttribute('count'), '5',
            'a primitive still mirrors to the attribute while the tag is unregistered');
        assert.equal(recv.getAttribute('config'), null,
            'an object does NOT reach the DOM as "[object Object]"');
        assert.equal(recv.getAttribute('handler'), null,
            'nor a function as its source text');

        class CacLazy extends Component {
            static props = { count: null, flag: null, label: null, config: null, handler: null };
            template() { return html`<i></i>`; }
        }
        defineComponent('cac-lazy', CacLazy);   // upgrade

        assert.equal(recv.props.count, 5, 'a number arrives as a number, not "5"');
        assert.equal(recv.props.flag, false,
            'false arrives as false - it removes the attribute, so the attribute ' +
            'alone could not tell it from an omitted prop');
        assert.equal(recv.props.label, 'hi', 'alongside the string');
        // Against the host's own read, not the raw literal: state hands back a
        // reactive proxy, so `cfg !== el.state.c` by design. The claim that
        // matters is that the child got exactly what the parent passed.
        assert.equal(recv.props.config, el.state.c,
            'the object itself, not a stringification');
        assert.equal(recv.props.config.retries, 3, 'with its contents intact');
        assert.equal(typeof recv.props.handler, 'function', 'the function is callable');
        assert.equal(recv.props.handler(), 'PICKED', 'and reaches the real one');

        document.body.removeChild(el);
    });

    it('a camelCase prop survives registration through its kebab attribute', () => {
        // The side channel records under the name the TEMPLATE used, which is
        // the kebab form. _parseAttributes iterates camelCase prop names, so it
        // has to map back through propAttrNames - and a prop whose value is a
        // number or an object has no other way home.
        const cfg = { unit: 'litres' };
        class CacKebabHost extends Component {
            constructor(p) { super(p); this.state = { u: cfg, n: 42 }; }
            template() {
                return html`<cac-kebab from-unit="${this.state.u}"
                                       max-rows="${this.state.n}"></cac-kebab>`;
            }
        }
        defineComponent('cac-kebab-host', CacKebabHost);
        const el = mount('cac-kebab-host');
        const recv = el.querySelector('cac-kebab');

        class CacKebab extends Component {
            static props = { fromUnit: 'DEF', maxRows: 'DEF' };
            template() { return html`<i></i>`; }
        }
        defineComponent('cac-kebab', CacKebab);   // upgrade

        assert.equal(recv.props.fromUnit, el.state.u, 'the object reached the camelCase prop');
        assert.equal(recv.props.maxRows, 42, 'and the number stayed a number');

        document.body.removeChild(el);
    });

    it('an on*-named prop reaches a component that registers after the render', () => {
        // The inline-handler guard keys on REGISTRY membership at render time,
        // not on the tag shape, so a component whose class has not been
        // imported yet is treated as a native element and its onPick prop is
        // refused as a script sink. docs/templates.md promises the opposite.
        function pick() { return 'PICKED'; }
        class CacOnHost extends Component {
            constructor(p) { super(p); this.state = { f: pick }; }
            template() { return html`<cac-on onPick="${this.state.f}"></cac-on>`; }
        }
        defineComponent('cac-on-host', CacOnHost);
        const el = mount('cac-on-host');
        const recv = el.querySelector('cac-on');

        class CacOn extends Component {
            static props = { onPick: null };
            template() { return html`<i></i>`; }
        }
        defineComponent('cac-on', CacOn);   // upgrade

        assert.equal(typeof recv.props.onPick, 'function',
            'the handler survived the lazy registration');
        assert.equal(recv.props.onPick(), 'PICKED', 'and it is the real one');

        document.body.removeChild(el);
    });

    it('a script sink on a hyphenated tag is still not executable', () => {
        // The adversarial half of the test above: relaxing the guard to the tag
        // shape must not let a template install an inline handler. An event
        // handler IDL attribute is [LegacyTreatNonObjectAsNull], so a STRING
        // assigned to el.onclick becomes null rather than a compiled handler -
        // and innerHTML stays refused for every element.
        class CacSinkHost extends Component {
            constructor(p) { super(p); this.state = { s: 'window.__CAC_XSS__ = 1' }; }
            template() {
                return html`<cac-sink onclick="${this.state.s}"
                                      innerHTML="${'<b>x</b>'}"></cac-sink>`;
            }
        }
        defineComponent('cac-sink-host', CacSinkHost);
        const el = mount('cac-sink-host');
        const sink = el.querySelector('cac-sink');

        assert.equal(sink.onclick, null, 'no compiled onclick handler');
        assert.equal(sink.getAttribute('onclick'), null,
            'and nothing the browser would compile on parse');
        sink.click();
        assert.equal(window.__CAC_XSS__, undefined, 'clicking runs nothing');
        assert.equal(sink.innerHTML, '', 'innerHTML is still refused');

        document.body.removeChild(el);
    });

    it('OnClick, or any other casing of a real event handler, is not executable either', () => {
        // setAttribute lowercases the name, so the browser would compile the text.
        const run = 'window.__CAC_CASED__++';
        defineComponent('cac-cased-kid', class extends Component { template() { return html`<i>x</i>`; } });
        defineComponent('cac-cased-host', class extends Component {
            template() {
                return html`
                    <cac-cased OnClick="${run}"></cac-cased>
                    <cac-cased onClick="${run}"></cac-cased>
                    <cac-cased ONCLICK="${run}"></cac-cased>
                    <cac-cased OnClick="window.__CAC_CASED__++"></cac-cased>
                    <cac-cased onClick="window.__CAC_CASED__++"></cac-cased>
                    <cac-cased-kid OnClick="${run}"></cac-cased-kid>
                    <cac-cased-kid onClick="${run}"></cac-cased-kid>
                    <cac-cased id="cac-color" OnColor="${'red'}"></cac-cased>`;
            }
        });
        window.__CAC_CASED__ = 0;
        const el = mount('cac-cased-host');
        const kids = [...el.querySelectorAll('cac-cased, cac-cased-kid')];
        const ran = kids.map((k) => { window.__CAC_CASED__ = 0; k.click(); return window.__CAC_CASED__; });
        const color = el.querySelector('#cac-color').getAttribute('oncolor');
        delete window.__CAC_CASED__;
        document.body.removeChild(el);

        assert.deepEqual(ran, [0, 0, 0, 0, 0, 0, 0, 0], 'no click runs the text');
        assert.equal(color, 'red', 'a name that is no event handler is written');
    });

    it('a kebab attribute for a camelCase prop keeps delivering on update', () => {
        // The side channel is drained by _parseAttributes, which runs once per
        // connect - so a kebab-spelled name that ownership does not recognise
        // delivers on the first render and never again. The stale value looks
        // like it works, which is worse than never working.
        class CacUpd extends Component {
            static props = { fromUnit: 'DEF', maxRows: 'DEF' };
            template() { return html`<i></i>`; }
        }
        defineComponent('cac-upd', CacUpd);

        class CacUpdHost extends Component {
            constructor(p) { super(p); this.state = { u: { n: 'A' }, n: 42 }; }
            template() {
                return html`<cac-upd from-unit="${this.state.u}"
                                     max-rows="${this.state.n}"></cac-upd>`;
            }
        }
        defineComponent('cac-upd-host', CacUpdHost);
        const el = mount('cac-upd-host');
        const recv = el.querySelector('cac-upd');
        assert.equal(recv.props.maxRows, 42, 'the number arrived on the first render');

        const before = recv.props.fromUnit;
        flushSync(() => { el.state.u = { n: 'B' }; el.state.n = 43; });

        // Compare proxied read to proxied read: state hands back a PROXY, so
        // the raw object is a different reference by design (CLAUDE.md,
        // "Reactive Proxies").
        assert.equal(recv.props.fromUnit, el.state.u, 'the update reached the object prop');
        assert.notEqual(recv.props.fromUnit, before, 'and it is not the first render\'s value');
        assert.equal(recv.props.fromUnit.n, 'B', 'with the new contents');
        // A number never mirrors - the attribute can only hold a string - so the
        // kebab spelling shows nothing here rather than "43".
        assert.equal(recv.getAttribute('max-rows'), null, 'a number shows no mirror');
        assert.equal(recv.props.maxRows, 43, 'and the number is still a number');

        document.body.removeChild(el);
    });

    it('a camelCase attribute spelling reaches the same prop', () => {
        // The parser preserves attribute-name case deliberately, so a template
        // may spell a prop either way. Both must land on the same prop with the
        // value intact - documented in docs/templates.md, so pinned here.
        class CacCamel extends Component {
            static props = { maxRows: 'DEF' };
            template() { return html`<i></i>`; }
        }
        defineComponent('cac-camel', CacCamel);

        class CacCamelHost extends Component {
            constructor(p) { super(p); this.state = { n: 7 }; }
            template() { return html`<cac-camel maxRows="${this.state.n}"></cac-camel>`; }
        }
        defineComponent('cac-camel-host', CacCamelHost);
        const el = mount('cac-camel-host');
        const recv = el.querySelector('cac-camel');
        assert.equal(recv.props.maxRows, 7, 'the camelCase spelling reached the prop');

        flushSync(() => { el.state.n = 8; });
        assert.equal(recv.props.maxRows, 8, 'and keeps reaching it on update');

        document.body.removeChild(el);
    });

    it('setProps resolves undefined to the declared default, like the setter', () => {
        // Two copies of the same rule: the generated property setter resolves
        // "not provided" to the default, and setProps - which the router uses -
        // wrote the raw value.
        class CacSp extends Component {
            static props = { tone: 'neutral' };
            template() { return html`<i></i>`; }
        }
        defineComponent('cac-sp', CacSp);

        const a = mount('cac-sp');
        a.tone = undefined;
        const b = mount('cac-sp');
        b.setProps({ tone: undefined });

        assert.equal(a.props.tone, 'neutral', 'the setter resolves to the default');
        assert.equal(b.props.tone, 'neutral', 'and setProps must agree');

        document.body.removeChild(a);
        document.body.removeChild(b);
    });

    it('a data-* object is not stringified onto a component', () => {
        // data-* is host-applied, but "never String() an object into the DOM"
        // is a whole-contract rule, not a component-branch one. Writing
        // "[object Object]" to the attribute also hands the component that
        // text as its prop, replacing the declared default.
        class CacData extends Component {
            static props = { dataConfig: 'DEF' };
            template() { return html`<i></i>`; }
        }
        defineComponent('cac-data', CacData);

        class CacDataHost extends Component {
            constructor(p) { super(p); this.state = { c: { a: 1 } }; }
            template() { return html`<cac-data data-config="${this.state.c}"></cac-data>`; }
        }
        defineComponent('cac-data-host', CacDataHost);
        const el = mount('cac-data-host');
        const recv = el.querySelector('cac-data');

        assert.equal(recv.getAttribute('data-config'), null,
            'an object does not reach the attribute as text');
        assert.notEqual(recv.props.dataConfig, '[object Object]',
            'and the prop is not handed that text');

        document.body.removeChild(el);
    });

    it('registration timing does not change what a prop is', () => {
        // The control for the test above, and the contract stated in
        // registration-timing.test.js: byte-identical markup either side of
        // registration must behave identically. Every non-string value
        // disagreed before the side channel existed - a number arrived as
        // "7", false and null arrived as the declared default.
        const cases = [['number', 7], ['false', false], ['true', true],
                       ['null', null], ['string', 'x'], ['object', { k: 1 }]];

        cases.forEach(([label, value], i) => {
            const earlyTag = `cac-rt-early-${i}`;
            const lateTag = `cac-rt-late-${i}`;
            const probe = () => class extends Component {
                static props = { v: 'THE-DEFAULT' };
                template() { return html`<i></i>`; }
            };
            // Compiled next to the render that uses it. A template compiled at
            // module scope is evicted by the 500-entry LRU and silently
            // recompiled later - after registration, which is the state this
            // test exists to exclude.
            const hostFor = (tag) => {
                const strings = [`<${tag} v="`, `"></${tag}>`];
                return class extends Component {
                    constructor(p) { super(p); this.state = { v: value }; }
                    template() { return html(strings, this.state.v); }
                };
            };

            // early: the host renders while the tag is still unknown, and the
            // class arrives afterwards - what a lazy import() does.
            defineComponent(`cac-rt-eh-${i}`, hostFor(earlyTag));
            const eh = mount(`cac-rt-eh-${i}`);
            defineComponent(earlyTag, probe());

            // late: registered first. The control.
            defineComponent(lateTag, probe());
            defineComponent(`cac-rt-lh-${i}`, hostFor(lateTag));
            const lh = mount(`cac-rt-lh-${i}`);

            assert.equal(eh.querySelector(earlyTag).props.v,
                         lh.querySelector(lateTag).props.v,
                         `${label}: same markup, same prop either side of registration`);

            document.body.removeChild(eh);
            document.body.removeChild(lh);
        });
    });

    it('an object on an inherited name clears it rather than stringifying it', () => {
        // `title` is not a declared prop and the class does not own it, so it
        // keeps native DOM semantics - and a DOM property can only stringify an
        // object. Writing it put "[object Object]" in the tooltip; skipping the
        // write left the PREVIOUS title showing, which is worse than either.
        class CacStale extends Component {
            static props = {};
            template() { return html`<i></i>`; }
        }
        defineComponent('cac-stale', CacStale);

        class CacStaleHost extends Component {
            constructor(p) { super(p); this.state = { t: 'first' }; }
            template() { return html`<cac-stale title="${this.state.t}"></cac-stale>`; }
        }
        defineComponent('cac-stale-host', CacStaleHost);

        const el = mount('cac-stale-host');
        const child = el.querySelector('cac-stale');
        assert.equal(child.title, 'first', 'a string reaches the inherited property');

        flushSync(() => { el.state.t = { any: 'object' }; });
        assert.equal(child.title, '', 'the stale title is gone');
        assert.equal(child.getAttribute('title'), null, 'and nothing was stringified into the DOM');

        document.body.removeChild(el);
    });

    it('host-affecting attributes keep DOM semantics on a component', () => {
        class CacHostAttr extends Component {
            static props = { spellcheck: null };
            template() { return html`<i></i>`; }
        }
        defineComponent('cac-host-attr', CacHostAttr);

        class CacHostAttrHost extends Component {
            constructor(p) { super(p); this.state = { off: false }; }
            template() {
                return html`<cac-host-attr spellcheck="${this.state.off}"></cac-host-attr>`;
            }
        }
        defineComponent('cac-host-attr-host', CacHostAttrHost);
        const el = mount('cac-host-attr-host');

        // A contenteditable or spellchecked custom element really is one, so
        // these act on the host wherever they appear - the same reason a
        // component must stay hideable before it registers.
        assert.equal(el.querySelector('cac-host-attr').getAttribute('spellcheck'), 'false',
            '${false} writes the off-word on a component too');

        document.body.removeChild(el);
    });

    it('a host-applied name the class declares reaches the host AND the prop', () => {
        // cl-code-editor declares `spellcheck` to forward it to its textarea.
        // The host-applied rule used to pre-empt ownership entirely, so the
        // host got spellcheck="false" and the prop never heard about it - the
        // component had to force the textarea imperatively. Both now: the
        // host keeps its DOM semantics (it is still hideable, still
        // spellchecked), and a class that OWNS the name gets the value with
        // its type intact. The host write lands last, so the prop's mirror
        // (which clears the attribute for a non-string) cannot undo it.
        class CacOwnsHost extends Component {
            static props = { spellcheck: null, hidden: null };
            template() { return html`<i></i>`; }
        }
        defineComponent('cac-owns-host', CacOwnsHost);

        class CacOwnsHostHost extends Component {
            constructor(p) { super(p); this.state = { sc: false, hid: true }; }
            template() {
                return html`<cac-owns-host spellcheck="${this.state.sc}" hidden="${this.state.hid}"></cac-owns-host>`;
            }
        }
        defineComponent('cac-owns-host-host', CacOwnsHostHost);
        const host = mount('cac-owns-host-host');
        const el = host.querySelector('cac-owns-host');

        assert.equal(el.getAttribute('spellcheck'), 'false', 'host: off-word written');
        assert.equal(el.props.spellcheck, false, 'prop: the boolean, not the word');
        assert.equal(el.hasAttribute('hidden'), true, 'host: hidden');
        assert.equal(el.props.hidden, true, 'prop: true');

        flushSync(() => { host.state.sc = 'true'; host.state.hid = null; });
        assert.equal(el.getAttribute('spellcheck'), 'true', 'host: vocabulary string passes through');
        assert.equal(el.props.spellcheck, 'true', 'prop: the string as given');
        assert.equal(el.hasAttribute('hidden'), false, 'host: nullish removes');
        assert.equal(el.props.hidden, null, 'prop: explicit null');

        // The host write fires attributeChangedCallback on a connected element,
        // which would re-derive the prop as the attribute's "" - the write is
        // made with that callback suppressed, so the boolean stays.
        flushSync(() => { host.state.hid = true; });
        assert.equal(el.hasAttribute('hidden'), true, 'host: hidden again');
        assert.equal(el.props.hidden, true, 'prop: still the boolean, not ""');

        document.body.removeChild(host);
    });

    it('a host-applied value equal to the declared default keeps its type at connect', () => {
        // The host rule writes spellcheck="false" for a boolean false. The
        // first-connect parse must not read that text back over the value
        // the template delivered just because it equals the default.
        class CacDefaultHost extends Component {
            static props = { spellcheck: false, translate: false };
            template() { return html`<i></i>`; }
        }
        defineComponent('cac-default-host', CacDefaultHost);
        class CacDefaultHostHost extends Component {
            template() {
                return html`<cac-default-host spellcheck="${false}" translate="${false}"></cac-default-host>`;
            }
        }
        defineComponent('cac-default-host-host', CacDefaultHostHost);
        const host = mount('cac-default-host-host');
        const el = host.querySelector('cac-default-host');
        assert.equal(el.getAttribute('spellcheck'), 'false', 'host: off-word');
        assert.equal(el.props.spellcheck, false, 'prop: boolean false, not "false"');
        assert.equal(el.getAttribute('translate'), 'no', 'host: off-word');
        assert.equal(el.props.translate, false, 'prop: boolean false, not "no"');
        document.body.removeChild(host);
    });

    it('a host-applied name still lands on a third-party element whose setter throws', () => {
        // Ownership delivery and the host write are independent: an owner
        // that refuses the value must not cost the host its attribute.
        customElements.define('cac-throwing-hidden', class extends HTMLElement {
            get hidden() { return false; }
            set hidden(v) { throw new Error(`rejected ${v}`); }
        });
        class CacThrowHost extends Component {
            template() { return html`<cac-throwing-hidden hidden="${true}"></cac-throwing-hidden>`; }
        }
        defineComponent('cac-throw-host', CacThrowHost);
        const host = mount('cac-throw-host');
        const el = host.querySelector('cac-throwing-hidden');
        assert.ok(el && el.isConnected, 'element rendered');
        assert.equal(el.hasAttribute('hidden'), true, 'hidden landed despite the throwing setter');
        document.body.removeChild(host);
    });
});

// A defaulted string prop's mirror stays in step with what is stored when a render passes undefined
// for it again (the owner resolves it to the default it already holds, and commits nothing)
describe('Component Attribute Contract: a defaulted prop handed undefined', function(it) {
    const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
    defineComponent('cac-dflt', class extends Component {
        static props = { x: 'dflt' };
        template() { return html`<i>${String(this.props.x)}</i>`; }
    });
    defineComponent('cac-dflt-host', class extends Component {
        constructor(p) { super(p); this.state = { x: 'a', other: 0 }; }
        template() { return html`<cac-dflt x="${this.state.x}"></cac-dflt><b>${this.state.other}</b>`; }
    });
    it('the attribute reads the stored value at every step', async () => {
        const el = mount('cac-dflt-host'); await frame();
        const c = el.querySelector('cac-dflt'), steps = [];
        const step = async (label, fn) => { fn(); await frame(); steps.push(`${label}: ${c.getAttribute('x')}/${c.props.x}`); };
        await step('undefined', () => { el.state.x = undefined; });
        await step('an unrelated re-render', () => { el.state.other++; });
        await step('the default written', () => { el.state.x = 'dflt'; });
        await step('undefined again', () => { el.state.x = undefined; });
        await step('null', () => { el.state.x = null; });
        el.remove();
        assert.deepEqual(steps, ['undefined: dflt/dflt', 'an unrelated re-render: dflt/dflt', 'the default written: dflt/dflt', 'undefined again: dflt/dflt', 'null: null/null']);
    });
});

// A host-applied name (hidden, class, spellcheck...) that a component also declares as a prop: the
// owner is told first, then the attribute is written. When the owner's handler moves the prop on,
// the older host write must not land last (run 2026-12-20-v1-4-pre-bind, M2-HOST).
const hostSeen = []; let hostParent = null; let hostMode = '';
defineComponent('cac-host-hid', class extends Component {
    static props = { hidden: false };
    propsChanged(name, v) {
        hostSeen.push(`${name}:${JSON.stringify(v)}`);
        if (hostMode === 'flush' && name === 'hidden' && v === true) flushSync(() => { hostParent.state.h = false; });
        if (hostMode === 'veto' && name === 'hidden' && v === true) this.hidden = false;
    }
    template() { return html`<s>x</s>`; }
});
defineComponent('cac-host-hidp', class extends Component {
    constructor(p) { super(p); this.state = { h: false }; }
    template() { return html`<cac-host-hid hidden="${this.state.h}"></cac-host-hid>`; }
});
let tpHostHook = null;
class CacTpHidden extends HTMLElement {
    get hidden() { return this._h; }
    set hidden(v) { this._h = v; if (tpHostHook) { const f = tpHostHook; tpHostHook = null; f(); } }
}
customElements.define('cac-host-tp', CacTpHidden);
defineComponent('cac-host-tpp', class extends Component {
    constructor(p) { super(p); this.state = { h: false }; }
    template() { return html`<cac-host-tp hidden="${this.state.h}"></cac-host-tp>`; }
});

describe('Component Attribute Contract: a host-applied prop moved on by its owner', function(it) {
    const settle = () => new Promise(r => setTimeout(r, 30));
    const run = async (mode) => {
        const p = document.createElement('cac-host-hidp'); document.body.appendChild(p); await settle();
        hostSeen.length = 0; hostMode = mode; hostParent = p;
        p.state.h = true; await settle();
        const c = p.querySelector('cac-host-hid');
        const got = { stateH: p.state.h, prop: c.props.hidden, attr: c.hasAttribute('hidden') };
        p.remove(); hostMode = ''; hostParent = null;
        return got;
    };
    it('control: no handler write - prop and attribute follow the parent', async () => {
        assert.deepEqual(await run(''), { stateH: true, prop: true, attr: true });
    });
    it('VDX owner: propsChanged flushSyncs the parent back to false - prop and attribute end false', async () => {
        assert.deepEqual(await run('flush'), { stateH: false, prop: false, attr: false });
    });
    it('VDX owner: propsChanged sets its own prop back to false - prop and attribute end false', async () => {
        const got = await run('veto');
        assert.deepEqual({ prop: got.prop, attr: got.attr }, { prop: false, attr: false });
    });
    // Residual, pinned on purpose: a third-party owner leaves no commit stamp, so the older host write
    // still lands after its setter's nested flushSync() (docs/upgrade-edge-cases.md)
    it('third-party owner: its setter flushSyncs the parent back to false - the older attribute stays (known)', async () => {
        const p = document.createElement('cac-host-tpp'); document.body.appendChild(p); await settle();
        const c = p.querySelector('cac-host-tp');
        tpHostHook = () => flushSync(() => { p.state.h = false; });
        p.state.h = true; await settle();
        const got = { stateH: p.state.h, prop: c.hidden, attr: c.hasAttribute('hidden') };
        p.remove(); tpHostHook = null;
        assert.deepEqual(got, { stateH: false, prop: false, attr: true });
    });
});

// A built-in name declared camelCase is an ordinary prop: its mirror is the kebab attribute (content-editable),
// and neither a JS write nor a template's camelCase spelling touches the built-in one ("you get what you write").
// The built-in's own spelling, `contenteditable`, writes the built-in and is not the prop.
let cacBuiltinVeto = false;
defineComponent('cac-ce', class extends Component {
    static props = { contentEditable: 'false' };
    propsChanged(n, v) { if (cacBuiltinVeto && n === 'contentEditable' && v === 'true') this.contentEditable = 'plaintext-only'; }
    template() { return html`<s>x</s>`; }
});
defineComponent('cac-cep', class extends Component {
    constructor(p) { super(p); this.state = { h: 'false' }; }
    template() { return html`<cac-ce contentEditable="${this.state.h}"></cac-ce>`; }
});
defineComponent('cac-cel', class extends Component {
    constructor(p) { super(p); this.state = { h: 'false' }; }
    template() { return html`<cac-ce contenteditable="${this.state.h}"></cac-ce>`; }
});
defineComponent('cac-cn', class extends Component {
    static props = { className: '' };
    propsChanged(n, v) { if (cacBuiltinVeto && n === 'className' && v === 'a') this.className = 'b'; }
    template() { return html`<s>x</s>`; }
});
defineComponent('cac-cnp', class extends Component {
    constructor(p) { super(p); this.state = { h: '' }; }
    template() { return html`<cac-cn className="${this.state.h}"></cac-cn>`; }
});

describe('Component Attribute Contract: a built-in name declared camelCase, moved on by its owner', function(it) {
    const settle = () => new Promise(r => setTimeout(r, 30));
    const run = async (ptag, ctag, veto, v, builtin, mirror, prop) => {
        const p = document.createElement(ptag); document.body.appendChild(p); await settle();
        cacBuiltinVeto = veto; p.state.h = v; await settle(); cacBuiltinVeto = false;
        const c = p.querySelector(ctag);
        const got = { prop: c.props[prop], builtin: c.getAttribute(builtin), mirror: c.getAttribute(mirror) };
        p.remove();
        return got;
    };
    it('control, contentEditable: no handler write - prop and content-editable follow the parent, no contenteditable', async () => {
        assert.deepEqual(await run('cac-cep', 'cac-ce', false, 'true', 'contenteditable', 'content-editable', 'contentEditable'),
            { prop: 'true', builtin: null, mirror: 'true' });
    });
    it('contentEditable: the handler moves the prop - content-editable shows the prop, no contenteditable', async () => {
        assert.deepEqual(await run('cac-cep', 'cac-ce', true, 'true', 'contenteditable', 'content-editable', 'contentEditable'),
            { prop: 'plaintext-only', builtin: null, mirror: 'plaintext-only' });
    });
    it('control, className: no handler write - prop and class-name follow the parent, no class', async () => {
        assert.deepEqual(await run('cac-cnp', 'cac-cn', false, 'a', 'class', 'class-name', 'className'),
            { prop: 'a', builtin: null, mirror: 'a' });
    });
    it('className: the handler moves the prop - class-name shows the prop, no class', async () => {
        assert.deepEqual(await run('cac-cnp', 'cac-cn', true, 'a', 'class', 'class-name', 'className'),
            { prop: 'b', builtin: null, mirror: 'b' });
    });
    it('lowercase contenteditable on a component declaring contentEditable writes the built-in, not the prop', async () => {
        assert.deepEqual(await run('cac-cel', 'cac-ce', false, 'true', 'contenteditable', 'content-editable', 'contentEditable'),
            { prop: 'false', builtin: 'true', mirror: null });
    });
});

// A defaulted host-applied prop handed undefined: the owner stores its default, so the host write shows that,
// not a removed attribute the prop then re-derives as null
const cacHidSeen = [];
defineComponent('cac-hid-dflt', class extends Component {
    static props = { hidden: true };
    propsChanged(n, v) { cacHidSeen.push(`${n}:${v}`); }
    template() { return html`<s>x</s>`; }
});
defineComponent('cac-hid-dfltp', class extends Component {
    constructor(p) { super(p); this.state = { h: false }; }
    template() { return html`<cac-hid-dflt hidden="${this.state.h}"></cac-hid-dflt>`; }
});

describe('Component Attribute Contract: a host-applied prop with a default, handed undefined', function(it) {
    const settle = () => new Promise(r => setTimeout(r, 30));
    it('default true, handed undefined: prop and attribute agree, and propsChanged is told once a step', async () => {
        const p = document.createElement('cac-hid-dfltp'); document.body.append(p); await settle();
        const c = p.querySelector('cac-hid-dflt'), steps = [];
        const snap = (l) => steps.push(`${l}: prop=${c.props.hidden} attr=${c.hasAttribute('hidden')}`);
        snap('false'); cacHidSeen.length = 0;
        p.state.h = undefined; await settle(); snap('undefined');
        p.state.h = false; await settle(); snap('false again');
        p.remove();
        assert.deepEqual({ steps, seen: cacHidSeen }, {
            steps: ['false: prop=false attr=false', 'undefined: prop=true attr=true', 'false again: prop=false attr=false'],
            seen: ['hidden:true', 'hidden:false'],
        });
    });
});

// An element nobody owns gets a camelCase name as its kebab attribute (owner, 2026-12-21: "Write kebab at render"),
// so a component registered late finds the same attribute an early one mirrors. It never becomes a DOM property.
// React's className and tabIndex go to class and tabindex; a name with no capital is written as spelled.
const cacNbParent = (tag, tpl, start) => defineComponent(tag, class extends Component {
    constructor(p) { super(p); this.state = { v: start }; }
    template() { return tpl(this.state.v); }
});
cacNbParent('cac-nb-p1', v => html`<cac-nb-l1 fromUnit="${v}"></cac-nb-l1>`, 'V');
cacNbParent('cac-nb-p2', v => html`<cac-nb-l2 fromUnit="${v}"></cac-nb-l2>`, 5);
cacNbParent('cac-nb-p3', v => html`<cac-nb-l3 fromUnit="${v}"></cac-nb-l3>`, 'V');
cacNbParent('cac-nb-p4', v => html`<cac-nb-r4 fromUnit="${v}"></cac-nb-r4>`, 'a');
cacNbParent('cac-nb-p5', v => html`<cac-nb-third fooBar="${v}"></cac-nb-third>`, 'V');
cacNbParent('cac-nb-p6', v => html`<cac-nb-third foobar="${v}"></cac-nb-third>`, 'V');
cacNbParent('cac-nb-p7', v => html`<cac-nb-third tabIndex="${v}"></cac-nb-third>`, 0);
cacNbParent('cac-nb-p8', v => html`<cac-nb-l8 contentEditable="${v}"></cac-nb-l8>`, 'true');
cacNbParent('cac-nb-p9', () => html`<cac-nb-r4 className="big" tabIndex="0"></cac-nb-r4>`, 0);
cacNbParent('cac-nb-p10', v => html`<cac-nb-l10 className="${v}"></cac-nb-l10>`, 'big');
cacNbParent('cac-nb-p11', v => html`<cac-nb-l11 className="${v}" fromUnit="${undefined}"></cac-nb-l11>`, 'big');
cacNbParent('cac-nb-p12', () => html`<cac-nb-r4 tabIndex="${true}"></cac-nb-r4><cac-nb-r4 tabIndex=""></cac-nb-r4><cac-nb-r4 tabIndex></cac-nb-r4><cac-nb-r4 tabIndex="${'-1'}"></cac-nb-r4>`, 0);
cacNbParent('cac-nb-beside-r4', v => html`<cac-nb-r4 class="card" className="${v}" aria-label="x" ariaLabel="${v}"></cac-nb-r4>`, undefined);
cacNbParent('cac-nb-beside-third', v => html`<cac-nb-third class="card" className="${v}" aria-label="x" ariaLabel="${v}"></cac-nb-third>`, undefined);
cacNbParent('cac-nb-arialabel-r4', v => html`<cac-nb-r4 ariaLabel="${v}"></cac-nb-r4>`, 'x');
cacNbParent('cac-nb-arialabel-third', v => html`<cac-nb-third ariaLabel="${v}"></cac-nb-third>`, 'x');
cacNbParent('cac-nb-classname-r4', v => html`<cac-nb-r4 className="${v}"></cac-nb-r4>`, 'big');
cacNbParent('cac-nb-classname-third', v => html`<cac-nb-third className="${v}"></cac-nb-third>`, 'big');
defineComponent('cac-nb-r4', class extends Component { static props = { fromUnit: 'D' }; template() { return html`<s>x</s>`; } });

describe('Component Attribute Contract: a camelCase name nobody owns is written as its kebab attribute', function(it) {
    const settle = () => new Promise(r => setTimeout(r, 30));
    const attrs = (el) => [...el.attributes].map(a => `${a.name}=${a.value}`).sort().join(' ');
    const lazy = (tag) => defineComponent(tag, class extends Component { static props = { fromUnit: 'D' }; template() { return html`<s>x</s>`; } });
    it('lazy registration: from-unit before the upgrade, from-unit and the prop after, no fromunit', async () => {
        const p = mount('cac-nb-p1'); await settle();
        const c = p.querySelector('cac-nb-l1'), before = attrs(c);
        lazy('cac-nb-l1'); await settle();
        const got = { before, after: attrs(c), prop: c.props.fromUnit };
        p.remove();
        assert.deepEqual(got, { before: 'from-unit=V', after: 'from-unit=V', prop: 'V' });
    });
    it('lazy registration, a number: the prop is the number, not the attribute text', async () => {
        const p = mount('cac-nb-p2'); await settle();
        const c = p.querySelector('cac-nb-l2'), before = attrs(c);
        lazy('cac-nb-l2'); await settle();
        const got = { before, prop: c.props.fromUnit };
        p.remove();
        assert.deepEqual(got, { before: 'from-unit=5', prop: 5 });
    });
    it('lazy registration, a value then null: the kebab attribute is removed', async () => {
        const p = mount('cac-nb-p3'); await settle();
        const c = p.querySelector('cac-nb-l3');
        p.state.v = null; await settle();
        const got = attrs(c);
        p.remove();
        assert.equal(got, '');
    });
    it('registered: fromUnit going to null leaves the page\'s fromunit attribute', async () => {
        const p = mount('cac-nb-p4'); await settle();
        const c = p.querySelector('cac-nb-r4');
        c.setAttribute('fromunit', 'pints');
        p.state.v = null; await settle();
        const got = c.getAttribute('fromunit');
        p.remove();
        assert.equal(got, 'pints');
    });
    it('a never-registered element: fooBar arrives as foo-bar', async () => {
        const p = mount('cac-nb-p5'); await settle();
        const got = attrs(p.querySelector('cac-nb-third'));
        p.remove();
        assert.equal(got, 'foo-bar=V');
    });
    it('control: a never-registered element given lowercase foobar gets foobar', async () => {
        const p = mount('cac-nb-p6'); await settle();
        const got = attrs(p.querySelector('cac-nb-third'));
        p.remove();
        assert.equal(got, 'foobar=V');
    });
    it('control: tabIndex on an element nobody owns is its tabindex attribute, and null removes it', async () => {
        const p = mount('cac-nb-p7'); await settle();
        const c = p.querySelector('cac-nb-third'), got = { attrs: attrs(c), tabIndex: c.tabIndex };
        p.state.v = null; await settle();
        got.cleared = attrs(c);
        p.remove();
        assert.deepEqual(got, { attrs: 'tabindex=0', tabIndex: 0, cleared: '' });
    });
    it('a late component declaring contentEditable has only content-editable, and it follows the parent', async () => {
        const p = mount('cac-nb-p8'); await settle();
        const c = p.querySelector('cac-nb-l8'), got = [attrs(c)];
        defineComponent('cac-nb-l8', class extends Component { static props = { contentEditable: '' }; template() { return html`<s>x</s>`; } }); await settle();
        p.state.v = 'false'; await settle();
        got.push(attrs(c));
        p.remove();
        assert.deepEqual(got, ['content-editable=true', 'content-editable=false']);
    });
    for (const [what, start, set] of [['ariaLabel', 'x', 'aria-label=x'], ['className', 'big', 'class=big']]) {
        it(`undeclared ${what}, registered and not: ${set}, and null removes it`, async () => {
            const got = [];
            for (const who of ['r4', 'third']) {
                const p = mount(`cac-nb-${what.toLowerCase()}-${who}`); await settle();
                const c = p.querySelector('cac-nb-' + who);
                got.push(attrs(c));
                p.state.v = null; await settle();
                got.push(attrs(c));
                p.remove();
            }
            assert.deepEqual(got, [set, '', set, '']);
        });
    }
    it('an empty className or ariaLabel leaves the class and aria-label written beside it', async () => {
        const got = [];
        for (const who of ['r4', 'third']) {
            const p = mount('cac-nb-beside-' + who); await settle();
            const c = p.querySelector('cac-nb-' + who);
            got.push(attrs(c));
            p.state.v = null; await settle();
            got.push(attrs(c));
            p.remove();
        }
        assert.deepEqual(got, Array(4).fill('aria-label=x class=card'));
    });
    it('a className written before a late registration is removed by null after it', async () => {
        const p = mount('cac-nb-p11'); await settle();
        const c = p.querySelector('cac-nb-l11');
        lazy('cac-nb-l11'); await settle();
        p.state.v = null; await settle();
        const got = attrs(c);
        p.remove();
        assert.equal(got, 'from-unit=D');
    });
    it('tabIndex as true, empty or bare is the number the DOM property would give', async () => {
        const p = mount('cac-nb-p12'); await settle();
        const got = [...p.querySelectorAll('cac-nb-r4')].map(attrs);
        p.remove();
        assert.deepEqual(got, ['tabindex=1', 'tabindex=0', 'tabindex=0', 'tabindex=-1']);
    });
    it('control: literal className and tabIndex on a component that declares neither are class and tabindex', async () => {
        const p = mount('cac-nb-p9'); await settle();
        const got = attrs(p.querySelector('cac-nb-r4'));
        p.remove();
        assert.equal(got, 'class=big tabindex=0');
    });
    it('a late component that declares className keeps the class written before anyone knew (known)', async () => {
        const p = mount('cac-nb-p10'); await settle();
        const c = p.querySelector('cac-nb-l10');
        defineComponent('cac-nb-l10', class extends Component { static props = { className: '' }; template() { return html`<s>x</s>`; } }); await settle();
        p.state.v = 'small'; await settle();
        const got = { attrs: attrs(c), prop: c.props.className };
        p.remove();
        assert.deepEqual(got, { attrs: 'class-name=small class=big', prop: 'small' });
    });
});

// An explicit undefined before the upgrade is "provided, take the default", as at an early render
// (registration-timing.test.js: identical markup either side of registration behaves identically)
cacNbParent('cac-un-p1', v => html`<cac-un-l1 hidden="${v}"></cac-un-l1>`, undefined);
cacNbParent('cac-un-p2', v => html`<cac-un-l2 fromUnit="${v}"></cac-un-l2>`, undefined);
cacNbParent('cac-un-p3', v => html`<cac-un-l3 fromUnit="${v}"></cac-un-l3>`, 'V');
cacNbParent('cac-un-p4', () => html`<cac-un-l4></cac-un-l4>`, 0);
cacNbParent('cac-un-p5', v => html`<cac-un-e5 hidden="${v}"></cac-un-e5>`, undefined);
cacNbParent('cac-un-p6', v => html`<cac-un-l6 fromUnit="${v}"></cac-un-l6>`, undefined);
cacNbParent('cac-un-p7', v => html`<cac-un-l7 fromUnit="${v}"></cac-un-l7>`, undefined);
cacNbParent('cac-un-p8', v => html`<cac-un-l8 fromUnit="${v}"></cac-un-l8>`, undefined);
cacNbParent('cac-un-p9', v => html`<cac-un-l9 fromUnit="${v}"></cac-un-l9>`, undefined);
cacNbParent('cac-un-p10', v => html`<cac-un-l10 fromUnit="${v}"></cac-un-l10>`, 'tpl');
defineComponent('cac-un-e5', class extends Component { static props = { hidden: true }; template() { return html`<s>x</s>`; } });

describe('Component Attribute Contract: undefined handed to a component that registers late', function(it) {
    const settle = () => new Promise(r => setTimeout(r, 30));
    const attrs = (el) => [...el.attributes].map(a => `${a.name}=${a.value}`).sort().join(' ');
    const late = (tag, props) => defineComponent(tag, class extends Component { static props = props; template() { return html`<s>x</s>`; } });
    it('early, for comparison: hidden="${undefined}" with default true writes the hidden attribute', async () => {
        const p = mount('cac-un-p5'); await settle();
        const c = p.querySelector('cac-un-e5'), got = { attr: c.hasAttribute('hidden'), prop: c.props.hidden };
        p.remove();
        assert.deepEqual(got, { attr: true, prop: true });
    });
    it('hidden="${undefined}" with default true: the hidden attribute after the upgrade (the accessor shadows el.hidden)', async () => {
        const p = mount('cac-un-p1'); await settle();
        const c = p.querySelector('cac-un-l1');
        late('cac-un-l1', { hidden: true }); await settle();
        const got = { attr: c.hasAttribute('hidden'), prop: c.props.hidden };
        p.remove();
        assert.deepEqual(got, { attr: true, prop: true });
    });
    it('fromUnit="${undefined}" with default D: from-unit="D" after the upgrade', async () => {
        const p = mount('cac-un-p2'); await settle();
        const c = p.querySelector('cac-un-l2');
        late('cac-un-l2', { fromUnit: 'D' }); await settle();
        const got = { attrs: attrs(c), prop: c.props.fromUnit };
        p.remove();
        assert.deepEqual(got, { attrs: 'from-unit=D', prop: 'D' });
    });
    it('a value, then undefined, before the upgrade: the default, mirrored', async () => {
        const p = mount('cac-un-p3'); await settle();
        const c = p.querySelector('cac-un-l3');
        p.state.v = undefined; await settle();
        late('cac-un-l3', { fromUnit: 'D' }); await settle();
        const got = { attrs: attrs(c), prop: c.props.fromUnit };
        p.remove();
        assert.deepEqual(got, { attrs: 'from-unit=D', prop: 'D' });
    });
    // An undefined says nothing where the page wrote the prop since
    it('undefined, then the page writes the property between upgrade and connect: the page\'s value', async () => {
        const p = mount('cac-un-p6'); await settle();
        const c = p.querySelector('cac-un-l6');
        c.remove(); late('cac-un-l6', { fromUnit: 'D' }); customElements.upgrade(c);
        c.fromUnit = 'newer'; document.body.append(c); await settle();
        const got = c.props.fromUnit;
        c.remove(); p.remove();
        assert.equal(got, 'newer');
    });
    it('undefined, then the page writes the property before the class exists: the page\'s value', async () => {
        const p = mount('cac-un-p7'); await settle();
        const c = p.querySelector('cac-un-l7');
        c.fromUnit = 'page'; late('cac-un-l7', { fromUnit: 'D' }); await settle();
        const got = c.props.fromUnit;
        p.remove();
        assert.equal(got, 'page');
    });
    it('undefined, then the page writes the attribute, in either spelling: the page\'s value', async () => {
        const got = [];
        for (const [n, attr] of [[8, 'from-unit'], [9, 'fromunit']]) {
            const p = mount('cac-un-p' + n); await settle();
            const c = p.querySelector('cac-un-l' + n);
            c.setAttribute(attr, 'page'); late('cac-un-l' + n, { fromUnit: 'D' }); await settle();
            got.push(c.props.fromUnit);
            p.remove();
        }
        assert.deepEqual(got, ['page', 'page']);
    });
    it('control: a defined template value wins over an earlier page write', async () => {
        const p = mount('cac-un-p10'); await settle();
        const c = p.querySelector('cac-un-l10');
        c.fromUnit = 'page'; late('cac-un-l10', { fromUnit: 'D' }); await settle();
        const got = c.props.fromUnit;
        p.remove();
        assert.equal(got, 'tpl');
    });
    it('control: an omitted attribute leaves no from-unit, and the prop is the default', async () => {
        const p = mount('cac-un-p4'); await settle();
        const c = p.querySelector('cac-un-l4');
        late('cac-un-l4', { fromUnit: 'D' }); await settle();
        const got = { attrs: attrs(c), prop: c.props.fromUnit };
        p.remove();
        assert.deepEqual(got, { attrs: '', prop: 'D' });
    });
});

// A capital-first name has no kebab form - `Hidden` would be `-hidden`, which the DOM refuses - so it is written as
// spelled, and HTML lowercases it, as before 1.4 (owner, 2026-12-21: "Written as spelled")
cacNbParent('cac-cap-p1', v => html`<cac-cap-third Hidden="${v}"></cac-cap-third><i>after</i>`, 'V');
cacNbParent('cac-cap-p2', v => html`<cac-cap-kid Hidden="${v}"></cac-cap-kid><i>after</i>`, 'V');
defineComponent('cac-cap-kid', class extends Component { static props = { hidden: false }; template() { return html`<s>x</s>`; } });
describe('Component Attribute Contract: a capital-first name nobody owns', function(it) {
    const settle = () => new Promise(r => setTimeout(r, 30));
    const attrs = (el) => [...el.attributes].map(a => `${a.name}=${a.value}`).sort().join(' ');
    for (const [p, tag] of [['cac-cap-p1', 'cac-cap-third'], ['cac-cap-p2', 'cac-cap-kid']]) {
        it(`${tag}: renders, written as spelled (HTML lowercases it)`, async () => {
            const oe = console.error; console.error = () => {};
            const el = mount(p); await settle(); console.error = oe;
            const c = el.querySelector(tag), got = { rendered: !!c && !!el.querySelector('i'), attrs: c ? attrs(c) : null };
            el.remove();
            assert.deepEqual(got, { rendered: true, attrs: 'hidden=V' });
        });
    }
});

// A name that already has a dash is kebab as written: it is not converted again, and HTML lowercases it, as on a
// native element (owner, 2026-12-21: "Don't kebab-case a name that already contains a dash")
cacNbParent('cac-dash-p1', v => html`<cac-dash-third aria-labelledBy="${v}" data-testId="${v}"></cac-dash-third>`, 'V');
cacNbParent('cac-dash-p2', v => html`<cac-dash-kid aria-labelledBy="${v}" data-testId="${v}"></cac-dash-kid>`, 'V');
defineComponent('cac-dash-kid', class extends Component { static props = { fromUnit: 'D' }; template() { return html`<s>x</s>`; } });
describe('Component Attribute Contract: a mixed-case name with a dash is not kebab-cased again', function(it) {
    const settle = () => new Promise(r => setTimeout(r, 30));
    const attrs = (el) => [...el.attributes].map(a => `${a.name}=${a.value}`).sort().join(' ');
    for (const [p, tag] of [['cac-dash-p1', 'cac-dash-third'], ['cac-dash-p2', 'cac-dash-kid']]) {
        it(`${tag}: aria-labelledby and data-testid, and null removes them`, async () => {
            const el = mount(p); await settle();
            const c = el.querySelector(tag), got = { attrs: attrs(c) };
            el.state.v = null; await settle();
            got.cleared = attrs(c);
            el.remove();
            assert.deepEqual(got, { attrs: 'aria-labelledby=V data-testid=V', cleared: '' });
        });
    }
});

// A dashed name in any case is still the element's own (`aria-Hidden` is aria-hidden), so its host rule applies
cacNbParent('cac-mix-p1', v => html`<cac-dash-kid aria-Hidden="${false}" data-testId="${true}"></cac-dash-kid>`, 0);
cacNbParent('cac-mix-p2', v => html`<cac-mix-kid data-testId="${v}"></cac-mix-kid>`, '0');
defineComponent('cac-mix-kid', class extends Component {
    static props = { dataTestId: '' };
    propsChanged(n, v) { if (v === 'a') this[n] = 'b'; }
    template() { return html`<s>x</s>`; }
});
describe('Component Attribute Contract: a mixed-case name with a dash', function(it) {
    const settle = () => new Promise(r => setTimeout(r, 30));
    const attrs = (el) => [...el.attributes].map(a => `${a.name}=${a.value}`).sort().join(' ');
    it('aria-Hidden="${false}" and data-testId="${true}" follow the host rule, as in lowercase', async () => {
        const p = mount('cac-mix-p1'); await settle();
        const got = attrs(p.querySelector('cac-dash-kid'));
        p.remove();
        assert.equal(got, 'aria-hidden=false data-testid=');
    });
    // One binding on purpose: with two, propsChanged runs after the host write and nothing is skipped
    it('data-testId on a component whose handler moves dataTestId: the attribute is what the template wrote, not one behind', async () => {
        const p = mount('cac-mix-p2'); await settle();
        p.state.v = 'a'; await settle();
        const c = p.querySelector('cac-mix-kid'), got = { prop: c.props.dataTestId, attrs: attrs(c) };
        p.remove();
        assert.deepEqual(got, { prop: 'b', attrs: 'data-test-id=b data-testid=a' });
    });
});

describe('Component Attribute Contract: a capital-first prop has no mirror', function(it) {
    it('a JS write to it does not throw, and attribute changes are still seen', () => {
        defineComponent('cac-cap-own', class extends Component { static props = { Weird: 'D' }; template() { return html`<s>x</s>`; } });
        const el = mount('cac-cap-own');
        let threw = null;
        try { el.Weird = 'q'; } catch (e) { threw = e.name; }
        const got = { threw, prop: el.props.Weird, suppressed: el._suppressAttributeChange, attributes: el.attributes.length };
        el.remove();
        assert.deepEqual(got, { threw: null, prop: 'q', suppressed: false, attributes: 0 });
    });
});
