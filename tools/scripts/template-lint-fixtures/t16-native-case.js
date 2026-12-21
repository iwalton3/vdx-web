// T16 fixture: an attribute name with a capital on a native HTML element. Native elements take the
// platform's spelling; SVG and MathML are not judged (viewBox is valid there, strokeWidth is not).
import { html } from '../../../lib/framework.js';

export const native = (a) => html`
    <div tabIndex="${0}"></div> <!-- LINT-EXPECT: t16-native-case /write "tabindex"/ -->
    <input maxLength=5> <!-- LINT-EXPECT: t16-native-case /write "maxlength"/ -->
    <label htmlFor="x"></label> <!-- LINT-EXPECT: t16-native-case /write "for"/ -->
    <div ariaLabel="${a}"></div> <!-- LINT-EXPECT: t16-native-case /write "aria-label"/ -->
    <p className="a"></p> <!-- LINT-EXPECT: t16-native-case /write "class"/ -->
    <div dataFooBar="1"></div> <!-- LINT-EXPECT: t16-native-case /write "data-foo-bar"/ -->
    <div tabindex="0" class="a" aria-label="${a}" data-foo-bar="1"></div>
    <svg viewBox="0 0 1 1"><path strokeWidth="1"></path><linearGradient gradientUnits="x"></linearGradient>
        <foreignObject><p className="b"></p></foreignObject></svg> <!-- LINT-EXPECT: t16-native-case /write "class"/ -->
    <math><mi mathVariant="normal"></mi></math>
    <cl-button iconpos="x" fooBar="${a}"></cl-button>
`;

// A template that is SVG content on its own (a slot inside an <svg>): its root tags are SVG-only names
export const shape = () => html`<path strokeLinecap="round"></path><clipPath clipPathUnits="x"></clipPath>`;
