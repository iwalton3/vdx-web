// Lists each exported class's own prototype members (methods, getters) per ui module. Diff the trees.
const FILES = ['/ui/button/breadcrumb.js','/ui/button/button.js','/ui/button/menu.js','/ui/button/split-button.js','/ui/data/datatable.js','/ui/data/meter.js','/ui/data/orderable-list.js','/ui/data/paginator.js','/ui/data/timeline.js','/ui/data/tree.js','/ui/data/virtual-list.js','/ui/form/calendar.js','/ui/form/checkbox.js','/ui/form/code-editor.js','/ui/form/inplace.js','/ui/form/input-mask.js','/ui/form/input-number.js','/ui/form/input-password.js','/ui/form/input-search.js','/ui/form/input-text.js','/ui/form/otp.js','/ui/form/radio-button.js','/ui/form/rating.js','/ui/form/slider.js','/ui/form/textarea.js','/ui/form/toggle.js','/ui/form/vdx-highlight.js','/ui/layout/shell.js','/ui/misc/alert.js','/ui/misc/avatar.js','/ui/misc/badge.js','/ui/misc/code-block.js','/ui/misc/code-runner.js','/ui/misc/colorpicker.js','/ui/misc/copy.js','/ui/misc/divider.js','/ui/misc/dropzone.js','/ui/misc/empty.js','/ui/misc/error-boundary.js','/ui/misc/fileupload.js','/ui/misc/progressbar.js','/ui/misc/skeleton.js','/ui/misc/spinner.js','/ui/misc/vdx-sandbox.js','/ui/overlay/action-menu.js','/ui/overlay/context-menu.js','/ui/overlay/dialog.js','/ui/overlay/popover.js','/ui/overlay/scroll-lock.js','/ui/overlay/sidebar.js','/ui/overlay/toast.js','/ui/overlay/tooltip.js','/ui/panel/accordion.js','/ui/panel/card.js','/ui/panel/fieldset.js','/ui/panel/splitter.js','/ui/panel/stepper.js','/ui/panel/tabview.js','/ui/selection/autocomplete.js','/ui/selection/chips.js','/ui/selection/dropdown.js','/ui/selection/multiselect.js','/ui/selection/segmented.js',];
export default async function () {
  const out = {};
  for (const f of FILES) {
    let m; try { m = await import(f); } catch (e) { out[f] = 'IMPORT FAIL ' + e; continue; }
    for (const [k, v] of Object.entries(m)) {
      if (typeof v !== 'function' || !v.prototype) continue;
      const names = []; let p = v.prototype;
      while (p && p.constructor && p.constructor.name !== 'Component' && p !== Object.prototype && p !== HTMLElement.prototype) {
        for (const n of Object.getOwnPropertyNames(p)) if (n !== 'constructor') { const d = Object.getOwnPropertyDescriptor(p, n); names.push(n + (d.get ? ' (get)' : '')); }
        p = Object.getPrototypeOf(p);
      }
      out[f + ' ' + k] = names.sort();
      out[f + ' ' + k + ' static props'] = v.props ? Object.keys(v.props).sort() : null;
    }
  }
  return out;
}
