export const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
export const frames = async (n = 3) => { for (let i = 0; i < n; i++) await frame(); };
export function mount(tag, html) { const w = document.createElement('div'); w.innerHTML = html; document.body.appendChild(w); return w.firstElementChild; }
