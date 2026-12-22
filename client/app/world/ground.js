// Ce qui se pose au sol sans être du mobilier : ombres de contact, taches de
// soleil, flaques de lumière des lampes, ombre portée de la maquette.

import * as THREE from 'three';

const { Space, Environments } = window.INSUFFLE;
const DEFS = Environments.furnitureTypes;
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h || w; return c; };

// Ce qui touche le sol, et avec quel poids. [marge intérieure, noirceur]
const WEIGHT = { chair: [0.06, 0.34], pouf: [0, 0.6], couch: [0, 0.62], desk: [0.02, 0.4], standingDesk: [0.05, 0.3], roundTable: [0.02, 0.36], workTable: [0.05, 0.4], largeTable: [0.08, 0.38], highTable: [0.08, 0.4], coffeeTable: [0.02, 0.42], plant: [0.12, 0.6], palmTree: [0.2, 0.55], lamp: [0.1, 0.32], bookshelf: [0, 0.65], screen: [0.1, 0.42], whiteboard: [0.05, 0.3], postItBoard: [0.05, 0.3], flipchart: [0.08, 0.3], stage: [0, 0.62], smallStage: [0, 0.62], podium: [0.02, 0.6], partition: [0, 0.5], door: [0, 0.55] };
const ROUND = new Set(['pouf', 'roundTable', 'highTable', 'coffeeTable', 'plant', 'palmTree', 'lamp']);

export class Ground {
  constructor() {
    this.group = new THREE.Group(); this.gs = 0; this.items = [];
    this.cv = canvas(1024); this.tex = new THREE.CanvasTexture(this.cv); this.tex.anisotropy = 4;
    this.ao = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false, toneMapped: false }));
    this.ao.position.y = 0.0045; this.ao.renderOrder = 0;
    // Ombre de la maquette sur le vide : elle flotte, mais elle a du poids.
    const s = canvas(256), g = s.getContext('2d'); g.filter = 'blur(20px)'; g.fillStyle = 'rgba(24,32,66,.6)'; g.fillRect(48, 48, 160, 160); g.filter = 'none';
    this.under = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(s), transparent: true, depthWrite: false, toneMapped: false, opacity: 0.55 })); this.under.renderOrder = -1;
    this.pools = []; this.beams = null;
    this.group.add(this.ao, this.under);
  }
  setRoom(gs, theme) {
    this.theme = theme; this.under.material.opacity = theme.glow > 0.5 ? 0.75 : 0.5;
    if (gs !== this.gs) {
      this.gs = gs; this.ao.scale.set(gs, 1, gs); this.ao.position.x = this.ao.position.z = gs / 2;
      this.under.scale.setScalar(gs * 1.86); this.under.position.set(gs / 2 + 1, -2.2, gs / 2 - 0.4); this.dirty(this.items);
      this._beams(gs);
    }
    if (this.beams) { this.beams.material.color.set(theme.sun).multiplyScalar(theme.beam); }
    for (const p of this.pools) p.material.opacity = this._pool();
  }
  _pool() { return 0.1 + 0.5 * Math.pow(this.theme ? this.theme.glow : 0, 1.4); }

  // Le soleil entre par les fenêtres de l'ouest et se couche sur le sol.
  _beams(gs) {
    if (this.beams) { this.group.remove(this.beams); this.beams.geometry.dispose(); }
    if (!this.beamTex) {
      const c = canvas(256, 256), g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256); g.filter = 'blur(5px)'; g.fillStyle = '#fff'; g.fillRect(20, 22, 102, 98); g.fillRect(134, 22, 102, 98); g.fillRect(20, 134, 102, 98); g.fillRect(134, 134, 102, 98); g.filter = 'none';
      const f = g.createLinearGradient(0, 0, 0, 256); f.addColorStop(0, 'rgba(0,0,0,.82)'); f.addColorStop(0.7, 'rgba(0,0,0,0)'); g.fillStyle = f; g.fillRect(0, 0, 256, 256); this.beamTex = new THREE.CanvasTexture(c); this.beamTex.colorSpace = THREE.SRGBColorSpace;
    }
    const pos = [], uv = [], idx = [], n = Math.max(1, Math.floor((gs - 2) / 3.5)), step = (gs - 1.4) / n, w = Math.min(2.3, step - 0.8), near = 0.75, far = 2.35, slip = -0.38;
    for (let i = 0; i < n; i++) { const z = 0.7 + step * (i + 0.5), b = pos.length / 3; pos.push(near, 0, z - w / 2 + near * slip, near, 0, z + w / 2 + near * slip, far, 0, z + w / 2 + far * slip, far, 0, z - w / 2 + far * slip); uv.push(0, 1, 1, 1, 1, 0, 0, 0); idx.push(b, b + 1, b + 2, b, b + 2, b + 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    this.beams = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: this.beamTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide })); this.beams.position.y = 0.006; this.beams.renderOrder = 1; this.group.add(this.beams);
    if (this.theme) this.beams.material.color.set(this.theme.sun).multiplyScalar(this.theme.beam);
  }

  dirty(items) { this.items = items; this.todo = true; }
  paint() {
    const S = this.cv.width, g = this.cv.getContext('2d'), k = S / this.gs, lamps = [];
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, S, S);
    // Les pieds des murs s'assombrissent doucement.
    const edge = 1.1 * k; for (const [x0, y0, x1, y1, w, h] of [[0, 0, edge, 0, edge, S], [0, 0, 0, edge, S, edge], [S, 0, S - edge, 0, -edge, S], [0, S, 0, S - edge, S, -edge]]) { const l = g.createLinearGradient(x0, y0, x1, y1); l.addColorStop(0, 'rgba(44,32,30,.27)'); l.addColorStop(0.35, 'rgba(44,32,30,.09)'); l.addColorStop(1, 'rgba(44,32,30,0)'); g.fillStyle = l; g.fillRect(x0, y0, w, h); }
    const shape = (it, grow, alpha) => {
      const f = Space.footprint(it), w = WEIGHT[it.type], d = DEFS[it.type]; if (!w || !d) return;
      const a = (it.rotation || 0) * Math.PI / 180, turned = Math.abs(Math.sin(a)) > 0.7 && Math.abs(Math.cos(a)) < 0.7, W = (turned ? f.h : f.w) - w[0] * 2 + grow, H = (turned ? f.w : f.h) - w[0] * 2 + grow;
      g.save(); g.translate(f.cx * k, f.cy * k); g.rotate(-a); g.fillStyle = `rgba(38,26,26,${w[1] * alpha})`; g.beginPath();
      if (ROUND.has(it.type)) g.ellipse(0, 0, W / 2 * k, H / 2 * k, 0, 0, 6.3); else g.roundRect(-W / 2 * k, -H / 2 * k, W * k, H * k, 0.1 * k); g.fill(); g.restore();
    };
    for (const [blur, grow, alpha] of [[0.3, 0.12, 0.62], [0.09, -0.04, 0.62]]) { g.filter = `blur(${(blur * k).toFixed(1)}px)`; for (const r of this.items) shape(r.item, grow, alpha); }
    g.filter = 'none';
    // Salles vitrées : un trait d'ombre au pied des parois.
    for (const r of this.items) if (r.def.isPrivate) { const f = Space.footprint(r.item); g.filter = `blur(${(0.12 * k).toFixed(1)}px)`; g.strokeStyle = 'rgba(30,24,34,.34)'; g.lineWidth = 0.26 * k; g.strokeRect(f.x0 * k, f.y0 * k, f.w * k, f.h * k); g.filter = 'none'; }
    this.tex.needsUpdate = true;
    for (const r of this.items) if (r.def.isLamp) lamps.push(r.fp);
    this._lamps(lamps);
  }
  _lamps(list) {
    if (!this.poolTex) { const c = canvas(128), g = c.getContext('2d'), l = g.createRadialGradient(64, 64, 4, 64, 64, 64); l.addColorStop(0, '#fff'); l.addColorStop(0.35, '#9a9a9a'); l.addColorStop(0.7, '#2c2c2c'); l.addColorStop(1, '#000'); g.fillStyle = l; g.fillRect(0, 0, 128, 128); this.poolTex = new THREE.CanvasTexture(c); this.poolGeo = new THREE.PlaneGeometry(5.4, 5.4).rotateX(-Math.PI / 2); }
    while (this.pools.length < list.length) { const m = new THREE.Mesh(this.poolGeo, new THREE.MeshBasicMaterial({ map: this.poolTex, color: '#ffb65c', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: this._pool() })); m.renderOrder = 1; m.position.y = 0.03; this.pools.push(m); this.group.add(m); }
    this.pools.forEach((m, i) => { const f = list[i]; m.visible = !!f; if (f) { m.position.x = f.cx; m.position.z = f.cy; } });
  }
  update(dt, t) { this.wait = (this.wait || 0) - dt; if (this.todo && this.wait <= 0 && this.gs) { this.todo = false; this.wait = 0.06; this.paint(); } void t; }
}
