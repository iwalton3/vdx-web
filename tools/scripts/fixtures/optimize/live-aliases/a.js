// A member read through a captured store is a tracked read of its slot, in every class of the file.
import { Component, html, defineComponent } from '../../../../../lib/framework.js';
class One extends Component { template() { const cart = this.stores.cart; return html`<p>${cart.count}</p>`; } }
class Two extends Component { template() { const basket = this.stores.basket; return html`<p>${basket.count}</p>`; } }
defineComponent('x-alias-one', One); defineComponent('x-alias-two', Two);
