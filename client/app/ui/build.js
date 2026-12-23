// Aménager : le catalogue, le glisser-déposer, la sélection.

import { S, bus, Space, Environments } from '../state.js';
import { ask } from '../net.js';
import { game, recenter, indoors } from '../game.js';
import { World } from '../world/world.js';
import { el, fill, uid, isTyping } from '../util.js';
import { ic, iconButton, toast, ask as prompt, menu, item as mi, choice } from './kit.js';
import { play } from '../sound.js';

const DEFS = Environments.furnitureTypes;
const TURN = { chair: 45, pouf: 45, gardenChair: 45 };
const WHY = { door: 'Devant une porte, le passage reste libre.', zone: 'Deux espaces ne peuvent pas se chevaucher.', room: 'Cette pièce est déjà un espace à elle seule.', busy: 'Il y a déjà quelque chose ici.' };
let thumbs = null;
const shot = (type) => el('img', { src: thumbs[type], alt: '', draggable: false });
// Vignettes du catalogue : les vrais objets, photographiés une fois.
async function photograph(put) {
  if (thumbs) return; thumbs = {};
  const cv = el('canvas', { style: { position: 'fixed', left: '-999px', width: '132px', height: '100px' } }); document.body.append(cv);
  const w = new World(cv, { fixedRatio: true, snap: true, maxRatio: 2 }); w.setRoom({ environment: 'open-space', gridSize: 20, theme: { preset: 'jour' } }); w.room.group.visible = w.soil.under.visible = false; if (w.soil.beams) w.soil.beams.visible = false; w.renderer.shadowMap.enabled = false;
  for (const [type, d] of Object.entries(DEFS)) {
    if (d.hidden) continue; const it = { id: 'v', type, x: 8, y: 8, rotation: d.isBoard || d.isScreen || d.name === 'Comptoir à café' ? 25 : 0, width: d.isZone ? 4 : undefined, height: d.isZone ? 4 : undefined, linkedDoorId: 'x' };
    w.setFurniture([]); w.setFurniture([it]); const f = Space.footprint(it), size = Math.max(f.w, f.h) * 0.72 + (d.tall || 0.3) * 0.62 + (d.isZone ? 0.9 : 0.5); w.look(f.cx, f.cy, (d.tall || 0.2) * 0.45, true); w.cam.tview = w.cam.view = size; w.zoneMeshes.forEach((m) => { m.visible = !!d.isZone; m.material.uniforms.lit.value = 1; }); w.activeZone = 'v'; w.render(0.05); w.soil.pools.forEach((m) => { m.visible = false; }); w.render(0.05); thumbs[type] = cv.toDataURL('image/png');
    put(type); await new Promise((r) => setTimeout(r));
  }
  w.dispose(); if (w.renderer.forceContextLoss) w.renderer.forceContextLoss(); cv.remove();
}

export class Builder {
  constructor(root) {
    this.cards = el('div.cards'); this.sel = null; this.undoStack = []; this.redoStack = []; this.cat = 'espaces';
    this.tabs = choice(Environments.CATEGORIES.map((c) => [c.id, c.name]), 'espaces', (v) => { this.cat = v; this.fill(); }, 'tabs');
    this.undoB = iconButton('undo', 'Annuler (Ctrl+Z)', () => this.undo()); this.redoB = iconButton('redo', 'Rétablir', () => this.redo());
    this.plan = iconButton('plan', 'Vue de dessus (V)', () => { game.world.setPlan(!game.world.cam.tplan); this.plan.classList.toggle('on', !!game.world.cam.tplan); game.free = true; game.world.fitRoom(); });
    this.bar = el('div.build', { hidden: true }, el('header', {}, this.tabs, el('span.grow'), this.undoB, this.redoB, this.plan, el('button.btn.primary.sm', { onclick: () => this.close() }, ic('check', 16), 'Terminé')), this.cards, this.help = el('p.build-help'));
    this.tool = el('div.build-tool', { hidden: true }); this.handles = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([i, j]) => { const h = el('i.handle', { hidden: true, onpointerdown: (e) => this.grab(e, i, j) }); return h; });
    root.append(this.bar, this.tool, ...this.handles); game.build = this;
    bus.on('furniture-removed', (it) => { if (this.sel === it.id) this.select(null); }); bus.on('layout', () => { this.select(null); this.undoStack = []; this.redoStack = []; if (this.on) { game.world.setGrid(false); game.world.setGrid(true); } }); bus.on('role', () => { if (this.on && !S.me.isAdmin) this.close(); });
    addEventListener('keydown', (e) => this.key(e), true);
  }
  get on() { return game.mode === 'build'; }
  open() {
    if (this.on || !S.me.isAdmin) return; const w = game.world; this.back = { free: game.free, view: w.cam.tview, az: w.cam.taz, plan: w.cam.tplan };
    game.mode = 'build'; game.keys.clear(); game.path = null; w.setHover(null); w.setGrid(true); game.free = true; this.bar.hidden = false; document.body.classList.add('building'); this.fill(); w.inset.tb = this.bar.offsetHeight + 24; w.fitRoom(); photograph((type) => { const ph = this.cards.querySelector(`[data-type=${type}] .ph`); if (ph) ph.replaceWith(shot(type)); }); this.tell(); bus.emit('mode');
  }
  close() { // on retrouve exactement la vue d'avant
    if (!this.on) return; const w = game.world, b = this.back; this.place(null); this.select(null); w.setGrid(false); game.mode = 'play'; w.inset.tb = 0; if (!!w.cam.tplan !== !!b.plan) w.setPlan(!!b.plan); w.cam.tview = b.view; w.cam.taz = b.az; this.plan.classList.remove('on'); game.free = false; this.bar.hidden = true; document.body.classList.remove('building'); bus.emit('mode');
  }
  tell(t) { this.help.textContent = t || (this.placing ? 'Cliquez pour poser. R pour tourner, Échap pour arrêter.' : 'Glissez un objet dans la salle, ou cliquez dessus puis dans la salle. Cliquez un objet posé pour le modifier.'); }
  fill() {
    fill(this.cards, Object.entries(DEFS).filter(([, d]) => d.cat === this.cat && !d.hidden).map(([type, d]) => el('button.card', { type: 'button', data: { type }, title: d.hint || d.name, class: this.placing && this.placing.type === type ? 'on' : '', onpointerdown: (e) => this.take(e, type) }, thumbs && thumbs[type] ? shot(type) : el('span.ph'), el('strong', {}, d.name), d.hint ? el('small', {}, d.hint) : null)));
    this.undoB.disabled = !this.undoStack.length; this.redoB.disabled = !this.redoStack.length;
  }

  /* ---- Poser ---- */
  take(e, type) { // glisser depuis le catalogue, ou simple clic
    if (e.button) return; const x0 = e.clientX, y0 = e.clientY; let drag = false; const card = e.currentTarget;
    const move = (m) => { if (!drag && Math.hypot(m.clientX - x0, m.clientY - y0) > 8 && (m.pointerType !== 'touch' || y0 - m.clientY > 14)) { drag = true; this.place(type); } if (drag) { m.preventDefault(); this.aim(m); } };
    const up = (m) => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', cancel); if (drag) { if (!this.bar.contains(document.elementFromPoint(m.clientX, m.clientY))) this.drop(m); this.place(null); } else this.place(this.placing && this.placing.type === type ? null : type); }; const cancel = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); if (drag) this.place(null); };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', cancel); if (card.releasePointerCapture && card.hasPointerCapture && card.hasPointerCapture(e.pointerId)) card.releasePointerCapture(e.pointerId); this.select(null);
  }
  place(type) { this.placing = type ? { type, rotation: (this.placing && this.placing.type === type && this.placing.rotation) || 0 } : null; if (!type) game.world.setGhost(null); game.world.canvas.style.cursor = type ? 'copy' : ''; this.fill(); this.tell(); }
  snap(v, fine) { return Math.round(v / (fine ? 0.25 : 0.5)) * (fine ? 0.25 : 0.5); }
  spot(e) {
    const p = this.placing, d = DEFS[p.type], q = game.world.ground(e.clientX, e.clientY, true), it = { id: 'nouveau', type: p.type, rotation: p.rotation, x: 0, y: 0, width: d.isZone ? d.width : undefined, height: d.isZone ? d.height : undefined }; const f = Space.footprint(it);
    it.x = this.snap(q.x - f.w / 2, e.altKey); it.y = this.snap(q.y - f.h / 2, e.altKey); const at = this.keep(it); it.x = at.x; it.y = at.y; const why = indoors(q.x, q.y).d > 1 ? 'out' : this.why(it); return { it, ok: !why, why };
  }
  // Tout entier dans une pièce, au plus près de l'endroit visé.
  keep(it) { return Space.keepIn(it, S.room.gridSize, S.room.annexes); }
  stays(it) { const q = this.keep(it); return Math.abs(q.x - it.x) < 0.02 && Math.abs(q.y - it.y) < 0.02; }
  area(home) { const gs = S.room.gridSize, a = home && S.room.annexes.find((q) => q.id === home); return a ? Space.annexBox(a, gs) : { x0: 0, y0: 0, x1: gs, y1: gs }; }
  // Ce qui empêche de poser là : une porte, un autre espace, un autre meuble. Rien : null.
  why(it, skip) {
    const gs = S.room.gridSize, list = [...S.furniture.values()].filter((f) => f.id !== it.id && !(skip && skip.has(f.id))); if (Space.blocksDoor(it, gs, S.room.annexes)) return 'door';
    if (Space.overlapsZone(list, it, gs, S.room.annexes)) return DEFS[it.type].isZone && Space.homeOf(it, gs, S.room.annexes) ? 'room' : 'zone'; const mine = Space.solids(it, gs); if (DEFS[it.type].isPrivate) return null;
    return list.some((o) => !DEFS[o.type].isPrivate && Space.solids(o, gs).some((b) => mine.some((a) => a[0] < b[2] - 0.12 && a[2] > b[0] + 0.12 && a[1] < b[3] - 0.12 && a[3] > b[1] + 0.12))) ? 'busy' : null;
  }
  fits(it, skip) { return !this.why(it, skip); }
  aim(e) { if (!this.placing) return null; const s = this.spot(e); this.last = e; game.world.setGhost(s.it, s.ok); return s; }
  async drop(e) { if (!this.placing) return; const s = this.spot(e); if (!s.ok) { if (WHY[s.why]) toast(WHY[s.why]); return; } const it = Object.assign({}, s.it, { id: 'furn_' + uid('n') }); if (await this.add([it])) { this.record({ add: [it] }); play('drop'); if (DEFS[it.type].isDoor) this.autoLink(it.id); } }
  // Deux portails posés à la suite se relient tout seuls.
  async autoLink(id) { const o = [...S.furniture.values()].find((f) => f.type === 'door' && f.id !== id && !f.linkedDoorId); if (o) { await ask('update-furniture', { id, patch: { linkedDoorId: o.id } }); toast('Les deux portails sont reliés.', { icon: 'check' }); } else toast('Posez un second portail : ils se relieront.'); }
  async add(items) { let ok = true; for (const it of items) { const r = await ask('add-furniture', it); if (r.error) { ok = false; this.fail(r); } } return ok; }
  fail(r) { toast({ zone_overlap: WHY.zone, door_blocked: WHY.door, too_many_furniture: 'La salle est pleine.', not_admin: 'Réservé à la personne qui anime.' }[r.error] || 'Modification non enregistrée.', { kind: 'bad' }); }

  /* ---- Choisir, déplacer ---- */
  select(id) { this.sel = id; game.world.selectedId = id; this.paintTool(); }
  get item() { return S.furniture.get(this.sel); }
  pickAt(e) { const r = game.world.pickItem(e.clientX, e.clientY, (q) => !q.item.virtual && !q.def.isCarpet && !q.def.isPrivate && !q.def.isStage); if (r) return r.item; const q = game.world.ground(e.clientX, e.clientY, true), hit = [...S.furniture.values()].filter((f) => { const d = DEFS[f.type]; if (!d.isZone && !d.isCarpet && !d.isStage) return false; const b = Space.footprint(f); return q.x >= b.x0 && q.x <= b.x1 && q.y >= b.y0 && q.y <= b.y1; }).sort((a, b) => { const A = Space.footprint(a), B = Space.footprint(b); return A.w * A.h - B.w * B.h; }); return hit[0] || null; }
  down(e) {
    if (this.placing) { this.press = { x: e.clientX, y: e.clientY, place: true }; return true; } const it = this.pickAt(e); if (!it) { this.press = null; return false; }
    const q = game.world.ground(e.clientX, e.clientY, true); this.select(it.id); const set = [it], d = DEFS[it.type], b = Space.footprint(it);
    if ((d.isZone || d.isStage) && !e.altKey) for (const f of S.furniture.values()) if (f !== it) { const c = Space.footprint(f); if (c.cx > b.x0 && c.cx < b.x1 && c.cy > b.y0 && c.cy < b.y1) set.push(f); }
    this.press = { x: e.clientX, y: e.clientY, from: q, it, set: set.map((f) => Object.assign({}, f)) }; return true;
  }
  move(e) {
    const p = this.press; if (!p) return; if (p.place) { this.aim(e); return; } if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 5) return; p.moved = true; this.tool.hidden = true; this.handles.forEach((h) => { h.hidden = true; });
    const q = game.world.ground(e.clientX, e.clientY, true), o = p.set[0], at = this.keep(Object.assign({}, o, { x: this.snap(o.x + q.x - p.from.x, e.altKey), y: this.snap(o.y + q.y - p.from.y, e.altKey) })), r0 = this.area(at.home); let dx = at.x - o.x, dy = at.y - o.y;
    if (p.set.length > 1) for (const f of p.set) { const b = Space.footprint(f); dx = Math.max(r0.x0 - b.x0, Math.min(r0.x1 - b.x1, dx)); dy = Math.max(r0.y0 - b.y0, Math.min(r0.y1 - b.y1, dy)); } if (dx === p.dx && dy === p.dy) return; p.dx = dx; p.dy = dy; p.now = p.set.map((f) => Object.assign({}, f, { x: f.x + dx, y: f.y + dy })); for (const f of p.now) game.world._place(f);
    p.why = this.why(p.now[0], new Set(p.set.map((f) => f.id))); p.ok = !p.why; const r = game.world.items.get(o.id); if (r) r.obj.position.y = 0.06; game.world.setGhost(p.ok ? null : p.now[0], false); if (p.now.some((f) => DEFS[f.type].isZone)) game.world._rebuildSpace();
  }
  async up(e) {
    const p = this.press; this.press = null; if (!p) return; if (p.place) { if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < 12) { await this.drop(e); this.aim(e); } return; } game.world.setGhost(null);
    if (!p.moved) { this.paintTool(); return; } if (!p.ok || !p.now) { for (const f of p.set) game.world._place(S.furniture.get(f.id) || f); game.world._rebuildSpace(); if (p.now) toast(WHY[p.why]); this.paintTool(); return; }
    play('drop'); await this.patch(p.now.map((f, i) => ({ id: f.id, to: { x: f.x, y: f.y }, from: { x: p.set[i].x, y: p.set[i].y } }))); this.paintTool();
  }
  click(e) { if (!this.placing && !this.pickAt(e)) this.select(null); }
  hover(e) { if (this.placing) { this.aim(e); return; } const it = this.pickAt(e); game.world.setHover(it ? it.id : null); game.world.canvas.style.cursor = it ? 'grab' : ''; }
  double() { if (this.item) this.rename(); }
  async patch(list, quiet) { for (const p of list) { S.furniture.set(p.id, Object.assign({}, S.furniture.get(p.id), p.to)); } const rs = await Promise.all(list.map((p) => ask('update-furniture', { id: p.id, patch: p.to }))); const bad = rs.find((r) => r.error); if (bad) { this.fail(bad); list.forEach((p, i) => { if (rs[i].error) { const f = Object.assign({}, S.furniture.get(p.id), p.from); S.furniture.set(p.id, f); game.world.putFurniture(f); } }); } else if (!quiet) this.record({ patch: list }); return !bad; }
  record(op) { this.undoStack.push(op); this.redoStack = []; this.fill(); }
  async apply(op, back) { this.select(null); if (op.add) { if (back) for (const f of op.add) await ask('remove-furniture', { id: f.id }); else await this.add(op.add); } else if (op.del) { if (back) await this.add(op.del); else for (const f of op.del) await ask('remove-furniture', { id: f.id }); } else await this.patch(op.patch.map((p) => (back ? { id: p.id, to: p.from, from: p.to } : p)).filter((p) => S.furniture.has(p.id)), true); this.fill(); }
  undo() { const o = this.undoStack.pop(); if (o) { this.redoStack.push(o); this.apply(o, true); } } redo() { const o = this.redoStack.pop(); if (o) { this.undoStack.push(o); this.apply(o, false); } }

  /* ---- Barre de l'objet choisi ---- */
  paintTool() {
    const it = this.item; this.tool.hidden = !it; if (!it) { this.handles.forEach((h) => { h.hidden = true; }); return; } const d = DEFS[it.type];
    fill(this.tool, el('strong', {}, it.label || d.name), d.isZone || d.isCarpet ? null : [iconButton('rotL', 'Tourner à gauche', () => this.turn(-1)), iconButton('rotR', 'Tourner à droite (R)', () => this.turn(1))],
      d.isPrivate ? iconButton('leave', 'Changer la porte de côté', () => { const s = Space.doorSide(it, S.room.gridSize); this.patch([{ id: it.id, to: { door: (s + 1) % 4 }, from: { door: it.door === undefined ? s : it.door } }]); }) : null, d.isDoor ? iconButton('share', 'Relier à un autre portail', (e) => this.link(e.currentTarget, it)) : null,
      d.isZone || d.isBoard || d.isWorkTable || d.isDoor || d.isStage ? iconButton('edit', 'Donner un nom', () => this.rename()) : null, iconButton('copy', 'Dupliquer (Ctrl+D)', () => this.duplicate()), iconButton('trash', 'Supprimer (Suppr)', () => this.remove(), { class: 'danger' })); this.track();
  }
  track() { // la barre suit l'objet
    const it = this.on && this.item; if (!it || (this.press && this.press.moved)) return; const w = game.world, f = Space.footprint(it), d = DEFS[it.type], q = w.project(f.cx, (d.isPrivate ? 2.2 : d.tall || 0.2) + 0.25, f.cy); this.tool.style.transform = `translate(${Math.max(130, Math.min(w.w - 130, q.x))}px, ${Math.max(70, q.y - 8)}px) translate(-50%, -100%)`;
    this.handles.forEach((h, i) => { h.hidden = !d.isZone; if (d.isZone) { const c = w.project(i === 0 || i === 3 ? f.x0 : f.x1, 0, i < 2 ? f.y0 : f.y1); h.style.transform = `translate(${c.x}px, ${c.y}px) translate(-50%, -50%)`; } });
  }
  grab(e, i, j) {
    e.preventDefault(); e.stopPropagation(); const it = this.item, b = Space.footprint(it), min = DEFS[it.type].isPrivate ? 3 : 2, gs = S.room.gridSize, from = { x: it.x, y: it.y, width: b.w, height: b.h }; let to = null;
    const move = (m) => { const q = game.world.ground(m.clientX, m.clientY, true), n = { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 }; if (i) n.x1 = Math.min(gs, b.x0 + 20, Math.max(b.x0 + min, Math.round(q.x - b.x0) + b.x0)); else n.x0 = Math.max(0, b.x1 - 20, Math.min(b.x1 - min, b.x1 - Math.round(b.x1 - q.x))); if (j) n.y1 = Math.min(gs, b.y0 + 20, Math.max(b.y0 + min, Math.round(q.y - b.y0) + b.y0)); else n.y0 = Math.max(0, b.y1 - 20, Math.min(b.y1 - min, b.y1 - Math.round(b.y1 - q.y))); const t = { x: n.x0, y: n.y0, width: Math.floor(n.x1 - n.x0), height: Math.floor(n.y1 - n.y0) }; const c = Object.assign({}, it, t); if (!this.fits(c)) return; to = t; S.furniture.set(it.id, c); game.world.putFurniture(c); this.tell(t.width + ' × ' + t.height + ' m'); this.track(); };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); this.tell(); if (to) this.patch([{ id: it.id, to, from }]); }; addEventListener('pointermove', move); addEventListener('pointerup', up);
  }
  turn(s) { const it = this.item; if (!it) return; const step = TURN[it.type] || 90, rotation = ((((it.rotation || 0) + s * step) % 360) + 360) % 360, a = Space.footprint(it), b = Space.footprint(Object.assign({}, it, { rotation })), { x, y } = this.keep(Object.assign({}, it, { rotation, x: it.x + (a.w - b.w) / 2, y: it.y + (a.h - b.h) / 2 })), n = Object.assign({}, it, { rotation, x, y }); game.world.putFurniture(n); this.patch([{ id: it.id, to: { rotation, x, y }, from: { rotation: it.rotation || 0, x: it.x, y: it.y } }]).then(() => this.track()); }
  async rename() { const it = this.item, d = DEFS[it.type], v = await prompt({ title: 'Donner un nom', value: it.label || '', placeholder: d.name, max: 40, empty: true }); if (v === null) return; await this.patch([{ id: it.id, to: { label: v }, from: { label: it.label || '' } }]); this.paintTool(); }
  async duplicate() { const it = this.item; if (!it) return; const f = Space.footprint(it); for (const [dx, dy] of [[f.w, 0], [0, f.h], [-f.w, 0], [0, -f.h], [f.w, f.h], [-f.w, f.h], [f.w, -f.h], [f.w * 2, 0], [0, f.h * 2]]) { const c = Object.assign({}, it, { id: 'furn_' + uid('n'), x: it.x + dx, y: it.y + dy }); delete c.linkedDoorId; delete c.boardId; if (!this.stays(c) || !this.fits(c)) continue; if (await this.add([c])) { this.record({ add: [c] }); this.select(c.id); play('drop'); } return; } toast('Pas de place libre à côté pour un double.'); }
  async remove() { const it = this.item; if (!it) return; const keep = Object.assign({}, it); this.select(null); const r = await ask('remove-furniture', { id: keep.id }); if (r.error) this.fail(r); else { this.record({ del: [keep] }); toast((keep.label || DEFS[keep.type].name) + ' : retiré.', { action: { label: 'Annuler', run: () => this.undo() } }); } }
  link(anchor, it) { const l = [...S.furniture.values()].filter((f) => f.type === 'door' && f.id !== it.id); if (!l.length) { toast('Posez d\'abord un second portail.'); return; } menu(anchor, [...l.map((o, i) => mi('share', o.label || 'Portail ' + (i + 1), () => ask('update-furniture', { id: it.id, patch: { linkedDoorId: o.id } }), { on: it.linkedDoorId === o.id, hint: o.linkedDoorId && o.linkedDoorId !== it.id ? 'déjà relié' : '' })), it.linkedDoorId ? mi('close', 'Défaire le lien', () => ask('update-furniture', { id: it.id, patch: { linkedDoorId: null } })) : null]); }
  key(e) {
    if (!this.on || isTyping(e.target) || document.querySelector('dialog[open]')) return; const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey; let hit = true;
    if (mod && k === 'z') { if (e.shiftKey) this.redo(); else this.undo(); } else if (mod && k === 'y') this.redo(); else if (mod && k === 'd') this.duplicate(); else if (mod) hit = false; else if (k === 'escape') { if (this.placing) this.place(null); else if (this.sel) this.select(null); else this.close(); } else if (k === 'r') { if (this.placing) { this.placing.rotation = (this.placing.rotation + (TURN[this.placing.type] || 90)) % 360; if (this.last) this.aim(this.last); } else this.turn(1); } else if (k === 'delete' || k === 'backspace') this.remove(); else if (/^arrow/.test(k) && this.item) { const it = this.item, d = { arrowleft: [-0.5, 0], arrowright: [0.5, 0], arrowup: [0, -0.5], arrowdown: [0, 0.5] }[k], n = Object.assign({}, it, { x: it.x + d[0], y: it.y + d[1] }); if (this.stays(n) && this.fits(n)) { game.world.putFurniture(n); this.patch([{ id: it.id, to: { x: n.x, y: n.y }, from: { x: it.x, y: it.y } }]).then(() => this.track()); } } else hit = false;
    if (hit) { e.preventDefault(); e.stopImmediatePropagation(); }
  }
}
export { recenter };
