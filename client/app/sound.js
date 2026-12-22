// Petits sons de l'interface, synthétisés : aucun fichier à charger.

import { S, bus } from './state.js';
import { audioContext } from './media.js';

function tone(c, out, f, t, d, o) {
  const os = c.createOscillator(), g = c.createGain(); o = o || {};
  os.type = o.type || 'sine'; os.frequency.setValueAtTime(f, t); if (o.to) os.frequency.exponentialRampToValueAtTime(o.to, t + d);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(o.v || 0.2, t + (o.a || 0.008)); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
  os.connect(g).connect(out); os.start(t); os.stop(t + d + 0.02);
}
function noise(c, out, t, d, freq, v) {
  const n = Math.floor(c.sampleRate * d), b = c.createBuffer(1, n, c.sampleRate), a = b.getChannelData(0); for (let i = 0; i < n; i++) a[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
  const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = b; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8; g.gain.value = v; s.connect(f).connect(g).connect(out); s.start(t);
}
const FX = {
  join: (c, o, t) => { tone(c, o, 523, t, 0.16); tone(c, o, 784, t + 0.09, 0.24); },
  leave: (c, o, t) => { tone(c, o, 587, t, 0.14, { v: 0.12 }); tone(c, o, 392, t + 0.09, 0.22, { v: 0.12 }); },
  near: (c, o, t) => tone(c, o, 880, t, 0.22, { to: 1175, v: 0.12 }),
  chat: (c, o, t) => { tone(c, o, 988, t, 0.09, { v: 0.12 }); tone(c, o, 1319, t + 0.06, 0.12, { v: 0.12 }); },
  hand: (c, o, t) => { tone(c, o, 659, t, 0.12); tone(c, o, 880, t + 0.1, 0.12); tone(c, o, 1047, t + 0.2, 0.22); },
  pop: (c, o, t) => tone(c, o, 420, t, 0.09, { to: 900, v: 0.14 }),
  drop: (c, o, t) => { tone(c, o, 190, t, 0.12, { to: 90, v: 0.3 }); noise(c, o, t, 0.06, 900, 0.12); },
  micOn: (c, o, t) => tone(c, o, 520, t, 0.1, { to: 780, v: 0.12 }), micOff: (c, o, t) => tone(c, o, 620, t, 0.1, { to: 390, v: 0.12 }),
  warp: (c, o, t) => { tone(c, o, 240, t, 0.42, { to: 1200, v: 0.16 }); noise(c, o, t, 0.35, 2400, 0.08); },
  gong: (c, o, t) => { for (const [f, v, d] of [[196, 0.34, 3.4], [293, 0.2, 2.6], [392, 0.15, 2.2], [523, 0.08, 1.5]]) tone(c, o, f, t, d, { v, a: 0.004 }); },
  tick: (c, o, t) => tone(c, o, 1000, t, 0.05, { v: 0.1 }),
  clap: (c, o, t) => { for (let i = 0; i < 26; i++) noise(c, o, t + Math.random() * 1.4, 0.05, 1100 + Math.random() * 1400, 0.22); },
  win: (c, o, t) => [523, 659, 784, 1047].forEach((f, i) => tone(c, o, f, t + i * 0.09, 0.3, { type: 'triangle' })),
  step: (c, o, t) => noise(c, o, t, 0.045, 420 + Math.random() * 180, 0.05),
};
let bus2 = null, amb = null;
export function play(name) {
  if (!S.settings.sfx) return;
  const c = audioContext(); if (!c || !FX[name]) return;
  if (!bus2) { bus2 = c.createGain(); bus2.connect(c.destination); }
  bus2.gain.value = S.settings.sfx;
  FX[name](c, bus2, c.currentTime + 0.005);
}
// Ambiance : un souffle très léger, pour ne pas avoir l'impression d'un outil éteint.
export function ambient(on) {
  if (!on) { if (amb) { amb.gain.gain.linearRampToValueAtTime(0, amb.c.currentTime + 0.6); const a = amb; amb = null; setTimeout(() => a.src.stop(), 800); } return; }
  const c = audioContext(); if (!c || amb) return;
  const n = c.sampleRate * 4, b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0); let l = 0; for (let i = 0; i < n; i++) { l = l * 0.985 + (Math.random() * 2 - 1) * 0.015; d[i] = l * (0.8 + 0.2 * Math.sin(i / n * Math.PI * 2)); }
  const src = c.createBufferSource(), f = c.createBiquadFilter(), gain = c.createGain(); src.buffer = b; src.loop = true; f.type = 'lowpass'; f.frequency.value = 700; gain.gain.setValueAtTime(0, c.currentTime); gain.gain.linearRampToValueAtTime(0.55, c.currentTime + 2);
  src.connect(f).connect(gain).connect(c.destination); src.start(); amb = { c, src, gain };
}
bus.on('settings', (s) => ambient(s.ambient && !!S.me));
