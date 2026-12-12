let c = true, n = 0;
function foo() { n++; }
function d() { n += 10; }
foo()
!c && d();
console.log(n);
