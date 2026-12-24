// Le lien d'animation : reprendre la main sur sa salle depuis n'importe quel ordinateur.
const { run } = require('./lib');
run('Lien d\'animation', async (b) => {
  const room = await b.room({}), wide = { viewport: { width: 1200, height: 800 } }, shot = (p, n) => (process.env.SHOTS ? p.screenshot({ path: process.env.SHOTS + '/' + n + '.png' }) : null);
  const [a, c] = await Promise.all([b.join(room, 'Alice', { creator: true, context: wide }), b.join(room, 'Bruno', { context: { viewport: { width: 520, height: 420 } } })]);
  await a.click('[data-k=animate]'); await a.click('.panel-switch >> text=La salle'); await a.click('.tab-room >> text=Voir le lien'); const link = await a.inputValue('dialog [aria-label="Lien d\'animation"]'); b.check('le lien d\'animation existe, clé après le #', /\/r\/[^#]+#animateur=[0-9a-f]{16,}$/.test(link)); await shot(a, 'seance-lien'); await a.keyboard.press('Escape');
  const denied = await c.evaluate(() => INSUFFLE.app.ask('host-link')); b.check('il n\'est donné qu\'à la personne qui tient la salle', denied.error === 'not_creator', denied);
  await a.evaluate(() => INSUFFLE.app.ask('update-room', { locked: true, password: 'secret12' }));
  const other = await b.open(link, { pseudo: 'Alice ailleurs', context: wide }); await other.waitForSelector('.lobby'); b.check('le hall l\'annonce, et la clé a quitté la barre d\'adresse', /animer/i.test(await other.textContent('.lobby')) && !/animateur/.test(other.url())); await shot(other, 'seance-hall');
  await other.fill('.lobby input[type=text]', 'Alice ailleurs'); await other.click('.lobby button[type=submit]'); await other.waitForFunction(() => window.INSUFFLE && window.INSUFFLE.app); b.check('un autre ordinateur, salle verrouillée et protégée : on reprend la main', await other.evaluate(() => INSUFFLE.app.S.me.isAdmin));
  await a.evaluate(() => INSUFFLE.app.ask('renew-host-link')); const late = await b.open(link, { pseudo: 'Curieux' }); await late.waitForSelector('.lobby'); await late.fill('.lobby input[type=text]', 'Curieux'); await late.click('.lobby button[type=submit]'); await late.waitForTimeout(1200);
  b.check('l\'ancien lien ne marche plus', !(await late.evaluate(() => !!(window.INSUFFLE.app && INSUFFLE.app.S.me.isAdmin)))); await late.close();
});
