import { describe } from '/tests/framework/test-runner.js';
import { defineComponent, Component, html } from '/lib/framework.js';
import { out, frame } from '/probes/rec.js';
const L = [];
class U extends Component { static props = { x: 'dflt' }; propsChanged(k, n, o) { L.push(`pc ${k} ${JSON.stringify(o)}->${JSON.stringify(n)}`); } template() { return html`<i>${String(this.props.x)}</i>`; } }
defineComponent('p08-u', U);
class P extends Component { constructor() { super(); this.state = { x: 'a' }; } template() { return html`<p08-u x="${this.state.x}"></p08-u>`; } }
defineComponent('p08-p', P);
class R extends Component { constructor() { super(); this.state = { r: 150, max: 100 }; }
    template() { return html`<input id="vfirst" type="range" value="${this.state.r}" max="${this.state.max}"><input id="mfirst" type="range" max="${this.state.max}" value="${this.state.r}">`; } }
defineComponent('p08-r', R);
describe('p08 changelog claims', function (it) {
    it('undefined/false to a prop', async () => {
        const el = document.createElement('p08-p'); document.body.appendChild(el); await frame();
        const c = el.querySelector('p08-u');
        el.state.x = undefined; await frame(); L.push('after undefined: props.x=' + JSON.stringify(c.props.x) + ' attr=' + c.getAttribute('x'));
        el.state.x = 'b'; await frame();
        el.state.x = false; await frame(); L.push('after false: props.x=' + JSON.stringify(c.props.x) + ' attr=' + c.getAttribute('x'));
        out('undefinedProp', L); el.remove();
    });
    it('range raise max, by attribute order', async () => {
        const el = document.createElement('p08-r'); document.body.appendChild(el); await frame();
        const a = el.querySelector('#vfirst'), b = el.querySelector('#mfirst');
        const res = ['mount: vfirst=' + a.value + ' mfirst=' + b.value];
        el.state.max = 300; await frame(); res.push('max=300: vfirst=' + a.value + ' mfirst=' + b.value);
        el.state.r = 150; el.state.max = 301; await frame(); res.push('max=301: vfirst=' + a.value + ' mfirst=' + b.value);
        out('rangeOrder', res); el.remove();
    });
});
