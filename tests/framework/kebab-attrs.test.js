/**
 * Tests for kebab-case attribute <-> camelCase prop mapping
 */

import { describe, assert } from './test-runner.js';
import { defineComponent, html, Component, flushSync } from '../../lib/framework.js';

describe('Kebab-Case Attributes', function(it) {
    it('hydrates camelCase props from kebab-case attributes in static HTML', () => {
        defineComponent('kebab-static-test', {
            props: {
                fromUnit: 'gallons',
                initialValue: '1'
            },
            template() {
                return html`<div id="out">${this.props.fromUnit}:${this.props.initialValue}</div>`;
            }
        });

        const container = document.createElement('div');
        container.innerHTML = '<kebab-static-test from-unit="liters" initial-value="42"></kebab-static-test>';
        document.body.appendChild(container);

        const el = container.firstElementChild;
        assert.equal(el.props.fromUnit, 'liters', 'Should hydrate fromUnit from from-unit attribute');
        assert.equal(el.props.initialValue, '42', 'Should hydrate initialValue from initial-value attribute');

        document.body.removeChild(container);
    });

    it('the lowercase attribute form binds too: static, setAttribute, template text; a JS write leaves it alone', () => {
        defineComponent('kebab-lower-kid', class extends Component { static props = { fromUnit: 'gallons' }; template() { return html`<i></i>`; } });
        defineComponent('kebab-lower-p', class extends Component { template() { return html`<kebab-lower-kid fromunit="cups"></kebab-lower-kid>`; } });
        const box = document.createElement('div');
        box.innerHTML = '<kebab-lower-kid fromunit="pints"></kebab-lower-kid><kebab-lower-p></kebab-lower-p>';
        document.body.append(box); flushSync(() => {});
        const el = box.firstElementChild, got = [el.props.fromUnit];
        el.setAttribute('fromunit', 'quarts'); got.push(el.props.fromUnit);
        got.push(box.lastElementChild.querySelector('kebab-lower-kid').props.fromUnit);
        el.fromUnit = 'js'; got.push(`${el.getAttribute('from-unit')}, ${el.getAttribute('fromunit')}`);
        box.remove();
        assert.deepEqual(got, ['pints', 'quarts', 'cups', 'js, quarts']);
    });

    it('of two props with one lowercase form, the attribute is the one spelled that way, else the first declared', () => {
        const kid = (tag, props) => defineComponent(tag, class extends Component { static props = props; template() { return html`<i></i>`; } });
        kid('kebab-two-a', { fooBar: 'D1', foobar: 'D2' });
        kid('kebab-two-b', { foobar: 'D2', fooBar: 'D1' });
        kid('kebab-two-c', { fooBar: 'D1', foObar: 'D2' });
        const box = document.createElement('div');
        box.innerHTML = '<kebab-two-a foobar="x"></kebab-two-a><kebab-two-b foobar="x"></kebab-two-b><kebab-two-c foobar="x"></kebab-two-c>';
        document.body.append(box);
        const got = [...box.children].map((e) => [e.props.fooBar, e.localName.endsWith('c') ? e.props.foObar : e.props.foobar]);
        box.remove();
        assert.deepEqual(got, [['D1', 'x'], ['D1', 'x'], ['x', 'D2']]);
    });

    it('a lowercase name HTML owns stays HTML\'s: contenteditable, tabindex and onclick reach no prop', async () => {
        defineComponent('kebab-html-kid', class extends Component { static props = { contentEditable: 'dflt', tabIndex: -1, onClick: null }; template() { return html`<i></i>`; } });
        defineComponent('kebab-html-p', class extends Component {
            constructor(p) { super(p); this.state = { v: 'true' }; }
            template() { return html`<kebab-html-kid contenteditable="${this.state.v}"></kebab-html-kid>`; }
        });
        const box = document.createElement('div');
        box.innerHTML = '<kebab-html-kid contenteditable="true" tabindex="0" onclick="void 0"></kebab-html-kid><kebab-html-p></kebab-html-p>';
        document.body.append(box); await new Promise(r => setTimeout(r, 30));
        const [el, p] = box.children, { contentEditable, tabIndex, onClick } = el.props;
        const got = [contentEditable, tabIndex, onClick, p.querySelector('kebab-html-kid').props.contentEditable];
        p.state.v = 'false'; await new Promise(r => setTimeout(r, 30));
        got.push(p.querySelector('kebab-html-kid').props.contentEditable);
        box.remove();
        assert.deepEqual(got, ['dflt', -1, null, 'dflt', 'dflt']);
    });

    it('with both present, the kebab form wins', () => {
        defineComponent('kebab-priority-test', {
            props: {
                fromUnit: 'gallons'
            },
            template() {
                return html`<div>${this.props.fromUnit}</div>`;
            }
        });

        const container = document.createElement('div');
        container.innerHTML = '<kebab-priority-test from-unit="liters" fromunit="pints"></kebab-priority-test>';
        document.body.appendChild(container);

        assert.equal(container.firstElementChild.props.fromUnit, 'liters',
            'Kebab-case form should take priority');

        document.body.removeChild(container);
    });

    it('reacts to setAttribute with kebab-case name after mount', (done) => {
        const changes = [];
        defineComponent('kebab-dynamic-test', {
            props: {
                initialFahrenheit: '68'
            },
            propsChanged(prop, newValue, oldValue) {
                changes.push({ prop, newValue, oldValue });
            },
            template() {
                return html`<div id="temp">${this.props.initialFahrenheit}</div>`;
            }
        });

        const el = document.createElement('kebab-dynamic-test');
        document.body.appendChild(el);

        setTimeout(() => {
            el.setAttribute('initial-fahrenheit', '72');

            setTimeout(() => {
                assert.equal(el.props.initialFahrenheit, '72', 'Prop should update from kebab setAttribute');
                const change = changes.find(c => c.prop === 'initialFahrenheit');
                assert.ok(change, 'propsChanged should fire with the camelCase prop name');
                assert.equal(change.newValue, '72', 'propsChanged should receive new value');
                assert.ok(el.querySelector('#temp').textContent.includes('72'), 'Should re-render');

                document.body.removeChild(el);
                done();
            }, 100);
        }, 100);
    });

    it('mirrors string property sets to the kebab-case attribute', () => {
        defineComponent('kebab-mirror-test', {
            props: {
                fromUnit: 'gallons'
            },
            template() {
                return html`<div>${this.props.fromUnit}</div>`;
            }
        });

        const el = document.createElement('kebab-mirror-test');
        document.body.appendChild(el);

        el.fromUnit = 'quarts';
        assert.equal(el.getAttribute('from-unit'), 'quarts', 'Should mirror to kebab-case attribute');
        assert.ok(!el.hasAttribute('fromunit'), 'Should not write the smushed-lowercase form');

        document.body.removeChild(el);
    });

    it('a property write mirrors to the kebab form and leaves other attributes alone', () => {
        defineComponent('kebab-cleanup-test', {
            props: {
                fromUnit: 'gallons'
            },
            template() {
                return html`<div>${this.props.fromUnit}</div>`;
            }
        });

        const container = document.createElement('div');
        container.innerHTML = '<kebab-cleanup-test fromunit="pints"></kebab-cleanup-test>';
        document.body.appendChild(container);
        const el = container.firstElementChild;

        el.fromUnit = 'liters';
        assert.equal(el.getAttribute('from-unit'), 'liters', 'Should write kebab form');
        assert.equal(el.getAttribute('fromunit'), 'pints', 'the lowercase form is read, never written');

        // Non-string values remove the attribute entirely
        el.fromUnit = ['a', 'b'];
        assert.ok(!el.hasAttribute('from-unit'), 'Non-string set should remove kebab attribute');

        document.body.removeChild(container);
    });

    it('a template takes camelCase or kebab-case, and the lowercase spelling as text', () => {
        defineComponent('kebab-tpl-kid', class extends Component { static props = { fromUnit: 'dflt' }; template() { return html`<i></i>`; } });
        const got = {};
        for (const [k, tpl] of [['camel', () => html`<kebab-tpl-kid fromUnit="${'a'}"></kebab-tpl-kid>`], ['kebab', () => html`<kebab-tpl-kid from-unit="${'b'}"></kebab-tpl-kid>`], ['lower', () => html`<kebab-tpl-kid fromunit="${'c'}"></kebab-tpl-kid>`]]) {
            const tag = 'kebab-tpl-' + k; defineComponent(tag, class extends Component { template() { return tpl(); } });
            const el = document.createElement(tag); document.body.append(el); flushSync(() => {});
            got[k] = el.querySelector('kebab-tpl-kid').props.fromUnit; el.remove();
        }
        assert.deepEqual(got, { camel: 'a', kebab: 'b', lower: 'c' });
    });

    it('a prop declared with a built-in name is an ordinary prop: a JS write mirrors to its kebab attribute only', async () => {
        defineComponent('kebab-builtin', class extends Component { static props = { contentEditable: 'false' }; template() { return html`<i></i>`; } });
        const el = document.createElement('kebab-builtin'); document.body.append(el); await new Promise(r => setTimeout(r, 30));
        el.setAttribute('contenteditable', 'true');
        el.contentEditable = 'plaintext-only'; await new Promise(r => setTimeout(r, 30));
        const got = { prop: el.props.contentEditable, mirror: el.getAttribute('content-editable'), builtin: el.getAttribute('contenteditable') };
        el.remove();
        assert.deepEqual(got, { prop: 'plaintext-only', mirror: 'plaintext-only', builtin: 'true' });
    });

    it('lowercase prop names behave exactly as before', (done) => {
        defineComponent('kebab-lowercase-test', {
            props: {
                label: 'default',
                totalrecords: '0'
            },
            template() {
                return html`<div id="out">${this.props.label}:${this.props.totalrecords}</div>`;
            }
        });

        const container = document.createElement('div');
        container.innerHTML = '<kebab-lowercase-test label="hi" totalrecords="100"></kebab-lowercase-test>';
        document.body.appendChild(container);
        const el = container.firstElementChild;

        assert.equal(el.props.label, 'hi', 'Lowercase attribute hydrates');
        assert.equal(el.props.totalrecords, '100', 'Smushed-by-convention prop hydrates');

        setTimeout(() => {
            el.setAttribute('label', 'updated');
            setTimeout(() => {
                assert.equal(el.props.label, 'updated', 'Lowercase setAttribute still reactive');
                el.label = 'via-prop';
                assert.equal(el.getAttribute('label'), 'via-prop', 'Lowercase mirror unchanged');
                document.body.removeChild(container);
                done();
            }, 100);
        }, 100);
    });

    it('works for kebab-case attributes on custom elements inside templates', (done) => {
        defineComponent('kebab-inner-test', {
            props: {
                displayLabel: 'none'
            },
            template() {
                return html`<span id="inner">${this.props.displayLabel}</span>`;
            }
        });

        defineComponent('kebab-outer-test', {
            template() {
                return html`<kebab-inner-test display-label="from-template"></kebab-inner-test>`;
            }
        });

        const el = document.createElement('kebab-outer-test');
        document.body.appendChild(el);

        setTimeout(() => {
            const inner = el.querySelector('kebab-inner-test');
            assert.ok(inner, 'Inner component should render');
            assert.equal(inner.props.displayLabel, 'from-template',
                'Kebab attribute in a template should hydrate the camelCase prop');

            document.body.removeChild(el);
            done();
        }, 100);
    });
});
