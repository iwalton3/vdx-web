import { describe } from '/tests/framework/test-runner.js';
import { defineComponent, Component, html } from '/lib/framework.js';
import { out, frame } from '/probes/rec.js';

const cases = {
  basic: `:host { display:block } .a, .b > c { color: red } :host(.x) .y { c: 1 } :host(:not(.z)) p { c: 2 }`,
  media: `@media (max-width: 600px) { .a { c: 1 } :host { d: 2 } }`,
  keyframes: `@keyframes spin { from { a: 1 } to { a: 2 } } .s { animation: spin 1s }`,
  supports: `@supports (display: grid) { .g { display: grid } }`,
  fontface: `@font-face { font-family: X; src: url(x.woff) } .f { font-family: X }`,
  import_: `@import url("a.css"); .i { c: 1 }`,
  layer_stmt: `@layer a, b; @layer a { .l { c: 1 } }`,
  string_brace: `.q::before { content: "}" } .r { c: 1 }`,
  host_context: `:host-context(.dark) .t { c: 1 }`,
  host_paren_nested: `:host(:is(.a, .b)) .u { c: 1 }`,
  host_pseudo: `:host::before { c: 1 } :host:hover .v { c: 2 }`,
  host_space_paren: `:host (.w) { c: 1 }`,
  host_dash_word: `.x:hostile { c: 1 } :host-foo { c: 2 }`,
  container: `@container (min-width: 10px) { .k { c: 1 } }`,
  page: `@page { margin: 1cm }`,
  comment: `/* :host { x } */ .m { c: 1 }`,
  nested_rule: `.p { c: 1; & .q { c: 2 } }`,
  global: `:global(.g) { c: 1 }`,
};

describe('p03 scoped css', function (it) {
    for (const [name, css] of Object.entries(cases)) {
        it(name, async () => {
            const tag = 'p03-' + name.replace(/_/g, '-');
            const before = new Set(document.querySelectorAll('style'));
            class T extends Component { static styles = css; template() { return html`<i>x</i>`; } }
            defineComponent(tag, T);
            const el = document.createElement(tag); document.body.appendChild(el); await frame();
            const st = [...document.querySelectorAll('style')].filter(s => !before.has(s)).map(s => s.textContent).filter((t, i, all) => true).join('\n|');
            out(name, st.replace(/\s+/g, ' ').trim());
            el.remove();
        });
    }
});
