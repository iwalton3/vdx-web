import { frames } from './common.js';
// Read-once props given as static HTML attributes, with the element in the DOM before the
// component module is imported (static-page integration) and via innerHTML after import.
export default async function () {
  localStorage.setItem('probe-pk2', JSON.stringify({ files: { 'index.html': 'SAVED' }, active: 'index.html' }));
  const markup = `<cl-splitter json-panelsizes='[20,80]'><div>a</div><div>b</div></cl-splitter>
    <cl-calendar inline></cl-calendar><cl-colorpicker inline></cl-colorpicker>
    <cl-code-runner persist-key="probe-pk2" json-files='{"index.html":"ORIG"}'></cl-code-runner>`;
  const read = (w) => ({ splitter: w.querySelector('cl-splitter').state?.sizes && [...w.querySelector('cl-splitter').state.sizes],
    calendarInline: !!w.querySelector('cl-calendar .calendar-picker.inline'), colorpickerInline: !!w.querySelector('cl-colorpicker .color-picker.inline'),
    runnerEditor: (w.querySelector('cl-code-runner textarea') || {}).value });
  const before = document.createElement('div'); before.innerHTML = markup; document.body.appendChild(before);
  await import('/ui/panel/splitter.js'); await import('/ui/form/calendar.js'); await import('/ui/form/input-mask.js');
  await import('/ui/misc/colorpicker.js'); await import('/ui/misc/code-runner.js');
  await frames(4);
  const after = document.createElement('div'); after.innerHTML = markup; document.body.appendChild(after); await frames(4);
  const out = { inDomBeforeImport: read(before), innerHTMLAfterImport: read(after) };
  localStorage.removeItem('probe-pk2'); return out;
}
