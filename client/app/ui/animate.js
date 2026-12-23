// La boîte à outils de l'animateur, et la configuration de la salle.

import { S, bus, Space, Environments, CONSTANTS, person, everyone, boardIdOf } from '../state.js';
import { ask, emit, timeLeft } from '../net.js';
import { game, boardData } from '../game.js';
import { THEMES } from '../world/palette.js';
import { el, fill, duration, plural, shuffle, download, clock, copy } from '../util.js';
import { modal, button, ic, toast, confirm, ask as prompt, toggle, slider, choice, section, iconButton } from './kit.js';
import { bring } from './people.js';
import { play } from '../sound.js';

const fail = (r) => { if (r && r.error) toast({ not_admin: 'Réservé à la personne qui anime.', offline: 'Vous êtes hors connexion.', too_many_timers: 'Trop de minuteurs en cours.' }[r.error] || 'Ça n\'a pas marché. Réessayez.', { kind: 'bad' }); return r; };

/* ================= Répartir ================= */

// Places libres et espacées à l'intérieur d'un espace.
function spots(z, n) {
  const s = game.world.space, out = [];
  for (const gap of [1, 0.75, 0.55]) {
    out.length = 0; const c = [];
    for (let x = z.x0 + 0.5; x <= z.x1 - 0.4; x += gap / 2) for (let y = z.y0 + 0.5; y <= z.y1 - 0.4; y += gap / 2) { const q = s.zoneAt(x, y); if (s.isFree(x, y) && !s.stageAt(x, y) && (z.free || (q && q.id === z.id))) c.push({ x, y, d: Math.hypot(x - z.cx, y - z.cy) }); }
    c.sort((a, b) => a.d - b.d); for (const p of c) { if (out.every((o) => Math.hypot(o.x - p.x, o.y - p.y) >= gap)) out.push(p); if (out.length >= n) return out; }
  }
  return out;
}
export async function splitGroups(count, withMe) {
  const people = shuffle(everyone().filter((p) => !p.away && (withMe || p !== S.me))); if (people.length < 2) { toast('Il faut au moins deux personnes à répartir.'); return; }
  count = Math.min(count, people.length); const per = Math.ceil(people.length / count);
  let zones = game.world.space.zones.map((z) => ({ z, s: spots(z, per) })).filter((o) => o.s.length >= per).sort((a, b) => (a.z.kind === 'closed') - (b.z.kind === 'closed') || (a.z.kind === 'table') - (b.z.kind === 'table')).slice(0, count);
  if (zones.length < count) { // pas assez d'espaces : on forme des cercles assez éloignés
    const gs = S.room.gridSize, far = Math.max(3.4, S.room.audioRadius * 2.2 + 1), c = [];
    for (let x = 2; x <= gs - 2; x += 1) for (let y = 3; y <= gs - 2; y += 1) if (!game.world.space.zoneAt(x, y) && !game.world.space.stageAt(x, y)) c.push({ x, y });
    for (const p of shuffle(c)) { if (zones.length >= count) break; if (zones.some((o) => o.free && Math.hypot(o.z.cx - p.x, o.z.cy - p.y) < far)) continue; const z = { x0: p.x - 1.7, y0: p.y - 1.7, x1: p.x + 1.7, y1: p.y + 1.7, cx: p.x, cy: p.y, free: true, name: null }; const s = spots(z, per).filter((q) => !game.world.space.zoneAt(q.x, q.y)); if (s.length >= per) zones.push({ z, s, free: true }); }
  }
  if (!zones.length) { toast('Pas assez de place pour répartir tout le monde.'); return; }
  const moves = []; people.forEach((p, i) => { const g = zones[i % zones.length], q = g.s[Math.floor(i / zones.length)]; if (q) moves.push({ socketId: p.id, x: q.x, y: q.y }); });
  const r = fail(await ask('admin-teleport', { moves, reason: 'Vous voilà en petit groupe. Bon échange !' })); if (r.success) toast(plural(zones.length, 'groupe') + ' formés.', { icon: 'groups' });
}
function groupsDialog() {
  const n = everyone().length; let count = Math.max(2, Math.round(n / 4)), withMe = false; const info = el('p.dim');
  const paint = () => { const k = n - (withMe ? 0 : 1); info.textContent = k < 2 ? 'Il faut au moins deux personnes en plus de vous.' : 'Environ ' + plural(Math.max(1, Math.round(k / Math.min(count, k))), 'personne') + ' par groupe.'; }; paint();
  const m = modal({ title: 'Répartir en groupes', class: 'small', body: [el('p.lead', {}, 'Au hasard, dans les espaces de la salle. Chacun y est emmené aussitôt.'), choice([2, 3, 4, 5, 6, 8, 10].map((i) => [i, i + ' groupes']), count, (v) => { count = v; paint(); }, 'chips'), toggle('Me mettre aussi dans un groupe', false, (v) => { withMe = v; paint(); }), info, el('footer', {}, button('Répartir', { class: 'primary', onclick: () => { m.close(); splitGroups(count, withMe); } }, 'groups'))] });
}
export async function gather() { const l = [...S.people.values()].filter((p) => !p.away); if (!l.length) { toast('Vous êtes seul dans la salle.'); return; } const r = fail(await bring(l, S.me.pseudo + ' rassemble tout le monde')); if (r.success) toast('Tout le monde est autour de vous.', { icon: 'gather' }); }
export function draw() { const l = everyone().filter((p) => !p.away && p.status !== '😴'); if (!l.length) return; const p = l[Math.floor(Math.random() * l.length)]; ask('trigger-effect', { type: 'spotlight', targetSocketId: p.id }).then(fail); }
bus.on('effect', (d) => { const p = d.targetSocketId && person(d.targetSocketId); if (d.type === 'spotlight' && p) toast(p === S.me ? 'Le sort vous a choisi. À vous !' : 'Le sort a choisi ' + p.pseudo + '.', { icon: 'dice', time: 6000 }); });

/* ================= Voter ================= */

export const roti = () => ask('create-vote', { question: 'Ce temps valait-il le coup ?', options: ['1 · Temps perdu', '2 · Bof', '3 · Correct', '4 · Utile', '5 · Excellent'], duration: 120 }).then(fail);
export const weather = () => ask('create-vote', { question: 'Votre météo du moment ?', options: ['☀️ Grand soleil', '⛅ Éclaircies', '☁️ Nuageux', '🌧️ Pluie', '⛈️ Orage'], duration: 120 }).then(fail);
export function voteDialog() {
  const q = el('input', { maxLength: 300, placeholder: 'On part sur quelle piste ?', autofocus: true }), opts = el('div.opts'); let time = 60;
  const addOpt = (v) => { if (opts.children.length >= 8) return; const i = el('input', { maxLength: 100, value: v || '', placeholder: 'Réponse ' + (opts.children.length + 1) }); opts.append(el('div.opt', {}, i, iconButton('close', 'Retirer', () => { if (opts.children.length > 2) i.parentNode.remove(); }))); return i; };
  addOpt(); addOpt();
  const m = modal({ title: 'Lancer un vote', body: el('form', { onsubmit: async (e) => { e.preventDefault(); const o = [...opts.querySelectorAll('input')].map((i) => i.value.trim()).filter(Boolean); if (!q.value.trim() || o.length < 2) { toast('Il faut une question et deux réponses au moins.'); return; } m.close(); fail(await ask('create-vote', { question: q.value.trim(), options: o, duration: time })); } },
    el('label.field', {}, el('span', {}, 'La question'), q), el('div.field', {}, el('span', {}, 'Les réponses'), opts, el('button.link', { type: 'button', onclick: () => { const i = addOpt(); if (i) i.focus(); } }, 'Ajouter une réponse')), el('div.field', {}, el('span', {}, 'Durée'), choice([[30, '30 s'], [60, '1 min'], [120, '2 min'], [300, '5 min']], time, (v) => { time = v; }, 'chips')), el('footer', {}, button('Oui / Non', { onclick: () => { opts.replaceChildren(); addOpt('Oui'); addOpt('Non'); } }), button('Lancer le vote', { class: 'primary', type: 'submit' }, 'vote'))) });
}
const voted = new Map(), cards = new Map(); export const pastVotes = [];
export function mountVotes(root) {
  const box = el('div.votes'); root.append(box);
  const paint = (v) => {
    let c = cards.get(v.id); if (!c) { c = el('div.vote', { role: 'group' }); c.end = performance.now() + v.endsIn * 1000; cards.set(v.id, c); box.append(c); }
    const mine = voted.get(v.id), total = v.options.reduce((s, o) => s + o.votes, 0), show = mine !== undefined || !v.active, best = Math.max(1, ...v.options.map((o) => o.votes)); c.time = el('time');
    fill(c, el('header', {}, ic('vote', 16), el('strong', {}, v.question), v.active ? c.time : iconButton('close', 'Fermer', () => { c.remove(); cards.delete(v.id); })),
      el('div.vote-opts', {}, v.options.map((o, i) => el('button', { type: 'button', class: (mine === i ? 'mine ' : '') + (!v.active && o.votes === best && total ? 'best' : ''), disabled: show, style: { '--w': (show ? o.votes / best * 100 : 0) + '%' }, onclick: async () => { voted.set(v.id, i); paint(S.votes.get(v.id) || v); const r = await ask('cast-vote', { voteId: v.id, optionIndex: i }); if (r.error === 'already_voted') { voted.set(v.id, -1); toast('Vous avez déjà voté.'); } else if (r.error) { voted.delete(v.id); fail(r); paint(v); } } }, el('span', {}, o.text), show ? el('b', {}, o.votes) : null))),
      el('footer', {}, el('span', {}, v.active ? (show ? plural(v.totalVoters, 'voix', 'voix') : 'Vote anonyme') : 'Terminé · ' + plural(v.totalVoters, 'voix', 'voix')), v.active && S.me.isAdmin ? el('button.link', { onclick: () => ask('end-vote', { voteId: v.id }) }, 'Terminer') : null));
  };
  bus.on('vote', (v, w) => { if (w === 'new') play('hand'); if (w === 'end') { pastVotes.push(v); play('win'); } if (w === 'end' || S.votes.has(v.id)) paint(v); });
  const sync = () => { for (const [id, c] of cards) if (!S.votes.has(id)) { c.remove(); cards.delete(id); } for (const v of S.votes.values()) paint(v); };
  bus.on('joined', sync); bus.on('rejoined', sync); bus.on('role', () => { for (const v of S.votes.values()) paint(v); });
  setInterval(() => { for (const c of cards.values()) if (c.time && c.time.isConnected) c.time.textContent = duration((c.end - performance.now()) / 1000); }, 500);
}

/* ================= Minuteur ================= */

export const startTimer = (min, label) => ask('create-timer', { duration: Math.round(min * 60), label }).then(fail);
export function mountTimers(root) {
  const box = el('div.timers'); root.append(box); const chips = new Map(); let big = null;
  const make = (id) => { const t = el('b'), l = el('small'), ring = el('i.ring'), c = el('div.timer', { title: 'Afficher en grand', onclick: () => showBig(id) }, ring, el('span', {}, t, l), el('div.timer-act')); c.t = t; c.l = l; c.act = c.lastChild; chips.set(id, c); box.append(c); return c; };
  const stop = (e, f) => { e.stopPropagation(); f(); };
  const tick = () => {
    for (const [id, c] of chips) if (!S.timers.has(id)) { c.remove(); chips.delete(id); }
    for (const [id, t] of S.timers) {
      const c = chips.get(id) || make(id), left = timeLeft(t), txt = duration(left); if (c.t.textContent !== txt) { c.t.textContent = txt; if (left <= 5.5 && left > 0 && !t.paused) play('tick'); }
      c.l.textContent = t.paused ? 'En pause' : t.label || ''; c.style.setProperty('--p', (left / t.duration * 100).toFixed(1) + '%'); c.classList.toggle('soon', left <= 30); c.classList.toggle('paused', t.paused);
      const k = S.me.isAdmin + '' + t.paused; if (c.act.dataset.k !== k) { c.act.dataset.k = k; fill(c.act, S.me.isAdmin ? [el('button', { title: t.paused ? 'Reprendre' : 'Pause', onclick: (e) => stop(e, () => ask('pause-timer', { timerId: id })) }, t.paused ? '▶' : '❚❚'), el('button', { title: 'Une minute de plus', onclick: (e) => stop(e, () => ask('extend-timer', { timerId: id, seconds: 60 })) }, '+1'), el('button', { title: 'Arrêter', html: ic('close', 13).innerHTML, onclick: (e) => stop(e, () => ask('cancel-timer', { timerId: id })) })] : null); }
      if (big && big.id === id) { big.t.textContent = txt; big.root.style.setProperty('--p', (left / t.duration * 100) + '%'); big.root.classList.toggle('soon', left <= 30); }
    }
    if (big && !S.timers.has(big.id)) { big.root.remove(); big = null; }
  };
  const showBig = (id) => { if (big) { big.root.remove(); if (big.id === id) { big = null; return; } } const t = el('b'); big = { id, t, root: el('div.timer-big', { onclick: () => showBig(id), title: 'Réduire' }, t, el('small', {}, (S.timers.get(id) || {}).label || 'Cliquer pour réduire')) }; root.append(big.root); tick(); };
  setInterval(tick, 200); bus.on('timers', tick); bus.on('timer-ended', (t) => { play('gong'); toast(t.label ? t.label + ' : c\'est terminé.' : 'Le temps est écoulé.', { icon: 'timer', time: 6000 }); });
}

/* ================= Récapitulatif ================= */

async function recap() {
  const L = ['# ' + S.room.name, new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }), '', '## Présents', ...everyone().map((p) => '- ' + p.pseudo)];
  if (pastVotes.length) { L.push('', '## Votes'); for (const v of pastVotes) L.push('', v.question, ...v.options.map((o) => '- ' + o.text + ' : ' + o.votes)); }
  for (const it of S.furniture.values()) {
    const d = Environments.furnitureTypes[it.type]; if (!d) continue;
    if (d.isBoard || d.isWorkTable) { const r = await ask('board-peek', { boardId: boardIdOf(it) }), b = r.board; if (b && (b.postits.length || b.texts.length)) { L.push('', '## ' + (b.title || it.label || d.name)); for (const p of b.postits.slice().sort((x, y) => (y.votes || 0) - (x.votes || 0))) L.push('- ' + p.text.replace(/\n/g, ' ') + (p.pseudo ? ' (' + p.pseudo + ')' : '') + (p.votes ? ' [' + plural(p.votes, 'vote') + ']' : '')); for (const t of b.texts) L.push('- ' + t.text.replace(/\n/g, ' ')); } }
    if (d.isWorkTable) { const n = (await ask('get-notes', { key: it.id })).notes; const c = n && (n.content || n); if (c && typeof c === 'string' && c.trim()) L.push('', '## Notes : ' + (it.label || d.name), c); }
  }
  if (S.chat.length) { L.push('', '## Messages'); for (const m of S.chat) if (m.scope === 'room') L.push(clock(m.timestamp) + ' ' + m.pseudo + ' : ' + m.text); }
  download('recap-' + S.room.name.replace(/[^\wÀ-ÿ]+/g, '-').toLowerCase() + '.txt', L.join('\n')); toast('Récapitulatif téléchargé.', { icon: 'check' });
}

/* ================= Onglet Animer ================= */

export class AnimateTab {
  constructor() {
    const tile = (i, label, hint, run) => el('button.tile', { type: 'button', onclick: run }, ic(i, 22), el('strong', {}, label), el('small', {}, hint));
    this.cast = tile('horn', 'Parler à tous', 'Où que vous soyez', () => this.broadcast());
    let min = 5; const label = el('input', { maxLength: 60, placeholder: 'Pour quoi faire ? (facultatif)' });
    this.root = el('div.tab-animate', {},
      section('La parole', el('div.tiles', {}, this.cast, tile('gather', 'Rassembler', 'Tout le monde autour de vous', gather), tile('groups', 'Répartir', 'En petits groupes', groupsDialog), tile('dice', 'Tirer au sort', 'Quelqu\'un dans la salle', draw))),
      section('Le minuteur', el('div.row.wrap', {}, choice([[1, '1'], [3, '3'], [5, '5'], [10, '10'], [15, '15'], [30, '30']], min, (v) => { min = v; }, 'chips'), el('span.dim', {}, 'minutes')), label, button('Démarrer', { class: 'primary', onclick: () => { startTimer(min, label.value.trim()); label.value = ''; } }, 'timer')),
      section('Prendre le pouls', el('div.tiles', {}, tile('vote', 'Voter', 'Votre question, vos réponses', voteDialog), tile('star', 'ROTI', 'Ce temps valait-il le coup ?', roti), tile('sun', 'Météo', 'Comment on se sent', weather))),
      section('L\'énergie', el('div.tiles', {}, tile('smile', 'Applaudir', 'Toute la salle applaudit', () => ask('trigger-effect', { type: 'applause' }).then(fail)), tile('star', 'Confettis', 'Ça se fête', () => ask('trigger-effect', { type: 'confetti' }).then(fail)), tile('bell', 'Gong', 'On se tait, on écoute', () => ask('trigger-effect', { type: 'gong' }).then(fail)), this.game = tile('game', 'Gendarmes et voleurs', 'Deux minutes pour se réveiller', () => bus.emit('game-toggle')))),
      section('Garder une trace', button('Télécharger le récapitulatif', { onclick: recap }, 'note')));
    bus.on('person', (p) => { if (p === S.me) this.shown(); }); bus.on('game-state', () => this.shown());
  }
  shown() { const on = S.me && S.me.broadcasting; this.cast.classList.toggle('on', !!on); this.cast.querySelector('strong').textContent = on ? 'Arrêter l\'annonce' : 'Parler à tous'; this.game.classList.toggle('on', !!game.tag); this.game.querySelector('strong').textContent = game.tag ? 'Arrêter le jeu' : 'Gendarmes et voleurs'; }
  async broadcast() { const on = !S.me.broadcasting; if (on && S.me.muted) bus.emit('mic', true); const r = fail(await ask('broadcast', { on })); if (!r.error) toast(on ? 'Toute la salle vous entend, jusqu\'à ce que vous arrêtiez.' : 'Annonce terminée.', { icon: 'horn' }); }
}

/* ================= Onglet Salle ================= */

const RADII = [[1, 'Chuchoter', '1 m'], [2, 'Côte à côte', '2 m'], [3, 'Conversation', '3 m'], [6, 'Cercle', '6 m'], [12, 'Toute la pièce', '12 m']];
export class RoomTab {
  constructor() { this.root = el('div.tab-room'); bus.on('room', () => this.sync()); bus.on('layout', () => { if (this.root.isConnected) this.draw(); }); bus.on('theme', () => { if (this.themes) this.themes.set(S.theme.preset || 'jour'); }); }
  shown() { this.draw(); }
  sync() { if (!this.radius) return; this.radius.set(S.room.audioRadius); this.presets.set(S.room.audioRadius); this.lock.input.checked = S.room.locked; if (document.activeElement !== this.name) this.name.value = S.room.name; this.pass(); }
  pass() { fill(this.passBox, el('div.row', {}, el('span.grow', {}, S.room.hasPassword ? 'Protégée par un mot de passe' : 'Aucun mot de passe'), el('button.link', { onclick: async () => { const v = await prompt({ title: 'Mot de passe de la salle', text: 'Il sera demandé à l\'entrée. Les personnes déjà là restent.', placeholder: 'Quatre caractères ou plus', max: 60, yes: 'Enregistrer' }); if (v) fail(await ask('update-room', { password: v })); } }, S.room.hasPassword ? 'Changer' : 'En mettre un'), S.room.hasPassword ? el('button.link', { onclick: () => ask('update-room', { password: null }).then(fail) }, 'Retirer') : null)); }
  draw() {
    const R = S.room, save = async (p) => fail(await ask('update-room', p));
    this.name = el('input', { value: R.name, maxLength: 60, onchange: (e) => { if (e.target.value.trim()) save({ name: e.target.value.trim() }); else e.target.value = S.room.name; }, onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); } });
    this.radius = slider('Portée de la voix', { min: 0.5, max: 15, step: 0.5, value: R.audioRadius, format: (v) => String(v).replace('.', ',') + ' m', oninput: (v) => { S.room.audioRadius = v; this.presets.set(v); }, onchange: (v) => save({ audioRadius: v }) });
    this.presets = choice(RADII.map(([v, l, h]) => [v, [el('span', {}, l), el('small', {}, h)]]), R.audioRadius, (v) => { this.radius.set(v); save({ audioRadius: v }); }, 'chips two'); this.passBox = el('div'); this.pass();
    this.lock = toggle('Verrouiller l\'entrée', R.locked, (v) => save({ locked: v }), 'Plus personne de nouveau n\'entre');
    this.themes = choice(Object.entries(THEMES).map(([k, t]) => [k, [el('i', { style: { background: `linear-gradient(160deg, ${t.sky[0]}, ${t.sky[1]} 55%, ${t.sky[2]})` } }), el('span', {}, t.name)]]), S.theme.preset || 'jour', (v) => ask('update-theme', { preset: v }).then(fail), 'themes');
    const env = choice(CONSTANTS.ENVIRONMENTS.map((k) => { const p = Environments.getPreset(k); return [k, [el('strong', {}, p.name), el('small', {}, p.description)]]; }), R.environment, async (v) => { if (v === S.room.environment) return; const ok = await confirm({ title: 'Changer de plan ?', text: 'Les meubles de départ sont remplacés par ceux du plan « ' + Environments.getPreset(v).name + ' ». Ceux que vous avez ajoutés restent, et le contenu des tableaux suit.', yes: 'Changer le plan' }); if (ok) fail(await ask('change-environment', { environment: v })); else env.set(S.room.environment); }, 'plans');
    const sizes = choice([[12, 'S', '12 m'], [16, 'M', '16 m'], [20, 'L', '20 m'], [28, 'XL', '28 m'], [40, 'XXL', '40 m']].map(([v, l, h]) => [v, [el('span', {}, l), el('small', {}, h)]]), R.gridSize, async (v) => { if (v === S.room.gridSize) return; const smaller = v < S.room.gridSize; const ok = !smaller || await confirm({ title: 'Réduire la salle ?', text: 'Le mobilier qui dépasse sera ramené à l\'intérieur ou retiré.', yes: 'Réduire' }); if (ok) fail(await ask('resize-grid', { size: v })); else sizes.set(S.room.gridSize); }, 'chips two');
    fill(this.root, section(null, el('label.field', {}, el('span', {}, 'Nom de la salle'), this.name)),
      section('Qui entend qui', el('p.dim', {}, 'Le cercle au sol montre la portée. Dans un espace délimité, on s\'entend d\'un bout à l\'autre.'), this.radius, this.presets),
      section('Entrée', this.lock, this.passBox), section('Lumière', this.themes),
      section('Mobilier', button('Aménager la salle', { class: 'primary', onclick: () => bus.emit('build') }, 'build'), el('p.dim', {}, 'Glissez tables, tableaux, écrans et espaces fermés où vous voulez.')),
      section('Taille', sizes), section('Plan de départ', env),
      section('Et aussi', button('Exporter la configuration', { onclick: () => download('salle-' + S.roomId + '.json', JSON.stringify({ name: S.room.name, environment: S.room.environment, gridSize: S.room.gridSize, audioRadius: S.room.audioRadius, theme: S.theme, furniture: [...S.furniture.values()] }, null, 2), 'application/json') }, 'copy'),
        button('Fermer la salle', { class: 'danger', onclick: async () => { if (await confirm({ title: 'Fermer la salle pour tout le monde ?', text: 'Tout le monde sort. Le contenu est gardé, et vous seul pourrez la rouvrir.', yes: 'Fermer la salle', danger: true })) fail(await ask('close-room')); } }, 'leave')));
  }
}
export { copy, emit, Space, boardData };
