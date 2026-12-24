// Géométrie de la salle et règles d'écoute, partagées serveur / client.
// Fonctions pures : aucun accès réseau, DOM ou 3D. Tout est testé à part.
//
//   Space.build(furniture, gridSize, annexes) → salle calculée, avec :
//     zones          espaces de parole (salle fermée, zone, table de travail)
//     stages         estrades
//     annexes        salles attenantes, avec leur porte
//     bounds         ce que tout occupe au sol, annexes comprises
//     isFree, resolve, nearestFree, findPath, elevationAt, zoneAt, stageAt
//   Space.hearing(auditeur, orateur, rayon) → { volume, why } ou null

(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('../client/js/environments'));
  else root.Space = factory(Environments); // eslint-disable-line no-undef
})(typeof self !== 'undefined' ? self : this, function (Environments) {
  'use strict';

  const Math = globalThis.Math; // gardé sous la main : les chemins l'appellent des millions de fois
  const DEFS = Environments.furnitureTypes;
  const BODY = 0.25;        // rayon d'un corps
  const WALL = 0.12;        // épaisseur des murs de salle fermée
  const DOORWAY = 1.5;      // largeur de passage
  const STAGE_H = 0.3;
  const TABLE_BUBBLE = 1.4; // marge de la bulle autour d'une table de travail

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const quarter = (rot) => ((Math.round((rot || 0) / 90) % 4) + 4) % 4;

  // Emprise au sol, rotation comprise.
  function footprint(item) {
    const def = DEFS[item.type] || { width: 1, height: 1 };
    let w = item.width || def.width || 1, h = item.height || def.height || 1;
    if (!def.isZone && quarter(item.rotation) % 2) { const t = w; w = h; h = t; }
    return { x0: item.x, y0: item.y, x1: item.x + w, y1: item.y + h, w, h, cx: item.x + w / 2, cy: item.y + h / 2 };
  }

  // Côté de la porte d'une salle fermée : celui demandé s'il est praticable,
  // sinon celui qui regarde le centre de la salle.
  // 0 = sud, 1 = est, 2 = nord, 3 = ouest (même sens que les rotations).
  function doorSide(item, gs) {
    const f = footprint(item);
    const room = [gs - f.y1, gs - f.x1, f.y0, f.x0];
    if (typeof item.door === 'number' && room[item.door] >= 1) return item.door;
    const pull = [gs / 2 - f.cy, gs / 2 - f.cx, f.cy - gs / 2, f.cx - gs / 2];
    let best = 0, score = -Infinity;
    for (let s = 0; s < 4; s++) {
      if (room[s] < 1) continue;
      if (pull[s] > score) { score = pull[s]; best = s; }
    }
    return best;
  }

  // Segments de mur d'une salle fermée : [x0, y0, x1, y1]
  function roomWalls(item, gs) {
    const f = footprint(item), side = doorSide(item, gs), t = WALL / 2, out = [];
    const along = (s) => (s % 2 ? [f.y0, f.y1] : [f.x0, f.x1]);
    for (let s = 0; s < 4; s++) {
      const [a, b] = along(s);
      const c = s === 0 ? f.y1 : s === 1 ? f.x1 : s === 2 ? f.y0 : f.x0;
      const mid = (a + b) / 2, half = Math.min(DOORWAY, b - a - 0.4) / 2;
      const spans = s === side ? [[a, mid - half], [mid + half, b]] : [[a, b]];
      for (const [p, q] of spans) {
        if (q - p < 0.02) continue;
        out.push(s % 2 ? [c - t, p, c + t, q] : [p, c - t, q, c + t]);
      }
    }
    return out;
  }

  function doorPoint(item, gs) {
    const f = footprint(item), s = doorSide(item, gs);
    return s === 0 ? { x: f.cx, y: f.y1 } : s === 1 ? { x: f.x1, y: f.cy } : s === 2 ? { x: f.cx, y: f.y0 } : { x: f.x0, y: f.cy };
  }

  /* ---- Salles attenantes ----
     Jusqu'à quatre vraies pièces, une par mur, collées à la grande salle. Elles
     sont hors du carré [0, gs] : coordonnées négatives au nord et à l'ouest. */
  const GAP = 0.25;          // épaisseur du mur commun
  const ANNEX_SIZES = {
    s: { name: 'Petite', along: 5, depth: 5, seats: 4 },
    m: { name: 'Moyenne', along: 7, depth: 6, seats: 8 },
    l: { name: 'Grande', along: 10, depth: 8, seats: 16 },
    t: { name: 'Terrasse', along: 18, depth: 9, open: true, doorway: 3 }, // à ciel ouvert
  };
  const LANE = 0.1;          // de part et d'autre d'une porte, passage gardé libre
  const MAX_ANNEXES = 4;

  // annexe : { id, side (0 sud, 1 est, 2 nord, 3 ouest), size, at, door }
  //   at    début de la pièce le long du mur ; door : milieu de la porte
  function annexBox(a, gs) {
    const z = ANNEX_SIZES[a.size] || ANNEX_SIZES.m, along = Math.min(z.along, gs), depth = z.depth, hw = (z.doorway || DOORWAY) / 2, half = hw + 0.2;
    const at = clamp(typeof a.at === 'number' ? a.at : (gs - along) / 2, 0, gs - along);
    const door = clamp(typeof a.door === 'number' ? a.door : at + along / 2, at + half, at + along - half);
    const across = a.side % 2 === 0, far = a.side < 2, v = far ? gs + GAP : -GAP - depth, line = far ? gs : 0;
    const b = across ? { x0: at, x1: at + along, y0: v, y1: v + depth } : { x0: v, x1: v + depth, y0: at, y1: at + along };
    return Object.assign(b, {
      id: a.id, side: a.side, open: !!z.open, hw, at, along, depth, across, cx: (b.x0 + b.x1) / 2, cy: (b.y0 + b.y1) / 2,
      door: across ? { x: door, y: line } : { x: line, y: door }, doorAt: door,
      // Le pas de la porte compte comme dedans : une fois le seuil franchi, on y est.
      zone: across ? { x0: b.x0, x1: b.x1, y0: far ? gs : b.y0, y1: far ? b.y1 : 0 } : { x0: far ? gs : b.x0, x1: far ? b.x1 : 0, y0: b.y0, y1: b.y1 },
      dx: a.side === 1 ? 1 : a.side === 3 ? -1 : 0, dy: a.side === 0 ? 1 : a.side === 2 ? -1 : 0, // vers la pièce
    });
  }

  function boundsOf(gs, boxes) {
    const b = { x0: 0, y0: 0, x1: gs, y1: gs };
    for (const a of boxes) { b.x0 = Math.min(b.x0, a.x0); b.y0 = Math.min(b.y0, a.y0); b.x1 = Math.max(b.x1, a.x1); b.y1 = Math.max(b.y1, a.y1); }
    b.w = b.x1 - b.x0; b.h = b.y1 - b.y0; b.cx = (b.x0 + b.x1) / 2; b.cy = (b.y0 + b.y1) / 2;
    return b;
  }

  // Mur commun percé de sa porte, et vide de part et d'autre de la pièce.
  function annexSolids(box, gs, b) {
    const far = box.side < 2, out = [], hw = box.hw, end = box.at + box.along;
    const put = (u0, u1, v0, v1) => { if (u1 - u0 > 0.02) out.push(box.across ? [u0, v0, u1, v1] : [v0, u0, v1, u1]); };
    const wing = far ? [gs, box.across ? b.y1 : b.x1] : [box.across ? b.y0 : b.x0, 0], wall = far ? [gs, gs + GAP] : [-GAP, 0];
    put(box.across ? b.x0 : b.y0, box.at, wing[0], wing[1]); put(end, box.across ? b.x1 : b.y1, wing[0], wing[1]);
    put(box.at, box.doorAt - hw, wall[0], wall[1]); put(box.doorAt + hw, end, wall[0], wall[1]);
    return out;
  }

  // Devant chaque porte, un passage reste toujours libre, des deux côtés.
  function doorLanes(box) {
    const w = box.hw + LANE, lane = (v0, v1) => (box.across ? [box.doorAt - w, Math.min(v0, v1), box.doorAt + w, Math.max(v0, v1)] : [Math.min(v0, v1), box.doorAt - w, Math.max(v0, v1), box.doorAt + w]);
    const line = box.across ? box.door.y : box.door.x, s = box.side < 2 ? 1 : -1;
    return { main: lane(line - s * 1.1, line), annex: lane(line + s * GAP, line + s * (GAP + 0.7)) };
  }
  const cuts = (p, q, m) => p[0] < q[2] - m && p[2] > q[0] + m && p[1] < q[3] - m && p[3] > q[1] + m;
  function bulk(item, gs) { // ce qui gêne vraiment le passage : le solide, et les marches d'une estrade
    const def = DEFS[item.type];
    if (def && def.isStage) { const f = footprint(item); return [[f.x0, f.y0, f.x1, f.y1]]; }
    return solids(item, gs);
  }
  const blocks = (item, gs, lane) => bulk(item, gs).some((r) => cuts(r, lane, 0.02));
  function blocksDoor(item, gs, annexes) {
    return (annexes || []).some((a) => { const l = doorLanes(annexBox(a, gs)); return blocks(item, gs, l.main) || blocks(item, gs, l.annex); });
  }

  // Où coller une pièce le long d'un mur : la porte donne sur un endroit dégagé.
  // Rend { at, door, hits } ; hits : ce qui reste dans le passage.
  // `offset` : écart porte-début à garder si possible (mobilier déjà en place).
  function annexSpot(furniture, gs, side, size, offset) {
    const z = ANNEX_SIZES[size] || ANNEX_SIZES.m, along = Math.min(z.along, gs), half = (z.doorway || DOORWAY) / 2 + 0.2;
    const near = furniture.map((f) => ({ f, b: footprint(f), d: DEFS[f.type] })).filter((o) => o.d && o.b.cx > -0.1 && o.b.cy > -0.1 && o.b.cx < gs + 0.1 && o.b.cy < gs + 0.1);
    const span = (b) => (side % 2 ? [b.y0, b.y1] : [b.x0, b.x1]), deep = (b) => (side === 0 ? gs - b.y1 : side === 1 ? gs - b.x1 : side === 2 ? b.y0 : b.x0);
    const over = (a, b, c, d) => Math.max(0, Math.min(b, d) - Math.max(a, c));
    let best = null;
    for (let door = half; door <= gs - half + 1e-6; door += 0.25) {
      const lane = doorLanes(annexBox({ side, size, at: clamp(door - along / 2, 0, gs - along), door }, gs)).main, hits = near.filter((o) => blocks(o.f, gs, lane));
      let base = hits.reduce((s, o) => s + (String(o.f.id).startsWith('furn_init_') ? (o.d.isScreen || o.d.isBoard || o.d.isStage || o.d.isPrivate ? 300 : 25) : 1500), 0);
      for (const o of near) if (o.d.isZone && !o.d.isPrivate && cuts([o.b.x0, o.b.y0, o.b.x1, o.b.y1], lane, 0.02)) base += 5;
      if (best && base > best.cost) continue;
      for (let at = Math.max(0, door - along + half); at <= Math.min(gs - along, door - half) + 1e-6; at += 0.25) {
        let cost = base + Math.abs(door - (at + along / 2)) * 0.6 + Math.abs(at + along / 2 - gs / 2) * 0.25;
        for (const o of near) if ((o.d.tall || 0) > 1 && !o.d.isPlant && deep(o.b) < 1.2) { const u = span(o.b); cost += over(at, at + along, u[0], u[1]) * 1.6; } // ne pas adosser la baie à un écran
        if (offset !== undefined) cost += Math.abs(door - at - offset) * 8;
        if (side === 2) cost += over(at, at + along, gs / 2 - 3.1, gs / 2 + 3.1) * 1.2 + over(at, at + along, Math.max(2.2, gs * 0.17) - 1.3, Math.max(2.2, gs * 0.17) + 1.3) * 2.4; // la scène et le logo
        if (!best || cost < best.cost - 1e-9) best = { cost, at: Math.round(at * 4) / 4, door: Math.round(door * 4) / 4, hits: hits.map((o) => o.f) };
      }
    }
    return best;
  }

  // Ramène un meuble tout entier dans la grande salle ou dans une annexe : la
  // plus proche de l'endroit visé. Rend { x, y, home } ; home : id de l'annexe ou null.
  function keepIn(item, gs, annexes) {
    const f = footprint(item);
    let best = null;
    const areas = [{ x0: 0, y0: 0, x1: gs, y1: gs, id: null }].concat((annexes || []).map((a) => annexBox(a, gs)));
    for (const a of areas) {
      if (f.w > a.x1 - a.x0 + 0.01 || f.h > a.y1 - a.y0 + 0.01) continue;
      const x = clamp(item.x, a.x0, a.x1 - f.w), y = clamp(item.y, a.y0, a.y1 - f.h), d = Math.hypot(x - item.x, y - item.y);
      if (!best || d < best.d - 1e-6) best = { x, y, home: a.id, d };
    }
    return best ? { x: best.x, y: best.y, home: best.home } : { x: clamp(item.x, 0, Math.max(0, gs - f.w)), y: clamp(item.y, 0, Math.max(0, gs - f.h)), home: null };
  }
  function homeOf(item, gs, annexes) { // annexe où se trouve un meuble, ou null
    const f = footprint(item);
    for (const a of annexes || []) { const b = annexBox(a, gs); if (f.cx > b.x0 && f.cx < b.x1 && f.cy > b.y0 && f.cy < b.y1) return a.id; }
    return null;
  }

  // La place libre la plus proche pour un meuble qui gêne : même orientation, rien dessous,
  // aucune porte bouchée. null s'il n'y en a pas.
  function relocate(item, furniture, gs, annexes, reach) {
    const others = furniture.filter((o) => o.id !== item.id), boxes = [], home = (annexes || []).find((a) => a.id === homeOf(item, gs, annexes)), area = home ? annexBox(home, gs) : { x0: 0, y0: 0, x1: gs, y1: gs };
    for (const o of others) boxes.push(...bulk(o, gs));
    for (let r = 0; r <= (reach || 5); r += 0.25) {
      const n = Math.max(1, Math.ceil(r * 16));
      for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2, next = Object.assign({}, item, { x: Math.round((item.x + Math.cos(a) * r) * 4) / 4, y: Math.round((item.y + Math.sin(a) * r) * 4) / 4 });
        const f = footprint(next); if (f.x0 < area.x0 || f.y0 < area.y0 || f.x1 > area.x1 || f.y1 > area.y1) continue;
        if (blocksDoor(next, gs, annexes) || overlapsZone(others, next)) continue;
        const mine = bulk(next, gs); if (mine.some((p) => boxes.some((q) => cuts(p, q, 0.02)))) continue;
        return next;
      }
    }
    return null;
  }

  // Mobilier de départ d'une annexe. L'écran et le tableau regardent le sud ou
  // l'est : on les lit sans tourner la salle.
  function annexLayout(annex, gs) {
    if (annex.layout === 'terrasse') return terraceLayout(annex, gs);
    const b = annexBox(annex, gs), E = Environments, w = b.x1 - b.x0, h = b.y1 - b.y0, small = annex.size === 's', big = annex.size === 'l', out = [];
    const lanes = doorLanes(b), kind = annex.layout, walls = [];
    // Le long d'un mur : au milieu, ou du côté le plus dégagé si la porte est là.
    const along = (side, a0, a1, len) => {
      const mid = (a0 + a1) / 2; if (side !== (b.side + 2) % 4) return mid;
      const left = b.doorAt - b.hw - LANE - a0, right = a1 - b.doorAt - b.hw - LANE;
      return Math.max(left, right) < len + 0.1 ? null : left > right ? a0 + left / 2 : a1 - right / 2;
    };
    const north = (type) => { const x = along(2, b.x0, b.x1, E.furnitureTypes[type].width); return x === null ? null : E._at(type, x, b.y0 + 0.5, 0); };
    const west = (type) => { const y = along(3, b.y0, b.y1, E.furnitureTypes[type].width); return y === null ? null : E._at(type, b.x0 + 0.5, y, 90); };
    const flip = b.side === 0; // au sud, le mur nord est celui de la porte
    walls.push((flip ? west : north)('screen'));
    walls.push((flip ? north : west)('whiteboard') || (flip ? north : west)('flipchart'));
    const mx = b.cx + 0.25, my = b.cy + 0.25; // un peu en retrait de l'écran et du tableau
    if (kind === 'reunion') {
      const turn = h > w ? 1 : 0;
      if (small) out.push(...E._tableSet('roundTable', mx, my, 4));
      else {
        const set = [], step = big ? 2 : 0;
        for (const s of big ? [-1, 1] : [0]) set.push(...E._tableSet('largeTable', s * step, 0, 8));
        for (const f of set) {
          const q = footprint(f), x = turn ? q.cy : q.cx, y = turn ? -q.cx : q.cy;
          out.push(E._at(f.type, mx + x, my + y, (f.rotation || 0) + (turn ? 90 : 0)));
        }
      }
    } else if (kind === 'cercle') {
      const n = small ? 6 : big ? 16 : 8, r = small ? 1.15 : big ? 2.7 : 1.5;
      out.push(E._at(big ? 'largeCarpet' : 'carpet', mx, my, 0));
      out.push(...E._ring(mx, my, r, n, 'chair', Math.PI / 2 + Math.PI / n)); // jamais une chaise dans l'axe de la porte
    }
    // De quoi habiller les coins, s'ils sont libres.
    const list = walls.filter(Boolean).concat(out), corners = [[b.x1 - 0.5, b.y0 + 0.5, 'lamp'], [b.x0 + 0.5, b.y1 - 0.5, 'plant'], [b.x1 - 0.5, b.y1 - 0.5, 'plant']];
    for (const [x, y, type] of corners) {
      const f = E._at(type, x, y, 0), mine = solids(f, gs)[0], room = [mine[0] - 0.3, mine[1] - 0.3, mine[2] + 0.3, mine[3] + 0.3];
      if (!cuts(mine, lanes.annex, -0.1) && !list.some((o) => solids(o, gs).some((q) => cuts(q, room, 0)))) list.push(f);
    }
    return list.map((f, i) => Object.assign({ id: 'furn_' + annex.id + '_' + i }, f, { x: Math.round(f.x * 100) / 100, y: Math.round(f.y * 100) / 100 }));
  }

  // La terrasse, au sud : le comptoir contre le mur, les parasols à l'ombre, le
  // brasero et ses canapés, deux tables pour deux face au jardin.
  function terraceLayout(annex, gs) {
    const b = annexBox(annex, gs), E = Environments, out = [], w = b.along, d = b.doorAt - b.at, lanes = doorLanes(b).annex, roomy = w >= 16;
    const put = (type, u, v, rot) => out.push(E._at(type, b.x0 + u, b.y0 + v, rot || 0));
    const table = (type, u, v, n, r, from) => { put(type, u, v); for (const f of E._ring(b.x0 + u, b.y0 + v, r, n, 'gardenChair', from)) out.push(f); };
    if (d - b.hw > 4.4) put('coffeeBar', Math.min(3.1, d - b.hw - 2.4), 0.6, 0); else put('coffeeBar', 0.6, 2.3, 90);
    if (roomy) { put('highTable', 1.6, 3); put('highTable', 4.6, 3.1); }
    put('planter', d - b.hw - 1.2, 0.5); put('planter', d + b.hw + 1.2, 0.5);
    table('parasolTable', w - 2.4, 2.6, 4, 1.25, Math.PI / 4); if (roomy) table('parasolTable', w - 5.6, 3.4, 4, 1.25, 0.2);
    put('gardenCouch', 3.7, 5.2, 0); put('gardenCouch', 2, 6.9, 90); put('firePit', 3.8, 6.9); put('pouf', 5.3, 6.4, 270); put('pouf', 5.1, 7.7, 230);
    table('bistroTable', roomy ? 9.2 : w - 2.6, 7.2, 2, 0.95, 0); if (roomy) { table('bistroTable', 12.8, 7.4, 2, 0.95, 0.35); put('bench', w - 1.9, 8.3, 180); }
    put('tree', 0.7, 8.3); put('tree', 0.7, 4.4); put('planter', w - 1.2, 0.5);
    const list = [];
    for (const f of out) { // une petite salle a une petite terrasse : ce qui ne tient pas reste au garage
      const q = footprint(f), mine = bulk(f, gs);
      if (q.x0 < b.x0 - 0.01 || q.y0 < b.y0 - 0.01 || q.x1 > b.x1 + 0.01 || q.y1 > b.y1 + 0.01 || mine.some((p) => cuts(p, lanes, 0.02)) || list.some((o) => bulk(o, gs).some((r) => mine.some((p) => cuts(p, r, 0.02))))) continue;
      list.push(f);
    }
    return list.map((f, i) => Object.assign({ id: 'furn_' + annex.id + '_' + i }, f, { x: Math.round(f.x * 100) / 100, y: Math.round(f.y * 100) / 100 }));
  }

  /* ---- Le lieu, toujours le même ----
     Une grande pièce, une terrasse, trois salles de réunion. */
  const WINGS = [
    { id: 'annexe_terrasse', side: 0, size: 't', layout: 'terrasse', name: 'Pause café' },
    { id: 'annexe_est', side: 1, size: 'm', layout: 'cercle', name: 'Salle Simone' },
    { id: 'annexe_nord', side: 2, size: 'm', layout: 'reunion', name: 'Salle Piaf' },
    { id: 'annexe_ouest', side: 3, size: 'l', layout: 'reunion', name: 'Salle Coltrane' },
  ];
  const HOME = { env: 'commun', size: 26, spots: [{ at: 4, door: 13 }, { at: 10, door: 13.5 }, { at: 19, door: 21.5 }, { at: 9, door: 14 }] };
  // Une salle plus petite, ou déjà aménagée à la main, reçoit les mêmes pièces
  // aux endroits où ses murs sont libres.
  function wings(env, gs, furniture) {
    return WINGS.map((w) => {
      const size = w.size === 't' ? 't' : gs < 13 ? 's' : w.size === 'l' && gs < 16 ? 'm' : w.size;
      const s = env === HOME.env && gs === HOME.size ? HOME.spots[w.side] : annexSpot(furniture, gs, w.side, size);
      return Object.assign({}, w, { size, at: s.at, door: s.door });
    });
  }
  // Rien devant une porte. Ce qui gêne se décale ; une plante ou une chaise du plan
  // de départ, sans place à côté, s'en va.
  function freeDoors(furniture, gs, annexes) {
    let list = furniture;
    for (const f of furniture) {
      if (!blocksDoor(f, gs, annexes)) continue;
      const d = DEFS[f.type], start = String(f.id).startsWith('furn_init_'), keep = !start || d.isBoard || d.isScreen || d.isStage || d.isPrivate;
      const q = keep && relocate(f, list, gs, annexes, start ? 5 : gs);
      if (q) { f.x = q.x; f.y = q.y; } else if (start) list = list.filter((o) => o !== f);
    }
    return list;
  }
  // Tout le lieu, meublé : { annexes, furniture }.
  function place(env, gs) {
    const main = layout(env, gs), annexes = wings(env, gs, main);
    return { annexes, furniture: freeDoors(main, gs, annexes).concat(...annexes.map((a) => annexLayout(a, gs))) };
  }

  // Rectangles réellement infranchissables d'un meuble.
  function solids(item, gs) {
    const def = DEFS[item.type];
    if (!def) return [];
    if (def.isPrivate) return roomWalls(item, gs);
    if (!def.solid) return [];
    const f = footprint(item);
    let bw = def.body ? def.body[0] : f.w, bh = def.body ? def.body[1] : f.h;
    if (def.body && quarter(item.rotation) % 2) { const t = bw; bw = bh; bh = t; }
    return [[f.cx - bw / 2, f.cy - bh / 2, f.cx + bw / 2, f.cy + bh / 2]];
  }

  // Places assises en coordonnées de salle, avec l'orientation du regard.
  function seatsOf(item) {
    const def = DEFS[item.type];
    if (!def || !def.seats) return [];
    const f = footprint(item), a = (item.rotation || 0) * Math.PI / 180;
    const c = Math.cos(a), s = Math.sin(a);
    return def.seats.map(([dx, dy], i) => ({
      key: item.id + '#' + i, item,
      x: f.cx + dx * c + dy * s, y: f.cy - dx * s + dy * c,
      dx: Math.sin(a), dy: Math.cos(a),
    }));
  }

  function build(furniture, gs, annexes) {
    furniture = furniture || [];
    const wings = (annexes || []).slice(0, MAX_ANNEXES).map((a) => Object.assign(annexBox(a, gs), { annex: a })), bounds = boundsOf(gs, wings);
    const rects = [], zones = [], stages = [], doors = [], seats = [];

    for (const item of furniture) {
      const def = DEFS[item.type];
      if (!def || typeof item.x !== 'number' || typeof item.y !== 'number') continue;
      for (const r of solids(item, gs)) rects.push(r);
      for (const s of seatsOf(item)) seats.push(s);
      const f = footprint(item);
      if (def.isStage) stages.push({ id: item.id, item, x0: f.x0, y0: f.y0, x1: f.x1, y1: f.y1, cx: f.cx, cy: f.cy });
      if (def.isDoor) doors.push({ id: item.id, item, x: f.cx, y: f.cy, to: item.linkedDoorId || null });
      if (def.isZone || def.isWorkTable) {
        const m = def.isWorkTable ? TABLE_BUBBLE : 0;
        zones.push({
          id: item.id, item,
          kind: def.isPrivate ? 'closed' : def.isWorkTable ? 'table' : def.isCollabSpace ? 'collab' : 'talk',
          name: item.label || def.name,
          x0: f.x0 - m, y0: f.y0 - m, x1: f.x1 + m, y1: f.y1 + m, cx: f.cx, cy: f.cy,
        });
      }
    }
    const voids = [];
    for (const w of wings) {
      annexSolids(w, gs, bounds).forEach((r, i) => { rects.push(r); if (i < 2) voids.push(r); });
      zones.push(Object.assign({
        id: w.id, item: { id: w.id, type: 'annexe', label: w.annex.name }, annex: w.annex, box: w,
        kind: w.open ? 'terrace' : 'closed', name: w.annex.name || 'Salle de réunion', cx: w.cx, cy: w.cy,
      }, w.zone));
    }
    // Du plus isolant au moins isolant : une salle fermée gagne toujours.
    const rank = { closed: 0, terrace: 0, collab: 1, talk: 1, table: 2 };
    zones.sort((a, b) => rank[a.kind] - rank[b.kind] || (a.x1 - a.x0) * (a.y1 - a.y0) - (b.x1 - b.x0) * (b.y1 - b.y0));

    // Index par case pour ne tester que les voisins.
    const cells = new Map(), OFF = 24;
    const cellKey = (i, j) => i * 4096 + j;
    for (const r of rects) {
      for (let i = Math.floor(r[0] - 1); i <= Math.floor(r[2] + 1); i++) {
        for (let j = Math.floor(r[1] - 1); j <= Math.floor(r[3] + 1); j++) {
          const k = cellKey(i + OFF, j + OFF);
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push(r);
        }
      }
    }
    const near = (x, y) => cells.get(cellKey(Math.floor(x) + OFF, Math.floor(y) + OFF)) || [];
    const edge = BODY + 0.05, lx = bounds.x0 + edge, ly = bounds.y0 + edge, hx = bounds.x1 - edge, hy = bounds.y1 - edge;

    function isFree(x, y, r) {
      r = r === undefined ? BODY : r;
      if (x < lx - 1e-6 || y < ly - 1e-6 || x > hx + 1e-6 || y > hy + 1e-6) return false;
      for (const q of near(x, y)) {
        const dx = x - clamp(x, q[0], q[2]), dy = y - clamp(y, q[1], q[3]);
        if (dx * dx + dy * dy < r * r - 1e-6) return false;
      }
      return true;
    }

    // Glisse contre les obstacles au lieu de s'y coller.
    function resolve(x, y, r) {
      r = r === undefined ? BODY : r;
      x = clamp(x, lx, hx); y = clamp(y, ly, hy);
      if (voids.some((v) => x > v[0] && x < v[2] && y > v[1] && y < v[3])) return nearestFree(x, y) || { x, y };
      for (let pass = 0; pass < 4; pass++) {
        let moved = false;
        x = clamp(x, lx, hx); y = clamp(y, ly, hy);
        for (const q of near(x, y)) {
          const px = clamp(x, q[0], q[2]), py = clamp(y, q[1], q[3]);
          const dx = x - px, dy = y - py, d2 = dx * dx + dy * dy;
          if (d2 >= r * r - 1e-9) continue;
          moved = true;
          if (d2 > 1e-9) {
            const d = Math.sqrt(d2), k = (r + 1e-4 - d) / d;
            x += dx * k; y += dy * k;
          } else { // centre à l'intérieur : on sort par le bord le plus proche
            const e = [x - q[0], q[2] - x, y - q[1], q[3] - y], m = Math.min(...e);
            if (m === e[0]) x = q[0] - r - 1e-4; else if (m === e[1]) x = q[2] + r + 1e-4;
            else if (m === e[2]) y = q[1] - r - 1e-4; else y = q[3] + r + 1e-4;
          }
        }
        if (!moved) break;
      }
      return { x, y };
    }

    /* ---- Chemins ---- */
    const STEP = Math.max(bounds.w, bounds.h) > 60 ? 0.4 : 0.25; // maille : assez fine pour passer entre deux chaises
    const nx = Math.max(2, Math.round(bounds.w / STEP)), ny = Math.max(2, Math.round(bounds.h / STEP)), ox = bounds.x0, oy = bounds.y0;
    let open = null;
    const grid = () => {
      if (open) return open;
      open = new Uint8Array(nx * ny);
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) if (isFree(ox + (i + 0.5) * STEP, oy + (j + 0.5) * STEP, BODY + 0.02)) open[i * ny + j] = 1;
      return open;
    };
    const pos = (k) => ({ x: ox + (Math.floor(k / ny) + 0.5) * STEP, y: oy + (k % ny + 0.5) * STEP });

    function nearestNode(x, y, toward) {
      const g = grid(), ci = clamp(Math.floor((x - ox) / STEP), 0, nx - 1), cj = clamp(Math.floor((y - oy) / STEP), 0, ny - 1);
      let best = -1, bestD = Infinity;
      for (let r = 0; r < Math.max(nx, ny); r++) {
        for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
          if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r || i < 0 || j < 0 || i >= nx || j >= ny || !g[i * ny + j]) continue;
          const px = ox + (i + 0.5) * STEP, py = oy + (j + 0.5) * STEP;
          let d = (px - x) ** 2 + (py - y) ** 2;
          if (toward) d += 0.02 * Math.hypot(px - toward.x, py - toward.y);
          if (d < bestD) { bestD = d; best = i * ny + j; }
        }
        if (best >= 0 && r * STEP > Math.sqrt(bestD)) break;
      }
      return best;
    }

    function nearestFree(x, y, toward) {
      x = clamp(x, lx, hx); y = clamp(y, ly, hy);
      if (isFree(x, y)) return { x, y };
      const k = nearestNode(x, y, toward);
      return k < 0 ? null : pos(k);
    }

    // Ligne droite praticable ?
    function clear(ax, ay, bx, by) {
      const d = Math.hypot(bx - ax, by - ay), steps = Math.ceil(d / 0.12);
      for (let i = 1; i <= steps; i++) if (!isFree(ax + (bx - ax) * i / steps, ay + (by - ay) * i / steps, BODY)) return false;
      return true;
    }

    // A* sur la maille, puis on tend le fil pour marcher droit. Si la cible est
    // hors d'atteinte, on va au point accessible le plus proche.
    function findPath(ax, ay, bx, by) {
      const goal = nearestFree(bx, by, { x: ax, y: ay });
      if (!goal) return null;
      if (isFree(ax, ay) && clear(ax, ay, goal.x, goal.y)) return [goal];
      const g = grid(), start = nearestNode(ax, ay), end = nearestNode(goal.x, goal.y);
      if (start < 0 || end < 0) return null;
      const cost = new Float32Array(nx * ny).fill(Infinity), from = new Int32Array(nx * ny).fill(-1), done = new Uint8Array(nx * ny);
      const ei = Math.floor(end / ny), ej = end % ny;
      const h = (k) => { const di = Math.abs(Math.floor(k / ny) - ei), dj = Math.abs(k % ny - ej); return Math.max(di, dj) + 0.4142 * Math.min(di, dj); };
      const heap = [[h(start), start]];
      cost[start] = 0;
      let reached = start, reachedH = h(start);
      const push = (e) => { let i = heap.push(e) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
      const pop = () => {
        const top = heap[0], last = heap.pop();
        if (heap.length) {
          heap[0] = last; let i = 0;
          for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c; }
        }
        return top;
      };
      while (heap.length) {
        const k = pop()[1];
        if (done[k]) continue;
        done[k] = 1;
        const hk = h(k);
        if (hk < reachedH) { reachedH = hk; reached = k; }
        if (k === end) break;
        const i = Math.floor(k / ny), j = k % ny;
        for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
          if (!di && !dj) continue;
          const a = i + di, b = j + dj;
          if (a < 0 || b < 0 || a >= nx || b >= ny || !g[a * ny + b] || done[a * ny + b]) continue;
          if (di && dj && (!g[a * ny + j] || !g[i * ny + b])) continue; // on ne coupe pas les angles
          const c = cost[k] + (di && dj ? 1.4142 : 1), m = a * ny + b;
          if (c < cost[m]) { cost[m] = c; from[m] = k; push([c + h(m), m]); }
        }
      }
      const pts = [];
      for (let k = reached; k >= 0; k = from[k]) pts.push(pos(k));
      pts.reverse();
      if (reached === end) pts.push(goal);
      const out = [];
      let cx = ax, cy = ay, i = 0;
      while (i < pts.length) {
        let far = i;
        for (let k = pts.length - 1; k > i; k--) if (clear(cx, cy, pts[k].x, pts[k].y)) { far = k; break; }
        out.push(pts[far]); cx = pts[far].x; cy = pts[far].y; i = far + 1;
      }
      return out.length ? out : null;
    }

    // Chemin jusqu'à une assise : on s'arrête debout juste à côté, puis on s'assoit.
    function pathToSeat(ax, ay, seat) {
      let best = null, bestLen = Infinity;
      for (const [f, l] of [[0.62, 0], [0, 0.62], [0, -0.62], [-0.62, 0], [0.5, 0.5], [0.5, -0.5], [-0.5, 0.5], [-0.5, -0.5]]) {
        const x = seat.x + seat.dx * f - seat.dy * l, y = seat.y + seat.dy * f + seat.dx * l;
        if (!isFree(x, y)) continue;
        const p = findPath(ax, ay, x, y), end = p && p[p.length - 1];
        if (!end || Math.hypot(end.x - x, end.y - y) > 0.3) continue;
        let len = 0, cx = ax, cy = ay;
        for (const q of p) { len += Math.hypot(q.x - cx, q.y - cy); cx = q.x; cy = q.y; }
        if (len < bestLen) { bestLen = len; best = p; }
        if (len < 1.5) break;
      }
      return best;
    }

    const inside = (z, x, y) => x >= z.x0 && x < z.x1 && y >= z.y0 && y < z.y1;
    const stageAt = (x, y) => stages.find((s) => inside(s, x, y)) || null;

    // Hauteur du sol, avec une petite rampe pour monter en douceur.
    function elevationAt(x, y) {
      let h = 0;
      for (const s of stages) {
        const d = Math.min(x - s.x0, s.x1 - x, y - s.y0, s.y1 - y) + 0.12;
        if (d > 0) h = Math.max(h, STAGE_H * Math.min(1, d / 0.3));
      }
      return h;
    }

    return {
      gs, rects, zones, stages, doors, seats, bounds, annexes: wings,
      isFree, resolve, nearestFree, clear, findPath, pathToSeat, elevationAt, stageAt,
      zoneAt: (x, y) => zones.find((z) => inside(z, x, y)) || null,
    };
  }

  // Qui entend qui. Chaque personne : { x, y, zone, stage, broadcasting } où
  // `zone` est le résultat de zoneAt et `stage` celui de stageAt.
  // Ordre : annonce > pièce à part > estrade > même espace > proximité.
  // La terrasse est une pièce à part, mais on s'y parle de proche en proche : dix
  // conversations y tiennent sans se gêner.
  // `sameGroup` : les deux sont reliés par un petit groupe (voir clusters), on
  // s'entend alors un peu au-delà du rayon, comme autour d'un même cercle.
  const CHAIN = 1.8;
  const sealed = (z) => (z && (z.kind === 'closed' || z.kind === 'terrace') ? z.id : null);
  function hearing(listener, speaker, radius, wasHearing, sameGroup) {
    if (speaker.broadcasting) return { volume: 1, why: 'annonce' };
    const a = listener.zone, b = speaker.zone;
    if (sealed(a) !== sealed(b)) return null; // un mur les sépare
    if (a && a.kind === 'closed') return { volume: 1, why: 'closed' };
    if (speaker.stage) return { volume: 1, why: 'stage' };
    if (a && b && a.id === b.id && a.kind !== 'terrace') return { volume: 1, why: a.kind };
    const d = Math.hypot(listener.x - speaker.x, listener.y - speaker.y);
    const limit = radius * (wasHearing ? 1.12 : 1); // hystérésis : pas de voix hachée au bord
    if (d > limit) return sameGroup && d <= limit * CHAIN ? { volume: 0.35, why: 'group' } : null;
    const t = clamp((d / limit - 0.55) / 0.45, 0, 1);
    return { volume: 1 - 0.75 * t * t, why: 'near' };
  }

  // Petits groupes à l'air libre : on se suit de proche en proche.
  // people : [{ id, x, y, zone }] → Map id → numéro de groupe (groupes de 2 et plus)
  // Décale un élément de tableau. Rend une copie : l'original peut servir à annuler.
  function shiftItem(kind, s, dx, dy) {
    const r = (v) => Math.round(v * 10) / 10;
    if (kind !== 'strokes' || s.type === 'shape') return Object.assign({}, s, { x: r(s.x + dx), y: r(s.y + dy) });
    if (s.type === 'circle') return Object.assign({}, s, { circle: Object.assign({}, s.circle, { cx: r(s.circle.cx + dx), cy: r(s.circle.cy + dy) }) });
    return Object.assign({}, s, { points: s.points.map((p) => ({ x: r(p.x + dx), y: r(p.y + dy) })) });
  }

  // De quel côté vient une voix : -1 tout à gauche, 1 tout à droite, comme on
  // voit la salle à l'écran. `right` est la droite de l'écran, au sol. Jamais
  // tout d'un seul côté, et une annonce faite à toute la salle vient de partout.
  function pan(me, other, right, why) {
    if (why === 'annonce') return 0;
    const dx = other.x - me.x, dy = other.y - me.y, d = Math.hypot(dx, dy);
    if (d < 0.05) return 0;
    return Math.max(-0.8, Math.min(0.8, (dx * right.dx + dy * right.dy) / d * Math.min(1, d / 0.9) * (why === 'stage' ? 0.5 : 0.8)));
  }

  // Plusieurs éléments d'un tableau d'un coup. Post-it et images passent devant
  // les autres, dans leur ordre. Rend ceux qui ont vraiment bougé.
  function shiftMany(board, refs, dx, dy) {
    const moved = [], by = { strokes: new Set(), texts: new Set(), postits: new Set(), images: new Set() };
    for (const r of refs) if (r && Object.prototype.hasOwnProperty.call(by, String(r.kind))) by[r.kind].add(r.id);
    for (const kind of Object.keys(by)) {
      if (!by[kind].size || !board[kind]) continue;
      const rest = [], front = [], top = kind === 'postits' || kind === 'images';
      for (const it of board[kind]) {
        if (!by[kind].has(it.id)) { rest.push(it); continue; }
        moved.push({ kind, id: it.id }); (top ? front : rest).push(shiftItem(kind, it, dx, dy));
      }
      board[kind] = rest.concat(front);
    }
    return moved;
  }

  // Débat mouvant : la grande pièce se partage en camps, d'ouest en est.
  const CAMP = 0.16; // demi-largeur de « entre les deux », en part de la pièce
  function camps(debate, gs) {
    const m = debate.middle ? gs * CAMP : 0.25, c = gs / 2;
    return [{ id: 'left', name: debate.left, x0: 0, x1: c - m }, ...(debate.middle ? [{ id: 'middle', name: 'Entre les deux', x0: c - m, x1: c + m }] : []), { id: 'right', name: debate.right, x0: c + m, x1: gs }].map((q) => Object.assign(q, { y0: 0, y1: gs }));
  }
  function camp(debate, gs, x, y) {
    const c = camps(debate, gs).find((q) => x >= q.x0 && x < q.x1 && y >= 0 && y <= gs);
    return c ? c.id : null;
  }

  function clusters(people, radius) {
    const free = people.filter((p) => !p.zone || p.zone.kind === 'terrace'), root = free.map((_, i) => i);
    const find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
    for (let i = 0; i < free.length; i++) for (let j = i + 1; j < free.length; j++) {
      if (sealed(free[i].zone) === sealed(free[j].zone) && Math.hypot(free[i].x - free[j].x, free[i].y - free[j].y) <= radius) root[find(i)] = find(j);
    }
    const size = new Map(), out = new Map();
    free.forEach((_, i) => size.set(find(i), (size.get(find(i)) || 0) + 1));
    free.forEach((p, i) => { if (size.get(find(i)) > 1) out.set(p.id, find(i)); });
    return out;
  }

  // Deux espaces ne peuvent pas se chevaucher : on n'appartient qu'à un seul.
  // Une annexe est déjà un espace : on n'en dessine pas un autre dedans.
  function overlapsZone(furniture, item, gs, annexes) {
    const def = DEFS[item.type];
    if (!def || !def.isZone) return false;
    const f = footprint(item);
    if (annexes && homeOf(item, gs, annexes)) return true;
    return furniture.some((o) => {
      const d = DEFS[o.type];
      if (o.id === item.id || !d || !d.isZone) return false;
      const g = footprint(o);
      return f.x0 < g.x1 - 0.01 && f.x1 > g.x0 + 0.01 && f.y0 < g.y1 - 0.01 && f.y1 > g.y0 + 0.01;
    });
  }

  // Plan de départ d'une salle, débarrassé de ce qui se chevauche : dans une
  // petite salle, on préfère moins de mobilier à du mobilier encastré.
  function layout(env, gs) {
    const out = [];
    const hits = (a, b) => solids(a, gs).some((p) => solids(b, gs).some((q) => p[0] < q[2] - 0.03 && p[2] > q[0] + 0.03 && p[1] < q[3] - 0.03 && p[3] > q[1] + 0.03));
    // Les espaces d'abord, le petit mobilier ensuite.
    const order = (f) => { const d = DEFS[f.type]; return d.isZone || d.isStage ? 0 : d.isBoard || d.isScreen ? 1 : d.seats ? 3 : 2; };
    const all = Environments.getFurniture(env, gs).filter((f) => {
      const b = footprint(f), x = clamp(f.x, 0, gs - b.w), y = clamp(f.y, 0, gs - b.h);
      if (Math.abs(x - f.x) + Math.abs(y - f.y) > 0.8) return false; // ne tient pas dans la salle
      f.x = x; f.y = y;
      return true;
    });
    for (const f of all.slice().sort((a, b) => order(a) - order(b))) if (!overlapsZone(out, f) && !out.some((o) => hits(o, f))) out.push(f);
    return all.filter((f) => out.includes(f));
  }

  return { pan, shiftItem, shiftMany, camps, camp, annexBox, annexSpot, annexLayout, wings, place, freeDoors, relocate, doorLanes, blocksDoor, keepIn, homeOf, boundsOf, sealed, ANNEX_SIZES, MAX_ANNEXES, GAP, layout, BODY, WALL, DOORWAY, STAGE_H, TABLE_BUBBLE, build, hearing, clusters, footprint, doorSide, doorPoint, roomWalls, solids, seatsOf, overlapsZone };
});
