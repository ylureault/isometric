// Serveurs STUN / TURN donnés aux navigateurs.
//
// STUN suffit entre deux connexions ordinaires. Derrière un pare-feu
// d'entreprise strict, il faut un relais TURN (coturn). Deux façons de le
// déclarer :
//   TURN_URLS=turn:turn.exemple.fr:3478,turns:turn.exemple.fr:5349
//   TURN_SECRET=…                       identifiants éphémères (use-auth-secret)
//   TURN_USERNAME=… TURN_CREDENTIAL=…   ou identifiants fixes
// Sans ces variables, on lit data/relais.json, écrit par scripts/relais-voix.sh.
// Il est relu à chaque demande : installer le relais ne coupe personne.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const RELAY = path.join(__dirname, '..', 'data', 'relais.json');

const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);

function iceServers(env, now, file) {
  env = env || process.env;
  if (!list(env.TURN_URLS).length) try { const r = JSON.parse(fs.readFileSync(file || RELAY, 'utf8')); env = Object.assign({}, env, { TURN_URLS: r.urls.join(','), TURN_SECRET: r.secret }); } catch (e) { /* pas de relais */ }
  const servers = [{ urls: list(env.STUN_URLS).length ? list(env.STUN_URLS) : ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  const urls = list(env.TURN_URLS);
  if (urls.length && env.TURN_SECRET) {
    const username = String(Math.floor((now || Date.now()) / 1000) + 12 * 3600);
    servers.push({ urls, username, credential: crypto.createHmac('sha1', env.TURN_SECRET).update(username).digest('base64') });
  } else if (urls.length && env.TURN_USERNAME && env.TURN_CREDENTIAL) {
    servers.push({ urls, username: env.TURN_USERNAME, credential: env.TURN_CREDENTIAL });
  }
  return servers;
}

module.exports = { iceServers };
