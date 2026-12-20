// Tearing probe: the 1.3 known limit "a page heavy enough to yield can tear what the user types".
// A one-way field (value="${text}" + on-input writing text back) whose text is also bound into
// many components. ?variant=base|f (the cells read a debounced() copy)  &cells=3000 &spans=30 &lib=  &upper=1 (the handler uppercases)
// &depth=N: N nested levels, each with cells/N cells, the field a wrapper at the bottom. A level is
// a pass of the effect flush, and the yield's clock starts at the 20th pass (loop-breaker.js CLOCK)
const P = new URLSearchParams(location.search);
const variant = P.get('variant') || 'base';
const CELLS = Number(P.get('cells') || 3000), SPANS = Number(P.get('spans') || 30);
const upper = P.get('upper') === '1', depth = Number(P.get('depth') || 0);
const lib = P.get('lib') || '../../lib/';
const { defineComponent, html, Component, each } = await import(lib + 'framework.js');
const { debounced } = await import(lib + 'utils.js');

const T = window.T = { samples: [], inputs: [], vdx: [] };
const ow = console.warn, oe = console.error;
console.warn = (...a) => { if (String(a[0]).startsWith('[VDX]')) T.vdx.push(String(a[0]).slice(0, 90)); ow(...a); };
console.error = (...a) => { if (String(a[0]).startsWith('[VDX]')) T.vdx.push(String(a[0]).slice(0, 90)); oe(...a); };

const idx = Array.from({ length: CELLS }, (_, i) => i), sp = Array.from({ length: SPANS }, (_, i) => i);
defineComponent('tear-cell', class extends Component {
    static props = { v: '' };
    template() { return html`<div>${each(sp, () => html`<span>${this.props.v}</span>`)}</div>`; }
});
// a 1.2-style wrapper: shows its prop, reports typing; and a section that puts it one pass later
defineComponent('tear-field', class extends Component {
    static props = { value: '' };
    onInput(e) { e.stopPropagation(); this.dispatchEvent(new CustomEvent('typed', { bubbles: true, detail: e.target.value })); }
    template() { return html`<input id="f" value="${this.props.value}" on-input="onInput">`; }
});
const per = depth ? Array.from({ length: Math.ceil(CELLS / depth) }, (_, i) => i) : [];
defineComponent('tear-level', class extends Component {
    static props = { value: '', v: '', n: 0 };
    template() {
        return html`<div style="height:4px;overflow:hidden">${each(per, () => html`<tear-cell v="${this.props.v}"></tear-cell>`)}</div>
            ${this.props.n > 1
                ? html`<tear-level n="${this.props.n - 1}" v="${this.props.v}" value="${this.props.value}"></tear-level>`
                : html`<tear-field value="${this.props.value}"></tear-field>`}`;
    }
});
defineComponent('tear-app', class extends Component {
    constructor(p) { super(p); this.state = variant === 'f' ? { text: '', late: debounced(() => this.state.text) } : { text: '' }; }
    onInput(e) { this.state.text = upper ? e.target.value.toUpperCase() : e.target.value; }
    onTyped(e) { T.inputs.push(e.detail); this.state.text = upper ? e.detail.toUpperCase() : e.detail; }
    template() {
        const v = variant === 'f' ? this.state.late : this.state.text;
        return depth
            ? html`<tear-level n="${depth}" v="${v}" value="${this.state.text}" on-typed="onTyped"></tear-level>`
            : html`<input id="f" value="${this.state.text}" on-input="onInput">
            <div style="height:200px;overflow:hidden">${each(idx, () => html`<tear-cell v="${v}"></tear-cell>`)}</div>`;
    }
});
document.body.appendChild(document.createElement('tear-app'));

// what the field shows, each time it can be seen: after every input event and every frame
const f = () => document.getElementById('f');
if (!depth) window.addEventListener('input', (e) => { T.inputs.push(e.target.value); }, true);
(function sample() { const el = f(); if (el) { const v = el.value; if (T.samples[T.samples.length - 1] !== v) T.samples.push(v); } requestAnimationFrame(sample); })();
window.ready = true;
