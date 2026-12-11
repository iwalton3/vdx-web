/**
 * The runner refuses an assert made while the framework holds work after a yield
 * (test-runner.js workHeld): such an assert reads stale DOM.
 */
import { describe, assert, workHeld } from './test-runner.js';
import { Component, defineComponent, html, flushSync, nextRender } from '../../lib/framework.js';

class RgCounter extends Component {
    static props = { n: 0 };
    template() { return html`<p>${this.props.n}</p>`; }
}
defineComponent('rg-counter', RgCounter);

describe('Test runner: asserts while work is held', function (it) {
    it('an assert after 1,200 flushSync() writes in one task throws; after a task it reads current DOM', async () => {
        const warn = console.warn; console.warn = () => {};   // the yield's own warning
        const el = document.createElement('rg-counter');
        document.body.appendChild(el);
        let refused = null;
        try {
            for (let i = 1; i <= 1200; i++) flushSync(() => { el.n = i; });
            try { assert.ok(true); } catch (e) { refused = e.message; }
        } finally { console.warn = warn; }
        await nextRender();
        assert.ok(refused && refused.includes('holding work'), 'refused while held, got: ' + refused);
        assert.ok(!workHeld(), 'nothing held after nextRender()');
        assert.equal(el.querySelector('p').textContent, '1200');
        el.remove();
    });
});
