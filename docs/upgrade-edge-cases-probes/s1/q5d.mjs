// node q5d.mjs <tree> -- the ui/ scan's reachable hit: cl-dialog / cl-sidebar opened by script in the
// same task as the connect (append, then visible = true). Does the page scroll lock?
import { launch, wait } from './h.mjs';
const PAGE = `
import '/ui/overlay/dialog.js'; import '/ui/overlay/sidebar.js';
const settle = () => new Promise(r => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30))), 0));
window.go = async () => {
  const r = {};
  for (const tag of ['cl-dialog', 'cl-sidebar']) {
    const e = document.createElement(tag); document.body.append(e); e.visible = true;
    await settle();
    r[tag] = { bodyOverflow: document.body.style.overflow || '(none)', visible: e.props.visible };
    e.visible = false; await settle(); r[tag].afterClose = document.body.style.overflow || '(none)';
    e.remove(); await settle();
  }
  return r;
};
requestAnimationFrame(() => { window.ready = true; });`;
const h = await launch(process.argv[2], PAGE);
try { console.log(JSON.stringify({ tree: h.tree, ...(await Promise.race([h.p.evaluate(() => window.go()), wait(30000).then(() => ({ result: 'TIMEOUT' }))])) })); }
finally { await h.browser.close(); }
