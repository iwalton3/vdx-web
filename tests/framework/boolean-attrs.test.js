/**
 * Boolean attribute semantics.
 *
 * One rule, two halves: literal template text is HTML source, so a native
 * boolean attribute is on whenever it is present (disabled="false" is still
 * disabled); an interpolated ${} value is a JS value and follows JS
 * truthiness. On a component the name is just a prop name, never coerced -
 * literal text arrives as the author's string, ${} keeps its type.
 *
 * Both sinks are covered deliberately. A subtree with no interpolation is
 * pre-built by the compiler (buildStaticDOM); adding a dynamic child routes
 * the same literal through the renderer instead. They used to disagree.
 */

import { describe, assert } from './test-runner.js';
import { isBooleanAttr } from '../../lib/core/constants.js';
import { defineComponent, html, Component, boolProp, flushSync } from '../../lib/framework.js';

class BAttrProbe extends Component {
    static props = { disabled: null, checked: null };
    template() { return html`<i></i>`; }
}
defineComponent('battr-probe', BAttrProbe);

function mount(tag) {
    const el = document.createElement(tag);
    document.body.appendChild(el);
    return el;
}

describe('Boolean Attributes', function(it) {
    it('allowfullscreen, nomodule and playsinline are boolean attributes', () => {
        // Presence is what counts for these, so a falsy ${} must REMOVE them.
        // Missing from the table, they took the plain-attribute path and were
        // written as text - an iframe that permits fullscreen where the author
        // wrote ${0}, and a video that plays inline where they wrote ${''}.
        for (const n of ['allowfullscreen', 'nomodule', 'playsinline']) {
            assert.equal(isBooleanAttr(n, false), true, `${n} is in the table`);
        }

        // End to end on the two that have a real element to sit on; the table
        // is keyed on the NAME, so <script nomodule> needs no separate case
        // (and an inline <script> in a template is refused for other reasons).
        class BaMissHost extends Component {
            constructor(p) { super(p); this.state = { off: 0, empty: '' }; }
            template() {
                return html`<div>
                    <iframe id="f" allowfullscreen="${this.state.off}"></iframe>
                    <video id="v" playsinline="${this.state.empty}"></video>
                </div>`;
            }
        }
        defineComponent('ba-miss-host', BaMissHost);
        const el = mount('ba-miss-host');

        assert.equal(el.querySelector('#f').hasAttribute('allowfullscreen'), false,
            '${0} does not permit fullscreen');
        assert.equal(el.querySelector('#v').hasAttribute('playsinline'), false,
            "${''} does not force inline playback");

        document.body.removeChild(el);
    });

    it('native: literal text follows HTML in both sinks', () => {
        class BAttrNativeLiteral extends Component {
            template() {
                return html`<div>
                    <div><button id="bare" disabled></button></div>
                    <div><button id="bare-dyn" disabled>${''}</button></div>
                    <div><button id="false" disabled="false"></button></div>
                    <div><button id="false-dyn" disabled="false">${''}</button></div>
                </div>`;
            }
        }
        defineComponent('battr-native-literal', BAttrNativeLiteral);
        const el = mount('battr-native-literal');

        assert.equal(el.querySelector('#bare').disabled, true, 'bare disabled, static subtree');
        assert.equal(el.querySelector('#bare-dyn').disabled, true, 'bare disabled, dynamic subtree');
        assert.equal(el.querySelector('#false').disabled, true,
            'disabled="false" is literal HTML text - presence wins, static subtree');
        assert.equal(el.querySelector('#false-dyn').disabled, true,
            'disabled="false" is literal HTML text - presence wins, dynamic subtree');

        document.body.removeChild(el);
    });

    it('native: interpolated values follow JS truthiness', () => {
        class BAttrNativeInterp extends Component {
            constructor(props) { super(props); this.state = { off: false, on: true }; }
            template() {
                return html`<div>
                    <button id="off" disabled="${this.state.off}"></button>
                    <button id="on" disabled="${this.state.on}"></button>
                </div>`;
            }
        }
        defineComponent('battr-native-interp', BAttrNativeInterp);
        const el = mount('battr-native-interp');

        assert.equal(el.querySelector('#off').disabled, false, '${false} clears a boolean attribute');
        assert.equal(el.querySelector('#on').disabled, true, '${true} sets a boolean attribute');
        assert.equal(el.querySelector('#off').getAttribute('disabled'), null,
            '${false} removes the attribute, not just the property');

        document.body.removeChild(el);
    });

    it('component: a boolean-attribute name is an ordinary prop, never coerced', () => {
        class BAttrHost extends Component {
            constructor(props) { super(props); this.state = { off: false, on: true }; }
            template() {
                return html`<div>
                    <battr-probe id="lit" disabled="false"></battr-probe>
                    <battr-probe id="lit-dyn" disabled="false">${''}</battr-probe>
                    <battr-probe id="off" disabled="${this.state.off}"></battr-probe>
                    <battr-probe id="on" disabled="${this.state.on}"></battr-probe>
                    <battr-probe id="chk" checked="false"></battr-probe>
                </div>`;
            }
        }
        defineComponent('battr-host', BAttrHost);
        const el = mount('battr-host');

        assert.equal(el.querySelector('#lit').props.disabled, 'false',
            'literal text reaches the component as the author wrote it');
        assert.equal(el.querySelector('#lit-dyn').props.disabled, 'false',
            'same literal, dynamic subtree - the two sinks must agree');
        assert.equal(el.querySelector('#off').props.disabled, false, '${false} arrives as boolean false');
        assert.equal(el.querySelector('#on').props.disabled, true, '${true} arrives as boolean true');
        // `checked` is special-cased ahead of the boolean branch for native
        // inputs; that shortcut must not swallow a component's prop.
        assert.equal(el.querySelector('#chk').props.checked, 'false',
            'checked is not coerced on a component either');

        document.body.removeChild(el);
    });

    it('boolProp() collapses both forms the way an HTML author expects', () => {
        assert.equal(boolProp(''), true, 'bare attribute (empty string) is present, so true');
        assert.equal(boolProp('disabled'), true, 'bare attribute echoed as its own name is true');
        assert.equal(boolProp('true'), true, '"true" is true');
        assert.equal(boolProp('false'), false, '"false" is the one string that is false');
        assert.equal(boolProp(true), true, 'boolean true');
        assert.equal(boolProp(false), false, 'boolean false');
        assert.equal(boolProp(null), false, 'absent prop');
        assert.equal(boolProp(undefined), false, 'absent prop');
    });
});

describe('Global booleans in SVG', function(it) {
    it('hidden on an SVG element is presence only, not an expando property', () => {
        // The UA stylesheet acts on the attribute; SVGElement has no `hidden`
        // IDL, so writing the property made a fake one that read back as IDL
        // and disagreed with the compiler's attribute-only static path.
        class BAttrSvgHidden extends Component {
            state = { on: true, tail: '' };
            template() {
                return html`<svg>
                    <rect id="dyn" hidden="${this.state.on}"></rect>
                    <circle id="lit" hidden>${this.state.tail}</circle>
                </svg>`;
            }
        }
        defineComponent('battr-svg-hidden', BAttrSvgHidden);
        const el = mount('battr-svg-hidden');
        for (const id of ['dyn', 'lit']) {
            const node = el.querySelector('#' + id);
            assert.equal(node.hasAttribute('hidden'), true, `${id}: attribute present`);
            assert.equal(Object.prototype.hasOwnProperty.call(node, 'hidden'), false,
                `${id}: no own 'hidden' property on an SVG element`);
        }
        el.remove();
    });
});

// The GLOBAL_BOOLEAN_ATTRS early return in isBooleanAttr (lib/core/constants.js) is what keeps a
// literal bare `hidden` on a custom tag present: without it the '' passes on and the attribute is
// removed. The attribute matrix has no axis for this; these rows are the guard.
defineComponent('battr-glob-plain', class extends Component { template() { return html`<i>x</i>`; } });
defineComponent('battr-glob-decl', class extends Component { static props = { hidden: null }; template() { return html`<i>x</i>`; } });
describe('A literal bare global boolean on a custom tag keeps presence semantics', function(it) {
    let n = 0;
    const render = (t) => {
        const name = 'battr-glob-host-' + (++n);
        defineComponent(name, class extends Component { template() { return t(); } });
        const el = mount(name); flushSync(() => {}); return el;
    };
    for (const [label, t, sel, attr] of [
        ['<x-comp hidden> hides', () => html`<battr-glob-plain hidden></battr-glob-plain>`, 'battr-glob-plain', 'hidden'],
        ['a component declaring hidden, written bare, hides', () => html`<battr-glob-decl hidden></battr-glob-decl>`, 'battr-glob-decl', 'hidden'],
        ['an unregistered custom tag written hidden hides', () => html`<battr-glob-unreg hidden></battr-glob-unreg>`, 'battr-glob-unreg', 'hidden'],
        ['a component written inert keeps inert', () => html`<battr-glob-plain inert></battr-glob-plain>`, 'battr-glob-plain', 'inert'],
    ]) it(label, () => {
        const host = render(t); const c = host.querySelector(sel);
        const present = c.hasAttribute(attr), shown = c.checkVisibility();
        host.remove();
        assert.ok(present, `${attr} attribute present`);
        if (attr === 'hidden') assert.ok(!shown, 'element is hidden');
    });
});
