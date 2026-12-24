// L'API de scènes : une adresse donne toujours un lieu juste, où personne n'est
// posé dans un meuble ni sur quelqu'un d'autre.
const Scenes = require('../shared/scene');
const Space = require('../shared/space');
const make = (q) => { const { config, notes } = Scenes.read(Object.fromEntries(new URLSearchParams(q))); return { config, notes, scene: Scenes.compose(config) }; };
const LIEUX = Object.keys(Scenes.OPTIONS.lieu.valeurs), ACTES = Object.keys(Scenes.ACTIVITES);

// Tout le monde est là, à une vraie place, sans se marcher dessus.
function sound({ config, scene }) {
  const s = Space.build(scene.meubles, scene.taille, scene.annexes), wrong = [];
  if (scene.personnes.length !== config.personnes) wrong.push('compte ' + scene.personnes.length + '/' + config.personnes);
  for (const p of scene.personnes) {
    if (![p.x, p.y, p.dx, p.dy].every(Number.isFinite)) wrong.push(p.id + ' sans place');
    if (p.assis ? !s.seats.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 0.02) : !s.isFree(p.x, p.y, 0.24)) wrong.push(p.id + ' ' + p.activite + ' dans un meuble');
    for (const o of scene.personnes) if (o.id > p.id && Math.hypot(o.x - p.x, o.y - p.y) < 0.4) wrong.push(p.id + ' et ' + o.id + ' au même endroit');
    if (!scene.postes.some((q) => q.id === p.poste && q.membres.includes(p.id))) wrong.push(p.id + ' sans poste');
  }
  return wrong;
}

test('sans réglage, une quinzaine de personnes qui collaborent', () => {
  const m = make(''); expect(m.notes).toEqual([]); expect(m.scene.personnes).toHaveLength(15); expect(sound(m)).toEqual([]);
  expect(new Set(m.scene.personnes.map((p) => p.activite)).size).toBeGreaterThanOrEqual(4); expect(new Set(m.scene.personnes.map((p) => p.prenom)).size).toBe(15);
});
test.each(LIEUX)('lieu « %s » : chaque activité place bien tout le monde', (lieu) => { for (const a of ['mixte', ...ACTES]) for (const n of [1, 7, 15, 40]) expect([lieu, a, n, sound(make(`lieu=${lieu}&activite=${a}&personnes=${n}`))]).toEqual([lieu, a, n, []]); });
test('les extrêmes tiennent : soixante personnes, petite pièce, aucune annexe', () => {
  for (const q of ['personnes=60', 'personnes=60&taille=14&salles=0&terrasse=non', 'personnes=0', 'personnes=60&activite=presenter&lieu=conference', 'personnes=60&activite=fete&lieu=vide', 'personnes=30&taille=10&salles=3']) expect([q, sound(make(q))]).toEqual([q, []]);
});
test('la même adresse donne la même scène, une autre graine en donne une autre', () => {
  const a = JSON.stringify(make('graine=paris').scene); expect(JSON.stringify(make('graine=paris').scene)).toBe(a); expect(JSON.stringify(make('graine=lyon').scene)).not.toBe(a);
});
test('les doses se respectent, et suffisent à dire combien on est', () => {
  const m = make('activite=collaborer:10,pause:4,circuler:1'); expect(m.config.personnes).toBe(15); const n = (a) => m.scene.personnes.filter((p) => p.activite === a).length; expect([n('collaborer'), n('pause'), n('circuler')]).toEqual([10, 4, 1]);
});
test('ce qui n\'est pas compris est signalé, jamais bloquant', () => {
  const m = make('lieu=lune&personnes=900&zoom=abc&lumiere=NUIT&activite=dormir,pause&tenues=zz,1f3a8b,fff&inconnu=1&meubles=licorne:3,3;chaise:4,4');
  expect(m.config).toMatchObject({ lieu: 'seminaire', personnes: 60, zoom: 1, lumiere: 'nuit', activite: [{ id: 'pause', poids: null }], tenues: ['#1f3a8b', '#ffffff'], meubles: [{ type: 'chair', x: 4, y: 4, rotation: 0 }] }); expect(m.notes).toHaveLength(6); expect(sound(m)).toEqual([]);
  for (const k of ['__proto__', 'constructor', 'toString']) expect(make('lieu=' + k + '&activite=' + k).config).toMatchObject({ lieu: 'seminaire', activite: 'mixte' });
});
test('meubler une pièce vide : les noms français et les identifiants marchent', () => {
  const m = make('lieu=vide&salles=0&terrasse=non&taille=12&personnes=6&activite=collaborer&meubles=table-de-travail:6,6;Mur de post-it:6,0.5;chair:5,4.8;chair:7,4.8;whiteboard:0.5,6,90');
  expect(m.notes).toEqual([]); expect(m.scene.meubles.map((f) => f.type)).toEqual(['workTable', 'postItBoard', 'chair', 'chair', 'whiteboard']); expect(m.scene.annexes).toEqual([]); expect(sound(m)).toEqual([]);
});
test('l\'adresse se relit à l\'identique et n\'écrit que ce qui change', () => {
  expect(Scenes.query(Scenes.read({}).config)).toBe('');
  const q = 'lieu=world-cafe&salles=0&terrasse=non&meubles=plant:3,3;couch:5,5,90&personnes=22&activite=collaborer:12,pause:10&prenoms=Zoé,Tom&tenues=1f3a8b,ffde59&fond=ffffff&ecran=Bienvenue|Le cap & la suite&hauteur=50&zoom=1.4&graine=été', c = make(q).config, again = Scenes.query(c); expect(make(again).config).toEqual(c); expect(Scenes.query(make(again).config)).toBe(again);
});
