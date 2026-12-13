// A preserved element inside another: both come back
const html = (s) => s.join('');
console.log(html`<code>a <pre>x  y</pre></code><textarea><code>1  2</code></textarea>`);
