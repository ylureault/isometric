// Au téléphone : du lien reçu jusqu'à la conversation, au doigt, et quand ça se passe mal.
const { devices } = require('playwright');
const { run, sleep } = require('./lib');
const of = (name, more) => { const { defaultBrowserType, ...d } = devices[name]; return Object.assign(d, more); }; // eslint-disable-line no-unused-vars
// Ce que les téléphones n'ont pas (montrer son écran) et ce que Chromium sans écran n'accorde pas (rester allumé).
const REAL = () => { try { delete MediaDevices.prototype.getDisplayMedia; } catch (e) { /* page non sûre */ } window.__veille = 0; Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => { window.__veille++; return { released: false }; } } }); };
const REFUSED = () => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('non', 'NotAllowedError'); }; };
const NONE = () => { Object.defineProperty(Navigator.prototype, 'mediaDevices', { value: undefined, configurable: true }); };
const box = (page, sel) => page.evaluate((q) => [...document.querySelectorAll(q)].filter((e) => e.offsetParent).map((e) => { const r = e.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { k: e.dataset.k || '', w: Math.round(r.width), h: Math.round(r.height), whole: r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5, free: !!t && (t === e || e.contains(t)) }; }), sel);
const fine = (l) => l.length > 0 && l.every((e) => e.whole && e.free);
const ENTER = '.lobby button[type=submit]', enter = async (p, name) => { await p.tap('.lobby input[type=text]'); await p.keyboard.type(name); await p.tap(ENTER); await p.waitForFunction(() => window.INSUFFLE && window.INSUFFLE.app); await p.evaluate(() => { INSUFFLE.app.game.world.ratio = 0.3; }); };
const shot = (p, n) => (process.env.SHOTS ? p.screenshot({ path: process.env.SHOTS + '/mobile-' + n + '.png' }) : null);

run('Au téléphone', async (b) => {
  const room = await b.room({}), alice = await b.join(room, 'Alice', { creator: true, context: { viewport: { width: 420, height: 320 } } });

  const journey = async (label, device, name) => {
    const p = await b.open(room.url, { pseudo: name, context: of(device), init: REAL }); await p.waitForSelector('.lobby .av.on');
    const e = await box(p, ENTER); b.check(label + ' : le bouton d\'entrée est entier et libre', fine(e), e); await shot(p, name + '-hall');
    await enter(p, name); await sleep(500); const d = await box(p, '#dock .act'); b.check(label + ' : toute la barre tient à l\'écran, assez grande pour le doigt', fine(d) && d.every((q) => q.w >= 32 && q.h >= 44) && ['mic', 'cam', 'chat', 'people', 'more'].every((k) => d.some((q) => q.k === k)) && !d.some((q) => q.k === 'screen'), d);
    await shot(p, name + '-salle'); await p.evaluate(() => { const { S, game } = INSUFFLE.app, a = [...S.people.values()].find((q) => q.pseudo === 'Alice'), q = game.world.space.nearestFree(a.x + 0.9, a.y); S.me.x = q.x; S.me.y = q.y; game.path = null; });
    await b.until(label + ' : on entend et on est entendu', p, async () => { const { rtc, S } = INSUFFLE.app, a = [...S.people.values()].find((q) => q.pseudo === 'Alice'), s = await rtc.stats(a.id), l = rtc.debug().find((q) => q.id === a.id); return !!(l && l.pc === 'connected' && l.sending.includes('mic') && s && Object.values(s).some((q) => q.bytes > 2000)); }, null, 15000);
    const at = () => p.evaluate(() => [INSUFFLE.app.S.me.x, INSUFFLE.app.S.me.y]), from = await at(), v = p.viewportSize(); await p.touchscreen.tap(v.width * 0.3, v.height * 0.68); await b.until(label + ' : toucher le sol fait marcher', p, ([x, y]) => Math.hypot(INSUFFLE.app.S.me.x - x, INSUFFLE.app.S.me.y - y) > 0.7, from, 8000);
    await p.tap('#dock [data-k=chat]'); const f = p.locator('.panel input, .panel textarea').last(); await f.tap(); await p.keyboard.type('Bonjour de ' + name); await p.keyboard.press('Enter'); await b.until(label + ' : son message arrive', alice, (n) => INSUFFLE.app.S.chat.some((m) => m.text === 'Bonjour de ' + n), name);
    return p;
  };
  const [ip, an] = await Promise.all([journey('iPhone', 'iPhone SE', 'Inès'), journey('Android', 'Pixel 7', 'Paul')]);

  b.check('l\'écran reste allumé pendant la séance', await ip.evaluate(() => window.__veille > 0));
  // On change d'application : le téléphone reprend le micro et coupe le réseau. Au retour, tout repart.
  await ip.evaluate(() => { Object.defineProperty(document, 'visibilityState', { get: () => window.__cache ? 'hidden' : 'visible' }); window.__cache = true; document.dispatchEvent(new Event('visibilitychange')); INSUFFLE.app.media.mic.stop(); });
  await ip.context().setOffline(true); await sleep(1200); await ip.context().setOffline(false); await ip.evaluate(() => { window.__cache = false; document.dispatchEvent(new Event('visibilitychange')); });
  await b.until('au retour dans la page : le micro est rouvert', ip, () => INSUFFLE.app.media.mic && INSUFFLE.app.media.mic.readyState === 'live' && INSUFFLE.app.media.mic.enabled);
  await b.until('au retour dans la page : la liaison aussi', ip, () => INSUFFLE.app.S.online && [...INSUFFLE.app.S.people.values()].some((q) => q.pseudo === 'Alice' && !q.away), null, 12000);
  await an.tap('.panel [aria-label="Fermer"]'); await an.tap('#dock [data-k=more]'); await an.waitForTimeout(200); await shot(an, 'plus'); const q = await box(an, '.menu .mi'); b.check('le menu « Plus » tient à l\'écran et permet de quitter', fine(q) && /Quitter la salle/.test(await an.textContent('.menu')) && !/clavier/.test(await an.textContent('.menu')), q);
  await an.tap('.menu >> text=Quitter la salle'); await an.waitForSelector('dialog'); await an.tap('dialog .primary'); await b.until('quitter ramène à l\'accueil', an, () => location.pathname === '/');
  await Promise.all([ip.close(), an.close()]);

  const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/AP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0 Mobile Safari/537.36 LinkedInApp', IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [LinkedInApp]';
  await Promise.all([
    (async () => { const p = await b.open(room.url, { pseudo: 'refus', context: of('iPhone SE'), init: REFUSED }); await p.waitForSelector('.note.warn'); const e = await box(p, ENTER); b.check('micro refusé : on explique où aller sur un iPhone, et l\'entrée reste sous le pouce', /Réglages du site web/.test(await p.textContent('.note')) && fine(e), [await p.textContent('.note'), e]); await shot(p, 'refus'); await enter(p, 'Refus'); b.check('micro refusé : on entre quand même', await p.evaluate(() => INSUFFLE.app.S.online && INSUFFLE.app.S.me.muted)); await p.close(); })(),
    (async () => { const p = await b.open(room.url, { pseudo: 'linkedin', context: of('Pixel 7', { userAgent: ANDROID }), init: NONE }); await p.waitForSelector('.out-app a'); const h = await p.getAttribute('.out-app a', 'href'); b.check('dans l\'application LinkedIn, sur Android : un bouton ouvre Chrome', h.startsWith('intent://') && h.includes(room.url) && h.includes('com.android.chrome') && fine(await box(p, '.out-app a')), h); await shot(p, 'linkedin'); await p.close(); })(),
    (async () => { const p = await b.open(room.url, { pseudo: 'linkedin', context: of('iPhone 13', { userAgent: IPHONE }), init: NONE }); await p.waitForSelector('.out-app button'); b.check('dans l\'application LinkedIn, sur iPhone : on copie le lien pour Safari', /Safari/.test(await p.textContent('.note')) && fine(await box(p, '.out-app button'))); await p.close(); })(),
  ]);

  const [old, gl] = await Promise.all([b.open(room.url, { pseudo: 'panne', context: of('iPhone 13') }), b.join(room, 'Mémoire', { quality: 'high', context: of('iPhone SE', { deviceScaleFactor: 1 }) })]);
  b.check('la page n\'a plus besoin d\'une fonction absente des iPhone d\'avant iOS 16.4', await old.evaluate(async () => !document.querySelector('script[type=importmap]') && !/from ?['"][a-z]/.test(await (await fetch([...document.scripts].find((s) => s.type === 'module').src.replace('main.js', 'world/world.js'))).text())));
  await old.route('**/app/main.js', (r) => r.abort()); const seen = b.errors.length; await old.reload(); await b.until('si la salle ne se charge pas, on le dit au lieu de tourner sans fin', old, () => /ne s'est pas chargée/.test(document.getElementById('splash').textContent) && !!document.querySelector('#splash button')); b.errors.length = seen; await old.close();
  // Le téléphone vide la carte graphique, puis la rend : la salle retrouve ses couleurs.
  const mean = () => gl.evaluate(() => { const w = INSUFFLE.app.game.world, c = document.createElement('canvas'); c.width = c.height = 40; w.render(0.016, null); const g = c.getContext('2d'); g.drawImage(w.canvas, 0, 0, 40, 40); const d = g.getImageData(0, 0, 40, 40).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return s / 4800; });
  const before = await mean(); await gl.evaluate(() => { window.__x = INSUFFLE.app.game.world.renderer.getContext().getExtension('WEBGL_lose_context'); window.__x.loseContext(); }); await sleep(400); await gl.evaluate(() => window.__x.restoreContext()); await sleep(900); const after = await mean();
  b.check('mémoire vidée par le téléphone : la salle retrouve ses couleurs', before > 40 && Math.abs(before - after) < 9, [before, after]); await gl.close();
});
