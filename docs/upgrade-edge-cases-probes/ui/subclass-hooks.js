import { defineComponent } from '/lib/framework.js';
import { ClInputPassword } from '/ui/form/input-password.js';
import { frames } from './common.js';
// An app subclass that customises the strength rule by overriding calculateStrength (1.2 method).
export default async function () {
  class MyPassword extends ClInputPassword {
    calculateStrength(pw) { this.state.strength = 100; this.state.strengthLabel = 'Custom'; }
  }
  defineComponent('probe-my-password', MyPassword);
  const el = document.createElement('probe-my-password'); el.showStrength = true; document.body.appendChild(el); await frames(3);
  const inp = el.querySelector('input'); inp.focus(); await window.pptrType('ab'); await frames(3);
  return { label: (el.querySelector('.strength-label') || {}).textContent?.trim() || null };
}
