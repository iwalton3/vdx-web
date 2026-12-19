/**
 * Review round 2026-12-11 (F17): framework state lives on the element under `_` names. A prop or
 * class field with one of those names must not break props tracking silently. The warning for one is
 * the build's lint (tools/optimize.js c2-internal-name), checked in tools/scripts/test-optimize.mjs.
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

});
