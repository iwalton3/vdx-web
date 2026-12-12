const html = (s, ...v) => s.map((x, i) => x + (i < v.length ? '[' + v[i] + ']' : '')).join('');
console.log(JSON.stringify(html`<pre>a  b
  c</pre><textarea>  d</textarea>`));
// the element is split across the template's texts by a ${}; only its content is whitespace that matters
console.log(JSON.stringify(html`<p>  x  </p><pre class="k">a  b ${1}  c
  d ${2}  e</pre>  <p>  y  </p>`.match(/<pre[^]*<\/pre>/)[0]));
