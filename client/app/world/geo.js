// Assembleur de formes : tout un meuble devient un seul maillage coloré par
// sommet, donc un seul appel de rendu.

import * as THREE from '../../vendor/three/three.module.min.js';

// Finition d'une couleur : [rugosité, métal]. Tout ce qui n'est pas listé est mat satiné.
export const FINISH = new Map();
export const GLOW = [1, -1]; // se voit même dans le noir
export const finish = (color, rough, metal) => { FINISH.set(new THREE.Color(color).getHex(), [rough, metal || 0]); return color; };
const SATIN = [0.62, 0];

const cache = new Map();
const memo = (key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), EU = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3(), V = new THREE.Vector3(), N = new THREE.Matrix3(), COL = new THREE.Color();

// Boîte aux arêtes arrondies.
function roundedBox(w, h, d, r, seg) {
  const n = seg * 2 + 1;
  r = Math.min(w / 2, h / 2, d / 2, r);
  const g = new THREE.BoxGeometry(1, 1, 1, n, n, n), p = g.attributes.position, m = g.attributes.normal;
  const box = [w / 2 - r, h / 2 - r, d / 2 - r], half = 0.5 / n;
  for (let i = 0; i < p.count; i++) {
    V.fromBufferAttribute(p, i);
    const s = [Math.sign(V.x), Math.sign(V.y), Math.sign(V.z)];
    V.set(V.x - s[0] * half, V.y - s[1] * half, V.z - s[2] * half).normalize();
    p.setXYZ(i, box[0] * s[0] + V.x * r, box[1] * s[1] + V.y * r, box[2] * s[2] + V.z * r);
    m.setXYZ(i, V.x, V.y, V.z);
  }
  return g;
}

const spline = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
function loftGeometry(R, n, seg, sub) {
  const rows = [];
  for (let i = 0; i < R.length - 1; i++) for (let k = 0; k < sub; k++) {
    const a = R[Math.max(0, i - 1)], b = R[i], c = R[i + 1], d = R[Math.min(R.length - 1, i + 2)], t = k / sub;
    rows.push([0, 1, 2, 3, 4].map((j) => { const v = spline(a[j] || 0, b[j] || 0, c[j] || 0, d[j] || 0, t); return j === 1 || j === 2 ? Math.max(0.001, v) : v; }));
  }
  rows.push([0, 1, 2, 3, 4].map((j) => R[R.length - 1][j] || 0));
  const p = [], idx = [], e = 2 / n;
  for (const [y, rx, rz, ox, oz] of rows) for (let s = 0; s < seg; s++) {
    const a = (s / seg) * Math.PI * 2, c = Math.cos(a), i = Math.sin(a);
    p.push(ox + Math.sign(i) * Math.pow(Math.abs(i), e) * rx, y, oz + Math.sign(c) * Math.pow(Math.abs(c), e) * rz);
  }
  for (let r = 0; r < rows.length - 1; r++) for (let s = 0; s < seg; s++) { const a = r * seg + s, b = r * seg + (s + 1) % seg; idx.push(a, b, a + seg, b, b + seg, a + seg); }
  for (const [r, up] of [[0, false], [rows.length - 1, true]]) {
    const at = p.length / 3; p.push(rows[r][3], rows[r][0], rows[r][4]);
    for (let s = 0; s < seg; s++) { const a = r * seg + s, b = r * seg + (s + 1) % seg; if (up) idx.push(at, a, b); else idx.push(at, b, a); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

export class Build {
  constructor(opts) {
    this.o = Object.assign({ ao: 0.24, aoHeight: 0.7, seg: 2 }, opts);
    this.p = []; this.n = []; this.c = []; this.i = []; this.b = []; this.b2 = []; this.w = []; this.f = [];
    this.bone = 0;
    this.root = new THREE.Matrix4();
  }

  // Ajoute une géométrie quelconque. pos = centre.
  put(g, color, x, y, z, o) {
    o = o || {};
    Q.setFromEuler(EU.set(o.rx || 0, o.ry || 0, o.rz || 0, 'YXZ'));
    M.compose(P.set(x, y, z), Q, S.set(o.sx || 1, o.sy || 1, o.sz || 1)).premultiply(this.root);
    N.getNormalMatrix(M);
    COL.set(color);
    const fin = o.m || FINISH.get(COL.getHex()) || this.o.m || SATIN;
    const base = this.p.length / 3, pa = g.attributes.position, na = g.attributes.normal;
    for (let i = 0; i < pa.count; i++) {
      V.fromBufferAttribute(pa, i).applyMatrix4(M);
      this.p.push(V.x, V.y, V.z);
      // Assombrit le bas : fausse occlusion, gratuite.
      const k = this.o.ao && !o.flat ? 1 - this.o.ao * (1 - Math.min(1, Math.max(0, V.y) / this.o.aoHeight)) : 1;
      this.c.push(COL.r * k, COL.g * k, COL.b * k);
      V.fromBufferAttribute(na, i).applyMatrix3(N).normalize();
      this.n.push(V.x, V.y, V.z);
      // o.skin(x, y, z) → [os voisin, part de l'os courant] : les articulations plient sans cassure.
      const sk = o.skin && o.skin(this.p[this.p.length - 3], this.p[this.p.length - 2], this.p[this.p.length - 1]);
      this.b.push(this.bone); this.b2.push(sk ? sk[0] : 0); this.w.push(sk ? sk[1] : 1); this.f.push(fin[0], fin[1]);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.i.push(base + g.index.getX(i));
    else for (let i = 0; i < pa.count; i++) this.i.push(base + i);
    return this;
  }

  // y = dessous de la forme : on pose les choses les unes sur les autres.
  box(w, h, d, x, y, z, color, o) {
    o = o || {};
    const r = o.r === undefined ? Math.min(0.03, w / 2, h / 2, d / 2) : o.r, seg = o.seg || this.o.seg;
    const g = r ? memo(`b${w},${h},${d},${r},${seg}`, () => roundedBox(w, h, d, r, seg)) : memo(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d));
    return this.put(g, color, x, y + h / 2, z, o);
  }
  cyl(rt, rb, h, x, y, z, color, o) {
    o = o || {};
    return this.put(memo(`c${rt},${rb},${h},${o.seg || 20},${o.open || 0}`, () => new THREE.CylinderGeometry(rt, rb, h, o.seg || 20, 1, !!o.open)), color, x, y + h / 2, z, o);
  }
  // Disque à bord arrondi (plateaux de table, poufs…)
  disc(r, h, x, y, z, color, o) {
    const e = Math.min(h / 2, 0.05);
    const g = memo(`d${r},${h}`, () => {
      const pts = [new THREE.Vector2(0, 0), new THREE.Vector2(r - e, 0)];
      for (let i = 0; i <= 5; i++) { const a = -Math.PI / 2 + (i / 5) * Math.PI / 2; pts.push(new THREE.Vector2(r - e + Math.cos(a) * e, e + Math.sin(a) * e)); }
      for (let i = 0; i <= 5; i++) { const a = (i / 5) * Math.PI / 2; pts.push(new THREE.Vector2(r - e + Math.cos(a) * e, h - e + Math.sin(a) * e)); }
      pts.push(new THREE.Vector2(0, h));
      return new THREE.LatheGeometry(pts, 32);
    });
    return this.put(g, color, x, y, z, o);
  }
  ball(r, x, y, z, color, o) {
    const s = (o && o.seg) || 14;
    return this.put(memo(`s${r},${s}`, () => new THREE.SphereGeometry(r, s, Math.ceil(s * 0.75))), color, x, y, z, o);
  }
  capsule(r, len, x, y, z, color, o) {
    return this.put(memo(`k${r},${len}`, () => new THREE.CapsuleGeometry(r, len, 5, 12)), color, x, y, z, o);
  }
  torus(R, r, x, y, z, color, o) {
    return this.put(memo(`t${R},${r},${(o && o.arc) || 0}`, () => new THREE.TorusGeometry(R, r, 8, 24, (o && o.arc) || Math.PI * 2)), color, x, y, z, o);
  }

  // Volume lissé entre des anneaux [y, rayon x, rayon z, décalage x, décalage z],
  // de bas en haut. n = 2 : ovale, plus grand : plus carré.
  loft(rings, x, y, z, color, o) {
    o = o || {};
    const n = o.n || 2, seg = o.seg || 22, sub = o.sub || 3;
    return this.put(memo('l' + JSON.stringify([rings, n, seg, sub]), () => loftGeometry(rings, n, seg, sub)), color, x, y, z, o);
  }

  geometry(skinned) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('fin', new THREE.Float32BufferAttribute(this.f, 2));
    if (skinned) {
      const n = this.b.length, si = new Uint8Array(n * 4), sw = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { si[i * 4] = this.b[i]; si[i * 4 + 1] = this.b2[i]; sw[i * 4] = this.w[i]; sw[i * 4 + 1] = 1 - this.w[i]; }
      g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    }
    g.setIndex(this.i);
    return g;
  }
}
