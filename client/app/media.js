// Micro, caméra, partage d'écran : obtenir, changer, mesurer, rendre.

import { S, bus, saveSettings } from './state.js';
import { local } from './util.js';
import { ios, android, inApp } from './device.js';

const AUDIO = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
export const media = { mic: null, cam: null, screen: null, micError: null, camError: null, level: 0, speaking: false };

let ctx = null, analyser = null, source = null, data = null, noise = 0.004, hold = 0;
export function audioContext() {
  if (!ctx) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return null; ctx = new A(); }
  if (ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {}); // « interrupted » sur iPhone, après un appel
  return ctx;
}

const reason = (e) => (inApp && e.name !== 'NotFoundError' && e.name !== 'NotReadableError' ? 'inapp' : e.name === 'NotAllowedError' || e.name === 'SecurityError' ? 'denied' : e.name === 'NotFoundError' || e.name === 'OverconstrainedError' ? 'missing' : e.name === 'NotReadableError' ? 'busy' : 'error');
const site = (what) => (ios ? 'Touchez l\'icône à gauche de l\'adresse, puis « Réglages du site web », et autorisez ' : android ? 'Touchez l\'icône à gauche de l\'adresse, puis « Autorisations », et activez ' : 'Cliquez sur le cadenas à gauche de l\'adresse du site, et autorisez ') + what;
export const EXPLAIN = {
  mic: { denied: 'Le micro est bloqué. ' + site('le micro') + '. Puis réessayez.', inapp: 'Vous êtes dans le navigateur d\'une autre application, qui n\'a pas droit au micro. Ouvrez la salle dans ' + (ios ? 'Safari' : 'Chrome') + '.', missing: 'Aucun micro détecté. Branchez-en un : il sera reconnu tout seul.', busy: 'Une autre application occupe le micro. Fermez-la puis réessayez.', error: 'Le micro ne répond pas.', insecure: 'Le micro ne fonctionne qu\'en HTTPS.' },
  cam: { denied: 'La caméra est bloquée. ' + site('la caméra') + '.', inapp: 'La caméra ne marche pas dans le navigateur d\'une autre application. Ouvrez la salle dans ' + (ios ? 'Safari' : 'Chrome') + '.', missing: 'Aucune caméra détectée.', busy: 'Une autre application occupe la caméra.', error: 'La caméra ne répond pas.', insecure: 'La caméra ne fonctionne qu\'en HTTPS.' },
};

const stop = (t) => { if (t) { t.onended = null; t.stop(); } };

export async function openMic(deviceId) {
  if (!navigator.mediaDevices) { media.micError = inApp ? 'inapp' : 'insecure'; bus.emit('media'); return false; }
  const id = deviceId || local.get('insuffle_mic');
  try {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: Object.assign({}, AUDIO, id ? { deviceId: { exact: id } } : {}) }); } catch (e) { if (!id || reason(e) === 'denied') throw e; stream = await navigator.mediaDevices.getUserMedia({ audio: AUDIO }); } // micro mémorisé débranché
    const track = stream.getAudioTracks()[0];
    stop(media.mic);
    media.mic = track; media.micError = null; media.had = true;
    track.enabled = !!media.wantMic;
    track.onended = () => { media.mic = null; bus.emit('tracks'); openMic(); };
    if (deviceId) local.set('insuffle_mic', deviceId);
    meter(track);
  } catch (e) { media.micError = reason(e); }
  bus.emit('tracks'); bus.emit('media');
  return !media.micError;
}

// Au retour d'un appel ou d'une autre application : le micro a pu être repris par le téléphone.
export function wakeMic() {
  if (!media.had) return; if (ctx) audioContext();
  if (!media.mic || media.mic.readyState === 'ended') { openMic(); return; }
  const t = media.mic; setTimeout(() => { if (media.mic === t && t.muted) openMic(); }, 1500);
}

function meter(track) {
  const c = audioContext(); if (!c) return;
  if (source) source.disconnect();
  // Copie de la piste : la mesure continue micro coupé (« votre micro est coupé »).
  const copy = track.clone(); copy.enabled = true;
  if (media._copy) media._copy.stop(); media._copy = copy;
  source = c.createMediaStreamSource(new MediaStream([copy]));
  analyser = c.createAnalyser(); analyser.fftSize = 1024; analyser.smoothingTimeConstant = 0.2;
  data = new Float32Array(analyser.fftSize);
  source.connect(analyser);
}
// Niveau de la voix, avec un seuil qui s'adapte au bruit de la pièce.
export function measure(dt) {
  if (!analyser || !media.mic) { media.level = 0; media.voice = media.speaking = false; return; }
  analyser.getFloatTimeDomainData(data);
  let s = 0; for (let i = 0; i < data.length; i++) s += data[i] * data[i];
  const rms = Math.sqrt(s / data.length);
  noise += (Math.min(rms, 0.03) - noise) * (rms < noise ? 0.3 : 0.004);
  const over = rms > Math.max(0.011, noise * 2.6);
  hold = over ? 0.38 : Math.max(0, hold - dt);
  media.level = Math.min(1, rms * 7); media.voice = hold > 0;
  const now = media.voice && media.mic.enabled;
  if (now !== media.speaking) { media.speaking = now; bus.emit('speaking', now); }
}
export function setMicOn(on) { media.wantMic = on; if (media.mic) media.mic.enabled = on; }

export async function openCam(deviceId) {
  if (!navigator.mediaDevices) { media.camError = inApp ? 'inapp' : 'insecure'; bus.emit('media'); return false; }
  const id = deviceId || local.get('insuffle_cam'), base = { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 } };
  try {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ video: Object.assign({}, base, id ? { deviceId: { exact: id } } : { facingMode: 'user' }) }); } catch (e) { if (!id || reason(e) === 'denied') throw e; stream = await navigator.mediaDevices.getUserMedia({ video: base }); }
    stop(media.cam);
    media.cam = stream.getVideoTracks()[0]; media.camError = null;
    media.cam.onended = () => { media.cam = null; bus.emit('tracks'); bus.emit('cam-ended'); };
    if (deviceId) local.set('insuffle_cam', deviceId);
  } catch (e) { media.camError = reason(e); }
  bus.emit('tracks'); bus.emit('media');
  return !media.camError;
}
export function closeCam() { stop(media.cam); media.cam = null; bus.emit('tracks'); bus.emit('media'); }

export const canShare = () => !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
export async function openScreen() {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15, max: 30 }, width: { max: 2560 }, height: { max: 1440 } }, audio: true });
  const v = stream.getVideoTracks()[0]; v.contentHint = 'detail';
  media.screen = v; media.screenAudio = stream.getAudioTracks()[0] || null;
  v.onended = () => { closeScreen(); bus.emit('screen-ended'); };
  bus.emit('tracks');
  return v;
}
export function closeScreen() { stop(media.screen); stop(media.screenAudio); media.screen = media.screenAudio = null; bus.emit('tracks'); }

export async function devices() {
  try { const l = await navigator.mediaDevices.enumerateDevices(); const by = (k) => l.filter((d) => d.kind === k && d.deviceId); return { mics: by('audioinput'), cams: by('videoinput'), outs: by('audiooutput') }; } catch (e) { return { mics: [], cams: [], outs: [] }; }
}
if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener('devicechange', () => { bus.emit('devices'); if (media.micError === 'missing') openMic(); });

export function closeAll() { stop(media.mic); stop(media.cam); closeScreen(); if (media._copy) media._copy.stop(); media.mic = media.cam = null; media.had = false; }
export { S, saveSettings };
