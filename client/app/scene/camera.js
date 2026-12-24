// La caméra de la scène : elle cadre juste, quelle que soit la forme de l'image.

const RAD = Math.PI / 180;
export class Camera {
  constructor(world, config, scene, life) {
    this.w = world; this.c = config; this.scene = scene; this.life = life; this.t = 0; this.base = (config.hauteur > 80 && config.angle === 45 ? 0 : config.angle) * RAD; this.az = this.base; // vu du dessus, on s'aligne sur les murs
    this.shot = null; this.next = 5;
    const top = config.hauteur > 80; world.cam.tplan = top ? 1 : 0; world.cam.tel = Math.min(66, config.hauteur) * RAD; this.el = top ? 88.6 * RAD : world.cam.tel;
    this.snap(); addEventListener('resize', () => { world.resize(); this.snap(); });
  }
  box(kind) { // les points qui doivent tenir dans l'image
    const b = this.w.space.bounds, gs = this.scene.taille, p = [], put = (x0, y0, x1, y1, h) => { for (const x of [x0, x1]) for (const y of [y0, y1]) p.push([x, 0, y], [x, h, y]); };
    if (kind === 'tout') put(b.x0, b.y0, b.x1, b.y1, 1.2); else if (kind === 'piece' || !this.scene.personnes.length) put(0, 0, gs, gs, 1.6); else for (const q of this.scene.personnes) put(q.x - 1.5, q.y - 1.5, q.x + 1.5, q.y + 1.5, 2.1); return p;
  }
  // Projette les points comme le fera la vraie caméra, perspective comprise, et
  // rapproche peu à peu la cible et la distance : tout tient, au plus juste.
  fit(points, az) {
    const sa = Math.sin(az), ca = Math.cos(az), se = Math.sin(this.el), ce = Math.cos(this.el), ratio = this.w.w / this.w.h; let x = 0, z = 0, view = 0; for (const p of points) { x += p[0] / points.length; z += p[2] / points.length; }
    for (let turn = 0; turn < 7; turn++) {
      const d = view ? view / (2 * Math.tan(12 * RAD)) : 1e6; let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
      for (const p of points) { const u = p[0] - x, w = p[2] - z, near = u * sa * ce + p[1] * se + w * ca * ce, k = d / Math.max(d * 0.2, d - near), a = (u * ca - w * sa) * k, b = (p[1] * ce - (u * sa + w * ca) * se) * k; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
      const a = (a0 + a1) / 2, k = -((b0 + b1) / 2) / se; x += a * ca + k * sa; z += -a * sa + k * ca; view = Math.max(b1 - b0, (a1 - a0) / ratio) * 1.03;
    }
    return { x, z, view: view / this.c.zoom };
  }
  whole() { const c = this.c, p = this.box(c.cadre); if (c.camera !== 'tourne') return this.fit(p, this.az); let view = 0; for (let i = 0; i < 12; i++) view = Math.max(view, this.fit(p, i * Math.PI / 6).view); return Object.assign(this.fit(p, this.az), { view }); }
  aim(f) { const c = this.w.cam; c.tx = f.x; c.tz = f.z; c.ty = 0; c.tview = Math.max(4, f.view); c.taz = this.az; }
  snap() { const c = this.w.cam; this.aim(this.whole()); Object.assign(c, { x: c.tx, z: c.tz, y: c.ty, view: c.tview, az: c.taz, el: this.el, plan: c.tplan }); }
  update(dt) {
    this.t += dt; const mode = this.c.camera, base = this.base; if (mode === 'fixe') return;
    if (mode === 'tourne') { this.az = base + this.t * 3 * RAD; this.aim(this.whole()); return; }
    this.az = base + Math.sin(this.t * 0.16) * 5 * RAD; const all = this.whole();
    if (mode === 'balade') { // un groupe, puis un autre, et de temps en temps tout le monde
      this.next -= dt; if (this.next < 0) { const l = this.life.posts.filter((q) => q !== this.shot && q.type !== 'allees'); this.next = 8; this.n = (this.n || 0) + 1; this.shot = this.n % 4 === 0 || !l.length ? null : l[Math.floor(Math.random() * l.length)]; if (!this.shot) this.next = 6; }
      if (this.shot) { const m = this.life.here(this.shot), l = m.length ? m : this.shot.crew, f = this.fit(l.flatMap((q) => [[q.x - 1.3, 0, q.y - 1.3], [q.x + 1.3, 2.1, q.y + 1.3]]), this.az), goal = { x: f.x, z: f.z, view: Math.max(6.5, Math.min(all.view, f.view * 1.25)) }; this.ease(goal, dt); return; }
    }
    if (mode === 'balade') this.ease(all, dt); else this.aim(Object.assign(all, { view: all.view * (1 + Math.sin(this.t * 0.11) * 0.02) }));
  }
  ease(g, dt) { const k = 1 - Math.exp(-dt * 0.9), c = this.w.cam; this.aim({ x: c.tx + (g.x - c.tx) * k, z: c.tz + (g.z - c.tz) * k, view: c.tview + (g.view - c.tview) * k }); }
}
