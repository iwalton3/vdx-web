let x = 1;
const re = /a\/b/g;
console.log(x + 1, 'a/b a/b'.replace(re, '-'), `t${x}`);
