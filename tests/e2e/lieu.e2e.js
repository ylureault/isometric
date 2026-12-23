// Le lieu commun : on passe les portes, on se réunit au calme, on prend un café.
const { run, put } = require('./lib');

const zone = (id) => { const z = INSUFFLE.app.S.me.zone; return (z ? z.id : null) === id || (z ? z.id : null); };
const hears = (n) => { const p = [...INSUFFLE.app.S.people.values()].find((q) => q.pseudo === n); return !!(p && p.heard); };
const deaf = (n) => { const p = [...INSUFFLE.app.S.people.values()].find((q) => q.pseudo === n); return !(p && p.heard); };
const kind = (k) => INSUFFLE.app.game.context.kind === k || INSUFFLE.app.game.context.kind;

run('Le lieu', async (b) => {
  const room = await b.room({ environment: undefined, gridSize: undefined }), sm = { context: { viewport: { width: 640, height: 420 } } };
  const a = await b.join(room, 'Alice', { creator: true, context: { viewport: { width: 1280, height: 800 } } }), c = await b.join(room, 'Bruno', sm);
  b.check('grande pièce de 26 m, terrasse et trois salles', await a.evaluate(() => { const { S, game } = INSUFFLE.app; return S.room.gridSize === 26 && game.world.space.annexes.length === 4; }));
  b.check('les lieux sont listés, avec leur monde', (await a.locator('.place').allTextContents()).join('|') === 'Grande pièce2|Salle Simone|Salle Piaf|Salle Coltrane|Pause café', await a.locator('.place').allTextContents());

  // Une réunion
  await put(c, 23, 15); await a.click('.place:has-text("Salle Simone")'); await b.until('un clic sur la liste : on marche jusque dans la salle', a, zone, 'annexe_est', 20000);
  await b.until('seule dedans, on est au calme', a, kind, 'closed'); await put(a, 27, 14.6); await put(c, 25.4, 14.6);
  await b.until('à 1,6 m, de l\'autre côté du mur : on ne s\'entend pas', a, deaf, 'Bruno'); await b.until('et dans l\'autre sens non plus', c, deaf, 'Alice');
  await c.evaluate(() => INSUFFLE.app.goTo(31.2, 16)); await b.until('Bruno passe la porte', c, zone, 'annexe_est', 20000); await put(a, 27, 10.8); await put(c, 31.4, 16.2);
  await b.until('dedans, on s\'entend d\'un bout à l\'autre', a, hears, 'Bruno'); await b.until('à plus de 6 mètres, toujours', a, () => { const { S } = INSUFFLE.app, p = [...S.people.values()][0], d = Math.hypot(p.x - S.me.x, p.y - S.me.y); return (d > 6 && !!p.heard) || d; });
  b.check('c\'est écrit en haut', /Salle Simone.*Bruno/.test(await a.textContent('.context, .ctx, #context').catch(() => a.evaluate(() => document.body.innerText))));

  // On revient après un rechargement
  await a.waitForTimeout(700); await a.reload(); await a.waitForSelector('.lobby button[type=submit]'); await a.click('.lobby button[type=submit]'); await a.waitForFunction(() => window.INSUFFLE && window.INSUFFLE.app); await b.until('après un rechargement, on est toujours dans la salle', a, zone, 'annexe_est');

  // La terrasse, au clavier
  await put(a, 13, 24.6); await a.evaluate(() => { const w = INSUFFLE.app.game.world; w.resetView(); }); await a.waitForTimeout(500); await a.keyboard.down('ArrowDown'); await a.keyboard.down('ArrowLeft'); await b.until('au clavier, on passe la porte de la terrasse', a, zone, 'annexe_terrasse', 15000); await a.waitForTimeout(500); await a.keyboard.up('ArrowDown'); await a.keyboard.up('ArrowLeft');
  await put(a, 13, 27.6); await put(c, 13, 24.8); await b.until('depuis la grande pièce, on n\'entend pas la terrasse', c, deaf, 'Alice');
  await put(c, 14.3, 27.8); await b.until('en terrasse, on parle à qui est près', a, hears, 'Bruno'); await b.until('comme debout dans la pièce', a, kind, 'near'); await put(c, 5, 31.5); await b.until('au loin, chacun sa conversation', a, deaf, 'Bruno'); await b.until('et on n\'est pas en réunion', a, kind, 'alone');

  // La mini-carte et le sol mènent partout
  const m = await a.evaluate(() => { const c = document.querySelector('.minimap'), r = c.getBoundingClientRect(), b = INSUFFLE.app.game.world.space.bounds, size = c.clientWidth, u = (size - 10) / Math.max(b.w, b.h); return { x: r.left + (size / 2 + (-4 - b.cx) * u) * r.width / size, y: r.top + (size / 2 + (11 - b.cy) * u) * r.height / size }; });
  await a.mouse.click(m.x, m.y); await b.until('un clic sur la mini-carte : on y va', a, zone, 'annexe_ouest', 25000);

  // Aménager : portes libres, meubles dans les salles
  const add = (page, item) => page.evaluate((it) => INSUFFLE.app.ask('add-furniture', it), item);
  const no = await add(a, { type: 'pouf', x: 24.6, y: 13.1, rotation: 0 }); b.check('devant une porte, le passage reste libre', !no.success && no.error === 'door_blocked', no);
  const yes = await add(a, { type: 'pouf', x: 29.6, y: 13, rotation: 0 }); b.check('on meuble aussi les salles', yes.success, yes); await b.until('Bruno voit le meuble', c, () => [...INSUFFLE.app.S.furniture.values()].some((f) => f.type === 'pouf' && f.x > 29 && f.x < 30));

  // Au téléphone, les lieux sont dans le menu « Plus »
  const t = await b.join(room, 'Chloé', { context: { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true } }); await t.click('[data-k=more]'); await t.click('.menu >> text=Pause café'); await b.until('au téléphone aussi, on rejoint la terrasse', t, zone, 'annexe_terrasse', 25000);

  // Répartir : les salles de réunion d'abord
  await put(a, 13, 13); await a.click('[data-k=animate]'); await a.click('.tile:has-text("Répartir")'); await a.click('dialog >> text=Répartir >> nth=-1'); for (const [p, n] of [[c, 'Bruno'], [t, 'Chloé']]) await b.until(n + ' part en salle de réunion', p, () => { const z = INSUFFLE.app.S.me.zone; return !!z && !!z.annex && z.kind === 'closed' || (z && z.id); }); b.check('chacun la sienne', await c.evaluate(() => INSUFFLE.app.S.me.zone.id) !== await t.evaluate(() => INSUFFLE.app.S.me.zone.id));
});
