import '/ui/button/button.js';
import { frames } from './common.js';
// An app that loads styles/theme.css and re-brands with --primary-color (the docs'
// "Creating Custom Themes" recipe). What colour is an outlined / text primary button's label?
export default async function () {
  const link = document.createElement('link'); link.rel = 'stylesheet'; link.href = '/styles/theme.css';
  document.head.appendChild(link); await new Promise(r => link.onload = r);
  const st = document.createElement('style');
  st.textContent = 'body.brand { --primary-color: rgb(0, 128, 0); --primary-hover: rgb(0, 100, 0); }';
  document.head.appendChild(st); document.body.classList.add('brand');
  const w = document.createElement('div');
  w.innerHTML = '<cl-button label="O" severity="primary" outlined></cl-button><cl-button label="T" severity="primary" text></cl-button><cl-button label="F" severity="primary"></cl-button>';
  document.body.appendChild(w); await frames();
  const col = (i) => getComputedStyle(w.children[i].querySelector('button')).color;
  const bg = (i) => getComputedStyle(w.children[i].querySelector('button')).backgroundColor;
  return { outlinedLabel: col(0), textLabel: col(1), filledBg: bg(2) };
}
