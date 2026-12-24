// Temps réel : tout ce qui passe par Socket.io.
//
// Règle d'or : aucun message, même mal formé, ne peut faire tomber le serveur.
// `on()` garantit des données objet, un rappel toujours appelable et un
// try/catch autour de chaque gestionnaire.

const CONSTANTS = require('../shared/constants');
const { boardIdOf } = require('./room-manager');

const SIGNAL_MAX = 200000;

function makeRateLimiter() {
  const buckets = new Map();
  return (key, perSecond) => {
    const now = Date.now();
    let b = buckets.get(key);
    if (!b || now >= b.resetAt) buckets.set(key, (b = { count: 0, resetAt: now + 1000 }));
    return ++b.count <= perSecond;
  };
}

module.exports = function mountRealtime(io, rm) {
  const voteTimeouts = new Map();  // salle/vote → fin automatique
  const timerTimeouts = new Map(); // salle/minuteur → gong

  const stop = (map, key) => { clearTimeout(map.get(key)); map.delete(key); };

  function armTimer(roomId, timerId) {
    const key = roomId + '/' + timerId;
    stop(timerTimeouts, key);
    const room = rm.rooms.get(roomId), t = room && room.timers.get(timerId);
    if (!t || !t.running || t.paused) return;
    timerTimeouts.set(key, setTimeout(() => {
      timerTimeouts.delete(key);
      t.running = false;
      io.to(roomId).emit('timer-ended', { timerId });
    }, rm.timeLeft(t) * 1000).unref());
  }

  function endVote(roomId, voteId) {
    stop(voteTimeouts, roomId + '/' + voteId);
    const results = rm.endVote(roomId, voteId);
    if (results) { io.to(roomId).emit('vote-ended', results); logged(roomId, voteId); }
    return results;
  }
  // Le résultat gardé rejoint la liste chez tout le monde.
  function logged(roomId, id) { const v = rm.rooms.get(roomId).voteLog.find((o) => o.id === id); if (v) io.to(roomId).emit('vote-logged', v); }
  function armVote(room, v) { voteTimeouts.set(room.id + '/' + v.id, setTimeout(() => endVote(room.id, v.id), rm.serializeVote(v).endsIn * 1000).unref()); }

  // Une salle relue sur le disque retrouve son vote et son minuteur en cours.
  function wakeRoom(room) {
    for (const v of room.votes.values()) if (v.active) armVote(room, v);
    for (const id of room.timers.keys()) armTimer(room.id, id);
  }

  function releaseRoom(room) {
    for (const id of room.votes.keys()) stop(voteTimeouts, room.id + '/' + id);
    for (const id of room.timers.keys()) stop(timerTimeouts, room.id + '/' + id);
  }

  io.on('connection', (socket) => {
    let roomId = null;
    const allow = makeRateLimiter();

    function on(event, handler, opts) {
      opts = opts || {};
      socket.on(event, (data, ack) => {
        if (typeof data === 'function') { ack = data; data = {}; }
        const reply = typeof ack === 'function' ? ack : () => {};
        if (!data || typeof data !== 'object') data = {};
        if (!opts.outside && !roomId) return reply({ error: 'not_in_room' });
        if (opts.rate !== false && !allow(opts.bucket || event, opts.rate || CONSTANTS.RATE_LIMIT_GENERIC)) return reply({ error: 'too_fast' });
        try {
          const out = handler(data, reply);
          if (out !== undefined) reply(out);
        } catch (e) {
          console.error('[temps réel]', event, e.message);
          reply({ error: 'server_error' });
        }
      });
    }

    const me = () => { const r = rm.rooms.get(roomId); return r && r.participants.get(socket.id); };
    const all = (event, data) => io.to(roomId).emit(event, data);
    const others = (event, data) => socket.to(roomId).emit(event, data);
    const inRoom = (sid) => { const r = rm.rooms.get(roomId); return typeof sid === 'string' && !!(r && r.participants.has(sid)); };
    const toAdmins = (event, data) => { for (const p of rm.rooms.get(roomId).participants.values()) if (p.isAdmin) io.to(p.socketId).emit(event, data); };
    // Chacun sait à quelle étape on en est ; les animateurs voient tout le déroulé.
    const sendAgenda = () => { const r = rm.rooms.get(roomId); all('agenda', rm.agendaView(r)); toAdmins('agenda', rm.agendaView(r, true)); };
    const cancelled = (id) => { if (id) { stop(timerTimeouts, roomId + '/' + id); all('timer-cancelled', { timerId: id }); } };
    const relay = (sid, event, data) => { if (inRoom(sid)) io.to(sid).emit(event, Object.assign(data, { from: socket.id })); };

    function leave() {
      if (!roomId) return;
      const p = rm.leaveRoom(roomId, socket.id);
      if (p) others('participant-left', { socketId: socket.id, pseudo: p.pseudo });
      socket.leave(roomId);
      roomId = null;
    }

    // Écarte une connexion de la salle depuis l'extérieur (exclusion, doublon).
    socket.data.detach = () => { if (roomId) { socket.leave(roomId); roomId = null; } };
    const detach = (sid, event, data) => {
      const s = io.sockets.sockets.get(sid);
      if (!s) return;
      s.emit(event, data);
      if (s.data.detach) s.data.detach();
    };

    /* ---- Entrer, sortir ---- */

    on('join-room', (d) => {
      leave();
      const room = typeof d.roomId === 'string' && d.roomId.length <= 64 ? rm.getRoom(d.roomId) : null;
      if (!room) return { error: 'room_not_found' };
      rm.furnish(room);
      const spawn = rm.findSpawnPosition(room.id);
      const r = rm.joinRoom(room.id, socket.id, Object.assign({}, d, spawn, { isCreator: false }));
      if (r.error) return r;
      // On retrouve sa place d'avant, sauf si on y a posé un meuble entre-temps.
      const s = rm.spaceOf(room), p = r.participant;
      if (!s.isFree(p.x, p.y)) Object.assign(p, s.nearestFree(p.x, p.y) || spawn);

      roomId = room.id;
      socket.join(roomId);
      if (r.replaced) {
        others('participant-left', { socketId: r.replaced, replacedBy: socket.id });
        detach(r.replaced, 'replaced', {});
      }
      others('participant-joined', Object.assign(rm.publicParticipant(p), { returning: r.returning }));
      return {
        success: true,
        you: rm.publicParticipant(p),
        room: r.room,
        participants: rm.getParticipantsList(roomId).filter((o) => o.socketId !== socket.id),
        annexes: room.annexes,
        furniture: room.furniture,
        theme: r.theme,
        chat: r.chat,
        shares: [...room.shares.values()],
        votes: [...room.votes.values()].filter((v) => v.active).map((v) => rm.serializeVote(v)),
        timers: [...room.timers.values()].filter((t) => t.running).map((t) => rm.serializeTimer(t)),
        creatorToken: r.creatorToken,
        staleKey: r.staleKey,
        uploadKey: p.uploadKey,
        voteLog: room.voteLog,
        // Ce que j'ai déjà répondu : après un rechargement, ma réponse est toujours cochée.
        voted: Object.fromEntries([...room.votes.values()].filter((v) => v.active && v.voters.has(p.clientId || socket.id)).map((v) => [v.id, v.voters.get(p.clientId || socket.id)])),
        brief: room.brief,
        agenda: rm.agendaView(room, p.isAdmin),
        debate: room.debate,
        decisions: room.decisions,
        groupSets: p.isAdmin ? room.groupSets : [],
      };
    }, { outside: true });

    on('leave-room', () => { leave(); return { success: true }; }, { outside: true });

    socket.on('disconnect', () => {
      if (!roomId) return;
      const id = roomId, sid = socket.id;
      const p = rm.markDisconnected(id, sid);
      if (!p) return;
      others('share-stopped', { socketId: sid });
      others('participant-disconnected', { socketId: sid, pseudo: p.pseudo });
      setTimeout(() => {
        const r = rm.rooms.get(id), q = r && r.participants.get(sid);
        if (q && q.disconnected) { rm.leaveRoom(id, sid); io.to(id).emit('participant-left', { socketId: sid, pseudo: q.pseudo }); }
      }, CONSTANTS.RECONNECT_TIMEOUT).unref();
    });

    on('position-update', (d) => {
      const p = rm.updatePosition(roomId, socket.id, d);
      if (p) others('participant-moved', { socketId: socket.id, x: p.x, y: p.y, direction: p.direction, isWalking: p.isWalking, pose: p.pose });
    }, { rate: CONSTANTS.RATE_LIMIT_POSITION });

    on('ping-measure', () => ({ ok: true }), { outside: true });

    /* ---- Voix, caméra, écrans : le serveur ne fait que passer les messages ---- */

    on('rtc-signal', (d) => {
      if (JSON.stringify(d.data || null).length > SIGNAL_MAX) return;
      relay(d.to, 'rtc-signal', { data: d.data });
    }, { rate: 400 });

    on('share-start', (d) => {
      const r = rm.startShare(roomId, socket.id, d);
      if (r.success) all('share-started', r.share);
      return r;
    });
    on('share-stop', () => {
      if (rm.stopShare(roomId, socket.id)) all('share-stopped', { socketId: socket.id });
      return { success: true };
    });

    on('speaking-changed', (d) => { socket.volatile.to(roomId).emit('participant-speaking-changed', { socketId: socket.id, speaking: !!d.speaking }); });

    on('mute-changed', (d) => {
      const r = rm.setMuted(roomId, socket.id, d.muted);
      if (!r) return;
      others('participant-mute-changed', { socketId: socket.id, muted: r.isMuted, locked: me().muteLocked });
      if (r.isMuted && !d.muted) socket.emit('force-muted', { locked: true });
      return { isMuted: r.isMuted };
    });

    on('set-video-mode', (d) => {
      const r = rm.setVideoMode(roomId, socket.id, d.enabled);
      if (r) all('participant-video-mode-changed', { socketId: socket.id, videoMode: r.videoMode });
    });

    on('broadcast', (d) => {
      const r = rm.setBroadcasting(roomId, socket.id, d.on);
      if (r) all('participant-broadcast-changed', { socketId: socket.id, broadcasting: r.broadcasting });
      return r || { error: 'not_admin' };
    });

    /* ---- Droits ---- */

    on('promote-admin', (d) => {
      const r = rm.promoteAdmin(roomId, socket.id, d.targetSocketId);
      if (r.success) {
        all('role-changed', { socketId: d.targetSocketId, isAdmin: true, pseudo: r.pseudo });
        const room = rm.rooms.get(roomId); io.to(d.targetSocketId).emit('agenda', rm.agendaView(room, true)); io.to(d.targetSocketId).emit('group-sets', { sets: room.groupSets });
      }
      return r;
    });
    on('demote-admin', (d) => {
      const r = rm.demoteAdmin(roomId, socket.id, d.targetSocketId);
      if (r.success) all('role-changed', { socketId: d.targetSocketId, isAdmin: false, owner: false, pseudo: r.pseudo });
      return r;
    });
    on('kick-participant', (d) => {
      const r = rm.kickParticipant(roomId, socket.id, d.targetSocketId, d.reason);
      if (r.error) return r;
      rm.leaveRoom(roomId, d.targetSocketId);
      detach(d.targetSocketId, 'kicked', { reason: r.reason });
      all('participant-left', { socketId: d.targetSocketId, pseudo: r.participant.pseudo, kicked: true });
      return { success: true };
    });
    // Le lien d'animation : seuls ceux qui tiennent la salle le voient et le changent.
    on('host-link', () => { const key = rm.hostKeyOf(roomId, socket.id); return key ? { success: true, hostKey: key } : { error: 'not_creator' }; });
    on('renew-host-link', () => {
      const r = rm.renewHostKey(roomId, socket.id);
      if (r.success) for (const sid of r.changed) all('role-changed', { socketId: sid, isAdmin: true, owner: false, quiet: true });
      return r.success ? { success: true, hostKey: r.hostKey } : r;
    });
    on('close-room', () => {
      const r = rm.closeRoom(roomId, socket.id);
      if (r.error) return r;
      all('room-closed', { reason: 'L\'organisateur a fermé la salle.' });
      for (const sid of [...rm.rooms.get(roomId).participants.keys()]) {
        rm.leaveRoom(roomId, sid);
        const s = io.sockets.sockets.get(sid);
        if (s && s !== socket && s.data.detach) s.data.detach();
      }
      socket.data.detach();
      return { success: true };
    });
    on('update-room', (d) => {
      const r = rm.updateRoomSettings(roomId, socket.id, d);
      if (r.success) all('room-updated', r.settings);
      return r;
    });
    on('set-participant-muted', (d) => {
      const r = rm.setMuteLock(roomId, socket.id, d.socketId, d.locked);
      if (r.error) return r;
      io.to(d.socketId).emit(r.locked ? 'force-muted' : 'mute-unlocked', { locked: r.locked });
      all('participant-mute-changed', { socketId: d.socketId, muted: r.isMuted, locked: r.locked });
      return r;
    });
    on('mute-all', () => {
      const r = rm.muteAll(roomId, socket.id);
      if (r.error) return r;
      for (const sid of r.muted) { io.to(sid).emit('force-muted', { locked: false }); all('participant-mute-changed', { socketId: sid, muted: true, locked: false }); }
      return r;
    });

    /* ---- La salle : thème, plan, mobilier ---- */

    on('update-theme', (d) => {
      const r = rm.updateTheme(roomId, socket.id, d);
      if (r.success) all('theme-changed', r.theme);
      return r;
    });

    const layout = () => {
      const r = rm.rooms.get(roomId);
      all('layout-changed', { environment: r.environment, gridSize: r.gridSize, annexes: r.annexes, furniture: r.furniture, theme: r.theme });
      for (const [sid, p] of r.participants) io.to(sid).emit('force-moved', { x: p.x, y: p.y, quiet: true });
    };
    on('reset-layout', () => { const r = rm.resetLayout(roomId, socket.id); if (r.success) layout(); return r; });
    on('change-environment', (d) => { const r = rm.changeEnvironment(roomId, socket.id, d.environment); if (r.success) layout(); return r; });
    on('resize-grid', (d) => { const r = rm.resizeGrid(roomId, socket.id, d.size); if (r.success) layout(); return r; });

    on('add-furniture', (d) => {
      const r = rm.addFurniture(roomId, socket.id, d);
      if (r.success) all('furniture-changed', { items: [r.item] });
      return r;
    });
    on('update-furniture', (d) => {
      const r = rm.updateFurniture(roomId, socket.id, d.id, d.patch && typeof d.patch === 'object' ? d.patch : {});
      if (r.success) all('furniture-changed', { items: r.changed });
      return r;
    }, { rate: 40 });
    on('remove-furniture', (d) => {
      const r = rm.removeFurniture(roomId, socket.id, d.id);
      if (r.success && r.item) all('furniture-removed', { id: r.item.id });
      return r;
    });

    /* ---- Tableaux ---- */

    const boardEvent = (event, d, extra) => others(event, Object.assign({ boardId: d.boardId, from: socket.id }, extra));

    // Contenu seul, pour l'afficher sur le tableau dans la salle.
    on('board-peek', (d) => {
      const wb = rm.board(roomId, d.boardId);
      return { success: true, board: wb ? rm.boardView(wb) : null };
    }, { rate: 100 });
    on('board-open', (d) => {
      const wb = rm.board(roomId, d.boardId, true);
      if (!wb) return { error: 'too_many_whiteboards' };
      wb.activeUsers.add(socket.id);
      all('board-users', { boardId: wb.id, users: [...wb.activeUsers] });
      const p = me();
      return { success: true, board: rm.boardView(wb), users: [...wb.activeUsers], votesUsed: rm.votesUsed(roomId, wb.id, p.clientId || socket.id) };
    });
    on('board-close', (d) => {
      const wb = rm.board(roomId, d.boardId);
      if (!wb) return;
      wb.activeUsers.delete(socket.id);
      all('board-users', { boardId: wb.id, users: [...wb.activeUsers] });
    });
    on('board-put', (d) => {
      const p = me();
      const item = rm.putBoardItem(roomId, d.boardId, d.kind, d.item, p && p.pseudo);
      if (!item) return { error: 'refused' };
      boardEvent('board-put', d, { kind: d.kind, item });
      return { success: true, item };
    }, { rate: CONSTANTS.RATE_LIMIT_STROKE });
    on('board-remove', (d) => {
      if (rm.removeBoardItem(roomId, d.boardId, d.kind, d.id)) boardEvent('board-remove', d, { kind: d.kind, id: d.id });
      return { success: true };
    }, { rate: CONSTANTS.RATE_LIMIT_STROKE });
    on('board-vote', (d) => {
      const p = me();
      const r = rm.voteBoardPostit(roomId, d.boardId, d.id, p.clientId || socket.id, d.delta < 0 ? -1 : 1);
      if (r.success) all('board-put', { boardId: d.boardId, kind: 'postits', item: r.postit });
      return r;
    });
    on('board-meta', (d) => {
      const m = rm.setBoardMeta(roomId, d.boardId, d);
      if (m) all('board-meta', Object.assign({ boardId: d.boardId }, m));
      return m ? { success: true } : { error: 'refused' };
    });
    on('board-clear', (d) => {
      const r = rm.clearWhiteboard(roomId, socket.id, d.boardId);
      if (r.success) all('board-cleared', { boardId: d.boardId });
      return r;
    });
    // Plusieurs éléments d'un coup : un seul message, un seul effet chez les autres.
    on('board-shift', (d) => {
      const r = rm.shiftBoardItems(roomId, d.boardId, d.refs, d.dx, d.dy);
      if (!r) return { error: 'refused' };
      if (r.refs.length) boardEvent('board-shift', d, r);
      return { success: true };
    }, { rate: CONSTANTS.RATE_LIMIT_STROKE });
    on('board-put-many', (d) => {
      const p = me(), items = [];
      for (const q of (Array.isArray(d.items) ? d.items : []).slice(0, 1000)) { const item = q && rm.putBoardItem(roomId, d.boardId, q.kind, q.item, p && p.pseudo); if (item) items.push({ kind: q.kind, item }); }
      if (items.length) boardEvent('board-put-many', d, { items });
      return items.length ? { success: true, items } : { error: 'refused' };
    });
    on('board-remove-many', (d) => {
      const refs = (Array.isArray(d.refs) ? d.refs : []).slice(0, 1000).filter((q) => q && rm.removeBoardItem(roomId, d.boardId, q.kind, q.id)).map((q) => ({ kind: q.kind, id: q.id }));
      if (refs.length) boardEvent('board-remove-many', d, { refs });
      return { success: true };
    });
    // Curseurs et traits en cours : éphémères, perdus sans regret si le réseau rame.
    on('board-live', (d) => {
      const r = rm.rooms.get(roomId), wb = r && r.whiteboards.get(d.boardId);
      if (!wb || JSON.stringify(d).length > 20000) return;
      for (const sid of wb.activeUsers) if (sid !== socket.id) io.to(sid).volatile.emit('board-live', { boardId: d.boardId, from: socket.id, x: d.x, y: d.y, stroke: d.stroke || null });
    }, { rate: 40 });

    on('get-notes', (d) => ({ success: true, notes: rm.getTableNotes(roomId, d.key) }));
    on('update-notes', (d) => {
      const n = rm.updateTableNotes(roomId, d.key, d.content);
      if (n) others('notes-updated', { key: d.key, content: n.content, from: socket.id });
      return n ? { success: true } : { error: 'refused' };
    });

    /* ---- Animer : votes, minuteur, mains, effets ---- */

    on('create-vote', (d) => {
      const r = rm.createVote(roomId, socket.id, d);
      if (r.error) return r;
      all('vote-created', r.vote);
      const room = rm.rooms.get(roomId); armVote(room, room.votes.get(r.vote.id));
      return r;
    });
    on('cast-vote', (d) => {
      const r = rm.castVote(roomId, socket.id, d.voteId, d.optionIndex);
      if (r.success) all('vote-updated', r.results);
      return r;
    });
    on('end-vote', (d) => {
      const p = me();
      if (!p || !p.isAdmin) return { error: 'not_admin' };
      return endVote(roomId, d.voteId) ? { success: true } : { error: 'not_found' };
    });

    on('create-timer', (d) => {
      const r = rm.createTimer(roomId, socket.id, d);
      if (r.success) { all('timer-changed', r.timer); armTimer(roomId, r.timer.id); }
      return r;
    });
    for (const [event, fn] of [
      ['pause-timer', (d) => rm.pauseTimer(roomId, socket.id, d.timerId)],
      ['extend-timer', (d) => rm.extendTimer(roomId, socket.id, d.timerId, d.seconds)],
    ]) {
      on(event, (d) => {
        const r = fn(d);
        if (r.success) { all('timer-changed', r.timer); armTimer(roomId, d.timerId); }
        return r;
      });
    }
    on('cancel-timer', (d) => {
      const r = rm.cancelTimer(roomId, socket.id, d.timerId);
      if (r.success) { stop(timerTimeouts, roomId + '/' + d.timerId); all('timer-cancelled', { timerId: d.timerId }); }
      return r;
    });

    /* ---- La séance : consigne, déroulé, groupes, débat, décisions ---- */

    on('forget-vote', (d) => { const r = rm.forgetVote(roomId, socket.id, d.id); if (r.success) all('vote-forgotten', { id: d.id }); return r; });
    on('set-brief', (d) => {
      const r = rm.setBrief(roomId, socket.id, d.text);
      if (r.success) all('brief', { brief: r.brief });
      return r;
    });
    on('set-agenda', (d) => {
      const r = rm.setAgenda(roomId, socket.id, d.steps);
      if (r.success) { cancelled(r.cancelled); sendAgenda(); }
      return r;
    });
    on('go-step', (d) => {
      const r = rm.goStep(roomId, socket.id, d.id || null);
      if (r.error) return r;
      cancelled(r.cancelled); sendAgenda(); all('brief', { brief: r.brief });
      if (r.timer) { all('timer-changed', r.timer); armTimer(roomId, r.timer.id); }
      return { success: true };
    });
    for (const [event, fn] of [['save-groups', (d) => rm.saveGroups(roomId, socket.id, d)], ['remove-groups', (d) => rm.removeGroups(roomId, socket.id, d.id)]]) {
      on(event, (d) => { const r = fn(d); if (r.success) toAdmins('group-sets', { sets: rm.rooms.get(roomId).groupSets }); return r; });
    }
    on('start-debate', (d) => {
      const before = (rm.rooms.get(roomId).debate || {}).id, r = rm.startDebate(roomId, socket.id, d);
      if (r.success) { if (before) logged(roomId, before); all('debate', { debate: r.debate }); }
      return r;
    });
    on('end-debate', () => {
      const r = rm.endDebate(roomId, socket.id);
      if (r.success) { all('debate', { debate: null, result: r.result }); logged(roomId, r.result.id); }
      return r;
    });
    on('put-decision', (d) => { const r = rm.putDecision(roomId, socket.id, d); if (r.success) all('decision', { decision: r.decision, fresh: !!r.fresh }); return r; });
    on('remove-decision', (d) => { const r = rm.removeDecision(roomId, socket.id, d.id); if (r.success) all('decision-removed', { id: d.id }); return r; });
    on('report', () => rm.reportData(roomId, socket.id), { rate: 3 });

    on('toggle-hand', () => {
      const r = rm.toggleRaisedHand(roomId, socket.id);
      if (r) all('hand-toggled', { socketId: socket.id, handRaised: r.handRaised, pseudo: r.pseudo });
      return r || { error: 'not_in_room' };
    });
    on('lower-all-hands', () => {
      const r = rm.lowerAllHands(roomId, socket.id);
      if (r.success) all('all-hands-lowered', {});
      return r;
    });
    on('update-profile', (d) => {
      const r = rm.updateProfile(roomId, socket.id, d);
      if (r.success) all('profile-changed', r.profile);
      return r;
    }, { rate: 6 });
    on('set-status', (d) => {
      const r = rm.setParticipantStatus(roomId, socket.id, d.status);
      if (r.success) all('status-changed', { socketId: socket.id, status: r.status });
      return r;
    });
    on('reaction', (d) => {
      if (typeof d.emoji !== 'string' || !d.emoji || d.emoji.length > 8) return;
      rm.incrementStat(roomId, 'reactionsCount');
      others('reaction', { socketId: socket.id, emoji: d.emoji });
    }, { rate: 8 });

    on('trigger-effect', (d) => {
      const p = me();
      if (!p || !p.isAdmin) return { error: 'not_admin' };
      if (!['confetti', 'applause', 'spotlight', 'gong'].includes(d.type)) return { error: 'unknown_effect' };
      all('effect-triggered', { type: d.type, targetSocketId: inRoom(d.targetSocketId) ? d.targetSocketId : null });
      return { success: true };
    });

    // Répartir en groupes, rassembler, dissoudre un espace.
    on('admin-teleport', (d) => {
      const p = me();
      if (!p || !p.isAdmin) return { error: 'not_admin' };
      const room = rm.rooms.get(roomId), s = rm.spaceOf(room), applied = [], taken = [];
      for (const mv of (Array.isArray(d.moves) ? d.moves : []).slice(0, CONSTANTS.MAX_PARTICIPANTS)) {
        const t = mv && room.participants.get(mv.socketId);
        if (!t || !isFinite(mv.x) || !isFinite(mv.y)) continue;
        let q = s.nearestFree(Number(mv.x), Number(mv.y));
        // Deux personnes n'arrivent pas l'une sur l'autre.
        for (let i = 0; q && i < 40 && taken.some((o) => Math.hypot(o.x - q.x, o.y - q.y) < 0.6); i++) {
          const a = i * 2.4, rr = 0.5 + i * 0.08;
          q = s.nearestFree(Number(mv.x) + Math.cos(a) * rr, Number(mv.y) + Math.sin(a) * rr);
        }
        if (!q) continue;
        t.x = q.x; t.y = q.y; t.pose = 'stand'; t.isWalking = false;
        taken.push(q);
        applied.push({ socketId: mv.socketId, x: q.x, y: q.y, note: typeof mv.note === 'string' ? mv.note.slice(0, 200) : undefined });
      }
      const reason = typeof d.reason === 'string' ? d.reason.slice(0, 120) : null;
      all('participants-teleported', { moves: applied, reason });
      return { success: true, moved: applied.length };
    });

    /* ---- Chat ---- */

    let lastChat = 0;
    on('chat-message', (d) => {
      if (Date.now() - lastChat < CONSTANTS.RATE_LIMIT_CHAT_MS) return { error: 'too_fast' };
      const msg = rm.addChatMessage(roomId, socket.id, d.text, d.scope);
      if (!msg) return { error: 'empty' };
      lastChat = Date.now();
      // Un message de groupe n'est envoyé qu'à ceux qui entendent la personne.
      if (msg.scope === 'group') for (const sid of rm.audienceOf(roomId, socket.id)) io.to(sid).emit('chat-message', msg);
      else all('chat-message', msg);
      return { success: true };
    });
    on('chat-typing', (d) => {
      const p = me();
      const out = { socketId: socket.id, pseudo: p && p.pseudo, typing: !!d.typing };
      if (d.scope === 'group') { for (const sid of rm.audienceOf(roomId, socket.id)) if (sid !== socket.id) io.to(sid).emit('chat-typing', out); } else others('chat-typing', out);
    });

    /* ---- Jeu : simple relais, démarrage réservé à l'animateur ---- */

    on('game-event', (d) => {
      const p = me();
      if (!p || typeof d.action !== 'string') return;
      if ((d.action === 'start' || d.action === 'stop') && !p.isAdmin) return { error: 'not_admin' };
      all('game-event', {
        action: d.action.slice(0, 20), socketId: socket.id,
        target: inRoom(d.target) ? d.target : null,
        seed: Number.isFinite(d.seed) ? d.seed : null,
        duration: Number.isFinite(d.duration) ? Math.max(20, Math.min(600, d.duration)) : null,
      });
      return { success: true };
    });
  });

  return { releaseRoom, wakeRoom, boardIdOf };
};
