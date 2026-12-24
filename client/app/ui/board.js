// Le tableau en grand : dessiner, écrire, coller, voter, à plusieurs en même temps.

import { S, bus, person, boardIdOf, Environments } from '../state.js';
import { ask, emit, emitLive } from '../net.js';
import { boardData, boardChanged } from '../game.js';
import { paintBoard, paintStroke, fit, bounds, postitText, textBox, TEMPLATES } from '../board-paint.js';
import { el, fill, uid, clamp, throttle, debounce, download, isTyping } from '../util.js';
import { ic, iconButton, toast, confirm, ask as prompt, menu, closeMenu, choice } from './kit.js';

const TOOLS = [['cursor', 'cursor', 'Choisir et déplacer', 'V'], ['postit', 'note', 'Post-it', 'N'], ['pen', 'pen', 'Dessiner', 'P'], ['text', 'text', 'Écrire', 'T'], ['rect', 'rect', 'Rectangle', 'R'], ['ellipse', 'radius', 'Ellipse', 'O'], ['arrow', 'arrow', 'Flèche', 'F'], ['line', 'line', 'Trait droit', 'L'], ['circle', 'group', 'Entourer un groupe', 'G'], ['eraser', 'eraser', 'Gomme', 'E']];
const INKS = ['#1d2138', '#3b6ff0', '#2f9e8f', '#e4603f', '#a25bd6', '#e8a91c'], PAPERS = ['#FFE066', '#FF9F7D', '#9AD6C4', '#A9C4F5', '#E3B5EE', '#F3EFE6'];
const EMPTY = 'Collez un premier post-it ou prenez le crayon. Tout est gardé, même quand la salle se vide.';

export class Board {
  constructor(root) {
    this.cv = el('canvas'); this.ctx = this.cv.getContext('2d'); this.view = { x: 0, y: 0, s: 1 }; this.tool = 'postit'; this.ink = INKS[0]; this.paper = PAPERS[0]; this.width = 4;
    this.live = new Map(); this.undoStack = []; this.redoStack = []; this.votes = 0; this.isolated = false;
    this.title = el('button.board-title', { title: 'Renommer', onclick: () => this.rename() }); this.users = el('div.board-users'); this.hint = el('div.board-hint', {}, EMPTY); this.cursors = el('div.board-cursors');
    this.tools = el('div.board-tools', { role: 'toolbar' }, TOOLS.map(([id, i, label, k]) => el('button', { type: 'button', title: label + ' (' + k + ')', 'aria-label': label, data: { t: id }, onclick: () => this.pick(id) }, ic(i, 20))));
    this.colors = el('div.board-colors'); this.widths = choice([[2, el('i', { style: { '--s': '4px' } }), 'Fin'], [4, el('i', { style: { '--s': '7px' } }), 'Moyen'], [10, el('i', { style: { '--s': '13px' } }), 'Épais']], 4, (v) => { this.width = v; }, 'widths');
    this.zoomLabel = el('button', { title: 'Tout voir', onclick: () => this.fitAll() });
    this.voteLabel = el('span.board-votes'); this.sel = el('div.board-sel', { hidden: true });
    this.stage = el('div.board-stage', {}, this.cv, this.hint, this.cursors, this.sel);
    this.undoB = iconButton('undo', 'Annuler (Ctrl+Z)', () => this.undo()); this.redoB = iconButton('redo', 'Rétablir', () => this.redo());
    this.iso = el('button.btn.sm', { title: 'Réfléchir seul : les post-it des autres sont cachés pour vous', onclick: () => { this.isolated = !this.isolated; this.iso.classList.toggle('on', this.isolated); this.paint(); toast(this.isolated ? 'Vous ne voyez plus que vos post-it. Personne d\'autre n\'est affecté.' : 'Tous les post-it sont de retour.'); } }, ic('eyeOff', 16), 'Isoloir');
    this.root = el('div.board', { hidden: true, role: 'dialog', 'aria-label': 'Tableau' },
      el('header', {}, this.title, this.users, el('span.grow'), this.voteLabel, this.iso, el('button.btn.sm', { onclick: (e) => this.templates(e.currentTarget) }, ic('template', 16), 'Modèles'), iconButton('image', 'Télécharger en image', () => this.png()), iconButton('trash', 'Tout effacer', () => this.clear()), el('button.btn.primary.sm', { onclick: () => this.close() }, 'Revenir à la salle')),
      this.stage, this.top = el('div.board-top'), this.tools, this.colors, el('div.board-zoom', {}, this.undoB, this.redoB, el('i.sep'), iconButton('minus', 'Dézoomer', () => this.zoom(1 / 1.25)), this.zoomLabel, iconButton('plus', 'Zoomer', () => this.zoom(1.25))));
    root.append(this.root);
    this.sendLive = throttle((x, y, stroke) => emitLive('board-live', { boardId: this.id, x, y, stroke }), 60);
    this.bind();
    bus.on('board-put', (d) => this.changed(d)); bus.on('board-remove', (d) => this.changed(d)); bus.on('board-cleared', (d) => { if (d.boardId === this.id) { this.undoStack = []; this.redoStack = []; } this.changed(d); }); bus.on('board-meta', (d) => { this.changed(d); if (d.boardId !== this.id) return; this.name(); if (d.template && !this.drag && !this.editing && JSON.stringify(this.view) === this.framed) this.fitAll(); });
    bus.on('board-users', (d) => { if (d.boardId === this.id) this.who(d.users); });
    bus.on('board-live', (d) => { if (d.boardId !== this.id) return; d.at = performance.now(); this.live.set(d.from, d); this.paint(); });
    bus.on('rejoined', () => { if (this.id) this.load(); });
    addEventListener('resize', () => { if (this.id) this.size(); });
    setInterval(() => { if (!this.id) return; let c = false; for (const [k, d] of this.live) if (performance.now() - d.at > 4000) { this.live.delete(k); c = true; } if (c) this.paint(); }, 1000);
  }
  get data() { return boardData(this.id); }
  async open(item) {
    this.close(true); this.id = boardIdOf(item); this.item = item; const d = Environments.furnitureTypes[item.type];
    this.root.hidden = false; document.body.dataset.modal = 'board'; document.body.classList.add('boarding'); bus.emit('board-shown', this.top); this.selected = null; this.undoStack = []; this.redoStack = []; this.live.clear();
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
    paintBoard(this.ctx, shown, this.view, this.w, this.h, { dpr: this.k, dots: true, selected: this.selected && this.selected.id });
    if (this.draft) paintStroke(this.ctx, this.draft);
    for (const d of this.live.values()) if (d.stroke) paintStroke(this.ctx, d.stroke);
    this.hint.hidden = !!(b.strokes.length || b.texts.length || b.postits.length || b.template || this.draft || this.editing);
    fill(this.cursors, [...this.live.values()].map((d) => { const p = person(d.from); return p && typeof d.x === 'number' ? el('div', { style: { transform: `translate(${d.x * this.view.s + this.view.x}px, ${d.y * this.view.s + this.view.y}px)`, '--c': p.look.colors.shirt } }, ic('cursor', 18), el('span', {}, p.pseudo)) : null; }));
    this.zoomLabel.textContent = Math.round(this.view.s * 100) + ' %'; this.undoB.disabled = !this.undoStack.length; this.redoB.disabled = !this.redoStack.length;
    const left = 3 - this.votes; this.voteLabel.textContent = b.postits.length ? (left > 0 ? left + ' vote' + (left > 1 ? 's' : '') + ' à poser' : 'Votes posés') : '';
    this.selBar();
  }
  pick(t) { this.commit(); this.tool = t; if (t !== 'cursor') this.selected = null; for (const b of this.tools.children) b.classList.toggle('on', b.dataset.t === t); this.cv.style.cursor = t === 'cursor' ? 'default' : t === 'text' ? 'text' : t === 'eraser' ? 'cell' : t === 'postit' ? 'copy' : 'crosshair'; this.palette(); this.paint(); }
  palette() {
    const paper = this.tool === 'postit' || (this.selected && this.selected.kind === 'postits'), list = paper ? PAPERS : INKS;
    fill(this.colors, choice(list.map((c) => [c, el('i', { style: { background: c } }), c]), paper ? this.paper : this.ink, (v) => { if (paper) this.paper = v; else this.ink = v; const s = this.selected && this.get(this.selected); if (s) this.put(this.selected.kind, Object.assign({}, s, { color: v }), s); }, 'swatches col'), !paper && this.tool !== 'text' && this.tool !== 'cursor' && this.tool !== 'eraser' ? this.widths : null);
    this.colors.hidden = this.tool === 'eraser';
  }
  selBar() {
    const s = this.selected && this.get(this.selected); if (!s || this.drag || this.editing) { this.sel.hidden = true; return; }
    const box = this.box(this.selected.kind, s), v = this.view; this.sel.hidden = false; const k = this.selected.kind + s.id + (s.votes || 0) + this.votes;
    if (this.sel.dataset.k !== k) {
      this.sel.dataset.k = k; const p = this.selected.kind === 'postits';
      fill(this.sel, p ? [el('button.vote', { title: 'Donner un vote', disabled: this.votes >= 3, onclick: () => this.vote(s, 1) }, '+1'), s.votes ? el('button.vote', { title: 'Reprendre un vote', onclick: () => this.vote(s, -1) }, '−1') : null] : null, this.selected.kind !== 'strokes' ? iconButton('edit', 'Modifier', () => this.edit(this.selected.kind, s)) : null, p ? [iconButton('minus', 'Réduire', () => this.scale(s, 0.85)), iconButton('plus', 'Agrandir', () => this.scale(s, 1.18))] : null, this.selected.kind === 'texts' ? [iconButton('minus', 'Plus petit', () => this.put('texts', Object.assign({}, s, { size: s.size * 0.8 }), s)), iconButton('plus', 'Plus grand', () => this.put('texts', Object.assign({}, s, { size: s.size * 1.25 }), s))] : null, iconButton('copy', 'Dupliquer', () => { const c = JSON.parse(JSON.stringify(s)); c.id = uid('b'); this.shift(this.selected.kind, c, 24, 24); this.put(this.selected.kind, c); this.selected = { kind: this.selected.kind, id: c.id }; }), iconButton('trash', 'Supprimer (Suppr)', () => this.del()));
    }
    this.sel.style.transform = `translate(${clamp((box.x + box.w / 2) * v.s + v.x, 90, this.w - 90)}px, ${clamp(box.y * v.s + v.y - 12, 54, this.h - 60)}px) translate(-50%, -100%)`;
  }
  async vote(s, d) { const r = await ask('board-vote', { boardId: this.id, id: s.id, delta: d }); if (r.success) { this.votes = r.used === undefined ? clamp(this.votes + d, 0, 3) : r.used; this.paint(); } else toast(d > 0 ? 'Vous avez posé vos trois votes. Reprenez-en un pour le déplacer.' : 'Ce vote n\'est pas le vôtre.'); }
  scale(s, f) { this.put('postits', Object.assign({}, s, { w: clamp(s.w * f, 110, 700), h: clamp(s.h * f, 90, 600) }), s); }

  /* ---- Éléments ---- */
  get(r) { return this.data[r.kind].find((o) => o.id === r.id); }
  box(kind, s) {
    if (kind === 'postits') return { x: s.x, y: s.y, w: s.w || 180, h: s.h || 150 }; if (kind === 'texts') { this.ctx.save(); const b = textBox(this.ctx, s); this.ctx.restore(); return b; }
    if (s.type === 'shape') return { x: Math.min(s.x, s.x + s.w), y: Math.min(s.y, s.y + s.h), w: Math.abs(s.w), h: Math.abs(s.h) }; if (s.type === 'circle') return { x: s.circle.cx - s.circle.rx, y: s.circle.cy - s.circle.ry, w: 2 * s.circle.rx, h: 2 * s.circle.ry };
    const xs = s.points.map((p) => p.x), ys = s.points.map((p) => p.y), x = Math.min(...xs), y = Math.min(...ys); return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  shift(kind, s, dx, dy) { if (kind !== 'strokes' || s.type === 'shape') { s.x += dx; s.y += dy; } else if (s.type === 'circle') { s.circle.cx += dx; s.circle.cy += dy; } else for (const p of s.points) { p.x += dx; p.y += dy; } }
  hit(p) {
    const b = this.data, inside = (q, m) => p.x >= q.x - m && p.x <= q.x + q.w + m && p.y >= q.y - m && p.y <= q.y + q.h + m, m = 7 / this.view.s;
    for (let i = b.postits.length - 1; i >= 0; i--) if ((!this.isolated || b.postits[i].pseudo === S.me.pseudo) && inside(this.box('postits', b.postits[i]), 0)) return { kind: 'postits', id: b.postits[i].id };
    for (let i = b.texts.length - 1; i >= 0; i--) if (inside(this.box('texts', b.texts[i]), m)) return { kind: 'texts', id: b.texts[i].id };
    for (let i = b.strokes.length - 1; i >= 0; i--) { const s = b.strokes[i]; if (this.near(s, p, m + (s.width || 3) / 2)) return { kind: 'strokes', id: s.id }; }
    return null;
  }
  near(s, p, m) {
    const seg = (a, b) => { const dx = b.x - a.x, dy = b.y - a.y, t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1); return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy) < m; };
    if (s.type === 'shape') { const { x, y, w, h } = s; if (s.shape === 'line' || s.shape === 'arrow') return seg({ x, y }, { x: x + w, y: y + h }); if (s.shape === 'ellipse') { const q = Math.hypot((p.x - x - w / 2) / (w / 2 || 1), (p.y - y - h / 2) / (h / 2 || 1)); return Math.abs(q - 1) * Math.min(Math.abs(w), Math.abs(h)) / 2 < m; } const c = [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }]; return c.some((a, i) => seg(a, c[(i + 1) % 4])); }
    if (s.type === 'circle') { const c = s.circle, q = Math.hypot((p.x - c.cx) / (c.rx || 1), (p.y - c.cy) / (c.ry || 1)); return Math.abs(q - 1) * Math.min(c.rx, c.ry) < m * 1.4; }
    if (s.points.length === 1) return Math.hypot(p.x - s.points[0].x, p.y - s.points[0].y) < m; for (let i = 1; i < s.points.length; i++) if (seg(s.points[i - 1], s.points[i])) return true; return false;
  }
  async put(kind, it, before, quiet) {
    const id = this.id, l = this.data[kind], i = l.findIndex((o) => o.id === it.id); if (i >= 0) l[i] = it; else l.push(it);
    if (!quiet) this.record(before ? { put: [kind, it], back: ['put', kind, before] } : { put: [kind, it], back: ['del', kind, it] });
    this.paint(); boardChanged(id); const r = await ask('board-put', { boardId: id, kind, item: it });
    if (r.error) { toast(r.error === 'refused' ? 'Ce tableau est plein.' : 'Non enregistré : connexion perdue.', { kind: 'bad' }); if (!before) this.data && (boardData(id)[kind] = boardData(id)[kind].filter((o) => o.id !== it.id)); this.paint(); }
  }
  remove(kind, it, quiet) { this.data[kind] = this.data[kind].filter((o) => o.id !== it.id); if (!quiet) this.record({ del: [kind, it], back: ['put', kind, it] }); if (this.selected && this.selected.id === it.id) this.selected = null; emit('board-remove', { boardId: this.id, kind, id: it.id }); this.paint(); boardChanged(this.id); }
  del() { const s = this.selected && this.get(this.selected); if (s) this.remove(this.selected.kind, s); }
  record(op) { this.undoStack.push(op); if (this.undoStack.length > 100) this.undoStack.shift(); this.redoStack = []; }
  undo() { const o = this.undoStack.pop(); if (!o) return; const [w, k, it] = o.back; if (w === 'put') this.put(k, it, true, true); else this.remove(k, it, true); this.redoStack.push(o); this.paint(); }
  redo() { const o = this.redoStack.pop(); if (!o) return; if (o.put) this.put(o.put[0], o.put[1], true, true); else this.remove(o.del[0], o.del[1], true); this.undoStack.push(o); this.paint(); }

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
      cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, e); if (pts.size === 2) { this.draft = this.drag = null; const [a, b] = [...pts.values()]; pin = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }; return; }
      const was = !!this.editing; this.commit(); const p = this.at(e), t = this.tool;
      if (e.button || this.space) { this.drag = { pan: true, x: e.clientX, y: e.clientY }; cv.style.cursor = 'grabbing'; return; }
      const h = this.hit(p);
      if (t === 'cursor' || ((t === 'postit' || t === 'text') && h && h.kind !== 'strokes')) { this.selected = h; if (h) { const s = this.get(h); if (h.kind === 'postits') { this.data.postits = this.data.postits.filter((o) => o !== s).concat(s); } this.drag = { move: h, from: p, orig: JSON.parse(JSON.stringify(s)) }; this.palette(); } else this.drag = { pan: true, x: e.clientX, y: e.clientY }; this.paint(); return; }
      if (t === 'postit' || t === 'text') { if (was) { this.drag = null; } this.drag = { create: t, at: p }; return; }
      if (t === 'eraser') { this.drag = { erase: true }; if (h && h.kind === 'strokes') this.remove('strokes', this.get(h)); return; }
      const base = { id: uid('b'), color: this.ink, width: this.width }; this.draft = t === 'pen' ? Object.assign(base, { type: 'pen', points: [p] }) : t === 'circle' ? Object.assign(base, { type: 'circle', width: 3, circle: { cx: p.x, cy: p.y, rx: 0, ry: 0, label: '' } }) : Object.assign(base, { type: 'shape', shape: t, x: p.x, y: p.y, w: 0, h: 0 }); this.drag = { draw: p }; this.paint();
    });
    cv.addEventListener('pointermove', (e) => {
      if (pts.has(e.pointerId)) pts.set(e.pointerId, e); const p = this.at(e), d = this.drag;
      if (pin && pts.size === 2) { const [a, b] = [...pts.values()], n = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x = (a.clientX + b.clientX) / 2, y = (a.clientY + b.clientY) / 2, r = cv.getBoundingClientRect(); this.view.x += x - pin.x; this.view.y += y - pin.y; this.zoom(n / pin.d, x - r.left, y - r.top); pin = { d: n, x, y }; return; }
      this.sendLive(Math.round(p.x), Math.round(p.y), this.draft && (this.draft.type !== 'pen' ? this.draft : Object.assign({}, this.draft, { points: this.draft.points.slice(-250) }))); if (!d) return;
      if (d.pan) { this.view.x += e.clientX - d.x; this.view.y += e.clientY - d.y; d.x = e.clientX; d.y = e.clientY; this.paint(); return; }
      if (d.move) { const s = JSON.parse(JSON.stringify(d.orig)); const dx = p.x - d.from.x, dy = p.y - d.from.y; if (!d.moved && Math.hypot(dx, dy) * this.view.s < 4) return; d.moved = true; this.shift(d.move.kind, s, dx, dy); const cur = this.get(d.move); if (!cur) { this.drag = null; return; } if (s.votes !== undefined) s.votes = cur.votes; const l = this.data[d.move.kind]; l[l.findIndex((o) => o.id === s.id)] = s; d.now = s; this.paint(); if (!d.sent || performance.now() - d.sent > 110) { d.sent = performance.now(); emit('board-put', { boardId: this.id, kind: d.move.kind, item: s }); } return; }
      if (d.erase) { const h = this.hit(p); if (h && h.kind === 'strokes') this.remove('strokes', this.get(h)); return; }
      if (d.create) return; const f = this.draft; if (!f) return;
      if (f.type === 'pen') { for (const q of e.getCoalescedEvents ? e.getCoalescedEvents() : [e]) { const c = this.at(q), l = f.points[f.points.length - 1]; if (Math.hypot(c.x - l.x, c.y - l.y) * this.view.s > 1.6 && f.points.length < 3900) f.points.push(c); } } else if (f.type === 'circle') { f.circle = { cx: (p.x + d.draw.x) / 2, cy: (p.y + d.draw.y) / 2, rx: Math.abs(p.x - d.draw.x) / 2, ry: Math.abs(p.y - d.draw.y) / 2, label: '' }; } else { f.w = p.x - f.x; f.h = p.y - f.y; if (e.shiftKey) { if (f.shape === 'line' || f.shape === 'arrow') { const a = Math.round(Math.atan2(f.h, f.w) / (Math.PI / 4)) * Math.PI / 4, l = Math.hypot(f.w, f.h); f.w = Math.cos(a) * l; f.h = Math.sin(a) * l; } else { const m = Math.max(Math.abs(f.w), Math.abs(f.h)); f.w = Math.sign(f.w) * m; f.h = Math.sign(f.h) * m; } } } this.paint();
    });
    const up = async (e) => {
      pts.delete(e.pointerId); if (pin) { if (!pts.size) pin = null; this.drag = this.draft = null; return; } const d = this.drag, f = this.draft; this.drag = this.draft = null; if (!d) return; if (d.pan) { this.pickCursor(); return; }
      if (d.move) { if (d.moved && d.now) this.put(d.move.kind, d.now, d.orig); this.paint(); return; }
      if (d.create) { const { x, y } = d.at, it = d.create === 'postit' ? { id: uid('b'), text: '', x: x - 95, y: y - 75, w: 190, h: 150, color: this.paper, pseudo: S.me.pseudo, votes: 0 } : { id: uid('b'), text: '', x, y: y - 14, size: 30, color: this.ink }; const k = d.create === 'postit' ? 'postits' : 'texts'; this.data[k].push(it); this.edit(k, it, true); return; }
      if (!f) return; const b = f.type === 'pen' ? { w: 99, h: 99 } : this.box('strokes', f); if (Math.hypot(b.w, b.h) * this.view.s < 6) { this.paint(); return; }
      if (f.type === 'circle') { const id = this.id, v = await prompt({ title: 'Nommer ce groupe', placeholder: 'Par exemple : à creuser', empty: true, yes: 'Entourer' }); if (v === null || id !== this.id) { this.paint(); return; } f.circle.label = v; }
      this.put('strokes', f);
    };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', () => { pts.clear(); pin = null; this.drag = this.draft = null; this.paint(); });
    cv.addEventListener('dblclick', (e) => { const h = this.hit(this.at(e)); if (h && h.kind !== 'strokes') { this.selected = h; this.edit(h.kind, this.get(h)); } });
    cv.addEventListener('wheel', (e) => { e.preventDefault(); this.commit(); const r = cv.getBoundingClientRect(); if (e.ctrlKey || e.metaKey || (Math.abs(e.deltaY) >= 50 && !e.deltaX && !e.shiftKey)) this.zoom(Math.exp(-clamp(e.deltaY, -120, 120) * (e.ctrlKey ? 0.01 : 0.0018)), e.clientX - r.left, e.clientY - r.top); else { this.view.x -= e.shiftKey ? e.deltaY : e.deltaX; this.view.y -= e.shiftKey ? 0 : e.deltaY; this.paint(); } }, { passive: false });
    addEventListener('keydown', (e) => {
      if (!this.id || document.querySelector('dialog[open]') || isTyping(e.target)) return; const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); return; } if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); this.redo(); return; } if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') { e.stopImmediatePropagation(); if (this.selected) { this.selected = null; this.paint(); } else this.close(); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { this.del(); return; } if (e.code === 'Space') { this.space = true; this.cv.style.cursor = 'grab'; e.preventDefault(); return; } const t = TOOLS.find((q) => q[3].toLowerCase() === k); if (t) this.pick(t[0]);
    }, true);
    addEventListener('keyup', (e) => { if (e.code === 'Space' && this.space) { this.space = false; this.pickCursor(); } });
  }
  pickCursor() { const t = this.tool; this.cv.style.cursor = t === 'cursor' ? 'default' : t === 'text' ? 'text' : t === 'eraser' ? 'cell' : t === 'postit' ? 'copy' : 'crosshair'; }

  templates(anchor) {
    const set = async (id) => { if (!this.id) return; await ask('board-meta', { boardId: this.id, template: id }); const t = TEMPLATES[id]; if (t && t.center && !this.data.postits.some((p) => p.text === t.center)) await this.put('postits', { id: uid('b'), text: t.center, x: 670, y: 410, w: 260, h: 180, color: '#FFE066', pseudo: S.me.pseudo, votes: 0 }); this.data.template = id; this.fitAll(); };
    menu(anchor, [...Object.entries(TEMPLATES).map(([id, t]) => el('button.mi', { onclick: () => { closeMenu(); set(id); } }, ic('template', 18), el('span', {}, t.name, el('small', {}, t.hint)))), this.data.template ? el('button.mi', { onclick: () => { closeMenu(); set(null); } }, ic('close', 18), el('span', {}, 'Retirer le modèle')) : null], { align: 'end', class: 'wide' });
  }
  async clear() { if (!S.me.isAdmin) { toast('Seule la personne qui anime peut tout effacer. La gomme et Suppr restent à vous.'); return; } if (await confirm({ title: 'Tout effacer ?', text: 'Traits, textes et post-it disparaissent pour tout le monde. On ne peut pas revenir en arrière.', yes: 'Tout effacer', danger: true })) ask('board-clear', { boardId: this.id }); }
  png() { const b = bounds(this.data) || { w: 1200, h: 750 }, k = Math.min(2, 5000 / Math.max(b.w + 120, b.h + 120)), c = document.createElement('canvas'), w = Math.max(700, b.w + 120), h = Math.max(450, b.h + 120); c.width = w * k; c.height = h * k; const v = fit(this.data, w, h, 60); paintBoard(c.getContext('2d'), this.data, v, w, h, { dpr: k }); c.toBlob((f) => download((this.title.textContent || 'tableau').replace(/[^\wÀ-ÿ]+/g, '-').toLowerCase() + '.png', f)); }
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
