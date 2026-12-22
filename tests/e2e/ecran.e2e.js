// Montrer son écran : dans le monde, en grand, à la bonne audience.
const { run, put } = require('./lib');
run('Montrer son écran', async (b) => {
  const room = await b.room({ gridSize: 20 }), sm = { context: { viewport: { width: 760, height: 480 } } };
  const [a, c, d] = [await b.join(room, 'Alice', Object.assign({ creator: true }, { context: { viewport: { width: 1100, height: 700 } } })), ...await Promise.all([b.join(room, 'Bruno', sm), b.join(room, 'Chloé', sm)])];
  await put(c, 10, 10); await put(d, 11.3, 10.2); await put(a, 3, 17);
  const got = (p) => p.evaluate(() => { const v = document.querySelector('.viewer'); const q = v.querySelector('video'); return !v.hidden && q.videoWidth > 0; });
  await c.click('[data-k=screen]');
  await b.until('Bruno partage', c, () => INSUFFLE.app.S.shares.size === 1, null, 9000);
  await b.until('Chloé, à côté, voit l\'image', d, () => { const v = document.querySelector('.viewer'), q = v.querySelector('video'); return (!v.hidden && q.videoWidth > 0) || [v.hidden, q.videoWidth]; }, null, 15000);
  b.check('Alice, loin, ne voit rien', !(await got(a)));
  await b.until('l\'écran existe dans la salle, avec l\'image dessus', d, () => [...INSUFFLE.app.game.world.items.values()].some((r) => r.def.isScreen && r.video && r.video.videoWidth > 0), null, 9000);
  if (process.env.SHOTS) await d.screenshot({ path: process.env.SHOTS + '/ecran-petit.png' });
  await d.click('.viewer video'); await d.waitForTimeout(300); b.check('un clic : en grand', await d.evaluate(() => document.querySelector('.viewer').classList.contains('big'))); if (process.env.SHOTS) await d.screenshot({ path: process.env.SHOTS + '/ecran-grand.png' });
  await d.keyboard.press('Escape'); await d.waitForTimeout(200); b.check('Échap : on revient', await d.evaluate(() => !document.querySelector('.viewer').classList.contains('big')));
  await a.evaluate(() => { const { S, goToPerson } = INSUFFLE.app; goToPerson([...S.people.values()].find((p) => p.pseudo === 'Bruno')); });
  await b.until('Alice arrive et voit l\'écran à son tour', a, () => { const v = document.querySelector('.viewer'), q = v.querySelector('video'); return (!v.hidden && q.videoWidth > 0) || [v.hidden, q.videoWidth]; }, null, 20000);
  await d.evaluate(() => INSUFFLE.app.goTo(3, 17)); await b.until('Chloé s\'éloigne : l\'image la quitte', d, () => document.querySelector('.viewer').hidden, null, 12000);
  await c.click('[data-k=screen]'); await b.until('Bruno arrête : l\'écran s\'éteint partout', a, () => INSUFFLE.app.S.shares.size === 0 && document.querySelector('.viewer').hidden && ![...INSUFFLE.app.game.world.items.values()].some((r) => r.video || r.item.virtual));

  // L'animatrice montre à toute la salle, sur le grand écran.
  const st = await a.evaluate(() => { const s = INSUFFLE.app.game.world.space.stages[0]; return [s.cx, s.cy]; }); await put(a, st[0], st[1]); await a.waitForTimeout(400);
  await a.click('[data-k=screen]'); await a.click('.menu >> text=À toute la salle');
  await b.until('toute la salle voit, même au fond', d, () => { const v = document.querySelector('.viewer'), q = v.querySelector('video'); return (!v.hidden && q.videoWidth > 0) || [v.hidden, q.videoWidth]; }, null, 15000);
  b.check('l\'image est sur le grand écran de l\'estrade', await a.evaluate(() => { const r = [...INSUFFLE.app.game.world.items.values()].find((q) => q.video); return !!r && !r.item.virtual; }));
  await a.waitForTimeout(500); if (process.env.SHOTS) await a.screenshot({ path: process.env.SHOTS + '/ecran-estrade.png' });
  const e = await b.join(room, 'Dalia', sm); await b.until('une personne qui arrive en cours de route voit aussi', e, () => { const v = document.querySelector('.viewer'), q = v.querySelector('video'); return (!v.hidden && q.videoWidth > 0) || [v.hidden, q.videoWidth]; }, null, 15000);
  await a.close(); await b.until('Alice ferme son onglet : le partage s\'arrête', d, () => INSUFFLE.app.S.shares.size === 0 && document.querySelector('.viewer').hidden, null, 15000);
});
