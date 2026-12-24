// Dessin d'un tableau sur un canvas. Sert au tableau plein écran, à sa
// miniature en direct dans la salle et à l'export PNG.

const INK = '#1d2138';
const inkOf = (c) => (!c || /^#f{3,8}$/i.test(c) || /^rgba?\(255, ?255, ?255/.test(c) ? INK : c); // d'anciens tableaux étaient sur fond sombre
const FONT = 'Inter, system-ui, sans-serif';

// Modèles : colonnes et cases toutes prêtes, dans un cadre 1600 × 1000.
export const TEMPLATES = {
  retro: { name: 'Rétro', hint: 'Garder, arrêter, essayer', cells: [[0, 0, 533, 1000, 'On garde', '#2f9e8f'], [533, 0, 534, 1000, 'On arrête', '#e4603f'], [1067, 0, 533, 1000, 'On essaie', '#3b6ff0']] },
  swot: { name: 'SWOT', hint: 'Forces, faiblesses, opportunités, menaces', cells: [[0, 0, 800, 500, 'Forces', '#2f9e8f'], [800, 0, 800, 500, 'Faiblesses', '#e4603f'], [0, 500, 800, 500, 'Opportunités', '#3b6ff0'], [800, 500, 800, 500, 'Menaces', '#a25bd6']] },
  brainstorm: { name: 'Brainstorm', hint: 'Une question, des idées autour', cells: [[0, 0, 1600, 1000, '', '#c3c9d8']], center: 'Votre question ici' },
  kanban: { name: 'Actions', hint: 'À faire, en cours, fait', cells: [[0, 0, 533, 1000, 'À faire', '#e8a91c'], [533, 0, 534, 1000, 'En cours', '#3b6ff0'], [1067, 0, 533, 1000, 'Fait', '#2f9e8f']] },
  impact: { name: 'Impact / effort', hint: 'Trier ce qui compte', cells: [[0, 0, 800, 500, 'Gros impact, peu d\'effort', '#2f9e8f'], [800, 0, 800, 500, 'Gros impact, gros effort', '#3b6ff0'], [0, 500, 800, 500, 'Petit impact, peu d\'effort', '#e8a91c'], [800, 500, 800, 500, 'Petit impact, gros effort', '#e4603f']] },
};

function wrap(ctx, text, max) {
  const out = [];
  for (const para of String(text).split('\n')) {
    let line = '';
    for (let word of para.split(' ')) {
      while (ctx.measureText(word).width > max && word.length > 1) { // un mot trop long est coupé
        let i = word.length; while (i > 1 && ctx.measureText(word.slice(0, i)).width > max) i--;
        if (line) { out.push(line); line = ''; }
        out.push(word.slice(0, i)); word = word.slice(i);
      }
      const t = line ? line + ' ' + word : word;
      if (ctx.measureText(t).width > max) { out.push(line); line = word; } else line = t;
    }
    out.push(line);
  }
  return out;
}
export function postitText(ctx, p) { // réduit le texte pour qu'il tienne
  let size = 22, lines;
  for (; size > 9; size -= 1) { ctx.font = `600 ${size}px ${FONT}`; lines = wrap(ctx, p.text || '', p.w - 28); if (lines.length * size * 1.28 <= p.h - 38) break; }
  return { size, lines };
}

export function bounds(board) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const inc = (x, y) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  if (board.template && TEMPLATES[board.template]) { inc(0, 0); inc(1600, 1000); }
  for (const s of board.strokes) {
    if (s.type === 'shape') { inc(s.x, s.y); inc(s.x + s.w, s.y + s.h); } else if (s.type === 'circle' && s.circle) { inc(s.circle.cx - s.circle.rx, s.circle.cy - s.circle.ry); inc(s.circle.cx + s.circle.rx, s.circle.cy + s.circle.ry); } else for (const p of s.points || []) inc(p.x, p.y);
  }
  for (const t of board.texts) { inc(t.x, t.y); inc(t.x + String(t.text || '').length * (t.size || 28) * 0.5, t.y + (t.size || 28) * 1.3); }
  for (const p of board.postits) { inc(p.x, p.y); inc(p.x + (p.w || 180), p.y + (p.h || 150)); }
  for (const p of board.images || []) { inc(p.x, p.y); inc(p.x + p.w, p.y + p.h); }
  return x0 === Infinity ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
// Cadrage qui montre tout le contenu.
export function fit(board, w, h, pad) {
  const b = bounds(board) || { x: 0, y: 0, w: 1600, h: 1000 };
  const s = Math.min((w - 2 * pad) / Math.max(b.w, 400), (h - 2 * pad) / Math.max(b.h, 250), 1.4);
  return { s, x: w / 2 - (b.x + b.w / 2) * s, y: h / 2 - (b.y + b.h / 2) * s };
}

export function paintStroke(ctx, s) {
  ctx.strokeStyle = ctx.fillStyle = inkOf(s.color); ctx.lineWidth = s.width || 3; ctx.lineCap = ctx.lineJoin = 'round';
  if (s.type === 'shape') {
    const { x, y, w, h } = s;
    ctx.beginPath();
    if (s.shape === 'ellipse') ctx.ellipse(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, Math.PI * 2);
    else if (s.shape === 'rect') ctx.roundRect(Math.min(x, x + w), Math.min(y, y + h), Math.abs(w), Math.abs(h), 6);
    else {
      ctx.moveTo(x, y); ctx.lineTo(x + w, y + h);
      if (s.shape === 'arrow') { const a = Math.atan2(h, w), L = 10 + ctx.lineWidth * 2.6; for (const d of [2.6, -2.6]) { ctx.moveTo(x + w, y + h); ctx.lineTo(x + w + Math.cos(a + d) * L, y + h + Math.sin(a + d) * L); } }
    }
    ctx.stroke(); return;
  }
  if (s.type === 'circle' && s.circle) {
    const c = s.circle;
    ctx.save(); ctx.globalAlpha = 0.07; ctx.beginPath(); ctx.ellipse(c.cx, c.cy, Math.abs(c.rx), Math.abs(c.ry), 0, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1; ctx.setLineDash([12, 9]); ctx.stroke(); ctx.restore();
    if (c.label) { ctx.font = `700 22px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(c.label, c.cx, c.cy - Math.abs(c.ry) - 8); }
    return;
  }
  const p = s.points || [];
  if (!p.length) return;
  ctx.beginPath(); ctx.moveTo(p[0].x, p[0].y);
  if (p.length === 1) ctx.lineTo(p[0].x + 0.1, p[0].y);
  for (let i = 1; i < p.length - 1; i++) ctx.quadraticCurveTo(p[i].x, p[i].y, (p[i].x + p[i + 1].x) / 2, (p[i].y + p[i + 1].y) / 2);
  if (p.length > 1) ctx.lineTo(p[p.length - 1].x, p[p.length - 1].y);
  ctx.stroke();
}

/* ================= Images ================= */

// Chaque fichier n'est chargé qu'une fois. En attendant, un cadre gris tient sa place.
const cache = new Map(); let root = '', onready = null;
export function imagesFrom(url, ready) { if (url !== root) cache.clear(); root = url; onready = ready; }
export function picture(file) {
  let p = cache.get(file); if (p) return p;
  p = { ok: false, bad: false, tries: 0 }; cache.set(file, p);
  p.done = new Promise((end) => {
    const load = () => {
      const im = new Image(); im.decoding = 'async';
      im.onload = () => { const k = Math.min(1, 440 / Math.max(im.naturalWidth, im.naturalHeight, 1)), c = document.createElement('canvas'); c.width = Math.max(1, im.naturalWidth * k); c.height = Math.max(1, im.naturalHeight * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); p.img = im; p.small = c; p.ok = true; p.bad = false; end(true); if (onready) onready(file); };
      im.onerror = () => { p.bad = true; if (onready) onready(file); if (++p.tries < 4) setTimeout(load, 1500 * p.tries); else end(false); };
      im.src = root + file;
    }; load();
  });
  return p;
}
export const pictures = (board) => Promise.all((board.images || []).map((i) => picture(i.file).done));
function paintImage(ctx, i, scale, thumb) {
  const p = picture(i.file);
  if (p.ok) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(thumb && Math.max(i.w, i.h) * scale < 480 ? p.small : p.img, i.x, i.y, i.w, i.h); return; }
  ctx.fillStyle = '#eceef4'; ctx.fillRect(i.x, i.y, i.w, i.h); if (thumb) return;
  ctx.fillStyle = '#8f97ad'; ctx.font = `600 ${Math.max(12, Math.min(20, i.w / 14))}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(p.bad ? 'Image indisponible' : 'Chargement…', i.x + i.w / 2, i.y + i.h / 2);
}

function paintTemplate(ctx, id) {
  const t = TEMPLATES[id]; if (!t) return;
  for (const [x, y, w, h, title, color] of t.cells) {
    ctx.fillStyle = color; ctx.globalAlpha = 0.06; ctx.beginPath(); ctx.roundRect(x + 8, y + 8, w - 16, h - 16, 18); ctx.fill();
    ctx.globalAlpha = 0.5; ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke(); ctx.globalAlpha = 1;
    ctx.font = `800 26px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'top'; if (title) ctx.fillText(title, x + 32, y + 30);
  }
}
export function paintPostit(ctx, p) {
  const w = p.w || 180, h = p.h || 150;
  ctx.save(); ctx.translate(p.x, p.y);
  ctx.shadowColor = 'rgba(25,30,60,.22)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 5;
  ctx.fillStyle = p.color || '#FFE066'; ctx.beginPath(); ctx.roundRect(0, 0, w, h, 5); ctx.fill();
  ctx.shadowColor = 'transparent';
  if (!p.editing) {
    const f = postitText(ctx, { text: p.text, w, h });
    ctx.fillStyle = '#22253a'; ctx.font = `600 ${f.size}px ${FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    f.lines.forEach((l, i) => ctx.fillText(l, 14, 13 + i * f.size * 1.28));
  }
  ctx.font = `500 11px ${FONT}`; ctx.fillStyle = 'rgba(34,37,58,.62)'; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'; ctx.fillText(p.pseudo || '', 14, h - 10, w - 60);
  if (p.votes) {
    const n = Math.min(p.votes, 6);
    for (let i = 0; i < n; i++) { ctx.beginPath(); ctx.arc(w - 16 - i * 13, h - 14, 5.2, 0, 7); ctx.fillStyle = '#e4603f'; ctx.fill(); }
    if (p.votes > 6) { ctx.fillStyle = '#e4603f'; ctx.font = `800 12px ${FONT}`; ctx.textAlign = 'right'; ctx.fillText('×' + p.votes, w - 16 - 6 * 13, h - 10); }
  }
  ctx.restore();
}

export function paintBoard(ctx, board, view, w, h, o) {
  o = o || {};
  const k = o.dpr || 1;
  ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.fillStyle = '#fcfcfa'; ctx.fillRect(0, 0, w, h);
  if (o.dots) {
    let g = 40; while (g * view.s < 22) g *= 2;
    ctx.fillStyle = 'rgba(40,50,90,.16)';
    for (let x = ((view.x % (g * view.s)) + g * view.s) % (g * view.s); x < w; x += g * view.s) for (let y = ((view.y % (g * view.s)) + g * view.s) % (g * view.s); y < h; y += g * view.s) ctx.fillRect(x - 0.8, y - 0.8, 1.6, 1.6);
  }
  ctx.setTransform(k * view.s, 0, 0, k * view.s, k * view.x, k * view.y);
  for (const i of board.images || []) paintImage(ctx, i, k * view.s, !o.dots && !o.full);
  paintTemplate(ctx, board.template);
  for (const s of board.strokes) if (s.type === 'circle') paintStroke(ctx, s);
  for (const s of board.strokes) if (s.type !== 'circle') paintStroke(ctx, s);
  for (const t of board.texts) {
    if (t.editing) continue;
    ctx.font = `600 ${t.size || 28}px ${FONT}`; ctx.fillStyle = inkOf(t.color); ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    String(t.text || '').split('\n').forEach((l, i) => ctx.fillText(l, t.x, t.y + i * (t.size || 28) * 1.25));
  }
  for (const p of board.postits) paintPostit(ctx, p);
}
// Un tableau entier en image, bien cadré. `units` : sa largeur, en unités du tableau.
export function boardImage(board, side) {
  const b = bounds(board) || { w: 1200, h: 750 }, w = Math.max(700, b.w + 120), h = Math.max(450, b.h + 120), k = Math.min(2, side / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k); c.units = w;
  paintBoard(c.getContext('2d'), board, fit(board, w, h, 60), w, h, { dpr: k, full: true }); return c;
}
export function textBox(ctx, t) {
  ctx.font = `600 ${t.size || 28}px ${FONT}`;
  const lines = String(t.text || '').split('\n');
  return { x: t.x, y: t.y, w: Math.max(20, ...lines.map((l) => ctx.measureText(l).width)), h: lines.length * (t.size || 28) * 1.25 };
}
