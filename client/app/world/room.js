// La salle elle-même : sol, murs, espaces de parole dessinés au sol, salles vitrées.

import * as THREE from '../../vendor/three/three.module.min.js';
import { Build, GLOW } from './geo.js';
import { C, WOOD } from './palette.js';
import { solid } from './materials.js';
import { Garden } from './terrace.js';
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

// Une teinte par salle de réunion : on sait où on est sans lire la porte.
const ACCENT = { annexe_est: '#e6b69e', annexe_nord: '#b3c5e4', annexe_ouest: '#b4d0ba' };
const OAK = ['#d8b889', '#c9a673'];
const mix = (a, b, t) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();
// Murs : 0 = nord, 1 = ouest, 2 = sud, 3 = est. n : vers l'intérieur.
const INWARD = [[0, 1], [1, 0], [0, -1], [-1, 0]];

export class Room {
  constructor(world) {
    this.world = world;
    this.group = new THREE.Group();
    this.walls = []; this.doors = []; this.windows = []; this.annexes = [];
    this.lit = solid();
    // Les murs sont éclairés à plat : clairs partout, quel que soit le soleil.
    this.wallMat = [0, 1, 2, 3].map(() => new THREE.MeshBasicMaterial({ vertexColors: true }));
    this.pane = new THREE.MeshBasicMaterial({ toneMapped: false });
    this.outPane = new THREE.MeshBasicMaterial({ color: '#b7d3e2', toneMapped: false });
    this.shadeMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    this.washMat = new THREE.MeshBasicMaterial({ map: wash(), color: '#ffb866', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.logoMat = new THREE.MeshBasicMaterial({ color: C.navy, transparent: true, depthWrite: false, visible: false });
    new THREE.TextureLoader().load(new URL('../../img/logo.png', import.meta.url).href, (t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; this.logoMat.map = t; this.logoMat.visible = true; this.logoMat.needsUpdate = true; });
    this.key = '';
  }

  // cfg : { environment, gridSize, theme, annexes }
  build(cfg, theme, low) {
    const env = Environments.getPreset(cfg.environment), gs = cfg.gridSize, t = cfg.theme || {}, annexes = cfg.annexes || [];
    const f1 = t.floorColor1 || (theme.floor && theme.floor[0]) || env.floorColor1, f2 = t.floorColor2 || (theme.floor && theme.floor[1]) || env.floorColor2;
    const wall = theme.wall || env.wallColor, key = [gs, f1, f2, wall, cfg.environment, !!low, JSON.stringify(annexes)].join();
    if (this.view !== theme.view) { this.view = theme.view; if (this.pane.map) this.pane.map.dispose(); this.pane.map = outside(theme.view); this.pane.needsUpdate = true; }
    this.washMat.opacity = 0.08 + 0.62 * Math.pow(theme.glow, 1.3);
    this.wallMat.forEach((m, i) => m.color.set(theme.wallTint || '#ffffff').multiplyScalar([1, 0.93, 1, 0.93][i]));
    this.outPane.color.set('#b7d3e2').lerp(new THREE.Color('#ffd587'), clamp((theme.glow - 0.25) / 0.5, 0, 1));
    this.logoMat.color.set(theme.glow > 0.5 ? '#ffde59' : C.navy);
    this.gs = gs;
    if (this.garden) this.garden.light(theme);
    if (key === this.key) return;
    this.key = key;
    if (this.low !== !!low) { this.low = !!low; this.lit.dispose(); this.lit = solid({}, low); }
    this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    if (this.garden) this.garden.dispose();
    this.group.clear(); this.walls = []; this.doors = []; this.windows = []; this.garden = null;
    for (const m of [this.floorMat, this.oakMat]) if (m) { m.map.dispose(); m.dispose(); }

    const boxes = this.annexes = annexes.map((a) => Space.annexBox(a, gs)), wood = WOOD.includes(cfg.environment);
    const mat = (tex, rough) => (low ? new THREE.MeshLambertMaterial({ map: tex }) : new THREE.MeshStandardMaterial({ map: tex, roughness: rough, metalness: 0 }));
    this.floorMat = mat(floorTexture(f1, f2, wood), wood ? 0.5 : 0.42); this.oakMat = mat(floorTexture(OAK[0], OAK[1], true), 0.5);
    // Le motif suit le monde, pas la pièce : il ne saute pas d'un sol à l'autre.
    const floor = (r, m) => { const w = r.x1 - r.x0, h = r.y1 - r.y0, g = new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2), uv = g.attributes.uv, p = g.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) + r.x0 + w / 2) / 2, -(p.getZ(i) + r.y0 + h / 2) / 2); const f = new THREE.Mesh(g, m); f.position.set(r.x0 + w / 2, 0, r.y0 + h / 2); f.receiveShadow = true; this.group.add(f); };
    floor({ x0: 0, y0: 0, x1: gs, y1: gs }, this.floorMat);

    // Le socle : la salle flotte comme une maquette.
    const b = new Build({ ao: 0 }), edge = '#' + new THREE.Color(f2).offsetHSL(0, 0, -0.1).getHexString(), oak = '#' + new THREE.Color(OAK[1]).offsetHSL(0, 0, -0.12).getHexString();
    const base = (r, c) => { const w = r.x1 - r.x0, h = r.y1 - r.y0, x = (r.x0 + r.x1) / 2, z = (r.y0 + r.y1) / 2; b.box(w + 0.5, 0.36, h + 0.5, x, -0.372, z, c, { r: 0.12, seg: 3 }); b.box(w + 0.42, 0.26, h + 0.42, x, -0.61, z, C.navy, { r: 0.08, seg: 3 }); };
    base({ x0: 0, y0: 0, x1: gs, y1: gs }, edge);
    for (const x of boxes) if (!x.open) { floor(x.zone, this.oakMat); base(x.zone, oak); }

    for (let side = 0; side < 4; side++) this._mainWall(side, gs, wall, boxes.find((x) => (x.side + 2) % 4 === side));
    boxes.forEach((x, i) => { this._door(x, b); if (x.open) this.garden = new Garden(x, gs, this.lit, low); else this._annexWalls(x, annexes[i], gs, wall); });
    if (this.garden) { this.garden.light(theme); this.group.add(this.garden.group); }
    const body = new THREE.Mesh(b.geometry(), this.lit); body.receiveShadow = true; this.group.add(body);
  }
  // Ce que la maquette occupe au sol, jardin compris.
  get plots() { const r = [{ x0: 0, y0: 0, x1: this.gs, y1: this.gs }, ...this.annexes.filter((a) => !a.open).map((a) => a.zone)]; if (this.garden) r.push(this.garden.plot); return r; }

  // Un mur, ouvert sur sa pièce attenante par une baie vitrée.
  _mainWall(side, gs, color, box) {
    const half = gs / 2, sign = side === 1 || side === 2 ? -1 : 1, local = (v) => sign * (v - half), ends = [-half, half], o = { side, len: gs, color, main: true, wing: box || null };
    const p = [[half, 0], [0, half], [half, gs], [gs, half]][side], host = this._frame(p[0], p[1], side), along = (u) => half + sign * u;
    const put = (u0, u1, more) => { if (u1 - u0 > 0.05) this._segment(host, u0, u1, Object.assign({ first: u0 === -half, last: u1 === half, span: [along(u0), along(u1)].sort((x, y) => x - y) }, o, more)); };
    if (!box) return put(-half, half);
    // La terrasse a une façade pleine et une grande baie ; une salle, un mur tout en verre.
    const reach = box.open ? box.hw + 1.7 : 1e3, c = [local(Math.max(box.at, box.doorAt - reach)), local(Math.min(box.at + box.along, box.doorAt + reach))].sort((x, y) => x - y);
    put(ends[0], c[0], { facade: box.open }); this._bay(host, c[0], c[1], local(box.doorAt), box, Object.assign({ span: [along(c[0]), along(c[1])].sort((x, y) => x - y) }, o)); put(c[1], ends[1], { facade: box.open });
  }
  _annexWalls(box, annex, gs, wall) {
    const accent = ACCENT[box.id] || wall, r = box.zone, w = r.x1 - r.x0, h = r.y1 - r.y0, cx = (r.x0 + r.x1) / 2, cz = (r.y0 + r.y1) / 2;
    const gear = Space.annexLayout(annex, gs).filter((f) => DEFS[f.type].isScreen || DEFS[f.type].isBoard).map((f) => Object.assign({ screen: DEFS[f.type].isScreen }, Space.footprint(f)));
    for (let side = 0; side < 4; side++) {
      if (side === box.side) continue; // le mur commun est déjà là
      const len = side % 2 ? h : w, p = [[cx, r.y0], [r.x0, cz], [cx, r.y1], [r.x1, cz]][side], sign = side === 1 || side === 2 ? -1 : 1, mid = side % 2 ? cz : cx;
      // Ni fenêtre ni applique derrière l'écran et le tableau de la pièce.
      const busy = gear.filter((f) => Math.abs((side % 2 ? f.cx - p[0] : f.cy - p[1])) < 1.1).map((f) => ({ u: sign * ((side % 2 ? f.cy : f.cx) - mid), half: (side % 2 ? f.h : f.w) / 2 + 0.15, screen: f.screen }));
      // Le mur s'arrête juste avant la grande pièce : rien ne la perce.
      const line = box.across ? box.door.y : box.door.x, meets = (u) => side % 2 !== (box.across ? 0 : 1) && Math.abs(mid + sign * u - line) < 0.01, o = { side, len, color: side === (box.side + 2) % 4 ? accent : mix('#fbf8f2', accent, 0.45), first: true, last: true, busy, span: [mid - len / 2, mid + len / 2] };
      let u0 = -len / 2, u1 = len / 2; if (meets(u0)) { u0 += 0.05; o.first = false; } if (meets(u1)) { u1 -= 0.05; o.last = false; }
      this._segment(this._frame(p[0], p[1], side), u0, u1, o);
    }
  }
  _frame(x, z, side) { const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = [0, Math.PI / 2, Math.PI, -Math.PI / 2][side]; this.group.add(g); return g; }
  _keep(host, up, top, o) { host.add(up, top); this.walls.push(Object.assign({ up, top, k: null, nx: INWARD[o.side][0], nz: INWARD[o.side][1] }, o)); }

  // Dessiné face au sud, puis tourné par son cadre.
  _segment(host, u0, u1, o) {
    const H = WALL, b = new Build({ ao: 0.13, aoHeight: 1.5 }), up = new THREE.Group(), cap = new Build({ ao: 0 }), dk = '#' + new THREE.Color(o.color).offsetHSL(0, 0, -0.045).getHexString(), side = o.side;
    const e0 = o.first ? 0.18 : 0, e1 = o.last ? 0.18 : 0, L = u1 - u0, cx = (u0 + u1) / 2, ox = cx + (e1 - e0) / 2;
    b.box(L + e0 + e1, H, 0.18, ox, 0, -0.09, o.color, { r: 0 }); b.box(L, 0.15, 0.03, cx, 0, 0.012, C.white, { r: 0.01 });
    cap.box(L + e0 + e1 + 0.04, 0.07, 0.24, ox, 0, -0.09, C.navy, { r: 0.025 });
    const north = o.main && side === 0, logoX = -o.len / 2 + Math.max(2.2, o.len * 0.17), pane = { p: [], u: [], i: [] }, lights = [], trim = new Build({ ao: 0 }), front = o.main && side > 1;
    const n = o.main && L === o.len ? Math.max(1, Math.floor((o.len - 2) / 3.5)) : L < 2 ? 0 : Math.max(1, Math.round((L - 0.8) / 3.4)), step = (L - (L === o.len && o.main ? 1.4 : 0.6)) / n;
    const clearOf = (x, m) => !(north && (Math.abs(x) < 3.1 || Math.abs(x - logoX) < 1.2 + m * 0.7)) && !(o.busy || []).some((q) => Math.abs(x - q.u) < q.half + m);
    const outs = [];
    for (let i = 0; i < n; i++) {
      const x = cx + step * (i - (n - 1) / 2), w = Math.min(2.3, step - 0.8), y0 = 1.02, h = 1.5;
      if (i && !front) { const at = x - step / 2; if (clearOf(at, 0.35) && !(north && Math.abs(at) < 3.4)) lights.push(at); }
      // Au nord, on laisse le mur libre derrière l'estrade et sous le logo.
      if (w < 0.7 || !clearOf(x, w / 2)) continue;
      // Une vraie fenêtre : ébrasement, montants, vue dehors, tablette de bois.
      const q = pane.p.length / 3; pane.p.push(x - w / 2, y0, 0.004, x + w / 2, y0, 0.004, x + w / 2, y0 + h, 0.004, x - w / 2, y0 + h, 0.004); const u = ((i + side * 2) % 4) / 4; pane.u.push(u, 0, u + 0.25, 0, u + 0.25, 1, u, 1); pane.i.push(q, q + 1, q + 2, q, q + 2, q + 3);
      for (const s of [-1, 1]) trim.box(0.08, h + 0.16, 0.09, x + s * (w / 2 + 0.03), y0 - 0.08, 0.035, C.white, { r: 0.016 });
      for (const y of [y0 - 0.08, y0 + h]) trim.box(w + 0.14, 0.08, 0.09, x, y, 0.035, C.white, { r: 0.016 });
      trim.box(0.045, h, 0.045, x, y0, 0.02, C.white, { r: 0.01 }); trim.box(w, 0.045, 0.04, x, y0 + h * 0.64, 0.02, C.white, { r: 0.01 });
      trim.box(w + 0.36, 0.05, 0.2, x, y0 - 0.12, 0.09, C.woodLight, { r: 0.02 }); trim.box(w + 0.1, 0.02, 0.1, x, y0 - 0.14, 0.05, dk, { r: 0 });
      outs.push([x, w]);
      if (side === 1) { const v = new THREE.Vector3(x, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), host.rotation.y).add(host.position); this.windows.push({ x: v.x, z: v.z, w }); }
    }
    // Des lattes de bois derrière l'estrade, et derrière l'écran de chaque salle.
    const slats = (x, count) => { const w = count * 0.247; trim.box(w - 0.08, H - 0.3, 0.012, x, 0.15, 0.006, '#7d5735', { r: 0 }); for (let i = 0; i < count; i++) trim.box(0.13, H - 0.32, 0.06, x + (i - (count - 1) / 2) * 0.247, 0.16, 0.03, i % 2 ? C.wood : C.woodLight, { r: 0.014 }); };
    if (north) slats(0, 25); for (const q of o.busy || []) if (q.screen) slats(q.u, 13);
    const shades = new Build({ ao: 0 }); for (const x of lights) { trim.box(0.06, 0.1, 0.02, x, 1.91, 0.01, C.navy, { r: 0.008 }); trim.box(0.03, 0.03, 0.08, x, 1.95, 0.05, C.navy, { r: 0.008 }); shades.cyl(0.058, 0.058, 0.27, x, 1.83, 0.105, '#fff1cf', { seg: 18 }); for (const y of [1.82, 2.09]) shades.cyl(0.062, 0.062, 0.022, x, y, 0.105, '#d9b26a', { seg: 18 }); }
    up.add(new THREE.Mesh(b.geometry(), this.wallMat[side]));
    if (trim.p.length) up.add(new THREE.Mesh(trim.geometry(), this.wallMat[side]));
    if (pane.i.length) { const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute(pane.p, 3)); pg.setAttribute('uv', new THREE.Float32BufferAttribute(pane.u, 2)); pg.setIndex(pane.i); up.add(new THREE.Mesh(pg, this.pane)); }
    if (north && logoX - 1.05 > u0 && logoX + 1.05 < u1) { const l = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.1 * 448 / 900), this.logoMat); l.position.set(logoX, 2.36, 0.02); up.add(l); }
    if (lights.length) { const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.5, 2.7), this.washMat, lights.length), t = new THREE.Matrix4(); lights.forEach((x, i) => m.setMatrixAt(i, t.makeTranslation(x, 1.85, 0.014))); m.renderOrder = 1; up.add(m, new THREE.Mesh(shades.geometry(), this.shadeMat)); }
    if (o.facade) this._facade(up, u0 - e0, u1 + e1, outs);
    this._keep(host, up, new THREE.Mesh(cap.geometry(), this.lit), o);
  }

  // Côté terrasse, la salle a une vraie façade : bardage, fenêtres, lanternes.
  _facade(up, u0, u1, outs) {
    const b = new Build({ ao: 0.2, aoHeight: 1.2 }), g = new Build({ ao: 0 }), H = WALL, L = u1 - u0, cx = (u0 + u1) / 2, n = Math.max(2, Math.round(L / 0.21)), s = L / n;
    b.box(L, 0.3, 0.05, cx, 0, -0.205, C.navy, { r: 0.012 }); b.box(L, H - 0.3, 0.012, cx, 0.3, -0.186, '#8a5f3a', { r: 0 });
    for (let i = 0; i < n; i++) { const x = u0 + s * (i + 0.5); b.box(s - 0.022, H - 0.32, 0.032, x, 0.31, -0.206, [C.wood, C.woodLight, '#d3a670'][(i * 7) % 3], { r: 0 }); }
    for (const [x, w] of outs) {
      g.box(w, 1.5, 0.01, x, 1.02, -0.242, '#ffffff', { r: 0 });
      for (const k of [-1, 1]) b.box(0.09, 1.68, 0.07, x + k * (w / 2 + 0.03), 0.93, -0.245, C.navy, { r: 0.014 }); for (const y of [0.93, 2.52]) b.box(w + 0.15, 0.09, 0.07, x, y, -0.245, C.navy, { r: 0.014 });
      b.box(0.045, 1.5, 0.04, x, 1.02, -0.25, C.navy, { r: 0.01 }); b.box(w + 0.24, 0.16, 0.2, x, 0.78, -0.31, C.navyDeep, { r: 0.02 }); // une jardinière sous chaque fenêtre
      for (let i = 0, k = Math.round(w / 0.15); i < k; i++) { const p = x - w / 2 + 0.07 + i * 0.15; b.ball(0.095, p, 0.97, -0.31 - (i % 2) * 0.03, [C.leaf, C.leafLight, C.leafDark][i % 3], { seg: 7 }); if (i % 2) b.ball(0.036, p, 1.06, -0.37, ['#f0899b', '#ffde59', '#ffffff'][i % 3], { seg: 6 }); }
    }
    for (const x of [u0 + 0.5, u1 - 0.5]) { b.box(0.1, 0.16, 0.05, x, 1.98, -0.24, C.black, { r: 0.01 }); b.box(0.12, 0.03, 0.14, x, 2.24, -0.3, C.black, { r: 0.01 }); b.box(0.12, 0.03, 0.14, x, 1.96, -0.3, C.black, { r: 0.01 }); b.box(0.085, 0.24, 0.1, x, 1.99, -0.3, '#ffd98a', { r: 0.01, m: GLOW, flat: true }); }
    const f = new THREE.Mesh(b.geometry(), this.lit); f.castShadow = true; f.receiveShadow = true; up.add(f, new THREE.Mesh(g.geometry(), this.outPane));
  }

  // Baie vitrée : montants marine, traverse à hauteur de porte, passage libre.
  _bay(host, u0, u1, door, box, o) {
    const H = WALL, T = DOOR_H, z = -0.125, b = new Build({ ao: 0 }), v = new Build({ ao: 0 }), up = new THREE.Group(), cap = new Build({ ao: 0 }), d0 = door - box.hw, d1 = door + box.hw, L = u1 - u0, cx = (u0 + u1) / 2;
    b.box(L, 0.1, 0.11, cx, H - 0.1, z, C.navy, { r: 0.02 }); b.box(L, 0.07, 0.09, cx, T, z, C.navy, { r: 0.016 });
    const run = (a, c, y0, y1) => { const w = c - a; if (w < 0.08) return; const n = Math.max(1, Math.round(w / 1.45)); for (let i = 0; i <= n; i++) b.box(0.06, y1 - y0, 0.09, a + 0.03 + (w - 0.06) * (i / n), y0, z, C.navy, { r: 0.014 }); v.box(w, y1 - y0, 0.016, (a + c) / 2, y0, z, '#ffffff', { r: 0 }); };
    for (const [a, c] of [[u0, d0], [d1, u1]]) { if (c - a > 0.08) { b.box(c - a, 0.14, 0.11, (a + c) / 2, 0, z, C.navy, { r: 0.02 }); run(a, c, 0.12, T); } }
    run(u0, u1, T + 0.05, H - 0.08);
    cap.box(L, 0.07, 0.24, cx, 0, -0.09, C.navy, { r: 0.025 });
    const body = new THREE.Mesh(b.geometry(), this.lit); body.castShadow = true; const panes = new THREE.Mesh(v.geometry(), this.world.mat.glass); panes.renderOrder = 6;
    up.add(body, panes); this._keep(host, up, new THREE.Mesh(cap.geometry(), this.lit), Object.assign({ bay: true }, o));
  }
  // Le cadre jaune ne se couche jamais : on voit toujours par où passer.
  _door(box, floor) {
    const g = new THREE.Group(), b = new Build({ ao: 0 }), T = DOOR_H, w = box.hw, z = 0.125;
    for (const s of [-1, 1]) b.box(0.09, T + 0.07, 0.15, s * w, 0, z, C.yellow, { r: 0.02 }); b.box(w * 2 + 0.09, 0.09, 0.15, 0, T, z, C.yellow, { r: 0.02 });
    const frame = new THREE.Mesh(b.geometry(), this.lit); frame.castShadow = true; g.add(frame);
    const n = box.open ? 2 : 1, leaves = [];
    for (let i = 0; i < n; i++) {
      const W = w * 2 / n, f = new Build({ ao: 0 }), v = new Build({ ao: 0 }), leaf = new THREE.Group(), side = n === 1 ? 1 : i ? 1 : -1, hx = -side * (W / 2 - 0.13);
      for (const s of [-1, 1]) f.box(0.05, T - 0.04, 0.035, s * (W / 2 - 0.025), 0.02, 0, C.navy, { r: 0.012 }); for (const y of [0.02, T - 0.1]) f.box(W, 0.08, 0.035, 0, y, 0, C.navy, { r: 0.012 });
      f.box(0.025, 0.42, 0.06, hx, 0.86, 0, C.yellow, { r: 0.01 }); v.box(W - 0.08, T - 0.2, 0.012, 0, 0.1, 0, '#ffffff', { r: 0 });
      const fm = new THREE.Mesh(f.geometry(), this.lit), vm = new THREE.Mesh(v.geometry(), this.world.mat.glass); vm.renderOrder = 6; leaf.add(fm, vm);
      const home = n === 1 ? 0 : side * W / 2; leaf.position.set(home, 0, z + 0.07); g.add(leaf); leaves.push({ leaf, home, slide: side * (W - 0.12) });
    }
    // Repère du dessin : x le long du mur, z vers la pièce attenante.
    g.position.set(box.door.x, 0, box.door.y); g.rotation.y = [0, Math.PI / 2, Math.PI, -Math.PI / 2][box.side]; this.group.add(g);
    const s = box.across ? [w * 2, 0.25] : [0.25, w * 2]; floor.box(s[0], 0.012, s[1], box.door.x + box.dx * 0.125, 0.001, box.door.y + box.dy * 0.125, C.yellow, { r: 0, flat: true });
    this.doors.push({ g, leaves, open: 0, x: box.door.x + box.dx * 0.125, z: box.door.y + box.dy * 0.125, reach: 1.35 + w * 0.6 });
  }

  // Seuls les murs du fond restent debout : on voit toujours l'intérieur. Dans
  // une pièce attenante, le mur commun change de rôle : il s'ouvre ou se dresse.
  update(az, plan, at, people, view, dt) {
    const cx = Math.sin(az), cz = Math.cos(az), here = at && this.annexes.find((a) => at.x > a.zone.x0 && at.x < a.zone.x1 && at.z > a.zone.y0 && at.z < a.zone.y1);
    const back = (nx, nz) => clamp((nx * cx + nz * cz + 0.12) / 0.3, 0.035, 1);
    for (const w of this.walls) {
      let k = back(w.nx, w.nz);
      if (here && w.wing === here) {
        const f = back(-w.nx, -w.nz), lean = here.across ? cx : cz, a = here.at + Math.min(0, lean) * 4.5, b = here.at + here.along + Math.max(0, lean) * 4.5;
        if (w.bay || here.open) k = f; else if (f < 0.5 && w.span[0] < b - 0.3 && w.span[1] > a + 0.3) k = Math.min(k, f);
      }
      w.k = w.k === null ? k : damp(w.k, k, 11, dt);
      const s = Math.max(0.035, w.k * (1 - plan * 0.93));
      w.up.scale.y = s; w.top.position.y = WALL * s - 0.01; if (!w.bay) w.up.children.forEach((c, i) => { if (i) c.visible = s > 0.4; });
    }
    for (const d of this.doors) {
      let open = 0; for (const p of people || []) if (Math.hypot(p.x - d.x, p.z - d.z) < d.reach) { open = 1; break; }
      d.open = damp(d.open, open, open ? 9 : 4, dt); for (const l of d.leaves) l.leaf.position.x = l.home + l.slide * d.open; d.g.scale.y = 1 - plan * 0.9;
    }
    if (this.garden) this.garden.update(back, view, dt);
  }
}
const DOOR_H = 2.2;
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
  uniform vec2 size; uniform vec3 color; uniform float lit, time, dash, hover, rest; varying vec2 vP;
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
    a *= mix(rest, 1., max(lit, hover));
    if (a < .004) discard;
    gl_FragColor = vec4(mix(color, mix(color, vec3(1.), .5), step(line * .62, fill + inner)), a);
    #include <colorspace_fragment>
  }`;
const ZONE_VERT = 'varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }';

export const ZONE_COLORS = { closed: '#ff8a5c', collab: '#3bb7a8', talk: '#5b7cfa', table: '#e8a91c', terrace: '#5fae6e' };

export function zoneMesh(zone) {
  const w = zone.x1 - zone.x0, h = zone.y1 - zone.y0;
  const mat = new THREE.ShaderMaterial({
    uniforms: { size: { value: new THREE.Vector2(w, h) }, color: { value: new THREE.Color(ZONE_COLORS[zone.kind]) }, lit: { value: 0 }, hover: { value: 0 }, time: { value: 0 }, dash: { value: zone.kind === 'closed' ? 0 : 1 }, rest: { value: zone.annex ? 0 : 1 } },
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
