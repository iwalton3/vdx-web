import { describe } from '/tests/framework/test-runner.js';
import { defineComponent, Component, html } from '/lib/framework.js';
import '/ui/form/input-text.js';
import { out, frame } from '/probes/rec.js';

const num = v => { const n = Number(v); return Number.isNaN(n) ? v : String(n); };
class N extends Component {
    constructor() { super(); this.state = { a: '', b: '', c: '', d: '', q: 'old', log: [] }; }
    normA(e) { this.state.a = num(this.state.a); }                // native, on-input after x-model
    normB(e) { this.state.b = this.state.b.trim(); }
    normC(e) { this.state.c = num(e.detail.value); }              // cl-input-text, change per key
    template() { return html`
        <input id="a" x-model="a" on-input="normA">
        <input id="b" x-model="b" on-input="normB">
        <cl-input-text id="c" x-model="c" on-change="normC"></cl-input-text>
        <input id="q" value="${this.state.q}">
        <input id="r" x-model="q">`; }
}
defineComponent('xn-p', N);
const typeInto = async (input, text) => {
    const seen = [];
    for (const ch of text) { input.value += ch; input.dispatchEvent(new Event('input', { bubbles: true })); await frame(); seen.push(input.value); }
    return seen;
};
describe('xnorm', it => {
    it('normalize under x-model', async () => {
        const el = document.createElement('xn-p'); document.body.appendChild(el); await frame();
        const R = {};
        R.nativeNumber = await typeInto(el.querySelector('#a'), '1.5'); R.stateA = el.state.a;
        R.nativeTrim = await typeInto(el.querySelector('#b'), 'a b'); R.stateB = el.state.b;
        const inner = el.querySelector('#c input');
        R.clNumber = await typeInto(inner, '1.5'); R.stateC = el.state.c;
        // read-after-write (#2)
        el.state.q = 'new';
        R.valueBindSync = el.querySelector('#q').value; R.xmodelSync = el.querySelector('#r').value;
        let k = 0; while (el.querySelector('#q').value !== 'new' && k < 50) { await Promise.resolve(); k++; } R.microtasksUntilNew = k;
        el.state.q = 'n2'; const { nextRender } = await import('/lib/framework.js'); await nextRender(); R.afterNextRender = el.querySelector('#q').value;
        await frame(); R.valueBindFrame = el.querySelector('#q').value; R.xmodelFrame = el.querySelector('#r').value;
        out('xnorm', R); el.remove();
    });
});
