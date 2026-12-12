// Regex-or-divide after each kind of token, and the number shapes that look like member access.
var a = 1, b = 2, s = 'x';
var r = a++ / 2 / b;
var q = a
++/re/g.lastIndex;
var c = /[/]\//.test(s) ? 1 / 2 : /=/.source;
var d = a /*c*/ / b / 1;
if (a) /re/g.test(s);
while (a--) /re/g.test(s);
var e = (a) / b / 1;
var f = [a] / b / 1;
var g = {} / b / 1;
var tern = a ? b : {} / b / 1;
var tern2 = a ? {} / b / 1 : a ? b : {} / b / 1;
switch (a) { case a ? 1 : 2: {} /re/g.test(s); }
var n = 1.
/ 2 / 1;
var h = 1..toFixed / 2 / 1;
var k = a?.5:6;
var l = a?.b / 2 / 1;
x: for (;;) { break x }
var str = 'a\
b';
var big = 0x1Fn + 1_000n + .5e-3 + 0b11 + 0o17;
var obj = `${{} / b / 1}${{ a } / b / 1}`;
(1)
{}
/re7/g.test(s);
var 𐐀𐐨 = 1;
var fx = `${function () {} / b / 1}${class {} / b / 1}`;
function rb() { if (a) return
{} /a  b/g.test(s) }
for (;;) { if (a) break
/a  b/g.test(s) }
for (;;) { if (a) continue
/a  b/g.test(s) }
var m = s.length / 2 / `${a / b / 1}`.length;
