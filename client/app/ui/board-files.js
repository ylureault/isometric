// Images et PDF à coller sur un tableau : on réduit dans le navigateur, on envoie,
// et la salle garde le fichier. Le lecteur de PDF ne se charge que s'il sert.

import { S, CONSTANTS } from '../state.js';

export const PAGES_AT_ONCE = 20;
const LIB = '../../vendor/pdfjs/', here = (p) => new URL(LIB + p, import.meta.url).href;
const say = (text) => Object.assign(new Error(text), { said: true });
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const blob = (c, type, q) => new Promise((ok) => c.toBlob(ok, type, q));

export const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '');
export const isImage = (f) => /^image\//.test(f.type) || /\.(jpe?g|png|gif|webp|avif|bmp|svg|heic|heif)$/i.test(f.name || '');

// « 1-4, 7 » donne [1, 2, 3, 4, 7].
export function pagesOf(text, count) {
  const out = new Set();
  for (const part of String(text).split(/[,;\s]+/)) { const m = /^(\d+)(?:[-–](\d+)?)?$/.exec(part.trim()); if (!m) continue; const a = +m[1], b = m[2] ? +m[2] : /[-–]$/.test(part) ? count : a; for (let i = Math.max(1, Math.min(a, b)); i <= Math.min(count, Math.max(a, b)); i++) out.add(i); }
  return [...out].sort((a, b) => a - b);
}

async function decode(file) {
  try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { /* SVG, ou navigateur ancien : autre chemin */ }
  const url = URL.createObjectURL(file);
  try { return await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = url; }); } catch (e) { throw say(/hei[cf]/i.test(file.type + file.name) ? 'Les photos HEIC ne passent pas ici. Exportez-la en JPG.' : '« ' + (file.name || 'Cette image') + ' » ne s\'ouvre pas. Essayez en JPG ou en PNG.'); } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
// Toujours réencodée : plus légère, et sans le lieu de prise de vue caché dans les photos.
async function pack(src, w, h, clear) {
  for (const [side, q] of [[1800, 0.86], [1600, 0.8], [1300, 0.74], [1000, 0.68], [760, 0.6]]) {
    const k = Math.min(1, side / Math.max(w, h)), c = canvas(w * k, h * k), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; if (!clear) { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); } g.drawImage(src, 0, 0, c.width, c.height);
    let b = await blob(c, 'image/webp', q); if (!b || b.type !== 'image/webp') b = clear ? await blob(c, 'image/png') : await blob(c, 'image/jpeg', q);
    if (b && b.size <= CONSTANTS.MAX_IMAGE_BYTES) return { blob: b, w: c.width, h: c.height };
  }
  return pack(src, w, h, false);
}
async function send(p) {
  let r, status = 0; try { r = await fetch('/api/rooms/' + encodeURIComponent(S.roomId) + '/images', { method: 'POST', headers: { 'x-upload-key': S.uploadKey || '', 'content-type': p.blob.type }, body: p.blob }); status = r.status; r = await r.json(); } catch (e) { r = null; }
  if (r && r.success) return { file: r.file, w: p.w, h: p.h };
  throw say(status === 403 ? 'La connexion à la salle s\'est coupée. Réessayez dans un instant.' : status === 429 ? 'Beaucoup d\'images d\'un coup. Attendez une minute avant la suite.' : r && r.error === 'too_many_images' ? 'La salle a atteint sa limite d\'images. Retirez-en quelques-unes.' : 'L\'image n\'est pas arrivée. Vérifiez votre connexion.');
}

export async function sendImage(file) {
  const src = await decode(file), w = src.width || src.naturalWidth || 800, h = src.height || src.naturalHeight || 600, svg = /svg/.test(file.type), k = svg ? Math.max(1, 1400 / Math.max(w, h)) : 1;
  const p = await pack(src, w * k, h * k, !/jpe?g/.test(file.type)); if (src.close) src.close(); return send(p);
}

export async function openPdf(file) {
  const lib = await import(LIB + 'pdf.min.mjs').catch(() => { throw say('Le lecteur de PDF ne s\'est pas chargé. Vérifiez votre connexion.'); }); lib.GlobalWorkerOptions.workerSrc = here('pdf.worker.min.mjs');
  try { return await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), standardFontDataUrl: here('fonts/'), wasmUrl: here('wasm/'), isEvalSupported: false, enableXfa: false }).promise; } catch (e) { throw say(e && e.name === 'PasswordException' ? 'Ce PDF est protégé par un mot de passe.' : 'Ce PDF ne s\'ouvre pas.'); }
}
export async function sendPage(doc, n) {
  const page = await doc.getPage(n), v = page.getViewport({ scale: 1 }), view = page.getViewport({ scale: 1800 / Math.max(v.width, v.height) }), c = canvas(view.width, view.height);
  await page.render({ canvas: c, canvasContext: c.getContext('2d'), viewport: view, background: '#ffffff' }).promise; page.cleanup(); return send(await pack(c, c.width, c.height, false));
}
