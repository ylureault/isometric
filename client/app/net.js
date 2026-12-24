// Connexion au serveur : entrée, retour après coupure, mise à jour de l'état.

import { S, bus, makePerson, person, CONSTANTS } from './state.js';
import { local } from './util.js';

let socket = null, joinData = null, joined = false;
export const net = { get id() { return socket && socket.id; } };

export const emit = (event, data) => { if (socket && socket.connected) socket.emit(event, data || {}); };
export const emitLive = (event, data) => { if (socket && socket.connected) socket.volatile.emit(event, data || {}); };
export function ask(event, data) {
  return new Promise((resolve) => {
    if (!socket || !socket.connected) return resolve({ error: 'offline' });
    socket.timeout(8000).emit(event, data || {}, (err, r) => resolve(err ? { error: 'timeout' } : r || {}));
  });
}

const token = () => local.get('creatorToken:' + S.roomId) || undefined;
const hostKey = () => local.get('hostKey:' + S.roomId) || undefined;
// Ce navigateur tient-il la salle ? (créée ici, ou ouverte par le lien d'animation)
export const holdsRoom = (id) => !!(local.get('creatorToken:' + (id || S.roomId)) || local.get('hostKey:' + (id || S.roomId)));

function start() {
  if (socket) return;
  socket = window.io({ transports: ['websocket', 'polling'], reconnectionDelay: 400, reconnectionDelayMax: 4000 });
  socket.on('connect', async () => { if (joined) { const r = await enter(); if (r.error && r.error !== 'timeout' && r.error !== 'offline') { joined = false; bus.emit('ended', { kind: r.error }); } } });
  socket.on('disconnect', () => { S.online = false; if (joined) bus.emit('offline'); });
  wire();
}

// Le temps passé sur l'étape se compte ici, sans dépendre de l'heure de l'ordinateur.
const stamp = (a) => { a = a || { now: null }; if (a.now) a.now.at = performance.now(); return a; };

async function enter() {
  const again = joined && S.me;
  const r = await ask('join-room', Object.assign({}, joinData, { roomId: S.roomId, creatorToken: token(), hostKey: hostKey() }, again ? { isMuted: S.me.muted, videoMode: S.me.cam } : {}));
  if (r.error) return r;
  if (r.creatorToken) local.set('creatorToken:' + S.roomId, r.creatorToken);
  if (r.staleKey) { local.del('hostKey:' + S.roomId); S.staleKey = !r.you.isAdmin; }
  const keep = again ? { x: S.me.x, y: S.me.y, dx: S.me.dx, dy: S.me.dy, pose: S.me.pose } : {};
  S.me = Object.assign(again ? S.me : {}, makePerson(r.you), keep, again ? {} : { fresh: true });
  S.room = r.room; S.room.annexes = r.annexes || []; S.theme = r.theme || {};
  S.people = new Map(r.participants.map((p) => [p.socketId, makePerson(p)]));
  S.furniture = new Map(r.furniture.map((f) => [f.id, f]));
  S.shares = new Map(r.shares.map((s) => [s.socketId, s]));
  S.votes = new Map(r.votes.map((v) => [v.id, v]));
  S.timers = new Map(r.timers.map((t) => [t.id, Object.assign(t, { at: performance.now() })]));
  S.chat = r.chat || [];
  S.uploadKey = r.uploadKey; S.voteLog = r.voteLog || []; S.voted = new Map(Object.entries(r.voted || {}));
  S.brief = r.brief || null; S.agenda = stamp(r.agenda); S.debate = r.debate || null; S.decisions = r.decisions || []; S.groupSets = r.groupSets || [];
  S.online = true;
  bus.emit(again ? 'rejoined' : 'joined');
  joined = true;
  return r;
}

export function join(roomId, data) {
  S.roomId = roomId;
  joinData = Object.assign({ clientId: S.clientId }, data);
  start();
  if (socket.connected) return enter();
  return new Promise((resolve) => {
    const t = setTimeout(() => { off(); resolve({ error: 'offline' }); }, 12000);
    const ok = () => { off(); enter().then(resolve); };
    const off = () => { clearTimeout(t); socket.off('connect', ok); };
    socket.on('connect', ok);
  });
}
export function setLook(look) { if (joinData) Object.assign(joinData, look); }
export function leave() { joined = false; if (socket) { socket.emit('leave-room', {}); socket.disconnect(); } }
// Au retour sur la page : on n'attend pas la prochaine tentative.
export function wake() { if (joined && socket && !socket.connected) socket.connect(); }
export function resume() { joined = false; return enter(); }

const FIELDS = [ // événement → champ de la personne
  ['participant-mute-changed', (p, d) => { p.muted = d.muted; p.muteLocked = d.locked; }],
  ['participant-video-mode-changed', (p, d) => { p.cam = d.videoMode; }],
  ['participant-broadcast-changed', (p, d) => { p.broadcasting = d.broadcasting; }],
  ['participant-speaking-changed', (p, d) => { p.speaking = d.speaking; }],
  ['hand-toggled', (p, d) => { p.hand = d.handRaised; if (d.handRaised) bus.emit('hand', p); }],
  ['status-changed', (p, d) => { p.status = d.status; }],
  ['profile-changed', (p, d) => { p.pseudo = d.pseudo; p.look = { colors: d.colors, hairStyle: d.hairStyle, accessory: d.accessory }; bus.emit('look', p); }],
  ['role-changed', (p, d) => { p.isAdmin = d.isAdmin; if (d.owner !== undefined) p.owner = d.owner; if (p === S.me && !p.isAdmin) local.del('hostKey:' + S.roomId); if (!d.quiet) bus.emit('role', p); }],
];

function wire() {
  const on = (e, f) => socket.on(e, (d) => { try { f(d || {}); } catch (err) { console.error(e, err); } });
  for (const [e, f] of FIELDS) on(e, (d) => { const p = person(d.socketId); if (p) { f(p, d); bus.emit('person', p); } });

  on('participant-joined', (d) => { const p = makePerson(d); S.people.set(p.id, p); bus.emit('person-joined', p, d.returning); });
  on('participant-left', (d) => { const p = S.people.get(d.socketId); if (!p) return; S.people.delete(d.socketId); S.shares.delete(d.socketId); bus.emit('person-left', p, d); });
  on('participant-disconnected', (d) => { const p = S.people.get(d.socketId); if (p) { p.away = true; p.speaking = false; bus.emit('person', p); } });
  on('participant-moved', (d) => {
    const p = S.people.get(d.socketId); if (!p) return;
    p.buf.push({ t: performance.now(), x: d.x, y: d.y, dx: d.direction.dx, dy: d.direction.dy, walk: d.isWalking, pose: d.pose });
    if (p.buf.length > 40) p.buf.splice(0, 20);
  });
  on('participants-teleported', (d) => bus.emit('teleported', d));
  on('force-moved', (d) => bus.emit('force-moved', d));

  on('kicked', (d) => { joined = false; bus.emit('ended', { kind: 'kicked', reason: d.reason }); });
  on('replaced', () => { joined = false; bus.emit('ended', { kind: 'replaced' }); });
  on('room-closed', (d) => { joined = false; bus.emit('ended', { kind: 'room_closed', reason: d.reason }); });
  on('room-updated', (d) => { Object.assign(S.room, d); bus.emit('room', d); });
  on('force-muted', (d) => bus.emit('force-muted', d));
  on('mute-unlocked', () => bus.emit('mute-unlocked'));

  on('theme-changed', (t) => { S.theme = t; bus.emit('theme'); });
  on('layout-changed', (d) => { S.room.environment = d.environment; S.room.gridSize = d.gridSize; S.room.annexes = d.annexes || []; S.theme = d.theme; S.furniture = new Map(d.furniture.map((f) => [f.id, f])); bus.emit('layout'); });
  on('furniture-changed', (d) => { for (const f of d.items) S.furniture.set(f.id, f); bus.emit('furniture', d.items); });
  on('furniture-removed', (d) => { const f = S.furniture.get(d.id); S.furniture.delete(d.id); bus.emit('furniture-removed', f || d); });

  on('rtc-signal', (d) => bus.emit('signal', d.from, d.data));
  on('share-started', (d) => { S.shares.set(d.socketId, d); bus.emit('shares', d); });
  on('share-stopped', (d) => { if (S.shares.delete(d.socketId)) bus.emit('shares'); });

  on('brief', (d) => { S.brief = d.brief; bus.emit('brief', 'new'); });
  on('agenda', (d) => { S.agenda = stamp(Object.assign({}, d.steps ? {} : { steps: S.agenda.steps, done: S.agenda.done }, d)); bus.emit('agenda'); });
  on('debate', (d) => { S.debate = d.debate; bus.emit('debate', d); });
  on('group-sets', (d) => { S.groupSets = d.sets; bus.emit('group-sets'); });
  on('decision', (d) => { const at = S.decisions.findIndex((q) => q.id === d.decision.id); if (at >= 0) S.decisions[at] = d.decision; else S.decisions.push(d.decision); bus.emit('decisions', d); });
  on('decision-removed', (d) => { S.decisions = S.decisions.filter((q) => q.id !== d.id); bus.emit('decisions', {}); });
  on('vote-logged', (v) => { S.voteLog = S.voteLog.filter((q) => q.id !== v.id).concat(v); bus.emit('vote-log'); });
  on('vote-forgotten', (d) => { S.voteLog = S.voteLog.filter((q) => q.id !== d.id); bus.emit('vote-log'); });

  for (const e of ['board-shift', 'board-put-many', 'board-remove-many', 'board-put', 'board-remove', 'board-cleared', 'board-meta', 'board-users', 'board-live', 'notes-updated']) on(e, (d) => bus.emit(e, d));

  on('vote-created', (v) => { S.votes.set(v.id, v); bus.emit('vote', v, 'new'); });
  on('vote-updated', (v) => { S.votes.set(v.id, v); bus.emit('vote', v, 'update'); });
  on('vote-ended', (v) => { S.votes.delete(v.id); bus.emit('vote', v, 'end'); });
  on('timer-changed', (t) => { S.timers.set(t.id, Object.assign(t, { at: performance.now() })); bus.emit('timers', t); });
  on('timer-ended', (d) => { const t = S.timers.get(d.timerId); S.timers.delete(d.timerId); bus.emit('timers'); bus.emit('timer-ended', t || d); });
  on('timer-cancelled', (d) => { S.timers.delete(d.timerId); bus.emit('timers'); });

  on('all-hands-lowered', () => { for (const p of [S.me, ...S.people.values()]) if (p) p.hand = false; bus.emit('person', S.me); bus.emit('people'); });
  on('reaction', (d) => bus.emit('reaction', d.socketId, d.emoji));
  on('effect-triggered', (d) => bus.emit('effect', d));
  on('chat-message', (m) => { S.chat.push(m); if (S.chat.length > 400) S.chat.splice(0, 100); bus.emit('chat', m); });
  on('chat-typing', (d) => bus.emit('typing', d));
  on('game-event', (d) => bus.emit('game', d));
}
export const timeLeft = (t) => (t.paused ? t.remaining : Math.max(0, t.remaining - (performance.now() - t.at) / 1000));
export { CONSTANTS };
