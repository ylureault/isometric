// Outils des tests navigateur : un vrai serveur, de vrais Chromium, de vrais
// micros (factices), et des salles jetables.

const { spawn } = require('child_process');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, () => { const { port } = s.address(); s.close(() => ok(port)); }); });

class Bench {
  constructor(name) { this.name = name; this.errors = []; this.results = []; this.pages = []; }
  async start(o) {
    this.data = this.data || fs.mkdtempSync(path.join(os.tmpdir(), 'insuffle-'));
    this.port = this.port || await freePort(); this.url = 'http://localhost:' + this.port;
    this.server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: this.port, DATA_DIR: this.data, NODE_ENV: 'development' }), stdio: ['ignore', 'ignore', 'pipe'] });
    this.server.stderr.on('data', (d) => this.errors.push('serveur : ' + String(d).trim()));
    for (let i = 0; i < 60; i++) { try { if ((await fetch(this.url + '/health')).ok) break; } catch (e) { /* pas encore prêt */ } await sleep(100); }
    if (!this.browser) this.browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required', '--auto-select-desktop-capture-source=Entire screen', '--disable-features=WebRtcHideLocalIpsWithMdns', ...((o && o.args) || [])] });
    return this;
  }
  stopServer() { return new Promise((ok) => { this.server.once('exit', ok); this.server.kill('SIGTERM'); }); }
  async stop() { if (this.browser) await this.browser.close(); if (this.server.exitCode === null) await this.stopServer(); fs.rmSync(this.data, { recursive: true, force: true }); }

  async room(o) {
    const r = await fetch(this.url + '/api/rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(Object.assign({ name: 'Salle de test', environment: 'open-space', gridSize: 16, code: 'insuffle' }, o)) });
    return r.json();
  }
  // Une personne = un navigateur à part (stockage séparé).
  async open(url, o) {
    o = o || {};
    const ctx = await this.browser.newContext(Object.assign({ viewport: { width: 900, height: 600 }, deviceScaleFactor: 1, locale: 'fr-FR', permissions: o.noMic ? [] : ['microphone', 'camera'] }, o.context));
    ctx.on('page', (page) => this.watch(page, o));
    const page = await ctx.newPage();
    await page.addInitScript((s) => { for (const [k, v] of Object.entries(s)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v); }, Object.assign({ insuffle_vu: '1', insuffle_settings: JSON.stringify({ quality: o.quality || 'low' }) }, o.storage));
    if (o.init) await page.addInitScript(o.init);
    await page.goto(url.startsWith('http') ? url : this.url + url);
    return page;
  }
  watch(page, o) {
    this.pages.push(page); page.setDefaultTimeout(20000);
    page.on('pageerror', (e) => this.errors.push((o.pseudo || 'page') + ' : ' + e.message + ' ' + ((e.stack || '').split('\n')[1] || '')));
    page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' && !/GL Driver|40[34] \((Not Found|Forbidden)\)|WebSocket (is already|connection to)/.test(t)) this.errors.push((o.pseudo || 'page') + ' (console) : ' + t.slice(0, 300)); });
  }
  async join(room, pseudo, o) {
    o = Object.assign({ pseudo }, o);
    if (o.creator) o.storage = Object.assign({ ['creatorToken:' + room.roomId]: room.creatorToken }, o.storage);
    const page = await this.open(room.url, o);
    await page.fill('.lobby input[type=text]', pseudo);
    if (o.beforeEnter) await o.beforeEnter(page);
    await page.click('.lobby button[type=submit]');
    await page.waitForFunction(() => window.INSUFFLE && window.INSUFFLE.app);
    // Le rendu se fait ici sans carte graphique : on dessine moins de pixels, tout le reste est identique.
    if (!o.quality) await page.evaluate(() => { INSUFFLE.app.game.world.ratio = 0.3; });
    await page.waitForTimeout(300);
    return page;
  }
  check(label, ok, detail) { this.results.push({ label, ok: !!ok }); console.log((ok ? '  ok   ' : '  RATÉ ') + label + (ok || detail === undefined ? '' : '  → ' + JSON.stringify(detail))); return !!ok; }
  async until(label, page, fn, arg, ms) { let v, t = Date.now(); do { v = await page.evaluate(fn, arg).catch((e) => 'erreur ' + e.message); if (v === true) break; await sleep(120); } while (Date.now() - t < (ms || 6000)); return this.check(label, v === true, v); }
  report() {
    this.check('aucune erreur dans les navigateurs ni sur le serveur', !this.errors.length, [...new Set(this.errors)].slice(0, 8));
    const bad = this.results.filter((r) => !r.ok); console.log(`${this.name} : ${this.results.length - bad.length}/${this.results.length}`); return bad.length;
  }
}
// Place une personne à un endroit précis, comme si elle y avait marché.
const put = (page, x, y) => page.evaluate(([X, Y]) => { const { S, game } = window.INSUFFLE.app; if (S.me.pose === 'sit') S.me.pose = 'stand'; const q = game.world.space.nearestFree(X, Y); S.me.x = q.x; S.me.y = q.y; game.path = null; game.vx = game.vy = 0; return [q.x, q.y]; }, [x, y]);
const run = async (name, fn, o) => { const b = await new Bench(name).start(o); let bad = 1; try { await fn(b); } catch (e) { b.check('le scénario va au bout', false, e.message.split('\n').slice(0, 3).join(' | ')); } bad = b.report(); await b.stop(); process.exit(bad ? 1 : 0); };
module.exports = { Bench, put, run, sleep, ROOT };
