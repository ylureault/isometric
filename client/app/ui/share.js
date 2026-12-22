// Partager son écran, regarder celui des autres, inviter des gens.

import { S, bus, person, Environments } from '../state.js';
import { ask, emit } from '../net.js';
import { game, bestScreen, sees, streamOf } from '../game.js';
import { media, openScreen, closeScreen, canShare } from '../media.js';
import { showVideo } from '../world/overlay.js';
import { el, fill, copy } from '../util.js';
import { menu, item, ic, toast, modal, button, iconButton } from './kit.js';

/* ================= Partager ================= */

export async function startShare(scope, screenId) {
  if (!canShare()) { toast('Le partage d\'écran n\'existe pas sur ce navigateur. Il marche depuis un ordinateur.', { kind: 'bad' }); return; }
  try { await openScreen(); } catch (e) { if (e.name !== 'NotAllowedError' && e.name !== 'AbortError') toast('Le partage n\'a pas démarré. Réessayez.', { kind: 'bad' }); return; }
  const m = S.me, best = screenId ? { id: screenId } : bestScreen();
  // Sans écran à proximité, un écran apparaît juste devant soi.
  const x = m.x + m.dx * 1.6, y = m.y + m.dy * 1.6, face = Math.round(Math.atan2(-m.dx, -m.dy) * 180 / Math.PI / 90) * 90;
  const r = await ask('share-start', { scope: scope || 'group', screenId: best ? best.id : null, x, y, rotation: ((face % 360) + 360) % 360 });
  if (r.error) { closeScreen(); toast('Le partage n\'a pas démarré. Vérifiez votre connexion.', { kind: 'bad' }); return; }
  const asked = scope === 'room' && r.share && r.share.scope !== 'room';
  toast(asked ? 'Seules les personnes autour de vous le voient. Pour toute la salle, montez sur l\'estrade.' : scope === 'room' ? 'Toute la salle voit votre écran.' : 'Votre écran est visible de ceux qui sont autour.', { icon: 'screen' });
}
export function stopShare() { closeScreen(); emit('share-stop'); }
bus.on('screen-ended', () => emit('share-stop'));
bus.on('rejoined', () => { const m = S.me; if (media.screen) ask('share-start', { scope: 'group', screenId: (bestScreen() || {}).id || null, x: m.x, y: m.y }); });

export function shareMenu(anchor, screenId) {
  if (media.screen) { stopShare(); return; }
  const all = S.me.isAdmin || (S.me.stage);
  if (!all) { startShare('group', screenId); return; }
  menu(anchor, [el('div.menu-title', {}, 'Montrer mon écran'), item('groups', 'À ceux qui m\'entourent', () => startShare('group', screenId)), item('people', 'À toute la salle', () => startShare('room', screenId))], { up: true });
}
bus.on('open-share-menu', (id) => shareMenu(document.querySelector('#dock [data-k=screen]') || { x: innerWidth / 2, y: innerHeight - 90 }, id));

/* ================= Regarder ================= */

export class Viewer {
  constructor(root) {
    this.video = el('video', { muted: true, autoplay: true, playsInline: true, ondblclick: () => this.size(this.mode === 'big' ? 'small' : 'big') });
    this.title = el('span'); this.tabs = el('div.view-tabs');
    this.root = el('div.viewer', { hidden: true }, this.video, el('div.view-bar', {}, ic('screen', 16), this.title, this.tabs, el('span.grow'),
      iconButton('full', 'Agrandir', () => this.size(this.mode === 'big' ? 'small' : 'big'), { class: 'view-size' }), iconButton('image', 'Plein écran', () => { if (this.video.requestFullscreen) this.video.requestFullscreen().catch(() => {}); else if (this.video.webkitEnterFullscreen) this.video.webkitEnterFullscreen(); }), iconButton('close', 'Réduire', () => { this.closed.add(this.id); this.pick(); })), el('div.view-wait', {}, 'L\'image arrive…'));
    root.append(this.root); this.closed = new Set(); this.mode = 'small'; this.id = null;
    this.video.addEventListener('click', () => { if (this.mode === 'small') this.size('big'); });
    bus.on('screens', () => this.pick()); bus.on('context', () => this.pick());
    bus.on('shares', () => { for (const id of this.closed) if (!S.shares.has(id)) this.closed.delete(id); });
    bus.on('share-new', (s) => { const p = person(s.socketId); if (p && p !== S.me && sees(S.me, p)) toast(p.pseudo + ' montre son écran.', { icon: 'screen' }); });
    bus.on('open-share', (id) => { this.closed.delete(id); this.id = id; this.pick(id); this.size('big'); });
    setInterval(() => this.pick(), 700);
  }
  size(m) { this.mode = m; this.root.classList.toggle('big', m === 'big'); document.body.classList.toggle('viewing', m === 'big' && !this.root.hidden); }
  pick(want) {
    if (!S.me || !game.world) return;
    const list = [...S.shares.values()].filter((s) => { const p = person(s.socketId); return p && !this.closed.has(s.socketId) && (p === S.me ? want === p.id || this.id === p.id && this.mode === 'big' : sees(S.me, p)); });
    let cur = list.find((s) => s.socketId === (want || this.id)) || list[0];
    if (!cur) { if (!this.root.hidden) { this.root.hidden = true; this.id = null; showVideo(this.video, null); this.size('small'); } return; }
    if (this.root.hidden) this.root.hidden = false;
    const key = cur.socketId + list.map((s) => s.socketId).join();
    if (this.key !== key) {
      this.key = key; this.title.textContent = cur.socketId === S.me.id ? 'Votre écran' : 'Écran de ' + cur.pseudo;
      fill(this.tabs, list.length > 1 ? list.map((s) => el('button', { class: s.socketId === cur.socketId ? 'on' : '', onclick: () => this.pick(s.socketId) }, person(s.socketId).pseudo)) : null);
    }
    this.id = cur.socketId; const st = streamOf(cur.socketId); showVideo(this.video, st); this.root.classList.toggle('waiting', !st || !this.video.videoWidth); document.body.classList.toggle('viewing', this.mode === 'big');
  }
}

/* ================= Inviter ================= */

export const roomLink = () => location.origin + '/r/' + S.roomId;
export function invite() {
  const url = roomLink(), text = 'Rejoignez-moi dans « ' + S.room.name + ' » : ' + url, pass = S.room.hasPassword;
  const link = el('input', { value: url, readOnly: true, onclick: (e) => e.target.select(), 'aria-label': 'Lien de la salle' }), qr = el('div.qr');
  const cp = button('Copier', { class: 'primary', autofocus: true, onclick: async () => { const ok = await copy(url); cp.querySelector('span').textContent = ok ? 'Copié' : 'Copiez-le à la main'; if (!ok) link.select(); setTimeout(() => { cp.querySelector('span').textContent = 'Copier'; }, 1800); } }, 'copy');
  modal({ title: 'Inviter du monde', body: [
    el('p.lead', {}, 'Un lien, un clic, ils sont là. Pas de compte, rien à installer.'), el('div.copy-row', {}, link, cp),
    el('div.row.wrap', {}, el('a.btn', { href: 'https://wa.me/?text=' + encodeURIComponent(text), target: '_blank', rel: 'noopener' }, ic('phone', 18), 'WhatsApp'), el('a.btn', { href: 'mailto:?subject=' + encodeURIComponent(S.room.name) + '&body=' + encodeURIComponent(text) }, ic('mail', 18), 'E-mail'), navigator.share ? button('Autre appli', { onclick: () => navigator.share({ title: S.room.name, text: 'Rejoignez-moi dans la salle', url }).catch(() => {}) }, 'share') : null),
    el('div.invite-more', {}, qr, el('div', {}, el('p', {}, 'À scanner depuis un téléphone, ou à dicter :'), el('strong.code', {}, S.room.inviteCode || ''), el('p.dim', {}, 'Ce code s\'entre sur la page d\'accueil.'), pass ? el('p.warn', {}, 'La salle a un mot de passe. Pensez à le donner aussi.') : null)),
  ] });
  try { window.QRCode.renderToElement(qr, url, { border: 1, dark: '#0c1629', light: '#ffffff' }); } catch (e) { qr.remove(); }
}
export { Environments };
