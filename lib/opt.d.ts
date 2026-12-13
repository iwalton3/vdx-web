/**
 * VDX Template Optimizer - TypeScript Definitions
 *
 * Puts the `${}` of one template in `contain()` at runtime.
 */

/**
 * Transform a template function so that its `${}` are in a `contain()` each:
 * state a slot reads directly no longer re-runs the template. Use with `eval()`.
 * What it leaves as written, and its limits: docs/templates.md, opt().
 *
 * **CSP Note:** Requires `'unsafe-eval'` in Content Security Policy.
 * For strict CSP environments, use manual `contain()` calls.
 *
 * @param templateFn - Template function that returns `html\`...\``
 * @returns String of transformed function source code (requires eval())
 *
 * @example
 * import { defineComponent, html } from './lib/framework.js';
 * import { opt } from './lib/opt.js';
 *
 * defineComponent('my-counter', {
 *     data() {
 *         return { count: 0, name: 'Counter' };
 *     },
 *
 *     // Wrap template function in eval(opt(...))
 *     template: eval(opt(function() {
 *         return html`
 *             <div>
 *                 <h1>${this.state.name}</h1>
 *                 <p>Count: ${this.state.count}</p>
 *                 <button on-click="${() => this.state.count++}">+</button>
 *             </div>
 *         `;
 *     }))
 * });
 */
/** @deprecated Use contain(), or split the template into components. Kept for all of 1.x. */
export function opt(templateFn: () => ReturnType<typeof import('./framework.js').html>): string;
