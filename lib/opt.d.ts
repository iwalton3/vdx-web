/**
 * VDX Template Optimizer - TypeScript Definitions
 *
 * Isolates the slots of one template at runtime.
 */

/**
 * Transform a template function so that each reactive `${}` is evaluated by its
 * own slot: state a slot reads directly no longer re-runs the template. Use with
 * `eval()`. State read in the template body still re-runs the template.
 *
 * **Expressions that are left alone:**
 * - Event handlers: `on-click="${this.inc}"`
 * - Arrow functions: `${() => handler}`
 * - Already contained: `${contain(() => ...)}`
 * - Control flow: `${when(...)}`, `${each(...)}`, `${memoEach(...)}`
 * - Raw content: `${raw(...)}`
 * - Slots/children: `${this.props.children}`, `${this.props.slots.xxx}`
 *
 * **CSP Note:** Requires `'unsafe-eval'` in Content Security Policy.
 * For strict CSP environments, use manual `contain()` calls or the
 * build-time optimizer (`optimize.js`).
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
/** @deprecated Use the build-time optimizer (tools/optimize.js) or contain(). Kept for all of 1.x. */
export function opt(templateFn: () => ReturnType<typeof import('./framework.js').html>): string;
