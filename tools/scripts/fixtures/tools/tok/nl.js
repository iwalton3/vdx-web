// Line breaks between tokens: in whitespace, ending a line comment, inside a block comment.
var x = 0, y = 0;
x /*
*/ ++y;
x // c
++y;
x /* same line */ ++
y;
var t = `${
    x}${ /* a
    */ y }${x /* b */ + y}`;
x++
y
