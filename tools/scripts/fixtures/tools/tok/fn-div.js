// A function or class EXPRESSION ends an operand (the '/' divides); a declaration, a block and
// an arrow body do not (the '/' opens a regex). Scripts on purpose: no import/export.
var a = function () {} / 2 / 1;
var b = function* named() {} / 2 / 1;
var c = class {} / 2 / 1;
var d = class K extends Object {} / 2 / 1;
var e = (async function () {} / 2 / 1);
var o = { f: function () {} / 2 / 1, c: class {} / 2 / 1 };
var p = [function () {} / 2 / 1, class {} / 2 / 1];
function decl() {}
/re1/g.test('x');
class Decl {}
/re2/g.test('x');
if (a) {}
/re3/g.test('x');
async function ad() {}
/re4/g.test('x');
var g = { class: 1, function: 2, style: {} } / 2 / 1;
var h = () => {}
/re5/g.test('x');
label: { }
/re6/g.test('x');
var k = { m() {}, get class() { return 1; }, function() {} } / 2 / 1;
