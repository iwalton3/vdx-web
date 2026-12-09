// Upgrading 8 / templates.md: "two propsChanged calls ... 1.2 called neither". Vary what the page writes.
import { describe } from '/tests/framework/test-runner.js';
import { defineComponent, Component, html } from '/lib/framework.js';
import { out, frame } from '/probes/rec.js';
let log = [];
class C extends Component {
    static props = { value: 0 };
    propsChanged(k, n, o) { log.push(`pc ${o}->${n}`); }
    send(v) { this.emitChange(null, v); }
    template() { return html`<b>${this.props.value}</b>`; }
}
defineComponent('n01-c', C);
let mode = 'accept';
class P extends Component {
    constructor() { super(); this.state = { v: 5 }; }
    onChange(e) {
        const sent = e.detail.value;
        if (mode === 'refuse') this.state.v = 5;            // back to what it was
        else if (mode === 'other') this.state.v = sent + 100; // a third value (strip/normalize)
        else if (mode === 'same') this.state.v = sent;       // write the sent value again
    }
    template() { return html`<n01-c x-model="v" on-change="onChange"></n01-c>`; }
}
defineComponent('n01-p', P);
describe('n01', it => {
    it('x-model rewrite variants', async () => {
        const R = {};
        for (const m of ['accept', 'same', 'refuse', 'other']) {
            mode = m; log = [];
            const el = document.createElement('n01-p'); document.body.appendChild(el); await frame();
            log = [];
            el.querySelector('n01-c').send(7); await frame();
            R[m] = { calls: log.slice(), state: el.state.v, childProp: el.querySelector('n01-c').props.value, text: el.querySelector('b').textContent };
            el.remove();
        }
        out('xmodelVariants', R);
    });
});
