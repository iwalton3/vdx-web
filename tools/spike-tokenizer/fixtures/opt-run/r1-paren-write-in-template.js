// Astra round 1. Run before and after the optimizer: the printed value must not change.
const html = (s, ...v) => v.join('|'); html.contain = html.live = (f) => f();
const c = { state: { q: 1 }, template() { let label = this.state.q; return html`${((label) = 2, this.state.q)}`; } };
console.log(JSON.stringify([c.template(), c.state.q]));
