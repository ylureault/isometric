// Refait les images du site avec le moteur de la salle : plans, scènes, aperçu de partage.
//   npm start            (dans un autre terminal)
//   node scripts/apercus.js [http://localhost:3000] [plans|scenes|partage] [un nom]
const { chromium } = require('playwright');
const path = require('path');
const OUT = path.join(__dirname, '..', 'client', 'img'), URL_ = process.argv[2] || 'http://localhost:3000', ONLY = process.argv[3], ONE = process.argv[4];


function page() {
  return `<style>html,body{margin:0;height:100%;overflow:hidden}canvas{position:absolute;inset:0;width:100%;height:100%;display:block}</style><canvas id=c></canvas><div id=over></div>
  <script src="/client/js/environments.js"></script><script src="/shared/space.js"></script><script src="/shared/constants.js"></script><script>window.INSUFFLE={Space:self.Space,Environments,CONSTANTS}</script>
  <script type="importmap">{"imports":{"three":"/client/vendor/three/three.module.min.js"}}</script>
  <script type="module">
  import { World } from '/client/app/world/world.js'; import { CAST } from '/client/app/demo.js';
  const w = window.W = new World(document.getElementById('c'), { fixedRatio: true, snap: true, maxRatio: 2 }), { Space } = INSUFFLE; w.ratio = 2; w.setQuality('high'); w.ratio = 2;
  const put = (i, x, y, o) => { const a = w.addAvatar('p' + i, CAST[i % CAST.length]); Object.assign(a.state, { x, z: y, dx: 0, dy: 1, speed: 0, talking: 0 }, o); a.yaw = Math.atan2(a.state.dx, a.state.dy); return a; };
  window.shoot = async (j) => {
    const gs = j.gs || 26, env = 'commun', all = Space.place(env, gs), annexes = all.annexes.filter((a) => !j.sides || j.sides.includes(a.side)), items = all.furniture.filter((f) => !Space.homeOf(f, gs, all.annexes) || Space.homeOf(f, gs, annexes));
    w.setRoom({ environment: env, gridSize: gs, annexes, theme: { preset: j.theme || 'jour' } }); w.setFurniture(items); document.body.style.background = w.background();
    for (const id of [...w.avatars.keys()]) w.removeAvatar(id);
    let n = 0; const s = w.space, ring = (list) => list.forEach((q, i) => { const c = list.reduce((a, b) => ({ x: a.x + b.x / list.length, y: a.y + b.y / list.length }), { x: 0, y: 0 }); const d = Math.hypot(c.x - q.x, c.y - q.y) || 1; put(n++, q.x, q.y, { dx: (c.x - q.x) / d, dy: (c.y - q.y) / d, talking: i === 0 ? 0.7 : 0 }); });
    const groups = [];
    for (const k of j.seats || []) s.seats.filter((q) => Math.hypot(q.x - k[0], q.y - k[1]) < k[2]).filter((q, i) => (i * 7) % 10 < k[3] * 10).forEach((q, i) => put(n++, q.x, q.y, { dx: q.dx, dy: q.dy, sitting: true, talking: i === 1 ? 0.7 : 0 }));
    for (const g of j.groups || []) { const l = g.map(([x, y]) => s.nearestFree(x, y)); ring(l); groups.push({ people: l.map((q) => ({ x: q.x, z: q.y })), mine: true }); }
    for (const [x, y, dx, dy, o] of j.solo || []) put(n++, x, y, Object.assign({ dx, dy }, o));
    w.setBubbles(groups, j.radius || 1.05, w.theme.accent); w.resetView(); w.activeZone = null; if (j.zone) { const z = s.zoneAt(...j.zone); w.activeZone = z && z.id; }
    Object.assign(w.inset, { tl: j.left || 0, tr: 0, tb: j.bottom || 0 }); w.look(j.at ? j.at[0] : gs / 2, j.at ? j.at[1] : gs / 2, j.at ? 0.8 : 0.4, true); if (j.az !== undefined) w.cam.taz = j.az * Math.PI / 180; if (j.el) w.cam.tel = j.el * Math.PI / 180; w.cam.tview = j.view;
    const draw = w.renderer.render; w.renderer.render = () => {}; for (let i = 0; i < 26; i++) w.render(0.05, null); w.renderer.render = draw; for (let i = 0; i < 40 && !w.room.logoMat.visible; i++) await new Promise((r) => setTimeout(r, 50)); w.render(0.001, null);
    document.getElementById('over').innerHTML = j.over || ''; await document.fonts.ready;
  };
  window.ready = 1;
  </script>`;
}

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const jobs = [];
  // Une vraie journée : une réunion, un point sur l'estrade, du monde en terrasse, des conversations debout.
  const people = { seats: [[13, 7, 5, 0.6], [5, 5, 3, 0.8], [21, 21, 3, 0.7], [28.5, 13.5, 4, 0.7], [22.5, -4, 4.5, 0.7], [-4, 14, 6, 0.6], [13, 31, 12, 0.45]], solo: [[13.6, 2.6, 0.1, 1, { talking: 0.8 }]], groups: [[[12.4, 15], [13.6, 15.2], [12.9, 16.2]], [[19.8, 11.4], [20.9, 11.9]], [[8.4, 28.2], [9.5, 28.6]], [[15.4, 27.9], [16.4, 28.4], [15.5, 29.1]]] };
  // La même maquette que l'accueil, pour les navigateurs sans 3D.
  const small = { gs: 14, sides: [0, 1], az: -45, at: [9.4, 13.4], seats: [[5, 5.5, 3, 0.7], [17.5, 7, 4, 0.7], [11.5, 17, 3, 0.6]], solo: [[7.6, 2.3, 0.1, 1, { talking: 0.8 }]], groups: [[[8.4, 9.6], [9.5, 9.9]], [[3.6, 16.4], [4.7, 16.8]]] };
  if (!ONLY || ONLY === 'plans') jobs.push(Object.assign({ file: 'plans/commun.jpg', W: 880, H: 600, at: [13.4, 15.6], view: 37 }, people));
  if (!ONLY || ONLY === 'scenes') jobs.push(
    Object.assign({ file: 'scenes/lieu.jpg', W: 1600, H: 900, at: [13.9, 16.5], view: 34.5 }, people),
    Object.assign({ file: 'scenes/grande-piece.jpg', W: 880, H: 600, at: [12, 7.4], view: 12.5 }, people),
    { file: 'scenes/reunion.jpg', W: 880, H: 600, at: [-3.6, 14], view: 9.6, seats: [[-4, 14, 6, 0.8]], zone: [-4, 14] },
    Object.assign({ file: 'scenes/terrasse.jpg', W: 880, H: 600, at: [10.6, 29.4], view: 11.5, }, people),
    { file: 'scenes/approche.jpg', W: 960, H: 720, view: 6, at: [9.4, 17], groups: [[[8.8, 16.4], [10, 16.3], [9.6, 17.5]]], solo: [[12.3, 15.6, -0.8, 0.5, { speed: 1.6 }]] },
    { file: 'scenes/table.jpg', W: 960, H: 720, view: 6, at: [5, 5.2], seats: [[5, 5, 2.4, 1]], zone: [5, 5] },
    { file: 'scenes/vitree.jpg', W: 960, H: 720, view: 7.6, at: [28.2, 13.7], seats: [[28.5, 13.5, 4, 0.8]], zone: [28.5, 13.5], solo: [[24.4, 13.5, 1, 0.1, { speed: 2 }]] },
    { file: 'scenes/estrade.jpg', W: 960, H: 720, view: 9.6, at: [13, 5.2], seats: [[13, 7, 5, 0.8]], theme: 'nuit', solo: [[13.4, 2.6, 0.2, 1, { talking: 0.8, hand: false }]] },
    Object.assign({ file: 'scenes/salle.jpg', W: 1600, H: 1000, view: 19.5 }, small));
  if (!ONLY || ONLY === 'partage') jobs.push(Object.assign({ file: 'apercu.jpg', W: 1200, H: 630, view: 23.5, left: 600 }, small, {
    over: `<style>@font-face{font-family:P;src:url(/client/fonts/poppins-800.woff2);font-weight:800}@font-face{font-family:I;src:url(/client/fonts/inter.woff2);font-weight:100 900}</style><div style="position:absolute;left:60px;top:58px;color:#0c1629"><span style="display:inline-block;background:#02040a;border-radius:16px;padding:12px 18px"><img src="/client/img/logo.png" width="118" style="display:block"></span><h1 style="font:800 56px/1.12 P;letter-spacing:-.02em;margin:44px 0 22px;width:420px">À distance, mais dans la <span style="display:inline-block;background:#ffde59;border-radius:8px;padding:0 14px;transform:rotate(-1.2deg)">MÊME PIÈCE.</span></h1><p style="font:500 25px/1.4 I;margin:0;width:400px;color:#33415f">La salle en 3D où l'on se parle en s'approchant.</p></div>` }));
  if (ONE) jobs.splice(0, jobs.length, ...jobs.filter((j) => j.file.includes(ONE)));
  // Trois onglets côte à côte : chacun prend une image à son tour.
  await Promise.all([0, 1, 2].map(async (k) => {
    const mine = jobs.filter((_, i) => i % 3 === k); if (!mine.length) return;
    const p = await b.newPage(); p.on('pageerror', (e) => console.log('erreur', e.message));
    await p.goto(URL_ + '/health'); await p.setContent(page()); await p.waitForFunction('window.ready');
    for (const j of mine) { await p.setViewportSize({ width: j.W, height: j.H }); await p.evaluate((x) => shoot(x), j); await p.screenshot({ path: path.join(OUT, j.file), type: 'jpeg', quality: j.W > 1000 ? 84 : 82 }); console.log(j.file); }
  }));
  await b.close();
})();
