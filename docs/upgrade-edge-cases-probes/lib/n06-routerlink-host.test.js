// routing.md / CHANGELOG: "To follow a link from script, use el.click()". Which el: the <a> or the
// <router-link> host? HTML5 mode, navigate stubbed.
import { describe } from '/tests/framework/test-runner.js';
import { defineComponent, Component, html } from '/lib/framework.js';
import { enableRouting } from '/lib/router.js';
import { out, frame } from '/probes/rec.js';
describe('n06', it => {
    it('router-link host click', async () => {
        const base = document.createElement('base'); base.href = '/'; document.head.appendChild(base);
        const outlet = document.createElement('router-outlet'); document.body.appendChild(outlet);
        class Home extends Component { template() { return html`<i>home</i>`; } }
        defineComponent('n06-home', Home);
        const r = enableRouting(outlet, { '/': { component: 'n06-home' }, '/y': { component: 'n06-home' } });
        await frame();
        const navs = []; r.navigate = (to) => { navs.push(to); };
        class W extends Component { template() { return html`<router-link to="/y">plain</router-link>`; } }
        defineComponent('n06-w', W);
        const w = document.createElement('n06-w'); document.body.appendChild(w); await frame();
        const host = w.querySelector('router-link'), a = w.querySelector('a');
        const R = { useHTML5: r.useHTML5 };
        host.addEventListener('click', e => { if (e.target === host) e.preventDefault(); }); // keep page here if the host click did anything native
        host.click(); R.hostClick = [...navs]; navs.length = 0;
        a.click(); R.anchorClick = [...navs]; navs.length = 0;
        out('routerLinkHost', R); w.remove();
    });
});
