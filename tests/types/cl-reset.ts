// componentlib.d.ts types reset(name?) and state on the cl-* components that have them (f3-sweep D2).
// Expected to compile with no error:
//   tsc --noEmit --strict --target es2022 --lib es2022,dom,dom.iterable tests/types/cl-reset.ts
import '../../lib/componentlib.js';
const t = document.querySelector('cl-input-text')!;
t.reset('value'); t.reset();
const v: unknown = t.state.value;
document.querySelector('cl-stepper')!.reset('activeIndex');
// @ts-expect-error - cl-button has no reset()
document.querySelector('cl-button')!.reset();
export {};
