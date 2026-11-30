/**
 * on-click-outside-stop (plan 2026-11-29-v1x-path, E2 D-F9): the parser turns it into
 * 'click-outside' + the stop modifier, so the renderer's 'click-outside' branch carries it.
 */
import { describe, assert } from './test-runner.js';
import { defineComponent, Component, html } from '../../lib/framework.js';

const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));

describe('E2: on-click-outside-stop', function (it) {
    it('fires on an outside click only, and stops that click', async () => {
        let fired = 0, reached = 0;
        defineComponent('cos-host', class extends Component {
            template() { return html`<div class="in" on-click-outside-stop="${() => { fired++; }}">inside</div>`; }
        });
        const el = document.createElement('cos-host');
        const outside = document.createElement('button');
        outside.addEventListener('click', () => { reached++; });
        document.body.append(el, outside);
        await frame(); await frame();   // the outside listener is armed a frame later
        el.querySelector('.in').click();
        const afterInside = fired;
        outside.click();
        const got = [afterInside, fired, reached];
        el.remove(); outside.remove();
        assert.deepEqual(got, [0, 1, 0], '[fired after an inside click, after an outside click, the outside click reached its target]');
    });
});
