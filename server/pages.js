// Pages HTML et fichiers statiques.
//
// Les pages ne sont jamais mises en cache ; elles pointent vers /v/<empreinte>/…
// L'empreinte change dès qu'un fichier du client change : après une mise en
// ligne, personne ne se retrouve avec un mélange d'ancien et de nouveau code.

const crypto = require('crypto');
const express = require('express');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const CLIENT = path.join(ROOT, 'client');
const SHARED = path.join(ROOT, 'shared');

function fingerprint(dirs) {
  const hash = crypto.createHash('sha1');
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const file = path.join(dir, e.name);
      if (e.isDirectory()) walk(file); else hash.update(path.relative(ROOT, file)).update(fs.readFileSync(file));
    }
  };
  dirs.forEach(walk);
  return hash.digest('hex').slice(0, 10);
}

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

module.exports = function mountPages(app, roomManager) {
  const dev = process.env.NODE_ENV === 'development';
  let build = fingerprint([CLIENT, SHARED]);
  const templates = new Map();

  function render(name, vars) {
    if (dev) { build = fingerprint([CLIENT, SHARED]); templates.clear(); }
    if (!templates.has(name)) templates.set(name, fs.readFileSync(path.join(CLIENT, name), 'utf8'));
    return templates.get(name).replace(/\{\{(\w+)\}\}/g, (_, k) => (k === 'BASE' ? '/v/' + build : esc(vars[k])));
  }

  const send = (res, html, status) => res.status(status || 200).set('Cache-Control', 'no-cache, must-revalidate').type('html').send(html);
  const origin = (req) => (process.env.PUBLIC_URL || `${req.get('x-forwarded-proto') || req.protocol}://${req.get('host')}`).split(',')[0].replace(/\/$/, '');

  const home = (req, res) => send(res, render('index.html', { ORIGIN: origin(req) }));

  // Le lien partagé affiche le nom de la salle dans l'aperçu (WhatsApp, Slack, mail).
  const room = (req, res) => {
    const id = req.params.id || (typeof req.query.room === 'string' ? req.query.room : '');
    const info = id && id.length <= 64 ? roomManager.getRoomInfo(id) : null;
    send(res, render('room.html', {
      ORIGIN: origin(req),
      PAGE_URL: origin(req) + (id ? '/r/' + encodeURIComponent(id) : '/client/room.html'),
      TITLE: info ? info.name : 'Salle',
      OG_TITLE: info ? `Rejoignez « ${info.name} »` : 'Rejoignez la salle',
    }));
  };

  app.get(['/', '/index.html', '/client', '/client/', '/client/index.html'], home);
  app.get('/client/room.html', room);
  app.get('/r/:id', room);

  const forever = { immutable: true, maxAge: '365d', index: false };
  const revalidate = { index: false, setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') };
  app.use('/v/:build/client', express.static(CLIENT, dev ? revalidate : forever));
  app.use('/v/:build/shared', express.static(SHARED, dev ? revalidate : forever));
  app.use('/client', express.static(CLIENT, revalidate));
  app.use('/shared', express.static(SHARED, revalidate));
  app.get('/favicon.ico', (req, res) => res.redirect(301, '/client/img/icon.svg'));

  return { build: () => build, render, send, origin };
};
