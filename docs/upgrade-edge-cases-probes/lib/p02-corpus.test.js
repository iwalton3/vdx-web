import { describe } from '/tests/framework/test-runner.js';
import { defineComponent, Component, html, raw, when, each } from '/lib/framework.js';
import { out, frame } from '/probes/rec.js';

const seen = [];
class Cap extends Component {
    static props = { size: null, label: '', obj: null };
    constructor(p) { super(p); seen.push({ size: p.size, sizeType: typeof p.size, label: p.label, objType: typeof p.obj }); }
    template() { return html`<em>${String(this.props.size)}</em>`; }
}
defineComponent('p02-cap', Cap);

const n = 5, obj = { a: 1 };
const cases = {
  static_mix: () => html`<div class="a" data-x="1"><p>One &amp; two &lang;x&rang; &nbsp;&mdash;</p><ul><li>a</li><li>b</li></ul><input value="v" disabled><textarea>t&lt;</textarea><select><option>a</option><option selected>b</option></select></div>`,
  static_svg: () => html`<svg viewBox="0 0 10 10"><defs><linearGradient id="g" gradientUnits="userSpaceOnUse"></linearGradient></defs><circle r="5"/><foreignObject><div>x</div></foreignObject></svg>`,
  // dyn_svg (<svg width="${n}"><g><circle/></g></svg>) hangs 1.2 - disclosed fix; measured on 1.3 only (p02.vdx-web-r4.out)
  unclosed_li: () => html`<ul><li>a<li>b</ul><p>after</p>`,
  unclosed_p: () => html`<div><p>one<p>two</div><span>after</span>`,
  mismatch: () => html`<div class="o"><div class="i"><span>x</div></div><footer>f</footer>`,
  stray_close: () => html`<div>a</span>b</div><i>c</i>`,
  attr_suffix_native: () => html`<a href="${n}/edit" class="${'x'} active" title="${n}px">l</a>`,
  attr_prefix_native: () => html`<a href="/u/${n}" class="pre ${'x'}">l</a>`,
  attr_suffix_comp: () => html`<p02-cap size="${n}px" label="${'a'} b" obj="${obj}!"></p02-cap>`,
  attr_ws_comp: () => html`<p02-cap size="${n} " obj="${obj}"></p02-cap>`,
  void_selfclose: () => html`<div><br/><img src="x.png"/><span/>after-span</div>`,
  bool_static: () => html`<input type="checkbox" checked><button disabled="">b</button><details open><summary>s</summary></details>`,
  comment: () => html`<div><!-- c --><b>x</b></div>`,
  ws: () => html`
    <div>
      <b>a</b>   <i>b</i>
    </div>
  `,
  table: () => html`<table><tr><td>1</td></tr></table>`,
  raw_: () => html`<div>${raw('<b>r</b>')}</div>`,
  nested_tpl_svg: () => html`<svg>${html`<linearGradient gradientUnits="userSpaceOnUse"></linearGradient>`}</svg>`,
  inner_root_svg_el: () => html`<div>${html`<svg viewBox="0 0 4 4"><rect width="1"/></svg>`}</div>`,
};

describe('p02 template corpus', function (it) {
    for (const [name, fn] of Object.entries(cases)) {
        it(name, async () => {
            class T extends Component { template() { return fn(); } }
            const tag = 'p02-' + name.replace(/_/g, '-').toLowerCase();
            defineComponent(tag, T);
            const el = document.createElement(tag);
            document.body.appendChild(el);
            await frame();
            const svgs = [...el.querySelectorAll('*')].filter(e => e.namespaceURI === 'http://www.w3.org/2000/svg').map(e => e.localName + '[' + [...e.attributes].map(a => a.name).join(',') + ']');
            out(name, { html: el.innerHTML.replace(/<!--[^>]*-->/g, '<!>'), svgs: svgs.join(' ') });
            el.remove();
        });
    }
    it('cap props seen', async () => { out('capSeen', seen); });
});
