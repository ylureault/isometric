// L'habillage de la salle : barre d'actions, contexte, panneaux, visages.

import { S, bus, person, everyone, saveSettings } from '../state.js';
import { emit, ask, leave, setLook, resume, holdsRoom } from '../net.js';
import { game, recenter, interact, react, setStatus, REACTIONS, STATUSES, follow, stand, fx, goToPerson, places, visit } from '../game.js';
import { canShare, media, setMicOn, openMic, openCam, closeCam, devices, closeAll, EXPLAIN } from '../media.js';
import * as rtc from '../rtc.js';
import { play } from '../sound.js';
import { embedded, phone } from '../device.js';
import { Minimap } from '../world/minimap.js';
import { camOf, showVideo } from '../world/overlay.js';
import { el, fill, $, local, names, plural, isTyping, download } from '../util.js';
import { icon } from '../icons.js';
import { ic, iconButton, toast, menu, item, modal, button, confirm, toggle, slider, choice, section, closeMenu } from './kit.js';
import { ChatTab } from './chat.js';
import { PeopleTab, listenersMenu, face, personMenu } from './people.js';
import { AnimateTab, RoomTab, mountVotes, mountTimers, startTimer, roti, weather, gather } from './animate.js';
import { Viewer, shareMenu, stopShare, invite } from './share.js';
import { Board, TablePanel } from './board.js';
import { Builder } from './build.js';
import { mountTag } from '../tag.js';
import { SessionTab, mountBrief, hostLink } from './session.js';
import { mountDebate } from './debate.js';
import { lookEditor, savedLook, saveLook } from './lobby.js';
import { THEMES } from '../world/palette.js';

/* ================= Clavier : libellés selon la disposition ================= */
let keyName = { KeyW: 'Z', KeyA: 'Q', KeyS: 'S', KeyD: 'D', KeyQ: 'A', KeyR: 'R', KeyM: 'M' };
if (!/^fr/i.test(navigator.language || 'fr')) keyName = { KeyW: 'W', KeyA: 'A', KeyS: 'S', KeyD: 'D', KeyQ: 'Q', KeyR: 'R' };
if (navigator.keyboard && navigator.keyboard.getLayoutMap) navigator.keyboard.getLayoutMap().then((m) => { for (const k of Object.keys(keyName)) if (m.get(k)) keyName[k] = m.get(k).toUpperCase(); }).catch(() => {});
export const moveKeys = () => ['KeyW', 'KeyA', 'KeyS', 'KeyD'].map((k) => keyName[k]).join('');

/* ================= Micro et caméra ================= */
export async function setMic(on, quiet) {
  const m = S.me; if (on && m.muteLocked) { toast('Votre micro a été coupé par la personne qui anime. Levez la main pour demander la parole.', { icon: 'hand' }); return; }
  if (on && !media.mic) { toast('Ouverture du micro…', { time: 1500 }); if (!await openMic()) { toast(EXPLAIN.mic[media.micError], { kind: 'bad', time: 9000 }); return; } }
  setMicOn(on); if (m.muted === !on) return; m.muted = !on; if (!quiet) play(on ? 'micOn' : 'micOff'); bus.emit('person', m); const r = await ask('mute-changed', { muted: !on }); if (r.isMuted !== undefined && r.isMuted !== m.muted) { m.muted = r.isMuted; setMicOn(!r.isMuted); bus.emit('person', m); }
}
async function setCam(on) {
  if (on) { toast('Ouverture de la caméra…', { time: 1500 }); if (!await openCam()) { toast(EXPLAIN.cam[media.camError], { kind: 'bad', time: 9000 }); return; } } else closeCam();
  S.me.cam = on; emit('set-video-mode', { enabled: on }); bus.emit('person', S.me); const s = local.json('insuffle_session', {}); s.cam = on; local.put('insuffle_session', s);
}
bus.on('mic', (on) => setMic(on)); bus.on('cam-ended', () => { S.me.cam = false; emit('set-video-mode', { enabled: false }); bus.emit('person', S.me); toast('La caméra s\'est arrêtée.'); });
bus.on('speaking', (on) => { if (S.me) { S.me.speaking = on; emit('speaking-changed', { speaking: on }); } });
bus.on('force-muted', (d) => { setMicOn(false); S.me.muted = true; S.me.muteLocked = !!d.locked; bus.emit('person', S.me); toast(d.locked ? 'La personne qui anime a coupé votre micro. Levez la main pour demander la parole.' : 'Les micros ont été coupés. Rouvrez le vôtre quand vous voulez parler.', { icon: 'micOff', time: 6000 }); });
bus.on('mute-unlocked', () => { S.me.muteLocked = false; bus.emit('person', S.me); toast('Vous pouvez de nouveau parler.', { icon: 'mic', action: { label: 'Ouvrir mon micro', run: () => setMic(true) } }); });

/* ================= Visages ================= */
class Faces {
  constructor(root) { this.root = el('div.faces'); root.append(this.root); this.tiles = new Map(); this.mode = 'strip'; game.overlay.strip = new Set(); for (const e of ['context', 'person', 'video', 'tracks', 'person-left', 'settings', 'person-joined', 'rejoined']) bus.on(e, () => this.soon()); setInterval(() => this.levels(), 120); }
  soon() { if (!this.t) this.t = setTimeout(() => { this.t = 0; this.draw(); }, 60); }
  toggle() { this.mode = this.mode === 'strip' ? 'gallery' : 'strip'; this.root.classList.toggle('gallery', this.mode === 'gallery'); document.body.classList.toggle('galleried', this.mode === 'gallery'); this.draw(); bus.emit('mode'); }
  draw() {
    if (!S.me) return; const g = this.mode === 'gallery', near = game.context.people.map(person).filter(Boolean); let list = g ? [S.me, ...near, ...[...S.people.values()].filter((p) => !near.includes(p) && !p.away)] : near.filter((p) => camOf(p));
    if (!g && list.length && camOf(S.me) && S.settings.selfView) list = [...list, S.me]; list = list.slice(0, g ? 25 : 6); const ids = new Set(list.map((p) => p.id));
    for (const [id, t] of this.tiles) if (!ids.has(id)) { showVideo(t.v, null); t.root.remove(); this.tiles.delete(id); }
    for (const p of list) {
      let t = this.tiles.get(p.id); if (!t) { t = { v: el('video', { muted: true, autoplay: true, playsInline: true }), n: el('span'), f: face(p) }; t.root = el('button.facetile', { type: 'button', title: p === S.me ? 'Vous' : p.pseudo, onclick: (e) => { if (p !== S.me) personMenu(p.id, e.currentTarget); } }, t.v, t.f, el('div', {}, t.n)); this.tiles.set(p.id, t); }
      this.root.append(t.root); const c = camOf(p); showVideo(t.v, c); t.v.hidden = !c; t.f.hidden = !!c; t.root.classList.toggle('mirror', p === S.me && S.settings.mirror); t.root.classList.toggle('far', g && p !== S.me && !p.heard); fill(t.n, p.muted ? ic('micOff', 13) : null, p === S.me ? 'Vous' : p.pseudo);
    }
    this.root.style.setProperty('--cols', Math.ceil(Math.sqrt(list.length * 1.15)) || 1); this.root.hidden = !list.length; const strip = new Set(g ? [] : list.map((p) => p.id)), old = game.overlay.strip; game.overlay.strip = strip; for (const id of new Set([...old, ...strip])) if (old.has(id) !== strip.has(id)) game.overlay.refresh(person(id));
  }
  levels() { for (const [id, t] of this.tiles) { const p = person(id); t.root.classList.toggle('talk', !!p && p.talk > 0.06); } }
}

/* ================= Réglages ================= */
class SettingsTab {
  constructor() { this.root = el('div.tab-settings'); bus.on('devices', () => { if (this.root.isConnected) this.shown(); }); }
  async shown() {
    const d = await devices(), pick = (label, list, cur, run) => el('label.field', {}, el('span', {}, label), el('select', { onchange: (e) => run(e.target.value) }, list.length ? list.map((x, i) => el('option', { value: x.deviceId, selected: x.deviceId === cur }, x.label || label + ' ' + (i + 1))) : el('option', {}, 'Aucun appareil')));
    const id = (t) => t && t.getSettings && t.getSettings().deviceId, look = savedLook(), name = el('input', { value: S.me.pseudo, maxLength: 30, onchange: () => { if (name.value.trim()) push(); } }), meter = el('i.meter.wide'); clearInterval(this.m); this.m = setInterval(() => { if (!meter.isConnected && this.shownOnce) clearInterval(this.m); meter.style.setProperty('--lv', media.level.toFixed(2)); this.shownOnce = true; }, 60);
    let t; const push = () => { clearTimeout(t); t = setTimeout(async () => { const pr = { pseudo: name.value.trim() || S.me.pseudo, colors: look.colors, hairStyle: look.hairStyle, accessory: look.accessory }; saveLook(look); setLook(pr); const s = local.json('insuffle_session', {}); s.pseudo = pr.pseudo; local.put('insuffle_session', s); await ask('update-profile', pr); }, 250); };
    const st = S.settings, vol = (v) => Math.round(v * 100) + ' %';
    fill(this.root,
      section('Micro', pick('Micro', d.mics, id(media.mic), (v) => openMic(v)), el('div.meter-row', {}, el('span', {}, 'Niveau'), meter)),
      section('Caméra', pick('Caméra', d.cams, id(media.cam) || local.get('insuffle_cam'), (v) => { local.set('insuffle_cam', v); if (media.cam) openCam(v); }), toggle('Me voir en miroir', st.mirror, (v) => saveSettings({ mirror: v })), toggle('Afficher ma propre image', st.selfView, (v) => saveSettings({ selfView: v }))),
      section('Son', d.outs.length > 1 && 'setSinkId' in HTMLMediaElement.prototype ? pick('Sortie', d.outs, local.get('insuffle_out'), (v) => { local.set('insuffle_out', v); rtc.setOutput(v); }) : null, slider('Volume des voix', { min: 0, max: 1, step: 0.05, value: st.voice, format: vol, oninput: (v) => saveSettings({ voice: v }) }), slider('Volume des petits sons', { min: 0, max: 1, step: 0.05, value: st.sfx, format: vol, oninput: (v) => saveSettings({ sfx: v }), onchange: () => play('chat') }), toggle('Voix dans l\'espace', rtc.spatial(), (v) => saveSettings({ spatial: v }), 'Qui est à votre gauche s\'entend à gauche. Parfait au casque. Coupez-la si quelqu\'un s\'entend en écho.'), toggle('Souffle d\'ambiance', st.ambient, (v) => saveSettings({ ambient: v }), 'Un fond très léger, comme une vraie pièce')),
      section('Image', el('p.dim', {}, 'Si l\'ordinateur chauffe ou saccade, passez en légère.'), choice([['auto', 'Automatique'], ['high', 'Belle'], ['low', 'Légère']], st.quality, (v) => saveSettings({ quality: v }), 'chips')),
      section('Vous', el('label.field', {}, el('span', {}, 'Votre prénom'), name), lookEditor(look, () => { const a = game.world.avatars.get(S.me.id); if (a) a.setLook(look); S.me.look = look; push(); })));
  }
}
bus.on('look', (p) => { const a = game.world.avatars.get(p.id); if (a) a.setLook(p.look); bus.emit('person', p); });

/* ================= Panneau latéral ================= */
class Panel {
  constructor(root) {
    this.tabs = { chat: ['Messages', new ChatTab(command)], people: ['Personnes', new PeopleTab()], animate: ['Animer', new AnimateTab()], session: ['Séance', new SessionTab()], room: ['La salle', new RoomTab()], settings: ['Réglages', new SettingsTab()] };
    this.title = el('h2'); this.sub = el('div.panel-switch'); this.body = el('div.panel-body'); this.root = el('aside.panel', { hidden: true }, el('header', {}, this.title, this.sub, el('span.grow'), iconButton('close', 'Fermer', () => this.close())), this.body); root.append(this.root);
    bus.on('role', (p) => { if (p === S.me && !p.isAdmin && ['animate', 'session', 'room'].includes(this.cur)) this.close(); if (p === S.me && this.cur) this.show(this.cur); });
  }
  toggle(k) { if (this.cur === k) this.close(); else this.show(k); }
  show(k) { this.cur = k; this.root.hidden = false; const [t, tab] = this.tabs[k]; this.title.textContent = t; const pair = ['animate', 'session', 'room'].includes(k); this.title.hidden = pair; fill(this.sub, pair ? [['animate', 'Animer'], ['session', 'Séance'], ['room', 'La salle']].map(([i, l]) => el('button', { class: i === k ? 'on' : '', onclick: () => this.show(i) }, l)) : null); fill(this.body, tab.root); this.body.scrollTop = 0; if (tab.shown) tab.shown(); if (k === 'people') tab.draw(); if (k === 'chat' && innerWidth > 860) tab.input.focus(); if (innerWidth > 860) game.world.inset.tr = 376; document.body.classList.add('paneled'); bus.emit('panel', k); }
  close() { if (!this.cur) return; this.cur = null; this.root.hidden = true; game.world.inset.tr = 0; document.body.classList.remove('paneled'); if (document.activeElement) document.activeElement.blur(); bus.emit('panel', null); }
}

/* ================= Commandes du chat ================= */
const HELP = [['/timer 5', 'un minuteur de 5 minutes'], ['/roti', 'ce temps valait-il le coup ?'], ['/meteo', 'la météo du groupe'], ['/confetti', 'ça se fête'], ['/theme nuit', Object.keys(THEMES).join(', ')], ['/rassembler', 'tout le monde autour de vous'], ['/jeu', 'gendarmes et voleurs']];
function command(text) {
  const [c, ...r] = text.slice(1).trim().split(/\s+/), a = r.join(' ').toLowerCase(), adm = S.me.isAdmin; const run = { timer: () => startTimer(Math.max(0.1, parseFloat(a.replace(',', '.')) || 5)), roti, meteo: weather, 'météo': weather, confetti: () => ask('trigger-effect', { type: 'confetti' }), theme: () => (THEMES[a] ? ask('update-theme', { preset: a }) : toast('Thèmes : ' + Object.keys(THEMES).join(', ') + '.')), 'rassembler': gather, jeu: () => bus.emit('game-toggle') }[c.toLowerCase()];
  if (run) { if (!adm) toast('Cette commande est réservée à la personne qui anime.'); else run(); return true; }
  modal({ title: 'Commandes', class: 'small', body: el('dl.keys', {}, HELP.map(([k, v]) => [el('dt', {}, k), el('dd', {}, v)])) }); return true;
}

/* ================= Tout assembler ================= */
export function mountHud() {
  const ui = $('#ui'), hud = el('div', { id: 'hud' }); ui.append(hud);
  const roomName = el('strong'), count = el('span'), badge = el('b.badge', { hidden: true });
  const ctxIcon = el('span.ic'), ctxText = el('span'), ctx = el('button.ctx', { type: 'button', title: 'Qui m\'entend ?', onclick: () => listenersMenu(ctx) }, ctxIcon, ctxText);
  const top = el('div.top-mid', {}, ctx), prompt = el('button.prompt', { hidden: true, type: 'button', onclick: () => interact() }), banner = el('div.banner', { hidden: true, role: 'alert' });
  hud.append(el('div.top-left', {}, el('a.logo', { href: '/', title: 'Insuffle', onclick: (e) => { e.preventDefault(); quit(); } }, el('img', { src: new URL('../../img/logo.png', import.meta.url).href, alt: 'Insuffle', width: 88, height: 44 })), el('div.room-id', {}, roomName, count)),
    el('div.top-right', {}, button('Inviter', { class: 'primary sm', onclick: invite }, 'plus')), top, banner, prompt);
  const panel = new Panel(hud), viewer = new Viewer(hud), faces = new Faces(hud), table = new TablePanel(hud, (it) => board.open(it)); const timers = mountTimers(top), brief = mountBrief(top); mountDebate(top); mountTag(top); mountVotes(hud); const builder = new Builder(hud), board = new Board(ui);

  /* ---- Barre d'actions ---- */
  const B = {}, act = (k, i, label, run, o) => { const b = el('button.act', Object.assign({ type: 'button', 'aria-label': label, data: { k }, onclick: (e) => run(e.currentTarget) }, o), el('span.act-ic', { html: icon(i, 21) }), el('small', {}, label)); B[k] = b; return b; }; const setAct = (k, i, label) => { const b = B[k]; if (b.dataset.i !== i + label) { b.dataset.i = i + label; b.firstChild.innerHTML = icon(i, 21); b.lastChild.textContent = label; b.setAttribute('aria-label', label); } };
  const dock = el('nav.dock', { id: 'dock', 'aria-label': 'Actions' },
    el('div.grp', {}, act('mic', 'mic', 'Micro', () => setMic(S.me.muted)), act('cam', 'camOff', 'Caméra', () => setCam(!media.cam)), act('screen', 'screen', 'Écran', (b) => shareMenu(b))),
    el('div.grp', {}, act('react', 'smile', 'Réagir', reactMenu), act('hand', 'hand', 'Main', () => emit('toggle-hand'))),
    el('div.grp', {}, act('chat', 'chat', 'Messages', () => panel.toggle('chat')), act('people', 'people', 'Personnes', () => panel.toggle('people')), act('animate', 'bolt', 'Animer', () => (['animate', 'session', 'room'].includes(panel.cur) ? panel.close() : panel.show('animate'))), act('build', 'build', 'Aménager', () => bus.emit('build'))),
    el('div.grp', {}, act('more', 'more', 'Plus', moreMenu), act('leave', 'leave', 'Quitter', quit, { class: 'leave' })));
  hud.append(dock); B.chat.append(badge); if (!canShare()) B.screen.hidden = true; // aucun téléphone ne sait montrer son écran depuis une page
  function reactMenu(b) { const st = S.me.status || ''; menu(b, [el('div.reacts', {}, REACTIONS.map(([e, , t], i) => el('button', { type: 'button', title: t + ' (' + (i + 1) + ')', onclick: () => react(e) }, e)), el('button', { type: 'button', title: 'Danser (7)', onclick: () => react('🕺') }, '🕺')), el('div.menu-title', {}, 'Votre statut'), ...STATUSES.map(([s, t]) => item(s || '🙂', t, () => setStatus(s), { on: st === s }))], { up: true }); }
  function moreMenu(b) { const pl = !!game.world.cam.tplan; menu(b, [item('gallery', faces.mode === 'gallery' ? 'Quitter la galerie' : 'Voir tous les visages', () => faces.toggle(), { hint: 'G' }), item(pl ? 'cube' : 'plan', pl ? 'Vue en volume' : 'Vue de dessus', togglePlan, { hint: 'V' }), item('full', document.fullscreenElement ? 'Quitter le plein écran' : 'Plein écran', full, { hint: 'F' }), item('share', 'Inviter du monde', invite), el('hr'), ...(places().length > 1 ? [el('div.menu-title', {}, 'Aller'), ...places().filter((p) => !p.me).map((p) => item(PLACE[p.kind], p.name, () => visit(p.id), { hint: p.n || '' })), el('hr')] : []), item('settings', 'Réglages', () => panel.show('settings')), phone ? null : item('help', 'Raccourcis clavier', keysHelp, { hint: '?' }), B.leave.offsetParent ? null : item('leave', 'Quitter la salle', quit)], { up: true, align: 'end' }); }
  const full = () => { if (document.fullscreenElement) document.exitFullscreen(); else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {}); };
  const togglePlan = () => { const on = !game.world.cam.tplan; game.world.setPlan(on); if (on) game.world.cam.tview = Math.min(S.room.gridSize * 1.14, 22); cam(); };
  async function quit() { if (await confirm({ title: 'Quitter la salle ?', text: 'Tout est gardé. Vous pourrez revenir avec le même lien.', yes: 'Quitter' })) { leave(); closeAll(); if (embedded) ended({ kind: 'left' }); else location.href = '/'; } }

  /* ---- Caméra et plan ---- */
  const map = el('canvas.minimap', { title: 'Cliquer pour y aller', 'aria-label': 'Plan de la salle' }), planB = iconButton('plan', 'Vue de dessus (V)', togglePlan), back = iconButton('target', 'Revenir sur moi (C)', recenter);
  const spots = el('div.places'); hud.append(el('div.corner-l', {}, spots, map), el('div.corner-r', {}, back, el('div.pile', {}, iconButton('plus', 'Se rapprocher', () => game.world.zoom(0.75)), iconButton('minus', 'S\'éloigner', () => game.world.zoom(1.33))), el('div.pile', {}, iconButton('rotL', 'Tourner la vue', () => turn(-1)), iconButton('rotR', 'Tourner la vue', () => turn(1))), planB)); new Minimap(map);
  const turn = (d) => { const w = game.world; w.rotate(d * Math.PI / 2); if (w.cam.tplan) w.cam.taz = Math.round(w.cam.taz / (Math.PI / 2)) * (Math.PI / 2); else w.snapAz(); };
  const cam = () => { back.classList.toggle('pulse', game.free); planB.classList.toggle('on', !!game.world.cam.tplan); }; bus.on('camera', cam); bus.on('mode', cam); bus.on('follow', (p) => { cam(); ctxPaint(); if (p) toast('Vous suivez ' + p.pseudo + '. Bougez pour arrêter.', { icon: 'target' }); });

  // Les lieux, et combien de monde s'y trouve. Un clic, et on y marche.
  const PLACE = { main: 'room', terrace: 'coffee', closed: 'people' }, rows = new Map(); let listed = '';
  function placesPaint() {
    if (!S.me || !S.online || !spots.offsetParent) return; const l = places(), sig = l.map((p) => p.id + p.name).join('|');
    if (sig !== listed) { listed = sig; rows.clear(); spots.hidden = l.length < 2; fill(spots, l.map((p) => { const n = el('b'), b = el('button.place.' + p.kind, { type: 'button', data: { place: p.id || 'main' }, onclick: () => { visit(p.id); b.blur(); } }, ic(PLACE[p.kind], 15), el('span', {}, p.name), n); rows.set(p.id, { b, n }); return b; })); }
    for (const p of l) { const r = rows.get(p.id), k = p.n + '/' + p.me; if (r.k === k) continue; r.k = k; r.n.textContent = p.n || ''; r.b.classList.toggle('here', p.me); r.b.title = p.me ? 'Vous êtes ici' : 'Aller : ' + p.name + (p.n ? ' (' + plural(p.n, 'personne') + ')' : ''); }
  }
  setInterval(placesPaint, 400); bus.on('space', placesPaint);

  /* ---- État affiché ---- */
  const talkers = () => { const l = [...new Set(game.context.people.map(person).filter(Boolean).map((p) => p.pseudo))], more = l.length - 3; return more > 0 ? l.slice(0, 3).join(', ') + ' et ' + plural(more, 'autre') : names(l); };
  function ctxPaint() {
    const c = game.context, m = S.me; if (!m) return; let i = 'sound', t = '', k = c.kind; const n = c.listeners.length;
    if (k === 'broadcast') { i = 'horn'; t = 'Annonce : toute la salle vous entend'; } else if (k === 'stage') { i = 'horn'; t = n ? 'Sur l\'estrade : toute la grande pièce vous entend' : 'Sur l\'estrade'; } else if (k === 'closed') { i = 'lock'; t = c.people.length ? c.zone.name + ' : avec ' + talkers() + ', personne d\'autre n\'entend' : c.zone.name + ' : personne n\'entend de l\'extérieur'; } else if (k === 'zone') { i = 'people'; t = c.people.length ? c.zone.name + ' : avec ' + talkers() : c.zone.name + ' : vous y êtes seul'; } else if (k === 'near') { i = c.zone ? 'coffee' : 'chat'; t = (c.zone ? c.zone.name + ' : vous parlez avec ' : 'Vous parlez avec ') + talkers(); } else if (c.zone && S.people.size) { i = 'coffee'; t = c.zone.name + ' : approchez-vous de quelqu\'un'; } else { i = 'walk'; t = !S.people.size ? 'Personne d\'autre pour l\'instant. Invitez du monde.' : 'Approchez-vous de quelqu\'un pour lui parler'; }
    if (m.muted && (k !== 'alone')) t += ' · micro coupé'; const h = c.hearing.map(person).filter((p) => p && (p.broadcasting || p.stage) && !c.people.includes(p.id)); if (k === 'alone' && h.length) { i = 'horn'; t = 'Vous écoutez ' + names(h.map((p) => p.pseudo).slice(0, 2)); }
    ctx.className = 'ctx ' + k + (m.muted ? ' muted' : ''); if (ctx.dataset.i !== i) { ctx.dataset.i = i; ctxIcon.innerHTML = icon(i, 17); } ctxText.textContent = t;
  }
  function paint() {
    const m = S.me; if (!m) return; roomName.textContent = S.room.name; const n = everyone().filter((p) => !p.away).length; fill(count, S.room.locked ? ic('lock', 12) : null, plural(n, 'personne')); document.title = (badge.hidden ? '' : '(' + badge.textContent + ') ') + S.room.name + ' · Insuffle';
    setAct('mic', m.muted ? 'micOff' : 'mic', m.muted ? 'Coupé' : 'Micro'); B.mic.classList.toggle('off', m.muted); B.mic.title = m.muted ? 'Ouvrir le micro (M)' : 'Couper le micro (M)'; B.mic.classList.toggle('locked', !!m.muteLocked); setAct('cam', media.cam ? 'cam' : 'camOff', 'Caméra'); B.cam.classList.toggle('on', !!media.cam); setAct('screen', media.screen ? 'screenOff' : 'screen', media.screen ? 'Arrêter' : 'Écran'); B.screen.classList.toggle('live', !!media.screen); B.hand.classList.toggle('on', !!m.hand); B.animate.hidden = B.build.hidden = !m.isAdmin; setAct('react', 'smile', 'Réagir'); ctxPaint();
  }
  for (const e of ['person', 'person-joined', 'person-left', 'context', 'room', 'tracks', 'media', 'role', 'rejoined']) bus.on(e, paint);
  bus.on('unread', (n) => { badge.hidden = !n; badge.textContent = n > 9 ? '9+' : n; paint(); }); bus.on('panel', (k) => { for (const [key, b] of Object.entries(B)) b.classList.toggle('open', key === k || (key === 'animate' && (k === 'room' || k === 'session'))); });
  setInterval(() => { B.mic.style.setProperty('--lv', S.me && !S.me.muted && media.voice ? media.level.toFixed(2) : 0); }, 70);
  bus.on('near', (n) => { prompt.hidden = !n; if (n) fill(prompt, el('kbd', {}, 'E'), n.label); });

  /* ---- Évènements de la salle ---- */
  bus.on('notice', (t) => toast(t)); bus.on('open-board', (it) => board.open(it)); bus.on('open-table', (it) => table.open(it)); bus.on('build', () => { if (!S.me.isAdmin) return; panel.close(); table.close(); if (faces.mode === 'gallery') faces.toggle(); closeMenu(); builder.open(); });
  bus.on('person-joined', (p, back2) => { play('join'); toast(p.pseudo + (back2 ? ' est de retour.' : ' vient d\'arriver.'), { action: { label: 'Aller voir', run: () => goToPerson(p) } }); }); bus.on('person-left', (p, d) => { if (d.replacedBy) return; play('leave'); toast(p.pseudo + (d.kicked ? ' a été retiré de la salle.' : ' a quitté la salle.')); });
  bus.on('hand', (p) => { if (p === S.me) return; play('hand'); if (S.me.isAdmin) toast(p.pseudo + ' demande la parole.', { icon: 'hand', action: { label: 'Y aller', run: () => goToPerson(p) } }); });
  bus.on('role', (p) => { if (p === S.me) toast(p.isAdmin ? 'Vous animez maintenant cette salle.' : 'Vous n\'animez plus cette salle.', { icon: 'crown' }); }); bus.on('effect', (d) => { if (d.type === 'confetti') { fx.confetti(); play('win'); } if (d.type === 'gong') play('gong'); if (d.type === 'spotlight') { fx.spotlight(d.targetSocketId); play('win'); } if (d.type === 'applause') { play('clap'); for (const p of everyone()) { const a = game.world.avatars.get(p.id); if (a) setTimeout(() => a.play('clap'), Math.random() * 350); } } });
  let blocked = false; bus.on('audio-blocked', () => { if (blocked) return; blocked = true; const t = toast('Votre navigateur retient le son.', { icon: 'soundOff', time: 0, action: { label: 'Activer le son', run: () => { rtc.unblock(); blocked = false; } } }); const go = () => { rtc.unblock(); t.close(); blocked = false; removeEventListener('pointerdown', go); }; addEventListener('pointerdown', go); });
  const warned = new Set(); bus.on('link', (p) => { if (p.link === 'failed' && !warned.has(p.id)) { warned.add(p.id); toast('La voix ne passe pas avec ' + p.pseudo + '. Un pare-feu bloque sans doute la liaison. On continue d\'essayer.', { kind: 'bad', time: 9000 }); } if (p.link === 'on') warned.delete(p.id); });
  let mutedTalk = 0, told = -1e9; setInterval(() => { const m = S.me; if (m && m.muted && !m.muteLocked && media.voice && game.context.kind !== 'alone') mutedTalk += 0.3; else mutedTalk = Math.max(0, mutedTalk - 0.15); if (mutedTalk > 1.3 && performance.now() - told > 30000) { told = performance.now(); mutedTalk = 0; toast('Vous parlez, mais votre micro est coupé.', { icon: 'micOff', action: { label: 'Ouvrir', run: () => setMic(true) } }); } }, 300);
  let off = 0; bus.on('offline', () => { off = setTimeout(() => { banner.hidden = false; fill(banner, el('i.spin'), 'Connexion perdue. On vous reconnecte…'); }, 1200); }); bus.on('rejoined', () => { clearTimeout(off); if (!banner.hidden) { banner.hidden = true; toast('Vous êtes de retour.', { icon: 'check' }); } });
  bus.on('ended', (d) => ended(d));
  // Devant un tableau, la consigne et le temps restent sous les yeux.
  // Un fichier lâché hors d'un tableau ne doit pas faire quitter la salle.
  addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); if (!e.target.closest || !e.target.closest('.board')) e.dataTransfer.dropEffect = 'none'; } });
  addEventListener('drop', (e) => { if (e.dataTransfer && e.dataTransfer.files.length) e.preventDefault(); });
  bus.on('board-shown', (slot) => slot.append(timers, brief)); bus.on('board-closed', () => { ctx.after(timers, brief); });

  /* ---- Raccourcis ---- */
  let hold = false; addEventListener('click', (e) => { if (e.detail && document.activeElement && document.activeElement.tagName === 'BUTTON') document.activeElement.blur(); });
  addEventListener('keydown', (e) => {
    if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey || document.body.dataset.modal || game.mode !== 'play') return; const k = e.key.toLowerCase();
    if (e.code === 'Space' && !(document.activeElement && document.activeElement.tagName === 'BUTTON')) { e.preventDefault(); if (!e.repeat && S.me.muted && !S.me.muteLocked) { hold = true; setMic(true, true); } return; } if (e.repeat) return;
    if (e.key === 'Enter' && (!document.activeElement || document.activeElement === document.body)) { e.preventDefault(); panel.show('chat'); panel.tabs.chat[1].input.focus(); return; } if (e.key === 'Escape') { if (viewer.mode === 'big' && !viewer.root.hidden) viewer.size('small'); else if (faces.mode === 'gallery') faces.toggle(); else if (panel.cur) panel.close(); else if (game.following) follow(null); else if (S.me.pose === 'sit') stand(); return; }
    if (/^[1-6]$/.test(k)) { react(REACTIONS[k - 1][0]); return; } if (k === '7') { react('🕺'); return; } if (e.code.startsWith('Digit')) { const i = +e.code.slice(5); if (i >= 1 && i <= 6) { react(REACTIONS[i - 1][0]); return; } if (i === 7) { react('🕺'); return; } }
    if (e.code === 'KeyQ') { turn(-1); return; } if (e.code === 'KeyR') { turn(1); return; }
    const f = { m: () => setMic(S.me.muted), h: () => emit('toggle-hand'), v: togglePlan, c: recenter, g: () => faces.toggle(), f: full, b: () => bus.emit('build'), p: () => panel.toggle('people'), e: interact, x: () => setCam(!media.cam), '?': keysHelp }[k]; if (f) { e.preventDefault(); f(); }
  });
  addEventListener('keyup', (e) => { if (e.code === 'Space' && hold) { hold = false; setMic(false, true); } }); addEventListener('blur', () => { if (hold) { hold = false; setMic(false, true); } });
  addEventListener('beforeunload', () => { if (media.screen) stopShare(); }); addEventListener('resize', () => { game.world.inset.tr = panel.cur && innerWidth > 860 ? 376 : 0; });
  let typed = ''; addEventListener('keypress', (e) => { if (isTyping(e.target)) return; typed = (typed + e.key).slice(-8).toLowerCase(); if (typed === 'insuffle') { typed = ''; fx.confetti(); for (const a of game.world.avatars.values()) a.play('dance'); toast('Faites bouger votre orga.', { icon: 'star' }); } });
  function keysHelp() { modal({ title: 'Raccourcis', body: el('dl.keys', {}, [[moveKeys().split('').join(' ') + ' ou flèches', 'Marcher'], ['Maj', 'Courir'], ['Clic au sol', 'Y aller'], ['Clic sur quelqu\'un', 'Aller lui parler, le suivre'], ['E', 'S\'asseoir, ouvrir un tableau'], ['Espace (maintenu)', 'Parler quand le micro est coupé'], ['M', 'Micro'], ['X', 'Caméra'], ['1 à 7', 'Réagir'], ['H', 'Lever la main'], ['Entrée', 'Écrire un message'], ['P', 'Personnes'], ['Glisser', 'Regarder ailleurs'], ['Clic droit glissé', 'Tourner la vue'], ['Molette', 'Zoomer'], [keyName.KeyQ + ' et ' + keyName.KeyR, 'Tourner d\'un quart'], ['V', 'Vue de dessus'], ['C', 'Revenir sur moi'], ['G', 'Tous les visages'], ['B', 'Aménager (animation)'], ['F', 'Plein écran']].map(([k, v]) => [el('dt', {}, k), el('dd', {}, v)])) }); }

  paint(); return { panel, board, builder, faces, viewer, table, paint, B };
}

/* ================= Fin de partie ================= */
function ended(d) {
  closeMenu(); const mine = holdsRoom(), T = { left: ['Vous avez quitté la salle', 'Tout est gardé. Vous pouvez revenir quand vous voulez.'], kicked: ['Vous avez été retiré de la salle', 'La personne qui anime vous a fait sortir.'], replaced: ['La salle est ouverte ailleurs', 'Vous êtes entré depuis un autre onglet ou un autre appareil. Vous n\'êtes qu\'à un seul endroit à la fois, comme en vrai.'], room_closed: ['La salle est fermée', mine ? 'Tout son contenu est gardé. Vous pouvez la rouvrir quand vous voulez.' : 'La personne qui anime l\'a fermée. Merci d\'être venu.'] }[d.kind] || ['Vous n\'êtes plus dans la salle', 'La connexion n\'a pas pu être rétablie.'];
  for (const m of document.querySelectorAll('dialog[open]')) m.remove(); setMicOn(false); closeAll();
  const again = d.kind !== 'kicked' && (d.kind !== 'room_closed' || mine); modal({ title: T[0], fixed: true, class: 'small', body: [el('p.lead', {}, T[1]), el('footer', {}, embedded ? null : el('a.btn', { href: '/' }, 'Accueil'), again ? button(d.kind === 'replaced' ? 'Reprendre ici' : d.kind === 'room_closed' ? 'Rouvrir' : 'Revenir', { class: 'primary', autofocus: true, onclick: () => location.reload() }) : null)] });
}
export { resume, download, button };
