/**
 * Tests for Error Boundary System
 */

import { describe, assert } from './test-runner.js';
import { defineComponent, html, Component, nextRender } from '../../lib/framework.js';

describe('Error Boundary System', function(it) {
    it('catches template errors and logs them', (done) => {
        const errors = [];
        const originalError = console.error;
        console.error = (...args) => errors.push(args.join(' '));

        defineComponent('test-error-template', {
            data() {
                return { shouldThrow: true };
            },
            template() {
                if (this.state.shouldThrow) {
                    throw new Error('Template error!');
                }
                return html`<div>OK</div>`;
            }
        });

        const el = document.createElement('test-error-template');
        document.body.appendChild(el);

        setTimeout(() => {
            // Should have logged the error
            const hasError = errors.some(e => e.includes('Render error') && e.includes('Template error'));
            assert.ok(hasError, 'Should log render error');

            // Component should have error flag
            assert.ok(el._hasRenderError, 'Should set _hasRenderError flag');

            console.error = originalError;
            document.body.removeChild(el);
            done();
        }, 100);
    });

    it('calls renderError handler when template throws', (done) => {
        let renderErrorCalled = false;
        let capturedError = null;

        defineComponent('test-render-error-handler', {
            data() {
                return { shouldThrow: true };
            },
            template() {
                if (this.state.shouldThrow) {
                    throw new Error('Expected error');
                }
                return html`<div>OK</div>`;
            },
            renderError(error) {
                renderErrorCalled = true;
                capturedError = error;
                return html`<div class="fallback">Error occurred</div>`;
            }
        });

        const el = document.createElement('test-render-error-handler');
        document.body.appendChild(el);

        setTimeout(() => {
            assert.ok(renderErrorCalled, 'Should call renderError');
            assert.ok(capturedError.message.includes('Expected error'), 'Should pass error to handler');

            // Should render fallback
            const fallback = el.querySelector('.fallback');
            assert.ok(fallback, 'Should render fallback template');
            assert.ok(fallback.textContent.includes('Error occurred'), 'Fallback should have content');

            document.body.removeChild(el);
            done();
        }, 100);
    });

    it('catches afterRender errors and logs them', (done) => {
        const errors = [];
        const originalError = console.error;
        console.error = (...args) => errors.push(args.join(' '));

        defineComponent('test-afterrender-error', {
            template() {
                return html`<div>Content</div>`;
            },
            afterRender() {
                throw new Error('afterRender failed!');
            }
        });

        const el = document.createElement('test-afterrender-error');
        document.body.appendChild(el);

        setTimeout(() => {
            const hasError = errors.some(e => e.includes('afterRender') && e.includes('afterRender failed'));
            assert.ok(hasError, 'Should log afterRender error');

            console.error = originalError;
            document.body.removeChild(el);
            done();
        }, 100);
    });

    it('continues rendering siblings when one component fails', (done) => {
        defineComponent('test-failing-sibling', {
            template() {
                throw new Error('I always fail');
            }
        });

        defineComponent('test-good-sibling', {
            template() {
                return html`<div class="good">I work fine</div>`;
            }
        });

        // Parent that contains both
        defineComponent('test-sibling-parent', {
            template() {
                return html`
                    <div>
                        <test-failing-sibling></test-failing-sibling>
                        <test-good-sibling></test-good-sibling>
                    </div>
                `;
            }
        });

        const el = document.createElement('test-sibling-parent');
        document.body.appendChild(el);

        setTimeout(() => {
            // Good sibling should still render
            const good = el.querySelector('.good');
            assert.ok(good, 'Good sibling should render despite failing sibling');
            assert.ok(good.textContent.includes('I work fine'), 'Good sibling should have content');

            document.body.removeChild(el);
            done();
        }, 150);
    });

    it('recovers from error when state changes', (done) => {
        defineComponent('test-error-recovery', {
            data() {
                return { shouldThrow: true };
            },
            template() {
                if (this.state.shouldThrow) {
                    throw new Error('Intentional error');
                }
                return html`<div class="recovered">Recovered!</div>`;
            }
        });

        const el = document.createElement('test-error-recovery');
        document.body.appendChild(el);

        setTimeout(() => {
            assert.ok(el._hasRenderError, 'Should have error initially');

            // Fix the error condition
            el.state.shouldThrow = false;

            setTimeout(() => {
                assert.ok(!el._hasRenderError, 'Should clear error flag on successful render');
                const recovered = el.querySelector('.recovered');
                assert.ok(recovered, 'Should render recovered content');

                document.body.removeChild(el);
                done();
            }, 100);
        }, 100);
    });
});

describe('Error Boundary System: every error is logged', function(it) {
    for (const fallback of [false, true]) it(`a later error of the same template() too, renderError() ${fallback}`, async () => {
        const tag = 'test-eb-every-' + fallback;
        class X extends Component {
            constructor(p) { super(p); this.state = { n: 0 }; }
            template() { if (this.state.n) { thrown.push('E' + this.state.n); throw new Error('E' + this.state.n); } return html`ok`; }
        }
        const thrown = [];
        let asked = 0;
        if (fallback) X.prototype.renderError = () => { asked++; return html`fb`; };
        defineComponent(tag, X);
        const logs = [], oe = console.error;
        console.error = (...a) => logs.push(a[a.length - 1].message);
        const el = document.body.appendChild(document.createElement(tag)), seen = [];
        try {
            for (const n of [1, 2, 0, 3]) { await nextRender(); el.state.n = n; await nextRender(); seen.push(el.textContent); }
        } finally { console.error = oe; el.remove(); }
        assert.deepEqual(logs, thrown);
        // with its fallback up, template() is not run again by a state write
        assert.deepEqual(thrown, fallback ? ['E1'] : ['E1', 'E2', 'E3']);
        // only the log: what is shown, and renderError()'s one call, are as they were
        assert.deepEqual([seen, asked], [Array(4).fill(fallback ? 'fb' : 'ok'), fallback ? 1 : 0]);
    });
});

// The render-error retry by a prop write (component-props.js settleProps -> scheduleRender): no
// other row covers it
describe('Error Boundary System: retry by a prop write', function(it) {
    const settle = async () => { for (let i = 0; i < 4; i++) { await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); } };
    it('a template that throws recovers when its parent writes a prop', async () => {
        defineComponent('test-eb-propretry', class extends Component {
            static props = { ok: false };
            template() { if (!this.props.ok) throw new Error('not yet'); return html`<i class="ok">ok</i>`; }
            renderError() { return html`<i class="fb">fb</i>`; }
        });
        defineComponent('test-eb-propretry-p', class extends Component {
            constructor(p) { super(p); this.state = { ok: false }; }
            template() { return html`<test-eb-propretry ok="${this.state.ok}"></test-eb-propretry>`; }
        });
        const oe = console.error; console.error = () => {};
        const p = document.createElement('test-eb-propretry-p'); document.body.appendChild(p); await settle();
        const c = p.querySelector('test-eb-propretry'), before = !!c.querySelector('.fb');
        p.state.ok = true; await settle();
        const after = { ok: !!c.querySelector('.ok'), fb: !!c.querySelector('.fb'), flag: c._hasRenderError };
        console.error = oe; p.remove();
        assert.deepEqual({ before, ...after }, { before: true, ok: true, fb: false, flag: false });
    });
});
