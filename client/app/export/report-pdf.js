// Le compte rendu en PDF, page par page.
import { Pdf, Font } from './pdf.js';

const C = { navy: '#0c1629', ink: '#1d2138', soft: '#5f687e', line: '#dde1ea', pale: '#eef1f7', yellow: '#ffde59', bar: '#bccbf4', best: '#ffde59', blue: '#1f3a8b', white: '#ffffff', mute: '#aab6cf' };
const M = 48, FOOT = 52;
let loaded = null;
const fonts = () => loaded || (loaded = Promise.all([['Inter-Regular', '400 $px Inter, system-ui, sans-serif', 'inter-400'], ['Inter-SemiBold', '600 $px Inter, system-ui, sans-serif', 'inter-600'], ['Poppins-Bold', '700 $px Poppins, Inter, sans-serif', 'poppins-700']].map(async ([name, css, file]) => { const r = await fetch(new URL('./fonts/' + file + '.ttf', import.meta.url)); if (!r.ok) throw new Error('police absente'); return [name, css, await r.arrayBuffer()]; })).catch((e) => { loaded = null; throw e; }));

export async function reportPdf(doc) {
  const pdf = new Pdf({ title: doc.title + ', compte rendu', subject: doc.when }), [body, bold, big] = (await fonts()).map((f) => pdf.addFont(new Font(...f)));
  let y = 0, W = 0, H = 0; const page = (w, h) => { const p = pdf.page(w, h); W = p.w; H = p.h; y = M + 4; return p; }, need = (h) => { if (y + h > H - FOOT) page(); }, inner = () => W - 2 * M;
  // Écrit un paragraphe, qui peut passer d'une page à l'autre.
  const para = (text, o) => { o = Object.assign({ font: body, size: 10.5, color: C.ink, x: M, width: inner(), lead: 1.45, after: 6 }, o); for (const l of pdf.wrap(text, o.font, o.size, o.width)) { need(o.size * o.lead); pdf.text(l, o.x, y + o.size, o); y += o.size * o.lead; } y += o.after; };
  const height = (text, font, size, width, lead) => pdf.wrap(text, font, size, width).length * size * (lead || 1.45);

  /* ---- Bandeau ---- */
  page(); const lines = pdf.wrap(doc.title, big, 27, inner()).slice(0, 3), top = 112 + lines.length * 34 + 34; pdf.rect(0, 0, W, top, C.navy); pdf.rect(0, top, W, 4, C.yellow);
  if (doc.logo) pdf.image(pdf.canvas(doc.logo), M - 2, 30, 84, 84 * doc.logo.height / doc.logo.width);
  const k = 'COMPTE RENDU'; pdf.text(k, W - M - pdf.measure(k, bold, 9.5), 54, { font: bold, size: 9.5, color: C.yellow }); y = 100; for (const l of lines) { pdf.text(l, M, y + 27, { font: big, size: 27, color: C.white }); y += 34; } pdf.text(doc.when, M, y + 18, { font: body, size: 11.5, color: C.mute }); y = top + 26;
  if (doc.people.length) { para('Autour de la table', { font: bold, size: 9.5, color: C.soft, after: 1 }); para(doc.people.join(', '), { size: 11, after: 8 }); }

  const upright = () => { if (W > H) page(); }; // après une page couchée, on se redresse
  const title = (t, keep) => { upright(); need(48 + (keep || 40)); y += 16; pdf.rect(M, y, 26, 4, C.yellow, 2); y += 10; pdf.text(t, M, y + 17, { font: big, size: 17, color: C.navy }); y += 32; };
  const DRAW = {
    decisions(l) {
      l.forEach((d, i) => { const h = Math.max(22, height(d.text, bold, 11.5, inner() - 34)); need(h + 8); pdf.rect(M, y, 21, 21, C.navy, 10.5); const n = String(i + 1); pdf.text(n, M + 10.5 - pdf.measure(n, bold, 10.5) / 2, y + 14.3, { font: bold, size: 10.5, color: C.yellow }); y += 2.5; para(d.text, { font: bold, size: 11.5, x: M + 32, width: inner() - 34, after: 0 }); y = Math.max(y, y - h + 22) + 7; });
    },
    steps(l) {
      l.forEach((s, i) => { const w = inner() - 170, h = Math.max(20, height(s.title, bold, 10.5, w - 30) + 9); need(h); if (i % 2 === 0) pdf.rect(M, y, inner(), h, C.pale, 5); pdf.text(String(i + 1), M + 11, y + 14.6, { font: bold, size: 10, color: C.soft }); const y0 = y; y += 3.8; for (const t of pdf.wrap(s.title, bold, 10.5, w - 30)) { pdf.text(t, M + 30, y + 10.5, { font: bold, size: 10.5, color: C.ink }); y += 10.5 * 1.45; } const r = s.info; pdf.text(r, W - M - 11 - pdf.measure(r, body, 9.5), y0 + 14.4, { font: body, size: 9.5, color: C.soft }); y = y0 + h + 2; });
    },
    votes(l) {
      for (const v of l) {
        const wide = inner(), left = 190, q = height(v.question, bold, 12, wide), rows = v.options.map((o) => { const t = pdf.wrap(o.text, body, 10, left - 14); return { o, t, h: Math.max(20, t.length * 13.5 + 7) }; }); need(Math.min(q + rows.reduce((s, r) => s + r.h, 0) + 34, H - M - FOOT - 60)); para(v.question, { font: bold, size: 12, after: 5 });
        for (const r of rows) { need(r.h); r.t.forEach((t, i) => pdf.text(t, M, y + 12.5 + i * 13.5, { font: body, size: 10, color: C.ink })); const bw = wide - left - 34; pdf.rect(M + left, y + 3, bw, 13, C.pale, 3); if (r.o.votes) pdf.rect(M + left, y + 3, Math.max(5, bw * r.o.part), 13, r.o.best ? C.best : C.bar, 3); const n = String(r.o.votes); pdf.text(n, W - M - pdf.measure(n, bold, 11), y + 13.6, { font: bold, size: 11, color: C.ink }); y += r.h; }
        para(v.foot, { size: 9, color: C.soft, after: 15 });
      }
    },
    boards(l) {
      l.forEach((b, n) => {
        const im = pdf.jpeg(b.jpeg, b.w, b.h), land = b.wide && b.w / b.h > 1.15;
        if (land) { page(841.89, 595.28); para(b.name, { font: bold, size: 13, after: 8 }); const s = Math.min(inner() / b.w, (H - FOOT - y - 4) / b.h); frame(im, M + (inner() - b.w * s) / 2, b.w * s, b.h * s); } else { upright(); const s = Math.min(inner() / b.w, 430 / b.h), h = b.h * s; if (n) y += 8; need(h + 34); para(b.name, { font: bold, size: 13, after: 6 }); frame(im, M, b.w * s, h); }
        if (!b.items.length) return; need(40); y += 6; para(b.items.some((q) => q.votes) ? 'Ce qui est écrit, du plus voté au moins voté' : 'Ce qui est écrit', { font: bold, size: 9.5, color: C.soft, after: 4 }); bullets(b.items);
      });
    },
    notes(l) { for (const n of l) { need(50); para(n.name, { font: bold, size: 12, after: 3 }); para(n.text, { after: 13 }); } },
    chat(l) { for (const m of l) { need(18); const w = pdf.text(m.who, M, y + 10, { font: bold, size: 9.5, color: C.ink }); pdf.text(m.time, w + 7, y + 10, { font: body, size: 8.5, color: C.soft }); y += 13.5; para(m.text, { size: 10, after: 6 }); } },
  };
  const frame = (im, x, w, h) => { pdf.rect(x - 0.8, y - 0.8, w + 1.6, h + 1.6, C.line); pdf.image(im, x, y, w, h); y += h + 10; };
  const bullets = (l) => { for (const q of l) { const tag = q.votes ? q.votes + (q.votes > 1 ? ' votes' : ' vote') : '', tw = tag ? pdf.measure(tag, bold, 8.5) + 14 : 0, by = q.who ? '  ' + q.who : '', w = inner() - 14 - (tw ? tw + 10 : 0), ls = pdf.wrap(q.text + by, body, 10.5, w); need(Math.min(3, ls.length) * 15); pdf.rect(M + 2, y + 5.6, 4, 4, C.blue, 2); if (tag) { pdf.rect(W - M - tw, y, tw, 15, C.yellow, 7.5); pdf.text(tag, W - M - tw + 7, y + 10.6, { font: bold, size: 8.5, color: C.navy }); } const last = ls.length - 1; ls.forEach((t, i) => { need(15); const own = by && i === last && t.endsWith(q.who) ? t.slice(0, t.length - q.who.length) : t, x = pdf.text(own, M + 14, y + 10.8, { font: body, size: 10.5, color: C.ink }); if (own !== t) pdf.text(q.who, x, y + 10.8, { font: body, size: 9, color: C.soft }); y += 15; }); y += 2.5; } };

  for (const s of doc.sections) { title(s.title, s.kind === 'boards' && !(s.list[0].wide && s.list[0].w / s.list[0].h > 1.15) ? Math.min(430, inner() / s.list[0].w * s.list[0].h) + 40 : 40); DRAW[s.kind](s.list); }
  if (!doc.sections.length) para('Rien n\'a encore été noté.', { color: C.soft });
  pdf.pages.forEach((p, i) => { pdf.cur = p; const t = (i + 1) + ' / ' + pdf.pages.length, name = pdf.wrap(doc.title, body, 8.5, p.w - 2 * M - 160)[0]; pdf.text(name, M, p.h - 24, { font: body, size: 8.5, color: C.soft }); pdf.text(t, p.w - M - pdf.measure(t, body, 8.5), p.h - 24, { font: body, size: 8.5, color: C.soft }); });
  return pdf.save();
}
