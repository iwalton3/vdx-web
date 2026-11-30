/**
 * The debug prop-set hook formats any value without throwing (plan 2026-11-29-v1x-path, D6; F34).
 */
import { describe, assert } from './test-runner.js';
import { defineComponent, Component, html } from '../../lib/framework.js';
import { setDebugComponentHooks } from '../../lib/core/component.js';

describe('D6: debug formatter', function (it) {
    it('__DEBUG_COMPONENTS: setting a BigInt or a cyclic prop does not throw', async () => {
        defineComponent('d6-fmt', class extends Component { static props = { v: null }; template() { return html`<i></i>`; } });
        const el = document.createElement('d6-fmt');
        document.body.appendChild(el);
        const log = console.log; console.log = () => {};
        window.__DEBUG_COMPONENTS = true;
        let err = null;
        try {
            await import('../../lib/debug-enable.js?d6');
            const cyc = { a: 1 }; cyc.self = cyc;
            el.v = 10n;
            el.v = cyc;
        } catch (e) { err = e.message; }
        finally {
            console.log = log; delete window.__DEBUG_COMPONENTS;
            setDebugComponentHooks({ propSet: null });
            el.remove();
        }
        assert.equal(err, null, 'no throw');
    });
});
