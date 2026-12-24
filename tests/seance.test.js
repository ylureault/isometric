// La séance : votes gardés, lien d'animation, consigne, déroulé, groupes,
// débat mouvant, décisions, images et déplacements groupés.
process.env.PORT = '0';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { io: connect } = require('socket.io-client');
const { RoomManager } = require('../server/room-manager');
const { sniff } = require('../server/images');
const Space = require('../shared/space');
const C = require('../shared/constants');

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(60, 7)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60, 3)]);

describe('Règles de la séance', () => {
  let rm, room;
  const join = (sid, extra) => rm.joinRoom('r1', sid, Object.assign({ pseudo: sid, clientId: 'client-' + sid }, extra));
  beforeEach(() => { rm = new RoomManager({ persist: false }); room = rm.createRoom('r1', { name: 'Atelier', gridSize: 26 }); rm.joinRoom('r1', 'own', { pseudo: 'Alice', creatorToken: room.creatorToken, clientId: 'client-owner-1' }); room.creatorClaimed = true; });
  afterEach(() => rm.destroy());

  test('rien n\'est permis à un simple participant', () => {
    join('a');
    for (const r of [rm.setBrief('r1', 'a', 'x'), rm.setAgenda('r1', 'a', []), rm.goStep('r1', 'a', null), rm.saveGroups('r1', 'a', { name: 'x', groups: [{}] }), rm.removeGroups('r1', 'a', 'x'), rm.startDebate('r1', 'a', { question: 'x' }), rm.endDebate('r1', 'a'),
      rm.putDecision('r1', 'a', { text: 'x' }), rm.removeDecision('r1', 'a', 'x'), rm.forgetVote('r1', 'a', 'x'), rm.renewHostKey('r1', 'a'), rm.reportData('r1', 'a')]) expect(r.error).toBe('not_admin');
    expect(rm.hostKeyOf('r1', 'a')).toBeFalsy();
  });

  describe('lien d\'animation', () => {
    test('il donne la main depuis un autre ordinateur, sans chasser le créateur', () => {
      const r = join('b', { hostKey: rm.hostKeyOf('r1', 'own') });
      expect(r.participant).toMatchObject({ isAdmin: true, owner: true, role: 'participant' });
      expect(r.creatorToken).toBeUndefined(); expect(r.replaced).toBeNull();
      expect(room.participants.has('own')).toBe(true);
    });
    test('il ouvre une salle verrouillée, protégée ou fermée', () => {
      room.locked = true; room.password = 'secret';
      expect(join('x').error).toBe('room_locked');
      const hostKey = room.hostKey;
      expect(join('b', { hostKey }).participant.isAdmin).toBe(true);
      expect(rm.closeRoom('r1', 'b').success).toBe(true);
      expect(join('c', { hostKey })).toEqual({ error: 'room_closed', canReopen: true });
      expect(join('c', { hostKey, reopen: true }).participant.owner).toBe(true);
    });
    test('changer le lien annule l\'ancien ; les présents animent encore, sans tenir la salle', () => {
      const old = room.hostKey; join('b', { hostKey: old });
      const r = rm.renewHostKey('r1', 'own');
      expect(r.hostKey).not.toBe(old); expect(r.changed).toEqual(['b']);
      expect(room.participants.get('b')).toMatchObject({ isAdmin: true, owner: false });
      expect(rm.hostKeyOf('r1', 'b')).toBeFalsy(); expect(rm.renewHostKey('r1', 'b').error).toBe('not_creator');
      const late = join('c', { hostKey: old }); expect(late.participant.isAdmin).toBe(false); expect(late.staleKey).toBe(true);
    });
    test('une clé fausse ou mal formée ne donne rien', () => { for (const hostKey of ['', 'x', null, 12, {}, ['a']]) expect(join('p' + Math.random().toString(36).slice(2, 6), { hostKey }).participant.isAdmin).toBe(false); });
    test('un animateur simple ne voit pas le lien ; un tenant ne peut pas destituer le créateur', () => {
      join('a'); rm.promoteAdmin('r1', 'own', 'a'); expect(rm.hostKeyOf('r1', 'a')).toBeFalsy();
      join('b', { hostKey: room.hostKey }); expect(rm.demoteAdmin('r1', 'b', 'own').error).toBe('cannot_demote_creator'); expect(rm.kickParticipant('r1', 'a', 'b').error).toBe('cannot_kick_creator');
      expect(rm.demoteAdmin('r1', 'b', 'a').success).toBe(true);
    });
  });

  test('l\'identité publique est stable et ne trahit pas l\'identifiant secret', () => {
    const a = join('a'), pid = a.participant.pid; rm.leaveRoom('r1', 'a');
    const again = rm.joinRoom('r1', 'a2', { pseudo: 'A', clientId: 'client-a' });
    expect(again.participant.pid).toBe(pid); expect(pid).toMatch(/^[0-9a-f]{12}$/);
    const pub = JSON.stringify(rm.getParticipantsList('r1')); expect(pub).toContain(pid); expect(pub).not.toContain('client-a'); expect(pub).not.toContain(again.participant.uploadKey);
  });

  test('consigne : posée, remplacée, retirée, bornée', () => {
    expect(rm.setBrief('r1', 'own', '  Trois idées chacun  ').brief).toMatchObject({ text: 'Trois idées chacun', by: 'Alice' });
    expect(rm.setBrief('r1', 'own', 'x'.repeat(2000)).brief.text.length).toBe(C.MAX_BRIEF_LENGTH);
    expect(rm.setBrief('r1', 'own', '   ').brief).toBeNull();
  });

  describe('déroulé', () => {
    const steps = [{ id: 'e1', title: 'Accueil', minutes: 5, brief: 'Dites bonjour' }, { id: 'e2', title: 'Idées', minutes: 0 }, { id: 'e3', title: 'Votes', minutes: 10, brief: 'Trois voix' }];
    test('lancer une étape affiche sa consigne et démarre son temps', () => {
      rm.setAgenda('r1', 'own', steps);
      const r = rm.goStep('r1', 'own', 'e1');
      expect(r.brief.text).toBe('Dites bonjour'); expect(r.timer).toMatchObject({ duration: 300, label: 'Accueil', kind: 'step' });
      expect(rm.agendaView(room).now).toMatchObject({ title: 'Accueil', index: 1, total: 3 });
    });
    test('l\'étape suivante arrête la précédente, garde sa durée réelle et retire sa consigne', () => {
      rm.setAgenda('r1', 'own', steps); const first = rm.goStep('r1', 'own', 'e1'), r = rm.goStep('r1', 'own', 'e2');
      expect(r.cancelled).toBe(first.timer.id); expect(r.timer).toBeNull(); expect(r.brief).toBeNull(); expect(room.timers.size).toBe(0);
      expect(room.agenda.done).toHaveLength(1); expect(room.agenda.done[0]).toMatchObject({ title: 'Accueil', planned: 5 });
      rm.goStep('r1', 'own', null); expect(rm.agendaView(room).now).toBeNull(); expect(room.agenda.done).toHaveLength(2);
    });
    test('les participants ne voient pas ce qui est préparé', () => { rm.setAgenda('r1', 'own', steps); expect(rm.agendaView(room)).toEqual({ now: null }); expect(rm.agendaView(room, true).steps).toHaveLength(3); });
    test('retirer l\'étape en cours arrête son minuteur', () => { rm.setAgenda('r1', 'own', steps); const t = rm.goStep('r1', 'own', 'e1').timer.id; expect(rm.setAgenda('r1', 'own', steps.slice(1)).cancelled).toBe(t); expect(rm.agendaView(room).now).toBeNull(); });
    test('une saisie étrange est remise en forme', () => {
      rm.setAgenda('r1', 'own', [null, 3, { id: '<b>', title: '', minutes: -4 }, { id: 'e1', title: 'A', minutes: 'x' }, { id: 'e1', title: 'B', minutes: 9999 }]);
      const s = room.agenda.steps; expect(s.map((q) => q.title)).toEqual(['Étape', 'A', 'B']); expect(s.map((q) => q.minutes)).toEqual([0, 0, 480]); expect(new Set(s.map((q) => q.id)).size).toBe(3);
      expect(rm.setAgenda('r1', 'own', 'non').error).toBe('invalid_steps'); expect(rm.goStep('r1', 'own', 'inconnue').error).toBe('not_found');
    });
  });

  test('groupes : gardés, mis à jour sous le même nom, effacés', () => {
    const pid = join('a').participant.pid, g = [{ place: 'zone1', members: [{ pid, pseudo: 'A' }, { pid: 'pas un pid', pseudo: 'X' }] }, { members: [] }];
    const a = rm.saveGroups('r1', 'own', { name: 'Binômes', groups: g }); expect(a.set.groups[0].members).toEqual([{ pid, pseudo: 'A' }]);
    const b = rm.saveGroups('r1', 'own', { name: 'binômes', groups: [g[0]] }); expect(b.set.id).toBe(a.set.id); expect(room.groupSets).toHaveLength(1);
    expect(rm.saveGroups('r1', 'own', { name: '', groups: g }).error).toBe('invalid_groups');
    rm.removeGroups('r1', 'own', a.set.id); expect(room.groupSets).toHaveLength(0);
  });

  describe('débat mouvant', () => {
    test('le camp dépend de l\'endroit où l\'on se tient, et le résultat est gardé', () => {
      const { debate } = rm.startDebate('r1', 'own', { question: 'On continue ?', left: 'Oui', right: 'Non' });
      const at = (sid, x, y) => { join(sid); Object.assign(room.participants.get(sid), { x, y }); };
      at('a', 3, 10); at('b', 4, 20); at('c', 22, 5); at('d', 13, 13); at('e', 40, 12); Object.assign(room.participants.get('own'), { x: 13, y: 9 });
      expect(rm.debateCount(room)).toEqual({ left: 2, middle: 2, right: 1, out: 1 });
      const { result } = rm.endDebate('r1', 'own');
      expect(result).toMatchObject({ id: debate.id, kind: 'debate', totalVoters: 5, options: [{ text: 'Oui', votes: 2 }, { text: 'Entre les deux', votes: 2 }, { text: 'Non', votes: 1 }] });
      expect(room.debate).toBeNull(); expect(room.voteLog).toEqual([result]); expect(rm.endDebate('r1', 'own').error).toBe('not_found');
    });
    test('sans milieu, il faut choisir ; hors de la pièce, on ne compte pas', () => {
      const d = { left: 'A', right: 'B', middle: false };
      expect(Space.camps(d, 26).map((c) => c.id)).toEqual(['left', 'right']);
      expect(['left', 'right', null, null]).toEqual([Space.camp(d, 26, 5, 5), Space.camp(d, 26, 20, 5), Space.camp(d, 26, 30, 5), Space.camp(d, 26, 5, -3)]);
    });
    test('un nouveau débat garde le résultat du précédent', () => { rm.startDebate('r1', 'own', { question: 'Un' }); rm.startDebate('r1', 'own', { question: 'Deux' }); expect(room.voteLog.map((v) => v.question)).toEqual(['Un']); expect(room.debate.question).toBe('Deux'); });
  });

  test('décisions : ajoutées, corrigées, retirées', () => {
    const { decision } = rm.putDecision('r1', 'own', { text: 'On lance lundi' }); rm.putDecision('r1', 'own', { id: decision.id, text: 'On lance mardi' });
    expect(room.decisions).toHaveLength(1); expect(room.decisions[0]).toMatchObject({ text: 'On lance mardi', by: 'Alice' });
    expect(rm.putDecision('r1', 'own', { text: ' ' }).error).toBe('empty'); rm.removeDecision('r1', 'own', decision.id); expect(room.decisions).toHaveLength(0);
  });

  test('le compte rendu rassemble tout, sans les conversations de groupe', () => {
    join('a'); rm.addChatMessage('r1', 'a', 'Pour tous', 'room'); rm.addChatMessage('r1', 'a', 'En aparté', 'group');
    rm.putBoardItem('r1', 'wb_1', 'postits', { id: 'p1', text: 'Une idée' }, 'A'); rm.board('r1', 'wb_vide', true); rm.putDecision('r1', 'own', { text: 'Oui' });
    const v = rm.createVote('r1', 'own', { question: 'Q', options: ['a', 'b'] }).vote; rm.castVote('r1', 'a', v.id, 1); rm.endVote('r1', v.id);
    rm.setAgenda('r1', 'own', [{ id: 'e1', title: 'Début', minutes: 3 }]); rm.goStep('r1', 'own', 'e1');
    const r = rm.reportData('r1', 'own');
    expect(r.people.map((p) => p.pseudo)).toEqual(['a', 'Alice']); expect(r.boards).toHaveLength(1); expect(r.chat.map((m) => m.text)).toEqual(['Pour tous']);
    expect(r.votes[0].options[1].votes).toBe(1); expect(r.decisions).toHaveLength(1); expect(r.steps[0]).toMatchObject({ title: 'Début', endedAt: null });
    expect(JSON.stringify(r)).not.toMatch(/client-/);
  });

  test('une voix vient du côté où l\'on voit la personne', () => {
    const right = { dx: 1, dy: 0 }, me = { x: 10, y: 10 }, at = (x, y, why) => Space.pan(me, { x, y }, right, why);
    expect(at(8, 10)).toBeCloseTo(-0.8); expect(at(12, 10)).toBeCloseTo(0.8); expect(at(10, 13)).toBeCloseTo(0); expect(at(10, 10)).toBe(0);
    expect(at(9.8, 10)).toBeGreaterThan(-0.2); expect(at(15, 10, 'annonce')).toBe(0); expect(at(15, 10, 'stage')).toBeCloseTo(0.5);
  });

  describe('tableaux', () => {
    test('décaler plusieurs éléments garde leurs votes et leurs formes', () => {
      rm.putBoardItem('r1', 'wb', 'postits', { id: 'p1', x: 10, y: 10, text: 'A' }, 'Alice'); rm.voteBoardPostit('r1', 'wb', 'p1', 'moi', 1);
      rm.putBoardItem('r1', 'wb', 'strokes', { id: 's1', points: [{ x: 0, y: 0 }, { x: 5, y: 5 }] }); rm.putBoardItem('r1', 'wb', 'strokes', { id: 's2', type: 'shape', shape: 'rect', x: 1, y: 2, w: 30, h: 30 });
      const r = rm.shiftBoardItems('r1', 'wb', [{ kind: 'postits', id: 'p1' }, { kind: 'strokes', id: 's1' }, { kind: 'strokes', id: 's2' }, { kind: 'postits', id: 'absent' }, null], 20, -5);
      expect(r.refs).toHaveLength(3); const wb = rm.board('r1', 'wb');
      expect(wb.postits[0]).toMatchObject({ x: 30, y: 5, votes: 1, pseudo: 'Alice' }); expect(wb.strokes[0].points[1]).toEqual({ x: 25, y: 0 }); expect(wb.strokes[1]).toMatchObject({ x: 21, y: -3 });
      expect(rm.shiftBoardItems('r1', 'wb', [], NaN, 0)).toBeNull(); expect(rm.shiftBoardItems('r1', 'wb', 'x', 1, 1)).toBeNull();
    });
    test('seules de vraies images entrent, et seulement si elles ont été envoyées', () => {
      expect(sniff(PNG)).toBe('png'); expect(sniff(JPG)).toBe('jpg'); expect(sniff(Buffer.from('<svg onload=alert(1)></svg>'))).toBeNull(); expect(sniff(Buffer.alloc(3))).toBeNull();
      expect(rm.images.put('r1', Buffer.from('<html><script></script></html>')).error).toBe('not_an_image');
      const { file } = rm.images.put('r1', PNG); expect(rm.images.put('r1', PNG).file).toBe(file); expect(rm.images.list('r1')).toHaveLength(1);
      expect(rm.putBoardItem('r1', 'wb', 'images', { id: 'i1', file, x: 0, y: 0, w: 300, h: 200 }, 'A')).toMatchObject({ file, w: 300 });
      for (const bad of ['../../etc/passwd', '0'.repeat(32) + '.png', file.replace('.png', '.svg'), null]) expect(rm.putBoardItem('r1', 'wb', 'images', { id: 'i2', file: bad }, 'A')).toBeNull();
      expect(rm.boardView(rm.board('r1', 'wb')).images).toHaveLength(1);
    });
  });
});

describe('Persistance de la séance', () => {
  let dir; const make = () => new RoomManager({ persist: true, persistDir: dir });
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seance-')); });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
  test('tout revient après un redémarrage : votes, consigne, déroulé, groupes, débat, décisions, images, lien', () => {
    const a = make(), room = a.createRoom('p1', { name: 'Durable', gridSize: 26 }), pid = a.joinRoom('p1', 'own', { pseudo: 'Alice', creatorToken: room.creatorToken, clientId: 'client-owner-1' }).participant.pid; const key = room.hostKey;
    const old = a.createVote('p1', 'own', { question: 'Fini ?', options: ['Oui', 'Non'] }).vote; a.castVote('p1', 'own', old.id, 0); a.endVote('p1', old.id);
    const live = a.createVote('p1', 'own', { question: 'En cours ?', options: ['Oui', 'Non'], duration: 300 }).vote; a.castVote('p1', 'own', live.id, 1);
    a.setAgenda('p1', 'own', [{ id: 'e1', title: 'Un', minutes: 10, brief: 'Faites' }]); a.goStep('p1', 'own', 'e1'); a.saveGroups('p1', 'own', { name: 'Trios', groups: [{ members: [{ pid, pseudo: 'Alice' }] }] }); a.startDebate('p1', 'own', { question: 'Alors ?' }); a.putDecision('p1', 'own', { text: 'Go' });
    const { file } = a.images.put('p1', PNG); a.putBoardItem('p1', 'wb_1', 'images', { id: 'i1', file, x: 1, y: 2, w: 100, h: 80 }, 'Alice'); a.flush(); a.destroy();
    const b = make(); let woke = 0; b.setLoadHook(() => woke++); const r = b.getRoom('p1');
    expect(woke).toBe(1); expect(r.voteLog).toHaveLength(1); expect(r.voteLog[0].options[0].votes).toBe(1);
    expect(b.serializeVote(r.votes.get(live.id))).toMatchObject({ active: true, totalVoters: 1 }); expect(r.votes.get(live.id).voters).toBeInstanceOf(Map);
    expect(r.brief.text).toBe('Faites'); expect(b.agendaView(r).now.title).toBe('Un'); expect([...r.timers.values()][0].label).toBe('Un'); expect(r.groupSets[0].name).toBe('Trios'); expect(r.debate.question).toBe('Alors ?'); expect(r.decisions[0].text).toBe('Go'); expect(r.hostKey).toBe(key);
    expect(b.board('p1', 'wb_1').images[0].file).toBe(file); expect(b.images.has('p1', file)).toBe(true);
    b.joinRoom('p1', 'own', { pseudo: 'Alice', clientId: 'client-owner-1', hostKey: key }); expect(b.castVote('p1', 'own', live.id, 0).error).toBe('already_voted');
    b._destroyRoom('p1'); expect(fs.existsSync(path.join(dir, 'images', 'p1'))).toBe(false); b.destroy();
  });
  test('une salle d\'avant la mise à jour s\'ouvre, avec un lien d\'animation tout neuf', () => {
    fs.writeFileSync(path.join(dir, 'vieux.json'), JSON.stringify({ v: 3, id: 'vieux', name: 'Avant', environment: 'commun', gridSize: 26, creatorToken: 'x'.repeat(32), furniture: [], whiteboards: [{ id: 'wb_1', strokes: [], texts: [], postits: [{ id: 'p', text: 'Là', x: 0, y: 0 }] }] }));
    const a = make(), r = a.getRoom('vieux'); expect(r.hostKey).toMatch(/^[0-9a-f]{32}$/); expect(r.voteLog).toEqual([]); expect(a.board('vieux', 'wb_1').images).toEqual([]); expect(a.agendaView(r, true)).toEqual({ now: null, steps: [], done: [] }); a.destroy();
  });
  test('les images orphelines partent quand la salle s\'endort, après un jour', () => {
    const a = make(); a.createRoom('p1', { name: 'X', gridSize: 26 }); const used = a.images.put('p1', PNG).file, lost = a.images.put('p1', JPG).file, late = a.images.put('p1', Buffer.concat([JPG, Buffer.from('x')])).file; a.putBoardItem('p1', 'wb', 'images', { id: 'i', file: used });
    const old = new Date(Date.now() - 26 * 3600e3); for (const f of [used, lost]) fs.utimesSync(path.join(dir, 'images', 'p1', f), old, old);
    a._evictRoom('p1'); expect([used, lost, late].map((f) => a.images.has('p1', f))).toEqual([true, false, true]); a.destroy();
  });
});

describe('En vrai, par le réseau', () => {
  let server, io, live, base, socks = [];
  beforeAll(async () => { jest.spyOn(console, 'log').mockImplementation(() => {}); ({ server, io } = require('../server/index')); live = require('../server/room-manager'); if (!server.listening) await new Promise((r) => server.once('listening', r)); base = 'http://localhost:' + server.address().port; });
  afterEach(() => { socks.forEach((s) => s.close()); socks = []; });
  afterAll(async () => { live.destroy(); await new Promise((r) => io.close(r)); });
  let ip = 0;
  const create = async () => (await fetch(base + '/api/rooms', { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '10.1.0.' + (++ip) }, body: JSON.stringify({ name: 'Test', code: 'insuffle' }) })).json();
  async function enter(roomId, extra) {
    const s = connect(base, { transports: ['websocket'], forceNew: true }); socks.push(s); s.log = []; s.onAny((e, d) => s.log.push([e, d])); s.ask = (e, d) => s.timeout(2000).emitWithAck(e, d || {});
    s.next = (e, ok) => new Promise((yes, no) => { const t = setTimeout(() => no(new Error('rien reçu : ' + e)), 2000), h = (d) => { if (!ok || ok(d)) { clearTimeout(t); s.off(e, h); yes(d); } }; s.on(e, h); });
    const r = await s.ask('join-room', Object.assign({ roomId, pseudo: 'Invité', clientId: 'client-' + Math.random().toString(36).slice(2) }, extra)); return [s, r];
  }
  const duo = async () => { const room = await create(), [a, ra] = await enter(room.roomId, { creatorToken: room.creatorToken, pseudo: 'Alice' }), [b, rb] = await enter(room.roomId, { pseudo: 'Bob' }); return { room, a, ra, b, rb }; };

  test('le lien d\'animation passe par le serveur, jamais aux autres', async () => {
    const { room, a, ra, b, rb } = await duo(); expect(JSON.stringify([ra, rb])).not.toMatch(/hostKey/); expect((await b.ask('host-link')).error).toBe('not_creator');
    const { hostKey } = await a.ask('host-link'), [, rc] = await enter(room.roomId, { hostKey, pseudo: 'Chloé' }); expect(rc.you).toMatchObject({ isAdmin: true, owner: true });
    const told = b.next('role-changed', (d) => d.owner === false); const fresh = (await a.ask('renew-host-link')).hostKey; expect(fresh).not.toBe(hostKey); expect((await told).isAdmin).toBe(true); const [, rd] = await enter(room.roomId, { hostKey }); expect(rd.you.isAdmin).toBe(false); expect(rd.staleKey).toBe(true);
  });
  test('un vote fini est annoncé, puis retrouvé par ceux qui arrivent après', async () => {
    const { room, a, b } = await duo(); const { vote } = await a.ask('create-vote', { question: 'On y va ?', options: ['Oui', 'Non'] }); await b.ask('cast-vote', { voteId: vote.id, optionIndex: 0 });
    const seen = b.next('vote-logged'); await a.ask('end-vote', { voteId: vote.id }); expect((await seen).options[0].votes).toBe(1);
    const [, r] = await enter(room.roomId); expect(r.voteLog).toHaveLength(1); const gone = b.next('vote-forgotten'); await a.ask('forget-vote', { id: vote.id }); await gone; expect(live.rooms.get(room.roomId).voteLog).toHaveLength(0);
  });
  test('un vote et un minuteur en cours reprennent quand la salle est relue sur le disque', async () => {
    const { room, a, b } = await duo(); await a.ask('create-vote', { question: 'Q', options: ['a', 'b'], duration: 10 }); await a.ask('create-timer', { duration: 60 });
    const r = live.rooms.get(room.roomId); for (const v of r.votes.values()) v.createdAt -= 9.8 * 1000; for (const t of r.timers.values()) t.startedAt -= 59.8 * 1000;
    const ends = Promise.all([b.next('vote-ended'), b.next('timer-ended')]); live._onLoad(r); await ends;
  });
  test('déroulé : consigne et minuteur chez tous, préparation chez les animateurs seuls', async () => {
    const { a, b } = await duo(); await a.ask('set-agenda', { steps: [{ id: 'e1', title: 'Tour', minutes: 2, brief: 'Un mot chacun' }, { id: 'e2', title: 'Suite', minutes: 0 }] });
    const got = Promise.all([b.next('brief'), b.next('timer-changed'), b.next('agenda', (d) => d.now)]); await a.ask('go-step', { id: 'e1' }); const [br, t, ag] = await got;
    expect(br.brief.text).toBe('Un mot chacun'); expect(t.kind).toBe('step'); expect(ag.now).toMatchObject({ index: 1, total: 2 }); expect(b.log.some((l) => l[0] === 'agenda' && l[1].steps)).toBe(false); expect(a.log.some((l) => l[0] === 'agenda' && l[1].steps)).toBe(true);
    const off = b.next('timer-cancelled'); await a.ask('go-step', { id: 'e2' }); await off;
    const full = b.next('agenda', (d) => d.steps), sets = b.next('group-sets'); await a.ask('promote-admin', { targetSocketId: b.id }); expect((await full).steps).toHaveLength(2); await sets;
  });
  test('débat, décision et groupes voyagent', async () => {
    const { a, b } = await duo(); const on = b.next('debate'); await a.ask('start-debate', { question: 'Pour ?' }); expect((await on).debate.question).toBe('Pour ?'); const off = b.next('debate', (d) => !d.debate), kept = b.next('vote-logged'); await a.ask('end-debate'); expect((await off).result.kind).toBe('debate'); await kept;
    const dec = b.next('decision'); await a.ask('put-decision', { text: 'On signe' }); expect(await dec).toMatchObject({ fresh: true, decision: { text: 'On signe' } });
    await a.ask('save-groups', { name: 'X', groups: [{ members: [] }] }); expect(b.log.some((l) => l[0] === 'group-sets')).toBe(false); expect(a.log.some((l) => l[0] === 'group-sets')).toBe(true); expect((await b.ask('report')).error).toBe('not_admin'); expect((await a.ask('report')).success).toBe(true);
  });
  test('envoyer une image : il faut être dans la salle, et que ce soit une image', async () => {
    const { room, a, ra, b } = await duo(), send = (body, key, id) => fetch(`${base}/api/rooms/${id || room.roomId}/images`, { method: 'POST', headers: { 'x-upload-key': key || '', 'content-type': 'image/png' }, body });
    expect((await send(PNG)).status).toBe(403); expect((await send(PNG, 'x'.repeat(32))).status).toBe(403); const other = await create(); expect((await send(PNG, ra.uploadKey, other.roomId)).status).toBe(403);
    expect((await send(Buffer.from('<script>alert(1)</script> et du texte'), ra.uploadKey)).status).toBe(400); expect((await send(Buffer.concat([PNG, Buffer.alloc(C.MAX_IMAGE_BYTES)]), ra.uploadKey)).status).toBe(413);
    const ok = await send(PNG, ra.uploadKey); expect(ok.status).toBe(200); const { file } = await ok.json();
    const got = b.next('board-put'); await a.ask('board-put', { boardId: 'wb_1', kind: 'images', item: { id: 'i1', file, x: 0, y: 0, w: 200, h: 100 } }); expect((await got).item.file).toBe(file);
    const img = await fetch(`${base}/images/${room.roomId}/${file}`); expect(img.status).toBe(200); expect(img.headers.get('content-type')).toBe('image/png'); expect(img.headers.get('x-content-type-options')).toBe('nosniff'); expect(img.headers.get('cache-control')).toMatch(/immutable/); expect(Buffer.from(await img.arrayBuffer()).equals(PNG)).toBe(true);
    for (const u of [`/images/${other.roomId}/${file}`, `/images/${room.roomId}/..%2f..%2fpackage.json`, `/images/${room.roomId}/nimporte.png`]) expect((await fetch(base + u)).status).toBe(404);
  });
  test('déplacer, ajouter, retirer en nombre : un seul message chez les autres', async () => {
    const { a, b } = await duo(); const items = Array.from({ length: 60 }, (_, i) => ({ kind: 'postits', item: { id: 'p' + i, x: i, y: 0, text: 'n' + i } })), got = b.next('board-put-many'); expect((await a.ask('board-put-many', { boardId: 'wb_1', items })).items).toHaveLength(60); expect((await got).items).toHaveLength(60);
    const refs = items.map((q) => ({ kind: 'postits', id: q.item.id })), moved = b.next('board-shift'); await a.ask('board-shift', { boardId: 'wb_1', refs, dx: 5, dy: 7 }); expect(await moved).toMatchObject({ dx: 5, dy: 7 }); const wb = (await b.ask('board-peek', { boardId: 'wb_1' })).board; expect(wb.postits[10]).toMatchObject({ x: 15, y: 7 });
    const gone = b.next('board-remove-many'); await a.ask('board-remove-many', { boardId: 'wb_1', refs: refs.slice(0, 59) }); expect((await gone).refs).toHaveLength(59); expect((await b.ask('board-peek', { boardId: 'wb_1' })).board.postits).toHaveLength(1);
    for (const bad of [{}, { boardId: 'wb_1', refs: 5 }, { boardId: 'wb_1', items: [null, {}, { kind: '__proto__', item: {} }] }]) for (const e of ['board-shift', 'board-put-many', 'board-remove-many']) await a.ask(e, bad); expect((await a.ask('ping-measure')).ok).toBe(true);
  });
});
