// Une salle affichée dans la page d'un autre site : on arrive avec son prénom, on parle, on quitte proprement.
const http = require('http');
const { run } = require('./lib');
const site = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(site.html || ''); }).listen(0, async () => {
  const address = 'http://127.0.0.1:' + site.address().port; process.env.EMBED_ORIGINS = address;
  await run('Dans un autre site', async (b) => {
    const room = await b.room({}); site.html = `<body style="margin:0"><iframe src="${b.url}${room.url}#nom=Marie%20Dupont" allow="microphone; camera; fullscreen; autoplay; clipboard-write" style="width:900px;height:600px;border:0"></iframe>`;
    // Le navigateur ignore la mise au point automatique dans un cadre et le note : ce n'est pas une panne.
    const quiet = () => { b.errors = b.errors.filter((e) => !/Blocked autofocusing/.test(e)); };
    const p = await b.open(address, { pseudo: 'Marie' }), wait = async (f) => { for (let i = 0; i < 80; i++) { const x = p.frames().find((q) => q !== p.mainFrame()); if (x && await x.evaluate(f).catch(() => false)) return x; await p.waitForTimeout(100); } throw new Error('le cadre reste vide'); };
    const f = await wait(() => !!document.querySelector('.lobby input[type=text]')); b.check('la salle s\'affiche, le prénom est déjà là', await f.inputValue('.lobby input[type=text]') === 'Marie Dupont');
    b.check('pas de lien vers l\'accueil : il ne s\'affiche pas ici', !(await f.isVisible('.lobby a[href="/"]')));
    await f.click('.lobby button[type=submit]'); await wait(() => window.INSUFFLE && !!INSUFFLE.app); b.check('on entre avec son micro', await f.evaluate(() => !!INSUFFLE.app.media.mic && INSUFFLE.app.S.online));
    await f.click('#dock [data-k=leave]'); await f.click('dialog .primary'); await p.waitForTimeout(700); const g = await wait(() => !!document.querySelector('dialog .primary')); b.check('quitter reste dans le cadre et le dit', /Vous avez quitté la salle/.test(await g.textContent('dialog')) && !(await g.locator('dialog a[href="/"]').count()) && !(await g.evaluate(() => INSUFFLE.app.media.mic)), await g.textContent('dialog'));
    await g.click('dialog .primary'); await p.waitForTimeout(500); const h = await wait(() => !!document.querySelector('.lobby input[type=text]')); b.check('« Revenir » ramène dans le hall, prénom gardé', await h.inputValue('.lobby input[type=text]') === 'Marie Dupont'); quiet();
  });
});
