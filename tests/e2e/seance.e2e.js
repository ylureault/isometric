// Tenir une séance : la consigne, le déroulé, les décisions,
// et des votes qui restent quand tout le monde est parti.
const { run } = require('./lib');
run('Tenir une séance', async (b) => {
  const room = await b.room({}), sm = { context: { viewport: { width: 520, height: 420 } } }, wide = { viewport: { width: 1200, height: 800 } };
  const [a, c] = await Promise.all([b.join(room, 'Alice', { creator: true, context: wide }), b.join(room, 'Bruno', sm)]), shot = (p, n) => (process.env.SHOTS ? p.screenshot({ path: process.env.SHOTS + '/' + n + '.png' }) : null);
  await a.click('[data-k=animate]'); await a.click('.panel-switch >> text=/séance/i');

  // La consigne
  await a.click('.tab-session >> text=Afficher une consigne'); await a.fill('dialog textarea', 'Trois idées chacun, en silence.'); await a.click('dialog >> text=Afficher à tous');
  await b.until('la consigne s\'affiche chez tout le monde', c, () => /Trois idées chacun/.test((document.querySelector('.brief:not([hidden]) p') || {}).textContent)); b.check('seule la personne qui anime peut la changer', await c.locator('.brief .brief-tools button').count() === 0 && await a.locator('.brief .brief-tools button').count() > 0);
  await c.click('.brief [aria-label=Réduire]'); b.check('on peut la réduire', !(await c.isVisible('.brief p')));
  const d = await b.join(room, 'Dalia', sm); await b.until('qui arrive plus tard la voit aussi', d, () => /Trois idées chacun/.test((document.querySelector('.brief:not([hidden]) p') || {}).textContent));

  // Le déroulé
  await a.click('.tab-session >> text=Préparer le déroulé'); await a.click('dialog >> text=Rétrospective'); b.check('un modèle remplit les étapes', await a.locator('.step-edit').count() === 6);
  await a.fill('.step-edit >> nth=0 >> input >> nth=0', 'Comment ça va ?'); await a.fill('.step-edit >> nth=0 >> .mins', '0,5'); await a.focus('.step-edit >> nth=2 >> .grip'); await a.keyboard.press('ArrowUp');
  b.check('les étapes se déplacent', await a.inputValue('.step-edit >> nth=1 >> input >> nth=0') === 'Ce qui a coincé'); await shot(a, 'seance-deroule');
  await a.locator('.step-edit >> nth=5 >> [aria-label="Retirer l\'étape"]').click(); await a.click('dialog footer >> text=Terminé'); await a.waitForTimeout(300); await a.click('.tab-session >> text=Commencer');
  await b.until('lancer une étape : titre et consigne chez tous', c, () => { const t = document.querySelector('.brief').textContent; return /Étape 1 sur 5 · Comment ça va/.test(t) && /quel état/.test(t) || t; });
  b.check('et le minuteur part tout seul', await c.locator('.timer').count() === 1); await shot(a, 'seance-etape');

  // Décisions et votes
  await a.fill('.tab-session form input', 'On garde le format du mardi'); await a.keyboard.press('Enter'); await b.until('une décision notée passe sous les yeux de tous', c, () => /On garde le format du mardi/.test(document.querySelector('.toasts').textContent));
  const vote = await a.evaluate(() => INSUFFLE.app.ask('create-vote', { question: 'On continue ?', options: ['Oui', 'Non'], duration: 60 })); b.check('vote lancé', vote && !vote.error, vote);
  await c.click('.vote >> text=Oui'); await d.click('.vote >> text=Oui'); await a.waitForTimeout(300); await a.click('.vote >> text=Terminer');
  await b.until('le résultat est gardé dans la séance', a, () => { const r = document.querySelector('.tab-session .result'); return !!r && /On continue/.test(r.textContent) && /2 voix/.test(r.textContent); });
  await a.locator('.tab-session .results').scrollIntoViewIfNeeded(); await shot(a, 'seance-resultats');

  // La fin de l'étape : trente secondes, pendant lesquelles on a décidé et voté
  await b.until('à la fin du temps, on propose la suite à la personne qui anime', a, () => /Étape suivante/.test(document.querySelector('.toasts').textContent), null, 32000); b.check('mais pas aux autres', !/Étape suivante/.test(await c.textContent('.toasts')));
  await a.click('.toasts >> text=Étape suivante'); await b.until('l\'étape suivante remplace la première', c, () => /Étape 2 sur 5 · Ce qui a coincé/.test(document.querySelector('.brief').textContent));

  // Tout le monde part, le serveur redémarre
  for (const p of [a, c, d]) await p.close(); await b.stopServer(); await b.start(); const back = await b.join(room, 'Alice', { creator: true, context: wide }).catch((e) => ({ e })); if (back.e) return b.check('revenir après un redémarrage', false, back.e.message);
  const kept = await back.evaluate(() => { const { S } = INSUFFLE.app; return { votes: S.voteLog.map((v) => [v.question, v.options[0].votes]), dec: S.decisions.map((q) => q.text), steps: S.agenda.steps.length, now: S.agenda.now && S.agenda.now.title }; });
  b.check('après un redémarrage : votes, décisions et déroulé sont là', kept.votes.length === 1 && kept.votes[0][1] === 2 && kept.dec[0] === 'On garde le format du mardi' && kept.steps === 5, kept);
});
