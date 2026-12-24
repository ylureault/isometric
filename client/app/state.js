// État partagé de la salle, côté navigateur. Une seule source de vérité :
// le réseau l'écrit, le jeu et l'interface la lisent.

import { Emitter, local, uid } from './util.js';

export const { Space, Environments, CONSTANTS } = window.INSUFFLE;
export const bus = new Emitter();

// Identité anonyme et durable de ce navigateur : permet de retrouver sa place.
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : uid('c') + uid('c'));
let clientId = local.get('insuffle_client');
if (!clientId || clientId.length < 8) { clientId = newId(); local.set('insuffle_client', clientId); }

export const S = {
  clientId,
  roomId: null,
  room: null,        // { name, environment, gridSize, audioRadius, locked, hasPassword, inviteCode, … }
  theme: {},
  me: null,
  people: new Map(), // les autres
  furniture: new Map(),
  shares: new Map(),
  votes: new Map(),
  timers: new Map(),
  voteLog: [],       // votes et débats terminés
  voted: new Map(),  // ma réponse aux votes en cours
  brief: null, agenda: { now: null }, debate: null, decisions: [], groupSets: [],
  chat: [],
  boards: new Map(), // contenu connu des tableaux, pour les miniatures
  online: false,
  settings: Object.assign({ voice: 1, sfx: 0.6, ambient: false, ptt: local.get('insuffle_ptt') === '1', names: true, mirror: true, selfView: true, quality: 'auto', spatial: null }, local.json('insuffle_settings', {})),
};

export function saveSettings(patch) { Object.assign(S.settings, patch); local.put('insuffle_settings', S.settings); bus.emit('settings', S.settings); }

export const person = (id) => (S.me && S.me.id === id ? S.me : S.people.get(id));
export const everyone = () => [S.me, ...S.people.values()].filter(Boolean);
export const boardIdOf = (item) => item.boardId || 'wb_' + item.id;
export const itemOfBoard = (boardId) => [...S.furniture.values()].find((f) => { const d = Environments.furnitureTypes[f.type]; return d && (d.isBoard || d.isWorkTable) && boardIdOf(f) === boardId; });

export function makePerson(p) {
  return {
    id: p.socketId, pid: p.pid, pseudo: p.pseudo, look: { colors: p.colors, hairStyle: p.hairStyle, accessory: p.accessory },
    x: p.x, y: p.y, dx: (p.direction && p.direction.dx) || 0, dy: p.direction ? p.direction.dy : 1, pose: p.pose || 'stand', speed: 0,
    role: p.role, isAdmin: p.isAdmin, owner: !!p.owner, muted: p.isMuted, muteLocked: p.muteLocked, status: p.status, hand: p.handRaised, cam: p.videoMode, broadcasting: p.broadcasting,
    away: p.disconnected, order: p.joinOrder, joinedAt: p.joinedAt,
    buf: [], speaking: false, level: 0, hears: null, heardBy: null, link: 'new',
  };
}
