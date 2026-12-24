// La voix dans l'espace : à gauche de l'écran, on l'entend à gauche.
const { run, put } = require('./lib');
const sound = (n) => { const { S, rtc } = INSUFFLE.app, p = [...S.people.values()].find((q) => q.pseudo === n); const d = rtc.debug().find((x) => x.id === p.id); return !!d && d.pc === 'connected' && d.volume > 0.05 && rtc.level(p.id) > 0.004 ? true : [d, rtc.level(p.id)]; };

run('Voix dans l\'espace', async (b) => {
  const room = await b.room({ gridSize: 20 }), small = { context: { viewport: { width: 640, height: 420 } } };
  const [a, c] = await Promise.all([b.join(room, 'Alice', { creator: true }), b.join(room, 'Bruno', small)]);
  await put(a, 10, 10); await put(c, 11, 10); await b.until('sans réglage, le navigateur de test garde le son simple', a, sound, 'Bruno', 12000);
  await put(a, 10, 10); await a.evaluate(() => { const { S, bus } = INSUFFLE.app; S.settings.spatial = true; bus.emit('settings', S.settings); });
  const side = async (k) => { const at = await a.evaluate((q) => { const h = INSUFFLE.app.game.world.heading(q, 0); return [10 + h.dx * 1.1, 10 + h.dy * 1.1]; }, k); await put(c, ...at); await a.waitForTimeout(500); };
  const ears = () => a.evaluate(async () => { const { S, rtc } = INSUFFLE.app, p = [...S.people.values()].find((q) => q.pseudo === 'Bruno'), n = rtc.nodes(p.id); if (!n) return null; const sp = n.ctx.createChannelSplitter(2), l = [0, 1].map((i) => { const q = n.ctx.createAnalyser(); q.fftSize = 2048; sp.connect(q, i); return q; }), max = [0, 0], buf = new Float32Array(2048); n.pan.connect(sp); for (let t = 0; t < 45; t++) { l.forEach((q, i) => { q.getFloatTimeDomainData(buf); max[i] = Math.max(max[i], ...buf.map(Math.abs)); }); await new Promise((r) => setTimeout(r, 40)); } n.pan.disconnect(sp); const g = rtc.debug().find((x) => x.id === p.id); return { l: max[0], r: max[1], pan: g.pan, volume: g.volume }; });
  await side(-1); const left = await ears(); b.check('Bruno est à gauche, sa voix sort surtout à gauche', left && left.pan < -0.6 && left.l > 0.01 && left.l > left.r * 2 && left.r > 0, left);
  await side(1); const right = await ears(); b.check('il passe à droite, sa voix aussi', right && right.pan > 0.6 && right.r > right.l * 2, right);
  await put(c, 3, 17); await a.waitForTimeout(600); const far = await ears(); b.check('il s\'éloigne : plus un son, même par ce chemin', far && far.volume === 0 && far.l < 0.004 && far.r < 0.004, far);
  await side(1); await a.evaluate(() => { const { S, bus } = INSUFFLE.app; S.settings.spatial = false; bus.emit('settings', S.settings); }); await b.until('réglage coupé, on l\'entend comme avant', a, sound, 'Bruno', 8000); b.check('par le chemin simple', await a.evaluate(() => INSUFFLE.app.rtc.debug().every((d) => !d.spatial)));
});
