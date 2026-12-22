// Travailler ensemble : tableaux, post-it, notes de table, et rien ne se perd.
const { run, put } = require('./lib');
const open = (p, test) => p.evaluate((t) => { const { S, bus } = INSUFFLE.app; bus.emit(t === 'table' ? 'open-table' : 'open-board', [...S.furniture.values()].find((f) => (t === 'table' ? /workTable|Worktable/i.test(f.type) || INSUFFLE.Environments.furnitureTypes[f.type].isWorkTable : INSUFFLE.Environments.furnitureTypes[f.type][t]))); }, test);
const board = (p) => p.evaluate(() => { const { S, hud } = INSUFFLE.app, b = S.boards.get(hud.board.id); return b && { postits: b.postits.map((q) => ({ t: q.text, x: q.x, v: q.votes || 0, c: q.color })), texts: b.texts.map((q) => q.text), strokes: b.strokes.length, template: b.template }; });

run('Travailler ensemble', async (b) => {
  const room = await b.room({ gridSize: 20, environment: 'coworking' });
  let [a, c] = await Promise.all([b.join(room, 'Alice', { creator: true, context: { viewport: { width: 1200, height: 760 } } }), b.join(room, 'Bruno', { context: { viewport: { width: 900, height: 560 } } })]);
  const types = await a.evaluate(() => [...INSUFFLE.app.S.furniture.values()].map((f) => f.type)); console.log('  mobilier :', [...new Set(types)].join(' '));
  await open(a, 'isBoard'); await open(c, 'isBoard'); await a.waitForSelector('.board:not([hidden])'); await a.waitForTimeout(500);
  b.check('on voit qui est sur le tableau', await a.textContent('.board-users') === 'B');

  await a.click('.board-tools [data-t=postit]'); await a.mouse.click(420, 330); await a.keyboard.type('Écouter le terrain'); await a.keyboard.press('Enter');
  await b.until('un post-it posé par Alice arrive chez Bruno', c, () => { const { S, hud } = INSUFFLE.app; return S.boards.get(hud.board.id).postits.some((q) => q.text === 'Écouter le terrain'); });
  await c.click('.board-tools [data-t=postit]'); await c.mouse.click(620, 200); await c.keyboard.type('Décider vite'); await c.keyboard.press('Enter'); await a.waitForTimeout(400);
  b.check('chacun le sien, sans s\'écraser', (await board(a)).postits.length === 2, await board(a));

  const before = (await board(a)).postits.find((q) => q.t === 'Écouter le terrain').x; await a.click('.board-tools [data-t=cursor]'); await a.mouse.move(420, 330); await a.mouse.down(); await a.mouse.move(520, 360, { steps: 6 }); await a.mouse.up(); await a.waitForTimeout(400);
  b.check('on le déplace, Bruno le voit bouger', (await board(c)).postits.find((q) => q.t === 'Écouter le terrain').x > before + 40);
  b.check('la barre du post-it apparaît', await a.isVisible('.board-sel')); await a.click('.board-sel .vote'); await b.until('on vote', c, () => { const { S, hud } = INSUFFLE.app; return S.boards.get(hud.board.id).postits.some((q) => q.votes === 1); });
  await a.mouse.dblclick(520, 360); await a.waitForSelector('.board-edit'); await a.keyboard.press('Control+A'); await a.keyboard.type('Écouter vraiment'); await a.keyboard.press('Enter'); await b.until('on le corrige', c, () => { const { S, hud } = INSUFFLE.app; return S.boards.get(hud.board.id).postits.some((q) => q.text === 'Écouter vraiment'); });

  await a.click('.board-tools [data-t=pen]'); await a.mouse.move(700, 500); await a.mouse.down(); for (let i = 0; i < 12; i++) await a.mouse.move(700 + i * 12, 500 + Math.sin(i) * 20);
  await b.until('le trait se voit pendant qu\'il se dessine', c, () => [...INSUFFLE.app.hud.board.live.values()].some((d) => d.stroke)); await a.mouse.up(); await a.waitForTimeout(350);
  b.check('le trait est gardé', (await board(c)).strokes === 1); for (const t of ['rect', 'arrow', 'ellipse', 'line']) { await a.click(`.board-tools [data-t=${t}]`); await a.mouse.move(300, 560); await a.mouse.down(); await a.mouse.move(380, 620, { steps: 3 }); await a.mouse.up(); } await a.waitForTimeout(300); b.check('formes, flèches et traits', (await board(c)).strokes === 5, (await board(c)).strokes);
  await a.keyboard.press('Control+z'); await a.waitForTimeout(250); b.check('Ctrl+Z annule', (await board(c)).strokes === 4); await a.keyboard.press('Control+y'); await a.waitForTimeout(250); b.check('Ctrl+Y rétablit', (await board(c)).strokes === 5);
  await a.click('.board-tools [data-t=text]'); await a.mouse.click(1000, 600); await a.keyboard.type('Notre cap'); await a.keyboard.press('Control+Enter'); await a.waitForTimeout(300); b.check('un texte libre', (await board(c)).texts.includes('Notre cap'), await board(c));
  await a.click('.board >> text=Modèles'); await a.click('.menu >> text=SWOT'); await b.until('un modèle s\'applique pour tous', c, () => { const { S, hud } = INSUFFLE.app; return S.boards.get(hud.board.id).template === 'swot'; }); b.check('et son menu se referme', !(await a.isVisible('.menu')));
  await c.click('.board >> text=Isoloir'); await c.waitForTimeout(200); await c.click('.board >> text=Isoloir');
  await a.screenshot({ path: process.env.SHOTS ? process.env.SHOTS + '/tableau.png' : '/dev/null', type: 'png' }).catch(() => {});

  // Renommer, puis vérifier que marcher ne reprend qu'une fois le tableau fermé.
  await a.click('.board-title'); await a.keyboard.press('Control+A'); await a.keyboard.type('Rétro de mars'); await a.keyboard.press('Enter'); await b.until('le nom du tableau se partage', c, () => document.querySelector('.board-title').textContent === 'Rétro de mars');
  const m0 = await a.evaluate(() => [INSUFFLE.app.S.me.x, INSUFFLE.app.S.me.y]); await a.keyboard.down('ArrowUp'); await a.waitForTimeout(300); await a.keyboard.up('ArrowUp'); const m1 = await a.evaluate(() => [INSUFFLE.app.S.me.x, INSUFFLE.app.S.me.y]); b.check('tableau ouvert, l\'avatar ne bouge pas', m0.join() === m1.join());
  const cam0 = await a.evaluate(() => JSON.stringify([INSUFFLE.app.game.world.cam.tview, INSUFFLE.app.game.world.cam.taz])); await a.click('.board >> text=Revenir à la salle'); b.check('en fermant, la vue n\'a pas bougé', cam0 === await a.evaluate(() => JSON.stringify([INSUFFLE.app.game.world.cam.tview, INSUFFLE.app.game.world.cam.taz])) && !(await a.isVisible('.board')));

  // Notes de table
  if (await a.evaluate(() => [...INSUFFLE.app.S.furniture.values()].some((f) => INSUFFLE.Environments.furnitureTypes[f.type].isWorkTable))) {
    await c.keyboard.press('Escape'); await c.keyboard.press('Escape'); await open(a, 'table'); await open(c, 'table'); await a.fill('.table-panel textarea', 'Qui fait quoi : Bruno appelle le client'); await b.until('les notes de table se partagent en direct', c, () => document.querySelector('.table-panel textarea').value.includes('Bruno appelle')); await a.waitForTimeout(700);
  }

  // Le serveur redémarre : tout est là.
  await b.stopServer(); await b.start();
  await b.until('après un redémarrage, on se reconnecte seul', a, () => INSUFFLE.app.S.online && document.querySelector('.banner').hidden, null, 15000);
  const d = await b.join(room, 'Chloé', { context: { viewport: { width: 900, height: 560 } } }); await open(d, 'isBoard'); await d.waitForTimeout(700); const last = await board(d);
  b.check('le tableau est intact, votes compris', last && last.postits.length >= 2 && last.postits.some((q) => q.v === 1) && last.strokes === 5 && last.template === 'swot', last);
});
