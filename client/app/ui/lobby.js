// Le hall : on se voit en 3D, on vérifie son micro, on entre.

import { S, bus, Space } from '../state.js';
import { join, resume, holdsRoom } from '../net.js';
import { game, mount, enterWorld } from '../game.js';
import { LOOKS, DEFAULT_LOOK, randomLook } from '../world/palette.js';
import { media, openMic, setMicOn, openCam, closeCam, measure, EXPLAIN } from '../media.js';
import { showVideo } from '../world/overlay.js';
import { el, fill, local, copy, $ } from '../util.js';
import { android, chromeLink, embedded } from '../device.js';
import { button, choice, ic, toast } from './kit.js';

export const PARTS = [['skin', 'Peau'], ['hair', 'Cheveux'], ['shirt', 'Haut'], ['pants', 'Bas'], ['shoes', 'Chaussures']];
export function savedLook() { const s = local.json('insuffle_avatar', null); return s && s.colors ? { colors: Object.assign({}, DEFAULT_LOOK.colors, s.colors), hairStyle: s.hairStyle || 'court', accessory: s.accessory || 'none' } : randomLook(); }
export const saveLook = (l) => local.put('insuffle_avatar', l);

// Réglage de l'avatar : utilisé ici et dans les réglages de la salle.
export function lookEditor(look, onchange) {
  const root = el('div.look'), change = () => { onchange(look); };
  const paint = () => fill(root,
    ...PARTS.map(([k, label]) => el('div.look-row', {}, el('span', {}, label), choice(LOOKS[k].map((c) => [c, el('i', { style: { background: c } }), c]), look.colors[k], (v) => { look.colors[k] = v; change(); }, 'swatches'))),
    el('div.look-row', {}, el('span', {}, 'Coiffure'), choice(LOOKS.hairStyle, look.hairStyle, (v) => { look.hairStyle = v; change(); }, 'chips')),
    el('div.look-row', {}, el('span', {}, 'Accessoire'), choice(LOOKS.accessory, look.accessory, (v) => { look.accessory = v; change(); }, 'chips')));
  root.random = () => { const r = randomLook(); look.colors = r.colors; look.hairStyle = r.hairStyle; look.accessory = r.accessory; paint(); change(); };
  paint(); return root;
}

// Le site qui affiche la salle peut donner le prénom : …/r/ID#nom=Marie%20Dupont. Rien ne part au serveur.
// Lu dès le chargement : main.js nettoie ensuite la barre d'adresse.
const givenName = (new URLSearchParams(location.hash.slice(1)).get('nom') || '').trim().slice(0, 30);

export async function lobby(roomId, info) {
  const look = savedLook(), old = local.json('insuffle_session', {});
  const w = game.world, stage = { x: 6, y: 5.6 };
  // Un décor simple derrière l'avatar : la vraie salle, à son vrai plan.
  w.setRoom({ environment: info.environment, gridSize: info.gridSize, annexes: info.annexes, theme: { preset: info.theme || 'jour' } }); w.setFurniture(Space.freeDoors(Space.layout(info.environment, info.gridSize), info.gridSize, info.annexes || []).concat(...(info.annexes || []).map((q) => Space.annexLayout(q, info.gridSize))));
  document.body.style.setProperty('--sky', w.background());
  // Une place dégagée : rien entre la caméra et l'avatar, ni de quoi le coller à un meuble.
  const clear = (x, y) => { const s = w.space; if (s.zoneAt(x, y) && s.zoneAt(x, y).kind === 'closed') return false; for (let k = 0; k <= 7; k += 0.5) for (let side = -1.2; side <= 1.2; side += 0.6) { const px = x + (k + side) * 0.707, py = y + (k - side) * 0.707; if (px < info.gridSize - 0.4 && py < info.gridSize - 0.4 && px > 0.4 && py > 0.4 && !s.isFree(px, py)) return false; } return true; };
  const open = []; for (let x = 2; x <= info.gridSize - 1.5; x += 0.5) for (let y = 2; y <= info.gridSize - 1.5; y += 0.5) if (clear(x, y)) open.push({ x, y, d: Math.hypot(x - info.gridSize * 0.5, y - info.gridSize * 0.5) });
  const spot = open.sort((p, q) => p.d - q.d)[0] || w.space.nearestFree(info.gridSize / 2, info.gridSize / 2 + 0.6) || stage;
  const a = w.addAvatar('lobby', look); let spin = 0.55, idle = 2;
  Object.assign(a.state, { x: spot.x, z: spot.y, speed: 0 });
  w.resetView(); w.cam.tview = w.cam.view = 3.6; w.cam.el = w.cam.tel = 0.3; w.look(spot.x, spot.y, 0.88, true);
  const inset = () => { const wide = innerWidth > 860; w.inset.tr = wide ? Math.min(560, innerWidth * 0.46) : 0; w.inset.tb = wide ? 0 : innerHeight * 0.42; w.cam.tview = wide ? 3.6 : 5.2; };
  inset(); Object.assign(w.inset, { r: w.inset.tr, b: w.inset.tb }); addEventListener('resize', inset);
  const off = bus.on('lobby-spin', (dx) => { spin += dx * 0.01; });
  game.lobbyDraw = (dt) => {
    const az = w.cam.az + spin; a.state.dx = Math.sin(az); a.state.dz = 0; a.state.dy = Math.cos(az);
    idle -= dt; if (idle < 0) { idle = 6 + Math.random() * 5; a.play(['wave', 'thumb', 'jump'][Math.floor(Math.random() * 3)]); }
    a.state.talking = media.voice ? Math.max(0.25, media.level) : 0; meter.style.setProperty('--lv', media.voice || media.level > 0.05 ? media.level.toFixed(2) : 0);
    w.setBubbles([], 1); w.render(dt, null);
  };

  /* ---- Formulaire ---- */
  const meter = el('i.meter'), name = el('input', { type: 'text', value: givenName || old.pseudo || '', placeholder: 'Votre prénom', maxLength: 30, autocomplete: 'given-name', enterKeyHint: 'go', required: true, 'aria-label': 'Votre prénom' });
  const pass = el('input', { type: 'password', placeholder: 'Mot de passe de la salle', autocomplete: 'off', 'aria-label': 'Mot de passe de la salle' }), passRow = el('label.field', { hidden: true }, el('span', {}, 'Mot de passe'), pass);
  const cam = el('video', { muted: true, autoplay: true, playsInline: true });
  let micOn = old.mic !== false, camOn = !!old.cam;
  const micB = el('button.av', { type: 'button', onclick: async () => { if (media.mic) { micOn = !micOn; } else { micOn = true; await openMic(); } sync(); } });
  const camB = el('button.av', { type: 'button', onclick: async () => { camOn = !camOn; if (camOn) camOn = await openCam(); else closeCam(); sync(); } });
  const note = el('p.note'), out = el('div.out-app', { hidden: true }), err = el('p.err', { role: 'alert', hidden: true }), enter = button('Entrer dans la salle', { class: 'primary big', type: 'submit' });
  let stream = null;
  const sync = () => {
    const ok = !!media.mic, on = ok && micOn; setMicOn(on);
    micB.className = 'av' + (on ? ' on' : ' off'); micB.setAttribute('aria-pressed', on); fill(micB, ic(on ? 'mic' : 'micOff', 20), el('span', {}, !ok ? (media.micError ? 'Micro indisponible' : 'Activer le micro') : on ? 'Micro ouvert' : 'Micro coupé'), on ? meter : null);
    camB.className = 'av' + (camOn && media.cam ? ' on' : ''); camB.setAttribute('aria-pressed', !!(camOn && media.cam)); fill(camB, ic(camOn ? 'cam' : 'camOff', 20), el('span', {}, camOn && media.cam ? 'Caméra allumée' : 'Caméra éteinte'));
    if (media.cam && (!stream || stream.getVideoTracks()[0] !== media.cam)) stream = new MediaStream([media.cam]);
    cam.hidden = !media.cam; showVideo(cam, media.cam ? stream : null);
    note.textContent = media.micError ? EXPLAIN.mic[media.micError] + ' Vous pouvez entrer sans : vous entendrez les autres.' : media.camError && camOn ? EXPLAIN.cam[media.camError] : on ? 'Parlez : la barre doit bouger.' : '';
    note.classList.toggle('warn', !!media.micError);
    if (out.hidden === (media.micError === 'inapp')) { // dans une autre application : la sortie est à portée de pouce
      out.hidden = media.micError !== 'inapp'; const url = location.origin + '/r/' + encodeURIComponent(roomId);
      fill(out, android ? el('a.btn', { href: chromeLink(url) }, 'Ouvrir dans Chrome') : button('Copier le lien de la salle', { onclick: async () => { if (await copy(url)) toast('Lien copié. Ouvrez Safari, puis collez-le dans la barre d\'adresse.', { icon: 'check', time: 9000 }); } }, 'link'));
    }
  };
  const offs = [bus.on('media', sync), off];
  const editor = lookEditor(look, (l) => { a.setLook(l); saveLook(l); });
  const form = el('form.lobby', {},
    embedded ? null : el('a.lobby-back', { href: '/', title: 'Retour à l\'accueil' }, ic('undo', 16), 'Accueil'),
    el('div.lobby-head', {}, el('h1', {}, info.name), el('p', {}, info.closed ? 'Cette salle est fermée.' : info.participantCount ? (info.participantCount > 1 ? info.participantCount + ' personnes sont déjà là.' : 'Une personne est déjà là.') : 'Personne pour l\'instant. Vous ouvrez le bal.'), holdsRoom(roomId) ? el('p.host', {}, ic('crown', 14), 'Vous entrez pour animer.') : null),
    el('label.field', {}, el('span', {}, 'Comment vous appelle-t-on ?'), name), passRow,
    el('div.avs', {}, micB, camB), cam, note, out,
    el('details', { open: !local.json('insuffle_avatar', null) && innerWidth > 860 }, el('summary', {}, el('span', {}, 'Votre personnage'), el('button.link', { type: 'button', onclick: (e) => { e.preventDefault(); editor.random(); a.play('jump'); } }, 'Au hasard')), editor),
    el('div.lobby-go', {}, err, enter));
  const root = el('div.lobby-wrap', {}, form); $('#ui').append(root);
  if (!name.value && innerWidth > 860) name.focus();
  sync(); openMic(); if (camOn) openCam().then((ok) => { camOn = ok; sync(); });

  const ERR = { room_not_found: 'Cette salle n\'existe plus.', room_locked: 'La salle est verrouillée. Demandez à la personne qui l\'anime de l\'ouvrir.', kicked: 'Vous avez été retiré de cette salle. Réessayez plus tard.', room_full: 'La salle est pleine.', offline: 'Pas de connexion au serveur. Vérifiez votre réseau, puis réessayez.', timeout: 'Le serveur met du temps à répondre. Réessayez.', room_closed: 'La personne qui anime a fermé cette salle.' };
  const need = (r) => { err.hidden = false; err.textContent = r; form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake'); };
  if (info.hasPassword && !holdsRoom(roomId)) { passRow.hidden = false; }

  return new Promise((done) => {
    let busy = false, reopen = false;
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); if (busy) return;
      const pseudo = name.value.trim(); if (!pseudo) { need('Il nous faut un prénom, pour que les autres sachent qui parle.'); name.focus(); return; }
      busy = true; err.hidden = true; enter.classList.add('busy'); enter.querySelector('span').textContent = 'On vous ouvre…';
      const r = await join(roomId, { pseudo, colors: look.colors, hairStyle: look.hairStyle, accessory: look.accessory, password: pass.value || undefined, isMuted: !micOn || !media.mic, videoMode: !!media.cam, reopen });
      busy = false; enter.classList.remove('busy'); enter.querySelector('span').textContent = 'Entrer dans la salle';
      if (r.error === 'invalid_password') { const had = !passRow.hidden && pass.value; passRow.hidden = false; need(had ? 'Ce n\'est pas le bon mot de passe.' : 'Cette salle demande un mot de passe.'); pass.focus(); pass.select(); return; }
      if (r.error === 'room_closed' && r.canReopen) { reopen = true; enter.querySelector('span').textContent = 'Rouvrir la salle et entrer'; need('Cette salle a été fermée. Vous pouvez la rouvrir.'); return; }
      if (r.error) { need(ERR[r.error] || 'Impossible d\'entrer pour le moment. Réessayez.'); return; }
      local.put('insuffle_session', { pseudo, mic: micOn, cam: !!media.cam, colors: look.colors });
      saveLook(look); offs.forEach((f) => f()); removeEventListener('resize', inset); game.lobbyDraw = null;
      root.classList.add('out'); setTimeout(() => root.remove(), 350);
      Object.assign(w.inset, { tr: 0, tb: 0 });
      enterWorld(); done();
    });
  });
}
export { mount, resume, toast, S };
