// État des salles côté serveur : participants, mobilier, tableaux, votes,
// minuteurs, droits. Aucune notion de réseau ici : les méthodes valident,
// modifient, planifient la sauvegarde et rendent un résultat.

const crypto = require('crypto');
const CONSTANTS = require('../shared/constants');
const Environments = require('../client/js/environments');
const Space = require('../shared/space');
const Persistence = require('./persistence');
const Seance = require('./seance');
const { Images, NAME: IMAGE_NAME } = require('./images');

const SNAPSHOT_VERSION = 3;
const HAIR_STYLES = ['court', 'long', 'carre', 'chignon', 'boucle', 'crete', 'chauve'];
const POSES = ['stand', 'sit'];

const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// Comparaison à temps constant : un jeton ne se devine pas au chronomètre.
function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

class RoomManager {
  constructor(opts) {
    opts = opts || {};
    this.rooms = new Map();
    this._cleanupTimers = new Map();

    // Pas de disque pendant les tests, sauf demande explicite.
    const persist = opts.persist != null ? opts.persist : process.env.NODE_ENV !== 'test' && process.env.PERSIST !== 'off';
    this.persistence = new Persistence({ enabled: persist, dir: opts.persistDir });
    this.images = new Images(this.persistence.enabled ? this.persistence.dir : null);

    if (this.persistence.enabled) {
      this._autosaveInterval = setInterval(() => this._autosave(), 15000);
      if (this._autosaveInterval.unref) this._autosaveInterval.unref();
    }
    this._sweepInterval = setInterval(() => this._sweep(), CONSTANTS.ROOM_CLEANUP_INTERVAL);
    if (this._sweepInterval.unref) this._sweepInterval.unref();
  }

  /* ================= Création, chargement, sauvegarde ================= */

  _blankRoom(id) {
    return Object.assign(Seance.blank(), {
      id, name: 'Salle', environment: 'commun', gridSize: CONSTANTS.GRID_DEFAULT,
      creatorSocketId: null, creatorClaimed: false,
      creatorToken: crypto.randomBytes(16).toString('hex'),
      participants: new Map(),
      members: new Map(),      // clientId → ce qu'on retient d'une personne entre deux visites
      kicked: new Map(),       // clientId → fin de l'exclusion
      furniture: [], furnished: false, customized: false,
      annexes: [],             // la terrasse et les salles de réunion : { id, side, size, layout, name, at, door }
      theme: { floorColor1: null, floorColor2: null, bgColor: '#0a0a1a', glowColor: '#7eb8da', mode: 'dark', preset: null },
      themePresets: new Map(),
      shares: new Map(),       // socketId → partage d'écran en cours
      whiteboards: new Map(), tableNotes: new Map(),
      votes: new Map(), timers: new Map(), raisedHands: new Map(),
      chatHistory: [],
      closed: false, locked: false, password: null,
      inviteCode: this._generateInviteCode(),
      audioRadius: CONSTANTS.AUDIO_RADIUS,
      createdAt: Date.now(), lastActive: Date.now(),
      nextWhiteboardId: 1, nextVoteId: 1, nextTimerId: 1, nextJoinOrder: 1,
      stats: { messagesSent: 0, reactionsCount: 0, timeActive: Date.now() },
      _space: null,
    });
  }

  createRoom(roomId, config) {
    config = config || {};
    if (this.rooms.has(roomId)) return null;
    if (this.rooms.size >= CONSTANTS.MAX_ROOMS) this._evictIdle();
    if (this.rooms.size >= CONSTANTS.MAX_ROOMS) return null;

    const room = this._blankRoom(roomId);
    room.name = text(String(config.name || ''), 60) || 'Salle';
    room.environment = CONSTANTS.ENVIRONMENTS.includes(config.environment) ? config.environment : 'commun';
    room.gridSize = clamp(parseInt(config.gridSize) || CONSTANTS.GRID_DEFAULT, CONSTANTS.GRID_MIN, CONSTANTS.GRID_MAX);
    room.password = typeof config.password === 'string' && config.password ? config.password.slice(0, 100) : null;
    this.rooms.set(roomId, room);
    this._persist(roomId);
    return room;
  }

  getRoom(roomId) {
    const live = this.rooms.get(roomId);
    if (live) return live;
    if (!this.persistence.enabled || typeof roomId !== 'string') return null;
    const room = this._hydrate(this.persistence.load(roomId));
    if (room) { this.rooms.set(roomId, room); if (this._onLoad) this._onLoad(room); }
    return room;
  }

  _snapshot(room) {
    this._rememberAll(room);
    return {
      v: SNAPSHOT_VERSION,
      id: room.id, name: room.name, environment: room.environment, gridSize: room.gridSize,
      creatorToken: room.creatorToken, creatorClaimed: room.creatorClaimed,
      inviteCode: room.inviteCode, password: room.password, closed: room.closed, locked: room.locked,
      theme: room.theme, themePresets: [...room.themePresets],
      furniture: room.furniture, furnished: room.furnished, customized: room.customized, annexes: room.annexes,
      whiteboards: [...room.whiteboards.values()].map((wb) => ({
        id: wb.id, title: wb.title || null, template: wb.template || null,
        strokes: wb.strokes, texts: wb.texts, postits: wb.postits, images: wb.images,
      })),
      tableNotes: [...room.tableNotes],
      members: [...room.members],
      chatHistory: room.chatHistory.slice(-200),
      audioRadius: room.audioRadius, stats: room.stats, createdAt: room.createdAt,
      nextWhiteboardId: room.nextWhiteboardId, nextVoteId: room.nextVoteId,
      nextTimerId: room.nextTimerId, nextJoinOrder: room.nextJoinOrder,
      // Vote ou minuteur en cours : un redémarrage du serveur ne les interrompt pas.
      votes: [...room.votes.values()].filter((v) => v.active).map((v) => Object.assign({}, v, { voters: [...v.voters] })),
      timers: [...room.timers.values()].filter((t) => t.running),
      ...Object.fromEntries(Seance.SAVED.map((k) => [k, room[k]])),
      savedAt: Date.now(),
    };
  }

  _hydrate(snap) {
    if (!snap || !snap.id) return null;
    const room = this._blankRoom(snap.id);
    for (const k of ['name', 'environment', 'gridSize', 'creatorToken', 'inviteCode', 'password', 'theme', 'audioRadius',
      'stats', 'createdAt', 'nextWhiteboardId', 'nextVoteId', 'nextTimerId', 'nextJoinOrder']) {
      if (snap[k] !== undefined && snap[k] !== null) room[k] = snap[k];
    }
    room.closed = !!snap.closed;
    room.locked = !!snap.locked;
    room.creatorClaimed = snap.creatorClaimed !== false;
    room.furnished = !!snap.furnished;
    room.customized = !!snap.customized;
    room.furniture = Array.isArray(snap.furniture) ? snap.furniture : [];
    room.annexes = Array.isArray(snap.annexes) ? snap.annexes : [];
    room.themePresets = new Map(snap.themePresets || []);
    room.tableNotes = new Map(snap.tableNotes || []);
    room.members = new Map(snap.members || []);
    room.chatHistory = Array.isArray(snap.chatHistory) ? snap.chatHistory : [];
    for (const wb of snap.whiteboards || []) {
      const b = this._blankBoard(wb.id);
      b.title = wb.title || null;
      b.template = wb.template || null;
      // Les anciens traits n'avaient pas d'identifiant : sans lui, ni gomme ni annulation.
      b.strokes = (wb.strokes || []).map((s, i) => (s.id ? s : Object.assign({ id: 'old_s' + i }, s)));
      b.texts = (wb.texts || []).map((s, i) => (s.id ? s : Object.assign({ id: 'old_t' + i }, s)));
      b.postits = wb.postits || [];
      b.images = wb.images || [];
      room.whiteboards.set(b.id, b);
    }
    Seance.hydrate(room, snap);
    for (const v of snap.votes || []) if (v && v.id && Array.isArray(v.options)) room.votes.set(v.id, Object.assign({}, v, { voters: new Map(v.voters || []) }));
    for (const t of snap.timers || []) if (t && t.id && this.timeLeft(t) > 0) room.timers.set(t.id, t);
    if (!(snap.v >= SNAPSHOT_VERSION)) this._migrate(room, snap);
    if (!Array.isArray(snap.annexes)) this._extend(room);
    return room;
  }

  // Salles d'avant la terrasse et les salles de réunion : le lieu s'agrandit
  // autour d'elles. Un aménagement fait à la main ne bouge pas ; sinon la grande
  // pièce prend le plan commun. Les tableaux gardent leur contenu dans les deux cas.
  _extend(room) {
    if (!room.customized) { room.environment = 'commun'; room.gridSize = Math.max(CONSTANTS.GRID_DEFAULT, room.gridSize); }
    if (!room.furnished) return;
    if (!room.customized) this._applyPreset(room);
    this._addWings(room);
  }
  _addWings(room) {
    const gs = room.gridSize;
    room.annexes = Space.wings(room.environment, gs, room.furniture);
    room.furniture = Space.freeDoors(room.furniture, gs, room.annexes).concat(...room.annexes.map((a) => Space.annexLayout(a, gs)));
    this._furnitureChanged(room);
  }

  // Salles d'avant la version 3 : tables et sous-salles étaient des objets à
  // part. Tout devient du mobilier, rien n'est perdu.
  _migrate(room, snap) {
    const gs = room.gridSize, labels = snap.zoneLabels || {};
    room.furniture = room.furniture.filter((f) => Object.hasOwn(Environments.furnitureTypes, String(f.type)) && typeof f.x === 'number' && typeof f.y === 'number');
    for (const f of room.furniture) {
      if (f.type === 'postItBoard' || f.type === 'partition') f.rotation = ((f.rotation || 0) + 90) % 360;
      const label = labels[Math.floor(f.x) + ',' + Math.floor(f.y)];
      if (label && !f.label) f.label = label;
    }
    if (room.furniture.length) room.customized = true;
    for (const t of snap.tables || []) {
      room.furniture.push({ id: t.id, type: 'workTable', x: clamp(t.x, 0, gs - 3), y: clamp(t.y, 0, gs - 2), rotation: 0, label: t.name });
    }
    for (const s of snap.subRooms || []) {
      const it = { id: 'furn_' + s.id, type: 'privateRoom', x: s.x, y: s.y, width: Math.max(3, s.width), height: Math.max(3, s.height), rotation: 0, label: s.name };
      it.x = clamp(it.x, 0, gs - it.width); it.y = clamp(it.y, 0, gs - it.height);
      if (!Space.overlapsZone(room.furniture, it)) room.furniture.push(it);
    }
  }

  // Pose l'aménagement de départ. Le serveur connaît alors chaque meuble : on
  // peut donc tout déplacer, supprimer et retrouver.
  furnish(room) {
    if (room.furnished) return room;
    this._applyPreset(room);
    this._addWings(room);
    // Anciens tableaux « wb_whiteboard_12 » : rattachés, dans l'ordre, aux
    // tableaux du nouveau plan.
    for (const type of ['whiteboard', 'postItBoard']) {
      const old = [...room.whiteboards.keys()].map((id) => ({ id, m: new RegExp('^wb_' + type + '_(\\d+)$').exec(id) }))
        .filter((o) => o.m).sort((a, b) => a.m[1] - b.m[1]).map((o) => o.id);
      for (const f of room.furniture) if (f.type === type && !f.boardId && old.length) f.boardId = old.shift();
    }
    room.furnished = true;
    this._persist(room.id);
    return room;
  }

  // Remplace le mobilier de départ, garde ce que l'équipe a ajouté.
  _applyPreset(room) {
    const isPreset = (f) => String(f.id).startsWith('furn_init_');
    const kept = room.furniture.filter((f) => !isPreset(f));
    // Le contenu des tableaux suit : même type, même ordre.
    const boards = {};
    for (const f of room.furniture) {
      if (!isPreset(f)) continue;
      const id = boardIdOf(f), wb = id && room.whiteboards.get(id);
      if (wb && boardHasContent(wb)) (boards[f.type] = boards[f.type] || []).push(id);
    }
    const out = kept.slice();
    for (const f of Space.layout(room.environment, room.gridSize)) {
      if (Space.overlapsZone(out, f)) continue;
      if (kept.length && this._collides(kept, f, room.gridSize)) continue;
      if (boards[f.type] && boards[f.type].length) f.boardId = boards[f.type].shift();
      out.push(f);
    }
    // Préréglages d'abord : l'ordre d'affichage reste naturel.
    room.furniture = out.filter(isPreset).concat(kept);
    this._furnitureChanged(room);
  }

  _collides(list, item, gs) {
    const mine = Space.solids(item, gs);
    return list.some((o) => Space.solids(o, gs).some((q) => mine.some((p) => p[0] < q[2] - 0.05 && p[2] > q[0] + 0.05 && p[1] < q[3] - 0.05 && p[3] > q[1] + 0.05)));
  }

  _furnitureChanged(room) { room._space = null; }

  spaceOf(room) {
    if (!room._space) room._space = Space.build(room.furniture, room.gridSize, room.annexes);
    return room._space;
  }

  _persist(roomId) {
    if (!this.persistence.enabled) return;
    this.persistence.save(roomId, () => { const r = this.rooms.get(roomId); return r ? this._snapshot(r) : null; });
  }

  _autosave() { for (const [id, room] of this.rooms) if (room.participants.size) this._persist(id); }

  flush() {
    if (!this.persistence.enabled) return;
    for (const [id, room] of this.rooms) this.persistence.writeNow(id, () => this._snapshot(room));
    this.persistence.flushAll();
  }

  setDestroyHook(fn) { this._onDestroy = typeof fn === 'function' ? fn : null; }
  setLoadHook(fn) { this._onLoad = typeof fn === 'function' ? fn : null; }

  _drop(roomId) {
    const room = this.rooms.get(roomId);
    this._cancelRoomCleanup(roomId);
    if (room && this._onDestroy) { try { this._onDestroy(room); } catch (e) { /* un crochet ne bloque jamais le ménage */ } }
    return room;
  }

  // Sort une salle vide de la mémoire. Son fichier reste : le lien marche encore des semaines après.
  _evictRoom(roomId) {
    const room = this._drop(roomId);
    if (room && this.persistence.enabled) this.persistence.writeNow(roomId, () => this._snapshot(room));
    if (room) this.images.sweep(roomId, new Set([...room.whiteboards.values()].flatMap((wb) => wb.images.map((i) => i.file))));
    this.rooms.delete(roomId);
  }

  _evictIdle() { for (const [id, room] of this.rooms) if (!room.participants.size && this.persistence.enabled) this._evictRoom(id); }

  // Supprime pour de bon, disque compris.
  _destroyRoom(roomId) {
    this._drop(roomId);
    this.rooms.delete(roomId);
    this.persistence.remove(roomId);
    this.images.remove(roomId);
  }

  _scheduleRoomCleanup(roomId) {
    this._cancelRoomCleanup(roomId);
    const t = setTimeout(() => {
      this._cleanupTimers.delete(roomId);
      const r = this.rooms.get(roomId);
      if (r && !r.participants.size) this._evictRoom(roomId);
    }, CONSTANTS.EMPTY_ROOM_CLEANUP_TIMEOUT);
    if (t.unref) t.unref();
    this._cleanupTimers.set(roomId, t);
  }

  _cancelRoomCleanup(roomId) { clearTimeout(this._cleanupTimers.get(roomId)); this._cleanupTimers.delete(roomId); }

  _sweep() {
    const now = Date.now();
    for (const [roomId, room] of this.rooms) {
      for (const [sid, p] of room.participants) {
        if (p.disconnected && now - p.disconnectedAt > CONSTANTS.DISCONNECTED_CLEANUP_TIMEOUT * 2) this.leaveRoom(roomId, sid);
      }
      for (const [cid, until] of room.kicked) if (until < now) room.kicked.delete(cid);
      if (!room.participants.size && now - room.lastActive > CONSTANTS.EMPTY_ROOM_CLEANUP_TIMEOUT) this._evictRoom(roomId);
    }
  }

  /* ================= Entrer, sortir ================= */

  joinRoom(roomId, socketId, data) {
    data = data || {};
    const room = this.getRoom(roomId);
    if (!room) return { error: 'room_not_found' };

    const clientId = typeof data.clientId === 'string' && /^[\w-]{8,64}$/.test(data.clientId) ? data.clientId : null;
    const known = clientId ? room.members.get(clientId) : null;
    // Seul le jeton secret prouve qu'on est le créateur. Le drapeau isCreator
    // n'a de valeur qu'une fois, juste après la création.
    const hasToken = safeEqual(data.creatorToken, room.creatorToken);
    const isCreator = hasToken || !!(data.isCreator && !room.creatorClaimed);
    // Le lien d'animation ouvre les mêmes portes, depuis n'importe quel ordinateur.
    const hosting = isCreator || safeEqual(data.hostKey, room.hostKey);

    if (room.closed) {
      if (!hosting) return { error: 'room_closed' };
      if (!data.reopen) return { error: 'room_closed', canReopen: true };
      room.closed = false;
    }
    if (!hosting) {
      if (clientId && room.kicked.get(clientId) > Date.now()) return { error: 'kicked' };
      const justLeft = known && Date.now() - (known.seen || 0) < 5 * 60000;
      if (room.locked && !justLeft && !(known && known.isAdmin)) return { error: 'room_locked' };
      if (room.password && !(typeof data.password === 'string' && data.password === room.password)) return { error: 'invalid_password' };
    }

    // Même personne, nouvelle connexion : elle remplace l'ancienne, sans fantôme.
    let previous = null;
    for (const [sid, p] of room.participants) {
      if (sid === socketId || (clientId && p.clientId === clientId) || (isCreator && room.creatorSocketId === sid)) { previous = p; break; }
    }
    if (!previous && room.participants.size >= CONSTANTS.MAX_PARTICIPANTS) return { error: 'room_full' };
    if (previous) { this._remember(room, previous); this.leaveRoom(roomId, previous.socketId); }
    this._cancelRoomCleanup(roomId);

    const mem = (clientId && room.members.get(clientId)) || (previous && { x: previous.x, y: previous.y }) || null;
    const b = this.spaceOf(room).bounds, mid = Math.floor(room.gridSize / 2);
    const colors = cleanColors(data.colors, CONSTANTS.DEFAULT_COLORS);
    const participant = {
      socketId, clientId, pid: this.pidOf(room, clientId), uploadKey: crypto.randomBytes(16).toString('hex'),
      pseudo: text(String(data.pseudo || ''), 30) || 'Anonyme',
      colors,
      accessory: typeof data.accessory === 'string' && data.accessory.length <= 30 ? data.accessory : 'none',
      hairStyle: HAIR_STYLES.includes(data.hairStyle) ? data.hairStyle : 'court',
      x: clamp(num(mem && mem.x, num(data.x, mid)), b.x0, b.x1 - 0.5),
      y: clamp(num(mem && mem.y, num(data.y, mid)), b.y0, b.y1 - 0.5),
      direction: { dx: 0, dy: 1 }, isWalking: false, pose: 'stand',
      role: isCreator ? 'creator' : 'participant',
      isAdmin: hosting || !!(mem && mem.isAdmin), owner: hosting,
      isMuted: (!!(mem && mem.muteLocked) && !hosting) || !!data.isMuted,
      muteLocked: !!(mem && mem.muteLocked) && !hosting,
      status: (mem && mem.status) || null,
      videoMode: !!data.videoMode,
      handRaised: false, broadcasting: false,
      joinedAt: Date.now(), lastSeen: Date.now(), lastAction: Date.now(),
      joinOrder: room.nextJoinOrder++,
      disconnected: false,
    };
    if (isCreator) { room.creatorSocketId = socketId; room.creatorClaimed = true; }
    room.participants.set(socketId, participant);
    room.lastActive = Date.now();
    this._persist(roomId);

    return {
      participant,
      returning: !!known,
      replaced: previous && previous.socketId !== socketId ? previous.socketId : null,
      room: this.getRoomInfo(roomId),
      participants: this.getParticipantsList(roomId),
      theme: room.theme,
      chat: room.chatHistory.slice(-60),
      creatorToken: isCreator ? room.creatorToken : undefined,
      staleKey: !hosting && typeof data.hostKey === 'string' ? true : undefined,
    };
  }

  // Ce qui survit à un départ : place, droits, statut.
  _remember(room, p) {
    if (!p.clientId) return;
    room.members.delete(p.clientId); // réinsertion en fin : les plus anciens sortent d'abord
    room.members.set(p.clientId, {
      pseudo: p.pseudo, x: p.x, y: p.y, isAdmin: p.isAdmin, muteLocked: p.muteLocked, status: p.status, seen: Date.now(),
    });
    if (room.members.size > 400) {
      for (const [cid, m] of room.members) if (!m.isAdmin) { room.members.delete(cid); break; }
    }
  }

  _rememberAll(room) { for (const p of room.participants.values()) this._remember(room, p); }

  leaveRoom(roomId, socketId) {
    const room = this.rooms.get(roomId);
    const p = room && room.participants.get(socketId);
    if (!p) return null;
    this._remember(room, p);
    room.raisedHands.delete(socketId);
    room.shares.delete(socketId);
    for (const wb of room.whiteboards.values()) wb.activeUsers.delete(socketId);
    if (room.creatorSocketId === socketId) room.creatorSocketId = null;
    room.participants.delete(socketId);
    room.lastActive = Date.now();
    if (!room.participants.size) { this._persist(roomId); this._scheduleRoomCleanup(roomId); }
    return p;
  }

  markDisconnected(roomId, socketId) {
    const p = this._person(roomId, socketId);
    if (!p) return null;
    p.disconnected = true;
    p.disconnectedAt = Date.now();
    p.isWalking = false;
    p.broadcasting = false;
    this.rooms.get(roomId).shares.delete(socketId);
    for (const wb of this.rooms.get(roomId).whiteboards.values()) wb.activeUsers.delete(socketId);
    return p;
  }

  _person(roomId, socketId) {
    const room = this.rooms.get(roomId);
    return (room && room.participants.get(socketId)) || null;
  }

  // Vérifie salle + droits d'un coup. Rend { room } ou { error }.
  _admin(roomId, socketId) {
    const room = this.rooms.get(roomId);
    if (!room) return { error: 'room_not_found' };
    const p = room.participants.get(socketId);
    if (!p || !p.isAdmin) return { error: 'not_admin' };
    return { room, p };
  }

  updatePosition(roomId, socketId, data) {
    const p = this._person(roomId, socketId);
    if (!p) return null;
    const b = this.spaceOf(this.rooms.get(roomId)).bounds;
    p.x = clamp(num(data.x, p.x), b.x0, b.x1 - 0.5);
    p.y = clamp(num(data.y, p.y), b.y0, b.y1 - 0.5);
    if (data.direction && typeof data.direction === 'object') {
      const dx = Number(data.direction.dx), dy = Number(data.direction.dy);
      if (isFinite(dx) && isFinite(dy)) p.direction = { dx: clamp(dx, -1, 1), dy: clamp(dy, -1, 1) };
    }
    p.isWalking = !!data.isWalking;
    p.pose = POSES.includes(data.pose) ? data.pose : 'stand';
    p.lastSeen = p.lastAction = Date.now();
    return p;
  }

  // Place d'arrivée : près du centre, hors des espaces et de l'estrade, sans
  // tomber sur quelqu'un.
  findSpawnPosition(roomId) {
    const room = this.getRoom(roomId);
    if (!room) return { x: 10, y: 10 };
    const gs = room.gridSize, s = this.spaceOf(room), c = gs / 2;
    const taken = [...room.participants.values()];
    const ok = (x, y, strict) => s.isFree(x, y) && (!strict || (!s.zoneAt(x, y) && !s.stageAt(x, y))) &&
      taken.every((p) => Math.hypot(p.x - x, p.y - y) >= 0.8);
    for (const strict of [true, false]) {
      for (let r = 0; r < gs * 0.75; r += 0.9) {
        const n = Math.max(1, Math.floor((2 * Math.PI * r) / 0.9));
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + Math.PI / 2, x = c + Math.cos(a) * r, y = c + Math.sin(a) * r;
          if (x > 0.5 && y > 0.5 && x < gs - 0.5 && y < gs - 0.5 && ok(x, y, strict)) return { x, y };
        }
      }
    }
    return s.nearestFree(c, c) || { x: c, y: c };
  }

  // Tout le monde qui entend cette personne, elle comprise.
  audienceOf(roomId, socketId) {
    const room = this.rooms.get(roomId), me = room && room.participants.get(socketId);
    if (!me) return [];
    const s = this.spaceOf(room);
    const people = [...room.participants].map(([id, p]) => ({ id, x: p.x, y: p.y, zone: s.zoneAt(p.x, p.y), stage: s.stageAt(p.x, p.y), broadcasting: p.broadcasting }));
    const groups = Space.clusters(people, room.audioRadius), speaker = people.find((p) => p.id === socketId), mine = groups.get(socketId);
    return people.filter((p) => p === speaker || Space.hearing(p, speaker, room.audioRadius, false, mine !== undefined && groups.get(p.id) === mine)).map((p) => p.id);
  }

  /* ================= Vues ================= */

  getRoomInfo(roomId) {
    const room = this.getRoom(roomId);
    if (!room) return null;
    return {
      id: room.id, name: room.name, environment: room.environment, gridSize: room.gridSize,
      participantCount: [...room.participants.values()].filter((p) => !p.disconnected).length,
      maxParticipants: CONSTANTS.MAX_PARTICIPANTS,
      closed: room.closed, locked: room.locked, hasPassword: !!room.password,
      inviteCode: room.inviteCode, createdAt: room.createdAt, audioRadius: room.audioRadius,
      theme: room.theme && room.theme.preset, annexes: room.annexes,
    };
  }

  // Ce que les autres voient d'une personne. Une seule liste de champs, pour
  // que rien ne se perde entre l'arrivée, la liste et le retour.
  publicParticipant(p) {
    return {
      socketId: p.socketId, pid: p.pid, pseudo: p.pseudo, colors: p.colors, accessory: p.accessory, hairStyle: p.hairStyle,
      x: p.x, y: p.y, direction: p.direction, isWalking: p.isWalking, pose: p.pose,
      role: p.role, isAdmin: p.isAdmin, owner: p.owner, isMuted: p.isMuted, muteLocked: p.muteLocked, status: p.status,
      handRaised: p.handRaised, videoMode: p.videoMode, broadcasting: p.broadcasting,
      disconnected: p.disconnected, joinOrder: p.joinOrder, joinedAt: p.joinedAt, lastAction: p.lastAction,
    };
  }

  getParticipantsList(roomId) {
    const room = this.rooms.get(roomId);
    return room ? [...room.participants.values()].map((p) => this.publicParticipant(p)) : [];
  }

  getAllSessions() {
    const now = Date.now();
    return [...this.rooms.values()].map((room) => {
      const participants = [...room.participants.values()].map((p) => ({
        pseudo: p.pseudo, role: p.role, isAdmin: p.isAdmin, disconnected: p.disconnected, videoMode: p.videoMode,
        joinedAt: p.joinedAt, connectedForMs: now - p.joinedAt,
      })).sort((a, b) => a.joinedAt - b.joinedAt);
      return {
        id: room.id, name: room.name, environment: room.environment, createdAt: room.createdAt, ageMs: now - room.createdAt,
        participantCount: participants.length, activeCount: participants.filter((p) => !p.disconnected).length,
        hasScreenShare: room.shares.size > 0, participants,
      };
    }).sort((a, b) => b.participantCount - a.participantCount || b.createdAt - a.createdAt);
  }

  /* ================= Droits et gestion de salle ================= */

  promoteAdmin(roomId, requesterId, targetId) {
    const { room, error } = this._admin(roomId, requesterId);
    if (error) return { error: this.rooms.has(roomId) && !this._person(roomId, requesterId) ? 'participant_not_found' : error };
    const target = room.participants.get(targetId);
    if (!target) return { error: 'participant_not_found' };
    if (target.isAdmin) return { error: 'already_admin' };
    target.isAdmin = true;
    this._persist(roomId);
    return { success: true, pseudo: target.pseudo };
  }

  demoteAdmin(roomId, requesterId, targetId) {
    const room = this.rooms.get(roomId);
    if (!room) return { error: 'room_not_found' };
    const requester = room.participants.get(requesterId), target = room.participants.get(targetId);
    if (!requester || !target) return { error: 'participant_not_found' };
    if (!requester.owner) return { error: 'not_creator' };
    if (target.role === 'creator') return { error: 'cannot_demote_creator' };
    target.isAdmin = target.owner = false;
    this._persist(roomId);
    return { success: true, pseudo: target.pseudo };
  }

  kickParticipant(roomId, requesterId, targetId, reason) {
    const room = this.rooms.get(roomId);
    if (!room) return { error: 'room_not_found' };
    const requester = room.participants.get(requesterId), target = room.participants.get(targetId);
    if (!requester || !target) return { error: 'participant_not_found' };
    if (!requester.isAdmin) return { error: 'not_admin' };
    if (target.role === 'creator' || (target.owner && !requester.owner)) return { error: 'cannot_kick_creator' };
    if (requesterId === targetId) return { error: 'cannot_kick_self' };
    if (target.clientId) room.kicked.set(target.clientId, Date.now() + 10 * 60000);
    return { success: true, participant: target, reason: text(reason, 200) || 'Un animateur vous a sorti de la salle' };
  }

  closeRoom(roomId, socketId) {
    const room = this.rooms.get(roomId);
    if (!room) return { error: 'room_not_found' };
    if (!this._person(roomId, socketId) || !this._person(roomId, socketId).owner) return { error: 'not_creator' };
    room.closed = true;
    this._persist(roomId);
    return { success: true };
  }

  updateRoomSettings(roomId, requesterId, patch) {
    const { room, error } = this._admin(roomId, requesterId);
    if (error) return { error };
    const out = {};
    if (patch.name !== undefined) {
      const name = text(patch.name, 60);
      if (!name) return { error: 'invalid_name' };
      out.name = room.name = name;
    }
    if (patch.locked !== undefined) out.locked = room.locked = !!patch.locked;
    if (patch.password !== undefined) {
      room.password = typeof patch.password === 'string' && patch.password ? patch.password.slice(0, 100) : null;
      out.hasPassword = !!room.password;
    }
    if (patch.audioRadius !== undefined) {
      out.audioRadius = room.audioRadius = clamp(num(patch.audioRadius, CONSTANTS.AUDIO_RADIUS), CONSTANTS.AUDIO_RADIUS_MIN, CONSTANTS.AUDIO_RADIUS_MAX);
    }
    this._persist(roomId);
    return { success: true, settings: out };
  }

  updateTheme(roomId, requesterId, data) {
    const { room, error } = this._admin(roomId, requesterId);
    if (error) return { error };
    for (const key of ['floorColor1', 'floorColor2', 'bgColor', 'glowColor', 'mode', 'preset']) {
      const v = data[key];
      if (v !== undefined && (v === null || (typeof v === 'string' && v.length <= 60))) room.theme[key] = v;
    }
    this._persist(roomId);
    return { success: true, theme: room.theme };
  }

  changeEnvironment(roomId, requesterId, env) {
    const { room, error } = this._admin(roomId, requesterId);
    if (error) return { error };
    if (!CONSTANTS.ENVIRONMENTS.includes(env)) return { error: 'invalid_environment' };
    room.environment = env;
    room.theme.floorColor1 = room.theme.floorColor2 = null;
    const parts = this._detachAnnexes(room);
    if (room.furnished) this._applyPreset(room);
    this._attachAnnexes(room, parts);
    this._unstick(room);
    this._persist(roomId);
    return { success: true };
  }

  resizeGrid(roomId, requesterId, newSize) {
    const { room, error } = this._admin(roomId, requesterId);
    if (error) return { error };
    const size = clamp(parseInt(newSize) || CONSTANTS.GRID_DEFAULT, CONSTANTS.GRID_MIN, CONSTANTS.GRID_MAX), oldSize = room.gridSize;
    const parts = this._detachAnnexes(room);
    room.gridSize = size;
    if (room.furnished) {
      if (!room.customized) this._applyPreset(room);
      else {
        for (const f of room.furniture) {
          const b = Space.footprint(f);
          f.x = clamp(f.x, 0, Math.max(0, size - b.w));
          f.y = clamp(f.y, 0, Math.max(0, size - b.h));
        }
        // Deux espaces poussés l'un sur l'autre : le mobilier de départ cède.
        room.furniture = room.furniture.filter((f) => !(String(f.id).startsWith('furn_init_') && Space.overlapsZone(room.furniture, f)));
      }
    }
    this._attachAnnexes(room, parts);
    const repositioned = this._unstick(room);
    this._persist(roomId);
    return { success: true, newSize: size, oldSize, repositioned };
  }

  // Personne ne reste coincé dans un meuble ou hors les murs.
  _unstick(room) {
    const s = this.spaceOf(room), moved = [];
    for (const [sid, p] of room.participants) {
      if (s.isFree(p.x, p.y)) continue;
      const q = s.nearestFree(p.x, p.y);
      if (q) { p.x = q.x; p.y = q.y; p.pose = 'stand'; moved.push(sid); }
    }
    return moved;
  }

  /* ================= Terrasse et salles de réunion ================= */

  // Met de côté chaque annexe avec son mobilier, repéré depuis son coin : la
  // grande salle peut changer de taille ou de plan sans rien emporter.
  _detachAnnexes(room) {
    const gs = room.gridSize;
    return room.annexes.map((annex) => {
      const b = Space.annexBox(annex, gs), items = room.furniture.filter((f) => Space.homeOf(f, gs, [annex]));
      room.furniture = room.furniture.filter((f) => !items.includes(f));
      return { annex, along: b.along, items: items.map((f) => ({ f, dx: f.x - b.x0, dy: f.y - b.y0 })), offset: annex.door - annex.at };
    });
  }

  _attachAnnexes(room, parts) {
    const gs = room.gridSize;
    for (const part of parts) {
      const { annex, items, offset } = part;
      const along = Math.min(Space.ANNEX_SIZES[annex.size].along, gs), fits = annex.at + along <= gs && annex.door <= gs - 1;
      // Même endroit si la porte y donne encore sur un passage libre.
      if (!fits || room.furniture.some((f) => Space.blocksDoor(f, gs, [annex]))) { const s = Space.annexSpot(room.furniture, gs, annex.side, annex.size, offset); annex.at = s.at; annex.door = s.door; }
      const b = Space.annexBox(annex, gs);
      for (const { f, dx, dy } of items) { f.x = b.x0 + dx; f.y = b.y0 + dy; }
      if (b.along === part.along) continue;
      // La pièce n'a plus la même longueur : elle est remeublée, ce qui a été ajouté reste.
      const fresh = Space.annexLayout(annex, gs), mine = items.map((i) => i.f).filter((f) => !f.id.startsWith('furn_' + annex.id + '_'));
      part.items = fresh.map((f) => ({ f }));
      for (const f of mine) { const { x, y } = Space.keepIn(f, gs, [annex]), at = Object.assign(f, { x, y }); part.items.push({ f: Space.relocate(at, part.items.map((i) => i.f), gs, [annex]) || at }); }
    }
    for (const { items } of parts) room.furniture.push(...items.map((i) => i.f));
    room.furniture = Space.freeDoors(room.furniture, gs, room.annexes);
    this._furnitureChanged(room);
  }

  // Le lieu comme au premier jour. Ce qui est écrit reste : chaque tableau rempli
  // retrouve un support du même type, ou garde le sien s'il n'y en a plus de libre.
  resetLayout(roomId, requesterId) {
    const { room, error } = this._admin(roomId, requesterId);
    if (error) return { error };
    const written = (f) => { const id = boardIdOf(f), wb = id && room.whiteboards.get(id); return !!wb && boardHasContent(wb); };
    const old = room.furniture.filter((f) => written(f) || room.tableNotes.has(f.id)), taken = new Set();
    const plan = Space.place('commun', CONSTANTS.GRID_DEFAULT), gs = CONSTANTS.GRID_DEFAULT;
    Object.assign(room, { environment: 'commun', gridSize: gs, annexes: plan.annexes, furniture: plan.furniture, furnished: true, customized: false });
    room.theme.floorColor1 = room.theme.floorColor2 = null;
    const host = (o, f, id) => { if (id !== 'wb_' + o.id) o.boardId = id; if (f.label) o.label = f.label; taken.add(o.id); };
    const rest = old.filter((f) => { const o = room.furniture.find((q) => q.id === f.id && q.type === f.type); if (o) host(o, f, boardIdOf(f)); return !o; });
    for (const f of rest) {
      const o = !room.tableNotes.has(f.id) && room.furniture.find((q) => q.type === f.type && !taken.has(q.id) && !written(q));
      if (o) { host(o, f, boardIdOf(f)); continue; }
      const at = Object.assign({}, f, Space.keepIn(f, gs, room.annexes)); delete at.home;
      room.furniture.push(Space.relocate(at, room.furniture, gs, room.annexes, gs) || at);
    }
    this._furnitureChanged(room);
    this._unstick(room);
    this._persist(roomId);
    return { success: true };
  }

  /* ================= Mobilier et espaces ================= */

  _cleanRotation(v) {
    const r = Math.round(num(Number(v), 0));
    return r % 15 === 0 ? ((r % 360) + 360) % 360 : 0;
  }

  addFurniture(roomId, requesterId, data) {
    const { room, error } = this._admin(roomId, requesterId);
    if (error) return { error };
    if (room.furniture.length >= CONSTANTS.MAX_FURNITURE_PER_ROOM) return { error: 'too_many_furniture' };
    if (!Object.hasOwn(Environments.furnitureTypes, String(data.type))) return { error: 'unknown_type' };
    const wanted = typeof data.id === 'string' && /^(furn|table)_[\w-]{1,80}$/.test(data.id) && !room.furniture.some((f) => f.id === data.id);
    const item = { id: wanted ? data.id : 'furn_' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'), type: data.type, rotation: 0 };
    const applied = this._applyFurniture(room, item, data);
    if (applied.error) return applied;
    if (typeof data.boardId === 'string') item.boardId = data.boardId.slice(0, 100);
    room.furniture.push(item);
    room.customized = true;
    this._furnitureChanged(room);
    this._persist(roomId);
    return { success: true, item };
  }

  // Une seule porte d'entrée pour déplacer, tourner, redimensionner, renommer, relier.
  updateFurniture(roomId, requesterId, furnitureId, patch) {
    const { room, error } = this._admin(roomId, requesterId);
    if (error) return { error };
    const item = room.furniture.find((f) => f.id === furnitureId);
    if (!item) return { error: 'not_found' };
    const next = Object.assign({}, item);
    const applied = this._applyFurniture(room, next, patch);
    if (applied.error) return Object.assign(applied, { item });
    Object.assign(item, next);
    if (!next.label) delete item.label;
    const changed = [item];
    if (patch.linkedDoorId !== undefined) changed.push(...this._linkDoor(room, item, patch.linkedDoorId));
    room.customized = true;
    this._furnitureChanged(room);
    this._persist(roomId);
    return { success: true, item, changed };
  }

  _applyFurniture(room, item, data) {
    const gs = room.gridSize, def = Environments.furnitureTypes[item.type];
    if (data.width !== undefined && def.isZone) item.width = clamp(Math.round(num(Number(data.width), def.width)), 2, 20);
    if (data.height !== undefined && def.isZone) item.height = clamp(Math.round(num(Number(data.height), def.height)), 2, 20);
    if (def.isPrivate) { item.width = Math.max(3, item.width || def.width); item.height = Math.max(3, item.height || def.height); }
    if (data.rotation !== undefined) item.rotation = this._cleanRotation(data.rotation);
    if (data.label !== undefined) item.label = text(data.label, 40) || undefined;
    if (data.door !== undefined) item.door = [0, 1, 2, 3].includes(data.door) ? data.door : undefined;
    if (data.x !== undefined || item.x === undefined) item.x = num(Number(data.x), 0);
    if (data.y !== undefined || item.y === undefined) item.y = num(Number(data.y), 0);
    const q = Space.keepIn(item, gs, room.annexes);
    item.x = Math.round(q.x * 4) / 4;
    item.y = Math.round(q.y * 4) / 4;
    if (Space.overlapsZone(room.furniture, item, gs, room.annexes)) return { error: 'zone_overlap' };
    if (['x', 'y', 'rotation', 'width', 'height', 'door', 'type'].some((k) => data[k] !== undefined) && Space.blocksDoor(item, gs, room.annexes)) return { error: 'door_blocked' };
    return {};
  }

  _linkDoor(room, door, targetId) {
    const changed = [];
    const unlink = (d) => { if (!d || !d.linkedDoorId) return; const o = room.furniture.find((f) => f.id === d.linkedDoorId); delete d.linkedDoorId; changed.push(d); if (o && o.linkedDoorId === d.id) { delete o.linkedDoorId; changed.push(o); } };
    unlink(door);
    const target = room.furniture.find((f) => f.id === targetId && f.type === 'door' && f.id !== door.id);
    if (target) { unlink(target); door.linkedDoorId = target.id; target.linkedDoorId = door.id; changed.push(target); }
    return changed;
  }

  removeFurniture(roomId, requesterId, furnitureId) {
    const { room, error } = this._admin(roomId, requesterId);
    if (error) return { error };
    if (typeof furnitureId !== 'string') return { error: 'invalid_id' };
    const item = room.furniture.find((f) => f.id === furnitureId) || null;
    if (item) {
      if (item.linkedDoorId) this._linkDoor(room, item, null);
      room.furniture = room.furniture.filter((f) => f !== item);
      room.customized = true;
      this._furnitureChanged(room);
      this._persist(roomId);
    }
    return { success: true, item };
  }

  /* ================= Tableaux ================= */

  _blankBoard(id) { return { id, title: null, template: null, strokes: [], texts: [], postits: [], images: [], activeUsers: new Set() }; }

  board(roomId, wbId, create) {
    const room = this.rooms.get(roomId);
    if (!room || typeof wbId !== 'string' || !wbId || wbId.length > 100) return null;
    let wb = room.whiteboards.get(wbId);
    if (!wb && create) {
      if (room.whiteboards.size >= CONSTANTS.MAX_WHITEBOARDS_PER_ROOM) return null;
      wb = this._blankBoard(wbId);
      room.whiteboards.set(wbId, wb);
    }
    return wb || null;
  }

  boardView(wb) { return { id: wb.id, title: wb.title, template: wb.template, strokes: wb.strokes, texts: wb.texts, postits: wb.postits.map(publicPostit), images: wb.images }; }

  // Ajoute ou met à jour un élément (trait, texte, post-it, image).
  putBoardItem(roomId, wbId, kind, item, author) {
    const caps = { strokes: CONSTANTS.MAX_WB_STROKES, texts: CONSTANTS.MAX_WB_TEXTS, postits: CONSTANTS.MAX_WB_POSTITS, images: CONSTANTS.MAX_WB_IMAGES };
    const cap = Object.hasOwn(caps, String(kind)) && caps[kind];
    const clean = cap && cleanBoardItem(kind, item);
    if (clean && kind === 'images' && !this.images.has(roomId, clean.file)) return null;
    const wb = clean && this.board(roomId, wbId, true);
    if (!wb) return null;
    const list = wb[kind], at = list.findIndex((o) => o.id === clean.id);
    if (at >= 0) {
      if (kind === 'postits') { clean.votes = list[at].votes || 0; clean.voters = list[at].voters; clean.pseudo = list[at].pseudo; }
      list[at] = clean;
    } else {
      if (list.length >= cap) {
        if (kind !== 'strokes') return null;
        list.splice(0, Math.ceil(cap * 0.1)); // un vieux trait cède la place
      }
      if (kind === 'postits') {
        // Un post-it supprimé puis remis (« annuler ») retrouve ses votes et son auteur.
        const old = wb.trash && wb.trash.get(clean.id);
        clean.votes = old ? old.votes || 0 : 0; if (old) { clean.voters = old.voters; clean.pseudo = old.pseudo; wb.trash.delete(clean.id); } else if (author) clean.pseudo = author;
      }
      list.push(clean);
    }
    this._persist(roomId);
    return kind === 'postits' ? publicPostit(clean) : clean;
  }

  removeBoardItem(roomId, wbId, kind, id) {
    const wb = this.board(roomId, wbId);
    if (!wb || !BOARD_KINDS.includes(kind)) return false;
    const gone = wb[kind].find((o) => o.id === id);
    if (!gone) return false;
    wb[kind] = wb[kind].filter((o) => o !== gone);
    if (kind === 'postits') { wb.trash = wb.trash || new Map(); wb.trash.set(id, gone); if (wb.trash.size > 300) wb.trash.delete(wb.trash.keys().next().value); }
    this._persist(roomId);
    return true;
  }

  // Déplace plusieurs éléments d'un coup : seul le décalage voyage.
  shiftBoardItems(roomId, wbId, refs, dx, dy) {
    const wb = this.board(roomId, wbId);
    if (!wb || !Array.isArray(refs) || !isFinite(dx) || !isFinite(dy)) return null;
    dx = clamp(Number(dx), -20000, 20000); dy = clamp(Number(dy), -20000, 20000);
    const moved = Space.shiftMany(wb, refs.slice(0, 1000), dx, dy);
    if (moved.length) this._persist(roomId);
    return { refs: moved, dx, dy };
  }

  // Vote par points : le serveur compte, personne ne dépasse son quota.
  voteBoardPostit(roomId, wbId, postitId, voter, delta) {
    const wb = this.board(roomId, wbId), p = wb && wb.postits.find((o) => o.id === postitId);
    if (!p) return { error: 'not_found' };
    const used = wb.postits.reduce((s, o) => s + ((o.voters && o.voters[voter]) || 0), 0);
    p.voters = p.voters || {};
    if (delta > 0) {
      if (used >= CONSTANTS.MAX_DOT_VOTES) return { error: 'no_votes_left', used };
      p.voters[voter] = (p.voters[voter] || 0) + 1;
      p.votes = (p.votes || 0) + 1;
    } else {
      if (!p.voters[voter]) return { error: 'nothing_to_remove', used };
      p.voters[voter]--;
      p.votes = Math.max(0, (p.votes || 0) - 1);
    }
    this._persist(roomId);
    return { success: true, postit: publicPostit(p), used: used + (delta > 0 ? 1 : -1) };
  }

  votesUsed(roomId, wbId, voter) {
    const wb = this.board(roomId, wbId);
    return wb ? wb.postits.reduce((s, o) => s + ((o.voters && o.voters[voter]) || 0), 0) : 0;
  }

  setBoardMeta(roomId, wbId, patch) {
    const wb = this.board(roomId, wbId, true);
    if (!wb) return null;
    if (patch.template !== undefined) wb.template = text(patch.template, 30) || null;
    if (patch.title !== undefined) wb.title = text(patch.title, 60) || null;
    this._persist(roomId);
    return { template: wb.template, title: wb.title };
  }

  clearWhiteboard(roomId, requesterId, wbId) {
    const { error } = this._admin(roomId, requesterId);
    if (error) return { error };
    const wb = this.board(roomId, wbId);
    if (!wb) return { error: 'whiteboard_not_found' };
    wb.strokes = []; wb.texts = []; wb.postits = []; wb.images = []; wb.trash = null;
    this._persist(roomId);
    return { success: true };
  }

  // Notes texte attachées à un espace ou une table.
  updateTableNotes(roomId, key, content) {
    const room = this.rooms.get(roomId);
    if (!room || typeof key !== 'string' || !key || key.length > 100 || typeof content !== 'string') return null;
    if (!room.tableNotes.has(key) && room.tableNotes.size >= 200) return null;
    const notes = { content: content.slice(0, CONSTANTS.MAX_TABLE_NOTES_LENGTH), lastUpdated: Date.now() };
    room.tableNotes.set(key, notes);
    this._persist(roomId);
    return notes;
  }

  getTableNotes(roomId, key) {
    const room = this.rooms.get(roomId);
    return (room && room.tableNotes.get(key)) || null;
  }

  /* ================= Votes ================= */

  createVote(roomId, requesterId, data) {
    const { room, error } = this._admin(roomId, requesterId);
    if (error) return { error };
    if (!text(data.question, 300)) return { error: 'invalid_question' };
    if (!Array.isArray(data.options) || data.options.length < 2 || data.options.length > 20) return { error: 'invalid_options' };
    // Les votes finis laissent la place, sinon une longue journée bloque tout.
    for (const [id, v] of room.votes) if (room.votes.size >= CONSTANTS.MAX_VOTES_PER_ROOM && !v.active) room.votes.delete(id);
    if (room.votes.size >= CONSTANTS.MAX_VOTES_PER_ROOM) return { error: 'too_many_votes' };
    const vote = {
      id: 'vote_' + room.nextVoteId++,
      question: text(data.question, 300),
      options: data.options.map((o) => ({ text: String(o || '').slice(0, 100), votes: 0 })),
      voters: new Map(), active: true, anonymous: data.anonymous !== false,
      duration: clamp(parseInt(data.duration) || 60, 5, 3600), createdAt: Date.now(),
    };
    room.votes.set(vote.id, vote);
    this._persist(roomId);
    return { success: true, vote: this.serializeVote(vote) };
  }

  castVote(roomId, socketId, voteId, optionIndex) {
    const room = this.rooms.get(roomId);
    if (!room) return { error: 'room_not_found' };
    const p = room.participants.get(socketId);
    const vote = typeof voteId === 'string' && room.votes.get(voteId);
    if (typeof voteId !== 'string') return { error: 'invalid_vote_id' };
    if (!vote || !vote.active) return { error: 'vote_not_found' };
    // L'identité suit la personne, pas la connexion : recharger ne redonne pas de voix.
    const voter = (p && p.clientId) || socketId;
    if (vote.voters.has(voter)) return { error: 'already_voted' };
    const idx = parseInt(optionIndex);
    if (!isFinite(idx) || idx < 0 || idx >= vote.options.length) return { error: 'invalid_option' };
    vote.options[idx].votes++;
    vote.voters.set(voter, idx);
    this._persist(roomId);
    return { success: true, results: this.serializeVote(vote) };
  }

  endVote(roomId, voteId) {
    const room = this.rooms.get(roomId), vote = room && room.votes.get(voteId);
    if (!vote) return null;
    vote.active = false;
    const out = this.serializeVote(vote);
    this._logVote(room, out); // le résultat reste, même quand tout le monde part
    this._persist(roomId);
    return out;
  }

  serializeVote(v) {
    return {
      id: v.id, question: v.question, options: v.options, anonymous: v.anonymous, totalVoters: v.voters.size, active: v.active,
      endsIn: v.active ? Math.max(0, v.duration - (Date.now() - v.createdAt) / 1000) : 0,
    };
  }

  /* ================= Minuteurs ================= */

  createTimer(roomId, requesterId, data) {
    const { room, error } = this._admin(roomId, requesterId);
    if (error) return { error };
    for (const [id, t] of room.timers) if (room.timers.size >= CONSTANTS.MAX_TIMERS_PER_ROOM && !t.running) room.timers.delete(id);
    if (room.timers.size >= CONSTANTS.MAX_TIMERS_PER_ROOM) return { error: 'too_many_timers' };
    const duration = clamp(Math.round(Number(data.duration) || 300), 5, 7200);
    const timer = {
      id: 'timer_' + room.nextTimerId++, label: text(data.label, 80) || null, kind: ['groups', 'step'].includes(data.kind) ? data.kind : null,
      duration, remaining: duration, running: true, paused: false, startedAt: Date.now(),
    };
    room.timers.set(timer.id, timer);
    this._persist(roomId);
    return { success: true, timer: this.serializeTimer(timer) };
  }

  // `remaining` est figé à la dernière reprise ; le temps écoulé depuis s'en déduit.
  timeLeft(t) { return !t.running ? 0 : t.paused ? t.remaining : Math.max(0, t.remaining - (Date.now() - t.startedAt) / 1000); }

  serializeTimer(t) { return { id: t.id, label: t.label, kind: t.kind || null, duration: t.duration, remaining: this.timeLeft(t), running: t.running, paused: t.paused }; }

  _timer(roomId, requesterId, timerId) {
    const { room, error } = this._admin(roomId, requesterId);
    if (error) return { error };
    if (typeof timerId !== 'string') return { error: 'invalid_timer_id' };
    const timer = room.timers.get(timerId);
    return timer ? { room, timer } : { error: 'not_found' };
  }

  pauseTimer(roomId, requesterId, timerId) {
    const { timer, error } = this._timer(roomId, requesterId, timerId);
    if (error) return { error };
    if (!timer.running) return { error: 'timer_not_running' };
    if (timer.paused) timer.startedAt = Date.now(); else timer.remaining = this.timeLeft(timer);
    timer.paused = !timer.paused;
    this._persist(roomId);
    return { success: true, timer: this.serializeTimer(timer) };
  }

  extendTimer(roomId, requesterId, timerId, seconds) {
    const { timer, error } = this._timer(roomId, requesterId, timerId);
    if (error) return { error };
    if (!timer.running) return { error: 'timer_not_running' };
    const add = clamp(Math.round(num(seconds, 60)), -3600, 3600);
    timer.remaining = clamp(this.timeLeft(timer) + add, 1, 7200);
    timer.duration = Math.max(timer.duration, timer.remaining);
    timer.startedAt = Date.now();
    this._persist(roomId);
    return { success: true, timer: this.serializeTimer(timer) };
  }

  cancelTimer(roomId, requesterId, timerId) {
    const { room, error } = this._timer(roomId, requesterId, timerId);
    if (error) return { error };
    room.timers.delete(timerId);
    this._persist(roomId);
    return { success: true };
  }

  /* ================= Personnes : main, micro, statut ================= */

  toggleRaisedHand(roomId, socketId) {
    const p = this._person(roomId, socketId);
    if (!p) return null;
    p.handRaised = !p.handRaised;
    const hands = this.rooms.get(roomId).raisedHands;
    if (p.handRaised) hands.set(socketId, { pseudo: p.pseudo, time: Date.now() }); else hands.delete(socketId);
    return { handRaised: p.handRaised, pseudo: p.pseudo };
  }

  lowerAllHands(roomId, requesterId) {
    const { room, error } = this._admin(roomId, requesterId);
    if (error) return { error };
    for (const p of room.participants.values()) p.handRaised = false;
    room.raisedHands.clear();
    return { success: true };
  }

  setMuted(roomId, socketId, muted) {
    const p = this._person(roomId, socketId);
    if (!p) return null;
    p.isMuted = !!muted || p.muteLocked;
    return { isMuted: p.isMuted };
  }

  setMuteLock(roomId, requesterId, targetId, locked) {
    const { room, error } = this._admin(roomId, requesterId);
    if (error) return { error };
    const t = room.participants.get(targetId);
    if (!t) return { error: 'not_found' };
    if ((t.role === 'creator' || t.owner) && targetId !== requesterId) return { error: 'cannot_mute_creator' };
    t.muteLocked = !!locked;
    if (t.muteLocked) t.isMuted = true;
    this._persist(roomId);
    return { success: true, locked: t.muteLocked, isMuted: t.isMuted };
  }

  muteAll(roomId, requesterId) {
    const { room, error } = this._admin(roomId, requesterId);
    if (error) return { error };
    const muted = [];
    for (const [sid, p] of room.participants) if (sid !== requesterId) { p.isMuted = true; muted.push(sid); }
    return { success: true, muted };
  }

  setVideoMode(roomId, socketId, enabled) {
    const p = this._person(roomId, socketId);
    if (!p) return null;
    p.videoMode = !!enabled;
    return { videoMode: p.videoMode, pseudo: p.pseudo };
  }

  // Changer de prénom ou de tenue sans sortir de la salle.
  updateProfile(roomId, socketId, data) {
    const p = this._person(roomId, socketId);
    if (!p) return { error: 'not_in_room' };
    p.pseudo = text(String(data.pseudo || ''), 30) || p.pseudo;
    Object.assign(p.colors, cleanColors(data.colors, p.colors));
    if (typeof data.accessory === 'string' && data.accessory.length <= 30) p.accessory = data.accessory;
    if (HAIR_STYLES.includes(data.hairStyle)) p.hairStyle = data.hairStyle;
    return { success: true, profile: { socketId, pseudo: p.pseudo, colors: p.colors, accessory: p.accessory, hairStyle: p.hairStyle } };
  }

  setParticipantStatus(roomId, socketId, status) {
    if (!this.rooms.has(roomId)) return { error: 'room_not_found' };
    const p = this._person(roomId, socketId);
    if (!p) return { error: 'not_in_room' };
    p.status = typeof status === 'string' && status ? status.slice(0, 8) : null;
    return { success: true, status: p.status };
  }

  setBroadcasting(roomId, socketId, on) {
    const p = this._person(roomId, socketId);
    if (!p || (on && !p.isAdmin)) return null;
    p.broadcasting = !!on;
    return { broadcasting: p.broadcasting };
  }

  /* ================= Partages d'écran ================= */

  startShare(roomId, socketId, data) {
    const p = this._person(roomId, socketId);
    if (!p) return { error: 'not_in_room' };
    const room = this.rooms.get(roomId), stage = !!this.spaceOf(room).stageAt(p.x, p.y), b = this.spaceOf(room).bounds;
    const share = {
      socketId, pseudo: p.pseudo,
      // Montrer à toute la salle, c'est pour l'animateur ou celui qui est sur l'estrade.
      scope: data && data.scope === 'room' && (p.isAdmin || stage) ? 'room' : 'group',
      screenId: data && typeof data.screenId === 'string' && room.furniture.some((f) => f.id === data.screenId) ? data.screenId : null,
      x: clamp(num(data && data.x, p.x), b.x0, b.x1), y: clamp(num(data && data.y, p.y), b.y0, b.y1),
      rotation: num(data && data.rotation, 0),
    };
    room.shares.set(socketId, share);
    return { success: true, share };
  }

  stopShare(roomId, socketId) {
    const room = this.rooms.get(roomId);
    return !!(room && room.shares.delete(socketId));
  }

  /* ================= Chat, invitations, chiffres ================= */

  addChatMessage(roomId, socketId, body, scope) {
    const p = this._person(roomId, socketId);
    const msg = p && { id: crypto.randomBytes(5).toString('hex'), socketId, pseudo: p.pseudo, text: String(body || '').trim().slice(0, 500), scope: scope === 'group' ? 'group' : 'room', timestamp: Date.now() };
    if (!msg || !msg.text) return null;
    const room = this.rooms.get(roomId);
    if (msg.scope === 'room') { // une conversation de groupe reste dans le groupe
      room.chatHistory.push(msg);
      if (room.chatHistory.length > CONSTANTS.MAX_CHAT_MESSAGES_STORED) room.chatHistory = room.chatHistory.slice(-CONSTANTS.MAX_CHAT_MESSAGES_STORED);
      this._persist(roomId);
    }
    room.stats.messagesSent++;
    p.lastAction = Date.now();
    return msg;
  }

  incrementStat(roomId, name) {
    const room = this.rooms.get(roomId);
    if (room && typeof room.stats[name] === 'number') room.stats[name]++;
  }

  _generateInviteCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sans I, O, 0, 1
    return [...crypto.randomBytes(CONSTANTS.INVITE_CODE_LENGTH)].map((b) => chars[b % chars.length]).join('');
  }

  findRoomByInviteCode(code) {
    if (typeof code !== 'string') return null;
    const wanted = code.toUpperCase().trim();
    if (wanted.length !== CONSTANTS.INVITE_CODE_LENGTH) return null;
    for (const [id, room] of this.rooms) if (room.inviteCode === wanted && !room.closed) return id;
    // Une salle endormie garde son code.
    return this.persistence.enabled ? this.persistence.find((s) => s.inviteCode === wanted && !s.closed) : null;
  }

  destroy() {
    clearInterval(this._sweepInterval);
    clearInterval(this._autosaveInterval);
    for (const t of this._cleanupTimers.values()) clearTimeout(t);
    this._cleanupTimers.clear();
    this.persistence.flushAll();
  }
}

Seance.install(RoomManager);

/* ================= Aides ================= */

const BOARD_KINDS = ['strokes', 'texts', 'postits', 'images'];

// Un meuble-tableau et son contenu.
function boardIdOf(item) {
  const def = Environments.furnitureTypes[item.type];
  return def && (def.isBoard || def.isWorkTable) ? item.boardId || 'wb_' + item.id : null;
}

const boardHasContent = (wb) => BOARD_KINDS.some((k) => wb[k].length);
function publicPostit(p) { const { voters, ...rest } = p; return rest; }

// Ne garde que des champs connus et bornés : un client bricolé ne peut ni
// gonfler la mémoire ni glisser du HTML chez les autres.
function cleanColors(colors, fallback) {
  const out = {};
  for (const key of Object.keys(CONSTANTS.DEFAULT_COLORS)) {
    const v = colors && colors[key];
    out[key] = typeof v === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(v) ? v : fallback[key];
  }
  return out;
}

function cleanBoardItem(kind, it) {
  if (!it || typeof it !== 'object') return null;
  const id = typeof it.id === 'string' && it.id ? it.id.slice(0, 60) : 'i_' + crypto.randomBytes(6).toString('hex');
  const n = (v, d) => Math.round(clamp(num(v, d || 0), -20000, 20000) * 10) / 10;
  const color = (v, d) => (typeof v === 'string' && /^(#[0-9a-fA-F]{3,8}|rgba?\([\d., ]{5,40}\))$/.test(v) ? v : d);
  if (kind === 'postits') {
    return { id, text: String(it.text || '').slice(0, 1000), x: n(it.x), y: n(it.y), w: clamp(n(it.w, 180), 100, 800), h: clamp(n(it.h, 150), 80, 800), color: color(it.color, '#FFE066'), pseudo: String(it.pseudo || '').slice(0, 30), votes: 0 };
  }
  if (kind === 'images') return typeof it.file === 'string' && IMAGE_NAME.test(it.file) ? { id, file: it.file, x: n(it.x), y: n(it.y), w: clamp(n(it.w, 400), 20, 6000), h: clamp(n(it.h, 300), 20, 6000), locked: it.locked ? true : undefined, pseudo: String(it.pseudo || '').slice(0, 30) } : null;
  if (kind === 'texts') return { id, text: String(it.text || '').slice(0, 1000), x: n(it.x), y: n(it.y), size: clamp(n(it.size, 28), 10, 120), color: color(it.color, '#1d2138') };
  const base = { id, type: ['pen', 'shape', 'circle'].includes(it.type) ? it.type : 'pen', color: color(it.color, '#1d2138'), width: clamp(num(it.width, 3), 1, 60) };
  if (it.pseudo) base.pseudo = String(it.pseudo).slice(0, 30);
  if (base.type === 'shape') return Object.assign(base, { shape: ['rect', 'ellipse', 'arrow', 'line'].includes(it.shape) ? it.shape : 'rect', x: n(it.x), y: n(it.y), w: n(it.w), h: n(it.h) });
  if (base.type === 'circle') { const c = it.circle || {}; return Object.assign(base, { circle: { cx: n(c.cx), cy: n(c.cy), rx: n(c.rx), ry: n(c.ry), label: String(c.label || '').slice(0, 60) } }); }
  const points = (Array.isArray(it.points) ? it.points : []).slice(0, 4000).map((p) => ({ x: n(p && p.x), y: n(p && p.y) }));
  return Object.assign(base, { points });
}

const instance = new RoomManager();
instance.RoomManager = RoomManager;
instance.boardIdOf = boardIdOf;
module.exports = instance;
