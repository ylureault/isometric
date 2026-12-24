// Débat mouvant : la grande pièce se partage en camps peints au sol. On répond
// en marchant, le compte suit en direct, et le résultat est gardé.

import { S, bus, Space, everyone } from '../state.js';
import { ask } from '../net.js';
import { game, goTo } from '../game.js';
import { el, fill, plural } from '../util.js';
import { modal, button, ic, toast, toggle, confirm } from './kit.js';
import { fail } from './session.js';
import { spots } from './groups.js';
import { play } from '../sound.js';

export function campOf(p) { return S.debate ? Space.camp(S.debate, S.room.gridSize, p.x, p.y) : null; }

// La place libre la plus proche dans un camp, à distance des autres.
function walkTo(id) {
  const m = S.me, s = game.world.space, c = Space.camps(S.debate, S.room.gridSize).find((q) => q.id === id); if (!c) return; const others = [...S.people.values()], l = [], edge = id === 'middle' ? 0.5 : 1.6;
  for (let x = c.x0 + (c.x0 ? edge : 0.8); x <= c.x1 - (c.x1 < S.room.gridSize ? edge : 0.8); x += 0.5) for (let y = 1; y <= c.y1 - 1; y += 0.5) { if (!s.isFree(x, y) || s.stageAt(x, y)) continue; const z = s.zoneAt(x, y); if (z && z.kind === 'closed') continue; const near = others.reduce((k, o) => Math.min(k, Math.hypot(o.x - x, o.y - y)), 9); l.push({ x, y, d: Math.hypot(x - m.x, y - m.y) + (near < 0.9 ? 30 : 0) }); }
  for (const p of l.sort((a, b) => a.d - b.d).slice(0, 30)) if (goTo(p.x, p.y)) return; toast('Pas de passage jusque-là.');
}

export function debateDialog() {
  const q = el('input', { maxLength: 200, placeholder: 'Le télétravail rend les équipes plus fortes', autofocus: true }), a = el('input', { maxLength: 30, placeholder: 'D\'accord' }), b = el('input', { maxLength: 30, placeholder: 'Pas d\'accord' }); let mid = true, meet = true;
  const start = toggle('Tout le monde part du milieu', true, (v) => { meet = v; }, 'Rassemble la salle au centre pour commencer');
  const m = modal({ title: 'Débat mouvant', body: el('form', { onsubmit: async (e) => { e.preventDefault(); if (!q.value.trim()) { q.focus(); return; } const r = fail(await ask('start-debate', { question: q.value, left: a.value, right: b.value, middle: mid })); if (r.error) return; m.close(); if (mid && meet) center(r.debate); } },
    el('p.lead', {}, 'Une affirmation, deux camps au sol. Chacun répond en allant se placer, et peut changer d\'avis en route.'), el('label.field', {}, el('span', {}, 'L\'affirmation'), q),
    el('div.duo', {}, el('label.field', {}, el('span', {}, el('i.dot.left'), 'Un camp'), a), el('label.field', {}, el('span', {}, el('i.dot.right'), 'L\'autre camp'), b)),
    toggle('Garder un milieu, « Entre les deux »', true, (v) => { mid = v; start.hidden = !v; }), start, el('footer', {}, button('Lancer le débat', { class: 'primary', type: 'submit' }, 'walk'))) });
}
async function center(debate) {
  const c = Space.camps(debate, S.room.gridSize).find((q) => q.id === 'middle'), l = everyone().filter((p) => !p.away), z = { x0: c.x0, x1: c.x1, y0: 2, y1: S.room.gridSize - 2, cx: (c.x0 + c.x1) / 2, cy: S.room.gridSize / 2, free: true }, s = spots(z, l.length);
  if (s.length) await ask('admin-teleport', { moves: l.slice(0, s.length).map((p, i) => ({ socketId: p.id, x: s[i].x, y: s[i].y })), reason: 'Débat mouvant : allez vous placer.' });
}

export function mountDebate(root) {
  const box = el('section.debate', { hidden: true, 'aria-label': 'Débat mouvant' }), title = el('strong'), acts = el('span'), row = el('div.camps'), foot = el('small'); let btns = [], sig = ''; root.append(box); fill(box, el('header', {}, ic('walk', 17), title, acts), row, foot);
  const build = () => {
    const d = S.debate; box.hidden = !d; document.body.classList.toggle('debating', !!d); sig = ''; if (!d) { game.world.setCamps(null); return; }
    title.textContent = d.question; fill(acts, S.me.isAdmin ? button('Terminer', { class: 'sm', onclick: async () => { if (await confirm({ title: 'Terminer le débat ?', text: 'On compte où se tient chacun, et le résultat est gardé.', yes: 'Compter et terminer' })) ask('end-debate').then(fail); } }) : null);
    const camps = Space.camps(d, S.room.gridSize); game.world.setCamps(camps); btns = camps.map((c) => { const n = el('b', {}, '0'), b = el('button.camp.' + c.id, { type: 'button', title: 'Aller dans ce camp', onclick: () => { walkTo(c.id); b.blur(); } }, n, el('span', {}, c.name)); b.n = n; b.id2 = c.id; return b; }); fill(row, btns); tick();
  };
  const tick = () => {
    if (!S.debate || !S.me) return; const n = { left: 0, middle: 0, right: 0 }; let out = 0; for (const p of everyone()) if (!p.away) { const c = campOf(p); if (c && n[c] !== undefined) n[c]++; else out++; }
    const mine = campOf(S.me), k = [n.left, n.middle, n.right, out, mine].join(); if (k === sig) return; const first = !sig; sig = k; const sum = n.left + n.middle + n.right || 1; for (const b of btns) { if (b.n.textContent !== String(n[b.id2])) b.n.textContent = n[b.id2]; b.classList.toggle('here', b.id2 === mine); b.style.setProperty('--w', n[b.id2] / sum * 100 + '%'); }
    game.world.countCamps(n); foot.textContent = mine ? (out ? plural(out, 'personne') + (out > 1 ? ' ne sont pas encore placées.' : ' n\'est pas encore placée.') : 'Changez d\'avis quand vous voulez : il suffit de marcher.') : 'Allez dans la grande pièce pour vous placer.'; if (!first) play('pop');
  };
  setInterval(tick, 250);
  for (const e of ['joined', 'rejoined', 'layout']) bus.on(e, build); bus.on('role', (p) => { if (p === S.me && S.debate) build(); });
  bus.on('debate', (d) => { build(); if (d.debate) play('hand'); if (d.result) { bus.emit('vote', Object.assign({ active: false, endsIn: 0 }, d.result), 'end'); } });
}
