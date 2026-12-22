const Environments = require('../client/js/environments');
const Space = require('../shared/space');

const ENVS = [...Object.keys(Environments.presets), ...Object.keys(Environments.facilitationPresets)];
const SIZES = [10, 12, 14, 17, 20, 24, 28, 40];
const item = (type, x, y, extra) => Object.assign({ id: type + x + '_' + y, type, x, y, rotation: 0 }, extra);

describe('Plans de départ', () => {
  for (const env of ENVS) {
    test(`${env} : rien d'encastré, tout est atteignable, à toutes les tailles`, () => {
      for (const gs of SIZES) {
        const f = Space.layout(env, gs), s = Space.build(f, gs), problems = [];
        const boxes = f.map((i) => [i, Space.solids(i, gs)]);
        for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++) {
          for (const p of boxes[a][1]) for (const q of boxes[b][1]) {
            if (p[0] < q[2] - 0.04 && p[2] > q[0] + 0.04 && p[1] < q[3] - 0.04 && p[3] > q[1] + 0.04) problems.push(`${boxes[a][0].type}/${boxes[b][0].type}`);
          }
        }
        for (const i of f) {
          const p = Space.footprint(i);
          if (p.x0 < -0.01 || p.y0 < -0.01 || p.x1 > gs + 0.01 || p.y1 > gs + 0.01) problems.push(`${i.type} hors les murs`);
          if (Space.overlapsZone(f, i)) problems.push(`${i.type} chevauche un espace`);
        }
        const c = s.nearestFree(gs / 2, gs / 2);
        for (const seat of s.seats) if (!s.pathToSeat(c.x, c.y, seat)) problems.push(`siège ${seat.key} inaccessible`);
        for (const z of s.zones) {
          const path = s.findPath(c.x, c.y, z.cx, z.cy), end = path && path[path.length - 1];
          if (!end || s.zoneAt(end.x, end.y) !== z) problems.push(`espace ${z.name} inaccessible`);
        }
        expect({ gs, problems }).toEqual({ gs, problems: [] });
      }
    });
    test(`${env} : estrade, écran, tableau et mur de post-it présents`, () => {
      const types = Space.layout(env, 20).map((f) => f.type);
      expect(types.some((t) => /stage/i.test(t))).toBe(true);
      for (const t of ['screen', 'whiteboard', 'postItBoard']) expect(types).toContain(t);
    });
  }
  test('identifiants stables d\'un appel à l\'autre', () => {
    expect(Space.layout('open-space', 20)).toEqual(Space.layout('open-space', 20));
  });
});

describe('Collisions et déplacements', () => {
  const s = Space.build([item('largeTable', 8, 9)], 20);
  test('on glisse le long d\'un obstacle, sans jamais finir dedans', () => {
    let x = 7, y = 9.2;
    for (let i = 0; i < 200; i++) { const q = s.resolve(x + 0.06, y + 0.02); x = q.x; y = q.y; expect(s.isFree(x, y, Space.BODY - 0.01)).toBe(true); }
    expect(y).toBeGreaterThan(10); // a contourné la table par le bas
  });
  test('poussé au cœur d\'un meuble, on en ressort', () => {
    const q = s.resolve(10, 10);
    expect(s.isFree(q.x, q.y)).toBe(true);
  });
  test('les murs de la salle retiennent', () => {
    const q = s.resolve(-5, 50);
    expect(q.x).toBeGreaterThan(0.2);
    expect(q.y).toBeLessThan(19.8);
  });
  test('le chemin contourne et ne traverse rien', () => {
    const path = s.findPath(10, 7, 10, 13);
    let x = 10, y = 7;
    for (const p of path) { expect(s.clear(x, y, p.x, p.y)).toBe(true); x = p.x; y = p.y; }
    expect(Math.hypot(x - 10, y - 13)).toBeLessThan(0.05);
  });
  test('salle fermée : on n\'entre que par la porte', () => {
    const room = item('privateRoom', 12, 12, { width: 6, height: 5 }), r = Space.build([room], 20), d = Space.doorPoint(room, 20);
    const path = r.findPath(5, 5, 15, 14);
    let x = 5, y = 5, crossing = null;
    for (const p of path) {
      for (let i = 1; i <= 100; i++) { const px = x + (p.x - x) * i / 100, py = y + (p.y - y) * i / 100; if (!crossing && r.zoneAt(px, py)) crossing = { x: px, y: py }; }
      x = p.x; y = p.y;
    }
    expect(r.zoneAt(x, y).item).toBe(room);
    expect(Math.hypot(crossing.x - d.x, crossing.y - d.y)).toBeLessThan(Space.DOORWAY / 2);
  });
  test('la porte s\'ouvre toujours vers l\'intérieur de la salle', () => {
    for (const [x, y] of [[0, 0], [14, 0], [0, 15], [14, 15]]) {
      const d = Space.doorPoint(item('privateRoom', x, y, { width: 6, height: 5 }), 20);
      expect(d.x > 0.5 && d.y > 0.5 && d.x < 19.5 && d.y < 19.5).toBe(true);
    }
  });
  test('l\'estrade surélève progressivement', () => {
    const e = Space.build([item('stage', 5, 5)], 20);
    expect(e.elevationAt(7, 6)).toBeCloseTo(Space.STAGE_H);
    expect(e.elevationAt(2, 2)).toBe(0);
    const edge = e.elevationAt(5, 6.5);
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(Space.STAGE_H);
  });
});

describe('Qui entend qui', () => {
  const s = Space.build([
    item('privateRoom', 0, 0, { width: 6, height: 5 }), item('privateRoom', 14, 0, { width: 6, height: 5, id: 'autre' }),
    item('zoneMarker', 0, 14, { width: 6, height: 6 }), item('stage', 8, 0), item('workTable', 14, 14),
  ], 20);
  const at = (x, y, extra) => Object.assign({ x, y, zone: s.zoneAt(x, y), stage: s.stageAt(x, y) }, extra);
  const hears = (a, b, r = 3) => !!Space.hearing(a, b, r);

  test('à l\'air libre, c\'est la distance qui décide', () => {
    expect(hears(at(10, 10), at(12, 10))).toBe(true);
    expect(hears(at(10, 10), at(14, 10))).toBe(false);
    expect(hears(at(10, 10), at(14, 10), 5)).toBe(true);
  });
  test('la voix baisse avec la distance, sans jamais s\'éteindre avant le bord', () => {
    const v = (d) => Space.hearing(at(8, 10), at(8 + d, 10), 4).volume;
    expect(v(1)).toBe(1);
    expect(v(3.5)).toBeLessThan(v(2.5));
    expect(v(3.99)).toBeGreaterThan(0.2);
  });
  test('au bord du rayon, la voix ne hache pas', () => {
    const a = at(10, 10), b = at(13.2, 10);
    expect(Space.hearing(a, b, 3, false)).toBeNull();
    expect(Space.hearing(a, b, 3, true)).not.toBeNull();
  });
  test('un petit groupe s\'entend de proche en proche', () => {
    const p = [at(8, 10, { id: 'a' }), at(10.5, 10, { id: 'b' }), at(12.8, 10, { id: 'c' }), at(8, 18, { id: 'd' })];
    const g = Space.clusters(p, 3);
    expect(g.get('a')).toBe(g.get('c'));
    expect(g.has('d')).toBe(false);
    expect(Space.hearing(p[0], p[2], 3)).toBeNull();
    expect(Space.hearing(p[0], p[2], 3, false, true).volume).toBeGreaterThan(0);
    expect(Space.hearing(p[0], at(14, 10), 3, false, true)).toBeNull(); // la chaîne a une limite
  });
  test('salle fermée : étanche dans les deux sens, même collé au mur', () => {
    const inside = at(5.7, 2.5), outside = at(6.3, 2.5);
    expect(hears(outside, inside)).toBe(false);
    expect(hears(inside, outside)).toBe(false);
    expect(hears(at(1, 1), inside)).toBe(true);
    expect(hears(at(16, 2), inside)).toBe(false); // deux salles fermées ne communiquent pas
  });
  test('dans une même zone ou à la même table, tout le monde s\'entend', () => {
    expect(hears(at(0.5, 14.5), at(5.5, 19.5), 0.5)).toBe(true);
    expect(hears(at(13.4, 13.4), at(17.6, 16.6), 0.5)).toBe(true);
  });
  test('l\'estrade porte dans toute la salle, sauf dans les salles fermées', () => {
    expect(hears(at(19, 19), at(10, 1))).toBe(true);
    expect(hears(at(2, 2), at(10, 1))).toBe(false);
    expect(hears(at(10, 1), at(19, 19))).toBe(false); // le public n'est pas amplifié
  });
  test('l\'annonce d\'un animateur passe partout', () => {
    expect(hears(at(2, 2), at(19, 10, { broadcasting: true }))).toBe(true);
  });
});
