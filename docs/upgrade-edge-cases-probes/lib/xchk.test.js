import { describe } from '/tests/framework/test-runner.js';
import { defineComponent, Component, html, nextRender } from '/lib/framework.js';
import { out, frame } from '/probes/rec.js';
class C extends Component {
    constructor() { super(); this.state = { c: false, q: 'old', m: false }; }
    template() { return html`<input id="c" type="checkbox" checked="${this.state.c}"><input id="q" value="${this.state.q}"><input id="m" type="checkbox" x-model="m">`; }
}
defineComponent('xc-p', C);
const until = async (f) => { let k = 0; while (!f() && k < 50) { await Promise.resolve(); k++; } return k; };
describe('xchk', it => {
    it('checked/value timing', async () => {
        const el = document.createElement('xc-p'); document.body.appendChild(el); await frame();
        const R = {};
        el.state.c = true; R.checkedSync = el.querySelector('#c').checked; R.checkedMicrotasks = await until(() => el.querySelector('#c').checked);
        el.state.m = true; R.xmCheckedSync = el.querySelector('#m').checked; R.xmMicrotasks = await until(() => el.querySelector('#m').checked);
        el.state.q = 'new'; R.valueSync = el.querySelector('#q').value; R.valueMicrotasks = await until(() => el.querySelector('#q').value === 'new');
        el.state.c = false; await nextRender(); R.checkedAfterNextRender = el.querySelector('#c').checked;
        out('xchk', R); el.remove();
    });
});
