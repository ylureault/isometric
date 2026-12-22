// Briques d'interface : fenêtres, messages, menus, réglages.
// Aucune boîte de dialogue du navigateur : tout reste dans l'univers de la salle.

import { el, add, fill } from '../util.js';
import { icon } from '../icons.js';

export const ic = (name, size) => el('span.ic', { html: icon(name, size) });
export const button = (label, props, ico) => el('button.btn', Object.assign({ type: 'button' }, props), ico && ic(ico, 18), label && el('span', {}, label));
export const iconButton = (name, label, onclick, props) => el('button.ibtn', Object.assign({ type: 'button', title: label, 'aria-label': label, onclick, html: icon(name, 18) }, props));

/* ---- Messages ---- */
const stack = el('div.toasts', { role: 'status', 'aria-live': 'polite' });
export function toast(text, o) {
  o = o || {};
  (document.querySelector('dialog[open]') || document.body).append(stack);
  for (const t of stack.children) if (t.dataset.text === text) t.remove(); // pas deux fois le même
  while (stack.children.length > 3) stack.firstChild.remove();
  const t = el('div.toast', { class: o.kind, data: { text } }, o.icon && ic(o.icon, 18), el('span', {}, text), o.action && el('button.link', { onclick: () => { t.remove(); o.action.run(); } }, o.action.label));
  stack.append(t);
  const go = () => { t.classList.add('out'); setTimeout(() => t.remove(), 220); };
  if (o.time !== 0) setTimeout(go, o.time || Math.max(3200, text.length * 62));
  return { close: go };
}

/* ---- Fenêtres (élément <dialog> : focus et Échap gérés par le navigateur) ---- */
export function modal(o) {
  const d = el('dialog.modal', { class: o.class });
  const close = (v) => { if (!d.isConnected) return; d.close(); d.remove(); document.body.dataset.modal = document.querySelector('dialog[open]') ? '1' : document.body.classList.contains('boarding') ? 'board' : ''; if (!document.body.dataset.modal) delete document.body.dataset.modal; document.body.append(stack); if (o.onclose) o.onclose(v); };
  add(d, [el('div.modal-in', {}, o.title && el('header', {}, el('h2', {}, o.title), o.fixed ? null : iconButton('close', 'Fermer', () => close())), o.body)]);
  d.addEventListener('cancel', (e) => { e.preventDefault(); if (!o.fixed) close(); });
  let down = false; d.addEventListener('pointerdown', (e) => { down = e.target === d; }); d.addEventListener('click', (e) => { if (e.target === d && down && !o.fixed) close(); });
  document.body.append(d); d.showModal(); document.body.dataset.modal = '1';
  const f = d.querySelector('[autofocus]'); if (f) { f.focus(); if (f.select) f.select(); }
  return { root: d, close };
}
export const confirm = (o) => new Promise((ok) => {
  let v = false;
  const m = modal({ title: o.title, class: 'small', onclose: () => ok(v), body: [o.text && el('p.lead', {}, o.text), el('footer', {}, button(o.no || 'Annuler', { onclick: () => m.close() }), button(o.yes || 'Confirmer', { class: o.danger ? 'danger' : 'primary', autofocus: true, onclick: () => { v = true; m.close(); } }))] });
});
export const ask = (o) => new Promise((ok) => {
  let v = null; const input = el('input', { type: o.type || 'text', value: o.value || '', placeholder: o.placeholder || '', maxLength: o.max || 60, autofocus: true, autocomplete: 'off' });
  const m = modal({ title: o.title, class: 'small', onclose: () => ok(v), body: el('form', { onsubmit: (e) => { e.preventDefault(); if (!input.value.trim() && !o.empty) return; v = input.value.trim(); m.close(); } }, o.text && el('p.lead', {}, o.text), el('label.field', {}, o.label && el('span', {}, o.label), input), el('footer', {}, button('Annuler', { onclick: () => m.close() }), button(o.yes || 'Valider', { class: 'primary', type: 'submit' }))) });
});

/* ---- Menus ---- */
let open = null;
export function closeMenu() { if (open) { const o = open; open = null; o.root.remove(); if (o.anchor) o.anchor.setAttribute('aria-expanded', 'false'); if (o.onclose) o.onclose(); } }
export function menu(anchor, content, o) {
  o = o || {};
  const again = open && open.anchor && open.anchor === anchor; closeMenu(); if (again) return null;
  const root = el('div.menu', { class: o.class, role: 'menu' }, content);
  (document.querySelector('dialog[open]') || document.body).append(root);
  const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y, width: 0 };
  const w = root.offsetWidth, h = root.offsetHeight, up = o.up || (r.bottom + h + 12 > innerHeight && r.top > h);
  const x = o.align === 'start' ? r.left : o.align === 'end' ? r.right - w : r.left + r.width / 2 - w / 2;
  root.style.left = Math.max(10, Math.min(innerWidth - w - 10, x)) + 'px'; root.style.top = Math.max(10, Math.min(innerHeight - h - 10, up ? r.top - h - 10 : r.bottom + 10)) + 'px';
  open = { root, anchor: anchor.setAttribute ? anchor : null, onclose: o.onclose }; if (open.anchor) anchor.setAttribute('aria-expanded', 'true');
  return { root, close: closeMenu };
}
addEventListener('pointerdown', (e) => { if (open && !open.root.contains(e.target) && !(open.anchor && open.anchor.contains(e.target))) closeMenu(); }, true);
addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); closeMenu(); } }, true);
addEventListener('resize', closeMenu);
export const item = (ico, label, run, o) => el('button.mi', { type: 'button', role: 'menuitem', class: o && o.class, disabled: o && o.disabled, onclick: () => { if (!(o && o.keep)) closeMenu(); run(); } }, ico && (ico.length > 2 && /^[a-z]/i.test(ico) ? ic(ico, 18) : el('span.emo', {}, ico)), el('span', {}, label), o && o.hint && el('small', {}, o.hint), o && o.on && ic('check', 16));

/* ---- Réglages ---- */
export function toggle(label, value, onchange, hint) {
  const i = el('input', { type: 'checkbox', checked: value, onchange: () => onchange(i.checked) });
  const n = el('label.toggle', {}, el('span', {}, label, hint && el('small', {}, hint)), i, el('i')); n.input = i; return n;
}
export function slider(label, o) {
  const out = el('output', {}, o.format(o.value)), i = el('input', { type: 'range', min: o.min, max: o.max, step: o.step, 'aria-label': label });
  i.value = o.value; const paint = () => i.style.setProperty('--p', ((i.value - o.min) / (o.max - o.min) * 100) + '%'); paint();
  i.addEventListener('input', () => { out.textContent = o.format(+i.value); paint(); if (o.oninput) o.oninput(+i.value); }); i.addEventListener('change', () => o.onchange && o.onchange(+i.value));
  const n = el('label.slider', {}, el('span', {}, label, out), i); n.set = (v) => { if (document.activeElement !== i || !i.matches(':active')) { i.value = v; out.textContent = o.format(v); paint(); } }; return n;
}
export function choice(options, value, onpick, cls) { // options : [valeur, contenu, titre]
  const n = el('div.choice', { class: cls, role: 'radiogroup' });
  n.set = (v) => { for (const b of n.children) { const on = b.dataset.v === String(v); b.classList.toggle('on', on); b.setAttribute('aria-checked', on); } };
  for (const [v, c, t] of options) n.append(el('button', { type: 'button', role: 'radio', title: t, data: { v: String(v) }, onclick: () => { n.set(v); onpick(v); } }, c));
  n.set(value); return n;
}
export const section = (title, ...children) => el('section', {}, title && el('h3', {}, title), children);
export { el, fill };
