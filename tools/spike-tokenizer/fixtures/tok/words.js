// of / await / yield are keywords only in some places. Scripts on purpose: no import/export,
// so `await` and `yield` are legal identifiers inside plain functions.
var of = 4, x = { of: 2 };
var r1 = of / 2 / 1;
var r2 = x.of / 2 / 1;
for (var v of /a/g.exec('a') || []) {}
for (var w of [of / 2 / 1]) {}
function f(await, yield) {
    var a = await / 2 / 1;
    var b = yield / 2 / 1;
    var n = () => await / 2 / 1;
    return `${await / 2 / 1}${yield / 2 / 1}`;
}
async function g(s) {
    var a = await /re/g.exec(s);
    var b = async (t) => await /re/g.test(t);
    var c = async t => await /re/g.test(t);
    var d = async (t) => { return await /re/g.test(t); };
    return `${await /x/g.test(s)}`;
}
function* h(s) {
    var a = yield /re/g.exec(s);
    return `${yield /x/g}`;
}
for (const of of [/a/g.source]) {}
function ca(await) { const a = async () => 0; g(async () => 0, await / 2 / 1); return await / 2 / 1; }
function* cy() { const a = () => yield / 2 / 1; const b = () => 0; yield /re/g; }
async function nosemi(s) { const k = x => x
return await /a  b/g.test(s) }
function* nosemi2() { const k = x => x
yield /re/g }
function nosemi3(await) { const a = async () => 0
return await / 2 / 1 }
var m = {
    async am(s) { return await /re/g.test(s); },
    *gm() { yield /re/g; },
    async *agm() { yield /a/g; await /b/g; },
    *[Symbol.iterator]() { yield /re/g; },
    plain(await, yield) { return await / 2 / yield; }
};
class C {
    async am(s) { return await /re/g.test(s); }
    *gm() { yield /re/g; }
    static async *sm() { yield /re/g; }
    plain(await, yield) { return await / 2 / yield; }
}
