// Voix, caméras et écrans entre participants (WebRTC, de pair à pair).
//
// Chaque liaison possède dès le départ quatre canaux fixes : micro, caméra,
// écran, son de l'écran. Changer ce qui passe dedans se fait avec replaceTrack,
// sans renégocier : c'est ce qui rend l'ensemble stable.
// Une piste n'est réellement envoyée qu'à ceux qui ont le droit de l'entendre :
// derrière la porte d'une salle fermée, rien ne sort.

import { S, bus } from './state.js';
import { emit, net } from './net.js';
import { media } from './media.js';
import { uid } from './util.js';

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

class Peer {
  constructor(id) {
    this.id = id; this.first = net.id < id; // un seul des deux appelle : jamais de collision
    this.route = { mic: false, cam: false, screen: false, screenAudio: false };
    this.now = {}; this.queue = []; this.tries = 0; this.state = 'new'; this.since = performance.now();
    this.audio = new Audio(); this.audio.autoplay = true; this.audio.playsInline = true;
    this.audio2 = new Audio(); this.audio2.autoplay = true; this.audio2.playsInline = true;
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
    play(this.audio); play(this.audio2);
    bus.emit('video', this.id, 'cam'); bus.emit('video', this.id, 'screen');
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
  close(tell) { this.closed = true; clearTimeout(this.timer); if (tell) this.send({ bye: 1 }); if (this.pc) { this.pc.onconnectionstatechange = null; this.pc.close(); } this.audio.srcObject = this.audio2.srcObject = null; }
}

/* ---- Lecture audio ---- */
let blocked = false;
function play(a) { const p = a.play(); if (p) p.catch((e) => { if (e.name === 'NotAllowedError' && !blocked) { blocked = true; bus.emit('audio-blocked'); } }); }
export function unblock() { blocked = false; for (const p of peers.values()) { play(p.audio); play(p.audio2); } }
export function setOutput(id) { for (const p of peers.values()) for (const a of [p.audio, p.audio2]) if (a.setSinkId) a.setSinkId(id || '').catch(() => {}); }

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

// wanted : Map id → { mic, cam, screen, volume }. Appelé plusieurs fois par seconde.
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
    if (Math.abs(p.audio.volume - vol) > 0.01) p.audio.volume = vol; p.audio.muted = vol < 0.01;
    if (Math.abs(p.audio2.volume - v2) > 0.01) p.audio2.volume = v2; p.audio2.muted = v2 < 0.01;
  }
}
export function level(id) {
  const p = peers.get(id); if (!p || !p.tx || p.state !== 'on' || p.audio.muted) return 0;
  const r = p.tx.mic.receiver, s = r.getSynchronizationSources ? r.getSynchronizationSources()[0] : null;
  return s && performance.timeOrigin + performance.now() - s.timestamp < 400 || (s && performance.now() - s.timestamp < 400) ? s.audioLevel || 0 : 0;
}
// Flux vidéo affichable, ou null
export function video(id, kind) { const p = peers.get(id); if (!p || !p.tx) return null; const t = p.tx[kind].receiver.track; return t && !t.muted && t.readyState === 'live' ? p.streams[kind] : null; }
export const link = (id) => { const p = peers.get(id); return p ? { state: p.state, for: performance.now() - p.since } : { state: 'none', for: 0 }; };
export const debug = () => [...peers.values()].map((p) => ({ id: p.id, state: p.state, route: Object.assign({}, p.route), sending: Object.keys(p.now).filter((k) => p.now[k]), volume: p.audio.muted ? 0 : p.audio.volume, pc: p.pc && p.pc.connectionState }));
export async function stats(id) { const p = peers.get(id); if (!p || !p.pc) return null; const out = {}; (await p.pc.getStats()).forEach((r) => { if (r.type === 'inbound-rtp') out[r.mid] = { bytes: r.bytesReceived, frames: r.framesDecoded }; }); return out; }
