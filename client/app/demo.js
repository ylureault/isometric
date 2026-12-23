// Le lieu vivant de la page d'accueil : la grande pièce en réduction, sa terrasse, une salle. Pas de réseau : des figurants discutent,
// et la personne qui visite se promène parmi eux d'un clic.

import { World, supported } from './world/world.js';
import { LOOKS } from './world/palette.js';
import { el, clamp } from './util.js';

const { Space } = window.INSUFFLE;
const RADIUS = 2.4, NAMES = ['Léa', 'Karim', 'Inès', 'Tom', 'Maya', 'Hugo', 'Jeanne', 'Noé', 'Sarah', 'Paul', 'Zoé'];
const look = (skin, hair, shirt, pants, shoes, hairStyle, accessory) => ({ colors: { skin: LOOKS.skin[skin], hair: LOOKS.hair[hair], shirt, pants: LOOKS.pants[pants], shoes: LOOKS.shoes[shoes] }, hairStyle, accessory: accessory || 'none' });
export const CAST = [
  look(1, 1, '#2f9e8f', 0, 1, 'long'), look(3, 0, '#e4603f', 3, 0, 'court', 'glasses'), look(4, 0, '#6b6cff', 1, 1, 'boucle'), look(0, 4, '#3b82f6', 2, 2, 'court'),
  look(2, 1, '#d86a9b', 0, 1, 'chignon'), look(1, 3, '#2a3350', 4, 3, 'court', 'headphones'), look(5, 0, '#f4f1ea', 0, 3, 'carre'), look(0, 2, '#2f9e8f', 3, 1, 'boucle', 'beanie'), look(3, 1, '#e4603f', 1, 1, 'long'),
  look(1, 4, '#3b82f6', 0, 0, 'court', 'glasses'), look(2, 2, '#6b6cff', 3, 1, 'chignon'),
];
const ME = look(1, 1, '#ffde59', 0, 1, 'court');

export function demo(host, onhear) {
  if (!supported()) return null;
  const canvas = el('canvas', { 'aria-hidden': 'true' }), tags = el('div.d-tags', { 'aria-hidden': 'true' }); host.append(canvas, tags);
  let w; try { w = new World(canvas, { maxRatio: 1.75 }); w.setQuality('auto'); } catch (e) { canvas.remove(); tags.remove(); return null; }
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, gs = 14, ENV = 'commun', people = [];
  const { annexes: wings, furniture } = Space.place(ENV, gs), annexes = wings.filter((a) => a.side < 2), items = furniture.filter((f) => !Space.homeOf(f, gs, wings) || Space.homeOf(f, gs, annexes));
  let me = null, touched = false, awake = 0, wander = 3, heard = '';

  const theme = (id) => { w.setRoom({ environment: ENV, gridSize: gs, annexes, theme: { preset: id } }); host.style.setProperty('--sky', w.background()); host.dataset.sky = id; };
  theme(host.dataset.sky || 'jour'); w.setFurniture(items); w.cam.az = w.cam.taz = -Math.PI / 4; // la terrasse à droite, le texte à gauche
  const s = w.space, B = s.bounds, out = s.annexes[0], mid = { x: B.cx - 1.2, y: B.cy + 1.4 };

  const add = (name, l, x, y, o) => { const p = Object.assign({ id: 'd' + people.length, name, x, y, dx: 0, dy: 1, speed: 0, path: null, talk: 0 }, o); p.a = w.addAvatar(p.id, l); p.tag = el('span' + (o && o.me ? '.me' : ''), {}, name); tags.append(p.tag); people.push(p); return p; };
  // Une table qui bosse, une réunion porte fermée, du monde en terrasse, quelqu'un sur l'estrade, quelqu'un qui circule.
  const next1 = () => { const i = people.length; return [NAMES[i], CAST[i]]; }, sit = (test, n) => s.seats.filter(test).slice(0, n).forEach((q) => add(...next1(), q.x, q.y, { sit: true, dx: q.dx, dy: q.dy })), kind = (q) => (s.zoneAt(q.x, q.y) || {}).kind;
  sit((q) => kind(q) === 'talk' && q.item.type === 'chair', 2); sit((q) => kind(q) === 'closed' && q.item.type === 'chair', 3); sit((q) => q.item.type === 'gardenChair', 2);
  const c = gs / 2, bar = items.find((f) => f.type === 'coffeeBar'), b = bar ? Space.footprint(bar) : { cx: c, y1: c }, duo = s.nearestFree(b.cx + 0.4, b.y1 + 0.7), duo2 = s.nearestFree(duo.x + 1.05, duo.y + 0.5);
  add(...next1(), duo.x, duo.y); add(...next1(), duo2.x, duo2.y);
  if (s.stages[0]) { const t = s.stages[0], at = s.nearestFree(t.x0 + (t.x1 - t.x0) * 0.62, t.y1 - 0.8); add(...next1(), at.x, at.y, { solo: true }); }
  const walker = s.nearestFree(c + 1.6, c + 0.6); add(...next1(), walker.x, walker.y, { roam: 2 });
  const start = s.nearestFree(out.door.x + 0.3, out.door.y - 2); me = add('Vous', ME, start.x, start.y, { me: true, dx: 0.5, dy: 1 });
  const byId = new Map(people.map((p) => [p.id, p]));

  const walk = (p, x, y) => { const path = s.findPath(p.x, p.y, clamp(x, B.x0 + 0.4, B.x1 - 0.4), clamp(y, B.y0 + 0.4, B.y1 - 0.4)); if (path && path.length) p.path = path; };
  const beside = (p, q) => { for (let k = 0; k < 10; k++) { const a = Math.atan2(p.y - q.y, p.x - q.x) + (k % 2 ? 1 : -1) * k * 0.35, x = q.x + Math.cos(a) * 1.15, y = q.y + Math.sin(a) * 1.15; if (s.isFree(x, y)) return walk(p, x, y); } walk(p, q.x, q.y); };

  /* ---- Souris et doigt ---- */
  let down = null;
  canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 9 || performance.now() - down.t > 600) return;
    touched = true; host.classList.add('touched'); awake = performance.now() + 7000;
    const id = w.pickAvatar(e.clientX, e.clientY, me.id);
    if (id) return beside(me, byId.get(id));
    const q = w.ground(e.clientX, e.clientY); if (q.x < B.x0 - 1 || q.y < B.y0 - 1 || q.x > B.x1 + 1 || q.y > B.y1 + 1) return;
    walk(me, q.x, q.y); if (me.path) { const g = me.path[me.path.length - 1]; w.fx.mark(g.x, s.elevationAt(g.x, g.y), g.y); }
  });
  canvas.addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse') return; const id = w.pickAvatar(e.clientX, e.clientY, me.id); canvas.style.cursor = 'pointer'; for (const p of people) p.tag.classList.toggle('hover', p.id === id); });

  /* ---- Vie de la salle ---- */
  let turns = new Map(), next = 0, clusters = new Map();
  const step = (p, dt) => {
    if (!p.path) { p.speed = Math.max(0, p.speed - dt * 14); return; }
    let q = p.path[0], d = Math.hypot(q.x - p.x, q.y - p.y);
    while (d < 0.12) { p.path.shift(); if (!p.path.length) { p.path = null; if (p.me) w.fx.unmark(); return; } q = p.path[0]; d = Math.hypot(q.x - p.x, q.y - p.y); }
    const max = p.me ? 3.2 : 1.7; p.speed = Math.min(max, p.speed + dt * 9);
    const m = Math.min(d, p.speed * dt); p.dx = (q.x - p.x) / d; p.dy = (q.y - p.y) / d;
    const r = s.resolve(p.x + p.dx * m, p.y + p.dy * m); p.x = r.x; p.y = r.y;
  };
  const tick = (dt, t) => {
    for (const p of people) {
      if (p.roam !== undefined && !p.path && !calm) { p.roam -= dt; if (p.roam < 0) { p.roam = 5 + Math.random() * 6; const q = people[Math.floor(Math.random() * people.length)]; if (q !== p && !q.solo) beside(p, q); } }
      step(p, dt);
    }
    // Tant que personne ne touche, « Vous » fait la visite.
    if (!touched && !calm) { wander -= dt; if (wander < 0 && !me.path) { wander = 6.5; const list = people.filter((p) => !p.me && !p.solo && Math.hypot(p.x - me.x, p.y - me.y) > 2.2); if (list.length) beside(me, list[Math.floor(Math.random() * list.length)]); } }
    const all = people.map((p) => ({ p, id: p.id, x: p.x, y: p.y, zone: s.zoneAt(p.x, p.y), stage: s.stageAt(p.x, p.y) }));
    clusters = Space.clusters(all, RADIUS);
    const groups = new Map(); for (const o of all) { const g = clusters.get(o.id); if (g === undefined) continue; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(o); }
    const mine = clusters.get(me.id);
    next -= dt; if (next < 0) { next = 2.3; const old = turns; turns = new Map(); for (const [g, l] of groups) { const can = l.filter((o) => !o.p.me && !o.p.path); if (can.length) { let pick = can[Math.floor(Math.random() * can.length)]; if (can.length > 1 && [...old.values()].includes(pick.id)) pick = can[(can.indexOf(pick) + 1) % can.length]; turns.set(g, pick.id); } } }
    const speaking = new Set(turns.values()); for (const p of people) if (p.solo) speaking.add(p.id);
    w.setBubbles([...groups.values()].filter((l) => l.length > 1).map((l) => ({ people: l.map((o) => ({ x: o.x, z: o.y })), mine: l.some((o) => o.id === me.id) })), 1.05, w.theme.accent);

    const m = all.find((o) => o.id === me.id), ears = [];
    for (const o of all) {
      const p = o.p, st = p.a.state, on = speaking.has(p.id) && !p.path;
      p.talk += ((on ? 0.45 + 0.45 * Math.abs(Math.sin(t * 2.7 + p.x)) : 0) - p.talk) * Math.min(1, dt * 7);
      // On regarde qui parle.
      const g = clusters.get(p.id), who = g !== undefined && turns.get(g) !== p.id ? byId.get(turns.get(g)) : null, peer = who || (g !== undefined && !p.path && !p.sit ? (groups.get(g).find((q) => q.id !== p.id) || {}).p : null);
      if (peer && !p.path && !p.sit) { const d = Math.hypot(peer.x - p.x, peer.y - p.y) || 1; p.dx = (peer.x - p.x) / d; p.dy = (peer.y - p.y) / d; }
      Object.assign(st, { x: p.x, z: p.y, dx: p.dx, dy: p.dy, speed: p.path ? p.speed : 0, sitting: !!p.sit, talking: p.talk, lookAt: peer ? { x: peer.x, z: peer.y } : null });
      const h = p.me ? null : Space.hearing(m, o, RADIUS, false, g !== undefined && g === mine), v = h ? h.volume : 0; p.vol = v;
      if (!p.me && v > 0) ears.push(p); p.tag.classList.toggle('near', v > 0); p.tag.classList.toggle('talk', p.talk > 0.25);
    }
    const key = ears.map((p) => p.name + (p.solo ? '*' : '')).join(); if (key !== heard) { heard = key; onhear(ears.map((p) => p.name), ears.length === 1 && ears[0].solo); }
  };

  const frame = () => {
    const wide = innerWidth > 960, port = host.getBoundingClientRect();
    w.inset.tl = wide ? Math.min(640, port.width * 0.41) : 0; w.inset.tb = wide ? 30 : 0; w.cam.tview = wide ? Math.max(15, 25.5 * port.height / Math.max(300, port.width - w.inset.tl)) : Math.max(12, 19 * port.height / port.width);
    w.look(mid.x + (me.x - mid.x) * 0.3, mid.y + (me.y - mid.y) * 0.3, 0.7);
  };
  frame(); Object.assign(w.cam, { x: mid.x, z: mid.y, view: w.cam.tview * 1.25 }); Object.assign(w.inset, { l: w.inset.tl, b: w.inset.tb });

  // Si la machine peine vraiment, la salle s'arrête sur image et ne repart que quand on y touche.
  let last = 0, seen = true, t = 0, raf = 0, n = 0, beat = 0, frozen = false;
  const loop = (now) => {
    raf = requestAnimationFrame(loop); if (!seen || document.hidden) { last = now; return; }
    if ((w.quality === 'low' && now - last < 32) || (frozen && now > awake)) return;
    const real = (now - last) / 1000; if (++n > 4 && real < 4) beat = beat ? beat * 0.85 + real * 0.15 : real; if (n > 16 && !frozen && w.quality === 'low' && beat > 0.13) { frozen = true; host.classList.add('frozen'); }
    const dt = Math.min(0.1, real || 0.016); last = now; t += dt; frame(); tick(dt, t); w.render(dt, null);
    // Les prénoms s'écartent quand deux personnes se touchent.
    const mini = w.scale < 30, put = []; for (const p of people) { const q = w.project(p.x, (p.a.state.h || 0) + (p.sit ? 1.52 : 1.86), p.y); p.sx = q.x; p.sy = q.y; p.tag.classList.toggle('mini', mini); }
    for (const p of people.slice().sort((a, b) => (b.me ? 1 : 0) - (a.me ? 1 : 0) || b.sy - a.sy)) {
      let y = p.sy; const half = 9 + p.name.length * 4; if (p.vol > 0 || p.me) { for (const o of put) if (Math.abs(o.x - p.sx) < half + o.half && Math.abs(o.y - y) < 24) y = o.y - 25; put.push({ x: p.sx, y, half }); }
      p.lift = (p.lift || 0) + (p.sy - y - (p.lift || 0)) * Math.min(1, dt * 9); p.tag.style.transform = `translate(${p.sx.toFixed(1)}px,${(p.sy - p.lift).toFixed(1)}px) translate(-50%,-100%)`;
    }
    if (!host.classList.contains('live')) host.classList.add('live');
  };
  new IntersectionObserver((e) => { seen = e[0].isIntersecting; }, { rootMargin: '80px' }).observe(host);
  let dead = false; w.warm().then(() => { if (!dead) raf = requestAnimationFrame(loop); });
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); dead = true; cancelAnimationFrame(raf); host.classList.remove('live'); canvas.hidden = tags.hidden = true; });
  return { theme: (id) => { awake = Math.max(awake, performance.now() + 600); theme(id); }, world: w, people, me };
}
