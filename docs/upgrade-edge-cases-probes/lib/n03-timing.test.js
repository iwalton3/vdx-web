// Upgrading 10: "1.2 wrote a native value/checked at the render, one microtask after the state
// write; 1.3 ... one microtask later". Beyond xchk's same-component value=/checked=: text x-model,
// and a native value= inside a child component fed from the parent's state.
import { describe } from '/tests/framework/test-runner.js';
import { defineComponent, Component, html, nextRender } from '/lib/framework.js';
import { out, frame } from '/probes/rec.js';
class K extends Component { static props = { v: '' }; template() { return html`<input class="k" value="${this.props.v}">`; } }
defineComponent('n03-k', K);
class P extends Component {
    constructor() { super(); this.state = { q: 'old', c: 'old' }; }
    template() { return html`<input id="xm" x-model="q"><n03-k v="${this.state.c}"></n03-k>`; }
}
defineComponent('n03-p', P);
const until = async (f) => { let k = 0; while (!f() && k < 50) { await Promise.resolve(); k++; } return k; };
describe('n03', it => {
    it('value timing variants', async () => {
        const el = document.createElement('n03-p'); document.body.appendChild(el); await frame();
        const R = {};
        el.state.q = 'new'; R.xmSync = el.querySelector('#xm').value; R.xmMicrotasks = await until(() => el.querySelector('#xm').value === 'new');
        el.state.c = 'new'; R.childSync = el.querySelector('.k').value; R.childMicrotasks = await until(() => el.querySelector('.k').value === 'new');
        if (R.childMicrotasks >= 50) { await frame(); R.childAfterFrame = el.querySelector('.k').value; }
        el.state.c = 'n2'; await nextRender(); R.childAfterNextRender = el.querySelector('.k').value;
        out('timing', R); el.remove();
    });
});
