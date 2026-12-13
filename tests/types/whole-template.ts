// What template() may return, and contain() as an export (docs/templates.md). Must compile:
//   tsc --noEmit --strict --target es2022 --lib es2022,dom,dom.iterable tests/types/whole-template.ts
import { Component, defineComponent, contain, each, memoEach, html, when } from '../../lib/framework.js';
export class A extends Component { template() { return contain(() => 'ok'); } }
export class B extends Component { template() { return 'ok'; } }
export class C extends Component { template() { return Math.random() ? html`ok` : null; } }
export class D extends Component { template() { return when(true, () => html`ok`); } }
export class E extends Component { template() { return each([1], (i) => html`${i}`, (i) => i); } }
export class F extends Component { template() { return memoEach([1], (i) => html`${i}`, (i) => i); } }
defineComponent('whole-options', { template() { return when(this.isConnected, 'text'); } });
// and still not anything at all
// @ts-expect-error an object is no template
export class G extends Component { template() { return { a: 1 }; } }
