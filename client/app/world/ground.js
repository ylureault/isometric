// Ce qui se pose au sol sans être du mobilier : ombres de contact, taches de
// soleil, flaques de lumière des lampes, ombre portée de la maquette.

import * as THREE from '../../vendor/three/three.module.min.js';

const { Space, Environments } = window.INSUFFLE;
const DEFS = Environments.furnitureTypes;
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h || w; return c; };

// Ce qui touche le sol, et avec quel poids. [marge intérieure, noirceur]
const WEIGHT = { chair: [0.06, 0.34], pouf: [0, 0.6], couch: [0, 0.62], desk: [0.02, 0.4], standingDesk: [0.05, 0.3], roundTable: [0.02, 0.36], workTable: [0.05, 0.4], largeTable: [0.08, 0.38], highTable: [0.08, 0.4], coffeeTable: [0.02, 0.42], plant: [0.12, 0.6], palmTree: [0.2, 0.55], lamp: [0.1, 0.32], bookshelf: [0, 0.65], screen: [0.1, 0.42], whiteboard: [0.05, 0.3], postItBoard: [0.05, 0.3], flipchart: [0.08, 0.3], stage: [0, 0.62], smallStage: [0, 0.62], podium: [0.02, 0.6], partition: [0, 0.5], door: [0, 0.55], coffeeBar: [0.12, 0.6], parasolTable: [0.5, 0.42], bistroTable: [0.14, 0.4], gardenChair: [0.06, 0.28], gardenCouch: [0, 0.5], bench: [0.08, 0.4], firePit: [0.04, 0.6], tree: [0.06, 0.6], planter: [0.06, 0.6] };
const ROUND = new Set(['pouf', 'roundTable', 'highTable', 'coffeeTable', 'plant', 'palmTree', 'lamp', 'parasolTable', 'bistroTable', 'firePit']);

export class Ground {
  constructor() {
    this.group = new THREE.Group(); this.key = ''; this.items = []; this.plots = []; this.boxes = []; this.shades = [];
    this.cv = canvas(1024); this.ink = canvas(1024); this.tex = new THREE.CanvasTexture(this.cv); this.tex.anisotropy = 4;
    this.ao = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false, toneMapped: false }));
    this.ao.position.y = 0.0045; this.ao.renderOrder = 0;
    // Ombre de la maquette sur le vide : elle flotte, mais elle a du poids.
    this.underCv = canvas(512); this.under = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(this.underCv), transparent: true, depthWrite: false, toneMapped: false, opacity: 0.55 })); this.under.renderOrder = -1;
    this.pools = []; this.beams = null;
    this.group.add(this.ao, this.under);
  }
  // room : les murs, donc les fenêtres et les terrains ; boxes : les pièces où l'on marche.
  setRoom(gs, theme, room, low) {
    this.theme = theme; this.under.material.opacity = theme.glow > 0.5 ? 0.75 : 0.5;
    const size = low ? 1024 : room.annexes.length ? 2048 : 1024; if (this.cv.width !== size) { this.cv.width = this.cv.height = this.ink.width = this.ink.height = size; this.tex.dispose(); this.key = ''; }
    if (room.key !== this.key) {
      this.key = room.key; this.plots = room.plots; this.boxes = [{ x0: 0, y0: 0, x1: gs, y1: gs, wall: 15 }, ...room.annexes.filter((a) => !a.open).map((a) => Object.assign({ wall: 15 & ~(1 << a.side) }, a.zone))]; this.annexes = room.annexes; this.shades = room.garden ? room.garden.shades : []; this.outside = room.garden ? room.garden.lights : [];
      const b = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 }; for (const p of this.plots) { b.x0 = Math.min(b.x0, p.x0); b.y0 = Math.min(b.y0, p.y0); b.x1 = Math.max(b.x1, p.x1); b.y1 = Math.max(b.y1, p.y1); }
      const s = this.side = Math.max(b.x1 - b.x0, b.y1 - b.y0); this.ox = (b.x0 + b.x1 - s) / 2; this.oy = (b.y0 + b.y1 - s) / 2;
      this.ao.scale.set(s, 1, s); this.ao.position.x = this.ox + s / 2; this.ao.position.z = this.oy + s / 2;
      // La même silhouette, floue, loin dessous : la maquette flotte.
      const U = 512, g = this.underCv.getContext('2d'), m = s * 0.16, k = U / (s + 2 * m); g.clearRect(0, 0, U, U); g.filter = `blur(${(3.4 * k).toFixed(1)}px)`; g.fillStyle = 'rgba(24,32,66,.52)'; g.beginPath(); for (const p of this.plots) g.rect((p.x0 - this.ox + m) * k, (p.y0 - this.oy + m) * k, (p.x1 - p.x0) * k, (p.y1 - p.y0) * k); g.fill(); g.filter = 'none'; this.under.material.map.needsUpdate = true;
      this.under.scale.setScalar(s + 2 * m); this.under.position.set(this.ao.position.x + 1, -2.2, this.ao.position.z - 0.4);
      this.dirty(this.items); this._beams(room.windows);
    }
    if (this.beams) { this.beams.material.color.set(theme.sun).multiplyScalar(theme.beam); }
    for (const p of this.pools) p.material.opacity = this._pool(p);
  }
  // Dehors, en plein jour, les guirlandes n'éclairent rien.
  _pool(m) { const g = Math.pow(this.theme ? this.theme.glow : 0, 1.4); return m && m.userData.outside ? Math.max(0, g - 0.2) * 0.5 : 0.1 + 0.5 * g; }

  // Le soleil entre par les fenêtres de l'ouest et se couche sur le sol.
  _beams(windows) {
    if (this.beams) { this.group.remove(this.beams); this.beams.geometry.dispose(); this.beams = null; } if (!windows.length) return;
    if (!this.beamTex) {
      const c = canvas(256, 256), g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256); g.filter = 'blur(5px)'; g.fillStyle = '#fff'; g.fillRect(20, 22, 102, 98); g.fillRect(134, 22, 102, 98); g.fillRect(20, 134, 102, 98); g.fillRect(134, 134, 102, 98); g.filter = 'none';
      const f = g.createLinearGradient(0, 0, 0, 256); f.addColorStop(0, 'rgba(0,0,0,.82)'); f.addColorStop(0.7, 'rgba(0,0,0,0)'); g.fillStyle = f; g.fillRect(0, 0, 256, 256); this.beamTex = new THREE.CanvasTexture(c); this.beamTex.colorSpace = THREE.SRGBColorSpace;
    }
    const pos = [], uv = [], idx = [], near = 0.75, far = 2.35, slip = -0.38;
    for (const { x, z, w } of windows) { const b = pos.length / 3; pos.push(x + near, 0, z - w / 2 + near * slip, x + near, 0, z + w / 2 + near * slip, x + far, 0, z + w / 2 + far * slip, x + far, 0, z - w / 2 + far * slip); uv.push(0, 1, 1, 1, 1, 0, 0, 0); idx.push(b, b + 1, b + 2, b, b + 2, b + 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    this.beams = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: this.beamTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide })); this.beams.position.y = 0.006; this.beams.renderOrder = 1; this.group.add(this.beams);
    if (this.theme) this.beams.material.color.set(this.theme.sun).multiplyScalar(this.theme.beam);
  }

  dirty(items) { this.items = items; this.todo = true; }
  paint() {
    const S = this.cv.width, g = this.cv.getContext('2d'), ink = this.ink.getContext('2d'), k = S / this.side, X = (v) => (v - this.ox) * k, Y = (v) => (v - this.oy) * k, lamps = [];
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, S, S);
    // Les pieds des murs s'assombrissent doucement. Côté porte, rien.
    const edge = 1.1 * k, foot = (gx0, gy0, gx1, gy1, x, y, w, h) => { const l = g.createLinearGradient(gx0, gy0, gx1, gy1); l.addColorStop(0, 'rgba(44,32,30,.27)'); l.addColorStop(0.35, 'rgba(44,32,30,.09)'); l.addColorStop(1, 'rgba(44,32,30,0)'); g.fillStyle = l; g.fillRect(x, y, w, h); };
    for (const b of this.boxes) {
      const x0 = X(b.x0), y0 = Y(b.y0), x1 = X(b.x1), y1 = Y(b.y1);
      if (b.wall & 1) foot(0, y0, 0, y0 + edge, x0, y0, x1 - x0, edge); if (b.wall & 2) foot(x0, 0, x0 + edge, 0, x0, y0, edge, y1 - y0);
      if (b.wall & 4) foot(0, y1, 0, y1 - edge, x0, y1 - edge, x1 - x0, edge); if (b.wall & 8) foot(x1, 0, x1 - edge, 0, x1 - edge, y0, edge, y1 - y0);
    }
    const shape = (it, grow, alpha) => {
      const f = Space.footprint(it), w = WEIGHT[it.type], d = DEFS[it.type]; if (!w || !d) return;
      const a = (it.rotation || 0) * Math.PI / 180, turned = Math.abs(Math.sin(a)) > 0.7 && Math.abs(Math.cos(a)) < 0.7, W = (turned ? f.h : f.w) - w[0] * 2 + grow, H = (turned ? f.w : f.h) - w[0] * 2 + grow;
      ink.save(); ink.translate(X(f.cx), Y(f.cy)); ink.rotate(-a); ink.fillStyle = `rgba(38,26,26,${w[1] * alpha})`; ink.beginPath();
      if (ROUND.has(it.type)) ink.ellipse(0, 0, W / 2 * k, H / 2 * k, 0, 0, 6.3); else ink.roundRect(-W / 2 * k, -H / 2 * k, W * k, H * k, 0.1 * k); ink.fill(); ink.restore();
    };
    // Tout est dessiné net, puis flouté d'un coup : deux passes, quel que soit le mobilier.
    for (const [blur, grow, alpha] of [[0.3, 0.12, 0.62], [0.09, -0.04, 0.62]]) {
      ink.clearRect(0, 0, S, S); for (const r of this.items) shape(r.item, grow, alpha);
      for (const q of this.shades) { ink.fillStyle = `rgba(24,34,22,${(q.soft ? 0.3 : 0.5) * alpha})`; ink.beginPath(); if (q.round) ink.ellipse(X(q.cx), Y(q.cy), (q.w + grow) / 2 * k, (q.h + grow) / 2 * k, 0, 0, 6.3); else ink.rect(X(q.cx - (q.w + grow) / 2), Y(q.cy - (q.h + grow) / 2), (q.w + grow) * k, (q.h + grow) * k); ink.fill(); }
      g.filter = `blur(${(blur * k).toFixed(1)}px)`; g.drawImage(this.ink, 0, 0); g.filter = 'none';
    }
    // Salles vitrées : un trait d'ombre au pied des parois.
    for (const r of this.items) if (r.def.isPrivate) { const f = Space.footprint(r.item); g.filter = `blur(${(0.12 * k).toFixed(1)}px)`; g.strokeStyle = 'rgba(30,24,34,.34)'; g.lineWidth = 0.26 * k; g.strokeRect(X(f.x0), Y(f.y0), f.w * k, f.h * k); g.filter = 'none'; }
    // Rien ne déborde hors des terrains.
    g.globalCompositeOperation = 'destination-in'; g.beginPath(); g.fillStyle = '#000'; for (const p of this.plots) g.rect(X(p.x0), Y(p.y0), (p.x1 - p.x0) * k, (p.y1 - p.y0) * k); g.fill(); g.globalCompositeOperation = 'source-over';
    this.tex.needsUpdate = true;
    for (const r of this.items) if (r.def.isLamp) lamps.push(r.fp);
    lamps.push(...(this.outside || []));
    this._lamps(lamps);
  }
  _lamps(list) {
    if (!this.poolTex) { const c = canvas(128), g = c.getContext('2d'), l = g.createRadialGradient(64, 64, 4, 64, 64, 64); l.addColorStop(0, '#fff'); l.addColorStop(0.35, '#9a9a9a'); l.addColorStop(0.7, '#2c2c2c'); l.addColorStop(1, '#000'); g.fillStyle = l; g.fillRect(0, 0, 128, 128); this.poolTex = new THREE.CanvasTexture(c); }
    while (this.pools.length < list.length) { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.poolTex, color: '#ffb65c', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: this._pool() })); m.renderOrder = 1; m.position.y = 0.03; this.pools.push(m); this.group.add(m); }
    // La lumière s'arrête aux murs de la pièce : elle ne déborde pas dans le vide.
    const R = 2.7; this.pools.forEach((m, i) => {
      const f = list[i]; m.visible = !!f; if (!f) return; m.userData.outside = (this.outside || []).includes(f); m.material.opacity = this._pool(m); const a = [...this.boxes, ...this.annexes].map((q) => q.zone || q).find((q) => f.cx > q.x0 && f.cx < q.x1 && f.cy > q.y0 && f.cy < q.y1) || { x0: -99, y0: -99, x1: 99, y1: 99 };
      const x0 = Math.max(a.x0, f.cx - R), x1 = Math.min(a.x1, f.cx + R), y0 = Math.max(a.y0, f.cy - R), y1 = Math.min(a.y1, f.cy + R), p = m.geometry.attributes.position, uv = m.geometry.attributes.uv;
      m.position.x = m.position.z = 0; [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].forEach(([x, y], k) => { p.setXYZ(k, x, 0, y); uv.setXY(k, (x - f.cx + R) / (2 * R), (y - f.cy + R) / (2 * R)); }); p.needsUpdate = uv.needsUpdate = true; m.geometry.computeBoundingSphere();
    });
  }
  update(dt, t) { this.wait = (this.wait || 0) - dt; if (this.todo && this.wait <= 0 && this.side) { this.todo = false; this.wait = 0.06; this.paint(); } void t; }
}
