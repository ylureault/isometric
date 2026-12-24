// Voix, caméras et écrans entre participants (WebRTC, de pair à pair).
//
// Chaque liaison possède dès le départ quatre canaux fixes : micro, caméra,
// écran, son de l'écran. Changer ce qui passe dedans se fait avec replaceTrack,
// sans renégocier : c'est ce qui rend l'ensemble stable.
// Une piste n'est réellement envoyée qu'à ceux qui ont le droit de l'entendre :
// derrière la porte d'une salle fermée, rien ne sort.

import { S, bus } from './state.js';
import { emit, net } from './net.js';
import { media, audioContext } from './media.js';
import { uid, local } from './util.js';
import { phone } from './device.js';

const KINDS = ['mic', 'cam', 'screen', 'screenAudio'];
const TYPE = { mic: 'audio', cam: 'video', screen: 'video', screenAudio: 'audio' };
const peers = new Map();
let ice = { at: 0, servers: [{ urls: 'stun:stun.l.google.com:19302' }] };

async function iceServers() {
  if (Date.now() - ice.at > 6 * 3600e3) {
    try { const r = await (await fetch('/api/ice')).json(); ice = { at: Date.now(), servers: r.iceServers }; } catch (e) { /* on garde le STUN public */ }
  }
  return ice.servers;
}

/* ---- Voix placées dans l'espace ---- */
// Chaque voix passe par un réglage gauche-droite. Mais le son traité ainsi
// n'est pas toujours vu par l'anti-écho du navigateur : par défaut, on ne le
// fait que là où c'est sûr. La personne peut choisir dans ses réglages.
const ua = navigator.userAgent;
const safe = !phone && (navigator.userAgentData ? navigator.userAgentData.brands.some((b) => b.brand === 'Google Chrome') : /Firefox\//.test(ua) || (/Safari\//.test(ua) && !/Chrom/.test(ua)));
let sink = local.get('insuffle_out') || '', ctx = null, deaf = false;
export const spatial = () => (S.settings.spatial === null || S.settings.spatial === undefined ? safe : !!S.settings.spatial);
function room() { // le contexte audio, s'il peut vraiment servir maintenant
  if (!spatial() || deaf) return null;
  if (!ctx) { try { ctx = audioContext(); ctx.addEventListener('statechange', rewire); if (sink && ctx.setSinkId) ctx.setSinkId(sink).catch(() => {}); } catch (e) { return null; } }
  if (ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {});
  return ctx.state === 'running' && ctx.createStereoPanner && (!sink || ctx.setSinkId) ? ctx : null;
}
const listen = {};
function rewire() { for (const p of peers.values()) p.wire(); }
bus.on('settings', () => { if (!spatial()) deaf = false; for (const p of peers.values()) if (!!p.node !== !!room()) p.wire(); });

class Peer {
  constructor(id) {
    this.id = id; this.first = net.id < id; // un seul des deux appelle : jamais de collision
    this.route = { mic: false, cam: false, screen: false, screenAudio: false };
    this.now = {}; this.queue = []; this.tries = 0; this.state = 'new'; this.since = performance.now();
    this.audio = new Audio(); this.audio.autoplay = true; this.audio.playsInline = true;
    this.audio2 = new Audio(); this.audio2.autoplay = true; this.audio2.playsInline = true; this.vol = 0; this.pan = 0; this.node = null;
    if (sink) for (const a of [this.audio, this.audio2]) if (a.setSinkId) a.setSinkId(sink).catch(() => {});
    this.streams = {};
    this.chain = Promise.resolve();
    if (this.first) this.run(() => this.call()); else emit('rtc-signal', { to: id, data: { want: 1 } });
  }
  // Toutes les étapes à la queue leu leu : pas d'état intermédiaire incohérent.
  run(f) { this.chain = this.chain.then(() => (this.closed ? null : f())).catch((e) => console.warn('[voix]', this.id, e.name, e.message)); return this.chain; }
  send(data) { emit('rtc-signal', { to: this.id, data: Object.assign({ s: this.sid }, data) }); }

  async create() {
    if (this.pc) { this.pc.onconnectionstatechange = this.pc.onicecandidate = null; this.pc.close(); }
    this.now = {}; this.tx = null; this.queue = [];
    const pc = this.pc = new RTCPeerConnection({ iceServers: await iceServers(), bundlePolicy: 'max-bundle', iceCandidatePoolSize: 1 });
    pc.onicecandidate = (e) => { if (e.candidate) this.send({ c: e.candidate.toJSON() }); };
    pc.onconnectionstatechange = () => this.changed();
    return pc;
  }
  set(state) { if (this.state !== state) { this.state = state; this.since = performance.now(); const p = S.people.get(this.id); if (p) { p.link = state; bus.emit('link', p); } } }
  changed() {
    const st = this.pc.connectionState;
    clearTimeout(this.timer);
    if (st === 'connected') { this.tries = 0; this.set('on'); this.tune(); } else if (st === 'connecting') this.set(this.tries ? 'retry' : 'connecting');
    else if (st === 'failed' || st === 'disconnected') this.timer = setTimeout(() => this.revive(), st === 'failed' ? 300 : 3500);
  }
  revive() {
    if (this.closed || this.pc.connectionState === 'connected') return;
    this.tries++;
    this.set(this.tries > 3 ? 'failed' : 'retry');
    const again = Math.min(20000, 2500 * this.tries);
    this.timer = setTimeout(() => this.revive(), again + 4000);
    if (this.first) this.run(() => (this.tries % 3 === 0 ? this.call() : this.restart())); else this.send({ restart: 1 });
  }
  async call() {
    this.sid = uid('s');
    const pc = await this.create();
    this.tx = {}; for (const k of KINDS) this.tx[k] = pc.addTransceiver(TYPE[k], { direction: 'sendrecv' });
    this.receive();
    await pc.setLocalDescription(await pc.createOffer());
    this.set('connecting');
    this.send({ d: pc.localDescription.toJSON() });
  }
  async restart() { if (!this.pc || this.pc.signalingState !== 'stable') return this.call(); await this.pc.setLocalDescription(await this.pc.createOffer({ iceRestart: true })); this.send({ d: this.pc.localDescription.toJSON() }); }

  async signal(m) {
    if (m.want || m.restart) { if (this.first && m.restart) await this.restart(); else if (this.first && this.pc && this.state !== 'on' && performance.now() - this.since > 4000) await this.call(); return; }
    if (m.d && m.d.type === 'offer') {
      if (this.first) return;
      if (m.s !== this.sid) { this.sid = m.s; await this.create(); this.set('connecting'); }
      await this.pc.setRemoteDescription(m.d);
      const t = this.pc.getTransceivers(); this.tx = {};
      KINDS.forEach((k, i) => { this.tx[k] = t[i]; t[i].direction = 'sendrecv'; });
      this.receive();
      await this.apply();
      await this.pc.setLocalDescription(await this.pc.createAnswer());
      this.send({ d: this.pc.localDescription.toJSON() });
      await this.drain();
    } else if (m.s !== this.sid || !this.pc) return; // message d'une liaison abandonnée
    else if (m.d) { if (this.pc.signalingState === 'have-local-offer') { await this.pc.setRemoteDescription(m.d); await this.drain(); await this.apply(); } } else if (m.c) { if (this.pc.remoteDescription) await this.pc.addIceCandidate(m.c).catch(() => {}); else this.queue.push(m.c); }
  }
  async drain() { for (const c of this.queue.splice(0)) await this.pc.addIceCandidate(c).catch(() => {}); }

  receive() {
    for (const k of KINDS) {
      const track = this.tx[k].receiver.track;
      this.streams[k] = new MediaStream([track]);
      if (TYPE[k] === 'video') track.onmute = track.onunmute = () => bus.emit('video', this.id, k);
    }
    this.audio.srcObject = this.streams.mic; this.audio2.srcObject = this.streams.screenAudio;
    play(this.audio); play(this.audio2); this.wire();
    bus.emit('video', this.id, 'cam'); bus.emit('video', this.id, 'screen');
  }
  // La voix passe soit par la balise audio, soit par le réglage gauche-droite.
  // La balise reste branchée, muette : sans elle, Chrome ne livre pas le son.
  wire() {
    if (this.node) { this.node.src.disconnect(); this.node.gain.disconnect(); this.node.pan.disconnect(); this.node.ear.disconnect(); this.node = null; }
    const c = !this.closed && this.streams.mic ? room() : null;
    if (c) { try { const src = c.createMediaStreamSource(this.streams.mic), gain = c.createGain(), pan = c.createStereoPanner(), ear = c.createAnalyser(); ear.fftSize = 256; src.connect(ear); gain.gain.value = this.vol; pan.pan.value = this.pan; src.connect(gain).connect(pan).connect(c.destination); this.node = { src, gain, pan, ear, mute: 0 }; } catch (e) { this.node = null; } }
    this.voice(this.vol, this.pan);
  }
  voice(vol, pan) {
    const n = this.node, a = this.audio;
    if (n) { const t = ctx.currentTime; if (Math.abs(vol - this.vol) > 0.004) n.gain.gain.setTargetAtTime(vol, t, 0.05); if (Math.abs(pan - this.pan) > 0.01) n.pan.pan.setTargetAtTime(pan, t, 0.09); a.muted = true; } else { if (Math.abs(a.volume - vol) > 0.01) a.volume = vol; a.muted = vol < 0.01; }
    this.vol = vol; this.pan = pan; if (n && vol > 0.01) this.listen(n);
  }
  // Garde-fou : si la personne parle mais que rien ne traverse le réglage, ce
  // navigateur ne sait pas faire. On revient au son simple, pour tout le monde.
  listen(n) {
    if (level(this.id) < 0.03) return; const d = listen.data || (listen.data = new Float32Array(256)); n.ear.getFloatTimeDomainData(d);
    if (d.some((v) => v !== 0)) n.mute = 0; else if (++n.mute > 20) { deaf = true; console.warn('[voix] réglage gauche-droite indisponible, retour au son simple'); rewire(); }
  }
  // Branche ou débranche les pistes selon qui a le droit de les recevoir.
  async apply() {
    if (!this.tx) return;
    for (const k of KINDS) {
      const want = this.route[k] ? media[k] : null;
      if (this.now[k] === want) continue;
      this.now[k] = want;
      try { await this.tx[k].sender.replaceTrack(want); } catch (e) { this.now[k] = undefined; }
    }
    this.tune();
  }
  async tune() { // débit partagé entre tous ceux qui reçoivent
    if (!this.tx || !this.pc || this.pc.connectionState !== 'connected') return;
    const n = Math.max(1, [...peers.values()].filter((p) => p.route.screen && media.screen).length), cams = Math.max(1, [...peers.values()].filter((p) => p.route.cam && media.cam).length);
    for (const [k, max] of [['cam', Math.max(120e3, Math.min(650e3, 2.2e6 / cams))], ['screen', Math.max(500e3, Math.min(3.2e6, 9e6 / n))]]) {
      const s = this.tx[k].sender; if (!s.track || s._max === max) continue;
      try { const p = s.getParameters(); if (p.encodings && p.encodings[0]) { p.encodings[0].maxBitrate = max; if (k === 'screen') p.degradationPreference = 'maintain-resolution'; await s.setParameters(p); s._max = max; } } catch (e) { /* facultatif */ }
    }
  }
  close(tell) { this.closed = true; clearTimeout(this.timer); if (tell) this.send({ bye: 1 }); if (this.pc) { this.pc.onconnectionstatechange = null; this.pc.close(); } this.wire(); this.audio.srcObject = this.audio2.srcObject = null; }
}

/* ---- Lecture audio ---- */
let blocked = false;
function play(a) { const p = a.play(); if (p) p.catch((e) => { if (e.name === 'NotAllowedError' && !blocked) { blocked = true; bus.emit('audio-blocked'); } }); }
export function unblock() { blocked = false; if (spatial()) room(); for (const p of peers.values()) { play(p.audio); play(p.audio2); } }
// Au retour sur la page : le son repart, et une liaison tombée est refaite sans attendre.
export function wake() { unblock(); for (const p of peers.values()) if (p.pc && ['disconnected', 'failed'].includes(p.pc.connectionState)) { clearTimeout(p.timer); p.tries = 0; p.revive(); } }
// Une balise audio mise en pause par le téléphone repart au premier geste.
export function unlock() { for (const p of peers.values()) for (const a of [p.audio, p.audio2]) if (a.paused && a.srcObject) play(a); }
export function setOutput(id) { sink = id || ''; if (ctx && ctx.setSinkId) ctx.setSinkId(sink).catch(() => {}); rewire(); for (const p of peers.values()) for (const a of [p.audio, p.audio2]) if (a.setSinkId) a.setSinkId(id || '').catch(() => {}); }

/* ---- Interface ---- */
bus.on('signal', (from, m) => {
  if (!m || !S.people.has(from)) return;
  let p = peers.get(from);
  if (m.bye) { if (p) { p.close(); peers.delete(from); bus.emit('video', from, 'cam'); } return; }
  if (!p) { p = new Peer(from); peers.set(from, p); if (m.want) return; }
  p.run(() => p.signal(m));
});
bus.on('person-left', (p) => drop(p.id));
bus.on('offline', () => { for (const id of [...peers.keys()]) drop(id); });
bus.on('tracks', () => { for (const p of peers.values()) p.run(() => p.apply()); });
function drop(id, tell) { const p = peers.get(id); if (p) { p.close(tell); peers.delete(id); bus.emit('video', id, 'cam'); } }

// wanted : Map id → { mic, cam, screen, volume, pan }. Appelé plusieurs fois par seconde.
export function sync(wanted) {
  for (const [id, w] of wanted) {
    let p = peers.get(id);
    if (!p) { if (!w.connect) continue; p = new Peer(id); peers.set(id, p); }
    p.idle = w.connect ? 0 : (p.idle || performance.now());
    if (p.idle && performance.now() - p.idle > 12000) { drop(id, true); continue; } // on ne raccroche pas au premier pas de côté
    let dirty = false;
    for (const k of KINDS) { const v = !!w[k === 'screenAudio' ? 'screen' : k]; if (p.route[k] !== v) { p.route[k] = v; dirty = true; } }
    if (dirty) p.run(() => p.apply());
    const vol = Math.max(0, Math.min(1, w.volume || 0)), v2 = Math.max(0, Math.min(1, w.screenVolume || 0));
    p.voice(vol, w.pan || 0);
    if (Math.abs(p.audio2.volume - v2) > 0.01) p.audio2.volume = v2; p.audio2.muted = v2 < 0.01;
  }
}
export function level(id) {
  const p = peers.get(id); if (!p || !p.tx || p.state !== 'on' || p.vol < 0.01) return 0;
  const r = p.tx.mic.receiver, s = r.getSynchronizationSources ? r.getSynchronizationSources()[0] : null;
  return s && performance.timeOrigin + performance.now() - s.timestamp < 400 || (s && performance.now() - s.timestamp < 400) ? s.audioLevel || 0 : 0;
}
// Flux vidéo affichable, ou null
export function video(id, kind) { const p = peers.get(id); if (!p || !p.tx) return null; const t = p.tx[kind].receiver.track; return t && !t.muted && t.readyState === 'live' ? p.streams[kind] : null; }
export const link = (id) => { const p = peers.get(id); return p ? { state: p.state, for: performance.now() - p.since } : { state: 'none', for: 0 }; };
export const debug = () => [...peers.values()].map((p) => ({ id: p.id, state: p.state, route: Object.assign({}, p.route), sending: Object.keys(p.now).filter((k) => p.now[k]), volume: p.vol < 0.01 ? 0 : p.vol, spatial: !!p.node, pan: p.pan, pc: p.pc && p.pc.connectionState }));
export const nodes = (id) => { const p = peers.get(id); return p && p.node && Object.assign({ ctx }, p.node); };
export async function stats(id) { const p = peers.get(id); if (!p || !p.pc) return null; const out = {}; (await p.pc.getStats()).forEach((r) => { if (r.type === 'inbound-rtp') out[r.mid] = { bytes: r.bytesReceived, frames: r.framesDecoded }; }); return out; }
