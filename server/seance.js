// La séance : ce que l'animateur prépare, lance et garde. Consigne, déroulé,
// groupes, débat mouvant, décisions, votes passés, lien d'animation.
// Ces méthodes complètent RoomManager : même règle, valider puis modifier.

const crypto = require('crypto');
const Space = require('../shared/space');
const CONSTANTS = require('../shared/constants');

const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const newId = (p) => p + '_' + crypto.randomBytes(5).toString('hex');
const keep = (v, p) => (typeof v === 'string' && /^[\w-]{1,40}$/.test(v) ? v : newId(p));

const blank = () => ({
  hostKey: crypto.randomBytes(16).toString('hex'),
  brief: null,        // la consigne affichée : { id, text, by, at }
  agenda: { steps: [], current: null, startedAt: null, timerId: null, done: [] },
  groupSets: [],      // compositions de groupes gardées
  debate: null,       // débat mouvant en cours
  decisions: [],
  voteLog: [],        // votes et débats terminés
});
const SAVED = ['hostKey', 'brief', 'agenda', 'groupSets', 'debate', 'decisions', 'voteLog'];

const methods = {
  /* ---- Qui est qui, sans révéler l'identifiant secret du navigateur ---- */

  pidOf(room, clientId) { return clientId ? crypto.createHash('sha256').update(room.creatorToken + clientId).digest('hex').slice(0, 12) : null; },

  /* ---- Lien d'animation ---- */

  hostKeyOf(roomId, socketId) { const p = this._person(roomId, socketId); return p && p.owner ? this.rooms.get(roomId).hostKey : undefined; },
  // L'ancien lien cesse de marcher. Ceux qui animent déjà gardent la main, mais
  // ne peuvent plus fermer la salle ni donner le lien : ils redeviennent de simples animateurs.
  renewHostKey(roomId, requesterId) {
    const { room, p, error } = this._admin(roomId, requesterId);
    if (error) return { error };
    if (!p.owner) return { error: 'not_creator' };
    room.hostKey = crypto.randomBytes(16).toString('hex');
    const changed = [];
    for (const q of room.participants.values()) if (q.owner && q !== p && q.role !== 'creator') { q.owner = false; changed.push(q.socketId); }
    this._persist(roomId);
    return { success: true, hostKey: room.hostKey, changed };
  },

  /* ---- Consigne ---- */

  setBrief(roomId, requesterId, body) {
    const { room, p, error } = this._admin(roomId, requesterId);
    if (error) return { error };
    const t = text(body, CONSTANTS.MAX_BRIEF_LENGTH);
    room.brief = t ? { id: newId('c'), text: t, by: p.pseudo, at: Date.now() } : null;
    this._persist(roomId);
    return { success: true, brief: room.brief };
  },

  /* ---- Déroulé ---- */

  setAgenda(roomId, requesterId, steps) {
    const { room, error } = this._admin(roomId, requesterId);
    if (error) return { error };
    if (!Array.isArray(steps)) return { error: 'invalid_steps' };
    const seen = new Set();
    room.agenda.steps = steps.slice(0, CONSTANTS.MAX_AGENDA_STEPS).filter((s) => s && typeof s === 'object').map((s) => {
      let id = keep(s.id, 'e'); if (seen.has(id)) id = newId('e'); seen.add(id);
      return { id, title: text(s.title, 80) || 'Étape', minutes: num(Number(s.minutes), 0) > 0 ? clamp(Math.round(num(Number(s.minutes), 0) * 2) / 2, 0.5, 480) : 0, brief: text(s.brief, CONSTANTS.MAX_BRIEF_LENGTH) };
    });
    // L'étape en cours a été retirée : la séance n'est plus sur une étape.
    const cancelled = room.agenda.current && !seen.has(room.agenda.current) ? this._closeStep(room) : null;
    this._persist(roomId);
    return { success: true, cancelled };
  },

  _closeStep(room) {
    const a = room.agenda, s = a.steps.find((q) => q.id === a.current);
    if (a.current && a.startedAt) {
      a.done.push({ title: (s && s.title) || a.title || 'Étape', planned: s ? s.minutes : a.minutes || 0, startedAt: a.startedAt, endedAt: Date.now() });
      if (a.done.length > 200) a.done.shift();
    }
    const timerId = a.timerId && room.timers.delete(a.timerId) ? a.timerId : null;
    a.current = a.startedAt = a.timerId = a.title = a.minutes = null;
    return timerId;
  },

  // Passe à une étape : sa consigne s'affiche, son temps démarre. null : fin du déroulé.
  goStep(roomId, requesterId, stepId) {
    const { room, p, error } = this._admin(roomId, requesterId);
    if (error) return { error };
    const a = room.agenda, step = stepId ? a.steps.find((s) => s.id === stepId) : null;
    if (stepId && !step) return { error: 'not_found' };
    const cancelled = this._closeStep(room);
    let timer = null;
    if (step) {
      Object.assign(a, { current: step.id, startedAt: Date.now(), title: step.title, minutes: step.minutes });
      if (step.minutes) { const r = this.createTimer(roomId, requesterId, { duration: step.minutes * 60, label: step.title, kind: 'step' }); if (r.success) { timer = r.timer; a.timerId = timer.id; } }
    }
    room.brief = step && step.brief ? { id: newId('c'), text: step.brief, by: p.pseudo, at: Date.now() } : null;
    this._persist(roomId);
    return { success: true, cancelled, timer, brief: room.brief };
  },

  // Les participants voient où l'on en est, pas ce qui est préparé.
  agendaView(room, full) {
    const a = room.agenda, at = a.steps.findIndex((s) => s.id === a.current), s = a.steps[at];
    const now = s ? { id: s.id, title: s.title, minutes: s.minutes, index: at + 1, total: a.steps.length, startedAt: a.startedAt, elapsed: Math.max(0, (Date.now() - a.startedAt) / 1000) } : null;
    return full ? { now, steps: a.steps, done: a.done } : { now };
  },

  /* ---- Compositions de groupes ---- */

  saveGroups(roomId, requesterId, data) {
    const { room, error } = this._admin(roomId, requesterId);
    if (error) return { error };
    const name = text(data.name, 40), groups = Array.isArray(data.groups) ? data.groups.slice(0, CONSTANTS.MAX_GROUPS) : [];
    if (!name || !groups.length) return { error: 'invalid_groups' };
    const set = {
      id: newId('g'), name, at: Date.now(),
      groups: groups.map((g) => ({
        place: typeof (g && g.place) === 'string' ? g.place.slice(0, 100) : null,
        members: (Array.isArray(g && g.members) ? g.members : []).slice(0, CONSTANTS.MAX_PARTICIPANTS).filter((m) => m && typeof m.pid === 'string' && /^[0-9a-f]{12}$/.test(m.pid)).map((m) => ({ pid: m.pid, pseudo: text(m.pseudo, 30) || 'Anonyme' })),
      })),
    };
    // Même nom : la composition est mise à jour, pas doublée.
    const at = room.groupSets.findIndex((s) => s.name.toLowerCase() === name.toLowerCase());
    if (at >= 0) { set.id = room.groupSets[at].id; room.groupSets[at] = set; } else { if (room.groupSets.length >= CONSTANTS.MAX_GROUP_SETS) return { error: 'too_many_groups' }; room.groupSets.push(set); }
    this._persist(roomId);
    return { success: true, set };
  },
  removeGroups(roomId, requesterId, id) {
    const { room, error } = this._admin(roomId, requesterId);
    if (error) return { error };
    room.groupSets = room.groupSets.filter((s) => s.id !== id);
    this._persist(roomId);
    return { success: true };
  },

  /* ---- Débat mouvant : on répond avec ses pieds ---- */

  startDebate(roomId, requesterId, data) {
    const { room, error } = this._admin(roomId, requesterId);
    if (error) return { error };
    const question = text(data.question, 200);
    if (!question) return { error: 'invalid_question' };
    if (room.debate) this._logDebate(room);
    room.debate = { id: newId('d'), question, left: text(data.left, 30) || 'D\'accord', right: text(data.right, 30) || 'Pas d\'accord', middle: data.middle !== false, startedAt: Date.now() };
    this._persist(roomId);
    return { success: true, debate: room.debate };
  },
  debateCount(room) {
    const d = room.debate, n = { left: 0, middle: 0, right: 0, out: 0 };
    if (d) for (const p of room.participants.values()) if (!p.disconnected) n[Space.camp(d, room.gridSize, p.x, p.y) || 'out']++;
    return n;
  },
  _logDebate(room) {
    const d = room.debate, n = this.debateCount(room), options = [{ text: d.left, votes: n.left }, ...(d.middle ? [{ text: 'Entre les deux', votes: n.middle }] : []), { text: d.right, votes: n.right }];
    room.debate = null;
    return this._logVote(room, { id: d.id, kind: 'debate', question: d.question, options, totalVoters: options.reduce((s, o) => s + o.votes, 0) });
  },
  endDebate(roomId, requesterId) {
    const { room, error } = this._admin(roomId, requesterId);
    if (error) return { error };
    if (!room.debate) return { error: 'not_found' };
    const result = this._logDebate(room);
    this._persist(roomId);
    return { success: true, result };
  },

  /* ---- Résultats gardés ---- */

  _logVote(room, v) {
    const entry = { id: v.id, kind: v.kind || 'vote', question: v.question, options: v.options.map((o) => ({ text: o.text, votes: o.votes })), totalVoters: v.totalVoters, at: Date.now() };
    room.voteLog = room.voteLog.filter((o) => o.id !== entry.id).concat(entry).slice(-CONSTANTS.MAX_VOTE_LOG);
    return entry;
  },
  forgetVote(roomId, requesterId, id) {
    const { room, error } = this._admin(roomId, requesterId);
    if (error) return { error };
    room.voteLog = room.voteLog.filter((v) => v.id !== id);
    this._persist(roomId);
    return { success: true };
  },

  /* ---- Décisions ---- */

  putDecision(roomId, requesterId, data) {
    const { room, p, error } = this._admin(roomId, requesterId);
    if (error) return { error };
    const t = text(data.text, 300);
    if (!t) return { error: 'empty' };
    const known = room.decisions.find((d) => d.id === data.id);
    if (known) { known.text = t; this._persist(roomId); return { success: true, decision: known }; }
    if (room.decisions.length >= CONSTANTS.MAX_DECISIONS) return { error: 'too_many' };
    const decision = { id: newId('q'), text: t, by: p.pseudo, at: Date.now() };
    room.decisions.push(decision);
    this._persist(roomId);
    return { success: true, decision, fresh: true };
  },
  removeDecision(roomId, requesterId, id) {
    const { room, error } = this._admin(roomId, requesterId);
    if (error) return { error };
    room.decisions = room.decisions.filter((d) => d.id !== id);
    this._persist(roomId);
    return { success: true };
  },

  /* ---- Matière du compte rendu ---- */

  reportData(roomId, requesterId) {
    const { room, error } = this._admin(roomId, requesterId);
    if (error) return { error };
    this._rememberAll(room);
    const seen = new Map(); // prénom → dernier passage
    for (const m of room.members.values()) seen.set(m.pseudo, Math.max(seen.get(m.pseudo) || 0, m.seen || 0));
    for (const p of room.participants.values()) seen.set(p.pseudo, Date.now());
    const boards = [], notes = [], filled = (wb) => wb.strokes.length || wb.texts.length || wb.postits.length || wb.images.length;
    const label = new Map(room.furniture.map((f) => [f.boardId || 'wb_' + f.id, f.label]));
    for (const wb of room.whiteboards.values()) if (filled(wb)) boards.push(Object.assign(this.boardView(wb), { name: wb.title || label.get(wb.id) || null }));
    const byId = new Map(room.furniture.map((f) => [f.id, f]));
    for (const [key, n] of room.tableNotes) { const c = n && (n.content || (typeof n === 'string' ? n : '')); if (c && c.trim()) notes.push({ name: (byId.get(key) || {}).label || null, content: c }); }
    return {
      success: true, name: room.name, people: [...seen].map(([pseudo, at]) => ({ pseudo, at })).sort((a, b) => a.pseudo.localeCompare(b.pseudo, 'fr')),
      steps: room.agenda.done.concat(room.agenda.current ? [{ title: room.agenda.title, planned: room.agenda.minutes, startedAt: room.agenda.startedAt, endedAt: null }] : []),
      decisions: room.decisions, votes: room.voteLog, boards, notes,
      chat: room.chatHistory.filter((m) => m.scope === 'room').map((m) => ({ pseudo: m.pseudo, text: m.text, timestamp: m.timestamp })),
    };
  },
};

module.exports = {
  blank, SAVED,
  install(Manager) { Object.assign(Manager.prototype, methods); },
  // Relit une sauvegarde sans jamais lui faire confiance aveuglément.
  hydrate(room, snap) {
    const list = (v) => (Array.isArray(v) ? v : []);
    if (typeof snap.hostKey === 'string' && snap.hostKey.length >= 16) room.hostKey = snap.hostKey;
    room.brief = snap.brief && typeof snap.brief.text === 'string' ? snap.brief : null;
    room.debate = snap.debate && snap.debate.question ? snap.debate : null;
    room.groupSets = list(snap.groupSets); room.decisions = list(snap.decisions); room.voteLog = list(snap.voteLog);
    const a = snap.agenda || {};
    room.agenda = { steps: list(a.steps), current: a.current || null, startedAt: a.startedAt || null, timerId: a.timerId || null, title: a.title || null, minutes: a.minutes || null, done: list(a.done) };
  },
};
