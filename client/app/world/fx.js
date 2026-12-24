// Effets : confettis, nuage d'arrivée, marqueur de destination, projecteur.

import * as THREE from '../../vendor/three/three.module.min.js';

const N = 260;
export class Fx {
  constructor() {
    this.group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    this.bits = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.09, 0.055), mat, N);
    this.bits.frustumCulled = false; this.bits.visible = false; this.bits.setColorAt(0, new THREE.Color(1, 1, 1));
    this.p = Array.from({ length: N }, () => ({ life: 0 }));
    this.next = 0; this.o = new THREE.Object3D(); this.c = new THREE.Color();
    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.26, 36).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffde59', transparent: true, depthWrite: false }));
    this.marker.renderOrder = 3; this.marker.visible = false; this.mt = 0;
    // Faisceau du projecteur
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 1.05, 6, 32, 1, true), new THREE.MeshBasicMaterial({ color: '#ffe89a', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    this.pool = new THREE.Mesh(new THREE.CircleGeometry(1.05, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffe89a', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.beam.visible = this.pool.visible = false; this.spot = null;
    this.group.add(this.bits, this.marker, this.beam, this.pool);
  }
  _bit(x, y, z, vx, vy, vz, color, life, s, drag) {
    const p = this.p[this.next]; this.next = (this.next + 1) % N;
    Object.assign(p, { x, y, z, vx, vy, vz, life, max: life, s, drag, r: Math.random() * 6, w: 4 + Math.random() * 8 });
    this.bits.setColorAt(this.p.indexOf(p), this.c.set(color)); this.bits.instanceColor.needsUpdate = true; this.bits.visible = true;
  }
  confetti(x, z, n, spread) {
    const cols = ['#ffde59', '#ff6b9d', '#3bb7a8', '#5b7cfa', '#ff8a5c', '#ffffff'];
    for (let i = 0; i < (n || 90); i++) { const a = Math.random() * 6.28, s = Math.random() * (spread || 2.6); this._bit(x, 1.6 + Math.random(), z, Math.cos(a) * s, 3.4 + Math.random() * 3, Math.sin(a) * s, cols[i % 6], 2.6 + Math.random() * 1.4, 1, 1.6); }
  }
  puff(x, z) { for (let i = 0; i < 14; i++) { const a = i / 14 * 6.28; this._bit(x, 0.12, z, Math.cos(a) * 1.7, 0.5 + Math.random() * 0.6, Math.sin(a) * 1.7, i % 3 ? '#ffffff' : '#ffde59', 0.65, 1.1, 3.5); } }
  mark(x, y, z) { this.marker.position.set(x, y + 0.025, z); this.mt = 0.001; this.marker.visible = true; }
  unmark() { this.mt = Math.max(this.mt, 0.75); }
  spotlight(target, seconds) { this.spot = target ? { target, t: seconds || 6 } : null; }

  update(dt) {
    let any = false;
    if (this.bits.visible) {
      this.p.forEach((p, i) => {
        if (p.life > 0) {
          any = true; p.life -= dt;
          const k = Math.exp(-p.drag * dt); p.vx *= k; p.vz *= k; p.vy = Math.max(p.vy - 7 * dt, -1.5);
          p.x += p.vx * dt; p.y = Math.max(0.02, p.y + p.vy * dt); p.z += p.vz * dt; p.r += p.w * dt * (p.y > 0.03 ? 1 : 0);
          this.o.position.set(p.x, p.y, p.z); this.o.rotation.set(p.r, p.r * 0.7, p.r * 0.4); this.o.scale.setScalar(p.s * Math.min(1, p.life * 3));
        } else this.o.scale.setScalar(0);
        this.o.updateMatrix(); this.bits.setMatrixAt(i, this.o.matrix);
      });
      this.bits.instanceMatrix.needsUpdate = true; this.bits.visible = any;
    }
    if (this.marker.visible) {
      if (this.mt < 0.7) this.mt = Math.min(0.7, this.mt + dt * 2.6); else if (this.mt >= 0.75) this.mt += dt * 3;
      const a = this.mt <= 0.7 ? 1 : Math.max(0, 1 - (this.mt - 0.75) * 2.5), e = Math.min(1, this.mt / 0.35);
      this.pulse = (this.pulse || 0) + dt * 5;
      this.marker.scale.setScalar((1.8 - 0.8 * e) * (1 + Math.sin(this.pulse) * 0.06)); this.marker.material.opacity = a * 0.95; if (!a) this.marker.visible = false;
    }
    const s = this.spot;
    if (s) { s.t -= dt; if (s.t <= 0) this.spot = null; else { const p = s.target(); if (p) { this.beam.position.set(p.x, p.h + 3, p.z); this.pool.position.set(p.x, p.h + 0.03, p.z); } } }
    const goal = this.spot ? 1 : 0, o = this.beam.material; o.opacity += (goal * 0.3 - o.opacity) * Math.min(1, dt * 5); this.pool.material.opacity = o.opacity * 1.3; this.beam.visible = this.pool.visible = o.opacity > 0.005;
  }
}
