// Former des groupes : au hasard ou à la main, gardés pour la prochaine fois,
// avec une consigne, un temps, et une alerte avant la fin.

import { S, bus, CONSTANTS, everyone } from '../state.js';
import { ask } from '../net.js';
import { game } from '../game.js';
import { el, fill, names, plural, shuffle } from '../util.js';
import { modal, button, toast, ask as prompt, choice, confirm, ic } from './kit.js';
import { fail } from './session.js';
import { bring } from './people.js';
import { play } from '../sound.js';

const LAST = 'Dernière répartition';
const present = () => everyone().filter((p) => !p.away && p.pid);

// Places libres et espacées à l'intérieur d'un espace.
export function spots(z, n) {
  const s = game.world.space, out = [];
  for (const gap of [1, 0.75, 0.55]) {
    out.length = 0; const c = [];
    for (let x = z.x0 + 0.5; x <= z.x1 - 0.4; x += gap / 2) for (let y = z.y0 + 0.5; y <= z.y1 - 0.4; y += gap / 2) { const q = s.zoneAt(x, y); if (s.isFree(x, y) && !s.stageAt(x, y) && (z.free ? !q : q && q.id === z.id)) c.push({ x, y, d: Math.hypot(x - z.cx, y - z.cy) }); }
    c.sort((a, b) => a.d - b.d); for (const p of c) { if (out.every((o) => Math.hypot(o.x - p.x, o.y - p.y) >= gap)) out.push(p); if (out.length >= n) return out; }
  }
  return out;
}

// Un lieu par groupe : celui d'avant s'il est libre, sinon les salles de réunion,
// puis les espaces de la grande pièce, puis des cercles assez éloignés pour ne pas se gêner.
export function allot(sizes, wanted) {
  const zones = game.world.space.zones.filter((z) => z.kind !== 'terrace').sort((a, b) => !!b.annex - !!a.annex || (b.kind === 'closed') - (a.kind === 'closed') || (a.kind === 'table') - (b.kind === 'table')), used = new Set(), out = sizes.map(() => null);
  const take = (i, z) => { const s = spots(z, sizes[i]); if (s.length < sizes[i]) return false; used.add(z.id); out[i] = { id: z.id, name: z.name, s }; return true; };
  sizes.forEach((n, i) => { const z = wanted && wanted[i] && zones.find((q) => q.id === wanted[i] && !used.has(q.id)); if (z && n) take(i, z); });
  const order = sizes.map((n, i) => i).filter((i) => !out[i] && sizes[i]).sort((a, b) => sizes[b] - sizes[a] || a - b);
  for (const i of order) for (const z of zones) if (!used.has(z.id) && take(i, z)) break;
  const left = order.filter((i) => !out[i]); if (!left.length) return out;
  const gs = S.room.gridSize, sp = game.world.space, c = []; for (let x = 2; x <= gs - 2; x += 1) for (let y = 3; y <= gs - 2; y += 1) if (!sp.zoneAt(x, y) && !sp.stageAt(x, y)) c.push({ x, y });
  const circles = [], pool = shuffle(c); let far = Math.max(3.4, S.room.audioRadius * 2.2 + 1);
  for (; far > 2.6; far *= 0.85) for (const p of pool) { const i = left[circles.length]; if (i === undefined) return out; if (circles.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < far)) continue; const s = spots({ x0: p.x - 1.7, y0: p.y - 1.7, x1: p.x + 1.7, y1: p.y + 1.7, cx: p.x, cy: p.y, free: true }, sizes[i]); if (s.length >= sizes[i]) { circles.push(p); out[i] = { id: null, name: 'Grande pièce', s }; } }
  return out;
}

export async function launchGroups(groups, o) {
  o = o || {}; const by = new Map(present().map((p) => [p.pid, p])), live = groups.map((g) => ({ place: g.place, all: g.members, here: g.members.map((m) => by.get(m.pid)).filter(Boolean) })), full = live.filter((g) => g.here.length);
  if (!full.length) { toast('Mettez au moins une personne dans un groupe.'); return false; }
  const at = allot(full.map((g) => g.here.length), full.map((g) => g.place)); if (at.some((a) => !a)) { toast('Pas assez de place pour autant de groupes. Essayez-en moins.', { kind: 'bad' }); return false; }
  const moves = []; full.forEach((g, i) => g.here.forEach((p, k) => { const rest = g.here.filter((q) => q !== p).map((q) => q.pseudo), n = live.indexOf(g) + 1; moves.push({ socketId: p.id, x: at[i].s[k].x, y: at[i].s[k].y, note: 'Groupe ' + n + (at[i].id ? ', ' + at[i].name : '') + (rest.length ? ' : avec ' + (rest.length > 6 ? rest.slice(0, 5).join(', ') + ' et ' + (rest.length - 5) + ' autres' : names(rest)) + '.' : '.') }); }));
  for (const t of S.timers.values()) if (t.kind === 'groups') await ask('cancel-timer', { timerId: t.id });
  const r = fail(await ask('admin-teleport', { moves, reason: 'Vous voilà en petit groupe. Bon échange !' })); if (!r.success) return false;
  if (o.brief) fail(await ask('set-brief', { text: o.brief })); if (o.minutes) fail(await ask('create-timer', { duration: Math.round(o.minutes * 60), label: 'Travail en groupes', kind: 'groups' }));
  if (o.keep !== false) ask('save-groups', { name: LAST, groups: live.map((g) => { const i = full.indexOf(g); return { place: i >= 0 ? at[i].id : g.place, members: g.all }; }) });
  toast(plural(full.length, 'groupe') + (full.length > 1 ? ' formés.' : ' formé.'), { icon: 'groups' }); return true;
}

export async function gather() { const l = [...S.people.values()].filter((p) => !p.away); if (!l.length) { toast('Vous êtes seul dans la salle.'); return; } const r = fail(await bring(l, S.me.pseudo + ' rassemble tout le monde')); if (r.success) toast('Tout le monde est autour de vous.', { icon: 'gather' }); }

/* ================= Composer ================= */

export function groupsDialog() {
  const ref = (p) => ({ pid: p.pid, pseudo: p.pseudo }); let count = Math.max(2, Math.min(10, Math.round((present().length - 1) / 4) || 2)), aside = [ref(S.me)], groups = [], minutes = 0, picked = null, drag = null;
  const grid = el('div.gcols'), sets = el('div.gsets'), brief = el('input', { maxLength: CONSTANTS.MAX_BRIEF_LENGTH, placeholder: 'Consigne affichée à tous (facultatif)', 'aria-label': 'Consigne' }), go = button('Lancer les groupes', { class: 'primary', onclick: async () => { go.classList.add('busy'); const ok = await launchGroups(groups, { minutes, brief: brief.value.trim() }); go.classList.remove('busy'); if (ok) m.close(); } }, 'groups');
  const deal = (list) => { groups = Array.from({ length: count }, (_, i) => ({ place: groups[i] ? groups[i].place : null, members: [] })); list.forEach((p, i) => groups[i % count].members.push(p)); };
  const everybody = () => groups.flatMap((g) => g.members), mix = () => deal(shuffle(everybody()));
  // Arrivées et départs pendant qu'on compose : personne ne se perd.
  const settle = () => { const known = new Set([...everybody(), ...aside].map((p) => p.pid)); for (const p of present()) if (!known.has(p.pid)) aside.push(ref(p)); const here = new Set(present().map((p) => p.pid)); aside = aside.filter((p) => here.has(p.pid)); };
  const move = (pid, to) => { let p = null; for (const l of [aside, ...groups.map((g) => g.members)]) { const i = l.findIndex((q) => q.pid === pid); if (i >= 0) p = l.splice(i, 1)[0]; } if (p) (to < 0 ? aside : groups[to].members).push(p); picked = null; draw(); };
  const n = choice([2, 3, 4, 5, 6, 8, 10].map((i) => [i, String(i)]), count, (v) => { count = v; deal(everybody()); draw(); }, 'chips');
  function draw() {
    settle(); const here = new Map(present().map((p) => [p.pid, p])), at = allot(groups.map((g) => g.members.filter((p) => here.has(p.pid)).length), groups.map((g) => g.place));
    const chip = (p) => { const q = here.get(p.pid); return el('button.gchip', { type: 'button', class: (q ? '' : 'absent ') + (picked === p.pid ? 'on' : ''), data: { pid: p.pid }, title: q ? 'Glisser vers un autre groupe' : 'Pas dans la salle' }, q ? el('i', { style: { background: q.look.colors.shirt } }) : null, q === S.me ? 'Vous' : p.pseudo); };
    const col = (i, title, hint, l) => el('div.gcol', { class: i < 0 ? 'aside' : '', data: { g: i } }, el('header', {}, el('strong', {}, title), el('small', {}, hint)), el('div.gchips', {}, l.map(chip)));
    fill(grid, groups.map((g, i) => col(i, 'Groupe ' + (i + 1), at[i] ? at[i].name : g.members.length ? (g.members.some((p) => here.has(p.pid)) ? 'Pas assez de place' : 'Absents') : 'Vide', g.members)), col(-1, 'Hors des groupes', aside.length ? 'Ils ne bougent pas' : 'Tout le monde est placé', aside)); grid.classList.toggle('picking', !!picked);
    fill(sets, S.groupSets.length ? [el('span.dim', {}, 'Reprendre :'), ...S.groupSets.slice().sort((a, b) => (b.name === LAST) - (a.name === LAST)).map((s) => el('span.gset', {}, el('button', { type: 'button', onclick: () => load(s) }, s.name), el('button', { type: 'button', title: 'Oublier cette composition', 'aria-label': 'Oublier ' + s.name, onclick: async () => { if (await confirm({ title: 'Oublier « ' + s.name + ' » ?', text: 'La composition ne sera plus proposée.', yes: 'Oublier' })) fail(await ask('remove-groups', { id: s.id })); }, html: ic('close', 12).innerHTML })))] : null);
  }
  function load(s) { groups = s.groups.map((g) => ({ place: g.place, members: g.members.map((q) => Object.assign({}, q)) })); count = groups.length; n.set(count); aside = []; picked = null; draw(); }

  // Glisser un prénom, ou le toucher puis toucher un groupe.
  grid.addEventListener('pointerdown', (e) => {
    const c = e.target.closest('.gchip'); if (!c || e.button) return; const x0 = e.clientX, y0 = e.clientY; e.preventDefault();
    const over = (ev) => { const t = document.elementFromPoint(ev.clientX, ev.clientY), g = t && t.closest('.gcol'); for (const o of grid.children) o.classList.toggle('over', o === g); return g; };
    const mv = (ev) => { if (!drag && Math.hypot(ev.clientX - x0, ev.clientY - y0) > 6) { drag = c.cloneNode(true); drag.classList.add('flying'); m.root.append(drag); c.classList.add('gone'); } if (drag) { drag.style.transform = `translate(${ev.clientX}px, ${ev.clientY}px) translate(-50%, -60%)`; over(ev); } };
    const up = (ev) => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); const g = drag && ev.type === 'pointerup' && over(ev); for (const o of grid.children) o.classList.remove('over'); if (drag) { drag.remove(); drag = null; if (g) move(c.dataset.pid, +g.dataset.g); else draw(); } else if (ev.type === 'pointerup') { picked = picked === c.dataset.pid ? null : c.dataset.pid; draw(); skip = true; setTimeout(() => { skip = false; }, 0); } };
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  });
  let skip = false; grid.addEventListener('click', (e) => { const g = e.target.closest('.gcol'), c = e.target.closest('.gchip'); if (c && !e.detail) { picked = picked === c.dataset.pid ? null : c.dataset.pid; draw(); const b = grid.querySelector(`[data-pid="${c.dataset.pid}"]`); if (b) b.focus(); return; } if (picked && g && !skip && !c) move(picked, +g.dataset.g); });

  deal(shuffle(present().filter((p) => p !== S.me).map(ref))); const offs = ['person-joined', 'person-left', 'group-sets'].map((e) => bus.on(e, () => { if (!drag) draw(); }));
  const keep = button('Garder cette composition', { onclick: async () => { const name = await prompt({ title: 'Garder cette composition', text: 'Vous la retrouverez ici, même dans deux semaines.', placeholder: 'Binômes, équipe projet…', max: 40, yes: 'Garder' }); if (!name) return; const r = fail(await ask('save-groups', { name, groups })); if (r.success) toast('« ' + name + ' » est gardée.', { icon: 'check' }); } }, 'star');
  const m = modal({ title: 'Former les groupes', class: 'wide', onclose: () => offs.forEach((f) => f()), body: [
    el('p.lead', {}, 'Le hasard propose, vous ajustez : glissez un prénom d\'un groupe à l\'autre, ou touchez-le puis touchez un groupe.'), sets,
    el('div.row.wrap', {}, n, el('span.dim', {}, 'groupes'), el('span.grow'), button('Mélanger', { class: 'sm', onclick: () => { mix(); draw(); } }, 'dice')), grid,
    el('div.field', {}, el('span', {}, 'Le temps'), choice([[0, 'Sans limite'], [5, '5 min'], [10, '10 min'], [15, '15 min'], [20, '20 min'], [30, '30 min']], minutes, (v) => { minutes = v; }, 'chips')), el('label.field', {}, el('span', {}, 'La consigne'), brief),
    el('footer', {}, keep, go)] }); draw();
}

/* ================= Fin des groupes ================= */

const warned = new Set();
// Une minute avant la fin, chacun sait qu'il faut conclure.
export function lastMinute(t, left) {
  if (t.kind !== 'groups' || t.duration <= 90) return; if (left > 62) { warned.delete(t.id); return; } if (left > 60 || t.paused || warned.has(t.id)) return; warned.add(t.id); if (left > 50) { play('hand'); toast('Encore une minute. Il est temps de conclure.', { icon: 'timer', time: 8000 }); }
}
bus.on('timer-ended', (t) => { if (t.kind !== 'groups') return; if (S.me && S.me.isAdmin) toast('Les groupes ont fini.', { icon: 'groups', time: 45000, action: { label: 'Rassembler', run: gather } }); });

