// Géométrie de la salle et règles d'écoute, partagées serveur / client.
// Fonctions pures : aucun accès réseau, DOM ou 3D. Tout est testé à part.
//
//   Space.build(furniture, gridSize) → salle calculée, avec :
//     zones          espaces de parole (salle fermée, zone, table de travail)
//     stages         estrades
//     isFree, resolve, nearestFree, findPath, elevationAt, zoneAt, stageAt
//   Space.hearing(auditeur, orateur, rayon) → { volume, why } ou null

(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('../client/js/environments'));
  else root.Space = factory(Environments); // eslint-disable-line no-undef
})(typeof self !== 'undefined' ? self : this, function (Environments) {
  'use strict';

  const DEFS = Environments.furnitureTypes;
  const BODY = 0.25;        // rayon d'un corps
  const STEP = 0.4;         // maille du chemin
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

  function build(furniture, gs) {
    furniture = furniture || [];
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
    // Du plus isolant au moins isolant : une salle fermée gagne toujours.
    const rank = { closed: 0, collab: 1, talk: 1, table: 2 };
    zones.sort((a, b) => rank[a.kind] - rank[b.kind] || (a.x1 - a.x0) * (a.y1 - a.y0) - (b.x1 - b.x0) * (b.y1 - b.y0));

    // Index par case pour ne tester que les voisins.
    const cells = new Map();
    const cellKey = (i, j) => i * 4096 + j;
    for (const r of rects) {
      for (let i = Math.floor(r[0] - 1); i <= Math.floor(r[2] + 1); i++) {
        for (let j = Math.floor(r[1] - 1); j <= Math.floor(r[3] + 1); j++) {
          const k = cellKey(i + 8, j + 8);
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push(r);
        }
      }
    }
    const near = (x, y) => cells.get(cellKey(Math.floor(x) + 8, Math.floor(y) + 8)) || [];
    const lo = BODY + 0.05, hi = gs - BODY - 0.05;

    function isFree(x, y, r) {
      r = r === undefined ? BODY : r;
      if (x < lo - 1e-6 || y < lo - 1e-6 || x > hi + 1e-6 || y > hi + 1e-6) return false;
      for (const q of near(x, y)) {
        const dx = x - clamp(x, q[0], q[2]), dy = y - clamp(y, q[1], q[3]);
        if (dx * dx + dy * dy < r * r - 1e-6) return false;
      }
      return true;
    }

    // Glisse contre les obstacles au lieu de s'y coller.
    function resolve(x, y, r) {
      r = r === undefined ? BODY : r;
      for (let pass = 0; pass < 4; pass++) {
        let moved = false;
        x = clamp(x, lo, hi); y = clamp(y, lo, hi);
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
    const n = Math.max(2, Math.round(gs / STEP));
    let open = null;
    const grid = () => {
      if (open) return open;
      open = new Uint8Array(n * n);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (isFree((i + 0.5) * STEP, (j + 0.5) * STEP, BODY + 0.02)) open[i * n + j] = 1;
      return open;
    };
    const idx = (v) => clamp(Math.floor(v / STEP), 0, n - 1);
    const pos = (k) => ({ x: (Math.floor(k / n) + 0.5) * STEP, y: (k % n + 0.5) * STEP });

    function nearestNode(x, y, toward) {
      const g = grid(), ci = idx(x), cj = idx(y);
      let best = -1, bestD = Infinity;
      for (let r = 0; r < n; r++) {
        for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
          if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r || i < 0 || j < 0 || i >= n || j >= n || !g[i * n + j]) continue;
          const px = (i + 0.5) * STEP, py = (j + 0.5) * STEP;
          let d = (px - x) ** 2 + (py - y) ** 2;
          if (toward) d += 0.02 * Math.hypot(px - toward.x, py - toward.y);
          if (d < bestD) { bestD = d; best = i * n + j; }
        }
        if (best >= 0 && r * STEP > Math.sqrt(bestD)) break;
      }
      return best;
    }

    function nearestFree(x, y, toward) {
      x = clamp(x, lo, hi); y = clamp(y, lo, hi);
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
      const cost = new Float32Array(n * n).fill(Infinity), from = new Int32Array(n * n).fill(-1), done = new Uint8Array(n * n);
      const ei = Math.floor(end / n), ej = end % n;
      const h = (k) => { const di = Math.abs(Math.floor(k / n) - ei), dj = Math.abs(k % n - ej); return Math.max(di, dj) + 0.4142 * Math.min(di, dj); };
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
        const i = Math.floor(k / n), j = k % n;
        for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
          if (!di && !dj) continue;
          const a = i + di, b = j + dj;
          if (a < 0 || b < 0 || a >= n || b >= n || !g[a * n + b] || done[a * n + b]) continue;
          if (di && dj && (!g[a * n + j] || !g[i * n + b])) continue; // on ne coupe pas les angles
          const c = cost[k] + (di && dj ? 1.4142 : 1), m = a * n + b;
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
      gs, rects, zones, stages, doors, seats,
      isFree, resolve, nearestFree, clear, findPath, pathToSeat, elevationAt, stageAt,
      zoneAt: (x, y) => zones.find((z) => inside(z, x, y)) || null,
    };
  }

  // Qui entend qui. Chaque personne : { x, y, zone, stage, broadcasting } où
  // `zone` est le résultat de zoneAt et `stage` celui de stageAt.
  // Ordre : annonce > salle fermée > estrade > même espace > proximité.
  // `sameGroup` : les deux sont reliés par un petit groupe (voir clusters), on
  // s'entend alors un peu au-delà du rayon, comme autour d'un même cercle.
  const CHAIN = 1.8;
  function hearing(listener, speaker, radius, wasHearing, sameGroup) {
    if (speaker.broadcasting) return { volume: 1, why: 'annonce' };
    const a = listener.zone, b = speaker.zone;
    const closed = (z) => z && z.kind === 'closed';
    if (closed(a) || closed(b)) return a && b && a.id === b.id ? { volume: 1, why: 'closed' } : null;
    if (speaker.stage) return { volume: 1, why: 'stage' };
    if (a && b && a.id === b.id) return { volume: 1, why: a.kind };
    const d = Math.hypot(listener.x - speaker.x, listener.y - speaker.y);
    const limit = radius * (wasHearing ? 1.12 : 1); // hystérésis : pas de voix hachée au bord
    if (d > limit) return sameGroup && d <= limit * CHAIN ? { volume: 0.35, why: 'group' } : null;
    const t = clamp((d / limit - 0.55) / 0.45, 0, 1);
    return { volume: 1 - 0.75 * t * t, why: 'near' };
  }

  // Petits groupes à l'air libre : on se suit de proche en proche.
  // people : [{ id, x, y, zone }] → Map id → numéro de groupe (groupes de 2 et plus)
  function clusters(people, radius) {
    const free = people.filter((p) => !p.zone), root = free.map((_, i) => i);
    const find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
    for (let i = 0; i < free.length; i++) for (let j = i + 1; j < free.length; j++) {
      if (Math.hypot(free[i].x - free[j].x, free[i].y - free[j].y) <= radius) root[find(i)] = find(j);
    }
    const size = new Map(), out = new Map();
    free.forEach((_, i) => size.set(find(i), (size.get(find(i)) || 0) + 1));
    free.forEach((p, i) => { if (size.get(find(i)) > 1) out.set(p.id, find(i)); });
    return out;
  }

  // Deux espaces ne peuvent pas se chevaucher : on n'appartient qu'à un seul.
  function overlapsZone(furniture, item) {
    const def = DEFS[item.type];
    if (!def || !def.isZone) return false;
    const f = footprint(item);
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

  return { layout, BODY, WALL, DOORWAY, STAGE_H, TABLE_BUBBLE, build, hearing, clusters, footprint, doorSide, doorPoint, roomWalls, solids, seatsOf, overlapsZone };
});
