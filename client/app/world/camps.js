// Débat mouvant, côté sol : deux ou trois camps teintés, des lignes de terrain,
// et le compte peint en grand là où aucun meuble ne le cache.

import * as THREE from '../../vendor/three/three.module.min.js';
import { damp } from '../util.js';

export const CAMP_COLORS = { left: '#3f74ff', middle: '#ffde59', right: '#ff7a45' };
const W = 6.4, D = 3.2, K = 160; // étiquette : mètres, et points par mètre

export class Camps {
  constructor() { this.group = new THREE.Group(); this.group.visible = false; this.list = []; this.k = 0; this.on = false; }

  set(camps, world) {
    if (!camps) { this.on = false; return; }
    this.clear(); this.on = true; this.world = world; this.group.visible = true;
    const flat = (w, d, mat) => new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), mat);
    for (const c of camps) {
      const w = c.x1 - c.x0, h = c.y1 - c.y0, tint = flat(w, h, new THREE.MeshBasicMaterial({ color: CAMP_COLORS[c.id], transparent: true, opacity: 0, depthWrite: false, toneMapped: false })); tint.position.set((c.x0 + c.x1) / 2, 0.024, (c.y0 + c.y1) / 2); tint.renderOrder = 2; tint.userData.max = c.id === 'middle' ? 0.24 : 0.34;
      const cv = document.createElement('canvas'); cv.width = W * K; cv.height = D * K; const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
      const label = flat(W, D, new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, toneMapped: false })); label.renderOrder = 4; label.position.y = 0.032; label.userData.max = 1;
      this.group.add(tint, label); this.list.push({ c, tint, label, cv, tex, n: 0, pop: 0 });
    }
    // Lignes de terrain entre les camps, en tirets.
    for (const c of camps.slice(1)) for (let y = c.y0 + 0.35; y < c.y1 - 0.3; y += 0.9) { const l = flat(0.1, 0.5, this.line || (this.line = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false, toneMapped: false }))); l.position.set(c.x0, 0.03, y + 0.2); l.renderOrder = 3; this.group.add(l); }
    this.turn = null; for (const q of this.list) this._paint(q); this.move();
  }
  count(n) { for (const q of this.list) if (q.n !== n[q.c.id]) { q.n = n[q.c.id]; q.pop = 1; this._paint(q); } }
  move() { this.turn = null; } // le mobilier a bougé : les étiquettes cherchent une autre place

  // La plus grande zone dégagée du camp, au plus près de son centre.
  _spot(c, turned) {
    const s = this.world.space, w = turned ? D : W, d = turned ? W : D, cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2; let best = { x: cx, y: cy, k: -1e9 };
    for (let x = c.x0 + w / 2 + 0.2; x <= Math.max(c.x0 + w / 2 + 0.2, c.x1 - w / 2 - 0.2); x += 0.5) for (let y = c.y0 + d / 2 + 0.4; y <= c.y1 - d / 2 - 0.4; y += 0.5) {
      let bad = 0; for (let i = 0; i <= 8; i++) for (let j = 0; j <= 4; j++) { const px = x + (i / 8 - 0.5) * w, py = y + (j / 4 - 0.5) * d; if (!s.isFree(px, py) || s.stageAt(px, py)) bad++; }
      const k = -bad * 1.4 - Math.hypot(x - cx, y - cy) * 0.35; if (k > best.k) best = { x, y, k };
    }
    return best;
  }
  _paint(q) {
    const g = q.cv.getContext('2d'), w = q.cv.width, h = q.cv.height; g.clearRect(0, 0, w, h); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    const write = (t, y, size, font) => { g.font = `800 ${size}px ${font}`; g.strokeStyle = 'rgba(10,18,40,.55)'; g.lineWidth = size * 0.09; g.strokeText(t, w / 2, y); g.fillStyle = '#fff'; g.fillText(t, w / 2, y); };
    write(String(q.n), h * 0.36, h * 0.58, 'Poppins, sans-serif'); let size = h * 0.2; g.font = `800 ${size}px Poppins, sans-serif`; const tw = g.measureText(q.c.name).width; if (tw > w * 0.94) size *= w * 0.94 / tw; write(q.c.name, h * 0.8, size, 'Poppins, sans-serif'); q.tex.needsUpdate = true;
  }
  update(dt, az) {
    if (!this.group.visible) return; this.k = damp(this.k, this.on ? 1 : 0, 5, dt); if (!this.on && this.k < 0.01) { this.clear(); this.group.visible = false; return; }
    const turn = Math.round((az - Math.PI / 4) / (Math.PI / 2)); // les chiffres se tournent vers celui qui regarde
    if (turn !== this.turn) { this.turn = turn; for (const q of this.list) { const p = this._spot(q.c, !!(turn & 1)); q.label.position.x = p.x; q.label.position.z = p.y; q.label.rotation.y = turn * Math.PI / 2; } }
    for (const q of this.list) { q.tint.material.opacity = q.tint.userData.max * this.k; q.label.material.opacity = 0.96 * this.k; q.pop = damp(q.pop, 0, 7, dt); q.label.scale.setScalar(1 + q.pop * 0.16); } if (this.line) this.line.opacity = 0.75 * this.k;
  }
  clear() { for (const m of [...this.group.children]) { this.group.remove(m); m.geometry.dispose(); if (m.material !== this.line) { if (m.material.map) m.material.map.dispose(); m.material.dispose(); } } this.list = []; }
}
