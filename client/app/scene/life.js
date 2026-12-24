// La vie de la scène : qui parle, qui écrit, qui se lève, qui va voir les autres.
// Tout part des postes calculés par shared/scene.js ; ici, on les fait vivre.

import { clamp } from '../util.js';

const RHYTHM = { calme: 0.62, normal: 1, vif: 1.65 };
const IDEAS = ['Écouter d\'abord', 'Moins de réunions', 'Un cap en une phrase', 'Tester lundi', 'Demander aux clients', 'Dire non plus souvent', 'Finir avant de lancer', 'Fêter les victoires', 'Qui décide ?', 'Un point le jeudi', 'Faire simple', 'Par quoi commencer ?', 'Trois priorités', 'On garde quoi ?', 'On arrête quoi ?', 'Et si on osait ?', 'Une équipe par sujet', 'Se voir en vrai', 'Partager les notes', 'Un essai de 30 jours'];
const NOTES = ['#FFE066', '#FF9F7D', '#9AD6C4', '#A9C4F5', '#F4B6D2'], INKS = ['#3b6ff0', '#e4603f', '#1d2138', '#2f9e8f'];
const between = (a, b) => a + Math.random() * (b - a), one = (l) => l[Math.floor(Math.random() * l.length)], far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export class Life {
  // o : { onemote(personne, émoji), looks(i) }
  constructor(world, config, scene, o) {
    this.w = world; this.s = world.space; this.c = config; this.scene = scene; this.o = o; this.k = RHYTHM[config.rythme] || 1; this.t = 0; this.react = 3;
    this.people = scene.personnes.map((q, i) => { const p = { id: q.id, name: q.prenom, act: q.activite, x: q.x, y: q.y, dx: q.dx, dy: q.dy, sit: q.assis, home: { x: q.x, y: q.y, dx: q.dx, dy: q.dy, sit: q.assis }, speed: 0, path: null, talk: 0, busy: 0, look: null }; p.a = world.addAvatar(p.id, o.look(i)); p.a.yaw = Math.atan2(p.dx, p.dy); return p; });
    this.by = new Map(this.people.map((p) => [p.id, p]));
    this.posts = scene.postes.map((q) => Object.assign({}, q, { crew: q.membres.map((id) => this.by.get(id)), turn: between(0, 2), next: between(1.5, 5), who: null, guests: new Set() }));
    for (const q of this.posts) for (const p of q.crew) p.post = q;
    this.walkers = this.people.filter((p) => p.act === 'circuler'); this.walkers.forEach((p) => { p.busy = between(0.3, 4); });
    this.visit = 4 / this.k; this.camps = this.posts.find((q) => q.camps); if (this.camps) { world.setCamps(this.camps.camps); this.count(); }
    this.ideas = (config.idees.length ? config.idees : IDEAS).slice(); this.idea = 0; this.boards = new Map();
    for (const f of scene.meubles) if (world.items.get(f.id) && world.items.get(f.id).canvas) this.seed(f);
    this.pose();
  }

  /* ---- Marcher ---- */
  go(p, x, y, then) {
    const s = this.s; let from = p; p.path = null; const steps = [];
    if (p.sit) { from = s.nearestFree(p.x + p.dx * 0.62, p.y + p.dy * 0.62) || p; steps.push(Object.assign({ loose: true }, from)); p.sit = false; } // on se lève devant sa chaise
    const path = s.findPath(from.x, from.y, x, y); if (!path || !path.length) { if (steps.length) p.path = steps; return false; }
    p.path = steps.concat(path.map((q) => ({ x: q.x, y: q.y }))); p.then = then || null; p.look = null; p.doing = null; return true;
  }
  back(p) { // chacun retrouve sa place, assis ou debout
    const h = p.home, near = h.sit ? this.s.nearestFree(h.x + h.dx * 0.62, h.y + h.dy * 0.62) : h, ok = this.go(p, near.x, near.y, () => { p.away = null; p.sit = h.sit; p.dx = h.dx; p.dy = h.dy; }); if (!ok) { p.away = null; Object.assign(p, { x: h.x, y: h.y, dx: h.dx, dy: h.dy, sit: h.sit }); return; }
    if (h.sit) p.path.push({ x: h.x, y: h.y, loose: true });
  }
  step(p, dt) {
    if (!p.path) { p.speed = Math.max(0, p.speed - dt * 12); return; }
    let q = p.path[0], d = far(q, p); while (d < 0.09) { p.path.shift(); if (!p.path.length) return this.arrive(p); q = p.path[0]; d = far(q, p); }
    // Avancer, c'est se rapprocher du but. Bouger ne suffit pas : quelqu'un debout sur
    // le point d'arrivée nous repousserait sans fin. Au bout d'un instant on se faufile,
    // et si ça ne suffit pas on refait son chemin depuis là où l'on est.
    if (p.goal !== q || d < p.best - 0.04) { if (p.goal !== q) p.held = 0; p.goal = q; p.best = d; p.wait = 0; } else p.wait += dt;
    if (p.wait > 0.6) p.held = 1; if (p.wait > 2.5) return this.reroute(p);
    p.speed = Math.min((q.loose ? 1 : 1.55) * (0.75 + this.k * 0.25), p.speed + dt * 6); const m = Math.min(d, p.speed * dt); p.dx = (q.x - p.x) / d; p.dy = (q.y - p.y) / d; let nx = p.x + p.dx * m, ny = p.y + p.dy * m;
    if (!q.loose) { // on contourne les gens qu'on croise, sans jamais s'arrêter
      let ux = 0, uy = 0; if (!p.held) for (const o of this.people) if (o !== p && !o.sit) { const e = Math.hypot(nx - o.x, ny - o.y); if (e < 0.55 && e > 0.01) { const f = (0.55 - e) * 0.35, ex = (nx - o.x) / e, ey = (ny - o.y) / e; ux += (ex - ey * 0.6) * f; uy += (ey + ex * 0.6) * f; } }
      const u = Math.hypot(ux, uy), k = u > 2 * dt ? 2 * dt / u : 1; nx += ux * k; ny += uy * k; // à plusieurs, les poussées s'ajoutent : jamais de bond
      const r = this.s.resolve(nx, ny); nx = r.x; ny = r.y;
    }
    p.x = nx; p.y = ny;
  }
  arrive(p) { p.path = p.goal = null; const f = p.then; p.then = null; if (f) f(); }
  reroute(p) {
    p.goal = null; const firm = p.path.filter((q) => !q.loose), end = firm[firm.length - 1], last = p.path[p.path.length - 1], tail = last.loose && last !== end ? [last] : [], path = end && this.s.findPath(p.x, p.y, end.x, end.y);
    if (path && path.length) p.path = path.map((q) => ({ x: q.x, y: q.y })).concat(tail); else { p.x = last.x; p.y = last.y; this.arrive(p); }
  }
  // Une place debout autour d'un poste, pour qui vient en visite.
  beside(q, p) {
    const r = q.type === 'cercle' || q.type === 'comptoir' ? 1.15 : q.type === 'tableau' ? 1.5 : 1.95, a0 = Math.atan2(p.y - q.y, p.x - q.x); for (let i = 0; i < 14; i++) { const a = a0 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.42, x = q.x + Math.cos(a) * r, y = q.y + Math.sin(a) * r; if (this.s.isFree(x, y, 0.3) && this.people.every((o) => o === p || Math.hypot(o.x - x, o.y - y) > 0.62)) return { x, y }; } return null;
  }
  pay(p, q, stay) { // rendre visite
    const at = this.beside(q, p); if (!at) return false; p.away = q; return this.go(p, at.x, at.y, () => { q.guests.add(p); p.look = q; p.dx = q.x - p.x; p.dy = q.y - p.y; this.norm(p); p.busy = stay; if (Math.random() < 0.55) { p.a.play('wave'); const o = one(this.here(q).filter((z) => z !== p)); if (o && !o.doing) setTimeout(() => o.a.play('wave'), 350); } });
  }
  norm(p) { const l = Math.hypot(p.dx, p.dy) || 1; p.dx /= l; p.dy /= l; }
  here(q) { return q.crew.filter((p) => !p.path && !p.away).concat([...q.guests].filter((p) => !p.path)); }
  emote(p, name, emoji) { p.a.play(name); if (emoji && this.c.reactions) this.o.onemote(p, emoji); }

  /* ---- Les tableaux se remplissent ---- */
  seed(f) {
    const type = f.type, b = { f, n: 0, data: { strokes: [], texts: [], postits: [] } }, d = b.data; b.kind = type === 'postItBoard' ? 'notes' : type === 'flipchart' ? 'liste' : 'schema'; b.max = b.kind === 'notes' ? 12 : 6;
    if (b.kind === 'notes') { b.cells = Array.from({ length: 12 }, (_, i) => i).sort(() => Math.random() - 0.5).filter((i) => i !== 0 && i !== 11); b.cells.unshift(0, 11); for (let i = 0; i < 4; i++) this.write(b, true); } // les deux coins d'abord : le cadre ne bouge plus
    if (b.kind === 'liste') { d.texts.push({ x: 0, y: 0, size: 54, text: one(['Nos idées', 'On fait quoi ?', 'Le plan']), color: INKS[2] }); d.strokes.push({ type: 'shape', shape: 'line', x: 0, y: 74, w: 400, h: 0, color: INKS[1], width: 7 }, { type: 'shape', shape: 'line', x: 0, y: 660, w: 1, h: 0, color: '#fcfcfa', width: 1 }); this.write(b, true); }
    if (b.kind === 'schema') { d.strokes.push({ type: 'shape', shape: 'ellipse', x: 0, y: 160, w: 230, h: 150, color: INKS[0], width: 8 }, { type: 'shape', shape: 'rect', x: 640, y: 0, w: 250, h: 130, color: INKS[1], width: 8 }, { type: 'shape', shape: 'line', x: 0, y: 540, w: 1, h: 0, color: '#fcfcfa', width: 1 }); d.texts.push({ x: 58, y: 210, size: 40, text: 'Ici', color: INKS[2] }); }
    this.boards.set(f.id, b); this.w.paintBoard(f.id, d);
  }
  write(b, quiet) {
    const d = b.data, text = () => this.ideas[this.idea++ % this.ideas.length], i = b.n++;
    if (b.kind === 'notes') { if (i < 12) { const c = b.cells[i]; d.postits.push({ x: (c % 4) * 200, y: Math.floor(c / 4) * 162, w: 184, h: 148, color: NOTES[(c * 7 + i) % 5], text: text(), votes: 0 }); } else if (i < 24) one(d.postits).votes++; else { b.n = 0; d.postits = []; for (let q = 0; q < 4; q++) this.write(b, true); } }
    if (b.kind === 'liste') { if (i < 6) d.texts.push({ x: 0, y: 112 + i * 92, size: 38, text: (i + 1) + '. ' + (text().length > 22 ? this.ideas[(this.idea - 1) % this.ideas.length].slice(0, 21) + '…' : this.ideas[(this.idea - 1) % this.ideas.length]), color: INKS[i % 2 ? 0 : 2] }); else { b.n = 0; d.texts.length = 1; this.write(b, true); } }
    if (b.kind === 'schema') {
      const more = [{ type: 'shape', shape: 'arrow', x: 250, y: 200, w: 350, h: -110, color: INKS[2], width: 8 }, { t: { x: 690, y: 40, size: 40, text: 'Le cap', color: INKS[1] } }, { type: 'shape', shape: 'rect', x: 640, y: 220, w: 250, h: 130, color: INKS[3], width: 8 }, { type: 'shape', shape: 'arrow', x: 250, y: 250, w: 350, h: 30, color: INKS[2], width: 8 }, { t: { x: 672, y: 260, size: 40, text: 'L\'équipe', color: INKS[3] } }, { type: 'shape', shape: 'ellipse', x: 320, y: 390, w: 250, h: 140, color: INKS[0], width: 8 }, { t: { x: 372, y: 436, size: 40, text: 'Lundi', color: INKS[0] } }];
      if (i < more.length) { const m = more[i]; if (m.t) d.texts.push(m.t); else d.strokes.push(m); } else if (i > more.length + 3) { b.n = 0; d.strokes.length = 3; d.texts.length = 1; }
    }
    if (!quiet) this.w.paintBoard(b.f.id, d);
  }

  /* ---- Chaque poste a son rythme ---- */
  tick(q, dt) {
    const here = this.here(q); q.turn -= dt; q.next -= dt * this.k;
    if (q.type === 'allees') return;
    if (q.type === 'scene') return this.stage(q);
    if (q.type === 'public') return this.crowd(q, here);
    if (q.type === 'piste') return this.party(q, here);
    if (q.type === 'debat') return this.debate(q, here);
    const can = here.filter((p) => !p.doing); // la parole tourne
    if (q.turn < 0 || (q.who && (q.who.path || q.who.away && !q.guests.has(q.who)))) { q.turn = between(2.2, 4.8); const l = can.filter((p) => p !== q.who); q.who = here.length > 1 && l.length ? one(l) : null; if (q.type === 'table' || q.type === 'salle') for (const p of here) if (p.sit && !p.doing2) p.note = p !== q.who && p.act !== 'pause' && Math.random() < 0.3 ? between(2, 4) : 0; }
    for (const p of here) if (p.note) p.note = Math.max(0, p.note - dt);
    if (q.type === 'tableau' && q.next < 0) {
      q.next = between(3.5, 7); const b = this.boards.get(q.meuble); if (!b || q.crew.some((p) => p.doing || p.toBoard)) return; const p = one(q.crew.filter((z) => !z.path && !z.away)); if (!p) return;
      const e = q.ecrire, side = between(-0.42, 0.42), at = this.s.nearestFree(e.x + e.dy * side, e.y - e.dx * side); p.toBoard = true;
      const start = () => { p.dx = e.dx; p.dy = e.dy; p.doing = 'write'; p.busy = between(1.8, 3); p.end = () => { this.write(b); p.doing = null; q.who = p; q.turn = between(2, 3.4); p.look = null; p.dx = q.x - p.x || -e.dx; p.dy = q.y - p.y || -e.dy; this.norm(p); p.busy = q.turn; p.end = () => { p.toBoard = false; this.back(p); }; }; };
      if (!this.go(p, at.x, at.y, start)) p.toBoard = false;
    }
  }
  stage(q) {
    const p = q.crew[0], pub = this.posts.find((z) => z.scene === q.id); q.who = q.clap > this.t ? null : p; if (!q.aim) q.aim = pub || { x: p.x, y: p.y + 5 };
    if (!p.path) { p.look = null; p.dx = q.aim.x - p.x; p.dy = q.aim.y - p.y; this.norm(p); }
    if (q.next < 0 && !p.path && q.estrade) { q.next = between(4, 8); const [x0, y0, x1, y1] = q.estrade, at = this.s.nearestFree(between(x0 + 0.7, x1 - 0.7), between(y1 - 1, y1 - 0.5)); if (this.s.stageAt(at.x, at.y)) { const l = this.s.findPath(p.x, p.y, at.x, at.y); if (l && l.every((z) => this.s.stageAt(z.x, z.y))) this.go(p, at.x, at.y); } }
    if (pub && pub.applause === undefined) pub.applause = between(9, 15);
  }
  crowd(q, here) {
    q.applause = (q.applause === undefined ? 12 : q.applause) - (this.dt || 0) * this.k; const st = this.posts.find((z) => z.id === q.scene), sp = st && st.crew[0];
    for (const p of here) { p.look = sp; if (p.note) p.note = Math.max(0, p.note - this.dt); }
    if (q.applause < 0) { q.applause = between(16, 26); if (st) st.clap = this.t + 2.2; here.forEach((p, i) => { if (Math.random() < 0.9) setTimeout(() => this.emote(p, 'clap', i % 4 === 0 && '👏'), Math.random() * 500); }); q.next = Math.max(q.next, 4); return; }
    if (q.next < 0 && here.length) { q.next = between(4, 9); const p = one(here); if (Math.random() < 0.6) { p.hand = between(2.2, 3.6); } else p.note = between(3, 6); }
  }
  party(q, here) { for (const p of here) { p.busy -= this.dt; if (p.busy < 0) { p.busy = between(1.6, 4) / this.k; const n = one(['dance', 'dance', 'dance', 'jump', 'clap', 'laugh']); this.emote(p, n, Math.random() < 0.12 && one(['🎉', '🥳', '❤️'])); } } if (q.next < 0) { q.next = between(7, 11); this.w.fx.confetti(q.x + between(-1.5, 1.5), q.y + between(-1.5, 1.5), 80); } }
  debate(q, here) {
    if (q.turn < 0) { q.turn = between(2.4, 4.6); q.who = here.length > 1 ? one(here) : null; }
    if (q.next < 0 && here.length) { q.next = between(3.5, 7); const p = one(here), gs = this.scene.taille, side = p.x < gs / 2 ? 0.75 : 0.25, at = this.s.nearestFree(gs * side + between(-0.14, 0.14) * gs, clamp(p.y + between(-2, 2), 3.5, gs - 1.5)); this.go(p, at.x, at.y, () => { p.dx = gs / 2 - p.x; p.dy = 0; this.norm(p); this.count(); }); }
  }
  count() { const gs = this.scene.taille, n = { left: 0, right: 0 }; for (const p of this.camps.crew) n[p.x < gs / 2 ? 'left' : 'right']++; this.w.countCamps(n); }

  /* ---- Le temps passe ---- */
  update(dt) {
    this.dt = dt; this.t += dt; const social = this.posts.filter((q) => ['tableau', 'table', 'cercle', 'comptoir', 'salle'].includes(q.type));
    for (const p of this.people) {
      this.step(p, dt); if (p.hand) p.hand = Math.max(0, p.hand - dt);
      if (p.path || p.act === 'fete') continue;
      if (p.end) { p.busy -= dt; if (p.busy < 0) { const f = p.end; p.end = null; f(); } } else if (p.away) { p.busy -= dt * this.k; if (p.busy < 0) { p.away.guests.delete(p); p.look = null; if (p.act !== 'circuler') this.back(p); else { p.away = null; p.busy = 0.2; } } } else if (p.act === 'circuler') { p.busy -= dt * this.k; if (p.busy < 0) { const l = social.filter((q) => q !== p.last && q.type !== 'salle'), q = one(l); p.last = q; p.busy = between(1, 3); if (!q || !this.pay(p, q, between(4, 9))) { const gs = this.scene.taille, at = this.s.nearestFree(between(1.5, gs - 1.5), between(4, gs - 1.5)); this.go(p, at.x, at.y); } } }
    }
    // De temps en temps, quelqu'un quitte son groupe pour aller voir les autres.
    this.visit -= dt * this.k; if (this.visit < 0) { this.visit = between(5, 10); const out = this.people.filter((p) => p.away && p.act !== 'circuler').length; if (out < Math.max(1, this.people.length * 0.12)) { const p = one(social.filter((q) => q.crew.length > 2).flatMap((q) => q.crew).filter((z) => !z.path && !z.away && !z.end && !z.toBoard && z.post.who !== z)), l = p && social.filter((q) => q !== p.post && q.type !== 'salle'); if (p && l.length) this.pay(p, one(l), between(6, 12)); } }
    for (const q of this.posts) this.tick(q, dt);
    this.react -= dt * this.k; if (this.react < 0) { this.react = between(3.5, 7); const q = one(social), l = q ? this.here(q).filter((p) => !p.doing) : []; if (l.length > 1) { const [n, e] = one(q.type === 'tableau' ? [['thumb', '👍'], ['clap', '👏'], ['thumb', '💡']] : [['laugh', '😂'], ['laugh', '😄'], ['thumb', '👍'], ['love', '❤️'], ['clap', '👏']]), p = one(l); this.emote(p, n, e); if (n === 'laugh') { const o = one(l.filter((z) => z !== p)); setTimeout(() => this.emote(o, 'laugh'), 260); } } }
    this.pose(dt);
  }
  // Ce que chacun montre : la bouche, le regard, les mains.
  pose(dt) {
    const speakers = new Set(this.posts.map((q) => q.who).filter(Boolean));
    for (const q of this.posts) for (const p of [...q.crew, ...q.guests]) if (!p.path && !p.doing && !(p.away && p.away !== q)) { const w = q.who && q.who !== p ? q.who : null; p.peer = q.type === 'public' ? p.look : q.type === 'scene' ? null : w || (q.who === p ? null : p.look || (p.sit ? null : q)); if (w && !p.sit && q.type !== 'debat') { p.dx += (w.x - p.x) / (far(w, p) || 1) * 0.12; p.dy += (w.y - p.y) / (far(w, p) || 1) * 0.12; this.norm(p); } if (q.who === p && !p.sit && q.type !== 'scene' && !p.end) { const o = this.here(q).find((z) => z !== p); if (o) { p.dx += (o.x - p.x) * 0.06; p.dy += (o.y - p.y) * 0.06; this.norm(p); } } }
    for (const p of this.people) {
      const on = speakers.has(p) && !p.path && !p.doing; p.talk += ((on ? 0.45 + 0.45 * Math.abs(Math.sin(this.t * 2.7 + p.x * 3)) : 0) - p.talk) * Math.min(1, (dt || 1) * 7);
      Object.assign(p.a.state, { x: p.x, z: p.y, dx: p.dx, dy: p.dy, speed: p.path ? p.speed : 0, sitting: !!p.sit, talking: p.talk, hand: !!p.hand, act: p.path ? null : p.doing || (p.note && p.sit && !on ? 'type' : null), lookAt: p.path || p.doing || (p.note && !on) || !p.peer ? null : { x: p.peer.x, z: p.peer.y } });
    }
    if (this.c.bulles) this.w.setBubbles(this.posts.filter((q) => ['cercle', 'comptoir', 'tableau'].includes(q.type)).map((q) => ({ q, l: this.here(q).filter((p) => far(p, q) < 2.6) })).filter((g) => g.l.length > 1).map(({ q, l }) => ({ people: l.map((p) => ({ x: p.x, z: p.y })), mine: !!q.who })), 0.8, this.accent);
  }
}
