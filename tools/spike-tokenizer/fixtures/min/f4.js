function f() { return
    'changed' }
console.log(f(), `${(() => { return
    'changed' })()}`);
