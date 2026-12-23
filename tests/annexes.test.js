const Environments = require('../client/js/environments');
const Space = require('../shared/space');

const ENVS = [...Object.keys(Environments.presets), ...Object.keys(Environments.facilitationPresets)];
const ofType = (list, t) => list.filter((f) => f.type === t).length;

describe('Terrasse et salles de réunion', () => {
  for (const env of ENVS) {
    test(`${env} : une terrasse et trois salles, à toutes les tailles, atteignables à pied`, () => {
      for (const gs of [10, 14, 20, 26, 40]) {
        const base = Space.layout(env, gs), { annexes, furniture } = Space.place(env, gs), problems = [];
        const main = furniture.filter((f) => !f.id.startsWith('furn_annexe_'));
        const s = Space.build(furniture, gs, annexes), c = s.nearestFree(gs / 2, gs / 2);
        expect(s.annexes.map((a) => a.side)).toEqual([0, 1, 2, 3]);
        for (const a of s.annexes) {
          const p = s.findPath(c.x, c.y, a.cx, a.cy), end = p && p[p.length - 1], z = end && s.zoneAt(end.x, end.y);
          if (!z || z.id !== a.id) problems.push(`${a.id} inaccessible`);
          const back = end && s.findPath(end.x, end.y, c.x, c.y), out = back && back[back.length - 1];
          if (!out || Math.hypot(out.x - c.x, out.y - c.y) > 0.1) problems.push(`on ne ressort pas de ${a.id}`);
        }
        for (const f of furniture) if (Space.blocksDoor(f, gs, annexes)) problems.push(`${f.type} bouche une porte`);
        for (const seat of s.seats) if ((seat.item.id.startsWith('furn_annexe_') || env === 'commun') && !s.pathToSeat(c.x, c.y, seat)) problems.push(`siège ${seat.key} (${seat.item.type}) inaccessible`);
        // La grande pièce garde l'essentiel : la scène et de quoi écrire.
        for (const t of ['screen', 'whiteboard', 'postItBoard', 'stage', 'smallStage']) if (ofType(base, t) && !ofType(main, t)) problems.push(`plus de ${t}`);
        expect({ gs, problems }).toEqual({ gs, problems: [] });
      }
    });
  }

  test('le plan commun tient en entier, sans rien décaler', () => {
    const base = Space.layout('commun', 26), all = Environments.getFurniture('commun', 26), { furniture, annexes } = Space.place('commun', 26);
    expect(base).toHaveLength(all.length);
    expect(furniture.filter((f) => !f.id.startsWith('furn_annexe_'))).toEqual(base);
    expect(annexes.map((a) => a.name)).toEqual(['Pause café', 'Salle Simone', 'Salle Piaf', 'Salle Coltrane']);
    const places = furniture.filter((f) => Environments.furnitureTypes[f.type].seats).reduce((n, f) => n + Environments.furnitureTypes[f.type].seats.length, 0);
    expect(places).toBeGreaterThan(60);
  });

  test('chaque pièce est meublée sans que rien ne dépasse ni ne se chevauche', () => {
    for (const gs of [10, 14, 26]) for (const side of [0, 1, 2, 3]) for (const [size, layout] of [['s', 'reunion'], ['m', 'reunion'], ['l', 'reunion'], ['s', 'cercle'], ['m', 'cercle'], ['l', 'cercle'], ['t', 'terrasse']]) {
      if (size === 't' && side) continue; // la terrasse est toujours au sud
      const a = Object.assign({ id: 'annexe_x', side, size, layout }, Space.annexSpot([], gs, side, size)), b = Space.annexBox(a, gs), f = Space.annexLayout(a, gs), bad = [];
      f.forEach((i, k) => {
        const p = Space.footprint(i);
        if (p.x0 < b.x0 - 0.01 || p.y0 < b.y0 - 0.01 || p.x1 > b.x1 + 0.01 || p.y1 > b.y1 + 0.01) bad.push(i.type + ' dépasse');
        if (Space.blocksDoor(i, gs, [a])) bad.push(i.type + ' bouche la porte');
        for (const o of f.slice(k + 1)) for (const q of Space.solids(i, gs)) for (const r of Space.solids(o, gs)) if (q[0] < r[2] - 0.04 && q[2] > r[0] + 0.04 && q[1] < r[3] - 0.04 && q[3] > r[1] + 0.04) bad.push(i.type + '/' + o.type);
      });
      if (size === 't') expect(ofType(f, 'coffeeBar')).toBe(1);
      else { expect(ofType(f, 'screen')).toBe(1); expect(ofType(f, 'whiteboard') + ofType(f, 'flipchart')).toBe(1); }
      expect({ gs, side, size, layout, bad }).toEqual({ gs, side, size, layout, bad: [] });
    }
  });

  test('sur la terrasse, plusieurs conversations tiennent sans se gêner', () => {
    const { furniture, annexes } = Space.place('commun', 26), s = Space.build(furniture, 26, annexes), t = s.annexes[0];
    const p = (id, x, y) => ({ id, x, y, zone: s.zoneAt(x, y), stage: s.stageAt(x, y) });
    const a = p('a', t.x0 + 2, t.y0 + 3), b = p('b', t.x0 + 3.5, t.y0 + 3), far = p('c', t.x1 - 2, t.y0 + 7), door = p('d', t.door.x, t.door.y - 0.4), inside = p('e', t.door.x, t.door.y + 0.4), scene = p('f', 13, 1.7);
    expect(a.zone.kind).toBe('terrace');
    expect(Space.hearing(a, b, 2).why).toBe('near');
    expect(Space.hearing(a, far, 2)).toBeNull();
    expect(Space.hearing(inside, door, 2)).toBeNull(); // un pas de chaque côté du seuil
    expect(scene.stage).toBeTruthy();
    expect(Space.hearing(door, scene, 2).why).toBe('stage');
    expect(Space.hearing(a, scene, 2)).toBeNull(); // la pause est une pause
    const g = Space.clusters([a, b, far, door, inside], 2);
    expect(g.get('a')).toBe(g.get('b'));
    expect(g.has('d')).toBe(false); expect(g.has('e')).toBe(false);
  });

  const gs = 20, a = { id: 'annexe_n', side: 2, size: 'm', at: 12, door: 15, name: 'Coltrane' }, b = { id: 'annexe_e', side: 1, size: 'l', at: 5, door: 10 };
  const s = Space.build([], gs, [a, b]), at = (x, y) => ({ x, y, zone: s.zoneAt(x, y), stage: null });

  test('dedans, tout le monde s\'entend, à n\'importe quelle distance', () => {
    expect(Space.hearing(at(21, 5.5), at(28, 14.5), 1)).toMatchObject({ volume: 1, why: 'closed' });
  });
  test('rien ne sort, rien n\'entre, même à un pas de la porte', () => {
    expect(Space.hearing(at(15, 0.4), at(15, -0.4), 5)).toBeNull();
    expect(Space.hearing(at(15, -0.4), at(15, 0.4), 5)).toBeNull();
    expect(Space.hearing(at(15, -3), at(24, 10), 20)).toBeNull();
    expect(Space.hearing(at(15, 0.4), Object.assign(at(15, -3), { broadcasting: true }), 3).why).toBe('annonce');
  });
  test('on ne traverse que par la porte', () => {
    expect(s.isFree(15, -0.1)).toBe(true);
    expect(s.isFree(13, -0.1)).toBe(false);
    let y = 1; for (let i = 0; i < 60; i++) y = s.resolve(13, y - 0.1).y;
    expect(y).toBeGreaterThan(0.2);
    y = 1; for (let i = 0; i < 60; i++) y = s.resolve(15, y - 0.1).y;
    expect(y).toBeLessThan(-4);
  });
  test('hors des murs, on est ramené dans une pièce', () => {
    for (const [x, y] of [[5, -3], [25, 2], [-4, 10], [50, 50], [20.1, -0.2]]) { const q = s.resolve(x, y); expect(s.isFree(q.x, q.y)).toBe(true); }
  });
  test('un meuble posé au bord rejoint la pièce la plus proche', () => {
    expect(Space.keepIn({ type: 'chair', x: 14, y: -3 }, gs, [a])).toMatchObject({ home: 'annexe_n' });
    expect(Space.keepIn({ type: 'chair', x: 5, y: -3 }, gs, [a])).toMatchObject({ x: 5, y: 0, home: null });
    expect(Space.keepIn({ type: 'zoneMarker', width: 6, height: 6, x: 14, y: -5 }, gs, [Object.assign({}, a, { size: 's' })])).toMatchObject({ home: null });
    expect(Space.overlapsZone([], { type: 'zoneMarker', x: 13, y: -4, width: 3, height: 3 }, gs, [a])).toBe(true);
  });
  test('sans annexe, rien ne change', () => {
    const f = Space.layout('coworking', 20), p = Space.build(f, 20), q = Space.build(f, 20, []);
    expect(q.findPath(2, 10, 18, 18)).toEqual(p.findPath(2, 10, 18, 18));
    expect(q.bounds).toMatchObject({ x0: 0, y0: 0, x1: 20, y1: 20 });
  });
});
