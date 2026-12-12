// --wrapped-only: the first two are transformed and lose the wrapper, the third is not touched.
export const a = { template: eval(opt(function() { return html`<p>${this.state.a}</p>`; })) };
export const b = { template: eval(opt(() => html`<p>${this.state.b}</p>`)) };
export const c = { template() { return html`<p>${this.state.c}</p>`; } };
