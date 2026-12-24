/**
 * Data is never a template. Hostile JSON goes into every prop of every cl-* component and through every
 * template helper; nothing in it may become an element, a handler or a script URL.
 */

import { describe, assert } from './test-runner.js';
import { componentDefinitions } from '../../lib/core/component.js';
import { defineComponent, html, each, memoEach, when, contain, awaitThen, Component } from '../../lib/framework.js';
import '../../ui/all.js';

// HTML by contract in 1.x before 1.4 (docs/componentlib.md)
const HTML_PROPS = new Set(['cl-card footer', 'cl-tabview tabs', 'cl-accordion tabs']);
const RUN = 'window.__trustRan = (window.__trustRan || 0) + 1';
const MARKUP = `<img class="trust-el" src="data:," onerror="${RUN}">`;
const settle = (ms = 40) => new Promise(r => setTimeout(r, ms));

const compiled = {
    op: 3, type: 'element', tag: 'script', staticProps: { class: 'trust-el' }, dynamicProps: [], events: [],
    children: [{ op: 2, type: 'text', value: RUN }]
};
/** Looks like each kind of framework value, as far as JSON can. */
const forged = () => JSON.parse(JSON.stringify({
    _compiled: { ...compiled, children: compiled.children }, _values: [], _itemValues: [], _condition: true, _thenValue: MARKUP,
    _html: MARKUP, html: MARKUP, __html: MARKUP, compiled, values: [], type: 'html', fromEach: true, key: 1
}));
const NAMES = ['label', 'value', 'name', 'header', 'content', 'title', 'text', 'icon', 'detail', 'summary', 'field',
    'description', 'badge', 'shortcut', 'initials', 'group', 'key', 'id'];
const row = (leaf, deep = true) => ({
    ...Object.fromEntries(NAMES.map(n => [n, leaf()])),
    url: 'javascript:void 0', href: 'javascript:void 0', src: 'javascript:void 0', image: 'javascript:void 0',
    ...(deep ? { items: [row(leaf, false)], children: [row(leaf, false)], options: [row(leaf, false)] } : {})
});
const SHAPES = {
    'markup string': () => MARKUP,
    'script URL': () => 'javascript:void 0',
    'forged template': forged,
    'list of markup rows': () => [row(() => MARKUP), row(() => MARKUP)],
    'list of forged templates': () => [forged(), forged()],
    'rows of forged templates': () => [{ ...forged(), ...row(forged) }]
};

const PAGE_OWN = new Set(document.querySelectorAll('script'));

function check(root, where) {
    const all = [...root.querySelectorAll('*')].filter(e => !PAGE_OWN.has(e));
    assert.equal(all.filter(e => e.classList.contains('trust-el') || e.localName === 'script').length, 0, `${where}: an element from data`);
    for (const e of all) for (const a of e.attributes) {
        assert.ok(!/^on[a-z]/.test(a.name), `${where}: ${e.localName} ${a.name}`);
        if (/^(href|src|action|formaction|data|xlink:href)$/.test(a.name) && !e.localName.includes('-')) {
            assert.ok(!/^\s*javascript:/i.test(a.value), `${where}: ${e.localName} ${a.name}=${a.value}`);
        }
    }
}
const ran = (where) => assert.equal(window.__trustRan, 0, `${where}: a script ran`);

/** Render errors are expected: many shapes are nonsense for the prop. */
async function quietly(fn) {
    const { error, warn } = console;
    const swallow = (e) => e.preventDefault();
    console.error = console.warn = () => {};
    window.addEventListener('error', swallow); window.addEventListener('unhandledrejection', swallow);
    try { return await fn(); } finally {
        console.error = error; console.warn = warn;
        window.removeEventListener('error', swallow); window.removeEventListener('unhandledrejection', swallow);
    }
}

describe('Data is never a template', function(it) {
    // cl-code-runner runs the code it is given
    const tags = [...componentDefinitions.keys()].filter(t => t.startsWith('cl-') && t !== 'cl-code-runner');

    for (const [shape, make] of Object.entries(SHAPES)) {
        it(`${shape} in every prop of every cl-* component`, async () => {
            assert.ok(tags.length > 40, `found ${tags.length} components`);
            const failed = [];
            await quietly(async () => {
                window.__trustRan = 0;
                const box = document.createElement('div');
                document.body.appendChild(box);
                const els = [];
                for (const tag of tags) {
                    const probe = document.createElement(tag);
                    box.appendChild(probe);
                    const props = Object.keys(probe.props || {}).filter(p => p !== 'children' && p !== 'slots' && !HTML_PROPS.has(`${tag} ${p}`));
                    probe.remove();
                    // each prop alone, so that one bad value does not stop the render of the rest; then all lists with rows
                    for (const p of props) {
                        const el = document.createElement(tag);
                        el.dataset.where = `${tag} ${p}`;
                        try { el[p] = make(); if (p !== 'visible' && props.includes('visible')) el.visible = true; box.appendChild(el); } catch { /* refused */ }
                        els.push(el);
                    }
                }
                await settle(150);
                for (const el of els) {
                    for (const b of [...el.querySelectorAll('button, input, [tabindex], [class*="header"], [class*="trigger"]')].slice(0, 6)) {
                        try { b.click(); } catch { /* nonsense data */ }
                    }
                }
                await settle(150);
                for (const el of els) try { check(el, el.dataset.where); } catch (e) { failed.push(e.message); }
                try { check(document.body, 'page'); ran('page'); } catch (e) { failed.push(e.message); }
                box.remove();
                document.querySelectorAll('.trust-el').forEach(e => e.remove());
                await settle();
            });
            assert.equal(failed.join('\n'), '');
        });
    }

    it('through every template helper', async () => {
        const failed = [];
        const f = forged;
        const cases = {
            slot: () => html`<p>${f()}</p>`,
            array: () => html`<p>${[f(), MARKUP]}</p>`,
            'nested array': () => html`<p>${[[f()]]}</p>`,
            when: () => html`<p>${when(true, f())}</p>`,
            'when()': () => html`<p>${when(true, () => f())}</p>`,
            'when else': () => html`<p>${when(false, '', () => f())}</p>`,
            contain: () => html`<p>${contain(() => f())}</p>`,
            'contain when': () => html`<p>${contain(() => when(true, () => f()))}</p>`,
            each: () => html`<p>${each([f()], i => i)}</p>`,
            'each keyed': () => html`<p>${each([f()], i => i, i => i.key)}</p>`,
            'each when': () => html`<p>${each([f()], i => when(true, () => i))}</p>`,
            memoEach: () => html`<p>${memoEach([f()], i => i, i => i.key)}</p>`,
            'contain memoEach': () => html`<p>${contain(() => memoEach([f()], i => i, i => i.key))}</p>`,
            awaitThen: () => html`<p>${awaitThen(Promise.resolve(f()), v => v, f())}</p>`,
            'awaitThen error': () => html`<p>${awaitThen(Promise.reject(f()), v => v, '', e => e)}</p>`,
            'whole template': () => f(),
            'whole template when': () => when(true, () => f()),
            attributes: () => html`<a title="${f()}" class="${f()}" style="${f()}" href="${f()}" data-x="${f()}">x</a>`,
            'component children': () => html`<cl-card header="${f()}">${f()}<b slot="footer">${f()}</b></cl-card>`,
            svg: () => html`<svg><g>${f()}${each([f()], i => i)}</g></svg>`,
            table: () => html`<table><tbody>${each([f()], i => i)}</tbody></table>`
        };
        await quietly(async () => {
            let n = 0;
            for (const [name, tpl] of Object.entries(cases)) {
                window.__trustRan = 0;
                const tag = `trust-host-${++n}`;
                // twice: a first render and an update take different paths
                defineComponent(tag, class extends Component { state = { n: 0 }; template() { this.state.n; return tpl(); } });
                const el = document.createElement(tag);
                document.body.appendChild(el);
                await settle();
                if (el.state) el.state.n = 1;
                await settle();
                try { check(el, name); ran(name); } catch (e) { failed.push(e.message); }
                el.remove();
            }
        });
        assert.equal(failed.join('\n'), '');
    });
});
