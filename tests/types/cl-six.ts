// componentlib.d.ts types the six cl-* tags it lacked, props and reset() (f3-sweep D2, Q1).
// Expected to compile with no error:
//   tsc --noEmit --strict --target es2022 --lib es2022,dom,dom.iterable tests/types/cl-six.ts
import type { ClOtpProps } from '../../lib/componentlib.js';
const p: ClOtpProps = { length: 4 };
const o = document.querySelector('cl-otp')!; o.length = 4; o.reset('value');
const r = document.querySelector('cl-rating')!; r.max = 10; r.reset();
const s = document.querySelector('cl-segmented')!; s.options = []; s.reset();
const e = document.querySelector('cl-code-editor')!; e.tabSize = 2; e.reset();
const i = document.querySelector('cl-inplace')!; i.emptyText = '-'; i.reset();
const c = document.querySelector('cl-code-runner')!; c.allowAddFiles = true; c.reset('files');
// @ts-expect-error - not a cl-otp prop
document.querySelector('cl-otp')!.nosuchprop = 1;
export {};
