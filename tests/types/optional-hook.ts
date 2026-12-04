// D-TYPES (review r6): an intermediate base may re-declare a lifecycle hook as optional,
// as on 1.2. Must compile:
//   tsc --noEmit --strict --target es2022 --lib es2022,dom,dom.iterable tests/types/optional-hook.ts
import { Component, html } from '../../lib/framework.js';
class B extends Component { mounted?(): void; template() { return html`<b></b>`; } }
export class C extends B { mounted() { this.dataset.m = '1'; } }
