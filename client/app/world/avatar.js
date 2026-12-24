// Personnage 3D articulé. Un seul maillage à os rigides : un personnage = un
// appel de rendu, donc une salle pleine reste fluide.

import * as THREE from '../../vendor/three/three.module.min.js';
import { Build } from './geo.js';
import { DEFAULT_LOOK, hash } from './palette.js';
import { solid } from './materials.js';
import { clamp, damp, dampAngle, angleDiff, lerp } from '../util.js';

const B = { hips: 0, torso: 1, head: 2, eyes: 3, mouth: 4, armL: 5, foreL: 6, armR: 7, foreR: 8, legL: 9, shinL: 10, legR: 11, shinR: 12, smile: 13 };
// Position de repos de chaque articulation (repère du modèle) et parent.
const JOINTS = [
  ['hips', null, 0, 0.6, 0], ['torso', 'hips', 0, 0.62, 0], ['head', 'torso', 0, 1.1, 0], ['eyes', 'head', 0, 1.325, 0.17], ['mouth', 'head', 0, 1.235, 0.185],
  ['armL', 'torso', 0.2, 0.995, 0], ['foreL', 'armL', 0.239, 0.815, 0], ['armR', 'torso', -0.2, 0.995, 0], ['foreR', 'armR', -0.239, 0.815, 0],
  ['legL', 'hips', 0.092, 0.6, 0], ['shinL', 'legL', 0.096, 0.335, 0], ['legR', 'hips', -0.092, 0.6, 0], ['shinR', 'legR', -0.096, 0.335, 0], ['smile', 'head', 0, 1.235, 0.185],
];
export const HEIGHT = 1.58;

function dark(hex, k) { return '#' + new THREE.Color(hex).multiplyScalar(k).getHexString(); }
const ease = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const CLOTH = [0.88, 0], DENIM = [0.8, 0], SKIN = [0.55, 0], HAIR = [0.46, 0], SHOE = [0.42, 0], RUBBER = [0.6, 0];

function sculpt(look) {
  const c = Object.assign({}, DEFAULT_LOOK.colors, look.colors), b = new Build({ ao: 0.13, aoHeight: 0.9 });
  const skin = c.skin, shirt = c.shirt, shirtD = dark(shirt, 0.8), pants = c.pants, shoes = c.shoes, hair = c.hair;

  b.bone = B.hips;
  b.loft([[0.532, 0.03, 0.03], [0.55, 0.1, 0.072], [0.59, 0.15, 0.1], [0.64, 0.156, 0.107], [0.7, 0.13, 0.09]], 0, 0, 0, pants, { n: 2.4, m: DENIM });

  // Un sweat à capuche : épaules rondes, taille douce, bord-côte.
  b.bone = B.torso;
  b.loft([[0.632, 0.15, 0.1], [0.65, 0.17, 0.118], [0.74, 0.176, 0.124], [0.86, 0.18, 0.123], [0.95, 0.186, 0.116], [1.0, 0.178, 0.106], [1.045, 0.126, 0.088], [1.08, 0.07, 0.066]], 0, 0, 0, shirt, { n: 2.35, seg: 28, m: CLOTH });
  b.loft([[0.618, 0.158, 0.106], [0.626, 0.174, 0.121], [0.65, 0.178, 0.126], [0.672, 0.175, 0.123], [0.68, 0.16, 0.11]], 0, 0, 0, shirtD, { n: 2.35, seg: 28, sub: 2, m: CLOTH });
  b.loft([[0.7, 0.06, 0.012, 0, 0.001], [0.712, 0.088, 0.016, 0, 0], [0.77, 0.082, 0.016, 0, 0.001], [0.805, 0.058, 0.014, 0, 0], [0.812, 0.04, 0.008, 0, -0.002]], 0, 0, 0.119, shirtD, { n: 3, sub: 2, m: CLOTH });
  b.torus(0.083, 0.032, 0, 1.066, -0.004, shirtD, { rx: Math.PI / 2 - 0.16, sy: 1.02, m: CLOTH });
  b.loft([[-0.075, 0.03, 0.02, 0, 0.02], [-0.05, 0.085, 0.045, 0, 0.004], [0.0, 0.112, 0.052], [0.045, 0.1, 0.046, 0, 0.012], [0.07, 0.05, 0.03, 0, 0.03]], 0, 1.03, -0.115, shirt, { m: CLOTH });
  for (const s of [-1, 1]) { b.capsule(0.0065, 0.085, s * 0.036, 0.957, 0.119, '#f7f4ec', { rx: -0.1, rz: s * 0.05, flat: true }); b.ball(0.009, s * 0.038, 0.908, 0.124, '#f7f4ec', { seg: 8, flat: true }); }
  b.cyl(0.06, 0.066, 0.1, 0, 1.045, 0, dark(skin, 0.93), { seg: 16, m: SKIN });

  for (const [s, arm, fore] of [[1, B.armL, B.foreL], [-1, B.armR, B.foreR]]) {
    b.bone = arm;
    b.loft([[0.655, 0.049, 0.049, s * 0.246, 0.004], [0.7, 0.053, 0.053, s * 0.245, 0.003], [0.76, 0.055, 0.056, s * 0.243], [0.82, 0.057, 0.058, s * 0.238], [0.9, 0.06, 0.062, s * 0.225], [0.965, 0.064, 0.066, s * 0.204], [1.008, 0.056, 0.06, s * 0.18], [1.034, 0.03, 0.036, s * 0.155]], 0, 0, 0, shirt, { m: CLOTH, skin: (x, y) => [fore, ease(0.755, 0.875, y)] });
    b.bone = fore;
    b.loft([[0.648, 0.044, 0.044], [0.654, 0.054, 0.054], [0.675, 0.056, 0.056], [0.694, 0.053, 0.053]], s * 0.246, 0, 0.004, shirtD, { sub: 2, seg: 18, m: CLOTH });
    b.loft([[0.552, 0.012, 0.022, 0, 0.012], [0.565, 0.026, 0.04, 0, 0.01], [0.6, 0.034, 0.05, 0, 0.006], [0.635, 0.032, 0.041], [0.665, 0.03, 0.034]], s * 0.247, 0, 0.004, skin, { seg: 16, m: SKIN });
    b.capsule(0.0145, 0.03, s * 0.232, 0.618, 0.05, skin, { rx: 0.5, rz: s * 0.25, m: SKIN });
  }
  for (const [s, leg, shin] of [[1, B.legL, B.shinL], [-1, B.legR, B.shinR]]) {
    b.bone = leg;
    b.loft([[0.085, 0.066, 0.068, s * 0.092, -0.008], [0.16, 0.063, 0.066, s * 0.092, -0.004], [0.26, 0.066, 0.07, s * 0.092], [0.34, 0.07, 0.074, s * 0.091], [0.45, 0.077, 0.084, s * 0.088], [0.55, 0.081, 0.094, s * 0.08], [0.61, 0.07, 0.084, s * 0.076], [0.64, 0.03, 0.04, s * 0.076]], 0, 0, 0, pants, { m: DENIM, skin: (x, y) => [shin, ease(0.27, 0.4, y)] });
    b.bone = shin;
    b.loft([[0.078, 0.06, 0.062], [0.082, 0.07, 0.072], [0.105, 0.071, 0.073], [0.112, 0.065, 0.067]], s * 0.092, 0, -0.008, dark(pants, 0.82), { sub: 2, seg: 18, m: DENIM });
    b.loft([[0, 0.05, 0.104], [0.006, 0.06, 0.117], [0.026, 0.061, 0.118], [0.032, 0.054, 0.11]], s * 0.093, 0, 0.032, '#f7f4ee', { n: 2.5, sub: 2, m: RUBBER });
    b.loft([[0.026, 0.055, 0.11, 0, 0.03], [0.05, 0.057, 0.108, 0, 0.028], [0.074, 0.052, 0.088, 0, 0.014], [0.095, 0.047, 0.06, 0, -0.006], [0.12, 0.042, 0.048, 0, -0.012]], s * 0.093, 0, 0, shoes, { n: 2.3, sub: 3, m: SHOE });
    for (const k of [0, 1]) b.capsule(0.006, 0.045, s * 0.093, 0.083 - k * 0.012, 0.066 + k * 0.026, '#f7f4ee', { rz: Math.PI / 2, flat: true });
  }

  b.bone = B.head;
  b.ball(0.2, 0, 1.31, 0, skin, { sy: 1.06, sz: 0.96, seg: 30, m: SKIN });
  for (const s of [-1, 1]) { b.ball(0.043, s * 0.197, 1.298, -0.008, skin, { sx: 0.52, seg: 12, m: SKIN }); b.ball(0.024, s * 0.213, 1.298, 0.004, dark(skin, 0.84), { sx: 0.4, seg: 8, m: SKIN }); }
  b.ball(0.023, 0, 1.284, 0.193, dark(skin, 0.95), { seg: 12, sy: 0.88, m: SKIN });
  const blush = '#' + new THREE.Color(skin).lerp(new THREE.Color('#ff7f7a'), 0.3).getHexString(), brow = look.hairStyle === 'chauve' ? dark(hair, 0.9) : dark(hair, 0.72);
  for (const s of [-1, 1]) {
    b.ball(0.034, s * 0.112, 1.248, 0.146, blush, { sx: 1, sy: 0.66, sz: 0.3, seg: 12, ry: s * 0.62, flat: true, m: SKIN });
    b.capsule(0.0085, 0.042, s * 0.072, 1.391, 0.173, brow, { rz: Math.PI / 2 - s * 0.1, ry: s * 0.36, flat: true, m: HAIR });
  }
  b.bone = B.eyes;
  for (const s of [-1, 1]) { b.ball(0.0265, s * 0.072, 1.325, 0.175, '#1b1e2a', { sx: 0.84, sy: 1.28, sz: 0.42, seg: 14, ry: s * 0.33, flat: true, m: [0.12, 0] }); b.ball(0.0085, s * 0.072 + 0.009, 1.342, 0.1885, '#ffffff', { seg: 8, sz: 0.5, flat: true }); b.ball(0.0045, s * 0.072 - 0.008, 1.312, 0.189, '#cfd8ff', { seg: 6, sz: 0.5, flat: true }); }
  b.bone = B.mouth; b.ball(0.032, 0, 1.232, 0.176, '#7c2f36', { sx: 1.1, sy: 0.75, sz: 0.4, seg: 14, flat: true });
  b.bone = B.smile; b.torus(0.04, 0.0068, 0, 1.254, 0.18, dark(new THREE.Color(skin).lerp(new THREE.Color('#8a2f3a'), 0.62), 0.86), { arc: Math.PI * 0.66, rz: Math.PI * 1.17, rx: 0.12, flat: true });

  b.bone = B.head;
  hairOf(b, look.hairStyle || 'court', hair, look.accessory);
  accessoryOf(b, look.accessory, c);
  return b.geometry(true);
}

/* ---------- Coiffures ----------
   Une calotte posée sur le crâne : f(az, el) donne l'épaisseur en chaque point.
   az = 0 devant, ±π derrière ; el = hauteur. Sous zéro, la mèche rentre dans la tête. */
const keys = (pts) => (a) => { a = Math.abs(a); for (let i = 1; i < pts.length; i++) if (a <= pts[i][0]) return lerp(pts[i - 1][1], pts[i][1], ease(pts[i - 1][0], pts[i][0], a)); return pts[pts.length - 1][1]; };
function shell(b, color, f, o) {
  o = o || {};
  const U = o.u || 52, W = o.v || 34, p = [], idx = [], show = [];
  for (let v = 0; v <= W; v++) for (let u = 0; u < U; u++) {
    const az = (u / U) * Math.PI * 2 - Math.PI, el = Math.PI / 2 - (v / W) * Math.PI * 0.86, v0 = f(az, el), t = v0 < 0 ? v0 * 0.014 : v0, ce = Math.cos(el);
    p.push(Math.sin(az) * ce * (0.2 + t), 1.31 + Math.sin(el) * (0.212 + t), Math.cos(az) * ce * (0.192 + t)); show.push(t > -0.013);
  }
  for (let v = 0; v < W; v++) for (let u = 0; u < U; u++) { const a = v * U + u, d = v * U + (u + 1) % U, e = a + U, g = d + U; if (show[a] || show[d] || show[e] || show[g]) idx.push(a, e, d, d, e, g); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(idx); g.computeVertexNormals();
  b.put(g, color, 0, 0, 0, { flat: true, m: HAIR, skin: o.skin });
}
const edge = (d, w) => (d <= 0 ? Math.max(-1, d / 0.1) : Math.sqrt(Math.min(1, d / w)));
// Rideau de cheveux autour de la nuque, de l'angle a0 jusqu'à l'autre côté.
function curtain(b, color, a0, y0, y1, r0, r1, skin) {
  const N = 40, S = 14, p = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const k = i / N, a = lerp(a0, Math.PI * 2 - a0, k), end = Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(k * 2 - 1), 8))), back = Math.sin(k * Math.PI), low = y1 - 0.035 * back + Math.sin(k * 40) * 0.004;
    for (let s = 0; s < S; s++) {
      const q = (s / S) * Math.PI * 2, cy = Math.sign(Math.sin(q)) * Math.pow(Math.abs(Math.sin(q)), 0.6), y = lerp(low, y0, (cy * lerp(0.5, 1, end) + 1) / 2), h = clamp((y0 - y) / (y0 - low), 0, 1), r = lerp(r0, r1, h) - 0.022 * h * h * h + Math.cos(q) * 0.03 * end + Math.sin(a * 17) * 0.0025;
      p.push(Math.sin(a) * r, y, Math.cos(a) * r * 0.93 - 0.012);
    }
  }
  for (let i = 0; i < N; i++) for (let s = 0; s < S; s++) { const a = i * S + s, d = i * S + (s + 1) % S; idx.push(a, a + S, d, d, a + S, d + S); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(idx); g.computeVertexNormals();
  b.put(g, color, 0, 0, 0, { flat: true, m: HAIR, skin });
}
const CURLS = (() => { const l = []; for (let i = 0; i < 74; i++) { const y = 1 - (i + 0.5) / 74 * 1.55, r = Math.sqrt(1 - y * y), a = i * 2.39996; l.push([Math.sin(a) * r, y, Math.cos(a) * r]); } return l; })();

function hairOf(b, style, color, acc) {
  if (style === 'chauve') return;
  const hat = ['cap', 'beanie', 'tophat'].includes(acc), cover = hat || acc === 'party', dk = dark(color, 0.9);
  const flat = (t, el) => (hat ? Math.min(t, lerp(t, 0.008, ease(0.1, 0.5, el))) : t), lock = (az, el, k) => Math.sin(az * 13 + el * 5) * 0.0026 * (k || 1);
  if (style === 'court') {
    const line = keys([[0, 0.66], [0.7, 0.6], [1.12, 0.22], [1.3, -0.02], [1.48, 0.12], [1.72, 0.12], [2.05, -0.42], [3.15, -0.52]]);
    shell(b, color, (az, el) => {
      const d = el - line(az) + (hat ? 0 : 0.1 * Math.sin(az * 1.1 + 0.4) * ease(1.1, 0.2, Math.abs(az))), e = edge(d, 0.3); if (e < 0) return e;
      const quiff = hat ? 0 : 0.05 * Math.exp(-Math.pow((el - 0.98) / 0.36, 2)) * ease(1.7, 0.1, Math.abs(az - 0.25)), part = hat ? 0 : -0.014 * Math.exp(-Math.pow((az + 0.72) / 0.1, 2)) * ease(1.45, 1, el) * ease(0.5, 0.8, el);
      return flat(e * (0.022 + 0.016 * ease(0.2, 1.1, el) + quiff + part + lock(az, el, 1.3)), el);
    });
  }
  if (style === 'carre' || style === 'long') {
    const long = style === 'long', line = long ? keys([[0, 0.72], [0.5, 0.56], [0.95, 0.12], [1.15, -0.5], [3.15, -0.7]]) : keys([[0, 0.4], [0.75, 0.36], [0.98, -0.1], [1.12, -0.5], [3.15, -0.7]]);
    shell(b, color, (az, el) => { const e = edge(el - line(az), 0.26); return e < 0 ? e : flat(e * (0.034 + (long && !cover ? -0.012 * Math.exp(-Math.pow(az / 0.09, 2)) * ease(0.5, 0.8, el) : 0) + lock(az, el)), el); });
    const soft = (x, y) => [B.torso, ease(0.98, 1.2, y)];
    curtain(b, color, 1.0, 1.36, long ? 1.13 : 1.15, 0.197, long ? 0.2 : 0.224);
    if (long) {
      curtain(b, color, 2.02, 1.3, 0.86, 0.19, 0.197, soft);
      for (const s of [-1, 1]) b.loft([[0.93, 0.006, 0.008, s * 0.128, 0.13], [0.97, 0.026, 0.02, s * 0.134, 0.133], [1.06, 0.036, 0.027, s * 0.15, 0.112], [1.16, 0.036, 0.034, s * 0.182, 0.078], [1.27, 0.027, 0.04, s * 0.203, 0.062], [1.33, 0.012, 0.02, s * 0.198, 0.055]], 0, 0, 0, s > 0 ? color : dk, { seg: 14, flat: true, m: HAIR, skin: soft });
    }
  }
  if (style === 'chignon') {
    const line = keys([[0, 0.7], [0.6, 0.62], [1.1, 0.24], [1.45, 0.16], [1.9, -0.2], [2.4, -0.5], [3.15, -0.58]]);
    shell(b, color, (az, el) => { const e = edge(el - line(az), 0.24); return e < 0 ? e : flat(e * (0.021 + Math.sin(az * 20) * 0.0022 * ease(1.45, 0.9, el)), el); });
    if (!hat) { b.torus(0.05, 0.017, 0, 1.522, -0.093, '#ffde59', { rx: Math.PI / 2 - 0.42, m: CLOTH }); b.loft([[-0.07, 0.04, 0.04], [-0.04, 0.082, 0.08], [0.01, 0.094, 0.092], [0.055, 0.07, 0.068], [0.078, 0.025, 0.025]], 0, 1.585, -0.122, color, { rx: -0.4, flat: true, m: HAIR }); b.torus(0.052, 0.02, 0.004, 1.628, -0.14, dk, { rx: Math.PI / 2 - 0.45, m: HAIR }); }
    for (const s of [-1, 1]) b.capsule(0.007, 0.06, s * 0.196, 1.262, 0.052, color, { rz: s * 0.12, rx: -0.15, flat: true, m: HAIR });
  }
  if (style === 'boucle') {
    const line = keys([[0, 0.52], [0.7, 0.42], [1.05, 0.02], [1.3, -0.26], [3.15, -0.62]]);
    shell(b, color, (az, el) => {
      const e = edge(el - line(az), 0.2); if (e < 0) return e;
      const ce = Math.cos(el), x = Math.sin(az) * ce, y = Math.sin(el), z = Math.cos(az) * ce; let near = 9; for (const q of CURLS) { const d = (q[0] - x) ** 2 + (q[1] - y) ** 2 + (q[2] - z) ** 2; if (d < near) near = d; }
      return flat(e * (0.038 + 0.05 * Math.sqrt(Math.max(0, 1 - near / 0.085))), el);
    }, { u: 76, v: 44 });
  }
  if (style === 'crete') {
    const line = keys([[0, 0.7], [0.7, 0.62], [1.12, 0.2], [1.4, 0.12], [1.75, 0.1], [2.1, -0.35], [3.15, -0.48]]);
    shell(b, dark(color, 0.62), (az, el) => { const e = edge(el - line(az), 0.12); return e < 0 ? e : e * 0.007; });
    if (!hat) for (let i = 0; i < 9; i++) { const a = -0.72 + i * 0.3, h = 0.075 + 0.045 * Math.sin((i / 8) * Math.PI); b.loft([[-0.03, 0.028, 0.036], [0.01, 0.03, 0.042], [h * 0.6, 0.02, 0.03, 0, -0.012], [h, 0.004, 0.006, 0, -0.034]], 0, 1.31 + Math.cos(a) * 0.212, -Math.sin(a) * 0.194, i % 2 ? color : dk, { rx: -a, seg: 12, sub: 3, flat: true, m: HAIR }); }
  }
}
function accessoryOf(b, id, c) {
  if (id === 'glasses') { for (const s of [-1, 1]) { b.torus(0.048, 0.0085, s * 0.074, 1.325, 0.196, '#1c1f2b', { ry: s * 0.2 }); b.box(0.008, 0.012, 0.19, s * 0.172, 1.33, 0.08, '#1c1f2b', { r: 0, ry: s * 0.22 }); } b.box(0.04, 0.009, 0.008, 0, 1.33, 0.203, '#1c1f2b', { r: 0 }); }
  if (id === 'headphones') { b.torus(0.226, 0.02, 0, 1.32, -0.01, '#23293a', { arc: Math.PI }); for (const s of [-1, 1]) { b.cyl(0.064, 0.064, 0.045, s * 0.218, 1.292, -0.005, '#ffde59', { rz: Math.PI / 2 }); b.cyl(0.05, 0.05, 0.056, s * 0.222, 1.287, -0.005, '#23293a', { rz: Math.PI / 2 }); } b.capsule(0.009, 0.1, 0.176, 1.23, 0.1, '#23293a', { rx: 1.15, ry: -0.35 }); }
  if (id === 'cap') { b.loft([[0, 0.219, 0.214], [0.035, 0.224, 0.22], [0.11, 0.196, 0.193], [0.165, 0.125, 0.122], [0.188, 0.04, 0.04]], 0, 1.375, -0.016, c.shirt, { rx: -0.1, seg: 30, m: CLOTH }); b.loft([[0, 0.1, 0.07, 0, -0.02], [0.006, 0.142, 0.112], [0.018, 0.14, 0.11], [0.024, 0.1, 0.07, 0, -0.02]], 0, 1.402, 0.165, dark(c.shirt, 0.72), { rx: -0.02, sub: 2, n: 2.2, m: CLOTH }); b.ball(0.018, 0, 1.566, -0.034, '#ffde59', { sy: 0.6 }); }
  if (id === 'beanie') { b.loft([[0, 0.214, 0.21], [0.06, 0.224, 0.22], [0.15, 0.196, 0.192], [0.215, 0.12, 0.118], [0.24, 0.03, 0.03]], 0, 1.375, -0.018, c.shirt, { rx: -0.1, seg: 30, m: CLOTH }); b.loft([[-0.03, 0.212, 0.206], [-0.02, 0.232, 0.227], [0.025, 0.236, 0.231], [0.045, 0.222, 0.217]], 0, 1.405, -0.014, dark(c.shirt, 0.78), { rx: -0.1, seg: 30, sub: 2, m: CLOTH }); for (let i = 0; i < 11; i++) { const a = i * 2.4, y = 1 - i / 5.5, r = Math.sqrt(Math.max(0, 1 - y * y)); b.ball(0.03, Math.cos(a) * r * 0.028, 1.645 + y * 0.028, -0.045 + Math.sin(a) * r * 0.028, '#fbfaf7', { seg: 8, flat: true, m: CLOTH }); } }
  if (id === 'tophat') { b.disc(0.29, 0.024, 0, 1.445, -0.02, '#1d2230', { rx: -0.08 }); b.cyl(0.19, 0.17, 0.27, 0, 1.46, -0.03, '#1d2230', { rx: -0.08, seg: 26 }); b.cyl(0.176, 0.173, 0.05, 0, 1.475, -0.021, '#ffde59', { rx: -0.08, seg: 26 }); }
  if (id === 'party') { b.cyl(0.004, 0.11, 0.26, 0.02, 1.495, -0.02, '#ff6b9d', { rz: -0.12, seg: 20 }); b.torus(0.075, 0.013, 0.026, 1.565, -0.02, '#ffde59', { rx: Math.PI / 2 }); b.torus(0.045, 0.012, 0.034, 1.64, -0.02, '#8be0d0', { rx: Math.PI / 2 }); b.ball(0.035, 0.05, 1.765, -0.02, '#ffde59'); }
}

const lookKey = (l) => JSON.stringify([l.colors, l.hairStyle, l.accessory]);
const geoCache = new Map(); // apparences identiques = géométrie partagée
let lowQuality = false, material = null, blobMaterial = null, blobGeo = null, ringGeo = null;

function shared() {
  if (material) return;
  material = solid({}, lowQuality, true);
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  r.addColorStop(0, 'rgba(30,26,40,.42)'); r.addColorStop(0.55, 'rgba(30,26,40,.17)'); r.addColorStop(1, 'rgba(30,26,40,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  blobMaterial = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false });
  blobGeo = new THREE.PlaneGeometry(0.82, 0.82).rotateX(-Math.PI / 2);
  ringGeo = new THREE.RingGeometry(0.4, 0.47, 40).rotateX(-Math.PI / 2);
}

export class Avatar {
  constructor(look) {
    shared();
    this.group = new THREE.Group();
    this.bones = [];
    const by = {};
    for (const [name, parent, x, y, z] of JOINTS) {
      const bone = new THREE.Bone(), p = parent && by[parent];
      by[name] = { bone, x, y, z };
      bone.position.set(x - (p ? p.x : 0), y - (p ? p.y : 0), z - (p ? p.z : 0));
      if (p) p.bone.add(bone);
      this.bones.push(bone);
      this[name] = bone;
    }
    this.rest = this.hips.position.y;
    this.body = new THREE.SkinnedMesh(new THREE.BufferGeometry(), material);
    this.body.add(this.hips);
    this.body.frustumCulled = false;
    this.body.castShadow = true;
    this.group.add(this.body);
    this.body.updateMatrixWorld(true);
    this.body.bind(new THREE.Skeleton(this.bones));

    this.blob = new THREE.Mesh(blobGeo, blobMaterial); this.blob.position.y = 0.012; this.blob.renderOrder = 2;
    this.ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#37e29a', transparent: true, depthWrite: false }));
    this.ring.position.y = 0.02; this.ring.visible = false; this.ring.renderOrder = 3;
    this.group.add(this.blob, this.ring);

    this.t = Math.random() * 100; this.phase = 0;
    this.yaw = 0; this.speed = 0; this.w = { walk: 0, sit: 0, hand: 0, talk: 0, run: 0, write: 0, type: 0 };
    this.lookYaw = 0; this.lookPitch = 0; this.emote = null; this.blink = 1 + Math.random() * 4; this.pop = 0;
    this.setLook(look || DEFAULT_LOOK);
  }

  static quality(low) { if (low === lowQuality) return; lowQuality = low; if (material) { material.dispose(); material = solid({}, low, true); } }
  refreshMaterial() { this.body.material = material; }
  setLook(look) {
    this.look = look;
    const key = lookKey(look);
    if (this.key === key) return;
    this.key = key;
    if (!geoCache.has(key)) { if (geoCache.size > 120) geoCache.clear(); geoCache.set(key, sculpt(look)); }
    this.body.geometry = geoCache.get(key);
  }

  play(name) { this.emote = { name, t: 0 }; }

  // s : { x, z, h (hauteur du sol), dx, dy (regard), speed, sitting, talking 0..1, hand, act 'write'|'type'|null, lookAt {x,z}|null, away }
  update(dt, s) {
    dt = Math.min(dt, 0.1);
    this.t += dt;
    const w = this.w, t = this.t, g = this.group;
    if (s.dx || s.dy) this.yaw = dampAngle(this.yaw, Math.atan2(s.dx, s.dy), s.sitting ? 10 : 13, dt);
    w.walk = damp(w.walk, s.speed > 0.25 ? 1 : 0, 12, dt);
    w.run = damp(w.run, clamp((s.speed - 3.8) / 2.2, 0, 1), 8, dt);
    w.sit = damp(w.sit, s.sitting ? 1 : 0, 9, dt);
    w.hand = damp(w.hand, s.hand ? 1 : 0, 9, dt);
    w.talk = damp(w.talk, s.talking || 0, 14, dt);
    w.write = damp(w.write, s.act === 'write' ? 1 : 0, 8, dt); w.type = damp(w.type, s.act === 'type' ? 1 : 0, 8, dt);
    this.phase += dt * s.speed * lerp(3.3, 2.35, w.run);

    g.position.set(s.x, s.h || 0, s.z);
    g.rotation.y = this.yaw;
    // Petit rebond d'apparition
    this.pop = damp(this.pop, 1, 7, dt);
    const pop = this.pop < 0.995 ? Math.max(0.001, this.pop * (1 + 0.18 * Math.sin(this.pop * Math.PI))) : 1;
    this.body.scale.setScalar(pop);

    const ph = this.phase, sw = Math.sin(ph), cw = Math.cos(ph), stride = lerp(0.62, 0.95, w.run) * w.walk, stand = 1 - w.sit;
    const breathe = Math.sin(t * 1.7);

    this.hips.position.y = this.rest + Math.abs(cw) * lerp(0.028, 0.06, w.run) * w.walk - w.sit * 0.09 + breathe * 0.003;
    this.hips.position.z = -0.02 * w.sit;
    this.hips.rotation.set(0, sw * 0.1 * w.walk, cw * 0.035 * w.walk);
    this.torso.rotation.set(lerp(0.05, 0.2, w.run) * w.walk + breathe * 0.012 - w.sit * 0.05, -sw * 0.2 * w.walk, 0);

    const seat = -1.5 * w.sit;
    this.legL.rotation.set(-sw * stride * stand + seat, 0, 0.05 * w.sit); this.legR.rotation.set(sw * stride * stand + seat, 0, -0.05 * w.sit);
    const bend = lerp(0.7, 1.35, w.run) * w.walk * stand;
    this.shinL.rotation.x = Math.max(0, -cw) * bend * 1 + 1.45 * w.sit + 0.04; this.shinR.rotation.x = Math.max(0, cw) * bend * 1 + 1.45 * w.sit + 0.04;

    const swing = lerp(0.55, 0.95, w.run) * w.walk;
    const aL = [sw * swing - 0.5 * w.sit, 0, 0.045 + breathe * 0.012], aR = [-sw * swing - 0.5 * w.sit, 0, -0.045 - breathe * 0.012];
    let fL = -0.12 - lerp(0.35, 1.35, w.run) * w.walk - 0.75 * w.sit, fR = fL;

    // Parler : les mains accompagnent la voix.
    if (w.talk > 0.02) {
      const k = Math.min(1, w.talk * 1.6) * (1 - w.walk * 0.7) * (1 - w.hand);
      aR[0] += (-0.42 + Math.sin(t * 3.1) * 0.22) * k; aR[2] += (-0.1 + Math.sin(t * 2.3) * 0.12) * k; fR += (-0.95 + Math.sin(t * 4.3) * 0.32) * k;
      aL[0] += (-0.16 + Math.sin(t * 2.2 + 1) * 0.14) * k; fL += (-0.45 + Math.sin(t * 3.4 + 2) * 0.22) * k;
    }
    // Écrire au tableau, le bras levé ; prendre des notes, les mains sur la table.
    if (w.write > 0.01) { aR[0] = lerp(aR[0], -1.72 + Math.sin(t * 2.1) * 0.12, w.write); aR[1] = lerp(aR[1], 0.12 + Math.sin(t * 9) * 0.07, w.write); aR[2] = lerp(aR[2], 0.02, w.write); fR = lerp(fR, -0.42 + Math.sin(t * 11) * 0.09, w.write); }
    if (w.type > 0.01) { aR[0] = lerp(aR[0], -0.72, w.type); aR[1] = lerp(aR[1], 0.2 + Math.sin(t * 6.2) * 0.05, w.type); fR = lerp(fR, -0.92 + Math.sin(t * 13) * 0.04, w.type); aL[0] = lerp(aL[0], -0.7, w.type); aL[1] = lerp(aL[1], -0.24, w.type); fL = lerp(fL, -0.98, w.type); }
    if (w.hand > 0.01) { aR[0] = lerp(aR[0], 0.05, w.hand); aR[2] = lerp(aR[2], -2.75 + Math.sin(t * 5) * 0.07, w.hand); fR = lerp(fR, -0.1, w.hand); }

    let nod = Math.sin(t * 6.3) * 0.05 * w.talk + Math.sin(t * 0.6) * 0.025 + 0.24 * w.type, tilt = Math.sin(t * 0.43) * 0.03, lift = 0, spin = 0;
    if (this.emote) {
      const e = this.emote; e.t += dt;
      const D = { wave: 1.8, clap: 1.9, jump: 1.3, love: 1.9, thumb: 1.7, laugh: 1.8, dance: 2.6, gulp: 1.5 }[e.name] || 1.5, k = clamp(Math.min(e.t / 0.18, (D - e.t) / 0.25), 0, 1), T = e.t;
      if (e.name === 'wave') { aR[2] = lerp(aR[2], -2.5 + Math.sin(T * 13) * 0.32, k); aR[0] = lerp(aR[0], 0, k); fR = lerp(fR, -0.2, k); }
      else if (e.name === 'clap') { const c = Math.abs(Math.sin(T * 13)); for (const a of [aL, aR]) a[0] = lerp(a[0], -1.12, k); aL[1] = -(0.34 + c * 0.2) * k; aR[1] = (0.34 + c * 0.2) * k; fL = fR = lerp(fL, -0.8, k); }
      else if (e.name === 'jump') { lift = Math.abs(Math.sin(T * 7.2)) * 0.26 * k * stand; aL[2] = lerp(aL[2], 2.5, k); aR[2] = lerp(aR[2], -2.5, k); }
      else if (e.name === 'love') { aL[0] = aR[0] = lerp(aL[0], -1.25, k); aL[1] = -0.55 * k; aR[1] = 0.55 * k; fL = fR = lerp(fL, -1.35, k); tilt += Math.sin(T * 4) * 0.14 * k; }
      else if (e.name === 'thumb') { aR[0] = lerp(aR[0], -1.35, k); fR = lerp(fR, -0.35, k); nod += Math.sin(T * 9) * 0.1 * k; }
      else if (e.name === 'laugh') { nod += (-0.2 + Math.sin(T * 17) * 0.09) * k; lift = Math.abs(Math.sin(T * 17)) * 0.02 * k; w.talk = Math.max(w.talk, 0.6 * k); }
      else if (e.name === 'dance') { aL[2] = lerp(aL[2], 1.7 + Math.sin(T * 8) * 0.5, k); aR[2] = lerp(aR[2], -1.7 + Math.sin(T * 8) * 0.5, k); lift = Math.abs(Math.sin(T * 8)) * 0.08 * k * stand; spin = Math.sin(T * 4) * 0.5 * k; }
      if (T >= D) this.emote = null;
    }
    this.armL.rotation.set(aL[0], aL[1], aL[2]); this.armR.rotation.set(aR[0], aR[1], aR[2]);
    this.foreL.rotation.x = fL; this.foreR.rotation.x = fR;
    this.hips.position.y += lift; this.hips.rotation.y += spin;

    // Le regard va vers celui qui parle, sans se tordre le cou.
    let ty = 0, tp = 0;
    if (s.lookAt) {
      const dx = s.lookAt.x - s.x, dz = s.lookAt.z - s.z, a = angleDiff(this.yaw, Math.atan2(dx, dz));
      if (Math.abs(a) < 2.2) { ty = clamp(a, -1.05, 1.05); tp = clamp(((s.lookAt.h || 0) - (s.h || 0)) * -0.4, -0.3, 0.3); }
    }
    this.lookYaw = damp(this.lookYaw, ty, 7, dt); this.lookPitch = damp(this.lookPitch, tp + (s.away ? 0.42 : 0), 5, dt);
    this.head.rotation.set(nod + this.lookPitch, this.lookYaw - this.torso.rotation.y * 0.7, tilt);

    this.blink -= dt; if (this.blink < -0.12) this.blink = 1.6 + Math.random() * 4.5;
    this.eyes.scale.y = s.away ? 0.12 : this.blink < 0 ? 0.1 : 1;
    const open = w.talk > 0.04 ? clamp(0.25 + w.talk * (0.75 + 0.5 * Math.sin(t * 23) + 0.3 * Math.sin(t * 37)), 0.15, 1.5) : 0.001;
    this.mouth.scale.set(lerp(0.6, 1, Math.min(1, open)), open, 1);
    this.smile.scale.setScalar(open > 0.1 ? 0.001 : 1);

    const talking = w.talk > 0.06;
    this.ring.visible = talking;
    if (talking) { const p = (t * 1.15) % 1; this.ring.scale.setScalar(0.85 + p * 0.65); this.ring.material.opacity = (1 - p) * 0.85; }
    this.blob.scale.setScalar(1 - lift * 1.4);
  }

  dispose() { this.ring.material.dispose(); this.body.skeleton.dispose(); }
}

export const seedOf = (id) => hash(id);
