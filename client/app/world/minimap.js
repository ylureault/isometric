// Plan de poche : où sont les gens et les espaces. Cliquer, c'est y aller.

import { S, bus, Environments, everyone } from '../state.js';
import { game, goTo } from '../game.js';
import { ZONE_COLORS } from './room.js';

const DEFS = Environments.furnitureTypes;
export class Minimap {
  constructor(canvas) {
    this.c = canvas; this.g = canvas.getContext('2d'); this.size = 168; const k = Math.min(2, devicePixelRatio || 1); canvas.width = canvas.height = this.size * k; this.k = k;
    canvas.addEventListener('click', (e) => { const r = canvas.getBoundingClientRect(), gs = S.room.gridSize; const x = ((e.clientX - r.left) / r.width * this.size - 6) / (this.size - 12) * gs, y = ((e.clientY - r.top) / r.height * this.size - 6) / (this.size - 12) * gs; goTo(Math.max(0, Math.min(gs, x)), Math.max(0, Math.min(gs, y))); });
    bus.on('space', () => { this.base = null; });
    setInterval(() => { if (!document.hidden && S.me && S.online && canvas.offsetParent) this.draw(); }, 125);
  }
  plan() {
    const b = this.base = document.createElement('canvas'); b.width = b.height = this.c.width; const g = b.getContext('2d'), gs = S.room.gridSize, u = (this.size - 12) / gs;
    g.scale(this.k, this.k); g.translate(6, 6);
    g.fillStyle = 'rgba(255,255,255,.93)'; g.beginPath(); g.roundRect(0, 0, gs * u, gs * u, 5); g.fill();
    for (const z of game.world.space.zones) { g.fillStyle = ZONE_COLORS[z.kind] + (z.kind === 'closed' ? '66' : '3a'); g.beginPath(); g.roundRect(z.x0 * u, z.y0 * u, (z.x1 - z.x0) * u, (z.y1 - z.y0) * u, 3); g.fill(); if (z.kind === 'closed') { g.strokeStyle = '#1f2c50'; g.lineWidth = 1.4; g.stroke(); } }
    for (const r of game.world.items.values()) {
      const d = r.def, f = r.fp; if (d.isZone || d.isCarpet || !f || r.item.virtual) continue;
      g.fillStyle = d.isStage ? '#c99a63' : d.isBoard ? '#3b6ff0' : d.isScreen ? '#0c1629' : d.isPlant ? '#8cc29a' : d.isDoor ? '#7c6cf0' : d.seats ? '#d9d3c6' : '#c4b79f';
      const w = d.body && !d.isBoard && !d.isScreen ? Math.min(f.w, Math.max(...d.body)) : f.w, h = d.isBoard || d.isScreen ? f.h * 0.6 : d.body ? Math.min(f.h, Math.max(...d.body)) : f.h;
      g.beginPath(); g.roundRect((f.cx - w / 2) * u, (f.cy - h / 2) * u, w * u, h * u, 1.5); g.fill();
    }
  }
  draw() {
    if (!this.base) this.plan();
    const g = this.g, u = (this.size - 12) / S.room.gridSize, w = game.world, c = w.cam; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.c.width, this.c.height); g.drawImage(this.base, 0, 0); g.setTransform(this.k, 0, 0, this.k, 6 * this.k, 6 * this.k);
    const m = S.me; // cône de vue
    g.save(); g.translate(m.x * u, m.y * u); g.rotate(-c.az); const v = g.createRadialGradient(0, 0, 0, 0, 0, 26); v.addColorStop(0, 'rgba(31,58,139,.34)'); v.addColorStop(1, 'rgba(31,58,139,0)'); g.fillStyle = v; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 26, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55); g.fill(); g.restore();
    for (const p of everyone()) {
      if (p === m) continue; g.beginPath(); g.arc(p.x * u, p.y * u, 3.4, 0, 7); g.fillStyle = p.away ? '#aab' : p.look.colors.shirt; g.fill(); g.lineWidth = p.talk > 0.06 ? 2.2 : 1.2; g.strokeStyle = p.talk > 0.06 ? '#22c583' : '#1a2340'; g.stroke();
    }
    g.beginPath(); g.arc(m.x * u, m.y * u, 4.6, 0, 7); g.fillStyle = '#ffde59'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#0c1629'; g.stroke();
  }
}
export { DEFS };
