import type { ClDialogProps, ClAccordionProps } from './componentlib';
const d = document.querySelector('cl-dialog')!;
d.style = 'width: 500px';                         // element property, through the tag map
const p: ClDialogProps = { style: 'width: 500px' }; // props object
const a: ClAccordionProps = { activeindex: [0, 1] };
const el = document.querySelector('cl-accordion')!;
el.activeindex = [0, 1];
export {};
