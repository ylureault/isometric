// La page d'accueil : la salle qui vit, créer, rejoindre, retrouver ses salles.
const { run } = require('./lib');
const live = () => document.querySelector('#scene').classList.contains('live') && !!INSUFFLE.demo;

run('Accueil', async (b) => {
  const p = await b.open('/', { pseudo: 'Visite', context: { viewport: { width: 1280, height: 800 } } });
  await b.until('la salle en 3D s\'allume', p, live, null, 15000);
  b.check('un seul grand titre', await p.locator('h1').count() === 1);
  b.check('plus une seule variable de gabarit', !/\{\{/.test(await p.content()));
  const at = await p.evaluate(() => { const { demo } = INSUFFLE, q = demo.world.space.nearestFree(8, 10), s = demo.world.project(q.x, 0, q.y), r = document.querySelector('#scene').getBoundingClientRect(); return { x: s.x + r.left, y: s.y + r.top, gx: q.x, gy: q.y }; });
  await p.mouse.click(at.x, at.y);
  await b.until('un clic au sol : on y marche', p, (q) => { const { me } = INSUFFLE.demo; return Math.hypot(me.x - q.gx, me.y - q.gy) < 0.6 || [me.x, me.y]; }, at, 15000);
  await p.click('#skies [data-sky=nature]'); b.check('la lumière change', await p.getAttribute('#hero', 'data-sky') === 'nature');

  await p.click('[data-plan=fishbowl]'); await b.until('choisir un format remplit le formulaire', p, () => document.querySelector('#create').elements.environment.value === 'fishbowl' && /fishbowl/.test(document.querySelector('#plan-shot').src));
  const f = '#create '; await p.click(f + '[type=submit]'); b.check('sans nom : on le dit', await p.isVisible('#create-err'));
  await p.fill(f + '[name=name]', 'Atelier du lundi'); await p.fill(f + '[name=code]', 'pas-le-bon'); await p.click(f + '[type=submit]');
  await b.until('mauvais code : message clair, saisie gardée', p, () => !document.querySelector('#create-err').hidden && document.querySelector('#create').elements.name.value === 'Atelier du lundi');
  await p.fill(f + '[name=code]', 'insuffle'); await Promise.all([p.waitForURL(/\/r\//), p.click(f + '[type=submit]')]); b.check('bon code : la salle s\'ouvre', true);
  await p.fill('.lobby input[type=text]', 'Alice'); await p.click('.lobby button[type=submit]'); await b.until('la personne qui crée anime, dans le bon plan', p, () => !!INSUFFLE.app && INSUFFLE.app.S.me.isAdmin && INSUFFLE.app.S.room.environment === 'fishbowl', null, 15000);
  const link = p.url(), code = await p.evaluate(() => INSUFFLE.app.S.room.inviteCode || INSUFFLE.app.S.room.code || '');

  await p.goto(b.url + '/'); await b.until('la salle est retrouvée à l\'accueil', p, () => !document.querySelector('#rooms').hidden && /Atelier du lundi/.test(document.querySelector('#rooms-list').textContent));
  await p.close();
  const j = await b.open('/', { pseudo: 'Invité', context: { viewport: { width: 390, height: 780 } } });
  b.check('au téléphone, rien ne déborde', await j.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await j.fill('#code-hero', 'ZZZZZZ'); await j.press('#code-hero', 'Enter'); await b.until('code inconnu : on le dit', j, () => !document.querySelector('.go .err').hidden);
  await j.fill('#code-hero', code || link); await Promise.all([j.waitForURL(/\/r\//), j.press('#code-hero', 'Enter')]); b.check('le code d\'invitation mène à la salle', j.url() === link, [code, j.url()]);

  const n = await b.open('/', { pseudo: 'Sans 3D', init: () => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t) { return /webgl/.test(t) ? null : g.apply(this, arguments); }; } });
  await b.until('sans 3D : une image, et la page marche', n, () => { const i = document.querySelector('#scene .fallback'); return getComputedStyle(i).display !== 'none' && i.naturalWidth > 0; });
});
