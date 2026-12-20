// cl-segmented options as normalize() reads them; cl-radio-button as its static props.
// Expected to compile with no error:
//   tsc --noEmit --strict --target es2022 --lib es2022,dom,dom.iterable tests/types/cl-options.ts
import '../../lib/componentlib.js';
const s = document.querySelector('cl-segmented')!;
s.options = [{ value: 'a' }, { value: 'b', label: 'B', icon: 'x' }, 'c', 3];
const r = document.querySelector('cl-radio-button')!;
r.modelvalue = 'x'; r.value = 'x';
// @ts-expect-error - cl-radio-button is one radio: it has no options
r.options = [];
export {};
