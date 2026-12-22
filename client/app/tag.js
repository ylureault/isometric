// Gendarmes et voleurs : deux minutes pour se réveiller.
// Les rôles viennent d'une graine commune : tout le monde obtient les mêmes.

import { S, bus, everyone, person } from './state.js';
import { emit, ask } from './net.js';
import { game, stand } from './game.js';
import { el, fill, duration } from './util.js';
import { toast } from './ui/kit.js';
import { play } from './sound.js';

const rand = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

export function mountTag(root) {
  const bar = el('div.tagbar', { hidden: true }); root.append(bar);
  bus.on('game-toggle', () => { if (game.tag) { emit('game-event', { action: 'stop' }); return; } if (everyone().filter((p) => !p.away).length < 3) { toast('Il faut être au moins trois pour jouer.'); return; } ask('game-event', { action: 'start', seed: Math.floor(Math.random() * 1e9), duration: 120 }); });
  bus.on('game', (d) => { if (d.action === 'start') start(d); else if (!game.tag) return; else if (d.action === 'stop') end(null); else if (d.action === 'catch') caught(d); else if (d.action === 'free') free(d); });
  bus.on('person-left', (p) => { if (game.tag) { game.tag.roles.delete(p.id); check(); } }); bus.on('offline', () => { if (game.tag) end(null, true); });
  let t = null, painted = '';

  function start(d) {
    if (game.tag) end(null, true);
    const ids = everyone().filter((p) => !p.away).map((p) => p.id).sort(), r = rand(d.seed || 1); for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    const cops = Math.max(1, Math.round(ids.length / 3)), gs = S.room.gridSize, jail = game.world.space.nearestFree(gs - 2, gs - 2) || { x: gs / 2, y: gs / 2 };
    t = game.tag = { roles: new Map(ids.map((id, i) => [id, i < cops ? 'cop' : 'thief'])), jailed: new Set(), jail, end: performance.now() + (d.duration || 120) * 1000, wait: performance.now() + 3000, last: 0,
      speed: () => (t && t.roles.get(S.me.id) === 'cop' ? 1.06 : 1), frozen: () => !!t && t.jailed.has(S.me.id), tick };
    for (const p of everyone()) mark(p); if (S.me.pose === 'sit') stand(); play('gong'); const role = t.roles.get(S.me.id);
    toast(role === 'cop' ? 'Vous êtes gendarme. Touchez les voleurs !' : role ? 'Vous êtes voleur. Fuyez ! Délivrez les autres en touchant la prison.' : 'Une partie est en cours.', { time: 6000 }); bus.emit('game-state');
  }
  function mark(p) { const r = t && t.roles.get(p.id); p.badge = r === 'cop' ? '👮' : r ? (t.jailed.has(p.id) ? '🔒' : '🥷') : null; bus.emit('person', p); }
  function tick() {
    const now = performance.now(), m = S.me, role = t.roles.get(m.id), cops = [...t.roles.values()].filter((r) => r === 'cop').length, left = [...t.roles].filter(([id, r]) => r === 'thief' && !t.jailed.has(id)).length;
    const k = [duration((t.end - now) / 1000), left, t.jailed.has(m.id), cops].join(); if (k !== painted) { painted = k; bar.hidden = false; fill(bar, el('b', {}, duration((t.end - now) / 1000)), el('span', {}, now < t.wait ? 'Trois secondes d\'avance pour les voleurs' : t.jailed.has(m.id) ? 'Vous êtes pris. Un voleur peut vous délivrer.' : (role === 'cop' ? '👮 Gendarme' : role ? '🥷 Voleur' : 'Spectateur') + ' · ' + left + ' en fuite')); }
    if (now > t.end) { end('thief'); return; } if (!role || now < t.wait || now - t.last < 350) return;
    if (role === 'cop') for (const [id, r] of t.roles) { const p = r === 'thief' && !t.jailed.has(id) && person(id); if (p && Math.hypot(p.x - m.x, p.y - m.y) < 0.75) { t.last = now; emit('game-event', { action: 'catch', target: id }); return; } }
    if (role === 'thief' && !t.jailed.has(m.id) && t.jailed.size && Math.hypot(m.x - t.jail.x, m.y - t.jail.y) < 1.5) { t.last = now; emit('game-event', { action: 'free' }); }
  }
  function caught(d) { if (t.roles.get(d.socketId) !== 'cop' || t.roles.get(d.target) !== 'thief' || t.jailed.has(d.target)) return; t.jailed.add(d.target); const p = person(d.target); mark(p); game.world.fx.puff(p.x, p.y); if (p === S.me) { const q = game.world.space.nearestFree(t.jail.x + Math.random() - 0.5, t.jail.y + Math.random() - 0.5) || t.jail; S.me.x = q.x; S.me.y = q.y; game.vx = game.vy = 0; play('drop'); } else play('pop'); check(); }
  function free(d) { if (t.roles.get(d.socketId) !== 'thief' || t.jailed.has(d.socketId)) return; const l = [...t.jailed]; t.jailed.clear(); l.forEach((id) => { const p = person(id); if (p) mark(p); }); play('win'); if (l.includes(S.me.id)) toast('Libre ! Courez !'); }
  function check() { const th = [...t.roles].filter(([, r]) => r === 'thief'); if (![...t.roles.values()].includes('cop')) end('thief'); else if (th.every(([id]) => t.jailed.has(id))) end('cop'); }
  function end(win, quiet) { if (!t) return; t = game.tag = null; painted = ''; bar.hidden = true; for (const p of everyone()) { p.badge = null; bus.emit('person', p); } if (!quiet) { if (win) { play('win'); toast(win === 'cop' ? 'Tout le monde est pris. Les gendarmes gagnent !' : 'Temps écoulé. Les voleurs gagnent !', { time: 7000 }); const p = S.me; game.world.fx.confetti(p.x, p.y, 90, 2); } else toast('Partie arrêtée.'); } bus.emit('game-state'); }
}
