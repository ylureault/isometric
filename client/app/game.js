// La boucle de jeu : déplacements, voisins, qui entend qui, caméra, clics.

import { S, bus, Space, Environments, CONSTANTS, everyone, person, boardIdOf } from './state.js';
import { emit, emitLive, ask } from './net.js';
import { World } from './world/world.js';
import { Overlay } from './world/overlay.js';
import { media, measure } from './media.js';
import * as rtc from './rtc.js';
import { play } from './sound.js';
import { imagesFrom } from './board-paint.js';
import { clamp, damp, isTyping } from './util.js';

const DEFS = Environments.furnitureTypes;
const { WALK_SPEED, RUN_SPEED, POSITION_SEND_RATE, INTERPOLATION_DELAY } = CONSTANTS;
export const REACTIONS = [['👋', 'wave', 'Salut'], ['👏', 'clap', 'Bravo'], ['👍', 'thumb', 'D\'accord'], ['❤️', 'love', 'J\'adore'], ['😂', 'laugh', 'Drôle'], ['🎉', 'jump', 'Fête']];
const GESTURE = Object.assign(Object.fromEntries(REACTIONS.map(([e, g]) => [e, g])), { '🕺': 'dance' });

export const game = {
  world: null, overlay: null,
  keys: new Set(), path: null, goal: null, vx: 0, vy: 0,
  mode: 'lobby', // lobby | play | build
  following: null, free: false,
  context: { kind: 'alone', people: [], listeners: [], hearing: [] },
  near: null, screens: new Map(), tag: null,
};
const me = () => S.me;

/* ================= Démarrage ================= */

export function mount(canvas, layer) {
  const w = game.world = new World(canvas);
  game.overlay = new Overlay(layer, w);
  bindInput(canvas);
  w.setQuality(S.settings.quality); bus.on('settings', (s) => w.setQuality(s.quality));
  // Les matières se préparent derrière le formulaire d'entrée, sans le bloquer.
  let last = performance.now(), ready = false, warming = false;
  const show = (dt) => { if (ready) draw(dt); else if (w.cfg && !warming) { warming = true; w.warm().then(() => { ready = true; }); } };
  const frame = (now) => { requestAnimationFrame(frame); if (w.quality === 'low' && now - last < 30) return; const dt = Math.min(0.3, (now - last) / 1000); last = now; tick(dt); if (!document.hidden) show(dt); };
  requestAnimationFrame(frame);
  // Onglet caché : la voix et les positions continuent de vivre.
  setInterval(() => { const now = performance.now(); if (document.hidden && now - last > 180) { const dt = Math.min(0.5, (now - last) / 1000); last = now; tick(dt); } }, 200);
}

export function loadRoom() {
  const w = game.world;
  w.setRoom({ environment: S.room.environment, gridSize: S.room.gridSize, annexes: S.room.annexes, theme: S.theme });
  w.setFurniture([...S.furniture.values(), ...virtual.values()]);
  document.body.style.setProperty('--sky', w.background());
  document.body.dataset.theme = S.theme.preset || 'jour';
  bus.emit('space');
}

export function enterWorld() {
  const w = game.world, m = me();
  game.mode = 'play';
  for (const id of [...w.avatars.keys()]) if (id !== 'lobby') w.removeAvatar(id);
  w.removeAvatar('lobby');
  for (const p of everyone()) spawn(p);
  loadRoom();
  w.resetView();
  if (m.fresh) { w.cam.view = 30; w.cam.az = w.cam.taz - 0.7; m.fresh = false; }
  w.look(m.x, m.y, 0.9, true);
  refreshShares(); refreshBoards();
  hear(true);
}
export function reenter() { // après une coupure : même vue, mêmes gens
  const w = game.world, ids = new Set(everyone().map((p) => p.id));
  for (const id of [...w.avatars.keys()]) if (!ids.has(id)) w.removeAvatar(id);
  for (const p of everyone()) spawn(p);
  loadRoom(); refreshShares(); refreshBoards(); hear(true); lastSent = null;
}
function spawn(p) { const a = game.world.addAvatar(p.id, p.look); Object.assign(a.state, { x: p.x, z: p.y, dx: p.dx, dy: p.dy }); a.setLook(p.look); return a; }

bus.on('person-joined', (p) => { if (game.mode === 'lobby') return; spawn(p); game.world.fx.puff(p.x, p.y); hear(true); });
bus.on('person-left', (p, d) => { if (!d.replacedBy) game.world.fx.puff(p.x, p.y); game.world.removeAvatar(p.id); if (game.following === p.id) follow(null); refreshShares(); hear(true); });
bus.on('theme', loadRoom);
bus.on('layout', () => { stand(); game.path = null; loadRoom(); refreshShares(); refreshBoards(); });
bus.on('furniture', (items) => { for (const it of items) game.world.putFurniture(it); afterFurniture(); for (const it of items) if (DEFS[it.type].isBoard) refreshBoard(it); });
bus.on('furniture-removed', (it) => { game.world.removeFurniture(it.id); afterFurniture(); });
function afterFurniture() {
  bus.emit('space');
  const m = me(), s = game.world.space; if (!m) return;
  if (m.pose === 'sit' && !seatAt(m)) stand();
  if (m.pose !== 'sit' && !s.isFree(m.x, m.y)) { const q = s.nearestFree(m.x, m.y); if (q) { m.x = q.x; m.y = q.y; } }
  if (game.path) { const e = game.path[game.path.length - 1]; game.path = s.findPath(m.x, m.y, e.x, e.y); }
}
bus.on('teleported', (d) => { for (const mv of d.moves) { const p = person(mv.socketId); if (!p) continue; warp(p, mv.x, mv.y); if (p === me() && (mv.note || d.reason)) bus.emit('notice', mv.note || d.reason); } });
bus.on('force-moved', (d) => { if (me()) { warp(me(), d.x, d.y, d.quiet); lastSent = null; } });
function warp(p, x, y, quiet) {
  const w = game.world; if (!quiet) w.fx.puff(p.x, p.y);
  p.x = x; p.y = y; p.pose = 'stand'; p.speed = 0; p.buf = [];
  if (!quiet) { w.fx.puff(x, y); const a = w.avatars.get(p.id); if (a) a.pop = 0; }
  if (p === me()) { game.path = game.goal = null; game.vx = game.vy = 0; if (!quiet) play('warp'); emitPose(true); }
}

/* ================= Entrées ================= */

const MOVE = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
function bindInput(canvas) {
  addEventListener('keydown', (e) => {
    if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey || game.mode === 'lobby' || document.body.dataset.modal) return;
    if (MOVE[e.code]) { game.keys.add(e.code); e.preventDefault(); touch(); }
    if (e.key === 'Shift') game.keys.add('Shift');
  });
  addEventListener('keyup', (e) => { game.keys.delete(e.code); if (e.key === 'Shift') game.keys.delete('Shift'); });
  const drop = () => game.keys.clear();
  addEventListener('blur', drop); addEventListener('focusin', (e) => { if (isTyping(e.target)) drop(); });

  const pts = new Map(); let g = null; // geste en cours
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    bus.emit('ground-press');
    if (game.mode === 'lobby') { g = { kind: 'spin', x: e.clientX }; return; }
    if (pts.size === 2) { const [a, b] = [...pts.values()]; g = { kind: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), a: Math.atan2(b.y - a.y, b.x - a.x) }; return; }
    if (game.mode === 'build' && e.button === 0 && game.build.down(e)) { g = { kind: 'build' }; return; }
    g = { kind: e.button === 2 || e.button === 1 ? 'rotate' : 'press', x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: performance.now(), touch: e.pointerType === 'touch' };
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId); if (p) { p.x = e.clientX; p.y = e.clientY; }
    if (!g) { hover(e); return; }
    const w = game.world;
    if (g.kind === 'spin') { bus.emit('lobby-spin', e.clientX - g.x); g.x = e.clientX; return; }
    if (g.kind === 'build') { game.build.move(e); return; }
    if (g.kind === 'pinch') {
      if (pts.size < 2) return; const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y), an = Math.atan2(b.y - a.y, b.x - a.x);
      w.zoom(g.d / d); let da = an - g.a; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI; if (!w.cam.tplan) w.rotate(da); g.d = d; g.a = an; return;
    }
    const dx = e.clientX - g.x, dy = e.clientY - g.y; g.x = e.clientX; g.y = e.clientY;
    if (g.kind === 'rotate') { if (w.cam.tplan) pan(dx, dy); else { w.rotate(-dx * 0.0065); w.tilt(dy * 0.004); } return; }
    if (g.kind === 'press' && Math.hypot(e.clientX - g.x0, e.clientY - g.y0) > (g.touch ? 12 : 6)) { g.kind = 'pan'; canvas.classList.add('panning'); pan(e.clientX - g.x0, e.clientY - g.y0); } else if (g.kind === 'pan') pan(dx, dy);
  });
  const up = (e) => {
    pts.delete(e.pointerId); canvas.classList.remove('panning');
    if (g && g.kind === 'press' && e.type === 'pointerup') click(e);
    if (g && g.kind === 'build') game.build.up(e);
    if (g && g.kind === 'pinch' && pts.size) { const [q] = pts.values(); g = { kind: 'pan', x: q.x, y: q.y, x0: q.x, y0: q.y }; return; }
    g = null;
  };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', () => { if (!g) { game.world.setHover(null); game.overlay.tip(null); } });
  canvas.addEventListener('dblclick', (e) => { if (game.mode === 'build' && game.build.double) game.build.double(e); });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); if (game.mode === 'lobby') return; const d = clamp(e.deltaY * (e.deltaMode === 1 ? 18 : 1), -160, 160); if (e.shiftKey && !e.ctrlKey) game.world.rotate(d * 0.003); else game.world.zoom(Math.exp(d * (e.ctrlKey ? 0.008 : 0.0016))); }, { passive: false });
}
function pan(dx, dy) { const w = game.world, k = 1 / w.scale, c = w.cam, a = c.az, up = 1 / Math.max(0.35, Math.sin(c.el)); game.free = true; const mx = -dx * k, my = dy * k * up, b = w.space.bounds; w.look(clamp(c.tx + mx * Math.cos(a) - my * Math.sin(a), b.x0, b.x1), clamp(c.tz - mx * Math.sin(a) - my * Math.cos(a), b.y0, b.y1), 0.6); c.x = c.tx; c.z = c.tz; bus.emit('camera'); }
export function recenter() { game.free = false; follow(null); game.world.resetView(); bus.emit('camera'); }
export function follow(id) { if (game.following === id) return; game.following = id; if (id) game.free = false; bus.emit('follow', id && S.people.get(id)); }

// Une action de l'utilisateur : il est là.
let lastTouch = performance.now(), autoAway = false;
export function touch() { lastTouch = performance.now(); if (autoAway) { autoAway = false; setStatus(null); } }
addEventListener('pointerdown', touch, true); addEventListener('keydown', touch, true);
export const STATUSES = [['', 'Disponible'], ['🔥', 'Concentré'], ['☕', 'En pause'], ['🎧', 'J\'écoute'], ['📞', 'Au téléphone'], ['😴', 'Absent']];
export function setStatus(s) { if (!me()) return; me().status = s || null; emit('set-status', { status: s || null }); bus.emit('person', me()); }

let hoverAt = 0;
function hover(e) {
  if (e.pointerType === 'touch' || performance.now() - hoverAt < 32) return; hoverAt = performance.now();
  const w = game.world;
  if (game.mode === 'lobby') return;
  if (game.mode === 'build') { game.build.hover(e); return; }
  const id = w.pickAvatar(e.clientX, e.clientY, me().id);
  if (id) { w.setHover(null); game.overlay.hoverPerson(id); game.overlay.tip(null); w.canvas.style.cursor = 'pointer'; return; }
  game.overlay.hoverPerson(null);
  const r = w.pickItem(e.clientX, e.clientY, usable);
  w.setHover(r ? r.item.id : null); w.canvas.style.cursor = r ? 'pointer' : '';
  game.overlay.tip(r ? verb(r.item, true) : null, e.clientX, e.clientY);
}
const usable = (r) => { const d = r.def; return d.isBoard || d.isScreen || d.isWorkTable || d.seats || (d.isDoor && r.item.linkedDoorId); };
function verb(item, long) {
  const d = DEFS[item.type], name = item.label || d.name;
  if (d.isBoard) return long ? 'Ouvrir ' + name : name;
  if (d.isWorkTable) return long ? 'Ouvrir ' + name : name;
  if (d.isScreen) return shareOn(item.id) ? 'Voir l\'écran en grand' : 'Partager mon écran ici';
  if (d.isDoor) return 'Prendre le portail';
  if (d.seats) return 'S\'asseoir';
  return name;
}
function click(e) {
  const w = game.world;
  if (game.mode === 'build') { game.build.click(e); return; }
  const id = w.pickAvatar(e.clientX, e.clientY, me().id);
  if (id) { bus.emit('open-person', id, e.clientX, e.clientY); return; }
  const r = w.pickItem(e.clientX, e.clientY, usable);
  if (r) { use(r.item, e); return; }
  const q = w.ground(e.clientX, e.clientY), to = indoors(q.x, q.y);
  if (to.d < 1.5) goTo(to.x, to.y);
}
// Le point le plus proche dans la grande pièce, la terrasse ou une salle.
export function indoors(x, y) {
  const s = game.world.space, gs = S.room.gridSize; let best = null;
  for (const a of [{ x0: 0, y0: 0, x1: gs, y1: gs }, ...s.annexes.map((q) => q.zone)]) { const px = clamp(x, a.x0, a.x1), py = clamp(y, a.y0, a.y1), d = Math.hypot(px - x, py - y); if (!best || d < best.d) best = { x: px, y: py, d }; }
  return best;
}

/* ================= Aller quelque part ================= */

// Les lieux où l'on peut se rendre d'un clic : la grande pièce, puis ses voisines.
export function places() {
  const s = game.world.space, gs = S.room.gridSize, all = everyone().filter((p) => !p.away), here = (id) => (p) => { const z = s.zoneAt(p.x, p.y); return (z && z.annex ? z.id : null) === id; };
  return [{ id: null, name: 'Grande pièce', kind: 'main', x: gs / 2, y: gs / 2 }, ...s.zones.filter((z) => z.annex).map((z) => { const b = z.box; return { id: z.id, name: z.name, kind: z.kind, x: b.open ? b.door.x : b.cx, y: b.open ? b.door.y + b.dy * 3.6 : b.cy }; })].map((p) => { const l = all.filter(here(p.id)); return Object.assign(p, { n: l.length, me: l.includes(me()) }); });
}
export function visit(id) { const p = places().find((q) => q.id === id); if (p && !p.me) goTo(p.x, p.y); }

export function goTo(x, y, then, quiet) {
  const m = me(), s = game.world.space; if (!m) return false;
  follow(null); game.free = false;
  const from = m.pose === 'sit' ? exitOf(m) : m;
  const p = s.findPath(from.x, from.y, x, y);
  if (!p) return false;
  if (m.pose === 'sit') stand(from);
  game.path = p; game.goal = then || null;
  const end = p[p.length - 1];
  if (!quiet) game.world.fx.mark(end.x, s.elevationAt(end.x, end.y), end.y);
  return true;
}
// Se placer près de quelqu'un, face à lui, à portée de voix.
export function goToPerson(p, then) {
  const m = me(), s = game.world.space, d = clamp(S.room.audioRadius * 0.6, 0.8, 1.3), a0 = Math.atan2(m.y - p.y, m.x - p.x);
  for (const da of [0, 0.6, -0.6, 1.2, -1.2, 1.9, -1.9, 2.6, -2.6, Math.PI]) { const x = p.x + Math.cos(a0 + da) * d, y = p.y + Math.sin(a0 + da) * d; if (s.isFree(x, y) && sameSide(s, x, y, p)) return goTo(x, y, then || (() => face(p.x, p.y))); }
  return goTo(p.x, p.y, then);
}
const sameSide = (s, x, y, p) => { const a = s.zoneAt(x, y), b = s.zoneAt(p.x, p.y); return (a && a.id) === (b && b.id); };
export function face(x, y) { const m = me(), d = Math.hypot(x - m.x, y - m.y); if (d > 0.05) { m.dx = (x - m.x) / d; m.dy = (y - m.y) / d; } }

const seatAt = (m) => game.world.space.seats.find((s) => Math.hypot(s.x - m.x, s.y - m.y) < 0.16);
export const taken = (seat) => [...S.people.values()].some((p) => p.pose === 'sit' && Math.hypot(p.x - seat.x, p.y - seat.y) < 0.3);
function exitOf(m) { const s = game.world.space; for (const k of [0.62, 0.8, 1]) { const x = m.x + m.dx * k, y = m.y + m.dy * k; if (s.isFree(x, y)) return { x, y }; } return s.nearestFree(m.x + m.dx * 0.7, m.y + m.dy * 0.7) || { x: m.x, y: m.y }; }
export function sit(seat) {
  const m = me();
  if (taken(seat)) { bus.emit('notice', 'Cette place est déjà prise.'); return; }
  m.x = seat.x; m.y = seat.y; m.dx = seat.dx; m.dy = seat.dy; m.pose = 'sit'; m.speed = 0; game.path = null; game.vx = game.vy = 0; play('drop'); emitPose(true);
}
export function stand(at) { const m = me(); if (!m || m.pose !== 'sit') return; const q = at || exitOf(m); m.pose = 'stand'; m.x = q.x; m.y = q.y; emitPose(true); }
function sitOn(item) {
  const m = me(), s = game.world.space, seats = s.seats.filter((q) => q.item.id === item.id);
  const free = seats.filter((q) => !taken(q)).sort((a, b) => Math.hypot(a.x - m.x, a.y - m.y) - Math.hypot(b.x - m.x, b.y - m.y));
  if (!free.length) { bus.emit('notice', 'Il n\'y a plus de place ici.'); return; }
  if (m.pose === 'sit' && Math.hypot(free[0].x - m.x, free[0].y - m.y) < 0.2) return;
  const from = m.pose === 'sit' ? exitOf(m) : m, p = s.pathToSeat(from.x, from.y, free[0]);
  if (!p) { bus.emit('notice', 'Cette place n\'est pas accessible.'); return; }
  if (m.pose === 'sit') stand(from);
  follow(null); game.free = false; game.path = p; game.goal = () => sit(free[0]);
}

// Agir sur un objet : on s'en approche si besoin, puis l'action se fait.
export function use(item, e) {
  const d = DEFS[item.type], m = me(), f = Space.footprint(item);
  if (d.seats) { sitOn(item); return; }
  if (d.isDoor) { const s = game.world.space; goTo(f.cx, f.cy) || s; return; }
  const a = (item.rotation || 0) * Math.PI / 180, reach = d.isWorkTable ? 1.6 : 1.15, spot = { x: f.cx + Math.sin(a) * reach, y: f.cy + Math.cos(a) * reach };
  const dist = Math.max(0, Math.hypot(Math.max(f.x0 - m.x, 0, m.x - f.x1), Math.max(f.y0 - m.y, 0, m.y - f.y1)));
  if (d.isScreen) {
    const sh = shareOn(item.id);
    if (sh) { bus.emit('open-share', sh.socketId); return; }
    const mine = S.shares.get(m.id);
    if (mine) { ask('share-start', { scope: mine.scope, screenId: item.id, x: f.cx, y: f.cy }); return; }
    if (dist < 5) bus.emit('open-share-menu', item.id); else goTo(spot.x, spot.y, () => { face(f.cx, f.cy); bus.emit('open-share-menu', item.id); });
    return;
  }
  const open = () => bus.emit(d.isWorkTable ? 'open-table' : 'open-board', item);
  // Assis à table ou tout près : on ouvre. Plus loin, on y va d'abord.
  if (dist < 2.6) { if (m.pose !== 'sit') face(f.cx, f.cy); game.path = null; open(); return; }
  if (!goTo(spot.x, spot.y, () => { face(f.cx, f.cy); open(); })) open();
}

/* ================= Avancer ================= */

let lastSent = null, lastSend = 0, stepAcc = 0, portalAt = 0;
function emitPose(force) {
  const m = me(), now = performance.now(); if (!m || !S.online) return;
  const walking = m.speed > 0.2, k = [m.x.toFixed(2), m.y.toFixed(2), m.dx.toFixed(2), m.dy.toFixed(2), walking, m.pose].join();
  if (k === lastSent || (!force && now - lastSend < 1000 / POSITION_SEND_RATE)) return;
  lastSent = k; lastSend = now;
  (walking && !force ? emitLive : emit)('position-update', { x: m.x, y: m.y, direction: { dx: m.dx, dy: m.dy }, isWalking: walking, pose: m.pose });
}

function moveMe(dt) {
  const m = me(), w = game.world, s = w.space;
  let ix = 0, iy = 0;
  for (const c of game.keys) if (MOVE[c]) { ix += MOVE[c][0]; iy += MOVE[c][1]; }
  let tx = 0, ty = 0, max = (game.keys.has('Shift') ? RUN_SPEED : WALK_SPEED) * (game.tag ? game.tag.speed() : 1);
  if (game.tag && game.tag.frozen()) { game.path = null; ix = iy = 0; }
  if (ix || iy) {
    game.path = game.goal = null; w.fx.unmark(); game.free = false; follow(null);
    if (m.pose === 'sit') stand();
    const l = Math.hypot(ix, iy), h = w.heading(ix / l, iy / l); tx = h.dx * max; ty = h.dy * max;
  } else if (game.path) {
    let q = game.path[0], d = Math.hypot(q.x - m.x, q.y - m.y);
    while (d < (game.path.length > 1 ? 0.22 : 0.05)) {
      game.path.shift();
      if (!game.path.length) { game.path = null; w.fx.unmark(); const g = game.goal; game.goal = null; game.vx = game.vy = 0; if (g) g(); break; }
      q = game.path[0]; d = Math.hypot(q.x - m.x, q.y - m.y);
    }
    if (game.path) {
      let left = d; for (let i = 1; i < game.path.length; i++) left += Math.hypot(game.path[i].x - game.path[i - 1].x, game.path[i].y - game.path[i - 1].y);
      if (left > 7) max = Math.max(max, RUN_SPEED * 0.82); // loin : on presse le pas
      const v = Math.min(max, Math.max(0.7, left * 5.5)); tx = (q.x - m.x) / d * v; ty = (q.y - m.y) / d * v;
      // Coincé contre quelqu'un qui a posé un meuble : on recalcule, puis on abandonne.
      game.stuck = m.speed < 0.15 ? (game.stuck || 0) + dt : 0;
      if (game.stuck > 0.6) { game.stuck = 0; const e = game.path[game.path.length - 1], again = !game.retried && s.findPath(m.x, m.y, e.x, e.y); game.retried = !game.retried; game.path = again || null; if (!again) { game.goal = null; w.fx.unmark(); } }
    }
  }
  if (m.pose === 'sit') { m.speed = 0; return; }
  game.vx = damp(game.vx, tx, tx || ty ? 14 : 18, dt); game.vy = damp(game.vy, ty, tx || ty ? 14 : 18, dt);
  if (Math.hypot(game.vx, game.vy) < 0.03 && !tx && !ty) { game.vx = game.vy = 0; }
  const ox = m.x, oy = m.y;
  if (game.vx || game.vy) {
    const steps = Math.ceil(Math.hypot(game.vx, game.vy) * dt / 0.12) || 1;
    for (let i = 0; i < steps; i++) { const q = s.resolve(m.x + game.vx * dt / steps, m.y + game.vy * dt / steps); m.x = q.x; m.y = q.y; }
  }
  // On se frôle, on ne se traverse pas : légère répulsion à l'arrêt.
  if (!tx && !ty) for (const p of S.people.values()) { const dx = m.x - p.x, dy = m.y - p.y, d = Math.hypot(dx, dy); if (d < 0.42 && p.pose !== 'sit' && !p.away) { const k = (0.42 - d) * Math.min(1, dt * 5), a = d > 0.01 ? Math.atan2(dy, dx) : me().order; const q = s.resolve(m.x + Math.cos(a) * k, m.y + Math.sin(a) * k); m.x = q.x; m.y = q.y; } }
  const v = Math.hypot(m.x - ox, m.y - oy) / dt; m.speed = tx || ty ? v : Math.min(v, Math.hypot(game.vx, game.vy));
  if (m.speed > 0.3 && (tx || ty)) { const l = Math.hypot(tx, ty); m.dx = tx / l; m.dy = ty / l; }
  stepAcc += m.speed * dt; if (stepAcc > 0.85) { stepAcc = 0; play('step'); }

  // Portails
  if (performance.now() - portalAt > 900) for (const d of s.doors) if (d.to && Math.hypot(d.x - m.x, d.y - m.y) < 0.45) {
    const o = s.doors.find((q) => q.id === d.to); if (!o) continue;
    const a = (o.item.rotation || 0) * Math.PI / 180, q = s.nearestFree(o.x + Math.sin(a) * 0.95, o.y + Math.cos(a) * 0.95);
    if (q) { portalAt = performance.now(); warp(m, q.x, q.y); m.dx = Math.sin(a); m.dy = Math.cos(a); w.look(m.x, m.y, 0.9, Math.hypot(d.x - q.x, d.y - q.y) > 14); }
    break;
  }
}

function moveOther(p, dt) {
  const t = performance.now() - INTERPOLATION_DELAY, b = p.buf;
  while (b.length > 1 && b[1].t <= t) b.shift();
  const ox = p.x, oy = p.y; let n = b[0];
  if (!n) { p.speed = damp(p.speed, 0, 12, dt); return; }
  if (b.length > 1 && n.t <= t) {
    const q = b[1], gap = Math.hypot(q.x - n.x, q.y - n.y), k = clamp((t - n.t) / Math.max(1, q.t - n.t), 0, 1);
    if (gap > 3 || q.pose !== n.pose) { p.x = q.x; p.y = q.y; if (gap > 3) game.world.fx.puff(q.x, q.y); b.shift(); n = q; } else { p.x = n.x + (q.x - n.x) * k; p.y = n.y + (q.y - n.y) * k; }
  } else if (n.t <= t) { p.x = damp(p.x, n.x, 18, dt); p.y = damp(p.y, n.y, 18, dt); }
  if (n.t <= t) { p.dx = n.dx; p.dy = n.dy; p.pose = n.pose || 'stand'; }
  const v = p.pose === 'sit' ? 0 : Math.hypot(p.x - ox, p.y - oy) / dt;
  p.speed = v > 12 ? 0 : damp(p.speed, v, 14, dt);
}

/* ================= Qui entend qui ================= */

let hearAt = 0, lastNear = new Set();
function hear(now) {
  hearAt = performance.now();
  const m = me(), s = game.world && game.world.space; if (!m || !s || game.mode === 'lobby') return;
  const R = S.room.audioRadius, all = everyone().filter((p) => !p.away);
  for (const p of all) { p.zone = s.zoneAt(p.x, p.y); p.stage = s.stageAt(p.x, p.y); }
  const groups = Space.clusters(all, R), mine = groups.get(m.id), small = S.people.size <= 12, wanted = new Map();
  const talk = [], listeners = [], hearing = [], right = game.world.heading(1, 0);
  for (const p of S.people.values()) {
    if (p.away) { p.hears = p.heard = null; wanted.set(p.id, { connect: true, volume: 0 }); continue; }
    const same = mine !== undefined && groups.get(p.id) === mine;
    p.heard = Space.hearing(m, p, R, !!p.heard, same); p.hears = Space.hearing(p, m, R, !!p.hears, same);
    const d = Math.hypot(p.x - m.x, p.y - m.y), sameRoom = Space.sealed(m.zone) === Space.sealed(p.zone);
    const about = sameRoom && d < R * 1.35 + 0.6;
    const share = S.shares.get(m.id);
    wanted.set(p.id, {
      connect: small || about || !!p.heard || !!p.hears || !!sees(m, p) || !!(share && sees(p, m)),
      mic: !!p.hears || about, cam: sameRoom && (!!p.hears || d < R * 1.35 + 5), screen: !!(share && sees(p, m)),
      volume: p.heard && !(m.muteAll) ? p.heard.volume * S.settings.voice * (p.vol === undefined ? 1 : p.vol) : 0,
      pan: p.heard ? Space.pan(m, p, right, p.heard.why) : 0,
      screenVolume: sameRoom && sees(m, p) ? S.settings.voice : 0, // l'image se voit de partout, le son reste dans la pièce
    });
    if (p.hears) listeners.push(p.id); if (p.heard) hearing.push(p.id);
    if (p.heard && p.hears && p.heard.why !== 'stage' && p.hears.why !== 'stage' && p.heard.why !== 'annonce' && p.hears.why !== 'annonce') talk.push(p.id);
  }
  rtc.sync(wanted);

  const terrace = !!m.zone && m.zone.kind === 'terrace'; // une pause, c'est de proche en proche
  const kind = m.broadcasting ? 'broadcast' : m.zone && m.zone.kind === 'closed' ? 'closed' : m.stage ? 'stage' : m.zone && !terrace ? 'zone' : talk.length ? 'near' : 'alone';
  const key = [kind, m.zone && m.zone.id, talk.join(), listeners.join(), hearing.join(), m.zone && m.zone.name].join('|');
  game.world.activeZone = m.zone ? m.zone.id : null;
  if (key !== game.context.key) { game.context = { key, kind, zone: m.zone, people: talk, listeners, hearing }; bus.emit('context', game.context); }
  // Petit signal quand quelqu'un entre dans la conversation.
  const nearNow = new Set(talk); if (!now && kind !== 'zone') for (const id of nearNow) if (!lastNear.has(id)) { play('near'); break; } lastNear = nearNow;

  // Une bulle au sol par conversation ; la mienne ressort.
  const list = new Map();
  for (const p of all) { const g = groups.get(p.id); if (g === undefined) continue; if (!list.has(g)) list.set(g, { people: [], mine: g === mine }); list.get(g).people.push(p); }
  if (mine === undefined && (!m.zone || terrace) && !m.stage) list.set('moi', { people: [m], mine: true, r: R });
  game.bubbles = [...list.values()];
}
// p voit-il l'écran partagé par o ?
export function sees(p, o) {
  const sh = S.shares.get(o.id); if (!sh) return false;
  if (sh.scope === 'room') return true;
  const s = game.world.space, z = s.zoneAt(p.x, p.y), zo = s.zoneAt(o.x, o.y), pos = screenPos(sh);
  if (Space.sealed(z) !== Space.sealed(zo)) return false;
  if (z && zo && z.id === zo.id && z.kind !== 'terrace') return true;
  return Math.hypot(p.x - o.x, p.y - o.y) < S.room.audioRadius * 1.3 || Math.hypot(p.x - pos.x, p.y - pos.y) < 6;
}

/* ================= Partages d'écran dans le monde ================= */

const virtual = new Map(); // écrans apparus à côté de quelqu'un, faute d'écran proche
export const shareOn = (itemId) => [...S.shares.values()].find((s) => screenOf(s) === itemId);
const screenOf = (sh) => (sh.screenId && S.furniture.has(sh.screenId) ? sh.screenId : 'partage_' + sh.socketId);
function screenPos(sh) { const it = S.furniture.get(sh.screenId); if (it) { const f = Space.footprint(it); return { x: f.cx, y: f.cy }; } return sh; }
// Le meilleur écran pour partager d'ici : dans mon espace, sinon le plus proche.
export function bestScreen() {
  const m = me(), s = game.world.space, z = s.zoneAt(m.x, m.y), st = s.stageAt(m.x, m.y); let best = null, bd = Infinity;
  for (const it of S.furniture.values()) {
    if (it.type !== 'screen' || shareOn(it.id)) continue;
    const f = Space.footprint(it), zi = s.zoneAt(f.cx, f.cy);
    if (Space.sealed(z) !== Space.sealed(zi)) continue;
    let d = Math.hypot(f.cx - m.x, f.cy - m.y); if (z && zi && z.id === zi.id) d -= 10; if (st && Math.hypot(f.cx - st.cx, f.cy - st.cy) < 5) d -= 10;
    if (d < bd) { bd = d; best = it; }
  }
  return best && bd < 6.5 ? best : null;
}
export function refreshShares() {
  const w = game.world; if (!w || !S.room) return;
  const keep = new Set(), used = new Set();
  for (const sh of S.shares.values()) {
    const id = screenOf(sh); keep.add(sh.socketId); used.add(id);
    if (id.startsWith('partage_') && !virtual.has(id)) { const it = { id, type: 'screen', x: sh.x - 1.5, y: sh.y - 0.5, rotation: sh.rotation || 0, virtual: true }; virtual.set(id, it); w._place(it); }
  }
  for (const id of [...virtual.keys()]) if (!used.has(id)) { virtual.delete(id); w.removeFurniture(id); }
  for (const [sid, v] of game.screens) if (!keep.has(sid)) { v.srcObject = null; game.screens.delete(sid); }
  for (const r of w.items.values()) if (r.def.isScreen && !used.has(r.item.id)) w.setScreen(r.item.id, null);
  for (const sh of S.shares.values()) {
    const stream = streamOf(sh.socketId); let v = game.screens.get(sh.socketId);
    if (!stream) { w.setScreen(screenOf(sh), null); continue; }
    if (!v) { v = document.createElement('video'); v.muted = v.autoplay = v.playsInline = true; game.screens.set(sh.socketId, v); }
    if (v.srcObject !== stream) { v.srcObject = stream; v.play().catch(() => {}); }
    w.setScreen(screenOf(sh), v);
  }
  bus.emit('screens');
}
let own = null;
export function streamOf(id) { // flux d'écran à afficher pour ce partage
  if (id !== me().id) return rtc.video(id, 'screen');
  if (!media.screen) return own = null;
  if (!own || own.getVideoTracks()[0] !== media.screen) own = new MediaStream([media.screen]);
  return own;
}
bus.on('shares', (s) => { refreshShares(); hear(true); if (s) bus.emit('share-new', s); });
bus.on('video', (id, k) => { if (k === 'screen') refreshShares(); });
bus.on('tracks', () => { if (S.me && game.mode !== 'lobby') refreshShares(); });

/* ================= Miniatures des tableaux ================= */

async function refreshBoard(it) { const id = boardIdOf(it); if (!S.boards.has(id)) { const r = await ask('board-peek', { boardId: id }); if (r.success) S.boards.set(id, r.board); } game.world.paintBoard(it.id, S.boards.get(id)); }
async function refreshBoards() { S.boards.clear(); imagesFrom('/images/' + encodeURIComponent(S.roomId) + '/', () => { bus.emit('picture'); for (const [id, d] of S.boards) if (d && d.images && d.images.length) boardChanged(id); }); for (const it of S.furniture.values()) if (DEFS[it.type] && DEFS[it.type].isBoard) await refreshBoard(it); }
const dirty = new Set(); let paintTimer = 0;
export function boardChanged(boardId) { dirty.add(boardId); if (!paintTimer) paintTimer = setTimeout(() => { paintTimer = 0; for (const it of S.furniture.values()) if (DEFS[it.type] && DEFS[it.type].isBoard && dirty.has(boardIdOf(it))) game.world.paintBoard(it.id, S.boards.get(boardIdOf(it))); dirty.clear(); }, 350); }
export const boardData = (id) => { if (!S.boards.get(id)) S.boards.set(id, { id, strokes: [], texts: [], postits: [], images: [], template: null, title: null }); return S.boards.get(id); };
const placeItem = (b, kind, it) => { const l = b[kind], i = l.findIndex((o) => o.id === it.id); if (i >= 0) l[i] = it; else l.push(it); };
bus.on('board-put', (d) => { placeItem(boardData(d.boardId), d.kind, d.item); boardChanged(d.boardId); });
bus.on('board-put-many', (d) => { const b = boardData(d.boardId); for (const q of d.items) placeItem(b, q.kind, q.item); boardChanged(d.boardId); });
bus.on('board-remove-many', (d) => { const b = boardData(d.boardId); for (const k of ['strokes', 'texts', 'postits', 'images']) { const gone = new Set(d.refs.filter((r) => r.kind === k).map((r) => r.id)); if (gone.size) b[k] = b[k].filter((o) => !gone.has(o.id)); } boardChanged(d.boardId); });
bus.on('board-shift', (d) => { Space.shiftMany(boardData(d.boardId), d.refs, d.dx, d.dy); boardChanged(d.boardId); });
bus.on('board-remove', (d) => { const b = boardData(d.boardId); b[d.kind] = b[d.kind].filter((o) => o.id !== d.id); boardChanged(d.boardId); });
bus.on('board-cleared', (d) => { const b = boardData(d.boardId); b.strokes = []; b.texts = []; b.postits = []; b.images = []; b.template = null; boardChanged(d.boardId); });
bus.on('board-meta', (d) => { Object.assign(boardData(d.boardId), { template: d.template, title: d.title }); boardChanged(d.boardId); });

/* ================= Objet à portée (touche E) ================= */

let nearAt = 0;
function nearest() {
  nearAt = performance.now(); const m = me(); let best = null, bd = 1.7;
  if (m.pose !== 'sit' && !game.path && m.speed < 5 && game.mode === 'play') for (const r of game.world.items.values()) {
    if (!usable(r) || r.def.isDoor) continue;
    if (r.def.seats) { const s = game.world.space.seats.find((q) => q.item.id === r.item.id && !taken(q)); if (!s) continue; const d = Math.hypot(s.x - m.x, s.y - m.y) + 0.35; if (d < Math.min(bd, 1.15)) { bd = d; best = r; } continue; }
    const f = r.fp, dx = Math.max(f.x0 - m.x, 0, m.x - f.x1), dy = Math.max(f.y0 - m.y, 0, m.y - f.y1), d = Math.hypot(dx, dy) + (r.def.isWorkTable ? 0.3 : 0); if (d < bd) { bd = d; best = r; }
  }
  const id = best && best.item.id;
  if (id !== (game.near && game.near.id) || (game.near && game.near.label !== verb(best.item, true))) { game.near = best ? { id, item: best.item, label: verb(best.item, true) } : null; bus.emit('near', game.near); }
}
export function interact() { const m = me(); if (m.pose === 'sit' && !game.near) { stand(); return true; } if (game.near) { use(game.near.item); return true; } return false; }

/* ================= Réactions ================= */

export function react(emoji) { emit('reaction', { emoji }); showReaction(me().id, emoji); }
function showReaction(id, emoji) { const a = game.world.avatars.get(id); if (a && GESTURE[emoji]) a.play(GESTURE[emoji]); game.overlay.react(id, emoji); if (emoji === '👏') play('clap'); else play('pop'); if (emoji === '🎉') { const p = person(id); game.world.fx.confetti(p.x, p.y, 40); } }
bus.on('reaction', showReaction);

/* ================= Une image ================= */

function tick(dt) {
  measure(dt);
  if (game.mode === 'lobby' || !me()) return;
  const m = me();
  if (game.following) { const p = S.people.get(game.following); if (!p) follow(null); else if (Math.hypot(p.x - m.x, p.y - m.y) > 1.7 && performance.now() - (game.followAt || 0) > 350) { game.followAt = performance.now(); const id = game.following; goToPerson(p); game.following = id; game.world.fx.unmark(); } }
  moveMe(dt); emitPose();
  for (const p of S.people.values()) moveOther(p, dt);
  if (performance.now() - hearAt > 130) hear();
  if (performance.now() - nearAt > 160) nearest();
  if (game.tag) game.tag.tick(dt);
  if (!m.status && performance.now() - lastTouch > 240e3 && !media.speaking) { autoAway = true; setStatus('😴'); }
}

function draw(dt) {
  const w = game.world, m = me();
  if (game.mode === 'lobby' || !m) { if (game.lobbyDraw) game.lobbyDraw(dt); return; }
  let speaker = null, loud = 0.05;
  for (const p of everyone()) {
    p.level = p === m ? (media.speaking ? Math.max(0.25, media.level) : 0) : p.heard ? clamp(rtc.level(p.id) * 3.2, 0, 1) : 0;
    p.talk = p === m ? p.level : p.muted ? 0 : Math.max(p.level > 0.06 ? p.level : 0, p.speaking ? 0.35 : 0);
    if (p !== m && p.heard && p.talk > loud) { loud = p.talk; speaker = p; }
  }
  for (const p of everyone()) {
    const a = w.avatars.get(p.id) || spawn(p), s = a.state;
    s.x = p.x; s.z = p.y; s.dx = p.dx; s.dy = p.dy; s.speed = p.speed; s.sitting = p.pose === 'sit'; s.talking = p.talk; s.hand = p.hand; s.away = p.away || p.status === '😴';
    // On regarde celui qui parle, sinon le voisin de conversation.
    let look = null; if (p.speed < 0.4) { const q = p === m ? speaker : (m.talk > 0.05 && p.heard ? m : speaker && speaker !== p && p.heard ? speaker : null); if (q) look = { x: q.x, z: q.y }; else if (p === m && game.context.people.length === 1) { const o = S.people.get(game.context.people[0]); if (o) look = { x: o.x, z: o.y }; } }
    s.lookAt = look;
  }
  if (!game.free) { const h = w.space.elevationAt(m.x, m.y); w.look(m.x, m.y, h + (w.cam.tplan ? 0 : 0.85)); }
  w.setBubbles(game.bubbles || [], S.room.audioRadius, w.theme.accent);
  w.render(dt, game.free ? null : { x: m.x, z: m.y });
  game.overlay.update(dt);
  if (game.mode === 'build') game.build.track();
}
export const fx = { confetti() { const gs = S.room.gridSize; for (let i = 0; i < 6; i++) game.world.fx.confetti(gs * (0.2 + Math.random() * 0.6), gs * (0.2 + Math.random() * 0.6), 60, 3); game.world.fx.confetti(me().x, me().y, 80, 2); }, spotlight(id) { const a = game.world.avatars.get(id); const g = a && a.group.position; if (g) game.world.fx.spotlight(() => ({ x: g.x, h: g.y, z: g.z }), 6); } };
