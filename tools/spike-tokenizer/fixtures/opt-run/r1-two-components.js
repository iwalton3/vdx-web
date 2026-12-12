// Astra round 1. Run before and after the optimizer: the printed value must not change.
const html = (s, ...v) => v.join('|'); html.contain = (f) => f();
// the second component's own `label` is not the first one's state path
const a = { state: { q: 1 }, template() { const label = this.state.q; return html`<p>${label}</p>`; } };
const b = { props: { title: 't' }, state: { q: 9 }, template() { let label = this.props.title; label = label + '!'; return html`<b>${label}</b>`; } };
console.log(JSON.stringify([a.template(), b.template()]));
