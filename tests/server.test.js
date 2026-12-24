// Le vrai serveur, sur un port libre, avec de vraies connexions.
process.env.PORT = '0';
process.env.INSUFFLE_ADMIN_KEY = 'cle-de-test';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { io: connect } = require('socket.io-client');
const { iceServers } = require('../server/ice');

jest.spyOn(console, 'log').mockImplementation(() => {});
const { server, io } = require('../server/index');
const rm = require('../server/room-manager');

let base, sockets = [];
beforeAll(async () => {
  if (!server.listening) await new Promise((r) => server.once('listening', r));
  base = 'http://localhost:' + server.address().port;
});
afterEach(() => { sockets.forEach((s) => s.close()); sockets = []; });
afterAll(async () => { rm.destroy(); await new Promise((r) => io.close(r)); });

const post = (url, body, headers) => fetch(base + url, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, headers), body: JSON.stringify(body) });
let ip = 0; // chaque création vient d'une adresse différente, sinon le frein s'en mêle
const create = async (extra) => (await post('/api/rooms', Object.assign({ name: 'Test', code: 'insuffle' }, extra), { 'x-forwarded-for': '10.0.0.' + (++ip) })).json();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function client() {
  const s = connect(base, { transports: ['websocket'], forceNew: true });
  sockets.push(s);
  s.ask = (event, data) => s.timeout(2000).emitWithAck(event, data === undefined ? {} : data);
  s.next = (event, match) => new Promise((ok, ko) => {
    const t = setTimeout(() => ko(new Error('rien reçu : ' + event)), 2000);
    const h = (d) => { if (!match || match(d)) { clearTimeout(t); s.off(event, h); ok(d); } };
    s.on(event, h);
  });
  s.log = [];
  s.onAny((event, data) => s.log.push([event, data]));
  s.got = (event) => s.log.filter((l) => l[0] === event).map((l) => l[1]);
  return s;
}
async function enter(roomId, extra) {
  const s = client();
  const r = await s.ask('join-room', Object.assign({ roomId, pseudo: 'Invité', clientId: 'client-' + Math.random().toString(36).slice(2) }, extra));
  s.me = r.you && r.you.socketId;
  return [s, r];
}

describe('Pages et API', () => {
  test('santé, accueil, salle et lien court', async () => {
    expect(await (await fetch(base + '/health')).json()).toMatchObject({ status: 'ok', version: require('../package.json').version });
    const { roomId } = await create({ name: 'Codir <script>alert(1)</script>' });
    for (const url of ['/', '/client/index.html', '/r/' + roomId, '/client/room.html?room=' + roomId]) {
      const res = await fetch(base + url), html = await res.text();
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toMatch(/no-cache/);
      expect(html).not.toMatch(/\{\{\w+\}\}/);
      expect(html).not.toContain('<script>alert(1)');
      const asset = /\/v\/[0-9a-f]{10}\/client\/[\w./-]+\.(css|js)/.exec(html);
      const file = await fetch(base + asset[0]);
      expect(file.status).toBe(200);
      expect(file.headers.get('cache-control')).toMatch(/immutable/);
    }
  });
  test('créer une salle demande le bon code et un nom', async () => {
    expect((await post('/api/rooms', { name: 'X', code: 'faux' })).status).toBe(403);
    expect((await post('/api/rooms', { name: ' ', code: 'insuffle' })).status).toBe(400);
    const r = await create();
    expect(r).toMatchObject({ url: '/r/' + r.roomId });
    expect(r.creatorToken).toMatch(/^[0-9a-f]{32}$/);
    const info = await (await fetch(base + '/api/rooms/' + r.roomId)).json();
    expect(info.name).toBe('Test');
    expect(JSON.stringify(info)).not.toContain(r.creatorToken);
    expect((await fetch(base + '/api/rooms/nexistepas')).status).toBe(404);
  });
  test('deviner un code au hasard est freiné', async () => {
    let last;
    for (let i = 0; i < 22; i++) last = await fetch(base + '/api/invite/ZZZZZZ', { headers: { 'x-forwarded-for': '9.9.9.9' } });
    expect(last.status).toBe(429);
  });
  test('JSON cassé : 400, pas de trace interne', async () => {
    const res = await fetch(base + '/api/rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' });
    expect(res.status).toBe(400);
    expect(await res.text()).not.toMatch(/at |node_modules/);
  });
  test('tableau de bord fermé sans la clé', async () => {
    expect((await fetch(base + '/insuffle-read/api/sessions')).status).toBe(401);
    expect((await fetch(base + '/insuffle-read/api/sessions', { headers: { 'x-admin-key': 'cle-de-test' } })).status).toBe(200);
  });
  test('relais TURN : lu dans data/relais.json quand rien n\'est réglé, sans jamais donner la clé', () => {
    const f = path.join(os.tmpdir(), 'relais-' + process.pid + '.json'); fs.writeFileSync(f, JSON.stringify({ urls: ['turn:a:3478?transport=udp'], secret: 'cle-du-relais' }));
    const l = iceServers({}, 1000000, f), env = iceServers({ TURN_URLS: 'turn:b:3478', TURN_SECRET: 's' }, 1000000, f); fs.writeFileSync(f, '{ abîmé'); const broken = iceServers({}, 1000000, f); fs.rmSync(f);
    expect(l[1]).toMatchObject({ urls: ['turn:a:3478?transport=udp'], username: '44200' }); expect(JSON.stringify(l)).not.toContain('cle-du-relais');
    expect(env[1].urls).toEqual(['turn:b:3478']); expect(broken).toHaveLength(1);
  });
  test('relais TURN : absent par défaut, éphémère avec un secret', () => {
    expect(iceServers({}, null, '/rien').length).toBe(1);
    const [, turn] = iceServers({ TURN_URLS: 'turn:a:3478, turns:a:5349', TURN_SECRET: 's' }, 1000000);
    expect(turn.urls).toEqual(['turn:a:3478', 'turns:a:5349']);
    expect(turn.username).toBe(String(1000 + 43200));
    expect(turn.credential).toMatch(/^[\w+/]+=*$/);
    expect(turn.credential).not.toContain('s:');
  });
});

describe('API de scènes', () => {
  const ask = (q, from) => fetch(base + '/api/scene?' + q, { headers: { 'x-forwarded-for': from || '10.1.0.1' } });
  test('décrit une scène, ouverte à tous, sans rien créer', async () => {
    const before = rm.rooms.size, r = await ask('personnes=15&activite=collaborer&licorne=1'), d = await r.json();
    expect(r.status).toBe(200); expect(r.headers.get('access-control-allow-origin')).toBe('*'); expect(r.headers.get('set-cookie')).toBeNull();
    expect(d.scene.personnes).toHaveLength(15); expect(d.url).toBe(base + '/scene?activite=collaborer'); expect(d.iframe).toContain('/scene?activite=collaborer'); expect(d.notes).toHaveLength(1); expect(rm.rooms.size).toBe(before);
    expect(await (await ask('activite=collaborer&personnes=15')).json()).toMatchObject({ scene: d.scene });
  });
  test('des réglages tordus ne cassent rien', async () => {
    for (const q of ['personnes=-5', 'personnes=1e9', 'personnes=NaN', 'lieu=__proto__&activite=constructor', 'ecran=%3Cscript%3Ealert(1)%3C/script%3E', 'meubles=' + 'chaise:4,4;'.repeat(400), 'personnes=3&personnes=9', 'lieu[a]=b', 'graine=' + 'x'.repeat(4000)]) { const r = await ask(q); expect([q.slice(0, 40), r.status]).toEqual([q.slice(0, 40), 200]); expect((await r.json()).iframe).not.toContain('<script'); }
  });
  test('seule la scène s\'affiche sur un autre site', async () => {
    const get = async (p) => (await fetch(base + p)).headers, scene = await get('/scene');
    expect(scene.get('x-frame-options')).toBeNull(); expect(scene.get('content-security-policy')).toContain('frame-ancestors *'); expect(scene.get('permissions-policy')).toContain('microphone=()');
    for (const p of ['/', '/scene/composer', '/insuffle-read', '/api/rooms/abc']) expect([p, (await get(p)).get('x-frame-options')]).toEqual([p, 'SAMEORIGIN']);
  });
  test('une salle ne s\'affiche que chez les sites autorisés', async () => {
    for (const p of ['/r/abc', '/client/room.html?room=abc']) { const h = (await fetch(base + p)).headers; expect([p, h.get('x-frame-options'), h.get('content-security-policy')]).toEqual([p, null, "frame-ancestors 'self' https://la-facilitation.fr"]); }
  });
  test('un visiteur qui abuse attend, les autres non', async () => {
    let last; for (let i = 0; i < 101; i++) last = (await ask('personnes=1&salles=0&terrasse=non&lieu=vide&graine=g' + i, '10.1.0.9')).status;
    expect(last).toBe(429); expect((await ask('personnes=1&salles=0&terrasse=non&lieu=vide&graine=g5', '10.1.0.9')).status).toBe(200); expect((await ask('personnes=2&lieu=vide', '10.1.0.10')).status).toBe(200);
  });
});

describe('Changer d\'allure en pleine réunion', () => {
  test('le nouveau prénom et la nouvelle tenue arrivent chez les autres et restent au retour', async () => {
    const { roomId } = await create();
    const [a] = await enter(roomId, { pseudo: 'Alice', clientId: 'client-alice-allure' }), [b] = await enter(roomId, { pseudo: 'Bruno' });
    const seen = b.next('profile-changed');
    const r = await a.ask('update-profile', { pseudo: '  Alice L.  ', colors: { shirt: '#ffde59', skin: 'pas une couleur' }, hairStyle: 'long', accessory: 'glasses' });
    expect(r.success).toBe(true);
    const p = await seen;
    expect(p).toMatchObject({ socketId: a.me, pseudo: 'Alice L.', hairStyle: 'long', accessory: 'glasses' });
    expect(p.colors.shirt).toBe('#ffde59');
    expect(p.colors.skin).toMatch(/^#[0-9a-f]{6}$/i);
    expect((await a.ask('update-profile', { pseudo: '', hairStyle: 'inconnue' })).profile).toMatchObject({ pseudo: 'Alice L.', hairStyle: 'long' });
  });
  test('sans être dans une salle, rien ne se passe', async () => {
    const s = client();
    const r = await s.ask('update-profile', { pseudo: 'Fantôme' }).catch((e) => ({ error: e.message }));
    expect(r.success).toBeFalsy();
  });
});

describe('Temps réel', () => {
  test('messages mal formés : le serveur reste debout', async () => {
    const { roomId } = await create();
    const [s] = await enter(roomId);
    const bad = [undefined, null, 42, 'x', [], { a: { b: 1 } }, { roomId: {} }, { moves: 'x' }, { targetSocketId: {} }, { item: 3, kind: 'postits', boardId: {} }];
    const events = ['position-update', 'rtc-signal', 'share-start', 'mute-changed', 'broadcast', 'promote-admin', 'kick-participant', 'update-room', 'update-theme', 'change-environment',
      'resize-grid', 'add-furniture', 'update-furniture', 'remove-furniture', 'board-open', 'board-put', 'board-remove', 'board-vote', 'board-live', 'board-meta', 'get-notes', 'update-notes', 'create-vote',
      'cast-vote', 'end-vote', 'create-timer', 'pause-timer', 'set-status', 'reaction', 'trigger-effect', 'admin-teleport', 'chat-message', 'chat-typing', 'game-event', 'set-participant-muted'];
    const outsider = client();
    for (const e of [...events, 'join-room', 'leave-room']) { for (const d of bad) { outsider.emit(e, d); } outsider.emit(e); }
    for (const e of events) { for (const d of bad) s.emit(e, d); s.emit(e); }
    await wait(300);
    expect((await fetch(base + '/health')).status).toBe(200);
    expect(await s.ask('ping-measure')).toEqual({ ok: true });
  });

  test('entrer, se voir, bouger, partir', async () => {
    const { roomId, creatorToken } = await create();
    const [a, ra] = await enter(roomId, { pseudo: 'Alice', creatorToken });
    expect(ra.you.role).toBe('creator');
    expect(ra.furniture.length).toBeGreaterThan(5);
    const joined = a.next('participant-joined');
    const [b, rb] = await enter(roomId, { pseudo: 'Bob', hairStyle: 'long', accessory: 'glasses' });
    expect(await joined).toMatchObject({ socketId: b.me, pseudo: 'Bob', hairStyle: 'long', accessory: 'glasses' });
    expect(rb.participants.map((p) => p.pseudo)).toEqual(['Alice']);
    expect(rb.creatorToken).toBeUndefined();
    const moved = a.next('participant-moved');
    b.emit('position-update', { x: 3, y: 4, direction: { dx: 1, dy: 0 }, isWalking: true, pose: 'sit' });
    expect(await moved).toEqual({ socketId: b.me, x: 3, y: 4, direction: { dx: 1, dy: 0 }, isWalking: true, pose: 'sit' });
    const left = a.next('participant-left');
    b.emit('leave-room', {});
    expect((await left).socketId).toBe(b.me);
  });

  test('mot de passe : le créateur passe, les autres non, isCreator ne ruse pas', async () => {
    const { roomId, creatorToken } = await create({ password: 'mdp' });
    expect((await enter(roomId))[1].error).toBe('invalid_password');
    expect((await enter(roomId, { isCreator: true }))[1].error).toBe('invalid_password');
    expect((await enter(roomId, { password: 'mdp' }))[1].you.isAdmin).toBe(false);
    expect((await enter(roomId, { creatorToken }))[1].you.isAdmin).toBe(true);
  });

  test('un second onglet prend la place du premier', async () => {
    const { roomId } = await create();
    const [a] = await enter(roomId, { clientId: 'client-unique' });
    const replaced = a.next('replaced');
    const [, r] = await enter(roomId, { clientId: 'client-unique' });
    await replaced;
    expect(r.participants).toEqual([]);
    expect((await a.ask('chat-message', { text: 'fantôme' })).error).toBe('not_in_room');
  });

  test('coupure réseau : la personne reste visible, puis revient à sa place', async () => {
    const { roomId } = await create();
    const [a] = await enter(roomId);
    const [b] = await enter(roomId, { clientId: 'client-bbbbbb' });
    b.emit('position-update', { x: 6.5, y: 9.5 });
    await a.next('participant-moved');
    const gone = a.next('participant-disconnected');
    b.close();
    await gone;
    const left = a.next('participant-left');
    const [, r] = await enter(roomId, { clientId: 'client-bbbbbb' });
    expect(await left).toMatchObject({ socketId: b.me, replacedBy: r.you.socketId });
    expect(Math.hypot(r.you.x - 6.5, r.you.y - 9.5)).toBeLessThan(1);
  });

  test('l\'exclu ne reçoit plus rien', async () => {
    const { roomId, creatorToken } = await create();
    const [a] = await enter(roomId, { creatorToken });
    const [b] = await enter(roomId);
    const kicked = b.next('kicked');
    expect(await a.ask('kick-participant', { targetSocketId: b.me })).toEqual({ success: true });
    await kicked;
    await a.ask('chat-message', { text: 'secret' });
    await wait(80);
    expect(b.got('chat-message')).toEqual([]);
  });

  test('la signalisation ne sort pas de la salle', async () => {
    const one = await create(), two = await create();
    const [a] = await enter(one.roomId), [b] = await enter(one.roomId), [x] = await enter(two.roomId);
    const sig = b.next('rtc-signal');
    a.emit('rtc-signal', { to: b.me, data: { sdp: 'v=0' } });
    a.emit('rtc-signal', { to: x.me, data: { sdp: 'intrus' } });
    expect(await sig).toEqual({ from: a.me, data: { sdp: 'v=0' } });
    await wait(60);
    expect(x.got('rtc-signal')).toEqual([]);
  });

  test('chat de groupe : invisible pour ceux qui n\'entendent pas', async () => {
    const { roomId } = await create();
    const [a] = await enter(roomId), [b] = await enter(roomId), [c] = await enter(roomId);
    const s = rm.spaceOf(rm.getRoom(roomId)), p = s.nearestFree(10, 11);
    a.emit('position-update', { x: p.x, y: p.y });
    b.emit('position-update', { x: p.x + 0.8, y: p.y });
    c.emit('position-update', { x: 1.5, y: 18.5 });
    await wait(60);
    await a.ask('chat-message', { text: 'entre nous', scope: 'group' });
    await wait(60);
    expect(b.got('chat-message').length).toBe(1);
    expect(c.got('chat-message')).toEqual([]);
  });

  test('tableau partagé : traits, post-it et votes arrivent chez les autres', async () => {
    const { roomId } = await create();
    const [a] = await enter(roomId), [b] = await enter(roomId, { pseudo: 'Bob' });
    await a.ask('board-open', { boardId: 'wb_1' });
    const got = a.next('board-put');
    await b.ask('board-put', { boardId: 'wb_1', kind: 'postits', item: { id: 'p1', text: '<b>Idée</b>' } });
    expect((await got).item).toMatchObject({ text: '<b>Idée</b>', pseudo: 'Bob', votes: 0 });
    const voted = b.next('board-put');
    expect((await a.ask('board-vote', { boardId: 'wb_1', id: 'p1', delta: 1 })).used).toBe(1);
    expect((await voted).item.votes).toBe(1);
    const [, late] = await enter(roomId);
    expect(late.success).toBe(true);
    expect((await b.ask('board-open', { boardId: 'wb_1' })).board.postits.length).toBe(1);
  });

  test('arriver en retard : minuteur, vote et partages en cours sont là', async () => {
    const { roomId, creatorToken } = await create();
    const [a] = await enter(roomId, { creatorToken });
    await a.ask('create-timer', { duration: 120, label: 'Tour de table' });
    await a.ask('create-vote', { question: 'Prêts ?', options: ['Oui', 'Non'] });
    await a.ask('share-start', { scope: 'room' });
    const [, r] = await enter(roomId);
    expect(r.timers[0]).toMatchObject({ label: 'Tour de table', running: true });
    expect(r.timers[0].remaining).toBeGreaterThan(118);
    expect(r.votes[0].question).toBe('Prêts ?');
    expect(r.shares[0]).toMatchObject({ socketId: a.me, scope: 'room' });
  });

  test('partage coupé net quand la personne perd sa connexion', async () => {
    const { roomId } = await create();
    const [a] = await enter(roomId), [b] = await enter(roomId);
    await a.ask('share-start', {});
    const stopped = b.next('share-stopped');
    a.close();
    expect((await stopped).socketId).toBe(a.me);
  });

  test('fermer puis rouvrir la salle', async () => {
    const { roomId, creatorToken } = await create();
    const [a] = await enter(roomId, { creatorToken }), [b] = await enter(roomId);
    expect((await b.ask('close-room')).error).toBe('not_creator');
    const closed = b.next('room-closed');
    await a.ask('close-room');
    await closed;
    expect((await enter(roomId))[1].error).toBe('room_closed');
    expect((await enter(roomId, { creatorToken }))[1].canReopen).toBe(true);
    expect((await enter(roomId, { creatorToken, reopen: true }))[1].success).toBe(true);
    expect((await enter(roomId))[1].success).toBe(true);
  });

  test('changer de plan : tout le monde reçoit le même mobilier et personne n\'est coincé', async () => {
    const { roomId, creatorToken } = await create();
    const [a] = await enter(roomId, { creatorToken }), [b] = await enter(roomId);
    const change = b.next('layout-changed'), moved = b.next('force-moved');
    await a.ask('change-environment', { environment: 'salle-de-conference' });
    const l = await change, room = rm.getRoom(roomId);
    expect(l.furniture).toEqual(room.furniture);
    const p = await moved;
    expect(rm.spaceOf(room).isFree(p.x, p.y)).toBe(true);
  });

  test('répartir en groupes : chacun arrive à une place libre et distincte', async () => {
    const { roomId, creatorToken } = await create();
    const [a] = await enter(roomId, { creatorToken }), others = [];
    for (let i = 0; i < 4; i++) others.push((await enter(roomId))[0]);
    const tp = a.next('participants-teleported');
    await a.ask('admin-teleport', { moves: others.map((o) => ({ socketId: o.me, x: 9, y: 9 })), reason: 'Groupe 1' });
    const { moves } = await tp, s = rm.spaceOf(rm.getRoom(roomId));
    expect(moves.length).toBe(4);
    moves.forEach((m, i) => {
      expect(s.isFree(m.x, m.y)).toBe(true);
      moves.slice(0, i).forEach((o) => expect(Math.hypot(o.x - m.x, o.y - m.y)).toBeGreaterThan(0.5));
    });
  });

  test('inondation : le trop-plein est ignoré', async () => {
    const { roomId } = await create();
    const [a] = await enter(roomId), [b] = await enter(roomId);
    for (let i = 0; i < 300; i++) a.emit('position-update', { x: 5, y: 5 });
    await wait(200);
    expect(b.got('participant-moved').length).toBeLessThanOrEqual(60);
  });
});
