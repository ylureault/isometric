// Point d'entrée de la salle : trouver la salle, passer par le hall, entrer.

import { S, bus } from './state.js';
import { local, el, $ } from './util.js';
import { supported } from './world/world.js';
import { game, mount, reenter, goTo, goToPerson, sees } from './game.js';
import { lobby } from './ui/lobby.js';
import { mountHud, moveKeys } from './ui/hud.js';
import { invite } from './ui/share.js';
import { toast } from './ui/kit.js';
import { media } from './media.js';
import { net, emit, ask } from './net.js';
import * as rtc from './rtc.js';
import { mountPhone } from './phone.js';
import { embedded } from './device.js';

const id = decodeURIComponent((location.pathname.match(/\/r\/([^/]+)/) || [])[1] || new URLSearchParams(location.search).get('room') || '');
const splash = $('#splash');
// Lien d'animation : la clé voyage après le #, que le navigateur n'envoie jamais au serveur.
// Elle est rangée ici, puis retirée de la barre d'adresse.
function keepHostKey() { const m = location.hash.match(/^#animateur=([0-9a-f]{16,64})$/i); if (!m || !id) return false; local.set('hostKey:' + id, m[1].toLowerCase()); return true; }
keepHostKey();
addEventListener('hashchange', () => { if (keepHostKey()) location.reload(); });

function stop(title, text, retry) {
  splash.classList.add('stop');
  splash.replaceChildren(el('h1', {}, title), el('p', {}, text), el('div.row', {}, embedded ? null : el('a.btn', { href: '/' }, 'Retour à l\'accueil'), retry ? el('button.btn.primary', { onclick: () => location.reload() }, 'Réessayer') : null));
}

async function find() {
  for (let i = 0; i < 4; i++) {
    try { const r = await fetch('/api/rooms/' + encodeURIComponent(id), { cache: 'no-store' }); if (r.status === 404) return { missing: true }; if (r.ok) return await r.json(); } catch (e) { /* réseau qui flanche : on insiste un peu */ }
    await new Promise((r) => setTimeout(r, 500 + i * 900));
  }
  return null;
}

async function start() {
  window.INSUFFLE.booted = true; // le garde-fou de la page peut se taire
  if (!id) { location.replace('/'); return; }
  if (!supported()) { stop('Ce navigateur ne peut pas afficher la salle', 'La 3D (WebGL 2) y est absente ou désactivée. Essayez avec une version récente de Chrome, Edge, Firefox ou Safari.'); return; }
  const info = await find();
  if (!info) { stop('Le serveur ne répond pas', 'Vérifiez votre connexion, puis réessayez.', true); return; }
  if (info.missing) { stop('Cette salle n\'existe pas', 'Le lien est peut-être incomplet. Demandez à la personne qui vous a invité de vous le renvoyer.'); return; }
  document.title = info.name + ' · Insuffle';
  history.replaceState(null, '', '/r/' + encodeURIComponent(id));

  mount($('#world'), $('#tags'));
  splash.classList.add('out'); setTimeout(() => splash.remove(), 500);
  await lobby(id, info);

  const hud = mountHud();
  bus.emit('joined'); bus.emit('context', game.context);
  bus.on('rejoined', reenter);
  mountPhone();
  remember();
  bus.on('room', remember);
  const first = !local.get('insuffle_vu'); local.set('insuffle_vu', '1');
  const mobile = matchMedia('(pointer: coarse)').matches;
  if (sessionStorage.getItem('insuffle_nouvelle') === id) { sessionStorage.removeItem('insuffle_nouvelle'); setTimeout(invite, 1500); } else if (first) setTimeout(() => toast(mobile ? 'Touchez le sol pour marcher. Approchez-vous de quelqu\'un pour lui parler.' : 'Cliquez au sol pour marcher, ou ' + moveKeys() + '. Approchez-vous de quelqu\'un pour lui parler.', { icon: 'walk', time: 9000 }), 1400);
  if (S.me.hand) S.me.hand = false;
  if (S.staleKey) toast('Ce lien d\'animation a été changé. Demandez le nouveau à la personne qui tient la salle.', { icon: 'crown', time: 9000 });
  // Pour les tests et le dépannage.
  window.INSUFFLE.app = { S, game, rtc, media, net, hud, bus, goTo, goToPerson, sees, emit, ask };
}

function remember() {
  const l = local.json('insuffle_recent', []).filter((r) => r && r.id !== id); l.unshift({ id, name: S.room.name, at: Date.now() }); local.put('insuffle_recent', l.slice(0, 12));
}

start().catch((e) => { console.error(e); if (splash.isConnected) stop('La salle ne s\'ouvre pas', 'Une erreur est survenue. Rechargez la page. Si ça persiste, essayez un autre navigateur.', true); });
