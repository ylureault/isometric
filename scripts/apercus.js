// Refait les images du site avec le moteur de la salle : plans, scènes, aperçu de partage.
//   npm start            (dans un autre terminal)
//   node scripts/apercus.js [http://localhost:3000] [plans|scenes|partage]
const { chromium } = require('playwright');
const path = require('path');
const OUT = path.join(__dirname, '..', 'client', 'img'), URL_ = process.argv[2] || 'http://localhost:3000', ONLY = process.argv[3];
const PLANS = { 'open-space': 16, bureau: 16, 'salle-de-conference': 18, coworking: 18, 'world-cafe': 18, 'forum-ouvert': 20, cercle: 14, fishbowl: 15, '1-2-4-all': 18 };

function page() {
  return `<style>html,body{margin:0;height:100%;overflow:hidden}canvas{position:absolute;inset:0;width:100%;height:100%;display:block}</style><canvas id=c></canvas><div id=over></div>
  <script src="/client/js/environments.js"></script><script src="/shared/space.js"></script><script src="/shared/constants.js"></script><script>window.INSUFFLE={Space:self.Space,Environments,CONSTANTS}</script>
  <script type="importmap">{"imports":{"three":"/client/vendor/three/three.module.min.js"}}</script>
  <script type="module">
  import { World } from '/client/app/world/world.js'; import { CAST } from '/client/app/demo.js';
  const w = window.W = new World(document.getElementById('c'), { fixedRatio: true, snap: true, maxRatio: 2 }), { Space } = INSUFFLE; w.ratio = 2; w.setQuality('high'); w.ratio = 2;
  const put = (i, x, y, o) => { const a = w.addAvatar('p' + i, CAST[i % CAST.length]); Object.assign(a.state, { x, z: y, dx: 0, dy: 1, speed: 0, talking: 0 }, o); a.yaw = Math.atan2(a.state.dx, a.state.dy); return a; };
  window.shoot = async (j) => {
    const gs = j.gs; w.setRoom({ environment: j.env, gridSize: gs, theme: { preset: j.theme || 'jour' } }); w.setFurniture(j.items || Space.layout(j.env, gs)); document.body.style.background = w.background();
    for (const id of [...w.avatars.keys()]) w.removeAvatar(id);
    let n = 0; const s = w.space, ring = (list) => list.forEach((q, i) => { const c = list.reduce((a, b) => ({ x: a.x + b.x / list.length, y: a.y + b.y / list.length }), { x: 0, y: 0 }); const d = Math.hypot(c.x - q.x, c.y - q.y) || 1; put(n++, q.x, q.y, { dx: (c.x - q.x) / d, dy: (c.y - q.y) / d, talking: i === 0 ? 0.7 : 0 }); });
    const groups = [];
    if (j.seats) s.seats.filter((q) => !j.only || Math.hypot(q.x - j.only[0], q.y - j.only[1]) < j.only[2]).filter((q, i) => (i * 7) % 10 < j.seats * 10).forEach((q, i) => put(n++, q.x, q.y, { dx: q.dx, dy: q.dy, sitting: true, talking: i === 1 ? 0.7 : 0 }));
    for (const g of j.groups || []) { const l = g.map(([x, y]) => s.nearestFree(x, y)); ring(l); groups.push({ people: l.map((q) => ({ x: q.x, z: q.y })), mine: true }); }
    for (const [x, y, dx, dy, o] of j.solo || []) put(n++, x, y, Object.assign({ dx, dy }, o));
    w.setBubbles(groups, j.radius || 1.05, w.theme.accent); w.resetView(); w.activeZone = null; if (j.zone) { const z = s.zoneAt(...j.zone); w.activeZone = z && z.id; }
    Object.assign(w.inset, { tl: j.left || 0, tr: 0, tb: j.bottom || 0 }); w.look(j.at ? j.at[0] : gs / 2, j.at ? j.at[1] : gs / 2, j.at ? 0.8 : 0.4, true); if (j.az) w.cam.taz = j.az * Math.PI / 180; if (j.el) w.cam.tel = j.el * Math.PI / 180; w.cam.tview = j.view;
    const draw = w.renderer.render; w.renderer.render = () => {}; for (let i = 0; i < 26; i++) w.render(0.05, null); w.renderer.render = draw; for (let i = 0; i < 40 && !w.room.logoMat.visible; i++) await new Promise((r) => setTimeout(r, 50)); w.render(0.001, null);
    document.getElementById('over').innerHTML = j.over || ''; await document.fonts.ready;
  };
  window.ready = 1;
  </script>`;
}

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const jobs = [];
  if (!ONLY || ONLY === 'plans') for (const [env, gs] of Object.entries(PLANS)) { const c = gs / 2; jobs.push({ file: `plans/${env}.jpg`, W: 880, H: 600, env, gs, view: gs * 1.02 + 2.6, seats: env === 'salle-de-conference' ? 0.5 : 0.55, groups: env === 'cercle' || env === 'fishbowl' || env === 'forum-ouvert' ? [] : [[[c + 0.2, c + 0.4], [c + 1.3, c + 0.9]]] }); }
  if (!ONLY || ONLY === 'scenes') jobs.push(
    { file: 'scenes/approche.jpg', W: 960, H: 720, env: 'open-space', gs: 16, view: 5.4, at: [7.4, 7.6], groups: [[[6.7, 7], [7.9, 6.9], [7.5, 8.1]]], solo: [[10.2, 6, -0.8, 0.5, { speed: 1.6 }]] },
    { file: 'scenes/table.jpg', W: 960, H: 720, env: 'world-cafe', gs: 16, view: 6, at: [4.9, 5], seats: 1, zone: [4.6, 4.8] },
    { file: 'scenes/vitree.jpg', W: 960, H: 720, env: 'open-space', gs: 16, view: 6.6, at: [12.7, 12.6], seats: 1, only: [12.8, 12.8, 3], zone: [12.8, 12.8], solo: [[9.2, 13.2, 0.3, -1, { speed: 2 }]] },
    { file: 'scenes/estrade.jpg', W: 960, H: 720, env: 'salle-de-conference', gs: 16, view: 8.4, at: [8, 4], seats: 0.7, theme: 'nuit', solo: [[7.4, 2.4, 0.2, 1, { talking: 0.8, hand: false }]] },
    { file: 'scenes/salle.jpg', W: 1600, H: 1000, env: 'open-space', gs: 14, view: 16.5, seats: 0.6, groups: [[[7.6, 7.4], [8.7, 7.8]]] });
  if (!ONLY || ONLY === 'partage') jobs.push({ file: 'apercu.jpg', W: 1200, H: 630, env: 'open-space', gs: 14, view: 17.4, left: 580, seats: 0.6, groups: [[[7.6, 7.4], [8.7, 7.8]]],
    over: `<style>@font-face{font-family:P;src:url(/client/fonts/poppins-800.woff2);font-weight:800}@font-face{font-family:I;src:url(/client/fonts/inter.woff2);font-weight:100 900}</style><div style="position:absolute;left:60px;top:58px;color:#0c1629"><span style="display:inline-block;background:#02040a;border-radius:16px;padding:12px 18px"><img src="/client/img/logo.png" width="118" style="display:block"></span><h1 style="font:800 56px/1.12 P;letter-spacing:-.02em;margin:44px 0 22px;width:420px">À distance, mais dans la <span style="display:inline-block;background:#ffde59;border-radius:8px;padding:0 14px;transform:rotate(-1.2deg)">MÊME PIÈCE.</span></h1><p style="font:500 25px/1.4 I;margin:0;width:400px;color:#33415f">La salle en 3D où l'on se parle en s'approchant.</p></div>` });
  // Trois onglets côte à côte : chacun prend une image à son tour.
  await Promise.all([0, 1, 2].map(async (k) => {
    const mine = jobs.filter((_, i) => i % 3 === k); if (!mine.length) return;
    const p = await b.newPage(); p.on('pageerror', (e) => console.log('erreur', e.message));
    await p.goto(URL_ + '/health'); await p.setContent(page()); await p.waitForFunction('window.ready');
    for (const j of mine) { await p.setViewportSize({ width: j.W, height: j.H }); await p.evaluate((x) => shoot(x), j); await p.screenshot({ path: path.join(OUT, j.file), type: 'jpeg', quality: j.W > 1000 ? 84 : 82 }); console.log(j.file); }
  }));
  await b.close();
})();
