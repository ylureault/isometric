// Le tableau à pleines mains : images, PDF, et plusieurs éléments d'un coup.
const { run } = require('./lib');
const open = (p) => p.evaluate(() => { const { S, bus } = INSUFFLE.app; bus.emit('open-board', [...S.furniture.values()].find((f) => INSUFFLE.Environments.furnitureTypes[f.type].isPostItBoard)); });
const data = (p) => p.evaluate(() => { const { S, hud } = INSUFFLE.app, b = S.boards.get(hud.board.id); return JSON.parse(JSON.stringify({ postits: b.postits, images: b.images, strokes: b.strokes, texts: b.texts, picked: hud.board.picked })); });
const at = (p, id) => p.evaluate((q) => { const { S, hud } = INSUFFLE.app, bd = hud.board, b = S.boards.get(bd.id), it = [...b.postits, ...b.images].find((o) => o.id === q || o.text === q), r = bd.cv.getBoundingClientRect(), v = bd.view; return { x: r.left + v.x + (it.x + it.w / 2) * v.s, y: r.top + v.y + (it.y + it.h / 2) * v.s, r: r.left + v.x + (it.x + it.w) * v.s, b: r.top + v.y + (it.y + it.h) * v.s }; }, id);
const drag = async (p, x0, y0, x1, y1) => { await p.mouse.move(x0, y0); await p.mouse.down(); await p.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, { steps: 4 }); await p.mouse.move(x1, y1, { steps: 4 }); await p.mouse.up(); await p.waitForTimeout(350); };
const shot = (p, n) => (process.env.SHOTS ? p.screenshot({ path: process.env.SHOTS + '/' + n + '.png' }) : null);

// Un vrai PDF, écrit à la main : n pages, un texte par page.
function pdf(n) {
  const o = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${n} /Kids [${Array.from({ length: n }, (_, i) => 4 + i * 2 + ' 0 R').join(' ')}] >>`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'];
  for (let i = 0; i < n; i++) { const s = `0.12 0.23 0.55 rg 0 700 595 142 re f BT /F1 60 Tf 60 420 Td (Page ${i + 1}) Tj ET`; o.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`, `<< /Length ${s.length} >>\nstream\n${s}\nendstream`); }
  let out = '%PDF-1.4\n'; const pos = o.map((b, i) => { const p = out.length; out += `${i + 1} 0 obj\n${b}\nendobj\n`; return p; }), x = out.length;
  return Buffer.from(out + `xref\n0 ${o.length + 1}\n0000000000 65535 f \n${pos.map((p) => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${o.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`, 'latin1');
}
// Une image fabriquée dans la page, déposée ou collée comme le ferait une personne.
const give = (p, how, w, h, type) => p.evaluate(async ([a, W, H, t]) => {
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), l = g.createLinearGradient(0, 0, W, H); l.addColorStop(0, '#2f9e8f'); l.addColorStop(1, '#ffde59'); g.fillStyle = l; g.fillRect(0, 0, W, H); g.fillStyle = '#14224a'; g.font = '700 ' + H / 5 + 'px sans-serif'; g.fillText('Photo', W * 0.1, H * 0.6);
  const f = new File([await new Promise((ok) => c.toBlob(ok, t))], 'photo.' + t.split('/')[1], { type: t }), d = new DataTransfer(); d.items.add(f); const b = document.querySelector('.board'), r = b.getBoundingClientRect(), at = { clientX: r.left + 420, clientY: r.top + 330 };
  if (a === 'drop') for (const e of ['dragenter', 'dragover', 'drop']) b.querySelector('.board-stage').dispatchEvent(new DragEvent(e, Object.assign({ bubbles: true, cancelable: true, dataTransfer: d }, at))); else document.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: d }));
}, [how, w, h, type || 'image/jpeg']);

run('Images et gestes groupés', async (b) => {
  const room = await b.room({ gridSize: 26, environment: 'commun' });
  const [a, c] = await Promise.all([b.join(room, 'Alice', { creator: true, context: { viewport: { width: 1280, height: 800 } } }), b.join(room, 'Bruno', { context: { viewport: { width: 1000, height: 640 } } })]);
  await open(a); await open(c); await a.waitForTimeout(500);

  // Quatre post-it, puis un rectangle autour de trois.
  const names = ['Un', 'Deux', 'Trois', 'Quatre']; for (let i = 0; i < 4; i++) { await a.click('.board-tools [data-t=postit]'); await a.mouse.click(300 + i * 210, 260 + (i % 2) * 40); await a.keyboard.type(names[i]); await a.keyboard.press('Enter'); await a.waitForTimeout(120); }
  await a.keyboard.press('v'); await a.waitForTimeout(100); const p1 = await at(a, 'Un'), p3 = await at(a, 'Trois'); await drag(a, p1.x - 110, p1.y - 110, p3.x, p3.y + 130);
  b.check('un rectangle en choisit trois', (await data(a)).picked.length === 3 && (await a.textContent('.board-sel')).includes('3 éléments'), (await data(a)).picked); await shot(a, 'multi');
  const x0 = Object.fromEntries((await data(c)).postits.map((q) => [q.text, q.x])); await drag(a, p1.x, p1.y, p1.x + 60, p1.y + 180); const moved = Object.fromEntries((await data(c)).postits.map((q) => [q.text, q.x])), k = await a.evaluate(() => INSUFFLE.app.hud.board.view.s);
  b.check('les trois bougent ensemble chez Bruno, le quatrième reste', ['Un', 'Deux', 'Trois'].every((n) => Math.abs(moved[n] - x0[n] - 60 / k) < 1) && moved.Quatre === x0.Quatre, [x0, moved, k]);
  await a.keyboard.press('Control+z'); await a.waitForTimeout(300); b.check('un seul Ctrl+Z ramène les trois', (await data(c)).postits.every((q) => Math.abs(q.x - x0[q.text]) < 0.3));
  await a.keyboard.press('Control+y'); await a.waitForTimeout(200); const p4 = await at(a, 'Quatre'); await a.keyboard.down('Shift'); await a.mouse.click(p4.x, p4.y); await a.keyboard.up('Shift'); b.check('Maj + clic ajoute le quatrième', (await data(a)).picked.length === 4);
  await a.click('.board-sel >> text=Ranger'); await a.waitForTimeout(300); const g = (await data(c)).postits, ys = new Set(g.map((q) => Math.round(q.y))), xs = new Set(g.map((q) => Math.round(q.x))); b.check('« Ranger » les aligne en grille, sans chevauchement', xs.size * ys.size >= 4 && xs.size <= 3 && ys.size <= 2 && g.every((q) => g.every((r) => q === r || Math.abs(q.x - r.x) >= q.w || Math.abs(q.y - r.y) >= q.h)), g.map((q) => [q.x, q.y]));
  await a.click('.board-colors button >> nth=1'); await a.waitForTimeout(250); b.check('une couleur pour tous', new Set((await data(c)).postits.map((q) => q.color)).size === 1);
  await a.keyboard.press('ArrowRight'); await a.waitForTimeout(200); b.check('les flèches déplacent aussi', Math.abs((await data(c)).postits.find((q) => q.text === 'Un').x - g.find((q) => q.text === 'Un').x - 8) < 0.3);

  // Voter, supprimer, annuler : les votes reviennent.
  await a.keyboard.press('Escape'); const u = await at(a, 'Un'); await a.mouse.click(u.x, u.y); await a.click('.board-sel .vote'); await a.waitForTimeout(250); await a.keyboard.press('Control+a'); await a.keyboard.press('Delete'); await a.waitForTimeout(300);
  b.check('tout sélectionner, supprimer', !(await data(c)).postits.length); await a.keyboard.press('Control+z'); await a.waitForTimeout(400); const back = (await data(c)).postits; b.check('annuler rend tout, votes compris', back.length === 4 && back.find((q) => q.text === 'Un').votes === 1 && (await data(a)).postits.find((q) => q.text === 'Un').votes === 1, back.map((q) => [q.text, q.votes]));
  await a.keyboard.press('Control+a'); await a.keyboard.press('Control+d'); await a.waitForTimeout(300); b.check('dupliquer d\'un coup, sans copier les votes', (await data(c)).postits.length === 8 && (await data(c)).postits.reduce((s, q) => s + q.votes, 0) === 1); await a.keyboard.press('Control+z'); await a.waitForTimeout(250);

  // Une photo lourde déposée : réduite, envoyée, vue par tous.
  await give(a, 'drop', 3200, 2400); await b.until('une photo déposée arrive chez Bruno', c, () => { const { S, hud } = INSUFFLE.app; return S.boards.get(hud.board.id).images.length === 1; }, null, 15000);
  const im = (await data(c)).images[0], size = await c.evaluate(async ([id, f]) => { const r = await fetch('/images/' + id + '/' + f), z = await r.blob(), m = await createImageBitmap(z); return { ok: r.ok, kb: Math.round(z.size / 1024), w: m.width, h: m.height }; }, [room.roomId, im.file]); b.check('réduite avant l\'envoi, proportions gardées', size.ok && size.w <= 1800 && size.kb < 930 && Math.abs(im.w / im.h - 4 / 3) < 0.02, [size, im]);
  await c.waitForTimeout(500); b.check('et vraiment dessinée', await c.evaluate(() => { const { S, hud } = INSUFFLE.app, bd = hud.board, i = S.boards.get(bd.id).images[0], v = bd.view, k = bd.k, p = bd.ctx.getImageData((v.x + (i.x + i.w * 0.95) * v.s) * k, (v.y + (i.y + i.h * 0.95) * v.s) * k, 1, 1).data; return p[0] > 200 && p[2] < 140; }));
  const q = await at(a, im.id); await drag(a, q.r, q.b, q.r + 60, q.b + 45); const big = (await data(c)).images[0]; b.check('le coin l\'agrandit sans la déformer', big.w > im.w + 30 && Math.abs(big.w / big.h - im.w / im.h) < 0.02, [im, big]);
  await a.click('.board-sel >> text=Fixer au fond'); await a.waitForTimeout(250); const lk = await at(a, im.id), was = (await data(a)).images[0].x; await drag(a, lk.r - 14, lk.b - 14, lk.r + 60, lk.b + 30); b.check('fixée, elle ne bouge plus', (await data(a)).images[0].x === was && (await data(c)).images[0].locked === true);
  await a.mouse.click(lk.r - 14, lk.b - 14); await a.waitForTimeout(150); b.check('un clic propose de la libérer', (await a.textContent('.board-sel')).includes('Libérer')); await a.click('.board-sel >> text=Libérer'); await a.waitForTimeout(200); await shot(a, 'photo');
  await give(c, 'paste', 500, 300, 'image/png'); await b.until('une capture collée au clavier par Bruno', a, () => { const { S, hud } = INSUFFLE.app; return S.boards.get(hud.board.id).images.length === 2; }, null, 10000);

  // Un PDF.
  const input = '.board-stage input[type=file]'; await a.setInputFiles(input, { name: 'support.pdf', mimeType: 'application/pdf', buffer: pdf(3) }); await b.until('un PDF de trois pages devient trois images', c, () => { const { S, hud } = INSUFFLE.app; return S.boards.get(hud.board.id).images.length === 5; }, null, 25000); await a.waitForTimeout(900); await shot(a, 'pdf');
  b.check('les pages sont choisies et côte à côte', (await data(a)).picked.length === 3); await a.keyboard.press('Control+z'); await a.waitForTimeout(400); b.check('un seul « annuler » retire le PDF', (await data(c)).images.length === 2);
  await a.setInputFiles(input, { name: 'long.pdf', mimeType: 'application/pdf', buffer: pdf(30) }); await a.waitForSelector('dialog input'); await a.fill('dialog input', '2, 5-6'); await a.click('dialog >> text=Coller'); await b.until('d\'un long PDF, on choisit ses pages', c, () => { const { S, hud } = INSUFFLE.app; return S.boards.get(hud.board.id).images.length === 5; }, null, 25000);
  await a.setInputFiles(input, { name: 'notes.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from('PK') }); await b.until('un Word : on explique quoi faire', a, () => /PDF/.test([...document.querySelectorAll('.toast')].map((t) => t.textContent).join()));
  await a.setInputFiles(input, { name: 'faux.pdf', mimeType: 'application/pdf', buffer: Buffer.from('rien') }); await b.until('un PDF abîmé ne casse rien', a, () => /ne s'ouvre pas/.test([...document.querySelectorAll('.toast')].map((t) => t.textContent).join()));

  // La miniature dans la salle, l'export, et le redémarrage.
  const [dl] = await Promise.all([a.waitForEvent('download'), a.click('[title="Télécharger en image"]')]); b.check('l\'export en image part', /\.png$/.test(dl.suggestedFilename()));
  await a.waitForTimeout(400); const n = (await data(a)).images.length; await b.stopServer(); await b.start(); const d = await b.join(room, 'Chloé', { context: { viewport: { width: 1000, height: 640 } } }); await open(d); await d.waitForTimeout(900); const last = await data(d);
  b.check('après un redémarrage, images et post-it sont là', last.images.length === n && last.postits.length === 4, [n, last.images.length, last.postits.length]);
  b.check('et les fichiers s\'ouvrent toujours', await d.evaluate(async (id) => { const { S, hud } = INSUFFLE.app; for (const i of S.boards.get(hud.board.id).images) if (!(await fetch('/images/' + id + '/' + i.file)).ok) return false; return true; }, room.roomId)); await shot(d, 'retour');
});
