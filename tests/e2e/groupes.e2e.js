// Des groupes composés à la main, gardés, prévenus avant la fin. Puis le débat mouvant.
const { run, put } = require('./lib');
run('Groupes et débat', async (b) => {
  const room = await b.room({}), sm = { context: { viewport: { width: 420, height: 360 } } }, shot = (p, n) => (process.env.SHOTS ? p.screenshot({ path: process.env.SHOTS + '/' + n + '.png' }) : null);
  const [a, c, d, e] = await Promise.all([b.join(room, 'Alice', { creator: true, context: { viewport: { width: 1200, height: 800 } } }), b.join(room, 'Bruno', sm), b.join(room, 'Chloé', sm), b.join(room, 'Dalia', sm)]);
  const groups = () => a.evaluate(() => [...document.querySelectorAll('.gcol')].map((g) => [...g.querySelectorAll('.gchip')].map((x) => x.textContent).sort()));
  await a.click('[data-k=animate]'); await a.click('.tile:has-text("Répartir")'); await a.click('dialog .chips [data-v="2"]');
  let g = await groups(); b.check('le hasard place tout le monde, sauf vous', g.length === 3 && g[0].length + g[1].length === 3 && g[2].join() === 'Vous', g);
  const at = async (sel) => { const r = await a.locator(sel).boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
  const drag = async (name, to) => { const p = await at(`.gchip:has-text("${name}")`), q = await at(`.gcol >> nth=${to}`); await a.mouse.move(...p); await a.mouse.down(); await a.mouse.move(p[0] + 12, p[1] + 6, { steps: 3 }); await a.mouse.move(...q, { steps: 6 }); await a.mouse.up(); await a.waitForTimeout(80); };
  await drag('Bruno', 0); await drag('Chloé', 0); await drag('Dalia', 1); await a.click('.gchip:has-text("Vous")'); await a.locator('.gcol >> nth=1').click({ position: { x: 90, y: 86 } });
  g = await groups(); b.check('on ajuste en glissant, ou en touchant', g[0].join() === 'Bruno,Chloé' && g[1].join() === 'Dalia,Vous' && !g[2].length, g);
  await a.click('dialog >> text=Garder cette composition'); await a.fill('dialog:last-of-type input', 'Binômes du mardi'); await a.keyboard.press('Enter'); await b.until('la composition est gardée sous son nom', a, () => /Binômes du mardi/.test(document.querySelector('.gsets').textContent)); await shot(a, 'groupes');
  await a.click('dialog >> text=10 min'); await a.fill('dialog [aria-label=Consigne]', 'Une action concrète par binôme.'); await a.click('dialog >> text=Lancer les groupes');
  const zone = (p) => p.evaluate(() => { const { S, game } = INSUFFLE.app, z = game.world.space.zoneAt(S.me.x, S.me.y); return z ? z.id : 'libre'; }); await a.waitForTimeout(900); const z = await Promise.all([a, c, d, e].map(zone));
  b.check('chaque groupe a son lieu', z[1] === z[2] && z[0] === z[3] && z[0] !== z[1], z); await b.until('la consigne et le temps suivent', c, () => /Une action concrète/.test(document.querySelector('.brief').textContent) && !!document.querySelector('.timer'));
  await c.evaluate(() => { const t = [...INSUFFLE.app.S.timers.values()][0]; t.remaining -= 539.5; }); await b.until('une minute avant la fin, on est prévenu', c, () => /Encore une minute/.test(document.querySelector('.toasts').textContent));
  await a.evaluate(async () => { const t = [...INSUFFLE.app.S.timers.values()][0]; await INSUFFLE.app.ask('cancel-timer', { timerId: t.id || [...INSUFFLE.app.S.timers.keys()][0] }); await INSUFFLE.app.ask('create-timer', { duration: 5, label: 'Travail en groupes', kind: 'groups' }); });
  await b.until('à la fin, on propose de rassembler', a, () => /Rassembler/.test(document.querySelector('.toasts').textContent), null, 9000); await a.click('.toasts >> text=Rassembler'); await b.until('et tout le monde revient', a, () => { const { S } = INSUFFLE.app; return [...S.people.values()].every((p) => Math.hypot(p.x - S.me.x, p.y - S.me.y) < 3.5); });
  await a.click('.tile:has-text("Répartir")'); await a.click('.gsets >> text=Binômes du mardi'); g = await groups(); b.check('on reprend la même composition d\'un clic', g[0].join() === 'Bruno,Chloé' && g[1].join() === 'Dalia,Vous', g); await a.keyboard.press('Escape');

  // Débat mouvant
  await a.click('.tile:has-text("Débat mouvant")'); await a.fill('dialog input >> nth=0', 'On travaille mieux à distance'); await a.click('dialog >> text=Lancer le débat');
  await b.until('le débat s\'ouvre partout, camps au sol', c, () => /mieux à distance/.test(document.querySelector('.debate:not([hidden])').textContent) && document.querySelectorAll('.camp').length === 3); await a.waitForTimeout(900);
  await b.until('tout le monde part du milieu', a, () => document.querySelector('.camp.middle b').textContent === '4' || [...document.querySelectorAll('.camp b')].map((n) => n.textContent).join());
  await Promise.all([c.click('.camp.left'), d.click('.camp.left'), e.click('.camp.right')]); await b.until('un clic : on marche jusqu\'à son camp, et le compte suit', a, () => { const n = [...document.querySelectorAll('.camp b')].map((x) => x.textContent).join(); return n === '2,1,1' || n; }, null, 15000); await shot(a, 'debat');
  await d.click('.camp.right'); await b.until('on change d\'avis en marchant', c, () => { const n = [...document.querySelectorAll('.camp b')].map((x) => x.textContent).join(); return n === '1,1,2' || n; }, null, 15000);
  await a.click('.debate >> text=Terminer'); await a.click('dialog >> text=Compter et terminer'); await b.until('le résultat est gardé, les camps disparaissent', a, () => { const { S } = INSUFFLE.app, v = S.voteLog[S.voteLog.length - 1]; return !S.debate && v && v.kind === 'debate' && v.options.map((o) => o.votes).join() === '1,1,2' || (v && v.options); });
  b.check('le bandeau se retire', await c.locator('.debate:not([hidden])').count() === 0);
});
