// Petits outils partagés par toute l'interface.

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
// Amorti indépendant de la fréquence d'images : même ressenti à 30 ou 144 Hz.
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
export const angleDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
export const dampAngle = (a, b, lambda, dt) => a + angleDiff(a, b) * (1 - Math.exp(-lambda * dt));
export const uid = (p) => (p || 'i') + '_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// el('button.primary', { onclick, title }, enfants…). Le texte passe toujours
// par textContent : aucun pseudo ne peut injecter du HTML.
export function el(spec, props, ...children) {
  const [tag, ...classes] = spec.split('.');
  const n = document.createElement(tag || 'div');
  if (classes.length) n.className = classes.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className += (n.className ? ' ' : '') + v;
    else if (k === 'html') n.innerHTML = v; // réservé aux icônes internes
    else if (k === 'style' && typeof v === 'object') for (const [p, x] of Object.entries(v)) n.style.setProperty(p, x);
    else if (k === 'data') Object.assign(n.dataset, v);
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k in n && !k.includes('-') && k !== 'list') n[k] = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  add(n, children);
  return n;
}
export function add(n, children) {
  for (const c of children.flat(Infinity)) if (c != null && c !== false) n.append(c.nodeType ? c : document.createTextNode(c));
  return n;
}
export const $ = (sel, root) => (root || document).querySelector(sel);
export const fill = (n, ...children) => { n.replaceChildren(); return add(n, children); };

// Stockage local qui ne plante jamais (navigation privée, quota…).
export const local = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* tant pis */ } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { /* tant pis */ } },
  json(k, d) { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } },
  put(k, v) { local.set(k, JSON.stringify(v)); },
};

export class Emitter {
  constructor() { this._h = {}; }
  on(e, f) { (this._h[e] = this._h[e] || []).push(f); return () => { this._h[e] = this._h[e].filter((x) => x !== f); }; }
  // Un écouteur qui échoue ne prive pas les autres de l'évènement.
  emit(e, ...a) { for (const f of (this._h[e] || []).slice()) { try { f(...a); } catch (err) { console.error('[' + e + ']', err); } } }
}

export function throttle(fn, ms) {
  let last = 0, timer = null, args;
  return (...a) => {
    args = a;
    const left = ms - (Date.now() - last);
    if (left <= 0) { last = Date.now(); fn(...args); } else if (!timer) timer = setTimeout(() => { timer = null; last = Date.now(); fn(...args); }, left);
  };
}
export function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

export const duration = (s) => { s = Math.max(0, Math.ceil(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
export const clock = (t) => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
export const names = (list) => (list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' et ' + list[list.length - 1]);
export const plural = (n, one, many) => n + ' ' + (n > 1 ? many || one + 's' : one);
export const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
export const isTyping = (t) => t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);

export async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) {
    const t = el('textarea', { value: text, style: { position: 'fixed', opacity: '0' } });
    document.body.append(t); t.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e2) { /* rien d'autre à tenter */ }
    t.remove();
    return ok;
  }
}
export function download(name, data, type) {
  const url = data instanceof Blob ? URL.createObjectURL(data) : URL.createObjectURL(new Blob([data], { type: type || 'text/plain;charset=utf-8' }));
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
