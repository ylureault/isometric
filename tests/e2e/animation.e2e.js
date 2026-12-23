// Animer un groupe : répartir, rassembler, minuter, voter, jouer, configurer.
const { run, put } = require('./lib');
run('Animer un groupe', async (b) => {
  const room = await b.room({ gridSize: 20, environment: 'coworking' }), sm = { context: { viewport: { width: 520, height: 360 } } };
  const a = await b.join(room, 'Alice', { creator: true, context: { viewport: { width: 1200, height: 780 } } });
  const [c, d, e] = [await b.join(room, 'Bruno', sm), await b.join(room, 'Chloé', sm), await b.join(room, 'Dalia', sm)];
  b.check('les outils d\'animation sont réservés', !(await c.isVisible('[data-k=animate]')) && await a.isVisible('[data-k=animate]'));
  await put(a, 10, 10); await a.click('[data-k=animate]');
  await a.click('.tile:has-text("Rassembler")'); await b.until('rassembler : tout le monde est autour', a, () => { const { S } = INSUFFLE.app; return [...S.people.values()].every((p) => Math.hypot(p.x - S.me.x, p.y - S.me.y) < 3.2); });
  await a.click('.tile:has-text("Répartir")'); await a.click('dialog .chips >> text=3 groupes'); await a.click('dialog >> text=Répartir >> nth=-1'); await a.waitForTimeout(900);
  const where = await a.evaluate(() => [...INSUFFLE.app.S.people.values()].map((p) => (p.zone ? p.zone.id : Math.round(p.x) + ',' + Math.round(p.y)))); b.check('répartir : trois groupes séparés', new Set(where).size === 3, where);

  await a.click('.tab-animate .chips [data-v="1"]'); await a.fill('.tab-animate input', 'Idées en silence'); await a.click('.tab-animate >> text=Démarrer');
  await b.until('le minuteur tourne chez tout le monde', c, () => { const t = document.querySelector('.timer b'); return !!t && /^0:5\d$/.test(t.textContent) || (t && t.textContent); }, null, 5000);
  await a.click('.timer [title=Pause]'); await a.waitForTimeout(400); const t0 = await c.textContent('.timer b'); await a.waitForTimeout(1300); b.check('pause : le temps s\'arrête pour tous', t0 === await c.textContent('.timer b'));
  await a.click('.timer [title=Reprendre]'); await a.waitForTimeout(1500); const t1 = await c.textContent('.timer b'); b.check('reprise : il repart d\'où il était', t1 !== t0 && parseInt(t1.slice(2), 10) >= parseInt(t0.slice(2), 10) - 4 && parseInt(t1.slice(2), 10) < parseInt(t0.slice(2), 10), [t0, t1]);
  await a.click('.timer [title=Arrêter]'); await b.until('arrêt : il disparaît', c, () => !document.querySelector('.timer'));

  await a.click('.tile:has-text("Voter")'); await a.fill('dialog input >> nth=0', 'On part sur quelle piste ?'); await a.fill('dialog .opts input >> nth=0', 'La première'); await a.fill('dialog .opts input >> nth=1', 'La seconde'); await a.click('dialog >> text=Lancer le vote >> nth=-1');
  await c.click('.vote >> text=La seconde'); await d.click('.vote >> text=La seconde'); await e.click('.vote >> text=La première'); await a.waitForTimeout(400);
  await c.evaluate(() => INSUFFLE.app.ask('cast-vote', { voteId: [...INSUFFLE.app.S.votes.keys()][0], optionIndex: 0 })); await a.click('.vote >> text=Terminer');
  await b.until('résultat : 1 et 2, un vote par personne', c, () => { const n = [...document.querySelectorAll('.vote-opts b')].map((x) => x.textContent).join(); return n === '1,2' || n; });
  await c.click('.vote header .ibtn');

  await a.click('.tile:has-text("Tirer au sort")'); await b.until('tirage au sort : le nom est annoncé', c, () => /sort/.test(document.querySelector('.toasts').textContent)); await a.click('.tile:has-text("Applaudir")'); await a.click('.tile:has-text("Confettis")'); await a.click('.tile:has-text("Gong")');

  // Le jeu
  await put(a, 10, 10); await a.click('.tile:has-text("Gendarmes et voleurs")'); await b.until('le jeu démarre partout, avec les mêmes rôles', e, () => !!INSUFFLE.app.game.tag);
  const roles = await Promise.all([a, c, d, e].map((p) => p.evaluate(() => JSON.stringify([...INSUFFLE.app.game.tag.roles].sort())))); b.check('rôles identiques', new Set(roles).size === 1); await a.waitForTimeout(3100);
  const pages = [a, c, d, e], ids = await Promise.all(pages.map((p) => p.evaluate(() => INSUFFLE.app.S.me.id))), R = new Map(JSON.parse(roles[0])), cop = pages[ids.findIndex((i) => R.get(i) === 'cop')], thief = pages[ids.findIndex((i) => R.get(i) === 'thief')], tid = ids[pages.indexOf(thief)];
  const pos = await put(thief, 12, 12); await put(cop, pos[0] + 0.4, pos[1]); await b.until('un gendarme touche un voleur : en prison', c, (id) => INSUFFLE.app.game.tag && INSUFFLE.app.game.tag.jailed.has(id), tid); await a.click('.tile:has-text("Arrêter le jeu")'); await b.until('le jeu s\'arrête', c, () => !INSUFFLE.app.game.tag);

  // La salle
  await a.click('.panel-switch >> text=La salle'); await a.click('.tab-room .chips.two >> text=Chuchoter'); await b.until('la portée de voix change pour tous', c, () => INSUFFLE.app.S.room.audioRadius === 1);
  await put(a, 10, 10); await put(c, 11.6, 10); await b.until('à 1,6 m, on ne s\'entend plus', a, () => ![...INSUFFLE.app.S.people.values()].find((p) => p.pseudo === 'Bruno').heard); await a.click('.tab-room .chips.two >> text=Conversation'); await b.until('à 3 m de portée, si', a, () => !!INSUFFLE.app.S.people.get([...INSUFFLE.app.S.people.values()].find((p) => p.pseudo === 'Bruno').id).heard);
  await a.click('.themes >> text=Nuit'); await b.until('la lumière change pour tous', c, () => document.body.dataset.theme === 'nuit'); await a.fill('.tab-room input >> nth=0', 'Atelier du mardi'); await a.keyboard.press('Enter'); await b.until('le nom aussi', c, () => document.querySelector('.room-id strong').textContent === 'Atelier du mardi');
  const sofa = await a.evaluate(() => { const { S } = INSUFFLE.app, f = [...S.furniture.values()].find((q) => q.type === 'chair'); INSUFFLE.app.ask('remove-furniture', { id: f.id }); return S.furniture.size; }); await b.until('un meuble retiré l\'est pour tous', c, (n) => INSUFFLE.app.S.furniture.size === n - 1, sofa);
  b.check('ni plan ni taille à choisir', await a.locator('.tab-room .plans').count() === 0); await a.click('.tab-room >> text=Remettre l\'espace d\'origine'); await a.click('dialog >> text=Remettre >> nth=-1'); await b.until('l\'espace d\'origine revient chez tout le monde, personne dans un meuble', c, () => { const { S, game } = INSUFFLE.app; return S.room.environment === 'commun' && S.room.gridSize === 26 && (S.me.pose === 'sit' || game.world.space.isFree(S.me.x, S.me.y)) || [S.room.environment, S.room.gridSize]; });

  await a.click('[data-k=people]'); await a.click('text=Couper tous les micros'); await b.until('tous les micros coupés', c, () => INSUFFLE.app.S.me.muted); b.check('sauf celui de l\'animatrice', !(await a.evaluate(() => INSUFFLE.app.S.me.muted)));
  await a.click('.person:has-text("Bruno") [title=Actions]'); await a.click('.menu >> text=Confier l\'animation'); await b.until('Bruno anime à son tour', c, () => INSUFFLE.app.S.me.isAdmin && !document.querySelector('[data-k=animate]').hidden);
  await a.click('.person:has-text("Dalia") [title=Actions]'); await a.click('.menu >> text=Retirer de la salle'); await a.click('dialog >> text=Retirer >> nth=-1'); await b.until('Dalia est sortie, et on lui dit pourquoi', e, () => /retiré de la salle/.test((document.querySelector('dialog') || {}).textContent || '')); await b.until('elle a disparu chez les autres', c, () => ![...INSUFFLE.app.S.people.values()].some((p) => p.pseudo === 'Dalia'));
});
