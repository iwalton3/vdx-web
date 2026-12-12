// A template is tagged by the operand before it, whatever whitespace or comments lie between.
var html = String.raw, o = { html };
var a = html/* c */`x`;
var b = html
    `y`;
var c = html // line
    `z${1}`;
var d = o.html`p`;
var e = (0, html)`q`;
var f = html`a``b`;
function g() { return `plain`; }
function h() { return/* c */`plain`; }
var i = typeof `plain`;
var j = [`plain`, html`t${html /* c */ `inner`}`];
