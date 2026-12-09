// Shared recorder: probes print `DBG <name> <json>` so both trees' outputs can be diffed.
export const out = (name, v) => console.log('DBG ' + name + ' ' + JSON.stringify(v));
export const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
export const tick = () => Promise.resolve();
export function captureConsole() {
    const logs = [];
    const ow = console.warn, oe = console.error;
    console.warn = (...a) => { logs.push('W:' + a.map(String).join(' ').slice(0, 140)); };
    console.error = (...a) => { logs.push('E:' + a.map(String).join(' ').slice(0, 140)); };
    return { logs, restore() { console.warn = ow; console.error = oe; } };
}
