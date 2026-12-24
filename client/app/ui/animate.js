// La boîte à outils de l'animateur, et la configuration de la salle.

import { S, bus, person, everyone } from '../state.js';
import { ask, timeLeft } from '../net.js';
import { game } from '../game.js';
import { THEMES } from '../world/palette.js';
import { el, fill, duration, plural, download } from '../util.js';
import { modal, button, ic, toast, confirm, ask as prompt, toggle, slider, choice, section, iconButton } from './kit.js';
import { groupsDialog, gather, lastMinute } from './groups.js';
import { debateDialog } from './debate.js';
import { nextStep, hostLink } from './session.js';
import { play } from '../sound.js';

const fail = (r) => { if (r && r.error) toast({ not_admin: 'Réservé à la personne qui anime.', offline: 'Vous êtes hors connexion.', too_many_timers: 'Trop de minuteurs en cours.' }[r.error] || 'Ça n\'a pas marché. Réessayez.', { kind: 'bad' }); return r; };

/* ================= Tirer au sort ================= */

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
const cards = new Map();
export function mountVotes(root) {
  const box = el('div.votes'); root.append(box);
  const paint = (v) => {
    let c = cards.get(v.id); if (!c) { c = el('div.vote', { role: 'group' }); c.end = performance.now() + v.endsIn * 1000; cards.set(v.id, c); box.append(c); }
    const voted = S.voted, mine = voted.get(v.id), total = v.options.reduce((s, o) => s + o.votes, 0), show = mine !== undefined || !v.active, best = Math.max(1, ...v.options.map((o) => o.votes)); c.time = el('time');
    fill(c, el('header', {}, ic(v.kind === 'debate' ? 'walk' : 'vote', 16), el('strong', {}, v.question), v.active ? c.time : iconButton('close', 'Fermer', () => { c.remove(); cards.delete(v.id); })),
      el('div.vote-opts', {}, v.options.map((o, i) => el('button', { type: 'button', class: (mine === i ? 'mine ' : '') + (!v.active && o.votes === best && total ? 'best' : ''), disabled: show, style: { '--w': (show ? o.votes / best * 100 : 0) + '%' }, onclick: async () => { voted.set(v.id, i); paint(S.votes.get(v.id) || v); const r = await ask('cast-vote', { voteId: v.id, optionIndex: i }); if (r.error === 'already_voted') { voted.set(v.id, -1); toast('Vous avez déjà voté.'); } else if (r.error) { voted.delete(v.id); fail(r); paint(v); } } }, el('span', {}, o.text), show ? el('b', {}, o.votes) : null))),
      el('footer', {}, el('span', {}, v.active ? (show ? plural(v.totalVoters, 'voix', 'voix') : 'Vote anonyme') : (v.kind === 'debate' ? 'Débat clos' : 'Terminé') + ' · ' + plural(v.totalVoters, 'voix', 'voix')), v.active && S.me.isAdmin ? el('button.link', { onclick: () => ask('end-vote', { voteId: v.id }) }, 'Terminer') : null));
  };
  bus.on('vote', (v, w) => { if (w === 'new') play('hand'); if (w === 'end') play('win'); if (w === 'end' || S.votes.has(v.id)) paint(v); });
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
      const c = chips.get(id) || make(id), left = timeLeft(t), txt = duration(left); lastMinute(t, left); if (c.t.textContent !== txt) { c.t.textContent = txt; if (left <= 5.5 && left > 0 && !t.paused) play('tick'); }
      c.l.textContent = t.paused ? 'En pause' : t.label || ''; c.style.setProperty('--p', (left / t.duration * 100).toFixed(1) + '%'); c.classList.toggle('soon', left <= 30); c.classList.toggle('paused', t.paused);
      const k = S.me.isAdmin + '' + t.paused; if (c.act.dataset.k !== k) { c.act.dataset.k = k; fill(c.act, S.me.isAdmin ? [el('button', { title: t.paused ? 'Reprendre' : 'Pause', onclick: (e) => stop(e, () => ask('pause-timer', { timerId: id })) }, t.paused ? '▶' : '❚❚'), el('button', { title: 'Une minute de plus', onclick: (e) => stop(e, () => ask('extend-timer', { timerId: id, seconds: 60 })) }, '+1'), el('button', { title: 'Arrêter', html: ic('close', 13).innerHTML, onclick: (e) => stop(e, () => ask('cancel-timer', { timerId: id })) })] : null); }
      if (big && big.id === id) { big.t.textContent = txt; big.root.style.setProperty('--p', (left / t.duration * 100) + '%'); big.root.classList.toggle('soon', left <= 30); }
    }
    if (big && !S.timers.has(big.id)) { big.root.remove(); big = null; }
  };
  const showBig = (id) => { if (big) { big.root.remove(); if (big.id === id) { big = null; return; } } const t = el('b'); big = { id, t, root: el('div.timer-big', { onclick: () => showBig(id), title: 'Réduire' }, t, el('small', {}, (S.timers.get(id) || {}).label || 'Cliquer pour réduire')) }; root.append(big.root); tick(); };
  setInterval(tick, 200); bus.on('timers', tick); bus.on('timer-ended', (t) => { play('gong'); if (t.kind === 'groups' && S.me.isAdmin) return; const next = t.kind === 'step' && S.me.isAdmin; toast(t.kind === 'groups' ? 'C\'est terminé pour les groupes. On se retrouve.' : t.label ? t.label + ' : le temps est écoulé.' : 'Le temps est écoulé.', { icon: 'timer', time: next ? 20000 : 6000, action: next ? { label: 'Étape suivante', run: nextStep } : null }); });
  return box;
}

/* ================= Onglet Animer ================= */

export class AnimateTab {
  constructor() {
    const tile = (i, label, hint, run) => el('button.tile', { type: 'button', onclick: run }, ic(i, 22), el('strong', {}, label), el('small', {}, hint));
    this.cast = tile('horn', 'Parler à tous', 'Où que vous soyez', () => this.broadcast());
    let min = 5; const label = el('input', { maxLength: 60, placeholder: 'Pour quoi faire ? (facultatif)' });
    this.root = el('div.tab-animate', {},
      section('La parole', el('div.tiles', {}, this.cast, tile('gather', 'Rassembler', 'Tout le monde autour de vous', gather), tile('groups', 'Répartir', 'Au hasard ou à la main', groupsDialog), tile('dice', 'Tirer au sort', 'Quelqu\'un dans la salle', draw))),
      section('Le minuteur', el('div.row.wrap', {}, choice([[1, '1'], [3, '3'], [5, '5'], [10, '10'], [15, '15'], [30, '30']], min, (v) => { min = v; }, 'chips'), el('span.dim', {}, 'minutes')), label, button('Démarrer', { class: 'primary', onclick: () => { startTimer(min, label.value.trim()); label.value = ''; } }, 'timer')),
      section('Prendre le pouls', el('div.tiles', {}, tile('vote', 'Voter', 'Votre question, vos réponses', voteDialog), tile('walk', 'Débat mouvant', 'On répond avec ses pieds', () => (S.debate ? toast('Un débat est déjà en cours. Terminez-le d\'abord.') : debateDialog())), tile('star', 'ROTI', 'Ce temps valait-il le coup ?', roti), tile('sun', 'Météo', 'Comment on se sent', weather))),
      section('L\'énergie', el('div.tiles', {}, tile('smile', 'Applaudir', 'Toute la salle applaudit', () => ask('trigger-effect', { type: 'applause' }).then(fail)), tile('star', 'Confettis', 'Ça se fête', () => ask('trigger-effect', { type: 'confetti' }).then(fail)), tile('bell', 'Gong', 'On se tait, on écoute', () => ask('trigger-effect', { type: 'gong' }).then(fail)), this.game = tile('game', 'Gendarmes et voleurs', 'Deux minutes pour se réveiller', () => bus.emit('game-toggle')))));
    bus.on('person', (p) => { if (p === S.me) this.shown(); }); bus.on('game-state', () => this.shown());
  }
  shown() { const on = S.me && S.me.broadcasting; this.cast.classList.toggle('on', !!on); this.cast.querySelector('strong').textContent = on ? 'Arrêter l\'annonce' : 'Parler à tous'; this.game.classList.toggle('on', !!game.tag); this.game.querySelector('strong').textContent = game.tag ? 'Arrêter le jeu' : 'Gendarmes et voleurs'; }
  async broadcast() { const on = !S.me.broadcasting; if (on && S.me.muted) bus.emit('mic', true); const r = fail(await ask('broadcast', { on })); if (!r.error) toast(on ? 'Toute la salle vous entend, jusqu\'à ce que vous arrêtiez.' : 'Annonce terminée.', { icon: 'horn' }); }
}

/* ================= Onglet Salle ================= */

const RADII = [[1, 'Chuchoter', '1 m'], [2, 'Côte à côte', '2 m'], [3, 'Conversation', '3 m'], [6, 'Cercle', '6 m'], [12, 'Toute la pièce', '12 m']];
export class RoomTab {
  constructor() { this.root = el('div.tab-room'); bus.on('room', () => this.sync()); bus.on('layout', () => { if (this.root.isConnected) this.draw(); }); bus.on('role', (p) => { if (p === S.me && this.root.isConnected) this.draw(); }); bus.on('theme', () => { if (this.themes) this.themes.set(S.theme.preset || 'jour'); }); }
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
    fill(this.root, section(null, el('label.field', {}, el('span', {}, 'Nom de la salle'), this.name)),
      section('Qui entend qui', el('p.dim', {}, 'Le cercle au sol montre la portée. Dans un espace délimité, on s\'entend d\'un bout à l\'autre.'), this.radius, this.presets),
      section('Entrée', this.lock, this.passBox), S.me.owner ? section('Lien d\'animation', el('p.dim', {}, 'Pour reprendre la main sur la salle depuis n\'importe quel ordinateur.'), button('Voir le lien', { onclick: hostLink }, 'crown')) : null, section('Lumière', this.themes),
      section('Mobilier', button('Aménager la salle', { class: 'primary', onclick: () => bus.emit('build') }, 'build'), el('p.dim', {}, 'Glissez tables, tableaux, écrans et espaces où vous voulez, dans la grande pièce, sur la terrasse et dans les salles.'),
        button('Remettre l\'espace d\'origine', { onclick: async () => { if (await confirm({ title: 'Remettre l\'espace d\'origine ?', text: 'Le mobilier reprend sa place de départ, partout. Les meubles ajoutés sont retirés, sauf les tableaux et les tables où quelque chose est écrit.', yes: 'Remettre' })) { const r = fail(await ask('reset-layout')); if (r.success) toast('L\'espace est comme au premier jour.', { icon: 'check' }); } } }, 'undo')),
      section('Et aussi', button('Exporter la configuration', { onclick: () => download('salle-' + S.roomId + '.json', JSON.stringify({ name: S.room.name, environment: S.room.environment, gridSize: S.room.gridSize, annexes: S.room.annexes, audioRadius: S.room.audioRadius, theme: S.theme, furniture: [...S.furniture.values()] }, null, 2), 'application/json') }, 'copy'),
        !S.me.owner ? null : button('Fermer la salle', { class: 'danger', onclick: async () => { if (await confirm({ title: 'Fermer la salle pour tout le monde ?', text: 'Tout le monde sort. Le contenu est gardé. Vous pourrez la rouvrir quand vous voulez.', yes: 'Fermer la salle', danger: true })) fail(await ask('close-room')); } }, 'leave')));
  }
}
export { gather };
