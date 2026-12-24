// Les meubles en 3D. Chaque fonction dessine un type autour de l'origine, face
// avant vers +Z (le sud de la salle) ; la rotation est appliquée au maillage.

import * as THREE from '../../vendor/three/three.module.min.js';
import { Build, GLOW } from './geo.js';
import { C, fabricOf, hash } from './palette.js';

const shade = (hex, k) => '#' + new THREE.Color(hex).offsetHSL(0, 0, k).getHexString();

function laptop(b, x, y, z, ry) {
  b.box(0.34, 0.018, 0.24, x, y, z, '#c9ced8', { r: 0.008, ry });
  const s = Math.sin(ry || 0), c = Math.cos(ry || 0);
  b.box(0.34, 0.22, 0.014, x - s * 0.13, y + 0.01, z - c * 0.13, C.dark, { r: 0.006, ry, rx: -0.25 });
  b.box(0.3, 0.18, 0.004, x - s * 0.119, y + 0.03, z - c * 0.119, '#8fc1f2', { r: 0, ry, rx: -0.25, flat: true, m: GLOW });
  b.box(0.27, 0.004, 0.11, x + s * 0.02, y + 0.017, z + c * 0.02 - 0.02 * c, '#3a4152', { r: 0, ry, flat: true });
}
function mug(b, x, y, z, color) { b.cyl(0.04, 0.034, 0.085, x, y, z, color || C.white, { seg: 12 }); b.cyl(0.033, 0.033, 0.006, x, y + 0.081, z, '#5b3a26', { seg: 12 }); b.torus(0.024, 0.008, x + 0.045, y + 0.043, z, color || C.white); }
function papers(b, x, y, z, ry) { b.box(0.21, 0.006, 0.29, x, y, z, '#ffffff', { r: 0, ry }); b.box(0.21, 0.006, 0.29, x + 0.03, y + 0.006, z + 0.02, '#fdf6e3', { r: 0, ry: (ry || 0) + 0.18 }); }
function sprig(b, x, y, z, s) { // petite plante de bureau
  b.cyl(0.055 * s, 0.045 * s, 0.09 * s, x, y, z, C.potWhite, { seg: 12 });
  for (let i = 0; i < 6; i++) { const a = i * 1.05; b.ball(0.045 * s, x + Math.cos(a) * 0.04 * s, y + (0.14 + (i % 3) * 0.03) * s, z + Math.sin(a) * 0.04 * s, i % 2 ? C.leaf : C.leafLight, { sy: 1.7, seg: 8, rz: Math.cos(a) * -0.5, rx: Math.sin(a) * 0.5 }); }
}
function legs4(b, w, d, h, color, r) { for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.cyl(r || 0.028, (r || 0.028) * 0.7, h, sx * w, 0, sz * d, color, { seg: 10 }); }

export const SHAPES = {
  chair(b, it) {
    const f = fabricOf(it), wood = C.woodLight;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.cyl(0.022, 0.015, 0.44, sx * 0.175, 0, sz * 0.165, wood, { seg: 8, rz: sx * 0.07, rx: -sz * 0.07 });
    // Assise et dossier galbés, coque d'un seul tenant.
    b.loft([[0, 0.16, 0.15], [0.012, 0.215, 0.2], [0.05, 0.232, 0.218], [0.074, 0.215, 0.2], [0.08, 0.15, 0.14]], 0, 0.42, 0, f, { n: 3, sub: 3 });
    b.loft([[-0.225, 0.07, 0.014, 0, 0.05], [-0.205, 0.125, 0.026, 0, 0.042], [-0.1, 0.165, 0.032, 0, 0.012], [0, 0.172, 0.034], [0.1, 0.165, 0.032, 0, 0.012], [0.205, 0.125, 0.026, 0, 0.042], [0.225, 0.07, 0.014, 0, 0.05]], 0, 0.72, -0.225, f, { n: 3, sub: 3, rz: Math.PI / 2, seg: 18 });
    for (const s of [-1, 1]) b.cyl(0.013, 0.015, 0.26, s * 0.13, 0.42, -0.215, wood, { seg: 8, rx: 0.02 });
  },
  pouf(b, it) {
    const f = fabricOf(it);
    b.disc(0.3, 0.38, 0, 0.02, 0, f); b.disc(0.27, 0.05, 0, 0.385, 0, shade(f, 0.05));
    b.torus(0.302, 0.012, 0, 0.2, 0, shade(f, -0.1), { rx: Math.PI / 2 });
  },
  couch(b, it) {
    const f = fabricOf(it), l = shade(f, 0.05), dk = shade(f, -0.05);
    legs4(b, 0.76, 0.28, 0.12, C.woodDark, 0.03);
    b.box(1.76, 0.2, 0.78, 0, 0.11, 0, dk, { r: 0.07, seg: 3 });
    b.box(0.72, 0.17, 0.62, -0.38, 0.29, 0.06, l, { r: 0.07, seg: 3 }); b.box(0.72, 0.17, 0.62, 0.38, 0.29, 0.06, l, { r: 0.07, seg: 3 });
    b.box(1.76, 0.56, 0.2, 0, 0.24, -0.3, f, { r: 0.09, seg: 3 });
    b.box(0.17, 0.42, 0.76, -0.82, 0.2, 0, f, { r: 0.08, seg: 3 }); b.box(0.17, 0.42, 0.76, 0.82, 0.2, 0, f, { r: 0.08, seg: 3 });
    b.box(0.36, 0.34, 0.13, -0.5, 0.45, -0.12, C.cream, { r: 0.06, seg: 3, rx: -0.3, rz: 0.12 });
  },
  desk(b, it) {
    b.box(1.7, 0.05, 0.8, 0, 0.7, 0, C.woodLight, { r: 0.022 });
    for (const x of [-0.76, 0.76]) { b.box(0.05, 0.7, 0.05, x, 0, -0.3, C.white, { r: 0.012 }); b.box(0.05, 0.7, 0.05, x, 0, 0.3, C.white, { r: 0.012 }); b.box(0.045, 0.045, 0.6, x, 0.62, 0, C.white, { r: 0.012 }); }
    b.box(0.42, 0.42, 0.6, 0.5, 0.24, 0, C.white, { r: 0.02 }); for (const y of [0.27, 0.46]) { b.box(0.38, 0.17, 0.012, 0.5, y, -0.302, '#e9e4da', { r: 0.005 }); b.box(0.12, 0.014, 0.012, 0.5, y + 0.12, -0.31, C.yellow, { r: 0.004 }); }
    // L'écran du poste regarde la chaise, donc le nord.
    b.cyl(0.11, 0.12, 0.02, -0.1, 0.75, 0.2, C.dark); b.box(0.04, 0.2, 0.03, -0.1, 0.75, 0.22, C.dark);
    b.box(0.68, 0.4, 0.03, -0.1, 0.88, 0.2, C.dark, { r: 0.014 });
    b.box(0.63, 0.35, 0.004, -0.1, 0.905, 0.183, '#5b8fd6', { r: 0, flat: true, m: GLOW });
    b.box(0.2, 0.2, 0.003, -0.27, 0.99, 0.18, '#a9cbf2', { r: 0, flat: true }); b.box(0.26, 0.025, 0.003, 0.03, 1.14, 0.18, '#ffffff', { r: 0, flat: true }); b.box(0.2, 0.025, 0.003, 0, 1.08, 0.18, '#cfe2f8', { r: 0, flat: true });
    b.box(0.42, 0.016, 0.13, -0.1, 0.75, -0.1, C.white, { r: 0.006 }); b.box(0.06, 0.02, 0.09, 0.2, 0.75, -0.1, C.white, { r: 0.009 });
    if (hash(it.id) % 2) { mug(b, 0.6, 0.75, -0.18, C.yellow); sprig(b, -0.68, 0.75, 0.18, 1); } else { papers(b, 0.55, 0.75, -0.02, 0.3); mug(b, -0.62, 0.75, -0.1, '#e4603f'); }
  },
  standingDesk(b) {
    for (const x of [-0.6, 0.6]) { b.box(0.08, 1.02, 0.08, x, 0.02, 0, C.metal); b.box(0.09, 0.03, 0.6, x, 0, 0, C.metal); }
    b.box(1.7, 0.05, 0.8, 0, 1.03, 0, C.woodLight, { r: 0.022 }); laptop(b, -0.2, 1.08, 0, Math.PI); mug(b, 0.4, 1.08, 0.1, C.white);
  },
  roundTable(b, it) {
    b.disc(0.32, 0.035, 0, 0, 0, C.white); b.cyl(0.05, 0.07, 0.66, 0, 0.03, 0, C.white);
    b.disc(0.65, 0.05, 0, 0.69, 0, C.woodLight);
    const k = hash(it.id) % 3;
    papers(b, 0.2, 0.74, 0.12, 0.6); mug(b, -0.24, 0.74, 0.2, k ? C.yellow : '#e4603f'); mug(b, 0.3, 0.74, -0.28, C.white);
    if (k === 0) sprig(b, -0.08, 0.74, -0.1, 1.2); else laptop(b, -0.2, 0.74, -0.2, 0.8);
  },
  workTable(b) {
    for (const x of [-1, 1]) { b.box(0.1, 0.64, 0.09, x, 0.03, 0, C.navy); b.box(0.12, 0.04, 1.2, x, 0, 0, C.navy, { r: 0.018 }); b.box(0.12, 0.04, 1.2, x, 0.65, 0, C.navy, { r: 0.018 }); }
    b.box(2.7, 0.06, 1.6, 0, 0.69, 0, C.white, { r: 0.028, seg: 3 }); b.box(2.72, 0.02, 1.62, 0, 0.675, 0, C.yellow, { r: 0.009 });
    b.box(1.1, 0.008, 0.74, -0.1, 0.75, 0, '#ffffff', { r: 0, ry: 0.06, flat: true });
    [['#ffe066', -0.4, -0.15], ['#ff9f7d', -0.15, 0.14], ['#9ad6c4', 0.1, -0.12], ['#a9c4f5', 0.28, 0.16], ['#ffe066', -0.44, 0.2]].forEach(([c, x, z], i) => b.box(0.14, 0.006, 0.14, x, 0.757, z, c, { r: 0, ry: 0.2 * i - 0.3, flat: true }));
    mug(b, 0.85, 0.75, 0.45, C.yellow); mug(b, -0.95, 0.75, -0.4, C.white); b.capsule(0.012, 0.14, 0.62, 0.765, 0.1, '#e4603f', { rx: Math.PI / 2, ry: 0.5 }); b.capsule(0.012, 0.14, 0.66, 0.765, -0.05, C.navy, { rx: Math.PI / 2, ry: 1.2 });
  },
  largeTable(b) {
    for (const x of [-1.35, 1.35]) { b.box(0.1, 0.68, 0.1, x, 0, -0.45, C.woodDark, { rx: 0.09 }); b.box(0.1, 0.68, 0.1, x, 0, 0.45, C.woodDark, { rx: -0.09 }); b.box(0.08, 0.08, 0.86, x, 0.58, 0, C.woodDark); }
    b.box(3.7, 0.065, 1.4, 0, 0.68, 0, C.wood, { r: 0.03, seg: 3 }); b.box(3.3, 0.004, 0.012, 0, 0.744, 0, C.woodDark, { r: 0, flat: true });
    laptop(b, -1.13, 0.745, -0.36, Math.PI); laptop(b, 0.05, 0.745, 0.36, 0); papers(b, 1.1, 0.745, -0.34, 0.1); papers(b, -1.05, 0.745, 0.38, -0.1);
    mug(b, 0.45, 0.745, -0.25, C.white); mug(b, -0.55, 0.745, 0.3, C.yellow); sprig(b, 0, 0.745, 0, 1.5); sprig(b, 0.95, 0.745, 0.05, 1.1);
  },
  highTable(b) { b.disc(0.24, 0.03, 0, 0, 0, C.navy); b.cyl(0.032, 0.04, 1, 0, 0.02, 0, C.navy); b.disc(0.32, 0.045, 0, 1.01, 0, C.white); mug(b, 0.12, 1.055, 0.08, C.yellow); mug(b, -0.12, 1.055, -0.06, '#e4603f'); },
  coffeeTable(b) { for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.5; b.cyl(0.024, 0.016, 0.36, Math.cos(a) * 0.26, 0, Math.sin(a) * 0.26, C.woodDark, { seg: 8, rz: -Math.cos(a) * 0.18, rx: Math.sin(a) * 0.18 }); } b.disc(0.4, 0.045, 0, 0.35, 0, C.woodLight); papers(b, 0.1, 0.395, 0.08, 0.5); sprig(b, -0.15, 0.395, -0.08, 1.2); },
  plant(b, it) {
    b.cyl(0.21, 0.155, 0.36, 0, 0, 0, hash(it.id) % 2 ? C.potWhite : C.pot, { seg: 24 }); b.torus(0.205, 0.02, 0, 0.355, 0, hash(it.id) % 2 ? C.potWhite : C.pot, { rx: Math.PI / 2 }); b.cyl(0.185, 0.185, 0.02, 0, 0.335, 0, '#4a3527', { seg: 20 });
    const n = 15;
    for (let i = 0; i < n; i++) {
      const a = i * 2.4, k = i / n, tilt = 1.15 - k * 0.95, h = 0.5 + k * 0.5, r = 0.27 * (1 - k * 0.65);
      b.cyl(0.009, 0.012, h - 0.3, Math.cos(a) * r * 0.45, 0.33, Math.sin(a) * r * 0.45, C.leafDark, { seg: 5, rz: -Math.cos(a) * tilt * 0.32, rx: Math.sin(a) * tilt * 0.32 });
      b.ball(0.15, Math.cos(a) * r, h + 0.1, Math.sin(a) * r, [C.leaf, C.leafLight, C.leafDark][i % 3], { sx: 0.72, sy: 0.16, sz: 1.25, seg: 10, ry: Math.PI / 2 - a, rx: tilt * 0.6 - 0.25 });
    }
  },
  palmTree(b) {
    b.cyl(0.25, 0.19, 0.4, 0, 0, 0, C.navy, { seg: 24 }); b.torus(0.245, 0.022, 0, 0.395, 0, C.yellow, { rx: Math.PI / 2 }); b.cyl(0.225, 0.225, 0.02, 0, 0.375, 0, '#4a3527');
    let x = 0; for (let i = 0; i < 7; i++) { x += 0.012 * i; b.cyl(0.05 - i * 0.003, 0.062 - i * 0.003, 0.19, x, 0.38 + i * 0.175, 0, i % 2 ? '#a77c50' : '#95693f', { seg: 10, rz: -0.03 * i }); }
    for (let i = 0; i < 9; i++) {
      const a = i * 0.698 + 0.2, up = i % 2 ? 0.42 : 0.1;
      for (let k = 0; k < 4; k++) { const d = 0.16 + k * 0.17, drop = up * d - d * d * 0.75; b.ball(0.12, x + Math.cos(a) * d, 1.64 + drop, Math.sin(a) * d, k % 2 ? C.leaf : C.leafDark, { sx: 0.62 - k * 0.08, sy: 0.12, sz: 1.15, seg: 8, ry: Math.PI / 2 - a, rx: -(up - 1.5 * d) }); }
    }
  },
  carpet(b, it) { rug(b, 3, it); }, largeCarpet(b, it) { rug(b, 5, it); },
  lamp(b) { for (let i = 0; i < 3; i++) { const a = i * 2.094; b.cyl(0.015, 0.018, 1.32, Math.cos(a) * 0.1, 0, Math.sin(a) * 0.1, C.woodDark, { seg: 8, rz: Math.cos(a) * 0.13, rx: -Math.sin(a) * 0.13 }); } b.cyl(0.02, 0.02, 0.12, 0, 1.28, 0, C.metal); b.loft([[0, 0.24, 0.24], [0.012, 0.252, 0.252], [0.15, 0.215, 0.215], [0.3, 0.174, 0.174], [0.312, 0.15, 0.15]], 0, 1.38, 0, '#ffeab8', { seg: 28, flat: true, m: GLOW }); b.torus(0.25, 0.007, 0, 1.39, 0, '#d9b26a', { rx: Math.PI / 2 }); b.torus(0.172, 0.007, 0, 1.688, 0, '#d9b26a', { rx: Math.PI / 2 }); b.ball(0.02, 0, 1.71, 0, '#d9b26a'); },
  bookshelf(b, it) {
    b.box(1.9, 1.86, 0.03, 0, 0, -0.2, C.woodDark, { r: 0.01 }); for (const x of [-0.935, 0, 0.935]) b.box(0.035, 1.86, 0.42, x, 0, 0, C.wood, { r: 0.01 });
    for (let s = 0; s < 5; s++) b.box(1.9, 0.035, 0.42, 0, s * 0.456, 0, C.wood, { r: 0.01 });
    const cols = ['#e4603f', '#3f8f8a', '#ffde59', '#4a6fb5', '#f3ecdf', '#16223f', '#7a6bb0'];
    let seed = hash(it.id); const rnd = () => ((seed = Math.imul(seed ^ (seed >>> 13), 1540483477) >>> 0) % 1000) / 1000;
    for (let s = 0; s < 4; s++) for (const side of [-1, 1]) {
      let x = side < 0 ? -0.9 : 0.04; const end = side < 0 ? -0.05 : 0.88;
      if (rnd() < 0.25) { sprig(b, x + 0.2, s * 0.456 + 0.035, 0, 1.7); x += 0.42; }
      while (x < end - 0.06) { const w = 0.03 + rnd() * 0.035, h = 0.24 + rnd() * 0.12; if (rnd() < 0.9) b.box(w, h, 0.26, x + w / 2, s * 0.456 + 0.035, 0.03, cols[Math.floor(rnd() * cols.length)], { r: 0.005, seg: 1 }); x += w + 0.004; }
    }
  },
  projector(b) { b.cyl(0.03, 0.03, 0.9, 0, 0, 0, C.metal); b.disc(0.22, 0.03, 0, 0, 0, C.metal); b.box(0.42, 0.14, 0.34, 0, 0.92, 0, C.white, { r: 0.03 }); b.cyl(0.05, 0.05, 0.05, 0.1, 0.965, 0.18, C.dark, { rx: Math.PI / 2 }); },
  waterCooler(b) { b.box(0.36, 0.85, 0.36, 0, 0, 0, C.white); b.cyl(0.15, 0.15, 0.34, 0, 0.88, 0, '#a8d8ee'); b.ball(0.15, 0, 1.22, 0, '#a8d8ee', { sy: 0.4 }); b.box(0.2, 0.14, 0.02, 0, 0.56, 0.18, C.metal); },
  filingCabinet(b) { b.box(0.52, 1.15, 0.58, 0, 0, 0, C.metal, { r: 0.02 }); for (let i = 0; i < 3; i++) { b.box(0.46, 0.34, 0.02, 0, 0.04 + i * 0.37, 0.29, '#a3abb9', { r: 0.01 }); b.box(0.14, 0.025, 0.03, 0, 0.25 + i * 0.37, 0.305, C.dark, { r: 0.008 }); } },
  conferencePhone(b) { b.cyl(0.03, 0.03, 0.7, 0, 0, 0, C.metal); b.disc(0.2, 0.03, 0, 0, 0, C.metal); b.disc(0.2, 0.05, 0, 0.7, 0, C.dark); },
  trashBin(b) { b.cyl(0.16, 0.13, 0.36, 0, 0, 0, C.metal, { seg: 20 }); b.cyl(0.145, 0.145, 0.01, 0, 0.352, 0, C.black, { seg: 20 }); },
  clock(b) { b.cyl(0.025, 0.03, 1.5, 0, 0, 0, C.metal); b.disc(0.2, 0.03, 0, 0, 0, C.metal); b.cyl(0.25, 0.25, 0.06, 0, 1.6, 0, C.navy, { rx: Math.PI / 2, seg: 28 }); b.cyl(0.22, 0.22, 0.065, 0, 1.6, 0.004, C.white, { rx: Math.PI / 2, seg: 28 }); b.box(0.018, 0.15, 0.01, 0, 1.63, 0.04, C.navy, { r: 0 }); b.box(0.12, 0.018, 0.01, 0.055, 1.622, 0.04, C.navy, { r: 0 }); },
  podium(b) { b.box(0.52, 0.05, 0.42, 0, 0, 0, C.navyDeep, { r: 0.02 }); b.box(0.44, 0.92, 0.3, 0, 0.04, 0, C.navy, { r: 0.03 }); b.box(0.3, 0.1, 0.01, 0, 0.62, 0.152, C.yellow, { r: 0, m: GLOW }); b.box(0.6, 0.04, 0.44, 0, 0.97, 0, C.woodLight, { r: 0.018, rx: -0.2 }); b.cyl(0.008, 0.008, 0.24, 0.16, 1, 0.1, C.black, { seg: 6, rx: -0.35 }); b.ball(0.028, 0.16, 1.24, 0.06, C.black, { seg: 8 }); },
  partition(b) { b.box(3, 0.08, 0.14, 0, 0, 0, C.navy, { r: 0.02 }); b.box(3, 0.05, 0.08, 0, 1.65, 0, C.navy, { r: 0.02 }); for (const x of [-1.47, -0.5, 0.5, 1.47]) b.box(0.05, 1.65, 0.07, x, 0.04, 0, C.navy, { r: 0.015 }); },
  screen(b) {
    b.box(1.5, 0.05, 0.5, 0, 0, 0, C.dark, { r: 0.022 }); b.box(0.1, 0.62, 0.08, -0.34, 0.04, -0.04, C.dark); b.box(0.1, 0.62, 0.08, 0.34, 0.04, -0.04, C.dark);
    b.box(2.62, 1.52, 0.09, 0, 0.62, 0, C.black, { r: 0.035, seg: 3 });
    b.box(0.3, 0.012, 0.01, 0, 0.632, 0.047, C.yellow, { r: 0, flat: true, m: GLOW });
  },
  whiteboard(b) {
    for (const x of [-0.88, 0.88]) { b.box(0.05, 1.86, 0.05, x, 0.03, 0, C.metal, { r: 0.02 }); b.box(0.06, 0.05, 0.42, x, 0, 0, C.metal, { r: 0.02 }); }
    b.box(1.86, 1.2, 0.05, 0, 0.68, 0, '#dfe3ea', { r: 0.024 }); b.box(1.1, 0.03, 0.09, 0, 0.66, 0.05, C.metal, { r: 0.012 });
    ['#e4603f', '#1f3a8b', '#2f9e8f'].forEach((c, i) => b.capsule(0.012, 0.1, -0.3 + i * 0.16, 0.7, 0.07, c, { rz: Math.PI / 2 }));
  },
  postItBoard(b) {
    for (const x of [-0.88, 0.88]) { b.box(0.06, 1.88, 0.06, x, 0.03, 0, C.woodLight, { r: 0.02 }); b.box(0.07, 0.05, 0.44, x, 0, 0, C.woodLight, { r: 0.02 }); }
    b.box(1.86, 1.24, 0.06, 0, 0.66, 0, C.navy, { r: 0.028 });
  },
  flipchart(b) {
    b.cyl(0.02, 0.016, 1.62, -0.24, 0, 0.12, C.dark, { seg: 8, rz: -0.1, rx: -0.12 }); b.cyl(0.02, 0.016, 1.62, 0.24, 0, 0.12, C.dark, { seg: 8, rz: 0.1, rx: -0.12 }); b.cyl(0.02, 0.016, 1.55, 0, 0, -0.2, C.dark, { seg: 8, rx: 0.16 });
    b.box(0.7, 0.98, 0.035, 0, 0.72, 0.03, '#d7dbe3', { r: 0.015, rx: -0.1 }); b.box(0.7, 0.05, 0.06, 0, 1.68, -0.02, C.navy, { r: 0.02, rx: -0.1 });
  },
  stage(b, it) { platform(b, 5, 3); }, smallStage(b, it) { platform(b, 3, 2); },
  door(b) {
    b.box(1, 0.05, 0.5, 0, 0, 0, C.navyDeep, { r: 0.022 });
    for (const x of [-0.45, 0.45]) b.box(0.11, 1.6, 0.16, x, 0.04, 0, C.navy, { r: 0.04 });
    b.torus(0.45, 0.075, 0, 1.6, 0, C.navy, { arc: Math.PI });
  },

  /* ---- La terrasse ---- */
  coffeeBar(b) {
    // Le comptoir : habillage de lattes, plateau de bois, liseré jaune.
    b.box(3.5, 0.98, 0.56, 0, 0, 0.1, C.navy, { r: 0.03 });
    for (let i = 0; i < 25; i++) b.box(0.115, 0.84, 0.03, (i - 12) * 0.138, 0.08, 0.39, i % 2 ? C.wood : C.woodLight, { r: 0.01 });
    b.box(3.62, 0.03, 0.72, 0, 0.965, 0.12, C.yellow, { r: 0.01 }); b.box(3.66, 0.055, 0.76, 0, 0.99, 0.12, C.woodLight, { r: 0.022 });
    // Le fond, ses étagères et sa vaisselle.
    b.box(3.4, 1.24, 0.05, 0, 0.98, -0.43, C.navyDeep, { r: 0.015 }); b.box(3.4, 2.1, 0.02, 0, 0.1, -0.462, C.navy, { r: 0 }); for (let i = 0; i < 24; i++) b.box(0.12, 2.06, 0.022, (i - 11.5) * 0.14, 0.12, -0.478, i % 2 ? C.wood : C.woodLight, { r: 0.008 });
    for (const y of [1.3, 1.66]) b.box(3.2, 0.035, 0.2, 0, y, -0.32, C.wood, { r: 0.01 });
    const cups = [C.white, C.yellow, '#e4603f', C.white, '#3f8f8a', C.white];
    for (let i = 0; i < 9; i++) { mug(b, -1.45 + i * 0.13, 1.335, -0.31, cups[i % 6]); if (i < 6) b.cyl(0.045, 0.045, 0.15, 0.5 + i * 0.17, 1.335, -0.32, ['#8a5a33', '#c98f4e', '#4a2f22'][i % 3], { seg: 12 }); if (i < 6) b.cyl(0.048, 0.048, 0.02, 0.5 + i * 0.17, 1.485, -0.32, C.metal, { seg: 12 }); }
    sprig(b, -1.35, 1.695, -0.32, 1.7); sprig(b, 1.4, 1.695, -0.32, 1.8);
    // La machine, le moulin.
    b.box(0.78, 0.4, 0.42, -0.95, 1.08, 0.06, C.metal, { r: 0.05, seg: 3 }); b.box(0.7, 0.06, 0.4, -0.95, 1.045, 0.08, C.dark, { r: 0.015 }); b.box(0.8, 0.05, 0.4, -0.95, 1.47, 0.04, C.dark, { r: 0.02 });
    b.box(0.6, 0.1, 0.012, -0.95, 1.32, 0.272, C.yellow, { r: 0.004 }); for (const x of [-1.13, -0.77]) { b.cyl(0.04, 0.045, 0.08, x, 1.21, 0.25, C.dark, { seg: 12 }); b.capsule(0.014, 0.12, x, 1.23, 0.34, C.black, { rx: Math.PI / 2 }); mug(b, x, 1.07, 0.25, C.white); }
    for (let i = 0; i < 5; i++) b.cyl(0.036, 0.03, 0.06, -1.2 + i * 0.12, 1.52, 0.04, C.white, { seg: 10 });
    b.box(0.17, 0.3, 0.2, -1.55, 1.045, 0.1, C.black, { r: 0.03 }); b.cyl(0.11, 0.05, 0.18, -1.55, 1.345, 0.1, '#6b4a34', { seg: 14 });
    // De quoi grignoter.
    b.cyl(0.03, 0.09, 0.12, 0.42, 1.045, 0.16, C.white, { seg: 14 }); b.disc(0.24, 0.025, 0.42, 1.16, 0.16, C.white); for (let i = 0; i < 6; i++) { const a = i * 1.047; b.torus(0.05, 0.026, 0.42 + Math.cos(a) * 0.13, 1.205, 0.16 + Math.sin(a) * 0.13, '#d99a4e', { arc: 3.6, rx: Math.PI / 2, rz: a }); }
    for (const x of [0.95, 1.2]) { b.cyl(0.085, 0.085, 0.2, x, 1.045, 0.08, '#e9d9b8', { seg: 14 }); b.cyl(0.088, 0.088, 0.03, x, 1.245, 0.08, C.woodDark, { seg: 14 }); }
    b.box(0.3, 0.02, 0.22, 1.5, 1.045, 0.22, C.dark, { r: 0.008 }); mug(b, 1.45, 1.065, 0.2, '#e4603f'); mug(b, 1.57, 1.065, 0.26, C.yellow);
    // L'auvent rayé.
    for (const x of [-1.72, 1.72]) { b.cyl(0.03, 0.03, 2.42, x, 0, -0.4, C.navy, { seg: 12 }); b.cyl(0.026, 0.026, 2.16, x, 0, 0.42, C.navy, { seg: 12 }); }
    const n = 11, w = 3.74 / n; for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * w, c = i % 2 ? C.cream : C.yellow; b.box(w + 0.002, 0.028, 1.3, x, 2.3, 0.1, c, { r: 0, rx: 0.24 }); b.box(w + 0.002, 0.13, 0.022, x, 2.05, 0.735, c, { r: 0 }); b.cyl(w / 2, w / 2, 0.022, x, 2.04, 0.735, c, { rx: Math.PI / 2, seg: 16 }); }
  },
  parasolTable(b, it) {
    b.disc(0.3, 0.06, 0, 0, 0, C.dark); b.cyl(0.028, 0.03, 2.42, 0, 0.04, 0, C.woodLight, { seg: 12 }); b.disc(0.56, 0.045, 0, 0.7, 0, C.white); b.torus(0.555, 0.012, 0, 0.722, 0, C.woodLight, { rx: Math.PI / 2 });
    mug(b, 0.3, 0.745, 0.16, C.yellow); mug(b, -0.22, 0.745, 0.3, C.white); mug(b, -0.3, 0.745, -0.18, '#e4603f'); b.disc(0.13, 0.015, 0.18, 0.745, -0.26, C.white); for (const a of [0.4, 2.4, 4.4]) b.torus(0.04, 0.02, 0.18 + Math.cos(a) * 0.05, 0.778, -0.26 + Math.sin(a) * 0.05, '#d99a4e', { arc: 3.4, rx: Math.PI / 2, rz: a });
    canopy(b, 1.34, 2.08, 0.42, hash(it.id) % 2 ? [C.yellow, C.cream] : ['#d2694b', C.cream]); b.ball(0.045, 0, 2.52, 0, C.woodDark);
  },
  bistroTable(b) {
    for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.5; b.box(0.3, 0.03, 0.05, Math.cos(a) * 0.14, 0.005, Math.sin(a) * 0.14, C.black, { r: 0.012, ry: -a }); } b.cyl(0.022, 0.03, 0.7, 0, 0.02, 0, C.black, { seg: 12 });
    b.disc(0.35, 0.03, 0, 0.715, 0, C.white); b.torus(0.348, 0.011, 0, 0.73, 0, C.yellow, { rx: Math.PI / 2 }); mug(b, 0.18, 0.745, 0.08, C.white); mug(b, -0.18, 0.745, -0.06, C.white);
    b.cyl(0.03, 0.04, 0.1, 0.01, 0.745, -0.14, '#a5bcb6', { seg: 12 }); for (let i = 0; i < 4; i++) { const a = i * 1.7; b.cyl(0.005, 0.005, 0.12, 0.01 + Math.cos(a) * 0.02, 0.83, -0.14 + Math.sin(a) * 0.02, C.leafDark, { seg: 5, rz: -Math.cos(a) * 0.3, rx: Math.sin(a) * 0.3 }); b.ball(0.026, 0.01 + Math.cos(a) * 0.045, 0.96, -0.14 + Math.sin(a) * 0.045, ['#ffde59', '#f0899b', '#ffffff', '#e4603f'][i], { seg: 8 }); }
  },
  gardenChair(b, it) {
    const c = gardenColor(it), d = shade(c, -0.06);
    for (const sx of [-1, 1]) { b.cyl(0.014, 0.014, 0.44, sx * 0.19, 0, 0.18, d, { seg: 8, rx: -0.1 }); b.cyl(0.014, 0.014, 0.86, sx * 0.19, 0, -0.2, d, { seg: 8, rx: 0.06 }); b.cyl(0.012, 0.012, 0.38, sx * 0.19, 0.24, -0.01, d, { seg: 6, rx: Math.PI / 2 }); }
    for (let i = 0; i < 5; i++) b.box(0.42, 0.02, 0.07, 0, 0.44, 0.165 - i * 0.085, c, { r: 0.008 });
    for (const y of [0.6, 0.7, 0.8]) b.box(0.42, 0.065, 0.018, 0, y, -0.225 - (y - 0.6) * 0.06, c, { r: 0.008, rx: -0.05 });
  },
  gardenCouch(b, it) {
    const f = gardenColor(it); for (const sx of [-1, 1]) { for (const z of [-0.32, 0.32]) b.box(0.06, 0.6, 0.06, sx * 0.86, 0, z, C.wood, { r: 0.014 }); b.box(0.08, 0.04, 0.76, sx * 0.86, 0.6, 0, C.woodLight, { r: 0.014 }); }
    for (const z of [-0.32, 0.32]) b.box(1.7, 0.08, 0.05, 0, 0.2, z, C.wood, { r: 0.014 }); for (let i = 0; i < 6; i++) b.box(1.68, 0.03, 0.09, 0, 0.25, -0.27 + i * 0.108, C.woodLight, { r: 0.01 }); for (let i = 0; i < 3; i++) b.box(1.7, 0.07, 0.03, 0, 0.42 + i * 0.12, -0.33, C.woodLight, { r: 0.01 });
    for (const x of [-0.41, 0.41]) { b.box(0.8, 0.14, 0.62, x, 0.28, 0.02, C.cream, { r: 0.06, seg: 3 }); b.box(0.78, 0.34, 0.14, x, 0.4, -0.24, C.cream, { r: 0.06, seg: 3, rx: -0.14 }); }
    b.box(0.34, 0.32, 0.12, -0.58, 0.43, -0.1, f, { r: 0.055, seg: 3, rx: -0.3, rz: 0.12 }); b.box(0.32, 0.3, 0.12, 0.6, 0.43, -0.1, shade(f, 0.12), { r: 0.055, seg: 3, rx: -0.3, rz: -0.1 });
  },
  bench(b) {
    for (const sx of [-1, 1]) { b.box(0.05, 0.42, 0.44, sx * 0.72, 0, 0.02, C.navy, { r: 0.016 }); b.box(0.05, 0.46, 0.05, sx * 0.72, 0.4, -0.22, C.navy, { r: 0.014, rx: -0.12 }); }
    for (let i = 0; i < 4; i++) b.box(1.76, 0.035, 0.105, 0, 0.42, 0.19 - i * 0.118, i % 2 ? C.wood : C.woodLight, { r: 0.012 }); for (let i = 0; i < 2; i++) b.box(1.76, 0.11, 0.03, 0, 0.56 + i * 0.15, -0.225 - i * 0.02, i ? C.woodLight : C.wood, { r: 0.012, rx: -0.12 });
  },
  firePit(b) {
    b.cyl(0.2, 0.26, 0.1, 0, 0, 0, C.dark, { seg: 24 }); b.loft([[0, 0.2, 0.2], [0.05, 0.3, 0.3], [0.2, 0.4, 0.4], [0.3, 0.43, 0.43], [0.31, 0.38, 0.38], [0.24, 0.33, 0.33]], 0, 0.1, 0, '#8a4b2d', { seg: 28 });
    for (let i = 0; i < 9; i++) { const a = i * 2.4, r = 0.08 + (i % 3) * 0.09; b.ball(0.07, Math.cos(a) * r, 0.33, Math.sin(a) * r, i % 3 ? '#3a3230' : '#ff7a2e', i % 3 ? { seg: 7, sy: 0.7 } : { seg: 7, sy: 0.7, m: GLOW, flat: true }); } for (let i = 0; i < 4; i++) b.cyl(0.035, 0.04, 0.46, Math.cos(i * 1.57) * 0.1, 0.24, Math.sin(i * 1.57) * 0.1, '#5a4132', { seg: 8, rz: Math.cos(i * 1.57) * 0.85, rx: -Math.sin(i * 1.57) * 0.85 });
  },
  tree(b, it) {
    const k = hash(it.id), rnd = (i) => (((k >>> (i % 13)) ^ (i * 2654435761)) >>> 0) % 1000 / 1000;
    b.loft([[0, 0.31, 0.31], [0.06, 0.34, 0.34], [0.5, 0.4, 0.4], [0.56, 0.41, 0.41], [0.565, 0.36, 0.36]], 0, 0, 0, k % 2 ? C.potWhite : C.navy, { n: 5, seg: 28, sub: 2 }); b.box(0.68, 0.02, 0.68, 0, 0.53, 0, '#4a3527', { r: 0.2 });
    let x = 0, z = 0; for (let i = 0; i < 6; i++) { b.cyl(0.055 - i * 0.004, 0.066 - i * 0.004, 0.24, x, 0.5 + i * 0.22, z, '#8a6a4c', { seg: 9, rz: (rnd(i) - 0.5) * 0.2 }); x += (rnd(i + 3) - 0.5) * 0.05; z += (rnd(i + 7) - 0.5) * 0.05; } for (const a of [0.3, 2.3, 4.4]) b.cyl(0.02, 0.035, 0.6, x + Math.cos(a) * 0.17, 1.65, z + Math.sin(a) * 0.17, '#8a6a4c', { seg: 7, rz: -Math.cos(a) * 0.62, rx: Math.sin(a) * 0.62 });
    for (let i = 0; i < 24; i++) { const t = i / 24, y = 1.95 + t * 1.05, a = i * 2.4, R = Math.sin(Math.PI * (0.18 + t * 0.78)) * 0.72, r = 0.27 + rnd(i) * 0.12; b.ball(r, x + Math.cos(a) * R, y, z + Math.sin(a) * R, [C.leaf, C.leafLight, C.leafDark, '#66ad72'][i % 4], { seg: 9, sy: 0.78, ry: a, flat: true }); }
  },
  planter(b, it) {
    b.box(1.8, 0.42, 0.46, 0, 0.03, 0, C.wood, { r: 0.02 }); for (let i = 0; i < 3; i++) b.box(1.82, 0.115, 0.48, 0, 0.04 + i * 0.135, 0, i % 2 ? C.wood : C.woodLight, { r: 0.012 }); b.box(1.7, 0.02, 0.36, 0, 0.44, 0, '#4a3527', { r: 0 });
    const k = hash(it.id) % 3, bloom = [['#f0899b', '#ffffff'], ['#a99ae0', '#c9bff0'], ['#ffde59', '#ff9f5b']][k];
    for (let i = 0; i < 16; i++) { const x = -0.78 + i * 0.104, z = ((i * 37) % 10 - 4.5) * 0.026, h = 0.12 + ((i * 53) % 10) * 0.018; b.ball(0.11, x, 0.5 + h * 0.4, z, [C.leaf, C.leafLight, C.leafDark][i % 3], { seg: 8, sy: 0.95 + h }); if (k === 1) { b.cyl(0.006, 0.006, 0.26, x, 0.54 + h, z, C.leafDark, { seg: 5 }); b.capsule(0.022, 0.1, x, 0.83 + h, z, bloom[i % 2], { sy: 1 }); } else for (const s of [-1, 1]) b.ball(0.036, x + s * 0.04, 0.6 + h * 0.9, z + s * 0.06, bloom[(i + (s > 0 ? 1 : 0)) % 2], { seg: 7 }); }
  },
};
// Mobilier de jardin : une teinte par tablée.
const GARDEN = ['#3f8f8a', '#ffde59', '#e4603f', '#f3ecdf'];
const gardenColor = (it) => GARDEN[hash(Math.round(it.x / 5) + '/' + Math.round(it.y / 4)) % GARDEN.length];
// Toile de parasol : huit pans, un lambrequin, un dessous plus sombre.
function canopy(b, R, y, h, cols) {
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, e = a + Math.PI / 4, P = (r, t, v) => [Math.cos(t) * r, v, Math.sin(t) * r], tri = (l) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(l.flat(), 3)); g.computeVertexNormals(); return g; };
    const top = P(0, 0, h), m0 = P(R * 0.55, a, h * 0.52), m1 = P(R * 0.55, e, h * 0.52), p = P(R, a, 0), q = P(R, e, 0), p2 = P(R * 1.005, a, -0.12), q2 = P(R * 1.005, e, -0.12), c = cols[i % 2];
    b.put(tri([top, m1, m0, m0, m1, q, m0, q, p, p, q, q2, p, q2, p2]), c, 0, y, 0, { flat: true }); b.put(tri([top, m0, m1, m0, q, m1, m0, p, q, p, q2, q, p, p2, q2]), shade(c, -0.1), 0, y - 0.004, 0, { flat: true }); b.box(Math.hypot(R, h) * 0.97, 0.014, 0.014, Math.cos(a) * R * 0.5, y + h * 0.5 - 0.03, Math.sin(a) * R * 0.5, C.woodLight, { r: 0, ry: -a, rz: -Math.atan(h / R) });
  }
}

// Un tapis tissé : liseré, champ central, rayures fines aux deux bouts, franges.
const RUG = { m: [1, 0], r: 0, flat: true };
function rug(b, s, it) {
  const f = ['#dcbd90', '#a5bcb6', '#cf987d', '#aeaacd'][hash(it.id) % 4], hi = shade(f, 0.1), lo = shade(f, -0.08), w = s - 0.2, d = s - 0.44;
  b.box(w, 0.016, d, 0, 0.004, 0, f, { r: 0.008, seg: 1, flat: true, m: RUG.m });
  const L = 0.0205; // les motifs se touchent sans jamais se recouvrir : rien ne scintille
  for (const k of [-1, 1]) {
    b.box(w - 0.3, 0.003, 0.05, 0, L, k * (d / 2 - 0.15), hi, RUG); b.box(0.05, 0.003, d - 0.35, k * (w / 2 - 0.15), L, 0, hi, RUG);
    for (let i = 0; i < 3; i++) b.box(w - 0.62, 0.003, i === 1 ? 0.1 : 0.035, 0, L, k * (d / 2 - 0.36 - i * 0.1), i === 1 ? lo : hi, RUG);
    for (let i = 0, n = Math.round(w / 0.07); i < n; i++) b.box(0.028, 0.006, 0.1, -w / 2 + 0.035 + i * (w - 0.07) / (n - 1), 0.004, k * (d / 2 + 0.045), hi, RUG);
  }
}
function platform(b, w, d) {
  b.box(w, 0.27, d, 0, 0, 0, C.navy, { r: 0.05, seg: 2 });
  // Vraies lames, une teinte chacune, joints en creux.
  const n = Math.round(d / 0.3), pd = (d - 0.06) / n, tones = ['#c08e58', '#b98652', '#c79663', '#b4814c'];
  b.box(w - 0.06, 0.04, d - 0.06, 0, 0.25, 0, '#7d5530', { r: 0.02 });
  for (let i = 0; i < n; i++) { const z = -d / 2 + 0.03 + pd * (i + 0.5), cut = ((i * 37) % 100 / 100 - 0.5) * (w - 2.2); for (const [x0, x1] of [[-w / 2 + 0.03, cut], [cut, w / 2 - 0.03]]) b.box(x1 - x0 - 0.008, 0.02, pd - 0.01, (x0 + x1) / 2, 0.281, z, tones[(i * 3 + (x0 < cut - 0.01 ? 0 : 1)) % 4], { r: 0.004, seg: 1, flat: true, m: [0.42, 0] }); }
  b.box(w - 0.3, 0.03, 0.02, 0, 0.125, d / 2 - 0.004, C.yellow, { r: 0, flat: true, m: GLOW }); for (const k of [-1, 1]) b.box(0.02, 0.03, d - 0.3, k * (w / 2 - 0.004), 0.125, 0, C.yellow, { r: 0, flat: true, m: GLOW });
}

// Surface d'affichage d'un tableau ou d'un écran : [largeur, hauteur, y du centre, z, inclinaison]
export const SURFACES = {
  screen: [2.5, 1.4, 1.38, 0.0465, 0], whiteboard: [1.78, 1.12, 1.28, 0.027, 0], postItBoard: [1.78, 1.14, 1.28, 0.032, 0], flipchart: [0.66, 0.92, 1.2, 0.056, -0.1],
};

const geoCache = new Map();
export function furnitureGeometry(item) {
  // Deux chaises de même tissu partagent leur géométrie.
  const variant = /^garden/.test(item.type) ? gardenColor(item) : /chair|pouf|couch/.test(item.type) ? fabricOf(item) : /desk|roundTable|plant|bookshelf|arpet|tree|parasol/.test(item.type) ? hash(item.id) % 12 : '';
  const key = item.type + variant;
  if (!geoCache.has(key)) {
    const b = new Build();
    (SHAPES[item.type] || ((x) => x.box(0.8, 0.8, 0.8, 0, 0, 0, C.metal)))(b, item);
    geoCache.set(key, b.geometry());
  }
  return geoCache.get(key);
}
