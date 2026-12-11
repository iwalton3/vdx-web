/**
 * Review round 2026-12-11 (F17): framework state lives on the element under `_` names. A prop or
 * class field with one of those names must not break props tracking silently.
 */
import { describe, assert } from './test-runner.js';
import { Component, defineComponent, html, flushSync } from '../../lib/framework.js';

class ReviewCounterProp extends Component {
    static props = { _propsBumps: 7 };
    template() { return html`<p>${this.props._propsBumps}</p>`; }
}
class ReviewCounterField extends Component {
    static props = { label: 'start' };
    _propsBumps = 0;
    get labelText() { return this.props.label; }
    template() { return html`<p>${this.labelText}</p>`; }
}
defineComponent('review-counter-prop', ReviewCounterProp);
defineComponent('review-counter-field', ReviewCounterField);

// Captures console.warn while fn runs; returns the warnings naming `key`
function warningsAbout(key, fn) {
    const seen = [];
    const original = console.warn;
    console.warn = (...args) => { seen.push(args.join(' ')); };
    try { fn(); } finally { console.warn = original; }
    return seen.filter(w => w.includes(`"${key}"`));
}

describe('props counter collisions', it => {
    it('mounts a component declaring a prop named _propsBumps', () => {
        const el = document.body.appendChild(document.createElement('review-counter-prop'));
        try {
            assert.equal(el.querySelector('p')?.textContent, '7');
        } finally {
            el.remove();
        }
    });
    it('invalidates a prop getter after an application field reset', () => {
        const el = document.body.appendChild(document.createElement('review-counter-field'));
        try {
            flushSync(() => { el.label = 'first'; });
            el._propsBumps = 0;
            flushSync(() => { el.label = 'second'; });
            assert.equal(el.querySelector('p').textContent, 'second');
        } finally {
            el.remove();
        }
    });

    it('defineComponent warns on a prop named after a framework internal (_isMounted)', () => {
        const warned = warningsAbout('_isMounted', () => {
            defineComponent('review-internal-prop', class extends Component {
                static props = { _isMounted: 1 };
                template() { return html`<p></p>`; }
            });
        });
        assert.equal(warned.length, 1, 'one warning naming the prop');
    });
    it('warns on a class field named after a framework internal (_hasRenderError)', () => {
        defineComponent('review-internal-field', class extends Component {
            _hasRenderError = false;
            template() { return html`<p></p>`; }
        });
        let el;
        const warned = warningsAbout('_hasRenderError', () => {
            el = document.body.appendChild(document.createElement('review-internal-field'));
        });
        el.remove();
        assert.equal(warned.length, 1, 'one warning naming the field');
    });
});
