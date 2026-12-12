// Astra round 2. The file already spells the optimizer's first marker name.
const html = (s, ...v) => v.join('|'); html.contain = (f) => f();
const c = { state: { a: 1, b: 2 }, template() { const a = this.state.a; const b = this.state.b; /* __vdxlocal0__ */ return html`${a},${b}`; } };
console.log(JSON.stringify(c.template()));
