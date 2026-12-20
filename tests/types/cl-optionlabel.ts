// cl-dropdown/cl-multiselect: options of any object shape type-check when optionlabel/optionvalue name their fields.
//   tsc --noEmit --strict --target es2022 --lib es2022,dom,dom.iterable tests/types/cl-optionlabel.ts
import '../../lib/componentlib.js';
interface Country { name: string; code: string }
const countries: Country[] = [{ name: 'France', code: 'FR' }];
const d = document.querySelector('cl-dropdown')!;
d.optionlabel = 'name'; d.optionvalue = 'code'; d.options = countries;
const m = document.querySelector('cl-multiselect')!;
m.options = [{ name: 'a', id: 1 }]; m.options = ['x', { label: 'L', value: 1 }];
export {};
