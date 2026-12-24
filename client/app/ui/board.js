// Le tableau en grand : dessiner, écrire, coller, voter, à plusieurs en même temps.

import { S, bus, person, boardIdOf, Environments, Space, CONSTANTS } from '../state.js';
import { ask, emit, emitLive } from '../net.js';
import { boardData, boardChanged } from '../game.js';
import { paintBoard, paintStroke, fit, bounds, postitText, textBox, pictures, TEMPLATES } from '../board-paint.js';
import { el, fill, uid, clamp, throttle, debounce, download, isTyping, plural } from '../util.js';
import { isPdf, isImage, sendImage, openPdf, sendPage, pagesOf, PAGES_AT_ONCE } from './board-files.js';
import { ic, iconButton, toast, confirm, ask as prompt, menu, closeMenu, choice } from './kit.js';

const TOOLS = [['cursor', 'cursor', 'Choisir et déplacer, un ou plusieurs éléments', 'V'], ['hand', 'hand', 'Se déplacer dans le tableau', 'H'], ['postit', 'note', 'Post-it', 'N'], ['pen', 'pen', 'Dessiner', 'P'], ['text', 'text', 'Écrire', 'T'], ['rect', 'rect', 'Rectangle', 'R'], ['ellipse', 'radius', 'Ellipse', 'O'], ['arrow', 'arrow', 'Flèche', 'F'], ['line', 'line', 'Trait droit', 'L'], ['circle', 'group', 'Entourer un groupe', 'G'], ['eraser', 'eraser', 'Gomme', 'E'], ['image', 'image', 'Coller une image ou un PDF', 'I']];
const CURSOR = { cursor: 'default', hand: 'grab', text: 'text', eraser: 'cell', postit: 'copy' }, KINDS = ['strokes', 'texts', 'postits', 'images'], BLUE = '#3b6ff0', r1 = (v) => Math.round(v * 10) / 10;
const union = (l) => { const x = Math.min(...l.map((b) => b.x)), y = Math.min(...l.map((b) => b.y)); return { x, y, w: Math.max(...l.map((b) => b.x + b.w)) - x, h: Math.max(...l.map((b) => b.y + b.h)) - y }; };
const INKS = ['#1d2138', '#3b6ff0', '#2f9e8f', '#e4603f', '#a25bd6', '#e8a91c'], PAPERS = ['#FFE066', '#FF9F7D', '#9AD6C4', '#A9C4F5', '#E3B5EE', '#F3EFE6'];
const EMPTY = 'Collez un premier post-it, prenez le crayon, ou déposez une image. Tout est gardé, même quand la salle se vide.';

export class Board {
  constructor(root) {
    this.cv = el('canvas'); this.ctx = this.cv.getContext('2d'); this.view = { x: 0, y: 0, s: 1 }; this.tool = 'postit'; this.ink = INKS[0]; this.paper = PAPERS[0]; this.width = 4;
    this.live = new Map(); this.undoStack = []; this.redoStack = []; this.votes = 0; this.isolated = false; this.picked = [];
    this.title = el('button.board-title', { title: 'Renommer', onclick: () => this.rename() }); this.users = el('div.board-users'); this.hint = el('div.board-hint', {}, EMPTY); this.cursors = el('div.board-cursors');
    this.tools = el('div.board-tools', { role: 'toolbar' }, TOOLS.map(([id, i, label, k]) => el('button', { type: 'button', title: label + ' (' + k + ')', 'aria-label': label, data: { t: id }, onclick: () => (id === 'image' ? this.browse() : this.pick(id)) }, ic(i, 20))));
    this.file = el('input', { type: 'file', accept: 'image/*,application/pdf', multiple: true, hidden: true, onchange: () => { this.addFiles([...this.file.files]); this.file.value = ''; } }); this.busy = el('div.board-busy', { hidden: true, role: 'status' });
    this.colors = el('div.board-colors'); this.widths = choice([[2, el('i', { style: { '--s': '4px' } }), 'Fin'], [4, el('i', { style: { '--s': '7px' } }), 'Moyen'], [10, el('i', { style: { '--s': '13px' } }), 'Épais']], 4, (v) => { this.width = v; }, 'widths');
    this.zoomLabel = el('button', { title: 'Tout voir', onclick: () => this.fitAll() });
    this.voteLabel = el('span.board-votes'); this.sel = el('div.board-sel', { hidden: true });
    this.stage = el('div.board-stage', {}, this.cv, this.hint, this.cursors, this.sel, this.file, this.busy, el('div.board-drop', {}, ic('image', 30), 'Déposez vos images ou vos PDF ici'));
    this.undoB = iconButton('undo', 'Annuler (Ctrl+Z)', () => this.undo()); this.redoB = iconButton('redo', 'Rétablir', () => this.redo());
    this.iso = el('button.btn.sm', { title: 'Réfléchir seul : les post-it des autres sont cachés pour vous', onclick: () => { this.isolated = !this.isolated; this.iso.classList.toggle('on', this.isolated); this.paint(); toast(this.isolated ? 'Vous ne voyez plus que vos post-it. Personne d\'autre n\'est affecté.' : 'Tous les post-it sont de retour.'); } }, ic('eyeOff', 16), 'Isoloir');
    this.root = el('div.board', { hidden: true, role: 'dialog', 'aria-label': 'Tableau' },
      el('header', {}, this.title, this.users, el('span.grow'), this.voteLabel, this.iso, el('button.btn.sm', { onclick: (e) => this.templates(e.currentTarget) }, ic('template', 16), 'Modèles'), iconButton('download', 'Télécharger en image', () => this.png()), iconButton('trash', 'Tout effacer', () => this.clear()), el('button.btn.primary.sm', { onclick: () => this.close() }, 'Revenir à la salle')),
      this.stage, this.top = el('div.board-top'), this.tools, this.colors, el('div.board-zoom', {}, this.undoB, this.redoB, el('i.sep'), iconButton('minus', 'Dézoomer', () => this.zoom(1 / 1.25)), this.zoomLabel, iconButton('plus', 'Zoomer', () => this.zoom(1.25))));
    root.append(this.root);
    this.sendLive = throttle((x, y, stroke) => emitLive('board-live', { boardId: this.id, x, y, stroke }), 60);
    this.bind();
    bus.on('board-put', (d) => this.changed(d)); bus.on('board-remove', (d) => this.changed(d)); for (const e of ['board-put-many', 'board-remove-many', 'board-shift']) bus.on(e, (d) => this.changed(d)); bus.on('picture', () => this.paint()); bus.on('board-cleared', (d) => { if (d.boardId === this.id) { this.undoStack = []; this.redoStack = []; } this.changed(d); }); bus.on('board-meta', (d) => { this.changed(d); if (d.boardId !== this.id) return; this.name(); if (d.template && !this.drag && !this.editing && JSON.stringify(this.view) === this.framed) this.fitAll(); });
    bus.on('board-users', (d) => { if (d.boardId === this.id) this.who(d.users); });
    bus.on('board-live', (d) => { if (d.boardId !== this.id) return; d.at = performance.now(); this.live.set(d.from, d); this.paint(); });
    bus.on('rejoined', () => { if (this.id) this.load(); });
    addEventListener('resize', () => { if (this.id) this.size(); });
    setInterval(() => { if (!this.id) return; let c = false; for (const [k, d] of this.live) if (performance.now() - d.at > 4000) { this.live.delete(k); c = true; } if (c) this.paint(); }, 1000);
  }
  get data() { return boardData(this.id); }
  // La sélection : une liste. `selected` est l'élément choisi quand il est seul.
  get selected() { return this.picked.length === 1 ? this.picked[0] : null; }
  set selected(r) { this.picked = r ? [{ kind: r.kind, id: r.id }] : []; }
  select(refs) { this.picked = refs.map((r) => ({ kind: r.kind, id: r.id })); this.palette(); this.paint(); }
  isPicked(r) { return this.picked.some((q) => q.id === r.id && q.kind === r.kind); }
  chosen() { return this.picked.map((r) => ({ kind: r.kind, item: this.get(r) })).filter((q) => q.item); }
  async open(item) {
    this.close(true); this.id = boardIdOf(item); this.item = item; const d = Environments.furnitureTypes[item.type];
    this.root.hidden = false; document.body.dataset.modal = 'board'; document.body.classList.add('boarding'); bus.emit('board-shown', this.top); this.picked = []; this.undoStack = []; this.redoStack = []; this.live.clear();
    this.pick(d.isPostItBoard ? 'postit' : 'pen'); this.name(); this.size(); await this.load(); this.fitAll(true);
  }
  async load() { const id = this.id, r = await ask('board-open', { boardId: id }); if (id !== this.id) return; if (r.error) { toast('Ce tableau ne s\'ouvre pas pour le moment.', { kind: 'bad' }); this.close(); return; } S.boards.set(id, r.board); this.votes = r.votesUsed || 0; this.who(r.users); this.name(); this.paint(); boardChanged(id); }
  close(quiet) { if (!this.id) return; this.commit(); emit('board-close', { boardId: this.id }); this.id = null; this.root.hidden = true; delete document.body.dataset.modal; document.body.classList.remove('boarding'); if (!quiet) bus.emit('board-closed'); }
  name() { const d = Environments.furnitureTypes[this.item.type]; this.title.textContent = this.data.title || this.item.label || d.name; }
  async rename() { const v = await prompt({ title: 'Nommer ce tableau', value: this.title.textContent, max: 60 }); if (v && this.id) { this.data.title = v; this.name(); ask('board-meta', { boardId: this.id, title: v }); } }
  who(ids) { fill(this.users, ids.filter((i) => i !== S.me.id).map(person).filter(Boolean).map((p) => el('span', { title: p.pseudo, style: { background: p.look.colors.shirt } }, p.pseudo.slice(0, 1).toUpperCase()))); }
  changed(d) { if (d.boardId !== this.id) return; if (d.from && d.kind) { const l = this.live.get(d.from); if (l) l.stroke = null; } this.paint(); }

  /* ---- Vue ---- */
  size() { const r = this.stage.getBoundingClientRect(), k = Math.min(2, devicePixelRatio || 1); this.w = r.width; this.h = r.height; this.k = k; this.cv.width = r.width * k; this.cv.height = r.height * k; this.paint(); }
  fitAll(first) { const b = bounds(this.data); if (!b && first !== undefined) { const s = Math.min(this.w / 1250, this.h / 780); this.view = { s, x: this.w / 2 - 600 * s, y: this.h / 2 - 375 * s }; } else this.view = fit(this.data, this.w, this.h, Math.min(110, this.w * 0.09)); this.framed = JSON.stringify(this.view); this.paint(); }
  zoom(f, x, y) { const v = this.view, s = clamp(v.s * f, 0.12, 5); x = x === undefined ? this.w / 2 : x; y = y === undefined ? this.h / 2 : y; v.x = x - (x - v.x) * s / v.s; v.y = y - (y - v.y) * s / v.s; v.s = s; this.paint(); }
  at(e) { const r = this.cv.getBoundingClientRect(); return { x: (e.clientX - r.left - this.view.x) / this.view.s, y: (e.clientY - r.top - this.view.y) / this.view.s }; }
  paint() { if (this.raf || !this.id) return; this.raf = requestAnimationFrame(() => { this.raf = 0; if (this.id) this.draw(); }); }
  draw() {
    const b = this.data, shown = this.isolated ? Object.assign({}, b, { postits: b.postits.filter((p) => p.pseudo === S.me.pseudo) }) : b;
    paintBoard(this.ctx, shown, this.view, this.w, this.h, { dpr: this.k, dots: true }); this.picked = this.picked.filter((r) => this.get(r)); this.outline();
    if (this.draft) paintStroke(this.ctx, this.draft);
    for (const d of this.live.values()) if (d.stroke) paintStroke(this.ctx, d.stroke);
    this.hint.hidden = !!(b.strokes.length || b.texts.length || b.postits.length || b.images.length || b.template || this.draft || this.editing);
    fill(this.cursors, [...this.live.values()].map((d) => { const p = person(d.from); return p && typeof d.x === 'number' ? el('div', { style: { transform: `translate(${d.x * this.view.s + this.view.x}px, ${d.y * this.view.s + this.view.y}px)`, '--c': p.look.colors.shirt } }, ic('cursor', 18), el('span', {}, p.pseudo)) : null; }));
    this.zoomLabel.textContent = Math.round(this.view.s * 100) + ' %'; this.undoB.disabled = !this.undoStack.length; this.redoB.disabled = !this.redoStack.length;
    const left = 3 - this.votes; this.voteLabel.textContent = b.postits.length ? (left > 0 ? left + ' vote' + (left > 1 ? 's' : '') + ' à poser' : 'Votes posés') : '';
    this.selBar();
  }
  outline() {
    const g = this.ctx, k = this.view.s, l = this.chosen(), frame = (b, m) => g.strokeRect(b.x - m, b.y - m, b.w + 2 * m, b.h + 2 * m); g.strokeStyle = BLUE;
    if (l.length && !this.editing) {
      const boxes = l.map((q) => this.box(q.kind, q.item)); g.lineWidth = 2 / k; if (l.length === 1 && l[0].item.locked) g.setLineDash([6 / k, 5 / k]); boxes.forEach((b, i) => frame(b, l[i].kind === 'postits' || l[i].kind === 'images' ? 1 / k : 6 / k)); g.setLineDash([]);
      if (boxes.length > 1) { g.lineWidth = 1 / k; g.setLineDash([6 / k, 5 / k]); frame(union(boxes), 12 / k); g.setLineDash([]); }
      const h = this.grab(); if (h) { g.fillStyle = '#fff'; g.lineWidth = 2 / k; g.beginPath(); g.arc(h.x, h.y, 6.5 / k, 0, 7); g.fill(); g.stroke(); }
    }
    const d = this.drag; if (d && d.frame && d.to) { const b = this.span(d); g.fillStyle = 'rgba(59,111,240,.09)'; g.fillRect(b.x, b.y, b.w, b.h); g.lineWidth = 1.5 / k; frame(b, 0); }
  }
  span(d) { return { x: Math.min(d.frame.x, d.to.x), y: Math.min(d.frame.y, d.to.y), w: Math.abs(d.to.x - d.frame.x), h: Math.abs(d.to.y - d.frame.y) }; }
  // Poignée du coin : un post-it ou une image, seul.
  grab() { const r = this.selected, it = r && this.get(r); if (!it || it.locked || (r.kind !== 'postits' && r.kind !== 'images')) return null; const b = this.box(r.kind, it); return { x: b.x + b.w, y: b.y + b.h }; }
  pick(t) { this.commit(); this.tool = t; if (t !== 'cursor') this.picked = []; for (const b of this.tools.children) b.classList.toggle('on', b.dataset.t === t); this.pickCursor(); this.palette(); this.paint(); }
  palette() {
    const l = this.chosen(), notes = l.some((q) => q.kind === 'postits'), inks = l.some((q) => q.kind === 'texts' || q.kind === 'strokes'), paper = this.tool === 'postit' || notes, list = paper ? PAPERS : INKS;
    const one = l.length && l.filter((q) => (paper ? q.kind === 'postits' : q.kind !== 'images')).map((q) => q.item.color), now = one && one.length && one.every((c) => c === one[0]) ? one[0] : l.length ? null : paper ? this.paper : this.ink;
    fill(this.colors, choice(list.map((c) => [c, el('i', { style: { background: c } }), c]), now, (v) => { if (paper) this.paper = v; else this.ink = v; const c = this.chosen().filter((q) => (paper ? q.kind === 'postits' : q.kind === 'texts' || q.kind === 'strokes') && q.item.color !== v); if (c.length) this.putMany(c.map((q) => ({ kind: q.kind, item: Object.assign({}, q.item, { color: v }) })), c); }, 'swatches col'), !paper && ['pen', 'rect', 'ellipse', 'arrow', 'line'].includes(this.tool) ? this.widths : null);
    this.colors.hidden = this.tool === 'eraser' || this.tool === 'hand' || (this.tool === 'cursor' && !notes && !inks);
  }
  selBar() {
    const l = this.chosen(); if (!l.length || this.drag || this.editing) { this.sel.hidden = true; return; }
    const box = union(l.map((q) => this.box(q.kind, q.item))), v = this.view, one = l.length === 1 ? l[0] : null; this.sel.hidden = false; const k = l.map((q) => q.item.id).join() + (one ? (one.item.votes || 0) + '/' + this.votes + !!one.item.locked : '');
    if (this.sel.dataset.k !== k) { this.sel.dataset.k = k; fill(this.sel, one ? this.barFor(one.kind, one.item) : [el('span.count', {}, plural(l.length, 'élément')), l.filter((q) => q.kind !== 'strokes').length > 1 ? el('button.txt', { type: 'button', title: 'Aligner en grille', onclick: () => this.tidy() }, ic('tidy', 17), 'Ranger') : null, iconButton('copy', 'Dupliquer (Ctrl+D)', () => this.double()), iconButton('trash', 'Supprimer (Suppr)', () => this.del())]); }
    const mid = this.sel.offsetWidth / 2 + 8; this.sel.style.transform = `translate(${clamp((box.x + box.w / 2) * v.s + v.x, Math.min(mid, this.w / 2), Math.max(this.w - mid, this.w / 2))}px, ${clamp(box.y * v.s + v.y - (one ? 12 : 22), 54, this.h - 60)}px) translate(-50%, -100%)`;
  }
  barFor(kind, s) {
    const cur = () => this.get({ kind, id: s.id }) || s, copy = iconButton('copy', 'Dupliquer (Ctrl+D)', () => this.double()), bin = iconButton('trash', 'Supprimer (Suppr)', () => this.del()), size = (f) => () => this.scale(kind, cur(), f), two = kind === 'strokes' ? null : [iconButton('minus', 'Réduire', size(0.85)), iconButton('plus', 'Agrandir', size(1.18))];
    if (s.locked) return [el('button.txt', { type: 'button', title: 'La rendre de nouveau déplaçable', onclick: () => this.lock(cur(), false) }, ic('unlock', 17), 'Libérer l\'image')];
    if (kind === 'images') return [two, el('button.txt', { type: 'button', title: 'Elle ne bouge plus : on peut coller des post-it dessus et les déplacer', onclick: () => this.lock(cur(), true) }, ic('lock', 17), 'Fixer au fond'), copy, bin];
    if (kind === 'postits') return [el('button.vote', { title: 'Donner un vote', disabled: this.votes >= 3, onclick: () => this.vote(cur(), 1) }, '+1'), s.votes ? el('button.vote', { title: 'Reprendre un vote', onclick: () => this.vote(cur(), -1) }, '−1') : null, iconButton('edit', 'Modifier', () => this.edit(kind, cur())), two, copy, bin];
    return [kind === 'texts' ? iconButton('edit', 'Modifier', () => this.edit(kind, cur())) : null, two, copy, bin];
  }
  async vote(s, d) { const r = await ask('board-vote', { boardId: this.id, id: s.id, delta: d }); if (r.success) { this.votes = r.used === undefined ? clamp(this.votes + d, 0, 3) : r.used; this.paint(); } else toast(d > 0 ? 'Vous avez posé vos trois votes. Reprenez-en un pour le déplacer.' : 'Ce vote n\'est pas le vôtre.'); }
  scale(kind, s, f) { const n = Object.assign({}, s); if (kind === 'texts') n.size = clamp(s.size * f, 10, 200); else if (kind === 'postits') { n.w = clamp(s.w * f, 110, 700); n.h = clamp(s.h * f, 90, 600); } else { const k = clamp(s.w * f, 60, 5000) / s.w; n.w = s.w * k; n.h = s.h * k; } this.put(kind, n, s); }
  lock(s, on) { this.put('images', Object.assign({}, s, { locked: on || undefined }), s); if (on) { this.picked = []; toast('Image fixée au fond. Un clic dessus pour la libérer.', { icon: 'lock' }); } }

  /* ---- Éléments ---- */
  get(r) { return this.data[r.kind].find((o) => o.id === r.id); }
  box(kind, s) {
    if (kind === 'images') return { x: s.x, y: s.y, w: s.w, h: s.h }; if (kind === 'postits') return { x: s.x, y: s.y, w: s.w || 180, h: s.h || 150 }; if (kind === 'texts') { this.ctx.save(); const b = textBox(this.ctx, s); this.ctx.restore(); return b; }
    if (s.type === 'shape') return { x: Math.min(s.x, s.x + s.w), y: Math.min(s.y, s.y + s.h), w: Math.abs(s.w), h: Math.abs(s.h) }; if (s.type === 'circle') return { x: s.circle.cx - s.circle.rx, y: s.circle.cy - s.circle.ry, w: 2 * s.circle.rx, h: 2 * s.circle.ry };
    const xs = s.points.map((p) => p.x), ys = s.points.map((p) => p.y), x = Math.min(...xs), y = Math.min(...ys); return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  hit(p) {
    const b = this.data, inside = (q, m) => p.x >= q.x - m && p.x <= q.x + q.w + m && p.y >= q.y - m && p.y <= q.y + q.h + m, m = 7 / this.view.s;
    for (let i = b.postits.length - 1; i >= 0; i--) if ((!this.isolated || b.postits[i].pseudo === S.me.pseudo) && inside(this.box('postits', b.postits[i]), 0)) return { kind: 'postits', id: b.postits[i].id };
    for (let i = b.texts.length - 1; i >= 0; i--) if (inside(this.box('texts', b.texts[i]), m)) return { kind: 'texts', id: b.texts[i].id };
    for (let i = b.strokes.length - 1; i >= 0; i--) { const s = b.strokes[i]; if (this.near(s, p, m + (s.width || 3) / 2)) return { kind: 'strokes', id: s.id }; }
    for (let i = b.images.length - 1; i >= 0; i--) if (inside(b.images[i], 0)) return { kind: 'images', id: b.images[i].id, locked: !!b.images[i].locked };
    return null;
  }
  near(s, p, m) {
    const seg = (a, b) => { const dx = b.x - a.x, dy = b.y - a.y, t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1); return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy) < m; };
    if (s.type === 'shape') { const { x, y, w, h } = s; if (s.shape === 'line' || s.shape === 'arrow') return seg({ x, y }, { x: x + w, y: y + h }); if (s.shape === 'ellipse') { const q = Math.hypot((p.x - x - w / 2) / (w / 2 || 1), (p.y - y - h / 2) / (h / 2 || 1)); return Math.abs(q - 1) * Math.min(Math.abs(w), Math.abs(h)) / 2 < m; } const c = [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }]; return c.some((a, i) => seg(a, c[(i + 1) % 4])); }
    if (s.type === 'circle') { const c = s.circle, q = Math.hypot((p.x - c.cx) / (c.rx || 1), (p.y - c.cy) / (c.ry || 1)); return Math.abs(q - 1) * Math.min(c.rx, c.ry) < m * 1.4; }
    if (s.points.length === 1) return Math.hypot(p.x - s.points[0].x, p.y - s.points[0].y) < m; for (let i = 1; i < s.points.length; i++) if (seg(s.points[i - 1], s.points[i])) return true; return false;
  }
  put(kind, it, before, quiet) { return this.putMany([{ kind, item: it }], before && [{ kind, item: before }], quiet); }
  // Tout passe ici : un geste, un message, un seul « annuler ».
  async putMany(list, before, quiet) {
    const id = this.id, data = this.data, fresh = [];
    for (const q of list) { const l = data[q.kind], i = l.findIndex((o) => o.id === q.item.id); if (i < 0) { l.push(q.item); fresh.push(q); continue; } if (q.kind === 'postits') q.item = Object.assign({}, q.item, { votes: l[i].votes || 0 }); l[i] = q.item; }
    if (!quiet) this.record(['put', list], before ? ['put', before] : ['del', list]);
    this.paint(); boardChanged(id);
    for (let i = 0; i < list.length; i += 100) {
      const part = list.slice(i, i + 100), r = part.length === 1 ? await ask('board-put', { boardId: id, kind: part[0].kind, item: part[0].item }) : await ask('board-put-many', { boardId: id, items: part });
      if (r.error) { toast(r.error === 'refused' ? 'Ce tableau est plein.' : 'Non enregistré : connexion perdue.', { kind: 'bad' }); const b = boardData(id); for (const q of part) if (fresh.includes(q)) b[q.kind] = b[q.kind].filter((o) => o.id !== q.item.id); boardChanged(id); this.paint(); return false; }
      // Un post-it remis après une suppression retrouve ses votes : le serveur les a gardés.
      for (const q of r.items || (r.item ? [{ kind: part[0].kind, item: r.item }] : [])) if (q.kind === 'postits') { const o = boardData(id).postits.find((n) => n.id === q.item.id); if (o && (o.votes || 0) !== (q.item.votes || 0)) { o.votes = q.item.votes; this.paint(); } }
    }
    return true;
  }
  remove(kind, it, quiet) { this.removeMany([{ kind, item: it }], quiet); }
  removeMany(list, quiet) {
    if (!list.length) return; const gone = new Set(list.map((q) => q.item.id)), refs = list.map((q) => ({ kind: q.kind, id: q.item.id })), votes = list.some((q) => q.item.votes);
    for (const k of KINDS) this.data[k] = this.data[k].filter((o) => !gone.has(o.id)); this.picked = this.picked.filter((r) => !gone.has(r.id)); if (!quiet) this.record(['del', list], ['put', list]);
    const id = this.id; for (let i = 0; i < refs.length; i += 500) ask('board-remove-many', { boardId: id, refs: refs.slice(i, i + 500) }).then((r) => { if (r.error) toast('Non enregistré : connexion perdue.', { kind: 'bad' }); }); if (votes) this.recount(); this.palette(); this.paint(); boardChanged(id);
  }
  async recount() { const id = this.id, r = await ask('board-open', { boardId: id }); if (r.success && id === this.id) { this.votes = r.votesUsed || 0; this.paint(); } }
  shiftAll(refs, dx, dy) { Space.shiftMany(this.data, refs, dx, dy); this.paint(); boardChanged(this.id); return this.shiftOut(refs, dx, dy); }
  del() { const l = this.chosen().filter((q) => !q.item.locked); this.removeMany(l); if (l.length > 1) toast(plural(l.length, 'élément') + ' supprimés.', { action: { label: 'Annuler', run: () => { if (this.id) this.undo(); } } }); }
  double() { const l = this.chosen().map((q) => ({ kind: q.kind, item: Object.assign(Space.shiftItem(q.kind, JSON.parse(JSON.stringify(q.item)), 24, 24), { id: uid('b') }, q.kind === 'postits' ? { votes: 0, pseudo: S.me.pseudo } : {}) })); if (!l.length) return; this.putMany(l); this.select(l.map((q) => ({ kind: q.kind, id: q.item.id }))); }
  // Ranger : une grille qui respecte l'ordre de lecture.
  tidy() {
    const l = this.chosen().filter((q) => q.kind !== 'strokes' && !q.item.locked).map((q) => Object.assign({ b: this.box(q.kind, q.item) }, q)); if (l.length < 2) return;
    const at = union(l.map((q) => q.b)), hs = l.map((q) => q.b.h).sort((a, b) => a - b), step = hs[hs.length >> 1] * 0.6, rows = []; l.sort((a, b) => a.b.y + a.b.h / 2 - b.b.y - b.b.h / 2); for (const q of l) { const c = q.b.y + q.b.h / 2, r = rows[rows.length - 1]; if (r && c - r.c < step) r.l.push(q); else rows.push({ c, l: [q] }); }
    const flat = rows.flatMap((r) => r.l.sort((a, b) => a.b.x - b.b.x)), cols = Math.min(flat.length, Math.max(2, Math.ceil(Math.sqrt(flat.length * 1.35)))), w = Math.max(...l.map((q) => q.b.w)) + 18, next = []; let y = at.y;
    for (let i = 0; i < flat.length; i += cols) { const row = flat.slice(i, i + cols); row.forEach((q, k) => next.push({ kind: q.kind, item: Space.shiftItem(q.kind, q.item, at.x + k * w - q.b.x, y - q.b.y) })); y += Math.max(...row.map((q) => q.b.h)) + 18; }
    this.putMany(next, flat.map((q) => ({ kind: q.kind, item: q.item })));
  }
  record(redo, undo) { this.undoStack.push({ redo, undo }); if (this.undoStack.length > 100) this.undoStack.shift(); this.redoStack = []; }
  replay([w, l, dx, dy]) { if (w === 'put') this.putMany(l.slice(), null, true); else if (w === 'del') this.removeMany(l, true); else this.shiftAll(l, dx, dy); }
  undo() { this.commit(); const o = this.undoStack.pop(); if (!o) return; this.replay(o.undo); this.redoStack.push(o); this.palette(); this.paint(); }
  redo() { const o = this.redoStack.pop(); if (!o) return; this.replay(o.redo); this.undoStack.push(o); this.palette(); this.paint(); }

  /* ---- Images et PDF ---- */
  browse() { this.commit(); this.file.click(); }
  async addFiles(files, at) {
    const id = this.id, good = files.filter((f) => isPdf(f) || isImage(f)); if (!id || !files.length) return;
    if (good.length < files.length) toast(/\.(docx?|pptx?|xlsx?|odt|odp|key|pages)$/i.test((files.find((f) => !good.includes(f)) || {}).name || '') ? 'Enregistrez ce document en PDF, puis déposez-le ici.' : 'Seules les images et les PDF se collent sur un tableau.', { time: 6000 });
    if (!good.length) return; if (this.busy.dataset.on) { toast('Un envoi est déjà en cours. Encore un instant.'); return; } let room = CONSTANTS.MAX_WB_IMAGES - this.data.images.length; if (room <= 0) { toast('Ce tableau a déjà ' + CONSTANTS.MAX_WB_IMAGES + ' images. Retirez-en une, ou ouvrez un autre tableau.'); return; }
    this.commit(); const tell = (t) => { this.busy.hidden = !t; this.busy.textContent = t || ''; if (t) this.busy.dataset.on = 1; else delete this.busy.dataset.on; }, done = [], v = this.view; tell('Préparation…');
    const c = at || { x: (this.w / 2 - v.x) / v.s, y: (this.h / 2 - v.y) / v.s }, jobs = []; let errors = 0;
    try {
      for (const f of good) {
        if (!isPdf(f)) { jobs.push([f.name || 'image', () => sendImage(f), 480]); continue; }
        const doc = await openPdf(f).catch((e) => { errors++; toast(e.said ? e.message : 'Ce PDF ne s\'ouvre pas.', { kind: 'bad', time: 6000 }); return null; }); if (!doc) continue; let pages = pagesOf('1-', doc.numPages);
        if (pages.length > 8) { tell(''); const t = await prompt({ title: 'Quelles pages ?', text: '« ' + f.name + ' » a ' + doc.numPages + ' pages. ' + PAGES_AT_ONCE + ' au plus à la fois.', value: '1-' + Math.min(PAGES_AT_ONCE, doc.numPages), placeholder: '1-4, 7', yes: 'Coller' }); if (!t) continue; pages = pagesOf(t, doc.numPages).slice(0, PAGES_AT_ONCE); tell('Préparation…'); }
        for (const n of pages) jobs.push(['page ' + n, () => sendPage(doc, n), 620]);
      }
      if (jobs.length > room) toast('Il reste ' + plural(room, 'place') + ' sur ce tableau : la suite n\'est pas collée.', { time: 6000 }); jobs.length = Math.min(jobs.length, room);
      const full = !at && jobs.length > 1 && bounds(this.data), cols = Math.min(4, Math.ceil(Math.sqrt(jobs.length))); let x = 0, y = 0, low = 0, n = 0, left = 0, top = 0;
      for (const [name, run, wide] of jobs) {
        n++; tell(jobs.length > 1 ? 'Envoi, ' + n + ' sur ' + jobs.length + '…' : 'Envoi de l\'image…'); let r; try { r = await run(); } catch (e) { errors++; if (errors < 4) toast(e.said ? e.message : 'Impossible de coller ' + name + '.', { kind: 'bad', time: 6000 }); continue; }
        if (id !== this.id) { toast('Envoi arrêté : le tableau a été fermé.'); return; }
        const k = Math.min(1, wide / r.w, (wide === 480 ? 480 : 900) / r.h), w = Math.max(60, r.w * k), h = Math.max(40, r.h * k); if (!done.length) { left = c.x - (jobs.length > 1 ? cols * (wide + 28) - 28 : w) / 2; top = c.y - h / 2; if (full) { left = full.x + full.w + 60; top = full.y; } } else if (done.length % cols === 0) { x = 0; y = low + 28; }
        const it = { kind: 'images', item: { id: uid('b'), file: r.file, x: r1(left + x), y: r1(top + y), w: r1(w), h: r1(h), pseudo: S.me.pseudo } }; x += w + 28; low = Math.max(low, y + h); if (!(await this.putMany([it], null, true))) break; done.push(it);
      }
    } finally { tell(''); }
    if (!done.length || id !== this.id) return; this.record(['put', done], ['del', done]); this.pick('cursor'); this.select(done.map((q) => ({ kind: q.kind, id: q.item.id })));
    const b = union(done.map((q) => q.item)), w = this.view; if (b.x * w.s + w.x < 0 || b.y * w.s + w.y < 0 || (b.x + b.w) * w.s + w.x > this.w || (b.y + b.h) * w.s + w.y > this.h) this.fitAll();
    if (jobs.length > 1) toast(plural(done.length, 'image') + (done.length > 1 ? ' collées.' : ' collée.'), { icon: 'image' });
  }

  /* ---- Saisie de texte sur place ---- */
  edit(kind, it, fresh) {
    this.commit(); const orig = fresh ? null : JSON.parse(JSON.stringify(it)); it.editing = true; const v = this.view, p = kind === 'postits';
    const t = el('textarea.board-edit', { value: it.text || '', maxLength: 1000, spellcheck: true, placeholder: p ? 'Une idée par post-it' : 'Votre texte' });
    const lay = () => { t.style.left = it.x * v.s + v.x + 'px'; t.style.top = it.y * v.s + v.y + 'px'; t.style.width = (p ? it.w : Math.max(260, textBox(this.ctx, { text: t.value || 'Votre texte', size: it.size, x: 0, y: 0 }).w + 40)) * v.s + 'px'; t.style.height = (p ? it.h - 22 : (t.value.split('\n').length) * it.size * 1.25 + 8) * v.s + 'px'; const f = p ? postitText(this.ctx, { text: t.value, w: it.w, h: it.h }).size : it.size; t.style.font = `600 ${f * v.s}px/1.28 Inter, sans-serif`; t.style.padding = p ? `${11 * v.s}px ${14 * v.s}px 0` : '0'; t.style.color = p ? '#22253a' : it.color; };
    t.addEventListener('input', () => { this.ctx.save(); lay(); this.ctx.restore(); }); t.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey || (p && !e.shiftKey)))) { e.preventDefault(); this.commit(); if (p && fresh && e.key === 'Enter') toast('Cliquez ailleurs pour en coller un autre.', { time: 1800 }); } });
    this.stage.append(t); this.editing = { kind, it, orig, t, fresh }; this.ctx.save(); lay(); this.ctx.restore(); this.paint();
    // Tout de suite, pour ne perdre aucune frappe ; puis encore une fois, si le clic a repris la main.
    const f = () => { if (this.editing && this.editing.t === t && document.activeElement !== t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }; f(); setTimeout(f, 0);
  }
  commit() {
    const e = this.editing; if (!e) return; this.editing = null; e.t.remove(); delete e.it.editing; const text = e.t.value.replace(/\s+$/, '');
    if (!text.trim() && (e.fresh || e.kind === 'texts')) { if (e.fresh) { this.data[e.kind] = this.data[e.kind].filter((o) => o.id !== e.it.id); this.paint(); } else this.remove(e.kind, e.orig); return; }
    if (e.orig && e.orig.text === text) { this.paint(); return; } const n = Object.assign({}, e.it, { text }); if (e.fresh) { this.data[e.kind] = this.data[e.kind].filter((o) => o.id !== e.it.id); this.put(e.kind, n); } else this.put(e.kind, n, e.orig);
  }

  /* ---- Souris, doigt, clavier ---- */
  bind() {
    const cv = this.cv, pts = new Map(); let pin = null;
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('pointerdown', (e) => {
      cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, e); if (pts.size === 2) { if (this.drag) this.settle(this.drag); this.draft = this.drag = null; const [a, b] = [...pts.values()]; pin = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }; return; }
      const was = !!this.editing; this.commit(); const p = this.at(e), t = this.tool;
      if (e.button || this.space || t === 'hand') { this.drag = { pan: true, x: e.clientX, y: e.clientY }; cv.style.cursor = 'grabbing'; return; }
      const h = this.hit(p);
      const soft = t === 'postit' || t === 'text';
      if (t === 'cursor' || soft) {
        const g = this.grab(), near = e.pointerType === 'touch' ? 24 : 12; if (g && Math.hypot(g.x - p.x, g.y - p.y) * this.view.s < near) { this.drag = { size: this.selected, orig: this.get(this.selected), from: p }; this.paint(); return; }
        if (h && !h.locked && (t === 'cursor' || h.kind === 'postits' || h.kind === 'texts')) {
          if (e.shiftKey && t === 'cursor') { this.select(this.isPicked(h) ? this.picked.filter((q) => q.id !== h.id) : this.picked.concat(h)); return; }
          const solo = this.isPicked(h) && this.picked.length > 1 ? h : null; if (!this.isPicked(h)) this.select([h]); this.drag = { move: this.picked.slice(), from: p, x: 0, y: 0, sx: 0, sy: 0, solo }; this.paint(); return;
        }
        if (t === 'cursor') { this.drag = { frame: p, base: e.shiftKey ? this.picked.slice() : [], tap: h }; return; }
      }
      if (t === 'postit' || t === 'text') { if (was) { this.drag = null; } this.drag = { create: t, at: p }; return; }
      if (t === 'eraser') { this.drag = { erase: true }; if (h && h.kind === 'strokes') this.remove('strokes', this.get(h)); return; }
      const base = { id: uid('b'), color: this.ink, width: this.width }; this.draft = t === 'pen' ? Object.assign(base, { type: 'pen', points: [p] }) : t === 'circle' ? Object.assign(base, { type: 'circle', width: 3, circle: { cx: p.x, cy: p.y, rx: 0, ry: 0, label: '' } }) : Object.assign(base, { type: 'shape', shape: t, x: p.x, y: p.y, w: 0, h: 0 }); this.drag = { draw: p }; this.paint();
    });
    cv.addEventListener('pointermove', (e) => {
      if (pts.has(e.pointerId)) pts.set(e.pointerId, e); const p = this.at(e), d = this.drag;
      if (pin && pts.size === 2) { const [a, b] = [...pts.values()], n = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x = (a.clientX + b.clientX) / 2, y = (a.clientY + b.clientY) / 2, r = cv.getBoundingClientRect(); this.view.x += x - pin.x; this.view.y += y - pin.y; this.zoom(n / pin.d, x - r.left, y - r.top); pin = { d: n, x, y }; return; }
      this.sendLive(Math.round(p.x), Math.round(p.y), this.draft && (this.draft.type !== 'pen' ? this.draft : Object.assign({}, this.draft, { points: this.draft.points.slice(-250) }))); if (!d) return;
      if (d.pan) { this.view.x += e.clientX - d.x; this.view.y += e.clientY - d.y; d.x = e.clientX; d.y = e.clientY; this.paint(); return; }
      if (d.move) {
        const x = r1(p.x - d.from.x), y = r1(p.y - d.from.y); if (!d.moved && Math.hypot(x, y) * this.view.s < 4) return; d.moved = true;
        Space.shiftMany(this.data, d.move, x - d.x, y - d.y); d.x = x; d.y = y; this.paint(); boardChanged(this.id); if (!d.sent || performance.now() - d.sent > 90) { d.sent = performance.now(); emit('board-shift', { boardId: this.id, refs: d.move, dx: x - d.sx, dy: y - d.sy }); d.sx = x; d.sy = y; } return;
      }
      if (d.size) {
        const o = d.orig, k = d.size.kind, n = Object.assign({}, this.get(d.size) || o); if (k === 'postits') { n.w = r1(clamp(o.w + p.x - d.from.x, 110, 700)); n.h = r1(clamp(o.h + p.y - d.from.y, 90, 600)); } else { const f = clamp(Math.max((o.w + p.x - d.from.x) / o.w, (o.h + p.y - d.from.y) / o.h), 60 / Math.max(o.w, o.h), 5000 / Math.max(o.w, o.h)); n.w = r1(o.w * f); n.h = r1(o.h * f); }
        const l = this.data[k], i = l.findIndex((q) => q.id === n.id); if (i < 0) { this.drag = null; return; } l[i] = d.now = n; this.paint(); if (!d.sent || performance.now() - d.sent > 110) { d.sent = performance.now(); emit('board-put', { boardId: this.id, kind: k, item: n }); } return;
      }
      if (d.frame) {
        if (!d.to && Math.hypot(p.x - d.frame.x, p.y - d.frame.y) * this.view.s < 5) return; d.to = p; const f = this.span(d), out = d.base.slice();
        // Post-it et textes : il suffit de les toucher. Traits et images : il faut les entourer.
        for (const k of KINDS) for (const it of this.data[k]) { if (it.locked || (k === 'postits' && this.isolated && it.pseudo !== S.me.pseudo)) continue; const b = this.box(k, it), soft = k === 'postits' || k === 'texts'; if ((soft ? b.x < f.x + f.w && b.x + b.w > f.x && b.y < f.y + f.h && b.y + b.h > f.y : b.x >= f.x && b.y >= f.y && b.x + b.w <= f.x + f.w && b.y + b.h <= f.y + f.h) && !out.some((q) => q.id === it.id)) out.push({ kind: k, id: it.id }); }
        this.picked = out; this.paint(); return;
      }
      if (d.erase) { const h = this.hit(p); if (h && h.kind === 'strokes') this.remove('strokes', this.get(h)); return; }
      if (d.create) return; const f = this.draft; if (!f) return;
      if (f.type === 'pen') { for (const q of e.getCoalescedEvents ? e.getCoalescedEvents() : [e]) { const c = this.at(q), l = f.points[f.points.length - 1]; if (Math.hypot(c.x - l.x, c.y - l.y) * this.view.s > 1.6 && f.points.length < 3900) f.points.push(c); } } else if (f.type === 'circle') { f.circle = { cx: (p.x + d.draw.x) / 2, cy: (p.y + d.draw.y) / 2, rx: Math.abs(p.x - d.draw.x) / 2, ry: Math.abs(p.y - d.draw.y) / 2, label: '' }; } else { f.w = p.x - f.x; f.h = p.y - f.y; if (e.shiftKey) { if (f.shape === 'line' || f.shape === 'arrow') { const a = Math.round(Math.atan2(f.h, f.w) / (Math.PI / 4)) * Math.PI / 4, l = Math.hypot(f.w, f.h); f.w = Math.cos(a) * l; f.h = Math.sin(a) * l; } else { const m = Math.max(Math.abs(f.w), Math.abs(f.h)); f.w = Math.sign(f.w) * m; f.h = Math.sign(f.h) * m; } } } this.paint();
    });
    this.settle = (d) => {
      if (d.move) { if (d.moved) { if (d.x !== d.sx || d.y !== d.sy) this.shiftOut(d.move, d.x - d.sx, d.y - d.sy); if (d.x || d.y) this.record(['shift', d.move, d.x, d.y], ['shift', d.move, -d.x, -d.y]); } else if (d.solo) this.select([d.solo]); this.paint(); return true; }
      if (d.size) { if (d.now) this.put(d.size.kind, d.now, d.orig); this.paint(); return true; }
      if (d.frame) { if (d.to) this.palette(); else this.select(d.tap ? [d.tap] : d.base); this.paint(); return true; } return false;
    };
    const up = async (e) => {
      pts.delete(e.pointerId); if (pin) { if (!pts.size) pin = null; this.drag = this.draft = null; return; } const d = this.drag, f = this.draft; this.drag = this.draft = null; if (!d) return; if (d.pan) { this.pickCursor(); return; }
      if (this.settle(d)) return;
      if (d.create) { const { x, y } = d.at, it = d.create === 'postit' ? { id: uid('b'), text: '', x: x - 95, y: y - 75, w: 190, h: 150, color: this.paper, pseudo: S.me.pseudo, votes: 0 } : { id: uid('b'), text: '', x, y: y - 14, size: 30, color: this.ink }; const k = d.create === 'postit' ? 'postits' : 'texts'; this.data[k].push(it); this.edit(k, it, true); return; }
      if (!f) return; const b = f.type === 'pen' ? { w: 99, h: 99 } : this.box('strokes', f); if (Math.hypot(b.w, b.h) * this.view.s < 6) { this.paint(); return; }
      if (f.type === 'circle') { const id = this.id, v = await prompt({ title: 'Nommer ce groupe', placeholder: 'Par exemple : à creuser', empty: true, yes: 'Entourer' }); if (v === null || id !== this.id) { this.paint(); return; } f.circle.label = v; }
      this.put('strokes', f);
    };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', () => { pts.clear(); pin = null; if (this.drag) this.settle(this.drag); this.drag = this.draft = null; this.paint(); });
    cv.addEventListener('dblclick', (e) => { const h = this.hit(this.at(e)); if (h && (h.kind === 'postits' || h.kind === 'texts')) { this.selected = h; this.edit(h.kind, this.get(h)); } });
    // Déposer ou coller une image, un PDF.
    let over = 0; const has = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files'), show = (v) => this.stage.classList.toggle('dropping', v);
    this.root.addEventListener('dragenter', (e) => { if (has(e)) { over++; show(true); } }); this.root.addEventListener('dragleave', (e) => { if (has(e) && --over <= 0) { over = 0; show(false); } }); this.root.addEventListener('dragover', (e) => { if (has(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
    this.root.addEventListener('drop', (e) => { if (!has(e)) return; e.preventDefault(); over = 0; show(false); this.addFiles([...e.dataTransfer.files], this.at(e)); });
    document.addEventListener('paste', (e) => { if (!this.id || document.querySelector('dialog[open]')) return; const f = [...(e.clipboardData ? e.clipboardData.files : [])]; if (!f.length || (isTyping(e.target) && e.clipboardData.types.includes('text/plain'))) return; e.preventDefault(); this.addFiles(f); });
    cv.addEventListener('wheel', (e) => { e.preventDefault(); this.commit(); const r = cv.getBoundingClientRect(); if (e.ctrlKey || e.metaKey || (Math.abs(e.deltaY) >= 50 && !e.deltaX && !e.shiftKey)) this.zoom(Math.exp(-clamp(e.deltaY, -120, 120) * (e.ctrlKey ? 0.01 : 0.0018)), e.clientX - r.left, e.clientY - r.top); else { this.view.x -= e.shiftKey ? e.deltaY : e.deltaX; this.view.y -= e.shiftKey ? 0 : e.deltaY; this.paint(); } }, { passive: false });
    addEventListener('keydown', (e) => {
      if (!this.id || document.querySelector('dialog[open]') || isTyping(e.target)) return; const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); return; } if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); this.redo(); return; }
      if ((e.ctrlKey || e.metaKey) && k === 'a') { e.preventDefault(); this.pick('cursor'); this.select(KINDS.flatMap((q) => this.data[q].filter((o) => !o.locked && !(q === 'postits' && this.isolated && o.pseudo !== S.me.pseudo)).map((o) => ({ kind: q, id: o.id })))); return; } if ((e.ctrlKey || e.metaKey) && k === 'd') { e.preventDefault(); this.double(); return; } if (e.ctrlKey || e.metaKey || e.altKey) return;
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (step) { e.preventDefault(); e.stopImmediatePropagation(); const l = this.chosen().filter((q) => !q.item.locked).map((q) => ({ kind: q.kind, id: q.item.id })), n = e.shiftKey ? 40 : 8; if (l.length) { this.shiftAll(l, step[0] * n, step[1] * n); this.record(['shift', l, step[0] * n, step[1] * n], ['shift', l, -step[0] * n, -step[1] * n]); } return; }
      if (e.key === 'Escape') { e.stopImmediatePropagation(); if (this.picked.length) this.select([]); else this.close(); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { this.del(); return; } if (e.code === 'Space') { this.space = true; this.cv.style.cursor = 'grab'; e.preventDefault(); return; } const t = TOOLS.find((q) => q[3].toLowerCase() === k); if (t) { if (t[0] === 'image') this.browse(); else this.pick(t[0]); }
    }, true);
    addEventListener('keyup', (e) => { if (e.code === 'Space' && this.space) { this.space = false; this.pickCursor(); } });
  }
  pickCursor() { this.cv.style.cursor = CURSOR[this.tool] || 'crosshair'; }
  shiftOut(refs, dx, dy) { return ask('board-shift', { boardId: this.id, refs, dx, dy }).then((r) => { if (r.error) toast('Non enregistré : connexion perdue.', { kind: 'bad' }); }); }

  templates(anchor) {
    const set = async (id) => { if (!this.id) return; await ask('board-meta', { boardId: this.id, template: id }); const t = TEMPLATES[id]; if (t && t.center && !this.data.postits.some((p) => p.text === t.center)) await this.put('postits', { id: uid('b'), text: t.center, x: 670, y: 410, w: 260, h: 180, color: '#FFE066', pseudo: S.me.pseudo, votes: 0 }); this.data.template = id; this.fitAll(); };
    menu(anchor, [...Object.entries(TEMPLATES).map(([id, t]) => el('button.mi', { onclick: () => { closeMenu(); set(id); } }, ic('template', 18), el('span', {}, t.name, el('small', {}, t.hint)))), this.data.template ? el('button.mi', { onclick: () => { closeMenu(); set(null); } }, ic('close', 18), el('span', {}, 'Retirer le modèle')) : null], { align: 'end', class: 'wide' });
  }
  async clear() { if (!S.me.isAdmin) { toast('Seule la personne qui anime peut tout effacer. La gomme et Suppr restent à vous.'); return; } if (await confirm({ title: 'Tout effacer ?', text: 'Traits, textes, post-it et images disparaissent pour tout le monde. On ne peut pas revenir en arrière.', yes: 'Tout effacer', danger: true })) ask('board-clear', { boardId: this.id }); }
  async png() { await pictures(this.data); if (!this.id) return; const b = bounds(this.data) || { w: 1200, h: 750 }, k = Math.min(2, 5000 / Math.max(b.w + 120, b.h + 120)), c = document.createElement('canvas'), w = Math.max(700, b.w + 120), h = Math.max(450, b.h + 120); c.width = w * k; c.height = h * k; const v = fit(this.data, w, h, 60); paintBoard(c.getContext('2d'), this.data, v, w, h, { dpr: k, full: true }); c.toBlob((f) => download((this.title.textContent || 'tableau').replace(/[^\wÀ-ÿ]+/g, '-').toLowerCase() + '.png', f)); }
}

/* ================= Table de travail : notes partagées et tableau ================= */

export class TablePanel {
  constructor(root, openBoard) {
    this.openBoard = openBoard; this.area = el('textarea', { maxLength: 10000, placeholder: 'Ce qu\'on décide ici, qui fait quoi, pour quand.', 'aria-label': 'Notes de la table' }); this.state = el('small');
    this.title = el('strong'); this.root = el('div.table-panel', { hidden: true }, el('header', {}, ic('note', 18), this.title, el('span.grow'), iconButton('close', 'Fermer', () => this.close())), this.area, el('footer', {}, this.state, el('span.grow'), el('button.btn.sm', { onclick: () => { const it = this.item; this.close(); this.openBoard(it); } }, ic('pen', 16), 'Tableau de la table'))); root.append(this.root);
    const save = debounce(async () => { const r = await ask('update-notes', { key: this.item.id, content: this.area.value }); this.state.textContent = r.error ? 'Non enregistré' : 'Enregistré'; }, 450);
    this.area.addEventListener('input', () => { this.state.textContent = 'Enregistrement…'; save(); }); this.area.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); this.close(); } });
    bus.on('notes-updated', (d) => { if (this.item && d.key === this.item.id) { const s = this.area.selectionStart, end = this.area.selectionEnd; this.area.value = d.content; if (document.activeElement === this.area) this.area.setSelectionRange(s, end); const p = person(d.from); this.state.textContent = p ? p.pseudo + ' écrit…' : ''; } });
    bus.on('context', (c) => { if (this.item && (!c.zone || c.zone.id !== this.item.id) && c.zone !== undefined && this.near) this.close(); });
  }
  async open(item) { this.item = item; this.near = false; this.title.textContent = item.label || 'Table de travail'; this.root.hidden = false; this.area.value = ''; this.state.textContent = ''; const r = await ask('get-notes', { key: item.id }), n = r.notes; if (this.item === item) { this.area.value = (n && (n.content !== undefined ? n.content : n)) || ''; this.state.textContent = 'Partagé avec toute la table'; setTimeout(() => { this.near = true; }, 1500); } if (innerWidth > 860) this.area.focus(); }
  close() { this.item = null; this.root.hidden = true; this.area.blur(); }
}
