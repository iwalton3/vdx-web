// D-TYPES (review r6), the other direction, pinned on purpose: the hooks are optional, so under
// --strict a bare super.mounted() is TS2722 - write super.mounted?.(). Expected to FAIL with
// TS2722 on each call and nothing else (the owner's pick, as on 1.2; not a regression):
//   tsc --noEmit --strict --target es2022 --lib es2022,dom,dom.iterable tests/types/super-hook.ts
import { Component, html } from '../../lib/framework.js';
export class A extends Component {
    mounted() { super.mounted(); }
    propsChanged(p: string, n: unknown, o: unknown) { super.propsChanged(p, n, o); }
    template() { return html`<b></b>`; }
}
declare const a: A; a.afterRender(); a.unmounted();
