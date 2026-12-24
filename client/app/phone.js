// Un téléphone coupe tout dès que l'écran s'éteint ou qu'on change d'application :
// le son, le micro, parfois la liaison et même la 3D. Ici, l'écran reste allumé tant
// qu'on est dans la salle, et tout repart au retour.

import { S, bus } from './state.js';
import * as net from './net.js';
import * as rtc from './rtc.js';
import { wakeMic } from './media.js';
import { game } from './game.js';
import { phone } from './device.js';
import { toast } from './ui/kit.js';

let lock = null, left = 0;
const shown = () => document.visibilityState === 'visible';
async function hold() {
  if (!phone || !navigator.wakeLock || !shown() || (lock && !lock.released)) return;
  try { lock = await navigator.wakeLock.request('screen'); } catch (e) { /* batterie faible : le téléphone refuse, tant pis */ }
}
export function wake() {
  hold(); net.wake(); rtc.wake(); wakeMic();
  setTimeout(() => { if (shown() && game.world.renderer.getContext().isContextLost()) toast('Votre téléphone a fermé la 3D pour économiser la mémoire.', { kind: 'bad', time: 0, action: { label: 'Recharger', run: () => location.reload() } }); }, 4000);
}
export function mountPhone() {
  hold();
  document.addEventListener('visibilitychange', () => { if (!shown()) { left = performance.now(); return; } if (S.me && performance.now() - left > 700) wake(); else hold(); });
  addEventListener('pageshow', (e) => { if (e.persisted && S.me) wake(); });
  addEventListener('online', () => { if (S.me) { net.wake(); rtc.wake(); } });
  // Certains téléphones n'accordent l'écran allumé, ou le son, qu'après un geste.
  addEventListener('pointerup', () => { hold(); if (phone) rtc.unlock(); }, { passive: true });
  bus.on('rejoined', hold);
}
