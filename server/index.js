// Point d'entrée : Express pour les pages et l'API, Socket.io pour le temps réel.

const express = require('express');
const compression = require('compression');
const http = require('http');
const crypto = require('crypto');
const { Server } = require('socket.io');
const roomManager = require('./room-manager');
const mountPages = require('./pages');
const mountDashboard = require('./dashboard');
const mountRealtime = require('./realtime');
const { mountImages } = require('./images');
const mountScenes = require('./scenes');
const { iceServers } = require('./ice');
const CONSTANTS = require('../shared/constants');

const PORT = process.env.PORT || 3000;
// '*' en développement, liste stricte en production via CLIENT_ORIGIN.
const ORIGINS = process.env.CLIENT_ORIGIN ? process.env.CLIENT_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean) : '*';
// Les sites qui peuvent afficher une salle dans leurs pages (<iframe>). Vide : aucun.
const EMBED = (process.env.EMBED_ORIGINS === undefined ? 'https://la-facilitation.fr' : process.env.EMBED_ORIGINS).split(',').map((o) => o.trim()).filter((o) => /^https?:\/\/[a-z0-9.:-]+$/i.test(o));
// On ne crée une salle qu'avec un code valide.
const CREATE_CODE = (process.env.INSUFFLE_CREATE_CODE || 'insuffle').toLowerCase();
const validCode = (code) => typeof code === 'string' && code.trim().toLowerCase() === CREATE_CODE;

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: ORIGINS, methods: ['GET', 'POST'] },
  pingInterval: 10000,
  pingTimeout: 8000,
  maxHttpBufferSize: 1e6,
});

app.disable('x-powered-by');
app.use(compression());
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), display-capture=(self), geolocation=()');
  // Seule la page d'une salle s'intègre, et seulement chez ces sites : l'accueil et le suivi restent fermés.
  if (EMBED.length && /^\/(r\/[^/]+\/?|client\/room\.html)$/.test(req.path)) {
    res.removeHeader('X-Frame-Options');
    res.setHeader('Content-Security-Policy', "frame-ancestors 'self' " + EMBED.join(' '));
  }
  next();
});
app.use(express.json({ limit: '64kb' }));

app.get('/health', (req, res) => res.json({ status: 'ok', version: CONSTANTS.VERSION, rooms: roomManager.rooms.size, uptime: process.uptime() }));

// Freine la recherche de code au hasard : 20 essais par minute et par adresse.
const attempts = new Map();
setInterval(() => attempts.clear(), 60000).unref();
const visitor = (req) => (req.get('x-forwarded-for') || req.socket.remoteAddress || '').split(',')[0].trim();
function tooMany(req) {
  const ip = visitor(req);
  attempts.set(ip, (attempts.get(ip) || 0) + 1);
  return attempts.get(ip) > 20;
}

function newRoomId() {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  for (;;) {
    const id = [...crypto.randomBytes(10)].map((b) => chars[b % chars.length]).join('');
    if (!roomManager.getRoom(id)) return id;
  }
}

app.post('/api/rooms', (req, res) => {
  if (tooMany(req)) return res.status(429).json({ error: 'too_many_requests' });
  const { name, environment, gridSize, code, password } = req.body || {};
  if (!validCode(code)) return res.status(403).json({ error: 'invalid_code' });
  if (typeof name !== 'string' || !name.trim()) return res.status(400).json({ error: 'name_required' });
  const room = roomManager.createRoom(newRoomId(), { name, environment, gridSize, password });
  if (!room) return res.status(503).json({ error: 'server_full' });
  roomManager.furnish(room);
  // Le jeton du créateur : c'est lui, et lui seul, qui donne la main sur la salle.
  room.creatorClaimed = true;
  res.json({ roomId: room.id, url: '/r/' + room.id, creatorToken: room.creatorToken });
});

app.get('/api/rooms/:roomId', (req, res) => {
  const info = req.params.roomId.length <= 64 ? roomManager.getRoomInfo(req.params.roomId) : null;
  if (!info) return res.status(404).json({ error: 'room_not_found' });
  const { inviteCode, ...open } = info;
  res.json(open);
});

app.get('/api/invite/:code', (req, res) => {
  if (tooMany(req)) return res.status(429).json({ error: 'too_many_requests' });
  const roomId = roomManager.findRoomByInviteCode(req.params.code);
  if (!roomId) return res.status(404).json({ error: 'room_not_found' });
  res.json({ roomId, url: '/r/' + roomId });
});

app.get('/api/ice', (req, res) => res.set('Cache-Control', 'no-store').json({ iceServers: iceServers() }));

mountImages(app, roomManager);
const dashboard = mountDashboard(app, io, roomManager);
mountScenes(app, mountPages(app, roomManager), visitor);
const realtime = mountRealtime(io, roomManager);
roomManager.setDestroyHook(realtime.releaseRoom);
roomManager.setLoadHook(realtime.wakeRoom);

app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  res.status(err.status || 500).json({ error: err.status === 413 ? 'too_large' : 'bad_request' });
});

server.listen(PORT, () => {
  console.log(`Insuffle Espace ${CONSTANTS.VERSION} : http://localhost:${PORT}`);
  if (process.env.NODE_ENV === 'production') {
    if (dashboard.usesDefaultKey) console.warn('[sécurité] INSUFFLE_ADMIN_KEY n\'est pas définie : /insuffle-read utilise la clé par défaut, publique dans le code.');
    if (!process.env.INSUFFLE_CREATE_CODE) console.warn('[sécurité] INSUFFLE_CREATE_CODE n\'est pas défini : le code de création est celui par défaut.');
  }
});

// Arrêt propre : tout est écrit sur le disque avant de partir.
let stopping = false;
function shutdown() {
  if (stopping) return;
  stopping = true;
  try { roomManager.flush(); } catch (e) { console.error('[arrêt] sauvegarde incomplète :', e.message); }
  io.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

module.exports = { app, server, io };
