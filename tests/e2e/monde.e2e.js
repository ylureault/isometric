// Vivre dans la salle : marcher, s'asseoir, tourner la vue, réagir.
const { run, put } = require('./lib');
const at = (p) => p.evaluate(() => { const m = INSUFFLE.app.S.me; return { x: m.x, y: m.y, pose: m.pose }; });
const screen = (p, x, y, h) => p.evaluate(([X, Y, H]) => { const w = INSUFFLE.app.game.world, q = w.project(X, H || 0, Y); return [q.x, q.y]; }, [x, y, h]);

run('Vivre dans la salle', async (b) => {
  const room = await b.room({ gridSize: 18 });
  const [a, c] = await Promise.all([b.join(room, 'Alice', { creator: true, context: { viewport: { width: 1200, height: 760 } } }), b.join(room, 'Bruno', { context: { viewport: { width: 640, height: 420 } } })]);
  await put(a, 9, 9); await put(c, 14, 15.5); await a.waitForTimeout(1200);

  let p0 = await at(a); await a.keyboard.down('ArrowUp'); await a.waitForTimeout(600); await a.keyboard.up('ArrowUp'); await a.waitForTimeout(250);
  let p1 = await at(a); b.check('flèche haut : on s\'éloigne de la caméra', p1.x < p0.x - 0.4 && p1.y < p0.y - 0.4, [p0, p1]);
  const s0 = await screen(a, p1.x, p1.y); await a.keyboard.down('KeyD'); await a.waitForTimeout(500);
  const moving = await a.evaluate(() => INSUFFLE.app.S.me.speed); await a.keyboard.up('KeyD'); await a.waitForTimeout(500);
  const p2 = await at(a); b.check('D : on va à droite de l\'écran', p2.x > p1.x + 0.3 && p2.y < p1.y - 0.3, [p1, p2]); b.check('vitesse de marche atteinte', moving > 2, moving); void s0;
  b.check('la caméra suit', await a.evaluate(() => { const { S, game } = INSUFFLE.app; return Math.hypot(game.world.cam.x - S.me.x, game.world.cam.z - S.me.y) < 0.4; }));

  await b.until('Bruno la voit au même endroit', c, ([x, y]) => { const p = [...INSUFFLE.app.S.people.values()][0]; return Math.hypot(p.x - x, p.y - y) < 0.1 || [p.x, p.y]; }, [p2.x, p2.y]);

  // Tourner la vue : « haut » reste « haut » à l'écran.
  await a.keyboard.press('KeyR'); await a.waitForTimeout(700); p0 = await at(a);
  await a.keyboard.down('ArrowUp'); await a.waitForTimeout(500); await a.keyboard.up('ArrowUp'); await a.waitForTimeout(200); p1 = await at(a);
  b.check('vue tournée : « haut » suit l\'écran', Math.sign(p1.x - p0.x) !== Math.sign(p1.y - p0.y) && Math.hypot(p1.x - p0.x, p1.y - p0.y) > 0.5, [p0, p1]);
  await a.keyboard.press('KeyC'); await a.waitForTimeout(800);

  // Clic au sol, avec contournement des meubles.
  await put(a, 9, 9); await a.waitForTimeout(700); const tgt = await a.evaluate(() => INSUFFLE.app.game.world.space.nearestFree(11, 7.6)); let q = await screen(a, tgt.x, tgt.y);
  await a.mouse.click(q[0], q[1]);
  await b.until('un clic au sol y emmène, au centimètre', a, ([x, y]) => { const m = INSUFFLE.app.S.me; return (!INSUFFLE.app.game.path && Math.hypot(m.x - x, m.y - y) < 0.12) || [m.x, m.y]; }, [tgt.x, tgt.y]);
  const cross = await a.evaluate(() => { const { S, game } = INSUFFLE.app, t = game.world.items.get([...S.furniture.values()].find((f) => /Table/.test(f.type) && f.type !== 'highTable').id).fp; const s = game.world.space, A = s.nearestFree(t.x0 - 0.9, t.cy), B = s.nearestFree(t.x1 + 0.9, t.cy); return { A, B, t }; });
  await put(a, cross.A.x, cross.A.y); await a.evaluate(({ B }) => { window._bad = 0; window._w = setInterval(() => { const { S, game } = INSUFFLE.app; if (S.me.pose !== 'sit' && !game.world.space.isFree(S.me.x, S.me.y)) window._bad++; }, 16); INSUFFLE.app.goTo(B.x, B.y); }, cross);
  await b.until('on contourne une table pour passer de l\'autre côté', a, ({ B }) => Math.hypot(INSUFFLE.app.S.me.x - B.x, INSUFFLE.app.S.me.y - B.y) < 0.15, cross, 9000);
  b.check('sans jamais traverser un meuble', await a.evaluate(() => { clearInterval(window._w); return window._bad === 0 || window._bad; }) === true);

  // S'asseoir
  const seat = await a.evaluate(() => { const s = INSUFFLE.app.game.world.space.seats[0], f = INSUFFLE.app.game.world.space.nearestFree(s.x + s.dx * 0.8, s.y + s.dy * 0.8); return { x: f.x, y: f.y, id: s.item.id }; });
  await put(a, seat.x, seat.y); await b.until('près d\'un siège, l\'invite apparaît', a, () => !document.querySelector('.prompt').hidden && /asseoir/.test(document.querySelector('.prompt').textContent) || document.querySelector('.prompt').textContent);
  await a.keyboard.press('KeyE'); await b.until('E : on s\'assoit', a, () => INSUFFLE.app.S.me.pose === 'sit');
  await b.until('Bruno la voit assise', c, () => [...INSUFFLE.app.S.people.values()][0].pose === 'sit');
  await a.keyboard.down('ArrowDown'); await a.waitForTimeout(300); await a.keyboard.up('ArrowDown'); b.check('une touche : on se relève', (await at(a)).pose !== 'sit'); b.check('et on n\'est pas coincé', await a.evaluate(() => { const m = INSUFFLE.app.S.me; return INSUFFLE.app.game.world.space.isFree(m.x, m.y); }));

  // Estrade : on monte dessus, on en redescend
  const st = await a.evaluate(() => { const s = INSUFFLE.app.game.world.space.stages[0]; return { x: s.cx, y: s.cy }; });
  await put(a, 9, 9); await a.evaluate((s) => INSUFFLE.app.goTo(s.x, s.y), st); await b.until('on monte sur l\'estrade à pied', a, () => !!INSUFFLE.app.S.me.stage && INSUFFLE.app.game.world.avatars.get(INSUFFLE.app.S.me.id).group.position.y > 0.2, null, 9000);
  await a.evaluate(() => INSUFFLE.app.goTo(9, 9)); await b.until('et on en redescend', a, () => !INSUFFLE.app.S.me.stage && !INSUFFLE.app.game.path, null, 9000);

  // Entrer et sortir d'un espace fermé par sa porte
  const z = await a.evaluate(() => { const q = INSUFFLE.app.game.world.space.zones.find((k) => k.kind === 'closed'); return { x: q.cx, y: q.cy }; });
  await a.evaluate((q) => { window._ok = INSUFFLE.app.goTo(q.x + 0.6, q.y + 0.6); }, z); await b.until('on entre dans l\'espace fermé par la porte', a, () => INSUFFLE.app.game.context.kind === 'closed' || INSUFFLE.app.game.context.kind, null, 12000);
  await a.evaluate(() => INSUFFLE.app.goTo(9, 9)); await b.until('et on en ressort', a, () => INSUFFLE.app.game.context.kind !== 'closed' && !INSUFFLE.app.game.path, null, 12000);

  // Aller voir quelqu'un en cliquant dessus
  await put(c, 11.5, 11.5); await a.waitForTimeout(700); q = await screen(a, 11.5, 11.5, 0.9); await a.mouse.click(q[0], q[1]);
  b.check('clic sur une personne : son menu', await a.isVisible('.menu >> text=Aller lui parler'));
  await a.click('.menu >> text=Aller lui parler'); await b.until('et on se retrouve à lui parler', a, () => INSUFFLE.app.game.context.kind === 'near' && !INSUFFLE.app.game.path);

  // Réactions, statut, main
  await a.keyboard.press('1'); await b.until('Bruno voit la réaction', c, () => !!document.querySelector('.float'));
  await a.click('[data-k=react]'); await a.click('.menu >> text=En pause'); await b.until('le statut se voit', c, () => [...INSUFFLE.app.S.people.values()][0].status === '☕');
  await a.keyboard.press('KeyH'); await b.until('la main levée aussi', c, () => [...INSUFFLE.app.S.people.values()][0].hand); await a.keyboard.press('KeyH');

  // Vue de dessus et retour à la vue d'avant
  const v0 = await a.evaluate(() => { const k = INSUFFLE.app.game.world.cam; return [k.tview, k.taz]; });
  await a.keyboard.press('KeyV'); await a.waitForTimeout(900); b.check('vue de dessus', await a.evaluate(() => INSUFFLE.app.game.world.cam.el > 1.5));
  p0 = await at(a); await a.keyboard.down('ArrowLeft'); await a.waitForTimeout(400); await a.keyboard.up('ArrowLeft'); await a.waitForTimeout(200); p1 = await at(a); const l0 = await screen(a, p0.x, p0.y), l1 = await screen(a, p1.x, p1.y); b.check('on y marche aussi, dans le bon sens', l1[0] < l0[0] - 10 && Math.abs(l1[1] - l0[1]) < 25, [l0, l1]);
  await a.keyboard.press('KeyV'); await a.waitForTimeout(500); const v1 = await a.evaluate(() => { const k = INSUFFLE.app.game.world.cam; return [k.tview, k.taz]; }); b.check('au retour, la vue est celle d\'avant', Math.abs(v0[0] - v1[0]) < 0.01 && Math.abs(v0[1] - v1[1]) < 0.01, [v0, v1]);

  // Suivre
  await a.evaluate(() => { INSUFFLE.app.bus.emit('open-person', [...INSUFFLE.app.S.people.values()][0].id, 300, 200); }); await a.click('.menu >> text=Suivre'); await c.evaluate(() => INSUFFLE.app.goTo(4, 9)); await c.waitForTimeout(3000);
  await b.until('en suivant quelqu\'un, on arrive avec lui', a, () => { const { S } = INSUFFLE.app, p = [...S.people.values()][0]; return Math.hypot(p.x - S.me.x, p.y - S.me.y) < 2 || [p.x, p.y, S.me.x, S.me.y]; });
  await a.evaluate(() => INSUFFLE.app.goTo(9, 9));

  // Plan : clic pour y aller
  const spot = await a.evaluate(() => { const b = INSUFFLE.app.game.world.space.bounds, u = 148 / Math.max(b.w, b.h); return { x: 79 + (9 - b.cx) * u, y: 79 + (9 - b.cy) * u }; }); await a.click('.minimap', { position: spot }); await b.until('le plan emmène là où l\'on clique', a, () => Math.hypot(INSUFFLE.app.S.me.x - 9, INSUFFLE.app.S.me.y - 9) < 1.2, null, 9000);

  // Messages
  await a.keyboard.press('Enter'); await a.keyboard.type('Bonjour <b>à tous</b> https://insuffle.com'); await a.keyboard.press('Enter');
  await b.until('le message arrive en bulle, sans HTML interprété', c, () => [...document.querySelectorAll('.tag-say')].some((n) => n.textContent.includes('<b>à tous</b>')));
  b.check('un compteur de non lus chez Bruno', await c.isVisible('.badge')); await c.click('[data-k=chat]'); b.check('le lien est cliquable', await c.getAttribute('.msg a', 'href') === 'https://insuffle.com');
  p0 = await at(a); await a.focus('.chat-in textarea'); await a.keyboard.type('zqsd wasd'); await a.waitForTimeout(300); p1 = await at(a); b.check('écrire ne fait pas marcher', p0.x === p1.x && p0.y === p1.y);
});
