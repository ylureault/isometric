// La salle elle-même : sol, murs, espaces de parole dessinés au sol, salles vitrées.

import * as THREE from 'three';
import { Build } from './geo.js';
import { C, WOOD } from './palette.js';
import { solid } from './materials.js';
import { clamp, damp } from '../util.js';

const { Space, Environments } = window.INSUFFLE;
const DEFS = Environments.furnitureTypes;

/* ---------- Sol ---------- */
function floorTexture(c1, c2, wood) {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), a = new THREE.Color(c1), b = new THREE.Color(c2), css = (t, l) => '#' + a.clone().lerp(b, t).offsetHSL(0, 0, l || 0).getHexString();
  let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  if (wood) { // lames décalées, sur 2 m
    const rows = 8, h = S / rows;
    for (let r = 0; r < rows; r++) {
      const cut = rnd() * S;
      for (const [x, w] of [[cut - S, S], [cut, S]]) {
        g.fillStyle = css(rnd(), (rnd() - 0.5) * 0.025); g.fillRect(x, r * h, w, h);
        g.strokeStyle = css(1, -0.05); g.globalAlpha = 0.35; g.lineWidth = 1.2;
        for (let k = 0; k < 3; k++) { const y = r * h + 8 + rnd() * (h - 16); g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + w * 0.3, y + rnd() * 6 - 3, x + w * 0.6, y + rnd() * 6 - 3, x + w, y); g.stroke(); }
        g.globalAlpha = 0.5; g.fillStyle = css(1, -0.13); g.fillRect(x, r * h, 2, h);
        g.globalAlpha = 1;
      }
      g.fillStyle = css(1, -0.1); g.globalAlpha = 0.55; g.fillRect(0, r * h, S, 1.6); g.globalAlpha = 1;
    }
  } else { // dalles de 1 m
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      g.fillStyle = css((i + j) % 2 ? 0.9 : 0.1); g.fillRect(i * S / 2, j * S / 2, S / 2, S / 2);
    }
    for (let i = 0; i < 900; i++) { g.fillStyle = rnd() > 0.5 ? '#fff' : '#000'; g.globalAlpha = 0.022; g.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 3, 1 + rnd() * 3); }
    g.globalAlpha = 1; g.strokeStyle = css(1, -0.07); g.lineWidth = 3;
    for (const p of [0, S / 2, S]) { g.beginPath(); g.moveTo(p, 0); g.lineTo(p, S); g.moveTo(0, p); g.lineTo(S, p); g.stroke(); }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}

// Halo d'une applique sur le mur.
function wash() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), r = g.createRadialGradient(64, 60, 3, 64, 64, 64);
  r.addColorStop(0, '#fff'); r.addColorStop(0.25, '#a8a8a8'); r.addColorStop(0.6, '#303030'); r.addColorStop(1, '#000'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
}

export class Room {
  constructor(world) {
    this.world = world;
    this.group = new THREE.Group();
    this.walls = [];
    this.lit = solid();
    // Les murs sont éclairés à plat : clairs partout, quel que soit le soleil.
    this.wallMat = [0, 1, 2, 3].map(() => new THREE.MeshBasicMaterial({ vertexColors: true }));
    this.pane = new THREE.MeshBasicMaterial({ toneMapped: false });
    this.shadeMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    this.washMat = new THREE.MeshBasicMaterial({ map: wash(), color: '#ffb866', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.logoMat = new THREE.MeshBasicMaterial({ color: C.navy, transparent: true, depthWrite: false, visible: false });
    new THREE.TextureLoader().load(new URL('../../img/logo.png', import.meta.url).href, (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; this.logoMat.map = t; this.logoMat.visible = true; this.logoMat.needsUpdate = true; });
    this.key = '';
  }

  // cfg : { environment, gridSize, theme }
  build(cfg, theme, low) {
    const env = Environments.getPreset(cfg.environment), gs = cfg.gridSize, t = cfg.theme || {};
    const f1 = t.floorColor1 || (theme.floor && theme.floor[0]) || env.floorColor1, f2 = t.floorColor2 || (theme.floor && theme.floor[1]) || env.floorColor2;
    const wall = theme.wall || env.wallColor, key = [gs, f1, f2, wall, cfg.environment, !!low].join();
    if (this.view !== theme.view) { this.view = theme.view; if (this.pane.map) this.pane.map.dispose(); this.pane.map = outside(theme.view); this.pane.needsUpdate = true; }
    this.washMat.opacity = 0.08 + 0.62 * Math.pow(theme.glow, 1.3);
    this.wallMat.forEach((m, i) => m.color.set(theme.wallTint || '#ffffff').multiplyScalar([1, 0.93, 1, 0.93][i]));
    this.logoMat.color.set(theme.glow > 0.5 ? '#ffde59' : C.navy);
    this.gs = gs;
    if (key === this.key) return;
    this.key = key;
    if (this.low !== !!low) { this.low = !!low; this.lit.dispose(); this.lit = solid({}, low); }
    this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    this.group.clear(); this.walls = [];

    if (this.floorMat) { this.floorMat.map.dispose(); this.floorMat.dispose(); }
    const tex = floorTexture(f1, f2, WOOD.includes(cfg.environment)); tex.repeat.set(gs / 2, gs / 2);
    this.floorMat = low ? new THREE.MeshLambertMaterial({ map: tex }) : new THREE.MeshStandardMaterial({ map: tex, roughness: WOOD.includes(cfg.environment) ? 0.5 : 0.42, metalness: 0 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(gs, gs).rotateX(-Math.PI / 2), this.floorMat);
    floor.position.set(gs / 2, 0, gs / 2); floor.receiveShadow = true;
    this.group.add(floor);

    // Le socle : la salle flotte comme une maquette.
    const b = new Build({ ao: 0 }), edge = '#' + new THREE.Color(f2).offsetHSL(0, 0, -0.1).getHexString();
    b.box(gs + 0.5, 0.36, gs + 0.5, gs / 2, -0.372, gs / 2, edge, { r: 0.12, seg: 3 });
    b.box(gs + 0.42, 0.26, gs + 0.42, gs / 2, -0.61, gs / 2, C.navy, { r: 0.08, seg: 3 });
    const base = new THREE.Mesh(b.geometry(), this.lit); base.receiveShadow = true;
    this.group.add(base);
    for (let s = 0; s < 4; s++) this.group.add(this._wall(s, gs, wall));
  }

  _wall(side, gs, color) {
    const H = WALL, b = new Build({ ao: 0.13, aoHeight: 1.5 }), g = new THREE.Group(), up = new THREE.Group(), cap = new Build({ ao: 0 }), dk = '#' + new THREE.Color(color).offsetHSL(0, 0, -0.045).getHexString();
    // Dessiné face au sud puis tourné : side 0 = nord, 1 = ouest, 2 = sud, 3 = est
    b.box(gs + 0.36, H, 0.18, 0, 0, -0.09, color, { r: 0 });
    b.box(gs, 0.15, 0.03, 0, 0, 0.012, C.white, { r: 0.01 });
    cap.box(gs + 0.4, 0.07, 0.24, 0, 0, -0.09, C.navy, { r: 0.025 });
    const trim = new Build({ ao: 0 }), logoX = -gs / 2 + Math.max(2.2, gs * 0.17), pane = { p: [], u: [], i: [] }, lights = [];
    const n = Math.max(1, Math.floor((gs - 2) / 3.5)), step = (gs - 1.4) / n, free = (x) => side !== 0 || !(Math.abs(x) < 3.1 || Math.abs(x - logoX) < 2);
    for (let i = 0; i < n; i++) {
      const x = -gs / 2 + 0.7 + step * (i + 0.5), w = Math.min(2.3, step - 0.8), y0 = 1.02, h = 1.5;
      if (i && side !== 2 && side !== 3) { const at = x - step / 2; if (free(at) && Math.abs(at) > (side ? 0 : 3.4)) lights.push(at); }
      // Au nord, on laisse le mur libre derrière l'estrade et sous le logo.
      if (!free(x)) continue;
      // Une vraie fenêtre : ébrasement, montants, vue dehors, tablette de bois.
      const q = pane.p.length / 3; pane.p.push(x - w / 2, y0, 0.004, x + w / 2, y0, 0.004, x + w / 2, y0 + h, 0.004, x - w / 2, y0 + h, 0.004); const u = ((i + side * 2) % 4) / 4; pane.u.push(u, 0, u + 0.25, 0, u + 0.25, 1, u, 1); pane.i.push(q, q + 1, q + 2, q, q + 2, q + 3);
      for (const s of [-1, 1]) trim.box(0.08, h + 0.16, 0.09, x + s * (w / 2 + 0.03), y0 - 0.08, 0.035, C.white, { r: 0.016 });
      for (const y of [y0 - 0.08, y0 + h]) trim.box(w + 0.14, 0.08, 0.09, x, y, 0.035, C.white, { r: 0.016 });
      trim.box(0.045, h, 0.045, x, y0, 0.02, C.white, { r: 0.01 }); trim.box(w, 0.045, 0.04, x, y0 + h * 0.64, 0.02, C.white, { r: 0.01 });
      trim.box(w + 0.36, 0.05, 0.2, x, y0 - 0.12, 0.09, C.woodLight, { r: 0.02 }); trim.box(w + 0.1, 0.02, 0.1, x, y0 - 0.14, 0.05, dk, { r: 0 });
    }
    if (side === 0) { trim.box(6.1, H - 0.3, 0.012, 0, 0.15, 0.006, '#7d5735', { r: 0 }); for (let i = 0; i < 25; i++) trim.box(0.13, H - 0.32, 0.06, (i - 12) * 0.247, 0.16, 0.03, i % 2 ? C.wood : C.woodLight, { r: 0.014 }); } // claustra derrière l'estrade
    const shades = new Build({ ao: 0 }); for (const x of lights) { trim.box(0.06, 0.1, 0.02, x, 1.91, 0.01, C.navy, { r: 0.008 }); trim.box(0.03, 0.03, 0.08, x, 1.95, 0.05, C.navy, { r: 0.008 }); shades.cyl(0.058, 0.058, 0.27, x, 1.83, 0.105, '#fff1cf', { seg: 18 }); for (const y of [1.82, 2.09]) shades.cyl(0.062, 0.062, 0.022, x, y, 0.105, '#d9b26a', { seg: 18 }); }
    up.add(new THREE.Mesh(b.geometry(), this.wallMat[side]));
    if (trim.p.length) up.add(new THREE.Mesh(trim.geometry(), this.wallMat[side]));
    if (pane.i.length) { const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute(pane.p, 3)); pg.setAttribute('uv', new THREE.Float32BufferAttribute(pane.u, 2)); pg.setIndex(pane.i); up.add(new THREE.Mesh(pg, this.pane)); }
    if (side === 0) { const l = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.1 * 448 / 900), this.logoMat); l.position.set(logoX, 2.36, 0.02); up.add(l); }
    if (lights.length) { const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.5, 2.7), this.washMat, lights.length), t = new THREE.Matrix4(); lights.forEach((x, i) => m.setMatrixAt(i, t.makeTranslation(x, 1.85, 0.014))); m.renderOrder = 1; up.add(m, new THREE.Mesh(shades.geometry(), this.shadeMat)); }
    const top = new THREE.Mesh(cap.geometry(), this.lit);
    g.add(up, top);
    const p = [[gs / 2, 0, 0], [0, gs / 2, Math.PI / 2], [gs / 2, gs, Math.PI], [gs, gs / 2, -Math.PI / 2]][side];
    g.position.set(p[0], 0, p[1]); g.rotation.y = p[2];
    this.walls.push({ g, up, top, nx: [0, 1, 0, -1][side], nz: [1, 0, -1, 0][side], k: 1 });
    return g;
  }

  // Seuls les murs du fond restent debout : on voit toujours l'intérieur.
  update(az, plan) {
    const cx = Math.sin(az), cz = Math.cos(az);
    for (const w of this.walls) {
      const k = clamp((w.nx * cx + w.nz * cz + 0.12) / 0.3, 0.035, 1) * (1 - plan * 0.93), s = Math.max(0.035, k);
      w.up.scale.y = s; w.top.position.y = WALL * s - 0.01; w.up.children.forEach((c, i) => { if (i) c.visible = k > 0.5; });
    }
  }
}
const WALL = 3.1;

/* ---------- Ce qu'on voit par la fenêtre ---------- */
function outside(view) {
  const W = 2048, H = 448, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); let s = 41; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const sky = (...st) => { const l = g.createLinearGradient(0, 0, 0, H); st.forEach((k, i) => l.addColorStop(i / (st.length - 1), k)); g.fillStyle = l; g.fillRect(0, 0, W, H); };
  const hill = (y, amp, color, f) => { g.fillStyle = color; g.beginPath(); g.moveTo(0, H); for (let x = 0; x <= W; x += 8) { const a = x / W * Math.PI * 2; g.lineTo(x, y + Math.sin(a * f) * amp + Math.sin(a * (f * 2 + 1) + 1) * amp * 0.45); } g.lineTo(W, H); g.fill(); };
  const cloud = (x, y, k, a) => { g.fillStyle = `rgba(255,255,255,${a})`; for (let i = 0; i < 5; i++) { g.beginPath(); g.ellipse(x + (i - 2) * 26 * k, y - (i % 2) * 11 * k, 32 * k, 19 * k, 0, 0, 7); g.fill(); } };
  const trees = (y, color, k, n) => { g.fillStyle = color; for (let i = 0; i < n; i++) { const x = rnd() * W, r = (18 + rnd() * 26) * k; g.beginPath(); g.arc(x, y + rnd() * 14, r, 0, 7); g.arc(x + r * 0.7, y + 8, r * 0.75, 0, 7); g.fill(); } };
  const firs = (y, color, k, n) => { g.fillStyle = color; for (let i = 0; i < n; i++) { const x = (i + rnd()) / n * W, h = (90 + rnd() * 90) * k, w = h * 0.36; g.beginPath(); for (let t = 0; t < 3; t++) { const ty = y - h + t * h * 0.27; g.moveTo(x, ty); g.lineTo(x + w * (0.3 + t * 0.12), ty + h * 0.42); g.lineTo(x - w * (0.3 + t * 0.12), ty + h * 0.42); } g.fill(); g.fillRect(x - 3, y - h * 0.3, 6, h * 0.4); } };
  const city = (y, colors, win, hMin, hMax) => { let x = -20; while (x < W) { const w = 46 + rnd() * 74, h = hMin + rnd() * (hMax - hMin), top = y - h; g.fillStyle = colors[Math.floor(rnd() * colors.length)]; g.fillRect(x, top, w, H - top); if (rnd() > 0.6) g.fillRect(x + w * 0.4, top - 18, w * 0.2, 20); if (win) for (let i = x + 9; i < x + w - 10; i += 15) for (let j = top + 12; j < H; j += 20) if (rnd() < win[1]) { g.fillStyle = win[0][Math.floor(rnd() * win[0].length)]; g.fillRect(i, j, 7, 10); } x += w + rnd() * 10; } };
  if (view === 'nuit') { sky('#0a1138', '#1c2768', '#453a80'); g.fillStyle = '#fff'; for (let i = 0; i < 150; i++) { g.globalAlpha = 0.3 + rnd() * 0.7; g.fillRect(rnd() * W, rnd() * H * 0.6, 2.4, 2.4); } g.globalAlpha = 1; for (const x of [330, 1354]) { const m = g.createRadialGradient(x, 92, 8, x, 92, 110); m.addColorStop(0, 'rgba(255,246,214,.5)'); m.addColorStop(1, 'rgba(255,246,214,0)'); g.fillStyle = m; g.fillRect(x - 120, 0, 240, 220); g.fillStyle = '#fff6d8'; g.beginPath(); g.arc(x, 92, 32, 0, 7); g.fill(); } city(H, ['#141a45', '#1a2152'], [['#ffd982', '#ffbf66', '#8fb2ff'], 0.3], 90, 220); city(H, ['#0b1030', '#0e1438'], [['#ffe29a', '#ffc36e'], 0.42], 40, 130); } else if (view === 'soir') { sky('#3b1e6b', '#b8488a', '#ff8f63', '#ffd08a'); for (const x of [260, 1284]) { const m = g.createRadialGradient(x, 270, 20, x, 270, 190); m.addColorStop(0, 'rgba(255,240,180,.95)'); m.addColorStop(0.25, 'rgba(255,200,120,.5)'); m.addColorStop(1, 'rgba(255,170,110,0)'); g.fillStyle = m; g.fillRect(x - 200, 60, 400, 388); } city(H, ['#6b2c71', '#7a346f'], [['#ffd58a'], 0.22], 90, 210); city(H, ['#3c1a55', '#472060'], [['#ffcf7a', '#ff9ec0'], 0.35], 40, 120); } else if (view === 'foret') { sky('#a7dcea', '#dff3e2', '#f8f4cf'); cloud(300, 90, 1.3, 0.75); cloud(1330, 70, 1.1, 0.75); hill(270, 26, '#b5d8b4', 2); firs(H - 20, '#8cc39a', 1.5, 34); firs(H + 10, '#5fa57a', 1.35, 30); trees(H - 14, '#3f8a62', 1.1, 46); } else if (view === 'ville') { sky('#b6cfea', '#dde9f5', '#f6f8fb'); cloud(420, 80, 1.2, 0.8); cloud(1500, 110, 1.4, 0.7); city(H, ['#c3d2e4', '#cddaea', '#b9cbe0'], [['#dbe7f4'], 0.5], 130, 330); city(H, ['#93adcb', '#9fb7d3', '#86a2c3'], [['#c9dcf0', '#e9f3fd'], 0.6], 60, 220); trees(H + 6, '#8fb59a', 0.8, 50); } else { sky('#8fcdf5', '#cdeafb', '#f3f8f2'); cloud(210, 92, 1.4, 0.92); cloud(860, 130, 1, 0.85); cloud(1290, 84, 1.5, 0.92); cloud(1840, 124, 1.1, 0.85); hill(292, 24, '#b9dcc0', 2); hill(330, 20, '#9acb9f', 3); city(H - 40, ['#f4e3cc', '#f0d4b8', '#e9c3a4', '#f7eede'], [['#a7c4d8', '#8fb3cc'], 0.5], 10, 70); trees(H - 26, '#79b885', 0.95, 44); trees(H + 4, '#5ea574', 1.05, 40); }
  // Un voile et deux reflets par vitre.
  for (let i = 0; i < 4; i++) { g.save(); g.beginPath(); g.rect(i * 512, 0, 512, H); g.clip(); g.transform(1, 0, -0.55, 1, i * 512, 0); g.fillStyle = `rgba(255,255,255,${view === 'nuit' || view === 'soir' ? 0.07 : 0.2})`; g.fillRect(250, 0, 92, H); g.fillRect(364, 0, 26, H); g.restore(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

/* ---------- Espaces dessinés au sol ---------- */
const ZONE_FRAG = `
  uniform vec2 size; uniform vec3 color; uniform float lit, time, dash, hover; varying vec2 vP;
  float sd(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
  void main(){
    float d = sd(vP, size * .5 - .06, .45);
    float aa = fwidth(d);
    float fill = (1. - smoothstep(-aa, aa, d)) * (.10 + .13 * lit + .08 * hover);
    float inner = (1. - smoothstep(0., .9, -d)) * (1. - smoothstep(-aa, aa, d)) * (.10 + .16 * lit);
    float line = 1. - smoothstep(.025, .025 + aa, abs(d + .04));
    float along = abs(vP.x) / size.x > abs(vP.y) / size.y ? vP.y : vP.x;
    float dd = smoothstep(.42, .46, abs(fract(along * 1.6 + time * .12 * lit) - .5) * 2. );
    line *= mix(1., dd, dash);
    float a = max(fill + inner, line * (.62 + .38 * lit));
    if (a < .004) discard;
    gl_FragColor = vec4(mix(color, mix(color, vec3(1.), .5), step(line * .62, fill + inner)), a);
    #include <colorspace_fragment>
  }`;
const ZONE_VERT = 'varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }';

export const ZONE_COLORS = { closed: '#ff8a5c', collab: '#3bb7a8', talk: '#5b7cfa', table: '#e8a91c' };

export function zoneMesh(zone) {
  const w = zone.x1 - zone.x0, h = zone.y1 - zone.y0;
  const mat = new THREE.ShaderMaterial({
    uniforms: { size: { value: new THREE.Vector2(w, h) }, color: { value: new THREE.Color(ZONE_COLORS[zone.kind]) }, lit: { value: 0 }, hover: { value: 0 }, time: { value: 0 }, dash: { value: zone.kind === 'closed' ? 0 : 1 } },
    vertexShader: ZONE_VERT, fragmentShader: ZONE_FRAG, transparent: true, depthWrite: false,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2), mat);
  m.position.set((zone.x0 + zone.x1) / 2, 0.008, (zone.y0 + zone.y1) / 2);
  m.renderOrder = 1;
  return m;
}

// Salle vitrée : murs calés sur les collisions, porte comprise.
export function glassRoom(item, gs, glass, lit) {
  const g = new THREE.Group(), b = new Build({ ao: 0.1 }), v = new Build({ ao: 0 }), f = Space.footprint(item), H = 2.05;
  b.box(f.w - 0.1, 0.014, f.h - 0.1, f.cx, 0.001, f.cy, '#4b5a86', { r: 0.006, seg: 1 });
  b.box(f.w - 0.7, 0.006, f.h - 0.7, f.cx, 0.012, f.cy, '#56669a', { r: 0, flat: true });
  for (const [x0, y0, x1, y1] of Space.roomWalls(item, gs)) {
    const w = x1 - x0, d = y1 - y0, cx = (x0 + x1) / 2, cz = (y0 + y1) / 2, along = w > d, L = along ? w : d;
    b.box(along ? w : 0.12, 0.16, along ? 0.12 : d, cx, 0, cz, C.navy, { r: 0.02 });
    b.box(along ? w : 0.09, 0.07, along ? 0.09 : d, cx, H - 0.07, cz, C.navy, { r: 0.02 });
    const n = Math.max(1, Math.round(L / 1.5));
    for (let i = 0; i <= n; i++) { const k = -L / 2 + 0.035 + (L - 0.07) * (i / n); b.box(0.06, H, 0.06, cx + (along ? k : 0), 0, cz + (along ? 0 : k), C.navy, { r: 0.015 }); }
    v.box(along ? w : 0.02, H - 0.22, along ? 0.02 : d, cx, 0.15, cz, '#ffffff', { r: 0 });
  }
  const side = Space.doorSide(item, gs), p = Space.doorPoint(item, gs), across = side % 2 === 0, hw = Space.DOORWAY / 2;
  for (const s of [-1, 1]) b.box(0.1, H + 0.05, 0.1, p.x + (across ? s * hw : 0), 0, p.y + (across ? 0 : s * hw), C.yellow, { r: 0.02 });
  b.box(across ? Space.DOORWAY + 0.1 : 0.1, 0.1, across ? 0.1 : Space.DOORWAY + 0.1, p.x, H, p.y, C.yellow, { r: 0.02 });
  b.box(across ? 1.1 : 0.5, 0.012, across ? 0.5 : 1.1, p.x, 0.012, p.y, C.yellow, { r: 0, flat: true });
  const body = new THREE.Mesh(b.geometry(), lit); body.castShadow = true; body.receiveShadow = true;
  const panes = new THREE.Mesh(v.geometry(), glass); panes.renderOrder = 6;
  g.add(body, panes);
  g.userData.solid = body;
  return g;
}

/* ---------- Bulles de conversation ---------- */
const MAX = 20;
export class Bubble {
  constructor() {
    this.pts = Array.from({ length: MAX }, () => new THREE.Vector3());
    this.mat = new THREE.ShaderMaterial({
      uniforms: { pts: { value: this.pts }, n: { value: 0 }, color: { value: new THREE.Color() }, fade: { value: 0 }, strong: { value: 0 }, time: { value: 0 } },
      vertexShader: 'varying vec2 vP; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vP = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `
        uniform vec3 pts[${MAX}]; uniform int n; uniform vec3 color; uniform float fade, strong, time; varying vec2 vP;
        void main(){
          float d = 1e3;
          for (int i = 0; i < ${MAX}; i++) { if (i >= n) break;
            float e = length(vP - pts[i].xy) - pts[i].z, k = .55, h = clamp(.5 + .5 * (d - e) / k, 0., 1.);
            d = mix(d, e, h) - k * h * (1. - h); }
          float aa = fwidth(d);
          float inside = 1. - smoothstep(-aa, aa, d);
          float fill = inside * mix(.07, .15, strong);
          float edge = inside * (1. - smoothstep(0., .8, -d)) * mix(.05, .2, strong);
          float line = (1. - smoothstep(.02, .02 + aa, abs(d + .03))) * mix(.45, .95, strong);
          float wave = strong * inside * .10 * smoothstep(.93, 1., sin(d * 5. + time * 2.4));
          float a = max(fill + edge + wave, line) * fade;
          if (a < .004) discard;
          gl_FragColor = vec4(color, a);
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.mat);
    this.mesh.position.y = 0.032; this.mesh.renderOrder = 2; this.mesh.visible = false; this.mesh.frustumCulled = false;
    this.r = 0;
  }
  // people : [{x, z}], radius : rayon voulu de chaque lobe
  set(people, color, strong, radius, time, dt, on) {
    const u = this.mat.uniforms;
    this.r = damp(this.r, on ? radius : 0.2, 9, dt);
    u.fade.value = damp(u.fade.value, on ? 1 : 0, 9, dt); u.time.value = time; u.strong.value = damp(u.strong.value, strong ? 1 : 0, 6, dt);
    this.mesh.visible = u.fade.value > 0.01;
    if (!people.length) return;
    u.color.value.set(color);
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    const n = Math.min(MAX, people.length);
    for (let i = 0; i < n; i++) { const p = people[i]; this.pts[i].set(p.x, p.z, this.r); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
    u.n.value = n;
    const m = this.r + 0.6;
    this.mesh.scale.set(x1 - x0 + 2 * m, 1, z1 - z0 + 2 * m); this.mesh.position.x = (x0 + x1) / 2; this.mesh.position.z = (z0 + z1) / 2;
  }
}
export { DEFS };
