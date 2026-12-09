// Upgrading 2 / api-reference: setForceMoveFallback "read at each move, so call it before the first
// reorder"; "does not change your own el.moveBefore()". Run on a browser with moveBefore.
import { describe } from '/tests/framework/test-runner.js';
import * as F from '/lib/framework.js';
const { defineComponent, Component, html, each } = F;
import { out, frame } from '/probes/rec.js';
const log = [];
class Row extends Component { static props = { k: '' };
    mounted() { log.push('m ' + this.props.k); } unmounted() { log.push('u ' + this.props.k); }
    template() { return html`<input data-k="${this.props.k}">`; } }
defineComponent('n05-row', Row);
class L extends Component { constructor() { super(); this.state = { rows: ['a', 'b', 'c'] }; }
    template() { return html`<div>${each(this.state.rows, r => html`<n05-row k="${r}"></n05-row>`, r => r)}</div>`; } }
defineComponent('n05-list', L);
describe('n05', it => {
    it('flag toggled between reorders', async () => {
        const R = { exported: typeof F.setForceMoveFallback, hasMoveBefore: typeof Element.prototype.moveBefore === 'function' };
        const el = document.createElement('n05-list'); document.body.appendChild(el); await frame();
        log.length = 0; el.state.rows = ['c', 'a', 'b']; await frame(); R.unforced = log.slice();
        F.setForceMoveFallback?.(true); R.usesForced = F.usesMoveBefore?.();
        log.length = 0; el.querySelector('[data-k="b"]').focus(); el.state.rows = ['b', 'c', 'a']; await frame(); R.forcedAfterFirst = log.slice();
        R.focusForcedHostless = document.activeElement.tagName;
        // own moveBefore while forced
        log.length = 0; const box = el.querySelector('div'); const row = box.lastElementChild;
        try { box.moveBefore(row, box.firstElementChild); R.ownMoveBefore = log.slice(); } catch (e) { R.ownMoveBefore = 'threw ' + e.message; }
        F.setForceMoveFallback?.(false);
        el.remove(); out('mflag', R);
    });
});
