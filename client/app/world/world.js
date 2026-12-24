// Le monde 3D : scène, lumière, caméra isométrique libre, mobilier, personnages,
// surfaces vivantes (tableaux, écrans), sélection à la souris.
// Il ne connaît ni le réseau ni l'interface : on lui dit quoi montrer.

import * as THREE from '../../vendor/three/three.module.min.js';
import { furnitureGeometry, SURFACES } from './furniture.js';
import { Camps } from './camps.js';
import { Room, zoneMesh, glassRoom, Bubble, ZONE_COLORS, DEFS } from './room.js';
import { Avatar, HEIGHT } from './avatar.js';
import { Fx } from './fx.js';
import { themeOf, C } from './palette.js';
import { solid, studio, setRim, glass } from './materials.js';
import { Ground } from './ground.js';
import { paintBoard, fit } from '../board-paint.js';
import { clamp, damp, dampAngle, lerp } from '../util.js';

const { Space } = window.INSUFFLE;
const RAD = Math.PI / 180, FOV = 24, ISO_AZ = 45 * RAD, ISO_EL = 36 * RAD, PLAN_EL = 88.6 * RAD;
const V = new THREE.Vector3(), V2 = new THREE.Vector3();

export const supported = () => { try { return !!document.createElement('canvas').getContext('webgl2'); } catch (e) { return false; } };

export class World {
  constructor(canvas, opts) {
    this.canvas = canvas; this.o = Object.assign({ maxRatio: 2 }, opts);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    // Vérifier chaque shader bloque le démarrage : utile en développement, pas en ligne.
    this.renderer.debug.checkShaderErrors = location.hostname === 'localhost';
    // Sans carte graphique (poste bridé, bureau à distance), on part léger d'emblée.
    const gl = this.renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info'); this.software = /swiftshader|llvmpipe|software|basic render/i.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 1, 400);
    this.cam = { x: 10, z: 10, y: 0.7, az: ISO_AZ, el: ISO_EL, view: 11, plan: 0, tx: 10, tz: 10, ty: 0.7, taz: ISO_AZ, tel: ISO_EL, tview: 11, tplan: 0 };
    this.inset = { r: 0, l: 0, tr: 0, tl: 0, b: 0, tb: 0 }; // place prise par les panneaux

    this.hemi = new THREE.HemisphereLight(); this.sun = new THREE.DirectionalLight();
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(1536, 1536); this.sun.shadow.bias = -0.0005; this.sun.shadow.normalBias = 0.03; this.sun.shadow.radius = 2.4; this.sun.shadow.intensity = 0.8;
    this.scene.add(this.hemi, this.sun, this.sun.target);

    this.stage = new THREE.Group(); this.scene.add(this.stage); // tout ce qui est « la salle »
    this.room = new Room(this); this.stage.add(this.room.group);
    this.things = new THREE.Group(); this.stage.add(this.things);
    this.fx = new Fx(); this.scene.add(this.fx.group);
    this.soil = new Ground(); this.stage.add(this.soil.group);

    this.mat = {
      solid: solid(), hover: solid({ emissive: '#4a3c0c' }), ghost: solid({ transparent: true, opacity: 0.22, depthWrite: false }),
      good: solid({ transparent: true, opacity: 0.78, emissive: '#15492e' }), bad: solid({ transparent: true, opacity: 0.6, emissive: '#8a1f1f' }),
      glass: glass(),
    };
    this.items = new Map();   // id → { item, obj, mesh, surf, zone, … }
    this.zoneMeshes = new Map();
    this.camps = new Camps(); this.scene.add(this.camps.group);
    this.avatars = new Map();
    this.bubbles = [];
    this.boardData = new Map();
    this.time = 0; this.ratio = Math.min(this.o.maxRatio, window.devicePixelRatio || 1); this.slow = 0; this.fast = 0;
    this.ray = new THREE.Raycaster();
    this.hoverId = null; this.selectedId = null;
    this.space = Space.build([], 20);
    this.theme = themeOf('jour');
    this.resize();
    this._idle = this._idleScreen();
    // Un téléphone peut vider la carte graphique en arrière-plan. Three.js remet formes et
    // images ; les reflets, calculés sur la carte, sont à refaire.
    canvas.addEventListener('webglcontextrestored', () => { this._env = this.envRT = null; if (this.cfg) this.setRoom(this.cfg); });
  }

  /* ================= Salle ================= */

  setRoom(cfg) {
    this.cfg = cfg;
    this.theme = themeOf(cfg.theme && cfg.theme.preset);
    const t = this.theme;
    this.hemi.color.set(t.fill); this.hemi.groundColor.set(t.ground); this.hemi.intensity = t.fillI;
    this.sun.color.set(t.sun); this.sun.intensity = t.sunI;
    setRim(t);
    if (this.quality !== 'low' && this._env !== t) { this._env = t; if (this.envRT) this.envRT.dispose(); this.envRT = studio(this.renderer, t); }
    this.scene.environment = this.quality === 'low' ? null : this.envRT.texture; this.scene.environmentIntensity = t.envK;
    if (this.quality === 'low') this.hemi.intensity = t.fillI + 1.05;
    this.mat.glass.uniforms.tint.value.set(t.sky[0]).lerp(new THREE.Color('#ffffff'), t.glow > 0.5 ? 0.15 : 0.55); this.mat.glass.uniforms.k.value = t.glow > 0.5 ? 0.75 : 1;
    this.room.build(cfg, t, this.quality === 'low'); this.soil.setRoom(cfg.gridSize, t, this.room, this.quality === 'low');
    if (this.quality !== 'low') for (const m of [this.room.floorMat, this.room.oakMat]) { m.envMap = this.envRT.texture; m.envMapIntensity = t.envK * 0.36; m.needsUpdate = true; }
    for (const r of this.items.values()) if (r.halo) r.halo.material.opacity = 0.35 + 0.65 * t.glow;
    this._rebuildSpace();
  }
  background() { const s = this.theme.sky; return `linear-gradient(168deg, ${s[0]} 0%, ${s[1]} 55%, ${s[2]} 100%)`; }

  setFurniture(list) {
    const keep = new Set(list.map((i) => i.id));
    for (const id of [...this.items.keys()]) if (!keep.has(id)) this._drop(id);
    for (const it of list) this._place(it);
    this._rebuildSpace();
  }
  putFurniture(it) { this._place(it); this._rebuildSpace(); }
  removeFurniture(id) { this._drop(id); this._rebuildSpace(); }

  _rebuildSpace() {
    const gs = this.cfg ? this.cfg.gridSize : 20;
    this.space = Space.build([...this.items.values()].map((r) => r.item).filter((i) => !i.virtual), gs, this.cfg ? this.cfg.annexes : []);
    const seen = new Set();
    for (const z of this.space.zones) {
      if (z.kind === 'terrace') continue; // le deck se voit déjà
      seen.add(z.id);
      const key = [z.kind, z.x0, z.y0, z.x1, z.y1].join();
      let m = this.zoneMeshes.get(z.id);
      if (!m || m.userData.key !== key) {
        if (m) { this.stage.remove(m); m.geometry.dispose(); m.material.dispose(); }
        m = zoneMesh(z); m.userData.key = key; this.zoneMeshes.set(z.id, m); this.stage.add(m);
      }
      m.userData.zone = z;
      // Les portes des salles vitrées dépendent des bords de la salle.
      const r = this.items.get(z.id);
      if (z.kind === 'closed' && r && r.wallKey !== key + gs + z.item.door) { this._glass(r, gs); r.wallKey = key + gs + z.item.door; }
    }
    for (const [id, m] of this.zoneMeshes) if (!seen.has(id)) { this.stage.remove(m); m.geometry.dispose(); m.material.dispose(); this.zoneMeshes.delete(id); }
    this.spaceVersion = (this.spaceVersion || 0) + 1;
    this.soil.dirty([...this.items.values()]); this.camps.move();
  }
  // Débat mouvant : camps au sol, ou null pour les effacer.
  setCamps(camps) { this.camps.set(camps, this); }
  countCamps(n) { this.camps.count(n); }
  _glass(r, gs) {
    if (r.glass) { r.obj.remove(r.glass); r.glass.children.forEach((c) => c.geometry.dispose()); }
    r.obj.position.set(0, 0, 0); r.obj.rotation.y = 0;
    r.glass = glassRoom(r.item, gs, this.mat.glass, this.mat.solid); r.mesh = r.glass.userData.solid; r.obj.add(r.glass);
  }

  _place(item) {
    let r = this.items.get(item.id);
    const def = DEFS[item.type]; if (!def) return;
    if (r && r.item.type !== item.type) { this._drop(item.id); r = null; }
    if (!r) {
      r = { item, def, obj: new THREE.Group(), y: 0 };
      r.obj.userData.id = item.id;
      this.items.set(item.id, r);
      if (!def.isZone) {
        r.mesh = new THREE.Mesh(furnitureGeometry(item), this.mat.solid);
        r.mesh.castShadow = !def.isCarpet; r.mesh.receiveShadow = true; r.obj.add(r.mesh);
        if (SURFACES[item.type]) this._surface(r);
        if (def.isLamp) r.obj.add(r.halo = this._halo(...(def.glow || [1.55, 1.7, '#ffdf9a'])));
        if (def.isPartition) { const g = new THREE.Mesh(new THREE.BoxGeometry(2.9, 1.55, 0.02), this.mat.glass); g.position.y = 0.86; r.obj.add(g); }
        if (def.isDoor) r.obj.add(r.portal = this._portal());
      }
      this.things.add(r.obj);
    }
    r.item = item;
    if (!def.isZone) {
      const f = Space.footprint(item);
      r.fp = f; r.obj.position.set(f.cx, 0, f.cy); r.obj.rotation.y = (item.rotation || 0) * RAD;
      const g = furnitureGeometry(item); if (r.mesh.geometry !== g) r.mesh.geometry = g;
      if (SURFACES[item.type]) this._lean(r, this.cam.plan);
      if (r.portal) r.portal.material.uniforms.on.value = item.linkedDoorId ? 1 : 0.25;
    } else r.fp = Space.footprint(item);
  }
  // Vu du dessus, tableaux et écrans se couchent : on lit toujours ce qui est écrit.
  _lean(r, plan) {
    const a = plan * 1.12, y = SURFACES[r.item.type][2], yaw = r.obj.rotation.y, k = Math.sin(a) * y; r.obj.rotation.order = 'YXZ'; r.obj.rotation.x = -a;
    r.obj.position.set(r.fp.cx + Math.sin(yaw) * k, y - Math.cos(a) * y, r.fp.cy + Math.cos(yaw) * k);
  }
  _drop(id) {
    const r = this.items.get(id); if (!r) return;
    this.things.remove(r.obj);
    if (r.tex && r.tex !== this._idle) r.tex.dispose();
    if (r.surf) { r.surf.geometry.dispose(); r.surf.material.dispose(); }
    this.items.delete(id);
  }

  _halo(y, size, color) {
    if (!this._haloTex) {
      const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), rg = g.createRadialGradient(64, 64, 2, 64, 64, 64);
      rg.addColorStop(0, 'rgba(255,255,255,.75)'); rg.addColorStop(0.3, 'rgba(255,255,255,.26)'); rg.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = rg; g.fillRect(0, 0, 128, 128);
      this._haloTex = new THREE.CanvasTexture(c);
    }
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this._haloTex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.35 + 0.65 * this.theme.glow }));
    s.scale.setScalar(size); s.position.y = y; return s;
  }
  _portal() {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 2.02), new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 }, on: { value: 1 } }, transparent: true, side: THREE.DoubleSide, depthWrite: false,
      vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform float time, on; varying vec2 u; void main(){ vec2 p = (u - vec2(.5, .5)) * vec2(.84, 2.02); float top = p.y - .59; float d = top > 0. ? length(vec2(p.x, top)) - .4 : abs(p.x) - .4; if (d > 0.) discard;
        float a = atan(p.y * .5, p.x), r = length(p * vec2(1., .5)); float s = sin(a * 3. + r * 16. - time * 2.6) * .5 + .5; vec3 c = mix(vec3(.16, .2, .62), vec3(.62, .82, 1.), s * smoothstep(.5, .0, r)); c = mix(c, vec3(1., .87, .35), smoothstep(-.07, 0., d) * .8);
        gl_FragColor = vec4(c, .35 + .5 * on);
        #include <colorspace_fragment>
      }` }));
    m.position.y = 1.04; m.renderOrder = 5; return m;
  }

  /* ================= Surfaces vivantes ================= */

  _idleScreen() {
    const c = document.createElement('canvas'); c.width = 1000; c.height = 560; const g = c.getContext('2d');
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const paint = (logo) => {
      const l = g.createLinearGradient(0, 0, 1000, 560); l.addColorStop(0, '#14224a'); l.addColorStop(1, '#0a1124'); g.fillStyle = l; g.fillRect(0, 0, 1000, 560);
      g.strokeStyle = 'rgba(255,255,255,.05)'; g.lineWidth = 2; for (let i = -560; i < 1000; i += 70) { g.beginPath(); g.moveTo(i, 560); g.lineTo(i + 560, 0); g.stroke(); }
      if (logo) g.drawImage(logo, 300, 110, 400, 199);
      g.fillStyle = '#ffde59'; g.beginPath(); g.roundRect(330, 372, 340, 64, 32); g.fill();
      g.fillStyle = '#0c1629'; g.font = '700 28px Inter, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('Partagez votre écran', 500, 405);
      t.needsUpdate = true;
    };
    paint();
    const im = new Image(); im.onload = () => { paint(im); if (document.fonts) document.fonts.ready.then(() => paint(im)); }; im.src = new URL('../../img/logo.png', import.meta.url).href;
    return t;
  }
  _surface(r) {
    const [w, h, y, z, tilt] = SURFACES[r.item.type], m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ toneMapped: false }));
    m.position.set(0, y, z); m.rotation.x = tilt; r.surf = m; r.obj.add(m);
    if (r.def.isScreen) { m.material.map = this._idle; return; }
    r.canvas = document.createElement('canvas'); r.canvas.width = 640; r.canvas.height = Math.round(640 * h / w);
    r.tex = new THREE.CanvasTexture(r.canvas); r.tex.colorSpace = THREE.SRGBColorSpace; r.tex.anisotropy = 8; m.material.map = r.tex;
    this.paintBoard(r.item.id, null);
  }
  // Miniature en direct d'un tableau de la salle.
  paintBoard(itemId, board) {
    const r = this.items.get(itemId); if (!r || !r.canvas) return;
    const w = r.canvas.width, h = r.canvas.height, g = r.canvas.getContext('2d'), empty = !board || !(board.strokes.length || board.texts.length || board.postits.length || (board.images || []).length || board.template);
    if (empty) {
      paintBoard(g, { strokes: [], texts: [], postits: [] }, { x: 0, y: 0, s: 1 }, w, h);
      const cols = ['#ffe066', '#ff9f7d', '#9ad6c4', '#a9c4f5'];
      g.setTransform(1, 0, 0, 1, 0, 0);
      if (r.def.isPostItBoard) { g.globalAlpha = 0.5; for (let i = 0; i < 4; i++) { g.save(); g.translate(w * (0.2 + i * 0.2), h * 0.4); g.rotate((i % 2 ? 1 : -1) * 0.06); g.fillStyle = cols[i]; g.fillRect(-46, -46, 92, 92); g.restore(); } g.globalAlpha = 1; } else { g.strokeStyle = '#c9cedd'; g.lineWidth = 7; g.lineCap = 'round'; g.beginPath(); g.moveTo(w * 0.24, h * 0.42); g.bezierCurveTo(w * 0.4, h * 0.2, w * 0.5, h * 0.6, w * 0.76, h * 0.32); g.stroke(); }
      g.fillStyle = '#8f97ad'; g.font = `700 ${Math.round(w * (r.def.isFlipchart ? 0.075 : 0.052))}px Inter, sans-serif`; g.textAlign = 'center'; g.fillText(r.item.label || (r.def.isPostItBoard ? 'Mur de post-it' : r.def.isFlipchart ? 'Paperboard' : 'Tableau blanc'), w / 2, h * 0.78);
    } else paintBoard(g, board, fit(board, w, h, 22), w, h);
    r.tex.needsUpdate = true;
  }
  // video : élément <video> ou null pour revenir à l'image d'attente
  setScreen(itemId, video) {
    const r = this.items.get(itemId); if (!r || !r.surf || r.video === video) return;
    if (r.tex) { r.tex.dispose(); r.tex = null; }
    r.video = video || null;
    if (video) { r.tex = new THREE.VideoTexture(video); r.tex.colorSpace = THREE.SRGBColorSpace; r.surf.material.map = r.tex; } else r.surf.material.map = this._idle;
    r.surf.material.needsUpdate = true; r.surf.scale.set(1, 1, 1);
  }
  // Une image fixe sur un écran : une diapositive, une affiche.
  setPoster(itemId, canvas) {
    const r = this.items.get(itemId); if (!r || !r.surf || r.video) return;
    if (!r.poster) { if (r.tex) r.tex.dispose(); r.poster = r.tex = new THREE.CanvasTexture(canvas); r.tex.colorSpace = THREE.SRGBColorSpace; r.tex.anisotropy = 8; r.surf.material.map = r.tex; r.surf.material.needsUpdate = true; }
    r.tex.needsUpdate = true;
  }
  _fitScreens() { // garde les proportions de l'écran partagé
    for (const r of this.items.values()) if (r.video && r.video.videoWidth) {
      const [w, h] = SURFACES.screen, a = r.video.videoWidth / r.video.videoHeight, b = w / h;
      r.surf.scale.set(a < b ? a / b : 1, a > b ? b / a : 1, 1);
    }
  }

  /* ================= Personnages ================= */

  addAvatar(id, look) { let a = this.avatars.get(id); if (a) { a.setLook(look); return a; } a = new Avatar(look); a.state = { x: 0, z: 0, dx: 0, dy: 1, speed: 0 }; this.avatars.set(id, a); this.scene.add(a.group); return a; }
  removeAvatar(id) { const a = this.avatars.get(id); if (!a) return; this.scene.remove(a.group); a.dispose(); this.avatars.delete(id); }

  // groups : [{ people: [{x,z}], mine }]
  setBubbles(groups, radius, color) { this._groups = groups; this._radius = radius; this._bubbleColor = color; }

  /* ================= Caméra ================= */

  // Cible suivie ; snap = immédiat
  look(x, z, y, snap) { const c = this.cam; c.tx = x; c.tz = z; c.ty = y === undefined ? 0.7 : y; if (snap) { c.x = x; c.z = z; c.y = c.ty; } }
  zoom(f, at) { const c = this.cam; c.tview = clamp(c.tview * f, 3.4, Math.max(this.space.bounds.w, this.space.bounds.h) * 1.5 + 6); }
  rotate(d) { this.cam.taz += d; }
  tilt(d) { if (!this.cam.tplan) this.cam.tel = clamp(this.cam.tel + d, 20 * RAD, 66 * RAD); }
  snapAz() { this.cam.taz = Math.round((this.cam.taz - ISO_AZ) / (Math.PI / 2)) * (Math.PI / 2) + ISO_AZ; }
  resetView() { const c = this.cam; c.taz = Math.round((c.taz - ISO_AZ) / (Math.PI * 2)) * Math.PI * 2 + ISO_AZ; c.tel = ISO_EL; c.tview = this.defaultView(); c.tplan = 0; }
  defaultView() { return this.w < this.h ? 13 : 10.5; }
  setPlan(on) {
    const c = this.cam; if (!!c.tplan === !!on) return; c.tplan = on ? 1 : 0;
    // À plat, on s'aligne sur les murs ; au retour, on retrouve l'angle iso.
    if (on) { this._saved = { az: c.taz, view: c.tview }; c.taz = Math.round((c.taz - ISO_AZ) / (Math.PI / 2)) * (Math.PI / 2); } else if (this._saved) { c.taz = this._saved.az; c.tview = this._saved.view; }
  }
// Tout le lieu dans la zone visible : grande pièce, terrasse et salles.
  fitRoom() {
    const b = this.space.bounds, c = this.cam, w = Math.max(320, this.w - this.inset.tl - this.inset.tr), h = Math.max(260, this.h - this.inset.tb), turned = Math.abs(Math.sin(c.taz)) > 0.7, m = (b.w + b.h) / 2; this.look(b.cx, b.cy, 0);
    c.tview = c.tplan ? Math.max((turned ? b.w : b.h) * 1.1 * this.h / h, (turned ? b.h : b.w) * 1.1 * this.h / w) : Math.max((m * 0.86 + 4) * this.h / h, m * 1.34 * this.h / w);
  }

  _updateCamera(dt) {
    const c = this.cam, k = this.o.snap ? 1e3 : 1;
    c.x = damp(c.x, c.tx, 7.5 * k, dt); c.z = damp(c.z, c.tz, 7.5 * k, dt); c.y = damp(c.y, c.ty, 6 * k, dt);
    c.az = damp(c.az, c.taz, 8 * k, dt); c.view = damp(c.view, c.tview, 9 * k, dt); c.plan = damp(c.plan, c.tplan, 6.5 * k, dt); c.el = damp(c.el, c.tplan ? PLAN_EL : c.tel, 6.5 * k, dt);
    const i = this.inset; i.r = damp(i.r, i.tr, 9 * k, dt); i.l = damp(i.l, i.tl, 9 * k, dt); i.b = damp(i.b, i.tb, 9 * k, dt);
    const d = c.view / (2 * Math.tan(FOV * RAD / 2)), ce = Math.cos(c.el), cam = this.camera;
    cam.position.set(c.x + Math.sin(c.az) * ce * d, c.y + Math.sin(c.el) * d, c.z + Math.cos(c.az) * ce * d);
    const reach = Math.max(this.space.bounds.w, this.space.bounds.h) * 1.5 + 8; cam.near = Math.max(1, d - reach); cam.far = d + reach + 12;
    cam.lookAt(c.x, c.y, c.z);
    // Décale l'image pour que l'avatar reste au centre de la zone visible.
    cam.setViewOffset(this.w, this.h, (i.r - i.l) / 2, i.b / 2, this.w, this.h);
    cam.updateMatrixWorld();
    this.room.update(c.az, c.plan, { x: c.tx, z: c.tz }, [...this.avatars.values()].map((a) => a.state), c.view, this.o.snap ? 1e3 : dt);
  }
  // Direction clavier (x : droite, y : haut) → direction dans la salle.
  heading(x, y) { const a = this.cam.taz; const dx = x * Math.cos(a) - y * Math.sin(a), dz = -x * Math.sin(a) - y * Math.cos(a); return { dx, dy: dz }; }

  project(x, y, z) { V.set(x, y, z).project(this.camera); return { x: (V.x + 1) / 2 * this.w, y: (1 - V.y) / 2 * this.h, on: V.z < 1 && V.z > -1 }; }
  // Pixels par mètre à la hauteur de la cible, pour doser étiquettes et vignettes.
  get scale() { return this.h / this.cam.view; }

  /* ================= Sélection ================= */

  _cast(px, py) { const r = this.canvas.getBoundingClientRect(); this.ray.setFromCamera({ x: ((px - r.left) / r.width) * 2 - 1, y: -((py - r.top) / r.height) * 2 + 1 }, this.camera); return this.ray.ray; }
  ground(px, py, flat) {
    const ray = this._cast(px, py), at = (h) => { const t = (h - ray.origin.y) / ray.direction.y; return { x: ray.origin.x + ray.direction.x * t, y: ray.origin.z + ray.direction.z * t }; };
    if (!flat) { const p = at(Space.STAGE_H); if (this.space.stageAt(p.x, p.y)) return p; }
    return at(0);
  }
  pickAvatar(px, py, skip) {
    const ray = this._cast(px, py); let best = null, bd = 0.34;
    for (const [id, a] of this.avatars) {
      if (id === skip) continue;
      const g = a.group.position;
      const d2 = ray.distanceSqToSegment(V.set(g.x, g.y + 0.25, g.z), V2.set(g.x, g.y + 1.45, g.z)), d = Math.sqrt(d2);
      if (d < bd) { bd = d; best = id; }
    }
    return best;
  }
  pickItem(px, py, filter) {
    this._cast(px, py);
    const meshes = []; for (const r of this.items.values()) if (r.mesh && r.obj.visible && (!filter || filter(r))) { meshes.push(r.mesh); r.mesh.userData.id = r.item.id; if (r.surf) { meshes.push(r.surf); r.surf.userData.id = r.item.id; } }
    const hit = this.ray.intersectObjects(meshes, false)[0];
    return hit ? this.items.get(hit.object.userData.id) : null;
  }
  setHover(id) { this.hoverId = id; }

  /* ================= Fantôme de placement ================= */

  setGhost(item, ok) {
    if (!item) { if (this.ghost) { this.scene.remove(this.ghost.obj); this.ghost = null; } return; }
    const key = item.type + (item.width || '') + 'x' + (item.height || '');
    if (!this.ghost || this.ghost.key !== key) {
      this.setGhost(null);
      const def = DEFS[item.type], obj = new THREE.Group();
      if (def.isZone) obj.add(zoneMesh({ kind: def.isPrivate ? 'closed' : def.isCollabSpace ? 'collab' : 'talk', x0: 0, y0: 0, x1: item.width || def.width, y1: item.height || def.height }));
      else obj.add(new THREE.Mesh(furnitureGeometry(Object.assign({ id: 'fantome' }, item)), this.mat.good));
      this.ghost = { obj, key, zone: def.isZone }; this.scene.add(obj);
    }
    const g = this.ghost, f = Space.footprint(item), m = g.obj.children[0];
    if (g.zone) { m.material.uniforms.lit.value = 1; m.material.uniforms.color.value.set(ok ? '#2fbf86' : '#e4483f'); m.position.set(0, 0.03, 0); g.obj.position.set(f.cx, 0, f.cy); } else { m.material = ok ? this.mat.good : this.mat.bad; g.obj.position.set(f.cx, 0.02, f.cy); g.obj.rotation.y = (item.rotation || 0) * RAD; }
  }
  setGrid(on) {
    if (!!this.grid === !!on) return;
    if (this.grid) { this.scene.remove(this.grid); this.grid.geometry.dispose(); this.grid = null; return; }
    const p = [], gs = this.cfg.gridSize; for (const r of [{ x0: 0, y0: 0, x1: gs, y1: gs }, ...this.space.annexes]) { for (let x = Math.ceil(r.x0); x <= r.x1; x++) p.push(x, 0, r.y0, x, 0, r.y1); for (let y = Math.ceil(r.y0); y <= r.y1; y++) p.push(r.x0, 0, y, r.x1, 0, y); }
    this.grid = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3)), new THREE.LineBasicMaterial({ color: '#16223f' })); this.grid.position.y = 0.012; this.grid.material.transparent = true; this.grid.material.opacity = 0.16; this.grid.material.depthWrite = false; this.scene.add(this.grid);
  }

  /* ================= Image ================= */

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    if (w === this.w && h === this.h && this._r === this.ratio) return;
    this.w = w; this.h = h; this._r = this.ratio;
    this.renderer.setPixelRatio(this.ratio); this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
  // auto : s'adapte · high : toujours au mieux · low : léger, pour les machines modestes
  setQuality(q) {
    if (q === 'auto' && (this.software || this.tired)) q = 'low';
    if (this.quality === q) return; this.quality = q; const low = q === 'low'; document.body.classList.toggle('lite', low); const max = Math.min(this.o.maxRatio, window.devicePixelRatio || 1);
    this.ratio = low ? Math.min(max, this.software ? 0.55 : 0.8) : max; this.slow = this.fast = 0; this.ceiling = 0; this._lowShadow = false;
    this.renderer.shadowMap.autoUpdate = true; this.sun.castShadow = !low;
    // Matières simples en qualité légère, vraies matières sinon.
    const swap = (o) => { const n = solid({ transparent: o.transparent, opacity: o.opacity, depthWrite: o.depthWrite, emissive: o.emissive }, low); o.dispose(); return n; };
    for (const k of ['solid', 'hover', 'ghost', 'good', 'bad']) { const old = this.mat[k]; this.mat[k] = swap(old); for (const r of this.items.values()) if (r.mesh && r.mesh.material === old) r.mesh.material = this.mat[k]; }
    Avatar.quality(low); for (const a of this.avatars.values()) a.refreshMaterial();
    if (this.cfg) this.setRoom(this.cfg);
  }
  // Prépare les matières sans bloquer la page ; à attendre avant la première image.
  warm() { return this.renderer.compileAsync ? Promise.race([this.renderer.compileAsync(this.scene, this.camera).catch(() => {}), new Promise((r) => setTimeout(r, 6000))]) : Promise.resolve(); }
  // Baisse la définition si la machine peine, la remonte quand elle respire.
  _adapt(dt) {
    if (this.o.fixedRatio || dt > 1 || this.quality === 'high' || this.quality === 'low') return;
    const max = Math.min(this.o.maxRatio, window.devicePixelRatio || 1);
    if (dt > 0.026) { this.slow += Math.min(6, dt / 0.026); this.fast = 0; } else if (dt < 0.0185) { this.fast++; this.slow = Math.max(0, this.slow - 1); }
    if (this.slow > 45 && this.ratio > 0.7) { this.ratio = Math.max(0.7, this.ratio * 0.84); this.slow = 0; this.ceiling = this.ratio * 1.1; } else if (this.slow > 90 && this.renderer.shadowMap.enabled && this.ratio <= 0.71 && !this._lowShadow) { this.renderer.shadowMap.autoUpdate = false; this._lowShadow = true; this.slow = 0; } else if (this.slow > 150 && this._lowShadow && dt > 0.045) { this.tired = true; this.setQuality('low'); } else if (this.fast > 600 && this.ratio < Math.min(max, this.ceiling || max)) { this.ratio = Math.min(max, this.ratio * 1.1); this.fast = 0; }
  }

  render(dt, focus) {
    this.time += dt; this._adapt(dt); this.resize(); this._updateCamera(dt);
    const t = this.time, c = this.cam;
    for (const [id, a] of this.avatars) { a.state.h = this.space.elevationAt(a.state.x, a.state.z); a.update(dt, a.state); }
    // Soleil : les ombres couvrent ce que l'on voit, pas plus.
    const half = clamp(c.view * 1.05, 6, 34), snap = half * 2 / 1536 * 8, sx = Math.round(c.x / snap) * snap, sz = Math.round(c.z / snap) * snap, s = this.sun;
    if (this._half !== half) { this._half = half; const k = s.shadow.camera; k.left = k.bottom = -half; k.right = k.top = half; k.near = 1; k.far = 90; k.updateProjectionMatrix(); }
    s.target.position.set(sx, 0, sz); s.position.set(sx - 17, 32, sz + 9);
    if (this._lowShadow && (this._tick = (this._tick || 0) + 1) % 3 === 0) this.renderer.shadowMap.needsUpdate = true;

    for (const m of this.zoneMeshes.values()) { const u = m.material.uniforms, on = this.activeZone === m.userData.zone.id; u.time.value = t; u.lit.value = damp(u.lit.value, on ? 1 : 0, 6, dt); u.hover.value = damp(u.hover.value, this.hoverId === m.userData.zone.id || this.selectedId === m.userData.zone.id ? 1 : 0, 10, dt); }
    const lean = c.plan < 0.004 ? 0 : c.plan > 0.996 ? 1 : c.plan;
    for (const r of this.items.values()) { if (r.portal) r.portal.material.uniforms.time.value = t; if (r.surf && r.leaned !== lean) { this._lean(r, lean); r.leaned = lean; } }

    // Ce qui masque l'avatar suivi devient translucide.
    this._occ = (this._occ || 0) + 1;
    if (this._occ % 6 === 0) {
      const dir = V.set(this.camera.position.x - c.tx, 0, this.camera.position.z - c.tz).normalize(), te = Math.tan(c.el);
      for (const r of this.items.values()) {
        if (!r.mesh || r.def.isZone) continue;
        let hide = false;
        if (focus && r.def.tall > 0.9 && !c.tplan) {
          const dx = r.fp.cx - focus.x, dz = r.fp.cy - focus.z, along = dx * dir.x + dz * dir.z, side = Math.abs(dx * dir.z - dz * dir.x);
          hide = along > 0.25 && along * te < r.def.tall - 0.2 && side < Math.max(r.fp.w, r.fp.h) / 2 + 0.2;
        }
        r.hide = hide;
        const m = hide ? this.mat.ghost : (this.hoverId === r.item.id || this.selectedId === r.item.id) ? this.mat.hover : this.mat.solid;
        if (r.mesh.material !== m) { r.mesh.material = m; r.mesh.castShadow = !r.def.isCarpet; }
        if (r.surf) { r.surf.material.transparent = hide; r.surf.material.opacity = hide ? 0.25 : 1; }
      }
      this._fitScreens();
    }

    const gr = this._groups || [];
    while (this.bubbles.length < gr.length) { const b = new Bubble(); this.bubbles.push(b); this.stage.add(b.mesh); }
    this.bubbles.forEach((b, i) => { const g = gr[i]; b.set(g ? g.people : [], g && g.mine ? this._bubbleColor || '#ffc93c' : '#ffffff', g && g.mine, g ? g.r || this._radius : this._radius, t, dt, !!g); });

    this.soil.update(dt, t, this.theme); this.fx.update(dt); this.camps.update(dt, c.az);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() { if (this.envRT) this.envRT.dispose(); this.renderer.dispose(); }
}
export { HEIGHT, ZONE_COLORS, ISO_AZ, C as COLORS, lerp, dampAngle };
