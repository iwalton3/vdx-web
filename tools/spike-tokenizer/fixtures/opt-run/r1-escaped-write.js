// Astra round 1. Run before and after the optimizer: the printed value must not change.
const html = (s, ...v) => v.join('|'); html.contain = (f) => f();
const c = { state: { q: 1 }, template() { let label = this.state.q; \u006cabel = 2; return html`${label}`; } };
console.log(JSON.stringify([c.template(), c.state.q]));
