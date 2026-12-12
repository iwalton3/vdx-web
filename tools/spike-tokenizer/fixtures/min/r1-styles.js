const styles = 's';
console.log(JSON.stringify([
    ({ styles: `${"a  b"}` }).styles,
    0 ? styles : `a  b`,
    ({ lifestyles: `a  b` }).lifestyles
]));
