// T16 fixture: a DOM property or React name on a native HTML element, which takes the platform's spelling. Only
// names on the lint's list are reported, so SVG content on its own needs no exception. Inside an <svg>, SVG and MathML are not judged (viewBox is valid there, strokeWidth is not).
import { html } from '../../../lib/framework.js';

export const native = (a) => html`
    <div tabIndex="${0}"></div> <!-- LINT-EXPECT: t16-native-case /write "tabindex"/ -->
    <input maxLength=5> <!-- LINT-EXPECT: t16-native-case /write "maxlength"/ -->
    <label htmlFor="x"></label> <!-- LINT-EXPECT: t16-native-case /write "for"/ -->
    <div ariaLabel="${a}"></div> <!-- LINT-EXPECT: t16-native-case /write "aria-label"/ -->
    <p className="a"></p> <!-- LINT-EXPECT: t16-native-case /write "class"/ -->
    <div ariaLabelledBy="x"></div> <!-- LINT-EXPECT: t16-native-case /write "aria-labelledby"/ -->
    <form acceptCharset="utf-8"></form> <!-- LINT-EXPECT: t16-native-case /write "accept-charset"/ -->
    <meta httpEquiv="refresh"> <!-- LINT-EXPECT: t16-native-case /write "http-equiv"/ -->
    <video playbackRate="${2}"></video><p textContent="${a}"></p><div dataFooBar="1"></div>
    <div tabindex="0" class="a" aria-label="${a}" data-foo-bar="1"></div>
    <svg viewBox="0 0 1 1"><path strokeWidth="1"></path><linearGradient gradientUnits="x"></linearGradient>
        <foreignObject><p className="b"></p></foreignObject></svg> <!-- LINT-EXPECT: t16-native-case /write "class"/ -->
    <math><mi mathVariant="normal"></mi></math>
    <cl-button iconpos="x" fooBar="${a}"></cl-button>
`;

// A template rendered inside an <svg> elsewhere: an SVG name is on no list, whatever the tag
export const shape = () => html`<path strokeLinecap="round"></path><clipPath clipPathUnits="x"></clipPath>
    <a><path pathLength="1"></path></a><image preserveAspectRatio="none"></image>`;

// A tag is a component's by the runtime's test, a hyphen in the name. A name on one is t5's, on its own line
export const lines = () => html`<x-foo_bar userId="1"></x-foo_bar>
    <x-card tabIndex="0"></x-card>
    <div tabIndex="0"></div>`; // LINT-EXPECT: t16-native-case /write "tabindex"/
