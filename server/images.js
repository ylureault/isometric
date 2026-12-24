// Images collées sur les tableaux : reçues en HTTP, rangées par salle à côté
// des sauvegardes, servies sous un nom impossible à deviner.
//
// Seules de vraies images entrent : le type est lu dans les octets, jamais dans
// ce que dit le navigateur. Le même fichier envoyé deux fois n'est gardé qu'une.

const crypto = require('crypto');
const express = require('express');
const fs = require('fs');
const path = require('path');
const CONSTANTS = require('../shared/constants');

const NAME = /^[0-9a-f]{32}\.(png|jpg|webp|gif)$/;
const TYPES = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };

function sniff(b) {
  if (b.length < 16) return null;
  if (b.readUInt32BE(0) === 0x89504e47) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (/^GIF8[79]a/.test(b.toString('latin1', 0, 6))) return 'gif';
  return null;
}

class Images {
  constructor(root) { this.root = root || null; this.mem = new Map(); } // sans disque (tests) : en mémoire
  _dir(roomId) { return path.join(this.root, 'images', encodeURIComponent(roomId)); }
  has(roomId, name) { return typeof name === 'string' && NAME.test(name) && (this.root ? fs.existsSync(path.join(this._dir(roomId), name)) : (this.mem.get(roomId) || new Map()).has(name)); }
  list(roomId) { // [{ name, size, at }]
    if (!this.root) return [...(this.mem.get(roomId) || new Map())].map(([name, b]) => ({ name, size: b.length, at: b.at }));
    try { return fs.readdirSync(this._dir(roomId)).filter((n) => NAME.test(n)).map((name) => { const s = fs.statSync(path.join(this._dir(roomId), name)); return { name, size: s.size, at: s.mtimeMs }; }); } catch (e) { return []; }
  }
  put(roomId, bytes) {
    const ext = Buffer.isBuffer(bytes) && sniff(bytes);
    if (!ext) return { error: 'not_an_image' };
    // Le nom dépend du contenu et de la salle : il ne dit rien et ne se devine pas.
    const name = crypto.createHmac('sha256', 'insuffle:' + roomId).update(bytes).digest('hex').slice(0, 32) + '.' + ext;
    if (this.has(roomId, name)) { this._touch(roomId, name); return { success: true, file: name }; }
    const all = this.list(roomId);
    if (all.length >= CONSTANTS.MAX_IMAGES_PER_ROOM || all.reduce((s, f) => s + f.size, 0) + bytes.length > CONSTANTS.MAX_IMAGE_BYTES_PER_ROOM) return { error: 'too_many_images' };
    if (!this.root) { if (!this.mem.has(roomId)) this.mem.set(roomId, new Map()); this.mem.get(roomId).set(name, Object.assign(bytes, { at: Date.now() })); return { success: true, file: name }; }
    const dir = this._dir(roomId), tmp = path.join(dir, name + '.' + process.pid + '.tmp');
    fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(tmp, bytes); fs.renameSync(tmp, path.join(dir, name));
    return { success: true, file: name };
  }
  _touch(roomId, name) { if (this.root) { const t = new Date(); try { fs.utimesSync(path.join(this._dir(roomId), name), t, t); } catch (e) { /* sans gravité */ } } }
  // Salle qui s'endort : les images qui ne sont plus sur aucun tableau partent,
  // après un jour, pour laisser vivre un « annuler » ou un retour.
  sweep(roomId, used) {
    for (const f of this.list(roomId)) if (!used.has(f.name) && Date.now() - f.at > 24 * 3600e3) { if (this.root) { try { fs.unlinkSync(path.join(this._dir(roomId), f.name)); } catch (e) { /* déjà parti */ } } else this.mem.get(roomId).delete(f.name); }
  }
  remove(roomId) { this.mem.delete(roomId); if (this.root) fs.rmSync(this._dir(roomId), { recursive: true, force: true }); }
}

function mountImages(app, rm) {
  const sent = new Map(); setInterval(() => sent.clear(), 60000).unref();
  // Envoyer : il faut être dans la salle, ce que prouve la clé reçue en entrant.
  app.post('/api/rooms/:id/images', (req, res, next) => {
    const room = rm.rooms.get(req.params.id), key = req.get('x-upload-key') || '';
    const p = room && key && [...room.participants.values()].find((q) => q.uploadKey === key && !q.disconnected);
    if (!p) return res.status(403).json({ error: 'not_in_room' });
    sent.set(key, (sent.get(key) || 0) + 1); if (sent.get(key) > 60) return res.status(429).json({ error: 'too_fast' });
    next();
  }, express.raw({ type: () => true, limit: CONSTANTS.MAX_IMAGE_BYTES }), (req, res) => {
    let r; try { r = rm.images.put(req.params.id, req.body); } catch (e) { console.error('[images]', e.message); r = { error: 'server_error' }; }
    res.status(r.success ? 200 : r.error === 'server_error' ? 500 : 400).json(r);
  });
  app.get('/images/:id/:name', (req, res) => {
    const { id, name } = req.params;
    if (id.length > 64 || !rm.images.has(id, name)) return res.status(404).end();
    res.set({ 'Content-Type': TYPES[name.split('.')[1]], 'Cache-Control': 'private, max-age=31536000, immutable', 'Content-Security-Policy': 'default-src \'none\'; sandbox', 'Content-Disposition': 'inline' });
    if (!rm.images.root) return res.send(Buffer.from(rm.images.mem.get(id).get(name)));
    res.sendFile(name, { root: rm.images._dir(id), cacheControl: false }, (err) => { if (err && !res.headersSent) res.status(404).end(); });
  });
}

module.exports = { Images, mountImages, NAME, sniff };
