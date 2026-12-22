// Se parler : à deux, à plusieurs, dans un espace fermé, depuis l'estrade.
const { run, put } = require('./lib');

const hears = (page, who) => page.evaluate((n) => { const { S } = INSUFFLE.app; const p = [...S.people.values()].find((q) => q.pseudo === n); return p && p.heard ? p.heard.why : null; }, who);
const sound = (n) => { const { S, rtc } = INSUFFLE.app, p = [...S.people.values()].find((q) => q.pseudo === n); const d = rtc.debug().find((x) => x.id === p.id); return !!d && d.pc === 'connected' && d.volume > 0.05 && rtc.level(p.id) > 0.004 ? true : [d, rtc.level(p.id)]; };
const silent = (n) => { const { S, rtc } = INSUFFLE.app, p = [...S.people.values()].find((q) => q.pseudo === n); const d = rtc.debug().find((x) => x.id === p.id); return (!d || d.volume < 0.01) ? true : d; };
const kind = (k) => INSUFFLE.app.game.context.kind === k || INSUFFLE.app.game.context.kind;

run('Se parler', async (b) => {
  const room = await b.room({ gridSize: 20 });
  const a = await b.join(room, 'Alice', { creator: true });
  const [c, d] = await Promise.all([b.join(room, 'Bruno', { context: { viewport: { width: 640, height: 420 } } }), b.join(room, 'Chloé', { context: { viewport: { width: 640, height: 420 } } })]);
  const z = await a.evaluate(() => { const s = INSUFFLE.app.game.world.space, z = s.zones.find((q) => q.kind === 'closed'), st = s.stages[0]; return { z: z && { cx: z.cx, cy: z.cy, x0: z.x0, y0: z.y0, x1: z.x1, y1: z.y1, name: z.name }, st: st && { cx: st.cx, cy: st.cy } }; });

  await put(a, 10, 10); await put(c, 3, 17); await put(d, 17, 3);
  await b.until('loin de tous, on ne parle à personne', a, kind, 'alone');
  await b.until('loin, le son est coupé', a, silent, 'Bruno');
  await put(c, 11.2, 10.2);
  await b.until('en s\'approchant, la conversation commence', a, kind, 'near');
  await b.until('Alice entend vraiment Bruno', a, sound, 'Bruno', 12000);
  await b.until('Bruno entend vraiment Alice', c, sound, 'Alice', 12000);
  b.check('le bandeau dit avec qui on parle', /Vous parlez avec Bruno/.test(await a.textContent('.ctx')), await a.textContent('.ctx'));
  b.check('Chloé, loin, n\'entend pas Alice', await hears(d, 'Alice') === null);
  await b.until('ni le moindre son', d, silent, 'Alice');
  await put(d, 10.6, 11.2);
  await b.until('à trois, tout le monde se parle', a, () => INSUFFLE.app.game.context.people.length === 2 || INSUFFLE.app.game.context.people.length);

  await put(a, z.z.cx, z.z.cy); await put(c, z.z.cx + 0.8, z.z.cy + 0.2);
  await b.until('dans l\'espace fermé, le contexte le dit', a, kind, 'closed');
  await b.until('on s\'y entend', a, sound, 'Bruno', 12000);
  await put(d, z.z.x0 - 0.7, z.z.cy);
  await d.waitForTimeout(500);
  b.check('collée à la vitre, Chloé n\'entend rien', await hears(d, 'Alice') === null && await hears(d, 'Bruno') === null, [await hears(d, 'Alice'), await d.evaluate(() => [INSUFFLE.app.S.me.x, INSUFFLE.app.S.me.y])]);
  await b.until('aucun son ne traverse la vitre', d, silent, 'Bruno');

  await put(d, 2.5, 17.5); await put(a, z.st.cx, z.st.cy);
  await b.until('sur l\'estrade, on parle à toute la salle', a, kind, 'stage');
  await b.until('Chloé entend l\'estrade depuis le fond', d, sound, 'Alice', 12000);
  b.check('Bruno, enfermé, reste au calme', await hears(c, 'Alice') === null, await hears(c, 'Alice'));
  await put(a, 10, 10);
  await b.until('descendue, elle ne porte plus', d, silent, 'Alice');
  await a.click('[data-k=animate]'); await a.click('.tile:has-text("Parler à tous")');
  await b.until('l\'annonce porte jusqu\'aux espaces fermés', c, sound, 'Alice', 12000);
  await a.click('.tile:has-text("Arrêter l\'annonce")'); await a.click('[data-k=animate]');
  await b.until('l\'annonce s\'arrête', c, silent, 'Alice');

  await put(c, 11, 10); await b.until('Bruno revient', c, sound, 'Alice', 12000);
  await a.click('[data-k=mic]');
  await b.until('micro coupé : le bouton est rouge', a, () => document.querySelector('[data-k=mic]').classList.contains('off') && INSUFFLE.app.S.me.muted);
  await b.until('Bruno voit qu\'elle est coupée', c, () => [...INSUFFLE.app.S.people.values()].find((p) => p.pseudo === 'Alice').muted);
  await b.until('et n\'entend plus rien', c, () => { const { S, rtc } = INSUFFLE.app; return rtc.level([...S.people.values()].find((p) => p.pseudo === 'Alice').id) < 0.004 || 'du son passe'; });
  await a.keyboard.down('Space'); await b.until('espace maintenu : on parle', a, () => !INSUFFLE.app.S.me.muted); await a.keyboard.up('Space'); await b.until('relâché : coupé', a, () => INSUFFLE.app.S.me.muted);
  await a.keyboard.press('m'); await b.until('la touche M rouvre le micro', a, () => !INSUFFLE.app.S.me.muted);

  // L'animatrice coupe un micro : la personne ne peut pas le rouvrir seule.
  await a.evaluate(() => { const { S } = INSUFFLE.app; INSUFFLE.app.bus.emit('open-person', [...S.people.values()].find((p) => p.pseudo === 'Bruno').id, 300, 200); });
  await a.click('.menu >> text=Couper son micro');
  await b.until('micro coupé par l\'animatrice', c, () => INSUFFLE.app.S.me.muted && INSUFFLE.app.S.me.muteLocked);
  await c.click('[data-k=mic]'); await c.waitForTimeout(300);
  b.check('il ne peut pas le rouvrir seul', await c.evaluate(() => INSUFFLE.app.S.me.muted));
  await c.click('[data-k=hand]'); await b.until('mais peut lever la main', a, () => [...INSUFFLE.app.S.people.values()].find((p) => p.pseudo === 'Bruno').hand);
  await a.evaluate(() => { const { S } = INSUFFLE.app; INSUFFLE.app.bus.emit('open-person', [...S.people.values()].find((p) => p.pseudo === 'Bruno').id, 300, 200); });
  await a.click('.menu >> text=Rendre la parole'); await b.until('la parole est rendue', c, () => !INSUFFLE.app.S.me.muteLocked);

  // Sans micro, on entend quand même.
  const e = await b.join(room, 'Dalia', { noMic: true, init: () => { navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('non'), { name: 'NotAllowedError' })); }, context: { viewport: { width: 640, height: 420 } } });
  await put(e, 10.4, 9);
  await b.until('sans micro, on entend les autres', e, sound, 'Alice', 12000);

  // Caméra
  await a.click('[data-k=cam]');
  await b.until('la caméra d\'Alice s\'affiche chez Dalia', e, () => { const v = [...document.querySelectorAll('.facetile video')].find((x) => x.srcObject && x.videoWidth > 0); return !!v || 'pas d\'image'; }, null, 12000);
  await a.click('[data-k=cam]');
  await b.until('caméra coupée : l\'image disparaît', e, () => ![...document.querySelectorAll('.facetile video')].some((x) => x.srcObject && !x.hidden));
});
