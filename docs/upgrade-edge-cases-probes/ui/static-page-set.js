import { frames } from './common.js';
// Static-page integration: the element is in the HTML before the component module
// loads; the page script imports the module, then sets a property (same task).
export default async function () {
  const w = document.createElement('div');
  w.innerHTML = '<cl-splitter id="sp"><div>a</div><div>b</div></cl-splitter><cl-calendar id="ca"></cl-calendar>';
  document.body.appendChild(w);
  await import('/ui/panel/splitter.js'); await import('/ui/form/calendar.js');
  document.getElementById('sp').panelsizes = [25, 75];
  document.getElementById('ca').inline = true;
  await frames(3);
  return { splitterSizes: [...document.getElementById('sp').state.sizes],
           calendarInline: !!document.querySelector('#ca .calendar-picker.inline') };
}
