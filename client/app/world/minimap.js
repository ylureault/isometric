// Plan de poche : où sont les gens et les espaces. Cliquer, c'est y aller.

import { S, bus, Environments, everyone } from '../state.js';
import { game, goTo, indoors } from '../game.js';
import { ZONE_COLORS } from './room.js';

const DEFS = Environments.furnitureTypes;
export class Minimap {
  constructor(canvas) {
    this.c = canvas; this.g = canvas.getContext('2d'); this.size = 168; const k = Math.min(2, devicePixelRatio || 1); canvas.width = canvas.height = this.size * k; this.k = k;
    canvas.addEventListener('click', (e) => { const r = canvas.getBoundingClientRect(), f = this.frame(), q = indoors(((e.clientX - r.left) / r.width * this.size - f.x) / f.u, ((e.clientY - r.top) / r.height * this.size - f.y) / f.u); if (q.d < 2) goTo(q.x, q.y); });
    bus.on('space', () => { this.base = null; });
    setInterval(() => { if (!document.hidden && S.me && S.online && canvas.offsetParent) this.draw(); }, 125);
  }
  // Tout le lieu tient dans le carré, centré : échelle et décalage.
  frame() { const b = game.world.space.bounds, u = (this.size - 10) / Math.max(b.w, b.h); return { u, x: this.size / 2 - b.cx * u, y: this.size / 2 - b.cy * u }; }
  plan() {
    const b = this.base = document.createElement('canvas'); b.width = b.height = this.c.width; const g = b.getContext('2d'), gs = S.room.gridSize, { u, x, y } = this.frame(), rooms = game.world.space.annexes;
    g.scale(this.k, this.k); g.translate(x, y);
    for (const a of rooms) { const z = a.zone; g.fillStyle = a.open ? '#a9d49b' : 'rgba(255,255,255,.93)'; g.beginPath(); g.roundRect(z.x0 * u, z.y0 * u, (z.x1 - z.x0) * u, (z.y1 - z.y0) * u, 4); g.fill(); }
    g.fillStyle = 'rgba(255,255,255,.93)'; g.beginPath(); g.roundRect(0, 0, gs * u, gs * u, 4); g.fill();
    for (const z of game.world.space.zones) { if (z.kind === 'terrace') continue; g.fillStyle = ZONE_COLORS[z.kind] + (z.kind === 'closed' ? '66' : '3a'); g.beginPath(); g.roundRect(z.x0 * u, z.y0 * u, (z.x1 - z.x0) * u, (z.y1 - z.y0) * u, 3); g.fill(); if (z.kind === 'closed') { g.strokeStyle = '#1f2c50'; g.lineWidth = 1.4; g.stroke(); } }
    for (const r of game.world.items.values()) {
      const d = r.def, f = r.fp; if (d.isZone || d.isCarpet || !f || r.item.virtual) continue;
      g.fillStyle = d.isStage ? '#c99a63' : d.isBoard ? '#3b6ff0' : d.isScreen ? '#0c1629' : d.isPlant ? '#8cc29a' : d.isDoor ? '#7c6cf0' : d.seats ? '#d9d3c6' : '#c4b79f';
      const w = d.body && !d.isBoard && !d.isScreen ? Math.min(f.w, Math.max(...d.body)) : f.w, h = d.isBoard || d.isScreen ? f.h * 0.6 : d.body ? Math.min(f.h, Math.max(...d.body)) : f.h;
      g.beginPath(); g.roundRect((f.cx - w / 2) * u, (f.cy - h / 2) * u, w * u, h * u, 1.5); g.fill();
    }
    // Les portes, en jaune : c'est par là.
    for (const a of rooms) { g.fillStyle = '#ffc21a'; const w = a.across ? a.hw * 2 * u : 3, h = a.across ? 3 : a.hw * 2 * u; g.fillRect(a.door.x * u - w / 2 + a.dx * 0.12 * u, a.door.y * u - h / 2 + a.dy * 0.12 * u, w, h); }
  }
  draw() {
    if (!this.base) this.plan();
    const g = this.g, { u, x, y } = this.frame(), w = game.world, c = w.cam; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.c.width, this.c.height); g.drawImage(this.base, 0, 0); g.setTransform(this.k, 0, 0, this.k, x * this.k, y * this.k);
    const m = S.me; // cône de vue
    g.save(); g.translate(m.x * u, m.y * u); g.rotate(-c.az); const v = g.createRadialGradient(0, 0, 0, 0, 0, 26); v.addColorStop(0, 'rgba(31,58,139,.34)'); v.addColorStop(1, 'rgba(31,58,139,0)'); g.fillStyle = v; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 26, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55); g.fill(); g.restore();
    for (const p of everyone()) {
      if (p === m) continue; g.beginPath(); g.arc(p.x * u, p.y * u, 3.4, 0, 7); g.fillStyle = p.away ? '#aab' : p.look.colors.shirt; g.fill(); g.lineWidth = p.talk > 0.06 ? 2.2 : 1.2; g.strokeStyle = p.talk > 0.06 ? '#22c583' : '#1a2340'; g.stroke();
    }
    g.beginPath(); g.arc(m.x * u, m.y * u, 4.6, 0, 7); g.fillStyle = '#ffde59'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#0c1629'; g.stroke();
  }
}
export { DEFS };
