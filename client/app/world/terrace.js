// La terrasse : le deck, le jardin qui l'entoure, les guirlandes. Tout ce qui
// est ici est du décor, hors de portée des pas. Le mobilier, lui, est du vrai
// mobilier : il se déplace comme le reste.

import * as THREE from '../../vendor/three/three.module.min.js';
import { Build, GLOW } from './geo.js';
import { C } from './palette.js';
import { solid } from './materials.js';
import { clamp, damp } from '../util.js';

const GRASS = ['#8cbf6e', '#7db262', '#9bcb7b'], BLOOM = ['#f0899b', '#ffde59', '#ffffff', '#a99ae0', '#ff9f5b'], LEAF = [C.leaf, C.leafLight, C.leafDark, '#66ad72'];
const FRONT = 1.9, SIDE = 1.9; // largeur de jardin autour du deck

// Lames de teck, dans le sens de la longueur, avec leurs joints et leurs vis.
function deckTexture() {
  const S = 1024, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'), rows = 14, h = S / rows;
  let s = 11; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647), tone = ['#c08a5a', '#b57f50', '#c79263', '#ad7748', '#bb8555'];
  for (let r = 0; r < rows; r++) {
    const cut = rnd() * S;
    for (const x of [cut - S, cut]) {
      g.fillStyle = tone[Math.floor(rnd() * tone.length)]; g.fillRect(x, r * h, S, h); g.strokeStyle = '#7d5331'; g.lineWidth = 1.5;
      for (let k = 0; k < 5; k++) { const y = r * h + 8 + rnd() * (h - 16); g.globalAlpha = 0.1 + rnd() * 0.14; g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + S * 0.3, y + rnd() * 8 - 4, x + S * 0.6, y + rnd() * 8 - 4, x + S, y); g.stroke(); }
      g.globalAlpha = 0.5; g.fillStyle = '#4b2f1c'; g.fillRect(x, r * h, 3, h); for (const d of [12, S - 12]) for (const e of [0.26, 0.74]) { g.beginPath(); g.arc(x + d, r * h + h * e, 2.4, 0, 7); g.fill(); } g.globalAlpha = 1;
    }
    g.fillStyle = '#3d2718'; g.globalAlpha = 0.75; g.fillRect(0, r * h, S, 4.5); g.globalAlpha = 0.22; g.fillStyle = '#ffe3bd'; g.fillRect(0, r * h + 4.5, S, 2); g.globalAlpha = 1;
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
let haloTex = null;
function halo() {
  if (haloTex) return haloTex;
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 1, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,.5)'); r.addColorStop(0.6, 'rgba(255,255,255,.13)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return haloTex = new THREE.CanvasTexture(c);
}

export class Garden {
  constructor(box, gs, lit, low) {
    this.low = low; this.bright = 1; this.near = 1;
    this.group = new THREE.Group(); this.box = box; this.tall = []; this.shades = [];
    let s = 97; const rnd = this.rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647), z = box.zone, x0 = z.x0, x1 = z.x1, y0 = z.y0, y1 = z.y1, wall = y0 + 0.28;
    const P = this.plot = { x0: x0 - SIDE, x1: x1 + SIDE, y0: wall, y1: y1 + FRONT }, w = P.x1 - P.x0, h = P.y1 - P.y0, cx = (P.x0 + P.x1) / 2, cz = (P.y0 + P.y1) / 2;

    // Le terrain : herbe, terre, puis le même socle marine que le reste.
    const b = new Build({ ao: 0 });
    b.box(w, 0.12, h, cx, -0.15, cz, GRASS[0], { r: 0.05, seg: 2 }); b.box(w - 0.02, 0.26, h - 0.02, cx, -0.4, cz, '#8a6548', { r: 0.1, seg: 3 }); b.box(w - 0.1, 0.26, h - 0.1, cx, -0.63, cz, C.navy, { r: 0.08, seg: 3 });
    for (let i = 0; i < 26; i++) { const q = 0.25 + rnd() * 0.5, [px, pz] = this._spot(q * 1.3 + 0.1); b.disc(q, 0.012, px, -0.034, pz, GRASS[1 + i % 2], { flat: true, sx: 1.3 }); } // l'herbe n'est jamais d'un seul vert
    // Le deck et sa bordure.
    const tex = deckTexture(), g = new THREE.PlaneGeometry(x1 - x0, y1 - y0).rotateX(-Math.PI / 2), uv = g.attributes.uv, p = g.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) + x0) / 3.2, -(p.getZ(i) + y0) / 3.2);
    const deck = this.deck = new THREE.Mesh(g, low ? new THREE.MeshLambertMaterial({ map: tex }) : new THREE.MeshStandardMaterial({ map: tex, roughness: 0.72, metalness: 0, envMapIntensity: 0.5 })); deck.position.set((x0 + x1) / 2, 0.001, (y0 + y1) / 2); deck.receiveShadow = true; this.group.add(deck);
    for (const [bx, bz, bw, bd] of [[(x0 + x1) / 2, y1 + 0.06, x1 - x0 + 0.24, 0.12], [x0 - 0.06, (wall + y1) / 2, 0.12, y1 - wall], [x1 + 0.06, (wall + y1) / 2, 0.12, y1 - wall]]) b.box(bw, 0.1, bd, bx, -0.08, bz, '#8f6038', { r: 0.02 });

    // Bas devant, plus haut au fond : rien ne cache la terrasse.
    const f = new Build({ ao: 0.35, aoHeight: 0.4 });
    this._hedge(f, x0 + 0.2, y1 + 0.72, x1 - 0.2, y1 + 0.72, 0.44); this._hedge(f, x1 + 0.74, wall + 0.6, x1 + 0.74, y1 + 0.3, 0.44); this._hedge(f, x0 - 0.74, wall + 0.6, x0 - 0.74, y1 + 0.3, 0.6);
    this._bed(f, x0, y1 + 1.35, x1, y1 + 1.35, 46); this._bed(f, x1 + 1.38, wall + 0.5, x1 + 1.38, y1 + 1.2, 20); this._bed(f, x0 - 1.4, wall + 0.5, x0 - 1.4, y1 + 1.2, 16);
    this._tufts(f, low ? 90 : 240);
    for (const [px, pz, r] of [[x1 + 1, y1 + 1, 0.42], [x0 - 0.9, y1 + 0.95, 0.5], [x1 + 1.05, wall + 0.45, 0.4]]) this._bush(f, px, pz, r);
    for (const [px, pz, r] of [[x1 + 1.35, y1 - 2.4, 0.26], [x0 + 5.2, y1 + 1.5, 0.22], [x1 - 4, y1 + 1.52, 0.27]]) f.ball(r, px, 0.02, pz, '#a9a79f', { seg: 9, sy: 0.6, ry: px }); // trois pierres
    this._strings(b, x0, x1, wall, y1);
    const n = Math.max(2, Math.round((x1 - x0) / 5)); this.lights = []; for (let i = 0; i < n; i++) this.lights.push({ cx: x0 + (x1 - x0) * (i + 0.5) / n, cy: y0 + (y1 - y0) * (i % 2 ? 0.7 : 0.3) }); // ce que les guirlandes éclairent
    const ground = new THREE.Mesh(b.geometry(), lit), green = new THREE.Mesh(f.geometry(), lit); ground.receiveShadow = green.receiveShadow = green.castShadow = true; this.group.add(ground, green);

    // Les grands arbres, à l'ouest : ils se font petits quand on tourne autour.
    for (const [px, pz, k] of [[x0 - 1.05, y0 + 2.4, 1], [x0 - 1.15, y0 + 5.6, 1.18], [x0 - 0.7, y1 + 1.1, 0.9]]) this._tree(px, pz, k, lit);
  }
  // Un point du jardin, hors du deck.
  _spot(m) { const P = this.plot, z = this.box.zone; for (let i = 0; i < 30; i++) { const x = P.x0 + m + this.rnd() * (P.x1 - P.x0 - 2 * m), y = P.y0 + m + this.rnd() * (P.y1 - P.y0 - 2 * m); if (x < z.x0 - 0.2 || x > z.x1 + 0.2 || y > z.y1 + 0.2) return [x, y]; } return [P.x0 + 0.4, P.y1 - 0.4]; }
  _hedge(b, ax, ay, bx, by, h) {
    const L = Math.hypot(bx - ax, by - ay), n = Math.round(L / 0.24), across = Math.abs(bx - ax) > Math.abs(by - ay), r = this.rnd;
    b.box(across ? L : 0.42, h - 0.06, across ? 0.42 : L, (ax + bx) / 2, -0.04, (ay + by) / 2, C.leafDark, { r: 0.1, seg: 2 });
    for (let i = 0; i <= n; i++) for (const s of [-1, 1]) { const t = i / n, j = s * (0.1 + r() * 0.05); b.ball(0.15 + r() * 0.05, ax + (bx - ax) * t + (across ? r() * 0.08 : j), h - 0.12 + r() * 0.06, ay + (by - ay) * t + (across ? j : r() * 0.08), LEAF[(i + (s > 0 ? 2 : 0)) % 4], { seg: 7, sy: 0.85, flat: true }); }
    this.shades.push({ cx: (ax + bx) / 2, cy: (ay + by) / 2, w: across ? L : 0.5, h: across ? 0.5 : L });
  }
  _bed(b, ax, ay, bx, by, n) {
    const r = this.rnd;
    for (let i = 0; i < n; i++) {
      const t = (i + r()) / n, x = ax + (bx - ax) * t + (r() - 0.5) * 0.3, z = ay + (by - ay) * t + (r() - 0.5) * 0.34, h = 0.16 + r() * 0.2, c = BLOOM[Math.floor(t * 9 + r() * 1.4) % 5];
      b.ball(0.1 + r() * 0.05, x, 0.02, z, LEAF[i % 4], { seg: 6, sy: 0.8 });
      for (let k = 0; k < 3; k++) { const a = k * 2.1 + i, px = x + Math.cos(a) * 0.08, pz = z + Math.sin(a) * 0.08, y = h * (0.75 + k * 0.14); b.cyl(0.007, 0.007, y + 0.03, px, -0.03, pz, C.leafDark, { seg: 4 }); b.ball(0.042, px, y, pz, c, { seg: 6, sy: 0.75, flat: true }); }
    }
  }
  _tufts(b, n) { for (let i = 0; i < n; i++) { const [x, z] = this._spot(0.15), c = GRASS[i % 3]; for (let k = 0; k < 3; k++) b.cyl(0.002, 0.014, 0.1 + this.rnd() * 0.08, x + (k - 1) * 0.03, -0.035, z + (k % 2) * 0.03, c, { seg: 4, rz: (k - 1) * 0.35, flat: true }); } }
  _bush(b, x, z, r) { for (let i = 0; i < 11; i++) { const a = i * 2.4, q = r * 0.62 * Math.sqrt(i / 11); b.ball(r * (0.42 + this.rnd() * 0.16), x + Math.cos(a) * q, r * (0.75 - i * 0.03), z + Math.sin(a) * q, LEAF[i % 4], { seg: 8, sy: 0.9 }); } this.shades.push({ cx: x, cy: z, w: r * 2, h: r * 2, round: true }); }
  _tree(x, z, k, lit) {
    const b = new Build({ ao: 0.3, aoHeight: 0.6 }), r = this.rnd, H = 1.5 * k; let ox = 0, oz = 0;
    for (let i = 0; i < 6; i++) { b.cyl(0.085 - i * 0.008, 0.1 - i * 0.008, H / 5.5, ox, -0.04 + i * H / 6, oz, '#8a6a4c', { seg: 9, rz: (r() - 0.5) * 0.16 }); ox += (r() - 0.5) * 0.06; oz += (r() - 0.5) * 0.06; }
    for (const a of [0.4, 2.5, 4.6]) b.cyl(0.02, 0.045, 0.7 * k, ox + Math.cos(a) * 0.2 * k, H * 0.82, oz + Math.sin(a) * 0.2 * k, '#8a6a4c', { seg: 7, rz: -Math.cos(a) * 0.6, rx: Math.sin(a) * 0.6 });
    for (let i = 0; i < 34; i++) { const t = i / 34, y = H * 1.05 + t * 1.35 * k, a = i * 2.4, R = Math.sin(Math.PI * (0.16 + t * 0.8)) * 0.88 * k; b.ball((0.3 + r() * 0.14) * k, ox + Math.cos(a) * R, y, oz + Math.sin(a) * R, LEAF[i % 4], { seg: 9, sy: 0.8, ry: a, flat: true }); }
    const m = new THREE.Mesh(b.geometry(), lit), g = new THREE.Group(); m.castShadow = m.receiveShadow = true; g.add(m); g.position.set(x, 0, z); this.group.add(g); this.tall.push({ g, k: null, nx: 1, nz: 0 }); this.shades.push({ cx: x, cy: z, w: 1.5 * k, h: 1.5 * k, round: true, soft: true });
  }
  // Guirlandes tendues entre des mâts fins, avec un vrai creux au milieu.
  _strings(b, x0, x1, y0, y1) {
    const m = 0.24, T = 2.75, mid = (x0 + x1) / 2, w = new Build({ ao: 0 }), S = { nw: [x0 - m, y0 + 0.12], ne: [x1 + m, y0 + 0.12], sw: [x0 - m, y1 + m], se: [x1 + m, y1 + m], s: [mid, y1 + m] }, bulbs = [];
    for (const [x, z] of Object.values(S)) { b.cyl(0.024, 0.03, T + 0.06, x, -0.04, z, C.navy, { seg: 9 }); b.ball(0.042, x, T + 0.03, z, C.yellow, { seg: 9 }); b.cyl(0.07, 0.09, 0.05, x, -0.04, z, C.navyDeep, { seg: 12 }); }
    for (const [a, c] of [['nw', 'sw'], ['sw', 's'], ['s', 'se'], ['se', 'ne']]) {
      const A = S[a], Z = S[c], L = Math.hypot(Z[0] - A[0], Z[1] - A[1]), sag = Math.min(0.62, L * 0.055), at = (t) => new THREE.Vector3(A[0] + (Z[0] - A[0]) * t, T - sag * 4 * t * (1 - t), A[1] + (Z[1] - A[1]) * t), pts = []; for (let i = 0; i <= 12; i++) pts.push(at(i / 12));
      const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 18, 0.007, 4); w.put(tube, C.dark, 0, 0, 0, { flat: true }); tube.dispose();
      const n = Math.round(L / 0.62); for (let i = 1; i < n; i++) { const q = at(i / n); w.cyl(0.012, 0.016, 0.04, q.x, q.y - 0.05, q.z, C.black, { seg: 6 }); w.ball(0.036, q.x, q.y - 0.08, q.z, ['#ffe2a0', '#ffe2a0', '#ffd27a'][i % 3], { seg: 8, m: GLOW, flat: true }); bulbs.push(q.x, q.y - 0.08, q.z); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(bulbs, 3));
    this.glow = new THREE.Points(g, new THREE.PointsMaterial({ map: halo(), color: '#ffc46b', size: 2.7, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); this.glow.renderOrder = 7;
    this.wires = new THREE.Mesh(w.geometry(), solid({ transparent: true }, this.low)); this.wires.renderOrder = 7; this.group.add(this.wires, this.glow);
  }
  dispose() { this.deck.material.map.dispose(); this.deck.material.dispose(); this.glow.material.dispose(); this.wires.material.dispose(); }
  light(theme) { this.bright = 0.1 + 0.9 * theme.glow; }
  // view : hauteur de vue en mètres. De tout près, les guirlandes s'effacent devant les visages.
  update(back, view, dt) {
    const n = clamp((view - 5.5) / 4, 0.12, 1); this.near = damp(this.near, n, 8, dt); this.wires.material.opacity = this.near; this.glow.material.opacity = this.bright * this.near;
    for (const t of this.tall) { const k = 0.24 + 0.76 * back(t.nx, t.nz); t.k = t.k === null ? k : damp(t.k, k, 7, dt); t.g.scale.setScalar(t.k); } }
}
