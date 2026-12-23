const fs = require('fs');
const os = require('os');
const path = require('path');
const { RoomManager } = require('../server/room-manager');
const Space = require('../shared/space');
const C = require('../shared/constants');

let rm;
const OWNER = 'client-owner-1';
beforeEach(() => { rm = new RoomManager({ persist: false }); });
afterEach(() => rm.destroy());

function setup(opts) {
  const room = rm.createRoom('r1', Object.assign({ name: 'Atelier', gridSize: 20 }, opts));
  rm.joinRoom('r1', 'own', { pseudo: 'Alice', creatorToken: room.creatorToken, clientId: OWNER });
  room.creatorClaimed = true;
  return room;
}
const join = (sid, extra) => rm.joinRoom('r1', sid, Object.assign({ pseudo: sid, clientId: 'client-' + sid }, extra));

describe('Droits du créateur', () => {
  test('se dire créateur ne suffit pas, même quand il est absent', () => {
    setup();
    rm.leaveRoom('r1', 'own');
    const r = join('pirate', { isCreator: true });
    expect(r.participant.role).toBe('participant');
    expect(r.participant.isAdmin).toBe(false);
    expect(r.creatorToken).toBeUndefined();
  });
  test('un faux jeton ne donne rien', () => {
    setup();
    for (const creatorToken of ['', 'x', 'x'.repeat(32), {}, 42, null]) expect(join('p', { creatorToken }).participant.isAdmin).toBe(false);
  });
  test('le vrai jeton rend la main, depuis n\'importe quel appareil', () => {
    const room = setup();
    const r = join('tel', { creatorToken: room.creatorToken });
    expect(r.participant.role).toBe('creator');
  });
  test('isCreator ne contourne pas le mot de passe', () => {
    setup({ password: 'secret' });
    expect(join('p', { isCreator: true }).error).toBe('invalid_password');
    expect(join('p', { password: 'faux' }).error).toBe('invalid_password');
    expect(join('p', { password: 'secret' }).participant).toBeTruthy();
  });
  test('seul le créateur retire un droit, personne ne l\'exclut', () => {
    setup(); join('a'); join('b');
    expect(rm.promoteAdmin('r1', 'a', 'b').error).toBe('not_admin');
    expect(rm.promoteAdmin('r1', 'own', 'a').success).toBe(true);
    expect(rm.promoteAdmin('r1', 'a', 'b').success).toBe(true);
    expect(rm.demoteAdmin('r1', 'a', 'b').error).toBe('not_creator');
    expect(rm.demoteAdmin('r1', 'own', 'b').success).toBe(true);
    expect(rm.kickParticipant('r1', 'a', 'own').error).toBe('cannot_kick_creator');
    expect(rm.kickParticipant('r1', 'b', 'a').error).toBe('not_admin');
  });
  test('toutes les actions d\'animation sont refusées aux autres', () => {
    setup(); join('a');
    const refused = [
      rm.updateRoomSettings('r1', 'a', { name: 'X' }), rm.updateTheme('r1', 'a', {}), rm.changeEnvironment('r1', 'a', 'bureau'),
      rm.resizeGrid('r1', 'a', 30), rm.addFurniture('r1', 'a', { type: 'desk', x: 1, y: 1 }), rm.updateFurniture('r1', 'a', 'x', {}),
      rm.removeFurniture('r1', 'a', 'x'), rm.clearWhiteboard('r1', 'a', 'x'), rm.createVote('r1', 'a', {}), rm.createTimer('r1', 'a', {}),
      rm.lowerAllHands('r1', 'a'), rm.muteAll('r1', 'a'), rm.setMuteLock('r1', 'a', 'own', true),
    ];
    for (const r of refused) expect(r.error).toBe('not_admin');
    expect(rm.closeRoom('r1', 'a').error).toBe('not_creator');
    expect(rm.setBroadcasting('r1', 'a', true)).toBeNull();
  });
});

describe('Revenir dans la salle', () => {
  test('on retrouve sa place, son statut et ses droits', () => {
    setup(); join('a');
    rm.promoteAdmin('r1', 'own', 'a');
    rm.updatePosition('r1', 'a', { x: 4.5, y: 7.5 });
    rm.setParticipantStatus('r1', 'a', '☕');
    rm.leaveRoom('r1', 'a');
    const p = join('a2', { clientId: 'client-a' }).participant;
    expect(p).toMatchObject({ x: 4.5, y: 7.5, status: '☕', isAdmin: true, role: 'participant' });
  });
  test('la reconnexion remplace l\'ancienne présence, sans fantôme', () => {
    const room = setup(); join('a');
    rm.markDisconnected('r1', 'a');
    const r = join('a2', { clientId: 'client-a' });
    expect(r.replaced).toBe('a');
    expect([...room.participants.keys()].sort()).toEqual(['a2', 'own']);
  });
  test('un micro coupé par l\'animateur le reste après un rechargement', () => {
    setup(); join('a');
    rm.setMuteLock('r1', 'own', 'a', true);
    rm.leaveRoom('r1', 'a');
    join('a2', { clientId: 'client-a' });
    expect(rm.setMuted('r1', 'a2', false).isMuted).toBe(true);
  });
  test('une personne exclue ne revient pas dans la foulée', () => {
    setup(); join('a');
    rm.kickParticipant('r1', 'own', 'a');
    rm.leaveRoom('r1', 'a');
    expect(join('a2', { clientId: 'client-a' }).error).toBe('kicked');
  });
  test('salle verrouillée : les nouveaux attendent, ceux qui étaient là reviennent', () => {
    setup(); join('a');
    rm.updateRoomSettings('r1', 'own', { locked: true });
    rm.leaveRoom('r1', 'a');
    expect(join('b').error).toBe('room_locked');
    expect(join('a2', { clientId: 'client-a' }).participant).toBeTruthy();
  });
  test('salle fermée : seul le créateur la rouvre', () => {
    const room = setup();
    rm.closeRoom('r1', 'own');
    rm.leaveRoom('r1', 'own');
    expect(join('a').error).toBe('room_closed');
    expect(join('o', { creatorToken: room.creatorToken })).toEqual({ error: 'room_closed', canReopen: true });
    expect(join('o', { creatorToken: room.creatorToken, reopen: true }).participant.role).toBe('creator');
    expect(join('a').participant).toBeTruthy();
  });
  test('salle pleine', () => {
    setup();
    for (let i = 1; i < C.MAX_PARTICIPANTS; i++) join('s' + i);
    expect(join('trop').error).toBe('room_full');
  });
  test('l\'identifiant privé n\'est jamais montré aux autres', () => {
    setup(); join('a');
    expect(JSON.stringify(rm.getParticipantsList('r1'))).not.toContain('client-');
    expect(JSON.stringify(rm.getRoomInfo('r1'))).not.toContain(rm.getRoom('r1').creatorToken);
  });
  test('données d\'arrivée farfelues', () => {
    setup();
    const p = join('a', { pseudo: { a: 1 }, colors: 'rouge', hairStyle: 7, accessory: null, x: 'a' }).participant;
    expect(typeof p.pseudo).toBe('string');
    expect(p.colors.shirt).toBe(C.DEFAULT_COLORS.shirt);
    expect(join('b', { pseudo: '   ' }).participant.pseudo).toBe('Anonyme');
    expect(join('c', { colors: { shirt: 'red;background:url(x)' } }).participant.colors.shirt).toBe(C.DEFAULT_COLORS.shirt);
  });
});

describe('Arrivées et positions', () => {
  test('quarante personnes arrivent sans se marcher dessus ni finir dans un meuble', () => {
    const room = setup();
    rm.furnish(room);
    const s = rm.spaceOf(room), spots = [];
    for (let i = 0; i < 40; i++) {
      const p = rm.findSpawnPosition('r1');
      expect(s.isFree(p.x, p.y)).toBe(true);
      for (const q of spots) expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(0.7);
      spots.push(p);
      join('s' + i, p);
    }
  });
  test('position invalide ignorée, hors-limites ramenée', () => {
    setup();
    const before = Object.assign({}, rm.updatePosition('r1', 'own', { x: 5, y: 6 }));
    expect(rm.updatePosition('r1', 'own', { x: NaN, y: 'z', pose: '<b>' })).toMatchObject({ x: before.x, y: before.y, pose: 'stand' });
    expect(rm.updatePosition('r1', 'own', { x: 999, y: -5 })).toMatchObject({ x: 19.5, y: 0 });
  });
});

describe('Mobilier et espaces', () => {
  test('le serveur connaît tout le mobilier de départ : il se déplace et se supprime', () => {
    const room = setup();
    rm.furnish(room);
    const f = room.furniture.find((o) => o.type === 'whiteboard');
    expect(rm.updateFurniture('r1', 'own', f.id, { x: 3, y: 8, rotation: 45 }).item).toMatchObject({ x: 3, y: 8, rotation: 45 });
    expect(rm.removeFurniture('r1', 'own', f.id).item.id).toBe(f.id);
    expect(room.furniture.some((o) => o.id === f.id)).toBe(false);
    rm.furnish(room); // n'est pas reposé
    expect(room.furniture.some((o) => o.id === f.id)).toBe(false);
  });
  test('deux espaces ne se chevauchent pas', () => {
    setup();
    expect(rm.addFurniture('r1', 'own', { type: 'zoneMarker', x: 2, y: 2, width: 5, height: 5 }).success).toBe(true);
    expect(rm.addFurniture('r1', 'own', { type: 'privateRoom', x: 4, y: 4, width: 5, height: 5 }).error).toBe('zone_overlap');
    const b = rm.addFurniture('r1', 'own', { type: 'privateRoom', x: 10, y: 2, width: 5, height: 5 });
    expect(rm.updateFurniture('r1', 'own', b.item.id, { x: 5 }).error).toBe('zone_overlap');
    expect(b.item.x).toBe(10);
  });
  test('type inconnu, position absurde', () => {
    setup();
    expect(rm.addFurniture('r1', 'own', { type: '__proto__', x: 1, y: 1 }).error).toBe('unknown_type');
    expect(rm.addFurniture('r1', 'own', { type: 'largeTable', x: 500, y: 'a' }).item).toMatchObject({ x: 16, y: 0 });
  });
  test('annuler une suppression rend le même objet, avec son tableau', () => {
    setup();
    const a = rm.addFurniture('r1', 'own', { type: 'whiteboard', x: 3, y: 3 }).item;
    rm.putBoardItem('r1', 'wb_' + a.id, 'postits', { id: 'p1', text: 'Idée' });
    rm.removeFurniture('r1', 'own', a.id);
    expect(rm.addFurniture('r1', 'own', Object.assign({}, a)).item.id).toBe(a.id);
    expect(rm.board('r1', 'wb_' + a.id).postits[0].text).toBe('Idée');
  });
  test('portails : liaison dans les deux sens, déliaison propre', () => {
    setup();
    const [a, b, c] = [2, 6, 10].map((x) => rm.addFurniture('r1', 'own', { type: 'door', x, y: 5 }).item);
    rm.updateFurniture('r1', 'own', a.id, { linkedDoorId: b.id });
    expect([a.linkedDoorId, b.linkedDoorId]).toEqual([b.id, a.id]);
    rm.updateFurniture('r1', 'own', c.id, { linkedDoorId: a.id });
    expect([a.linkedDoorId, b.linkedDoorId, c.linkedDoorId]).toEqual([c.id, undefined, a.id]);
    rm.removeFurniture('r1', 'own', c.id);
    expect(a.linkedDoorId).toBeUndefined();
  });
  test('changer d\'ambiance garde ce qu\'on a ajouté et le contenu des tableaux', () => {
    const room = setup();
    rm.furnish(room);
    const mine = rm.addFurniture('r1', 'own', { type: 'pouf', x: 9.5, y: 12 }).item;
    const wb = room.furniture.find((o) => o.type === 'whiteboard');
    rm.putBoardItem('r1', 'wb_' + wb.id, 'texts', { id: 't1', text: 'Gardez-moi' });
    rm.changeEnvironment('r1', 'own', 'cercle');
    expect(room.furniture.some((o) => o.id === mine.id)).toBe(true);
    const now = room.furniture.find((o) => o.type === 'whiteboard');
    expect(rm.board('r1', now.boardId || 'wb_' + now.id).texts[0].text).toBe('Gardez-moi');
  });
  test('réduire la salle ne laisse rien ni personne dehors', () => {
    const room = setup({ gridSize: 30 });
    rm.furnish(room);
    rm.addFurniture('r1', 'own', { type: 'desk', x: 27, y: 27 });
    rm.updatePosition('r1', 'own', { x: 29, y: 29 });
    rm.resizeGrid('r1', 'own', 14);
    // Chaque meuble est dans la grande pièce, sinon tout entier dans une annexe.
    for (const f of room.furniture) {
      const b = Space.footprint(f), inside = (a) => b.x0 >= a.x0 - 0.01 && b.y0 >= a.y0 - 0.01 && b.x1 <= a.x1 + 0.01 && b.y1 <= a.y1 + 0.01;
      expect([{ x0: 0, y0: 0, x1: 14, y1: 14 }, ...rm.spaceOf(room).annexes].some(inside)).toBe(true);
      expect(Space.blocksDoor(f, 14, room.annexes)).toBe(false);
    }
    const p = room.participants.get('own');
    expect(rm.spaceOf(room).isFree(p.x, p.y)).toBe(true);
  });
});

describe('Terrasse et salles de réunion', () => {
  test('elles sont là d\'office, sans rien à créer', () => {
    const room = rm.createRoom('neuve', { name: 'Neuve' });
    rm.furnish(room);
    expect(room).toMatchObject({ environment: 'commun', gridSize: 26, customized: false });
    expect(room.annexes.map((a) => a.name)).toEqual(['Pause café', 'Salle Simone', 'Salle Piaf', 'Salle Coltrane']);
    expect(rm.getRoomInfo('neuve').annexes).toHaveLength(4);
  });
  test('on y entre, on s\'y assoit, on y pose un meuble, mais jamais devant une porte', () => {
    const room = setup({ gridSize: 26 }); rm.furnish(room);
    const box = rm.spaceOf(room).annexes.find((a) => a.id === 'annexe_ouest');
    rm.updatePosition('r1', 'own', { x: box.cx + 2.2, y: box.cy });
    expect(room.participants.get('own').x).toBeLessThan(0);
    const r = rm.addFurniture('r1', 'own', { type: 'pouf', x: box.x1 - 1.5, y: box.y1 - 3 });
    expect(r.item.x).toBeLessThan(0);
    expect(rm.addFurniture('r1', 'own', { type: 'pouf', x: 0, y: 13.5 }).error).toBe('door_blocked');
    expect(rm.addFurniture('r1', 'own', { type: 'zoneMarker', x: box.x0 + 1, y: box.y0 + 1, width: 3, height: 3 }).error).toBe('zone_overlap');
  });
  test('changer de plan ou de taille garde les pièces, leurs meubles et leurs tableaux', () => {
    const room = setup({ gridSize: 26 }); rm.furnish(room);
    const wb = room.furniture.find((f) => f.id.startsWith('furn_annexe_nord') && f.type === 'whiteboard'), n = room.furniture.filter((f) => f.id.startsWith('furn_annexe_')).length;
    rm.putBoardItem('r1', 'wb_' + wb.id, 'texts', { id: 't1', text: 'Chez Piaf', x: 0, y: 0 });
    rm.resizeGrid('r1', 'own', 20); rm.changeEnvironment('r1', 'own', 'coworking');
    expect(room.furniture.filter((f) => f.id.startsWith('furn_annexe_'))).toHaveLength(n);
    expect(rm.board('r1', 'wb_' + room.furniture.find((f) => f.id === wb.id).id).texts[0].text).toBe('Chez Piaf');
    for (const f of room.furniture) expect(Space.blocksDoor(f, 20, room.annexes)).toBe(false);
  });
  test('remettre le lieu d\'origine range tout, sans perdre ce qui est écrit', () => {
    const room = setup({ gridSize: 20, environment: 'bureau' }); rm.furnish(room);
    const add = (type, x, y) => rm.addFurniture('r1', 'own', { type, x, y }).item;
    const put = (f, t) => rm.putBoardItem('r1', f.boardId || 'wb_' + f.id, 'texts', { id: 't' + t, text: t, x: 0, y: 0 });
    for (const f of room.furniture.filter((o) => o.type === 'whiteboard')) put(f, 'plan ' + f.id);
    const extra = ['a', 'b', 'c', 'd'].map((t, i) => { const f = add('whiteboard', 9 + (i % 2) * 3, 12 + (i > 1 ? 2 : 0)); put(f, t); return f; });
    const table = add('workTable', 6, 15); rm.updateTableNotes('r1', table.id, 'À garder', 'own'); add('desk', 15, 17);
    expect(rm.resetLayout('r1', 'personne').error).toBe('not_admin');
    expect(rm.resetLayout('r1', 'own').success).toBe(true);
    expect(room).toMatchObject({ environment: 'commun', gridSize: 26, customized: false });
    expect(room.furniture.some((f) => f.type === 'desk')).toBe(false);
    const shown = room.furniture.filter((f) => f.type === 'whiteboard').flatMap((f) => { const b = rm.board('r1', f.boardId || 'wb_' + f.id); return b ? b.texts.map((t) => t.text) : []; });
    for (const t of ['a', 'b', 'c', 'd']) expect(shown).toContain(t);
    expect(room.furniture.some((f) => f.id === table.id)).toBe(true);
    expect(rm.getTableNotes('r1', table.id).content).toBe('À garder');
    for (const f of room.furniture) expect(Space.blocksDoor(f, 26, room.annexes)).toBe(false);
    expect(extra).toHaveLength(4);
  });
});

describe('Tableaux', () => {
  beforeEach(() => setup());
  test('ajouter, modifier, effacer un élément précis', () => {
    rm.putBoardItem('r1', 'wb', 'strokes', { id: 's1', points: [{ x: 1, y: 2 }] });
    rm.putBoardItem('r1', 'wb', 'strokes', { id: 's2', type: 'shape', shape: 'arrow', x: 0, y: 0, w: 10, h: 10 });
    rm.putBoardItem('r1', 'wb', 'strokes', { id: 's1', points: [{ x: 5, y: 5 }] });
    expect(rm.board('r1', 'wb').strokes.map((s) => s.id)).toEqual(['s1', 's2']);
    expect(rm.removeBoardItem('r1', 'wb', 'strokes', 's1')).toBe(true);
    expect(rm.board('r1', 'wb').strokes.map((s) => s.id)).toEqual(['s2']);
  });
  test('trois votes par personne, comptés par le serveur', () => {
    rm.putBoardItem('r1', 'wb', 'postits', { id: 'p1', text: 'A', votes: 99 });
    rm.putBoardItem('r1', 'wb', 'postits', { id: 'p2', text: 'B' });
    for (let i = 0; i < 3; i++) expect(rm.voteBoardPostit('r1', 'wb', i ? 'p2' : 'p1', 'moi', 1).success).toBe(true);
    expect(rm.voteBoardPostit('r1', 'wb', 'p1', 'moi', 1).error).toBe('no_votes_left');
    expect(rm.voteBoardPostit('r1', 'wb', 'p1', 'moi', -1).used).toBe(2);
    expect(rm.voteBoardPostit('r1', 'wb', 'p1', 'moi', -1).error).toBe('nothing_to_remove');
    expect(rm.board('r1', 'wb').postits.map((p) => p.votes)).toEqual([0, 2]);
  });
  test('déplacer un post-it garde ses votes et son auteur, et ne révèle pas qui a voté', () => {
    rm.putBoardItem('r1', 'wb', 'postits', { id: 'p1', text: 'A' }, 'Alice');
    rm.voteBoardPostit('r1', 'wb', 'p1', 'client-secret', 1);
    const moved = rm.putBoardItem('r1', 'wb', 'postits', { id: 'p1', text: 'A', x: 50, votes: 0, pseudo: 'Mallory' }, 'Bob');
    expect(moved).toMatchObject({ x: 50, votes: 1, pseudo: 'Alice' });
    expect(JSON.stringify(rm.boardView(rm.board('r1', 'wb')))).not.toContain('client-secret');
  });
  test('contenu bricolé : couleurs, tailles et champs filtrés', () => {
    const p = rm.putBoardItem('r1', 'wb', 'postits', { id: 'p', text: 'x'.repeat(5000), color: '"><img>', x: Infinity, evil: 1 });
    expect(p.text.length).toBe(1000);
    expect(p.color).toBe('#FFE066');
    expect(p.x).toBe(0);
    expect(p.evil).toBeUndefined();
    expect(rm.putBoardItem('r1', 'wb', 'constructor', {})).toBeNull();
    expect(rm.putBoardItem('r1', 'wb', 'strokes', null)).toBeNull();
    expect(rm.putBoardItem('r1', 'wb', 'strokes', { points: 'non' }).points).toEqual([]);
  });
  test('plafonds', () => {
    for (let i = 0; i < C.MAX_WB_POSTITS; i++) rm.putBoardItem('r1', 'wb', 'postits', { id: 'p' + i });
    expect(rm.putBoardItem('r1', 'wb', 'postits', { id: 'trop' })).toBeNull();
    for (let i = 0; i < C.MAX_WB_STROKES + 1; i++) rm.putBoardItem('r1', 'wb', 'strokes', { id: 's' + i });
    expect(rm.board('r1', 'wb').strokes.length).toBeLessThanOrEqual(C.MAX_WB_STROKES);
    expect(rm.board('r1', 'wb').strokes.pop().id).toBe('s' + C.MAX_WB_STROKES);
  });
});

describe('Minuteurs et votes', () => {
  beforeEach(() => { jest.useFakeTimers({ doNotFake: ['setImmediate'] }); setup(); });
  afterEach(() => jest.useRealTimers());
  test('pause puis reprise : le temps reprend où il s\'était arrêté', () => {
    const { timer } = rm.createTimer('r1', 'own', { duration: 300 });
    jest.advanceTimersByTime(60000);
    expect(rm.pauseTimer('r1', 'own', timer.id).timer).toMatchObject({ paused: true, remaining: 240 });
    jest.advanceTimersByTime(100000);
    expect(rm.pauseTimer('r1', 'own', timer.id).timer).toMatchObject({ paused: false, remaining: 240 });
    jest.advanceTimersByTime(40000);
    expect(rm.extendTimer('r1', 'own', timer.id, 60).timer.remaining).toBe(260);
  });
  test('durées bornées', () => {
    expect(rm.createTimer('r1', 'own', { duration: -5 }).timer.duration).toBe(5);
    expect(rm.createTimer('r1', 'own', { duration: 1e9 }).timer.duration).toBe(7200);
    expect(rm.createTimer('r1', 'own', { duration: 'abc' }).timer.duration).toBe(300);
  });
  test('un vote par personne, même après un rechargement', () => {
    join('a');
    const { vote } = rm.createVote('r1', 'own', { question: 'On y va ?', options: ['Oui', 'Non'] });
    expect(rm.castVote('r1', 'a', vote.id, 0).results.options[0].votes).toBe(1);
    join('a2', { clientId: 'client-a' });
    expect(rm.castVote('r1', 'a2', vote.id, 1).error).toBe('already_voted');
    expect(rm.castVote('r1', 'own', vote.id, 9).error).toBe('invalid_option');
    rm.endVote('r1', vote.id);
    expect(rm.castVote('r1', 'own', vote.id, 0).error).toBe('vote_not_found');
  });
  test('une longue journée de votes ne bloque pas les suivants', () => {
    for (let i = 0; i < C.MAX_VOTES_PER_ROOM * 2; i++) {
      const r = rm.createVote('r1', 'own', { question: 'Q' + i, options: ['a', 'b'] });
      expect(r.success).toBe(true);
      rm.endVote('r1', r.vote.id);
    }
  });
});

describe('Conversations et partages', () => {
  test('un message de groupe ne va qu\'à ceux qui entendent, et n\'est pas archivé', () => {
    const room = setup(); join('a'); join('b');
    rm.updatePosition('r1', 'own', { x: 5, y: 5 });
    rm.updatePosition('r1', 'a', { x: 6, y: 5 });
    rm.updatePosition('r1', 'b', { x: 15, y: 15 });
    expect(rm.audienceOf('r1', 'own').sort()).toEqual(['a', 'own']);
    rm.addChatMessage('r1', 'own', 'entre nous', 'group');
    rm.addChatMessage('r1', 'own', 'à tous');
    expect(room.chatHistory.map((m) => m.text)).toEqual(['à tous']);
    expect(rm.addChatMessage('r1', 'own', '   ')).toBeNull();
  });
  test('partage à toute la salle : animateur ou estrade seulement', () => {
    setup(); join('a');
    expect(rm.startShare('r1', 'a', { scope: 'room' }).share.scope).toBe('group');
    rm.addFurniture('r1', 'own', { type: 'stage', x: 5, y: 1 });
    rm.updatePosition('r1', 'a', { x: 7, y: 2 });
    expect(rm.startShare('r1', 'a', { scope: 'room' }).share.scope).toBe('room');
    expect(rm.startShare('r1', 'own', { scope: 'room' }).share.scope).toBe('room');
    rm.leaveRoom('r1', 'a');
    expect(rm.getRoom('r1').shares.size).toBe(1);
  });
});

describe('Persistance', () => {
  let dir;
  const open = () => new RoomManager({ persist: true, persistDir: dir });
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'salles-')); });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  test('tout survit à un redémarrage', () => {
    const a = open(), room = a.createRoom('p1', { name: 'Séminaire', environment: 'coworking', gridSize: 24, password: 'mdp' });
    a.furnish(room);
    a.joinRoom('p1', 's1', { pseudo: 'Alice', clientId: OWNER, creatorToken: room.creatorToken });
    const table = a.addFurniture('p1', 's1', { type: 'workTable', x: 10, y: 10, label: 'Table Nina' }).item;
    a.updateTableNotes('p1', table.id, 'Notes');
    a.putBoardItem('p1', 'wb_x', 'postits', { id: 'p', text: 'Idée' });
    a.voteBoardPostit('p1', 'wb_x', 'p', OWNER, 1);
    a.addChatMessage('p1', 's1', 'Bonjour');
    a.updateTheme('p1', 's1', { preset: 'nuit' });
    a.updateRoomSettings('p1', 's1', { audioRadius: 6, locked: true });
    a.updatePosition('p1', 's1', { x: 3.3, y: 14.2 });
    a.flush(); a.destroy();

    const b = open(), back = b.getRoom('p1');
    expect(back).toMatchObject({ name: 'Séminaire', environment: 'coworking', gridSize: 24, password: 'mdp', audioRadius: 6, locked: true, creatorClaimed: true });
    expect(back.participants.size).toBe(0);
    expect(back.furniture).toEqual(room.furniture);
    expect(b.getTableNotes('p1', table.id).content).toBe('Notes');
    expect(b.votesUsed('p1', 'wb_x', OWNER)).toBe(1);
    expect(back.chatHistory[0].text).toBe('Bonjour');
    expect(back.theme.preset).toBe('nuit');
    // La bulle de parole de la table fonctionne encore
    expect(b.spaceOf(back).zoneAt(11, 9.5).name).toBe('Table Nina');
    const p = b.joinRoom('p1', 's9', { pseudo: 'Alice', clientId: OWNER, creatorToken: room.creatorToken }).participant;
    expect(p).toMatchObject({ role: 'creator', x: 3.3, y: 14.2 });
    b.destroy();
  });

  test('une salle vide quitte la mémoire mais pas le disque ; détruite, elle disparaît', () => {
    const a = open();
    a.createRoom('p2', { name: 'X' });
    const code = a.getRoom('p2').inviteCode;
    a._evictRoom('p2');
    expect(a.rooms.has('p2')).toBe(false);
    expect(a.findRoomByInviteCode(code.toLowerCase())).toBe('p2');
    expect(a.getRoom('p2').name).toBe('X');
    a._destroyRoom('p2');
    expect(a.getRoom('p2')).toBeNull();
    a.destroy();
  });

  test('fichier abîmé ou identifiant piégé : pas de plantage', () => {
    const a = open();
    fs.writeFileSync(path.join(dir, 'casse.json'), '{"id":"casse",');
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(a.getRoom('casse')).toBeNull();
    spy.mockRestore();
    expect(a.getRoom('../../package')).toBeNull();
    expect(a.getRoom(undefined)).toBeNull();
    a.destroy();
  });

  test('une salle de l\'ancienne version s\'ouvre avec tout son contenu', () => {
    const old = {
      id: 'vieille', name: 'Codir', environment: 'open-space', gridSize: 20, creatorToken: 'a'.repeat(32), inviteCode: 'ABCDEF',
      theme: { mode: 'dark' }, themePresets: [], audioRadius: 4, stats: { messagesSent: 3, reactionsCount: 0, timeActive: 1 }, createdAt: 5,
      furniture: [{ id: 'furn_1', type: 'zoneMarker', x: 2, y: 2, width: 4, height: 4, rotation: 0 }, { id: 'furn_2', type: 'inconnu', x: 1, y: 1 }, { id: 'furn_3', type: 'door' }],
      tables: [{ id: 'table_1', name: 'Table Django', x: 9, y: 10 }], tableNotes: [['table_1', { content: 'À garder' }]],
      subRooms: [{ id: 'sub_1', name: 'Direction', x: 13, y: 8, width: 4, height: 4 }],
      zoneLabels: { '2,2': 'Coin Satie' },
      whiteboards: [
        { id: 'wb_whiteboard_12', strokes: [{ color: '#fff', width: 2, points: [{ x: 1, y: 1 }] }], texts: [], postits: [] },
        { id: 'wb_postItBoard_15', strokes: [], texts: [], postits: [{ id: 'p1', text: 'Décision', x: 1, y: 1, votes: 2 }] },
      ],
      nextTableId: 2, nextWhiteboardId: 3,
    };
    fs.writeFileSync(path.join(dir, 'vieille.json'), JSON.stringify(old));
    const a = open(), room = a.getRoom('vieille');
    a.furnish(room);
    const by = (t) => room.furniture.filter((f) => f.type === t);
    expect(by('workTable')[0]).toMatchObject({ id: 'table_1', label: 'Table Django' });
    expect(a.getTableNotes('vieille', 'table_1').content).toBe('À garder');
    expect(room.furniture.find((f) => f.label === 'Direction').type).toBe('privateRoom');
    expect(room.furniture.find((f) => f.id === 'furn_1').label).toBe('Coin Satie');
    expect(room.furniture.some((f) => f.type === 'inconnu' || f.type === 'door')).toBe(false);
    expect(a.board('vieille', by('postItBoard')[0].boardId).postits[0]).toMatchObject({ text: 'Décision', votes: 2 });
    expect(a.board('vieille', by('whiteboard')[0].boardId).strokes[0].id).toBeTruthy();
    // Quelqu'un ne peut toujours pas s'emparer d'une salle existante
    expect(a.joinRoom('vieille', 'x', { pseudo: 'X', isCreator: true }).participant.isAdmin).toBe(false);
    // Aménagée à la main : la grande pièce ne bouge pas, la terrasse et les salles arrivent autour.
    expect(room).toMatchObject({ environment: 'open-space', gridSize: 20 });
    expect(room.annexes).toHaveLength(4);
    expect(room.furniture.find((f) => f.id === 'table_1')).toMatchObject({ x: 9, y: 10 });
    a.destroy();
  });

  test('une salle jamais aménagée à la main passe au lieu commun, tableaux compris', () => {
    const a = open(), room = a.createRoom('nue', { name: 'Nue', environment: 'open-space', gridSize: 16 });
    a.furnish(room);
    const wb = room.furniture.find((f) => f.type === 'whiteboard');
    a.putBoardItem('nue', wb.boardId || 'wb_' + wb.id, 'texts', { id: 't1', text: 'Avant', x: 0, y: 0 });
    a.flush(); a.destroy();
    const file = path.join(dir, 'nue.json'), snap = JSON.parse(fs.readFileSync(file, 'utf8'));
    snap.furniture = snap.furniture.filter((f) => !f.id.startsWith('furn_annexe_')); delete snap.annexes;
    fs.writeFileSync(file, JSON.stringify(snap));
    const b = open(), back = b.getRoom('nue');
    expect(back).toMatchObject({ environment: 'commun', gridSize: 26 });
    expect(back.annexes).toHaveLength(4);
    expect(back.furniture.filter((f) => f.type === 'whiteboard').some((f) => (b.board('nue', f.boardId || 'wb_' + f.id) || { texts: [] }).texts.some((t) => t.text === 'Avant'))).toBe(true);
    b.destroy();
  });
});
