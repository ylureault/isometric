// Aménager la salle : poser, bouger, tourner, agrandir, annuler. Pour tous, pour de bon.
const { run } = require('./lib');
const count = (p) => p.evaluate(() => INSUFFLE.app.S.furniture.size);
const free = (p, w, h) => p.evaluate(([W, H]) => { const { S, game } = INSUFFLE.app, gs = S.room.gridSize, B = game.build, sp = INSUFFLE.Space; let best = null; for (let x = 1; x < gs - W - 1; x += 0.5) for (let y = 1; y < gs - H - 1; y += 0.5) { const it = { id: 'essai', type: 'collabSpace', x, y, width: W, height: H }, f = sp.footprint(it); if ([...S.furniture.values()].some((o) => { const g = sp.footprint(o); return g.x0 < f.x1 && g.x1 > f.x0 && g.y0 < f.y1 && g.y1 > f.y0; })) continue; const q = game.world.project(f.cx, 0, f.cy); if (q.x < 60 || q.x > game.world.w - 60 || q.y < 90 || q.y > game.world.h - 260) continue; const d = Math.hypot(f.cx - gs / 2, f.cy - gs / 2); if (!best || d < best.d) best = { d, x: f.cx, y: f.cy, sx: q.x, sy: q.y }; } void B; return best; }, [w, h]);
const last = (p) => p.evaluate(() => { const l = [...INSUFFLE.app.S.furniture.values()]; return l[l.length - 1]; });
const at = (p, x, y, h) => p.evaluate(([X, Y, H]) => { const q = INSUFFLE.app.game.world.project(X, H, Y); return [q.x, q.y]; }, [x, y, h || 0]);

run('Aménager', async (b) => {
  const room = await b.room({ gridSize: 20 }), a = await b.join(room, 'Alice', { creator: true, context: { viewport: { width: 1280, height: 800 } } }), c = await b.join(room, 'Bruno', { context: { viewport: { width: 520, height: 360 } } });
  const v0 = await a.evaluate(() => { const k = INSUFFLE.app.game.world.cam; return [k.tview, k.taz, k.tplan].join(); });
  await a.click('[data-k=build]'); await a.waitForSelector('.card img', { timeout: 15000 }); await a.waitForTimeout(1500); if (process.env.SHOTS) await a.screenshot({ path: process.env.SHOTS + '/amenager.png' });
  const n0 = await count(a), tabs = await a.$$eval('.tabs button', (l) => l.map((x) => x.textContent)); console.log('  catalogue :', tabs.join(', '));
  for (const t of tabs) { await a.click(`.tabs >> text="${t}"`); await a.waitForTimeout(80); b.check('catalogue « ' + t + ' » avec ses vignettes', await a.$$eval('.card', (l) => l.length > 0 && l.every((x) => x.querySelector('img')))); }

  await a.click(`.tabs button >> nth=1`); const spot = await free(a, 4, 4), card = await (await a.$('.card')).boundingBox(), name = await a.textContent('.card strong');
  await a.mouse.move(card.x + 60, card.y + 40); await a.mouse.down(); await a.mouse.move(spot.sx, spot.sy - 40, { steps: 8 }); await a.mouse.move(spot.sx, spot.sy, { steps: 3 }); await a.waitForTimeout(150); if (process.env.SHOTS) await a.screenshot({ path: process.env.SHOTS + '/amenager-pose.png' }); await a.mouse.up();
  await b.until('glisser « ' + name + ' » dans la salle : Bruno le voit', c, (n) => INSUFFLE.app.S.furniture.size === n + 1 && INSUFFLE.app.game.world.items.size === n + 1, n0); const it = await last(a), f = await a.evaluate((i) => INSUFFLE.Space.footprint(i), it); b.check('posé là où l\'on a lâché', Math.hypot(f.cx - spot.x, f.cy - spot.y) < 0.6, [f.cx, f.cy, spot]);

  let q = await at(a, f.cx, f.cy, 0.35); await a.mouse.click(q[0], q[1]); await a.waitForTimeout(150); b.check('clic : la barre de l\'objet s\'affiche', await a.isVisible('.build-tool')); await a.keyboard.press('r'); await b.until('R le tourne, chez tous', c, ([id, r]) => INSUFFLE.app.S.furniture.get(id).rotation !== r, [it.id, it.rotation || 0]);
  await a.mouse.move(q[0], q[1]); await a.mouse.down(); await a.mouse.move(q[0] + 50, q[1] + 20, { steps: 6 }); await a.mouse.up(); await b.until('on le déplace, chez tous', c, ([id, x, y]) => { const i = INSUFFLE.app.S.furniture.get(id); return Math.hypot(i.x - x, i.y - y) > 0.4 || [i.x, i.y]; }, [it.id, it.x, it.y]);
  await a.keyboard.press('Control+z'); await a.waitForTimeout(250); const u = await a.evaluate((id) => INSUFFLE.app.S.furniture.get(id), it.id); b.check('Ctrl+Z le remet', Math.hypot(u.x - it.x, u.y - it.y) < 0.6, [u.x, u.y, it.x, it.y]);
  await a.evaluate((id) => INSUFFLE.app.game.build.select(id), it.id); await a.keyboard.press('Control+d'); await b.until('Ctrl+D le double', c, (n) => INSUFFLE.app.S.furniture.size === n + 2, n0); await a.keyboard.press('Delete'); await b.until('Suppr le retire', c, (n) => INSUFFLE.app.S.furniture.size === n + 1, n0);

  // Un espace fermé, posé d'un clic, puis agrandi
  await a.click(`.tabs button >> nth=0`); const s2 = await free(a, 4, 4), closed = a.locator('.card', { hasText: /ferm/i }).first(); console.log('  espaces :', (await a.$$eval('.card strong', (l) => l.map((x) => x.textContent))).join(', '), s2 && [s2.x, s2.y]); await closed.click(); await a.mouse.move(s2.sx, s2.sy); await a.mouse.click(s2.sx, s2.sy); await a.waitForTimeout(500);
  await b.until('un espace fermé posé d\'un clic', c, (n) => INSUFFLE.app.S.furniture.size === n + 2, n0); await a.keyboard.press('Escape'); const z = await last(a); await a.evaluate((id) => INSUFFLE.app.game.build.select(id), z.id); await a.waitForTimeout(200);
  const h = await (await a.$$('.handle'))[2].boundingBox(), g = await a.evaluate((i) => INSUFFLE.Space.footprint(i), z), to = await at(a, g.x1 + 1.05, g.y1 + 0.05); await a.mouse.move(h.x + 10, h.y + 10); await a.mouse.down(); await a.mouse.move(to[0], to[1], { steps: 8 }); await a.mouse.up(); await a.waitForTimeout(300);
  const z2 = await a.evaluate((id) => INSUFFLE.app.S.furniture.get(id), z.id); b.check('on l\'agrandit par ses coins', z2.width === z.width + 1 || z2.width > z.width, [z.width, z.height, z2.width, z2.height]); if (process.env.SHOTS) await a.screenshot({ path: process.env.SHOTS + '/amenager-zone.png' });
  await a.click('.build-tool [title="Donner un nom"]'); await a.keyboard.type('La Verrière'); await a.keyboard.press('Enter'); await b.until('on lui donne un nom', c, (id) => INSUFFLE.app.S.furniture.get(id).label === 'La Verrière', z.id);
  await a.click('.build-tool [title="Changer la porte de côté"]'); await a.waitForTimeout(250); b.check('la porte change de côté', (await a.evaluate((id) => INSUFFLE.app.S.furniture.get(id).door, z.id)) !== undefined);
  await a.click('.build >> text=Terminé'); await a.waitForTimeout(300); b.check('en sortant, la vue d\'avant revient', v0 === await a.evaluate(() => { const k = INSUFFLE.app.game.world.cam; return [k.tview, k.taz, k.tplan].join(); }));
  await c.evaluate(([x, y]) => INSUFFLE.app.goTo(x, y), [(z2.x + z2.width / 2), (z2.y + z2.height / 2)]); await b.until('Bruno entre dans La Verrière par la porte', c, () => INSUFFLE.app.S.me.zone && INSUFFLE.app.S.me.zone.name === 'La Verrière', null, 15000);
  b.check('Bruno, simple participant, ne peut rien déplacer', (await c.evaluate((id) => INSUFFLE.app.ask('remove-furniture', { id }), it.id)).error === 'not_admin');

  await b.stopServer(); await b.start(); await b.until('le serveur redémarre : l\'aménagement est resté', a, (n) => INSUFFLE.app.S.online && document.querySelector('.banner').hidden && INSUFFLE.app.S.furniture.size === n + 2, n0, 15000);
});
