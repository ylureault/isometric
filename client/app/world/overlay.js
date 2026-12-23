// Ce qui flotte au-dessus du monde : prénoms, micros, visages, messages,
// réactions, noms des espaces. Du vrai texte, net à toutes les échelles.

import { S, bus, everyone, person } from '../state.js';
import { el, fill, esc } from '../util.js';
import { icon } from '../icons.js';
import * as rtc from '../rtc.js';
import { media } from '../media.js';

let selfStream = null;
export function camOf(p) {
  if (p !== S.me) return p.cam ? rtc.video(p.id, 'cam') : null;
  if (!media.cam) return selfStream = null;
  if (!selfStream || selfStream.getVideoTracks()[0] !== media.cam) selfStream = new MediaStream([media.cam]);
  return selfStream;
}
export function showVideo(v, stream) { if (v.srcObject !== stream) { v.srcObject = stream; if (stream) v.play().catch(() => {}); } }

export class Overlay {
  constructor(root, world) {
    this.root = root; this.world = world; this.tags = new Map(); this.zones = new Map(); this.floats = [];
    this.tipEl = el('div.tip', { hidden: true }); root.append(this.tipEl);
    bus.on('person', (p) => this.refresh(p)); bus.on('context', () => everyone().forEach((p) => this.refresh(p))); bus.on('role', (p) => this.refresh(p)); bus.on('link', (p) => this.refresh(p));
    bus.on('video', (id) => this.refresh(person(id))); bus.on('tracks', () => this.refresh(S.me)); bus.on('settings', () => everyone().forEach((p) => this.refresh(p)));
    bus.on('chat', (m) => { if (m.scope === 'group' || S.people.size < 60) this.say(m.socketId, m.text); });
    bus.on('typing', (d) => { const t = this.tags.get(d.socketId); if (t) { t.typing = d.typing; this.refresh(person(d.socketId)); } });
  }
  tag(p) {
    let t = this.tags.get(p.id); if (t) return t;
    t = { video: el('video', { muted: true, autoplay: true, playsInline: true }), name: el('span.tag-name'), state: el('span.tag-state'), x: null };
    t.face = el('div.tag-face', { hidden: true }, t.video); t.say = el('div.tag-say', { hidden: true });
    t.root = el('div.tag', { data: { id: p.id } }, t.say, t.face, el('div.tag-pill', {}, t.state, t.name));
    this.root.append(t.root); this.tags.set(p.id, t); this.refresh(p); return t;
  }
  refresh(p) {
    const t = p && this.tags.get(p.id); if (!t) return;
    const me = p === S.me, bad = !me && (p.link === 'retry' || p.link === 'failed') && p.heard;
    t.name.textContent = me ? 'Vous' : p.pseudo;
    t.root.classList.toggle('me', me); t.root.classList.toggle('away', !!p.away);
    t.root.classList.toggle('linked', !me && !!(p.heard || p.hears));
    fill(t.state, p.badge ? el('i', {}, p.badge) : null, p.hand ? el('i.hand', {}, '✋') : null, p.status ? el('i', {}, p.status) : null, p.broadcasting ? el('i.live', { html: icon('horn', 13) }) : null, p.away ? el('i', { title: 'Connexion perdue' }, '…') : bad ? el('i.bad', { title: 'La voix se reconnecte', html: icon('bolt', 13) }) : p.muted ? el('i.off', { html: icon('micOff', 13) }) : null, p.isAdmin && !me ? el('i.crown', { title: 'Anime la salle', html: icon('crown', 12) }) : null);
    const cam = camOf(p), show = !!cam && !(this.strip && this.strip.has(p.id)) && !(me && !S.settings.selfView);
    if (t.face.hidden === show) t.face.hidden = !show;
    showVideo(t.video, show ? cam : null); t.face.classList.toggle('mirror', me && S.settings.mirror);
    if (!t.saying) { t.say.hidden = !t.typing; if (t.typing) { t.say.className = 'tag-say typing'; t.say.innerHTML = '<b></b><b></b><b></b>'; } }
  }
  say(id, text) {
    const t = this.tags.get(id); if (!t) return;
    clearTimeout(t.saying); t.typing = false; t.say.className = 'tag-say'; t.say.textContent = text.length > 130 ? text.slice(0, 128) + '…' : text; t.say.hidden = false;
    t.saying = setTimeout(() => { t.saying = 0; this.refresh(person(id)); if (!t.typing) t.say.hidden = true; }, Math.min(9000, 3200 + text.length * 55));
  }
  react(id, emoji) { const t = this.tags.get(id); if (!t) return; const n = el('div.float', { style: { '--dx': (Math.random() * 40 - 20) + 'px' } }, emoji); t.root.append(n); setTimeout(() => n.remove(), 1900); }
  hoverPerson(id) { if (this.hovered === id) return; const a = this.tags.get(this.hovered), b = this.tags.get(id); if (a) a.root.classList.remove('hover'); if (b) b.root.classList.add('hover'); this.hovered = id; }
  tip(text, x, y) { const t = this.tipEl; if (!text) { t.hidden = true; return; } t.hidden = false; if (t.textContent !== text) t.textContent = text; t.style.transform = `translate(${Math.round(x + 14)}px, ${Math.round(y + 16)}px)`; }

  update() {
    const w = this.world, px = w.scale, far = px < 34;
    if (this.far !== far) { this.far = far; this.root.classList.toggle('far', far); }
    this.root.classList.toggle('plan', !!w.cam.tplan);
    const seen = new Set(), lift = w.cam.plan;
    for (const p of everyone()) {
      seen.add(p.id); const t = this.tag(p), a = w.avatars.get(p.id); if (!a) continue;
      const g = a.group.position, h = (p.pose === 'sit' ? 1.42 : 1.72) * (1 - lift) + 0.3 * lift;
      const q = w.project(g.x, g.y + h, g.z), on = q.on && q.x > -120 && q.x < w.w + 120 && q.y > -160 && q.y < w.h + 90;
      if (t.on !== on) { t.on = on; t.root.style.display = on ? '' : 'none'; }
      if (!on) continue;
      const x = Math.round(q.x * 2) / 2, y = Math.round((q.y - lift * 10) * 2) / 2;
      if (x !== t.x || y !== t.y) { t.x = x; t.y = y; t.root.style.transform = `translate(${x}px, ${y}px)`; t.root.style.zIndex = Math.round(y) + 1000; }
      const talk = p.talk > 0.06; if (t.talk !== talk) { t.talk = talk; t.root.classList.toggle('talk', talk); }
      if (talk) t.root.style.setProperty('--lv', p.talk.toFixed(2));
    }
    for (const [id, t] of this.tags) if (!seen.has(id)) { t.video.srcObject = null; t.root.remove(); this.tags.delete(id); }
    // Noms des espaces
    const zs = new Set();
    for (const z of w.space.zones) {
      zs.add(z.id); let e = this.zones.get(z.id);
      if (!e) { e = { root: el('div.zone-tag'), key: '' }; this.root.prepend(e.root); this.zones.set(z.id, e); }
      let n = 0; for (const p of everyone()) if (p.zone && p.zone.id === z.id) n++;
      const key = z.kind + z.name + n; if (key !== e.key) { e.key = key; e.root.className = 'zone-tag ' + z.kind; e.root.innerHTML = (z.kind === 'closed' ? icon('lock', 12) : z.kind === 'terrace' ? icon('coffee', 13) : '') + '<span>' + esc(z.name) + '</span>' + (n ? '<b>' + n + '</b>' : ''); }
      const c = w.cam, dx = Math.sin(c.az), dz = Math.cos(c.az), hw = (z.x1 - z.x0) / 2, hh = (z.y1 - z.y0) / 2;
      // Posé sur le bord du fond, là où il ne gêne personne.
      const side = Math.abs(dx) / hw > Math.abs(dz) / hh ? hw / Math.abs(dx) : hh / Math.abs(dz), k = (z.kind === 'table' ? 0.72 : 0.94) * Math.min(side, 40);
      // Une pièce attenante s'annonce au-dessus de sa porte ; dedans, au fond.
      const out = z.annex && !(S.me && S.me.zone && S.me.zone.id === z.id), b = z.box;
      const q = out ? w.project(b.door.x + b.dx * 0.12, 2.62 * (1 - lift * 0.9), b.door.y + b.dy * 0.12) : w.project(z.cx - dx * k, z.kind === 'closed' ? 2.35 * (1 - lift) : z.kind === 'terrace' ? 2.5 * (1 - lift) : 0.05, z.cy - dz * k), on = q.on && q.x > -80 && q.x < w.w + 80 && q.y > -20 && q.y < w.h + 20 && (z.kind !== 'table' || n > 0 || w.hoverId === z.id || !!z.item.label);
      if (e.on !== on) { e.on = on; e.root.style.display = on ? '' : 'none'; }
      if (on) e.root.style.transform = `translate(${Math.round(q.x)}px, ${Math.round(q.y)}px) translate(-50%, -50%)`;
    }
    for (const [id, e] of this.zones) if (!zs.has(id)) { e.root.remove(); this.zones.delete(id); }
  }
}
