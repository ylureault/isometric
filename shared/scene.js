// Une adresse → une scène. L'API en lecture seule qui fabrique des lieux animés
// pour les afficher sur d'autres sites. Rien n'est enregistré : tout est dans l'URL,
// et la même adresse donne toujours le même lieu et les mêmes personnes.
//
//   Scenes.read(query)    → { config, notes }   réglages propres, et ce qui a été corrigé
//   Scenes.compose(config) → lieu, meubles, personnes et postes (qui fait quoi, où)
//   Scenes.query(config)  → la partie de l'adresse après « ? », sans les valeurs par défaut

(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('../client/js/environments'), require('./space'));
  else root.Scenes = factory(Environments, Space); // eslint-disable-line no-undef
})(typeof self !== 'undefined' ? self : this, function (Environments, Space) {
  'use strict';

  const MAX_PEOPLE = 60, MAX_ITEMS = 120, DEFS = Environments.furnitureTypes;

  /* ================= Les réglages ================= */

  const LIEUX = {
    seminaire: ['commun', 'Grande pièce, estrade, petit amphi, tables et salon'],
    'open-space': ['open-space', 'Estrade, tables, salon et une salle vitrée'],
    bureau: ['bureau', 'Postes de travail, coin réunion, bibliothèque'],
    conference: ['salle-de-conference', 'Estrade et rangées de chaises'],
    coworking: ['coworking', 'Quatre ambiances dans une pièce'],
    'world-cafe': ['world-cafe', 'De petites tables, chacune son paperboard'],
    'forum-ouvert': ['forum-ouvert', 'Un grand cercle et un coin par sujet'],
    fishbowl: ['fishbowl', 'Cinq chaises au centre, les autres autour'],
    '1-2-4-tous': ['1-2-4-all', 'Des places pour réfléchir seul, à deux, à quatre'],
    cercle: ['cercle', 'Un cercle de chaises, un paperboard'],
    vide: [null, 'Une pièce vide, à meubler avec « meubles »'],
  };
  const ACTIVITES = {
    collaborer: 'Autour des tables et des tableaux : on écrit, on colle des post-it, on discute',
    presenter: 'Une personne sur l\'estrade, les autres écoutent, lèvent la main, applaudissent',
    reunion: 'Assis dans les salles de réunion',
    discuter: 'Debout, par petits groupes',
    pause: 'Sur la terrasse, autour d\'un café',
    circuler: 'On marche, on va voir un groupe, puis un autre',
    debat: 'Débat mouvant : on se place d\'un côté ou de l\'autre, et on change d\'avis',
    fete: 'On danse, avec des confettis',
  };
  const named = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? v[1] : v]));

  const OPTIONS = {
    lieu: { groupe: 'Le lieu', type: 'choix', defaut: 'seminaire', valeurs: named(LIEUX), aide: 'Le plan de la pièce principale' },
    taille: { groupe: 'Le lieu', type: 'nombre', min: 10, max: 30, defaut: 'auto', aide: 'Côté de la pièce, en mètres. Sans ce réglage, elle s\'adapte au nombre de personnes' },
    salles: { groupe: 'Le lieu', type: 'nombre', min: 0, max: 3, defaut: 1, aide: 'Salles de réunion vitrées autour de la pièce' },
    terrasse: { groupe: 'Le lieu', type: 'oui-non', defaut: true, aide: 'La terrasse et son comptoir à café' },
    meubles: { groupe: 'Le lieu', type: 'meubles', defaut: '', aide: 'Meubles en plus : type:x,y,rotation, séparés par « ; ». x et y sont le centre, en mètres depuis le coin du fond' },
    personnes: { groupe: 'Les personnes', type: 'nombre', min: 0, max: MAX_PEOPLE, defaut: 15, aide: 'Combien de personnes' },
    activite: { groupe: 'Les personnes', type: 'activites', defaut: 'mixte', valeurs: Object.assign({ mixte: 'Un peu de tout, selon le lieu' }, ACTIVITES), aide: 'Ce qu\'elles font. Plusieurs activités : « collaborer,pause », avec un nombre pour doser : « collaborer:10,pause:5 »' },
    rythme: { groupe: 'Les personnes', type: 'choix', defaut: 'normal', valeurs: { calme: 'Tranquille', normal: 'Naturel', vif: 'Ça bouge' }, aide: 'La vitesse à laquelle la scène vit' },
    prenoms: { groupe: 'Les personnes', type: 'prenoms', defaut: '', aide: '« oui » pour des prénoms choisis pour vous, ou votre liste : Léa,Karim,Inès' },
    tenues: { groupe: 'Les personnes', type: 'couleurs', defaut: '', aide: 'Couleurs des hauts, sans le # : 1f3a8b,ffde59' },
    reactions: { groupe: 'Les personnes', type: 'oui-non', defaut: true, aide: 'Des émojis au-dessus des têtes, de temps en temps' },
    bulles: { groupe: 'Les personnes', type: 'oui-non', defaut: true, aide: 'Le cercle au sol autour de ceux qui se parlent' },
    lumiere: { groupe: 'L\'ambiance', type: 'choix', defaut: 'jour', valeurs: { jour: 'Plein jour', nuit: 'La nuit', corporate: 'Sobre', nature: 'Verdure', festif: 'Coucher de soleil', auto: 'Jour ou nuit, selon l\'heure de la personne qui regarde' }, aide: 'La lumière et le ciel' },
    fond: { groupe: 'L\'ambiance', type: 'fond', defaut: 'ciel', aide: '« ciel », « transparent » pour laisser voir votre page, ou une couleur sans le #' },
    accent: { groupe: 'L\'ambiance', type: 'couleur', defaut: '', aide: 'Couleur des bulles et des diapositives, sans le #' },
    ecran: { groupe: 'Les textes', type: 'liste', max: 6, long: 70, defaut: '', aide: 'Ce qui s\'affiche sur l\'écran, une diapositive par texte, séparés par « | »' },
    idees: { groupe: 'Les textes', type: 'liste', max: 24, long: 60, defaut: '', aide: 'Ce qui s\'écrit sur les post-it, séparé par « | »' },
    camps: { groupe: 'Les textes', type: 'liste', max: 2, long: 24, defaut: '', aide: 'Les deux côtés du débat mouvant : D\'accord|Pas d\'accord' },
    camera: { groupe: 'La caméra', type: 'choix', defaut: 'douce', valeurs: { douce: 'Un léger balancement', fixe: 'Immobile', tourne: 'Fait le tour, lentement', balade: 'Passe d\'un groupe à l\'autre' }, aide: 'Le mouvement de caméra' },
    cadre: { groupe: 'La caméra', type: 'choix', defaut: 'gens', valeurs: { gens: 'Au plus près des personnes', piece: 'La pièce principale', tout: 'Tout le lieu' }, aide: 'Ce qui remplit l\'image' },
    angle: { groupe: 'La caméra', type: 'nombre', min: 0, max: 359, defaut: 45, aide: 'Direction du regard, en degrés' },
    hauteur: { groupe: 'La caméra', type: 'nombre', min: 20, max: 90, defaut: 36, aide: '20 au ras du sol, 90 vu du dessus' },
    zoom: { groupe: 'La caméra', type: 'nombre', min: 0.5, max: 4, defaut: 1, decimal: true, aide: 'Plus de 1 pour se rapprocher' },
    graine: { groupe: 'Le reste', type: 'texte', long: 24, defaut: '1', aide: 'Changez ce mot pour changer les personnes et leurs places' },
    qualite: { groupe: 'Le reste', type: 'choix', defaut: 'auto', valeurs: { auto: 'S\'adapte à la machine', haute: 'Toujours au mieux', legere: 'Légère' }, aide: 'La finesse de l\'image' },
  };

  const slug = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k), TYPES = Object.create(null); for (const [id, d] of Object.entries(DEFS)) { TYPES[id.toLowerCase()] = id; if (!TYPES[slug(d.name)]) TYPES[slug(d.name)] = id; }
  const clean = (s, n) => String(s).replace(/[\u0000-\u001f\u007f\u200b\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;
  const hex = (s) => { const m = HEX.exec(String(s).trim()); return m ? '#' + (m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1]).toLowerCase() : null; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // Chaque lecteur rend la valeur propre, ou undefined si elle n'est pas comprise.
  const READ = {
    choix: (v, o) => (own(o.valeurs, slug(v)) ? slug(v) : undefined),
    nombre: (v, o, note) => { const n = parseFloat(String(v).replace(',', '.')); if (!Number.isFinite(n)) return undefined; const q = o.decimal ? Math.round(n * 100) / 100 : Math.round(n), c = clamp(q, o.min, o.max); if (c !== q) note('ramené à ' + c); return c; },
    'oui-non': (v) => (/^(oui|1|true|yes|on)$/i.test(v) ? true : /^(non|0|false|no|off)$/i.test(v) ? false : undefined),
    texte: (v, o) => clean(v, o.long) || undefined,
    liste: (v, o) => String(v).split('|').map((t) => clean(t, o.long)).filter(Boolean).slice(0, o.max),
    couleur: (v) => hex(v) || undefined,
    couleurs: (v) => { const l = String(v).split(',').map(hex).filter(Boolean).slice(0, 12); return l.length ? l : undefined; },
    fond: (v) => (/^(ciel|transparent)$/i.test(v) ? v.toLowerCase() : hex(v) || undefined),
    prenoms: (v) => (/^(non|0|false)$/i.test(v) ? '' : /^(oui|1|true)$/i.test(v) ? 'oui' : String(v).split(',').map((t) => clean(t, 24)).filter(Boolean).slice(0, MAX_PEOPLE)),
    activites: (v, o, note) => {
      const out = []; for (const part of String(v).split(',')) { const [k, n] = part.split(':'), id = slug(k); if (id === 'mixte') return 'mixte'; if (!own(ACTIVITES, id)) { if (k.trim()) note('activité inconnue : ' + clean(k, 30)); continue; } if (!out.some((q) => q.id === id)) out.push({ id, poids: n === undefined ? null : clamp(Math.round(+n) || 0, 0, MAX_PEOPLE) }); }
      return out.length ? out : undefined;
    },
    meubles: (v, o, note) => {
      const out = []; for (const part of String(v).split(';')) {
        const [k, at] = part.split(':'), type = TYPES[String(k).trim().toLowerCase()] || TYPES[slug(k)], [x, y, r] = String(at || '').split(',').map(Number); if (!k.trim()) continue;
        if (!type || !Number.isFinite(x) || !Number.isFinite(y)) { note('meuble non compris : ' + clean(part, 40)); continue; }
        if (out.length < MAX_ITEMS) out.push({ type, x, y, rotation: ((Math.round((r || 0) / 15) * 15) % 360 + 360) % 360 });
      } return out;
    },
  };

  function read(query) {
    query = query || {}; const config = {}, notes = [];
    for (const [k, o] of Object.entries(OPTIONS)) {
      let v = query[k]; if (Array.isArray(v)) v = v[v.length - 1];
      config[k] = o.defaut; if (typeof v !== 'string' || !v.trim() || (o.defaut === 'auto' && v === 'auto')) continue;
      const got = READ[o.type](v.slice(0, 6000).trim(), o, (t) => notes.push(k + ' : ' + t));
      if (got === undefined) notes.push(k + ' : « ' + clean(v, 40) + ' » n\'est pas compris'); else config[k] = got;
    }
    for (const k of Object.keys(query)) if (!own(OPTIONS, k)) notes.push('réglage inconnu : ' + clean(k, 40));
    // « collaborer:10,pause:5 » suffit à dire combien on est.
    if (Array.isArray(config.activite) && query.personnes === undefined) { const n = config.activite.reduce((s, a) => s + (a.poids || 0), 0); if (n) config.personnes = Math.min(MAX_PEOPLE, n); }
    return { config, notes: notes.slice(0, 20) };
  }

  const bare = (c) => c.replace('#', '');
  function query(config) {
    const out = [], put = (k, v) => out.push(k + '=' + encodeURIComponent(v).replace(/%2C/g, ',').replace(/%3A/g, ':').replace(/%20/g, '+').replace(/%3B/g, ';'));
    for (const [k, o] of Object.entries(OPTIONS)) {
      const v = config[k]; if (v === undefined || v === '' || v === o.defaut || (Array.isArray(v) && !v.length)) continue;
      if (o.type === 'oui-non') put(k, v ? 'oui' : 'non'); else if (o.type === 'couleurs') put(k, v.map(bare).join(',')); else if (o.type === 'liste') put(k, v.join('|'));
      else if (o.type === 'activites') put(k, v.map((a) => a.id + (a.poids === null ? '' : ':' + a.poids)).join(',')); else if (o.type === 'meubles') put(k, v.map((m) => m.type + ':' + m.x + ',' + m.y + (m.rotation ? ',' + m.rotation : '')).join(';'));
      else if (Array.isArray(v)) put(k, v.join(',')); else put(k, /^#/.test(v) ? bare(v) : String(v));
    }
    return out.join('&');
  }

  /* ================= La mise en scène ================= */

  const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
  // Hasard rejouable : la même graine donne la même suite.
  function rng(seed) { let a = hash(seed); return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const shuffle = (l, rnd) => { l = l.slice(); for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; };
  const NAMES = 'Léa,Karim,Inès,Tom,Maya,Hugo,Jeanne,Noé,Sarah,Paul,Zoé,Amine,Clara,Louis,Fatou,Marc,Anaïs,Yanis,Élise,Victor,Nora,Simon,Lucie,Omar,Julie,Adam,Camille,Théo,Salomé,Malik,Alice,Bastien,Aïcha,Rémi,Mathilde,Idriss,Chloé,Antoine,Lina,Gabriel,Rose,Samuel,Manon,Ismaël,Agathe,Étienne,Mina,Oscar,Hélène,David,Leïla,Arthur,Diane,Nassim,Solène,Pablo,Iris,Mathis,Awa,Félix'.split(',');

  function sizeFor(config) {
    if (config.taille !== 'auto') return config.taille;
    const n = config.personnes, s = n <= 10 ? 14 : n <= 18 ? 16 : n <= 26 ? 20 : n <= 40 ? 24 : 26;
    return config.lieu === 'conference' ? (n <= 10 ? 14 : n <= 28 ? 16 : n <= 45 ? 18 : 20) : s; // des rangées pleines
  }
  function room(config) {
    const gs = sizeFor(config), env = LIEUX[config.lieu][0], extra = (config.meubles || []).map((m, i) => { const f = Environments._at(m.type, m.x, m.y, m.rotation); return { id: 'perso_' + i, type: f.type, x: f.x, y: f.y, rotation: f.rotation }; });
    const main = env ? Space.layout(env, gs) : [];
    // Dans une pièce moyenne, une grande table de travail anime le milieu.
    if (config.lieu === 'seminaire' && gs < 22) { const plan = main.slice(); for (const [i, f] of Environments._tableSet('workTable', gs - 4.3, gs - 4.7, 6).entries()) { const b = Space.footprint(f); if (b.x1 <= gs && b.y1 <= gs && !plan.some((o) => { const q = Space.footprint(o); return !DEFS[o.type].isZone && q.x0 < b.x1 && q.x1 > b.x0 && q.y0 < b.y1 && q.y1 > b.y0; })) main.push(Object.assign(f, { id: 'furn_init_t' + i })); } }
    const keep = [[0, config.terrasse], [1, config.salles > 0], [2, config.salles > 1], [3, config.salles > 2]].filter((q) => q[1]).map((q) => q[0]);
    const annexes = keep.length ? Space.wings(env || 'vide', gs, main.concat(extra)).filter((a) => keep.includes(a.side)) : [];
    return { gs, env: env || 'open-space', annexes, furniture: Space.freeDoors(main, gs, annexes).concat(extra, ...annexes.map((a) => Space.annexLayout(a, gs))) };
  }

  // Répartit n personnes : au plus juste, sans jamais en perdre.
  function split(n, weights) {
    const sum = weights.reduce((a, b) => a + b, 0) || 1, raw = weights.map((w) => n * w / sum), out = raw.map(Math.floor); let left = n - out.reduce((a, b) => a + b, 0);
    for (const i of raw.map((v, i) => i).sort((a, b) => (raw[b] - out[b]) - (raw[a] - out[a]) || a - b)) { if (!left) break; if (weights[i]) { out[i]++; left--; } } return out;
  }

  function compose(config) {
    const rnd = rng('scene ' + config.graine), { gs, env, annexes, furniture } = room(config), space = Space.build(furniture, gs, annexes), c = gs / 2;
    const people = [], posts = [], used = new Set(), taken = [], round = (v) => Math.round(v * 100) / 100, kind = (x, y) => (space.zoneAt(x, y) || {}).kind || 'main', wide = (k) => (k === 'closed' || k === 'terrace' ? k : 'main');
    const stage = space.stages[0], away = (x, y, d) => taken.every((t) => Math.hypot(t.x - x, t.y - y) >= d);
    // Une place debout, libre, au plus près de l'endroit voulu et dans la même pièce.
    const spot = (x, y, o) => {
      o = o || {}; const where = o.where || 'main'; for (const gap of [o.gap || 0.85, 0.6, 0.45]) for (let r = 0; r < gs; r += 0.3) { const k = Math.max(1, Math.round(r * 9)), a0 = rnd() * 6.28; for (let i = 0; i < k; i++) { const a = a0 + i / k * 6.2832, px = x + Math.cos(a) * r, py = y + Math.sin(a) * r; if (space.isFree(px, py, 0.32) && away(px, py, gap) && wide(kind(px, py)) === where && (o.stage || !space.stageAt(px, py))) return { x: px, y: py }; } if (r > (o.reach || gs)) break; }
      return space.nearestFree(x, y) || { x, y };
    };
    const post = (type, activite, x, y, o) => { const p = Object.assign({ id: 'p' + posts.length, type, activite, x: round(x), y: round(y) }, o, { membres: [] }); posts.push(p); return p; };
    const add = (p, at, look, seat) => {
      const d = seat ? { x: seat.dx, y: seat.dy } : { x: (look || p).x - at.x, y: (look || p).y - at.y }, l = Math.hypot(d.x, d.y) || 1, me = { id: 'h' + people.length, prenom: '', activite: p.activite, poste: p.id, x: round(at.x), y: round(at.y), dx: round(d.x / l), dy: round(d.y / l), assis: !!seat };
      if (seat) { used.add(seat.key); } taken.push({ x: at.x, y: at.y }); people.push(me); p.membres.push(me.id); return me;
    };

    // Les tables : un meuble et les chaises qui le regardent.
    const tables = []; for (const f of furniture) {
      const d = DEFS[f.type]; if (!d || !/Table|desk|firePit/i.test(f.type) || d.isShade === undefined && f.type === 'highTable') continue; const b = Space.footprint(f), k = wide(kind(b.cx, b.cy));
      const seats = space.seats.filter((s) => { const vx = clamp(s.x, b.x0, b.x1) - s.x, vy = clamp(s.y, b.y0, b.y1) - s.y; return Math.hypot(vx, vy) < 1.15 && s.dx * (b.cx - s.x) + s.dy * (b.cy - s.y) > 0.3; });
      if (seats.length) tables.push({ x: b.cx, y: b.cy, seats, where: k, type: f.type });
    }
    const boards = furniture.filter((f) => DEFS[f.type] && DEFS[f.type].isBoard).map((f) => { const b = Space.footprint(f), a = (f.rotation || 0) * Math.PI / 180; return { f, cx: b.cx, cy: b.cy, dx: Math.sin(a), dy: Math.cos(a), where: wide(kind(b.cx + Math.sin(a), b.cy + Math.cos(a))) }; }).filter((b) => b.where === 'main');
    const free = (t) => t.seats.filter((s) => !used.has(s.key));
    // Une place, puis celle d'en face, puis les autres : on se voit, et on ne se colle pas.
    const pick = (l, n) => { l = l.slice(); const out = l.splice(Math.floor(rnd() * l.length), 1); while (out.length < n && l.length) { let best = 0, score = -1; l.forEach((s, i) => { const q = Math.min(...out.map((o) => Math.min(2.4, Math.hypot(o.x - s.x, o.y - s.y)) - (o.dx * s.dx + o.dy * s.dy) * 0.5)); if (q > score + 1e-6) { score = q; best = i; } }); out.push(l.splice(best, 1)[0]); } return out.slice(0, n); };
    const sitAt = (type, activite, t, n) => { const p = post(type, activite, t.x, t.y); for (const s of pick(free(t), n)) add(p, s, null, s); return p.membres.length; };

    const DO = {
      collaborer(n) {
        const at = (l) => shuffle(l, rnd), seated = at(tables.filter((t) => t.where === 'main' && free(t).length > 1)).sort((a, b) => (b.type === 'workTable') - (a.type === 'workTable')), walls = boards.slice().sort((a, b) => (b.f.type === 'postItBoard') - (a.f.type === 'postItBoard')), all = [];
        for (let i = 0; i < Math.max(seated.length, walls.length); i++) { if (walls[i]) all.push({ b: walls[i], max: walls[i].f.type === 'flipchart' ? 3 : 4 }); if (seated[i]) all.push({ t: seated[i], max: Math.min(6, free(seated[i]).length) }); }
        let sites = all.slice(0, Math.max(1, Math.round(n / 3.2))); while (sites.length < all.length && sites.reduce((s, q) => s + q.max, 0) < n) sites = all.slice(0, sites.length + 1);
        const share = sites.map(() => 0); let left = n; for (let turn = 0; left && turn < 8; turn++) sites.forEach((s, i) => { if (left && share[i] < s.max) { share[i]++; left--; } });
        sites.forEach((s, i) => {
          if (!share[i]) return; if (s.t) { sitAt('table', 'collaborer', s.t, share[i]); return; }
          const { b } = s, p = post('tableau', 'collaborer', b.cx + b.dx * 1.2, b.cy + b.dy * 1.2, { meuble: b.f.id, ecrire: { x: round(b.cx + b.dx * 0.72), y: round(b.cy + b.dy * 0.72), dx: round(-b.dx), dy: round(-b.dy) } });
          for (let k = 0; k < share[i]; k++) { const a = Math.atan2(b.dy, b.dx) + (share[i] > 1 ? k / (share[i] - 1) - 0.5 : 0.25) * 1.9; add(p, spot(b.cx + Math.cos(a) * 1.75, b.cy + Math.sin(a) * 1.75, { gap: 0.7 }), { x: b.cx, y: b.cy }); }
        }); if (left) DO.discuter(left, 'collaborer');
      },
      reunion(n) {
        const rooms = space.zones.filter((z) => z.kind === 'closed').map((z) => ({ x: z.cx, y: z.cy, seats: space.seats.filter((s) => !used.has(s.key) && (space.zoneAt(s.x, s.y) || {}).id === z.id) })).filter((r) => r.seats.length); let left = n;
        if (!rooms.length) { DO.collaborer(n); return; } const k = Math.min(rooms.length, Math.max(1, Math.round(n / 5))), share = split(n, rooms.slice(0, k).map(() => 1));
        rooms.slice(0, k).forEach((r, i) => { left -= sitAt('salle', 'reunion', { x: r.seats.reduce((s, q) => s + q.x, 0) / r.seats.length, y: r.seats.reduce((s, q) => s + q.y, 0) / r.seats.length, seats: r.seats }, share[i]); });
        for (const r of rooms) if (left > 0 && r.seats.some((s) => !used.has(s.key))) left -= sitAt('salle', 'reunion', r, left); if (left > 0) DO.discuter(left, 'reunion');
      },
      presenter(n) {
        const at = stage ? { x: stage.x0 + (stage.x1 - stage.x0) * 0.6, y: stage.y1 - 0.75 } : { x: c, y: Math.min(3, gs / 4) }, from = stage ? spot(at.x, at.y, { stage: true, reach: 2 }) : spot(at.x, at.y), p = post('scene', 'presenter', from.x, from.y, stage ? { estrade: [round(stage.x0), round(stage.y0), round(stage.x1), round(stage.y1)] } : {}); add(p, from, { x: from.x, y: from.y + 4 });
        const look = (s) => { const d = Math.hypot(from.x - s.x, from.y - s.y); return s.y > from.y && (s.dx * (from.x - s.x) + s.dy * (from.y - s.y)) / d > 0.55; }, seats = space.seats.filter((s) => !used.has(s.key) && wide(kind(s.x, s.y)) === 'main' && look(s)).sort((a, b) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y));
        // Les chaises du public forment des rangées ; celle d'une table voisine n'en est pas.
        const crowd = seats.filter((s) => s.item.type === 'chair' && !tables.some((t) => t.seats.includes(s))); let left = n - 1; if (left < 1) return; const pub = post('public', 'presenter', from.x, from.y + 5, { scene: p.id }), some = crowd.slice(0, Math.max(left, Math.min(crowd.length, Math.ceil(left * 1.4)))); for (const s of shuffle(some, rnd).slice(0, left)) { add(pub, s, null, s); left--; }
        for (let i = 0; left > 0; i++, left--) { const row = Math.floor(i / 7), a = Math.PI / 2 + ((i % 7) - 3) * 0.2 * (row % 2 ? 1 : 0.94), r = (crowd.length ? 8.4 : 3.6) + row * 1.1; add(pub, spot(from.x + Math.cos(a) * r, Math.min(gs - 0.8, from.y + Math.sin(a) * r), { gap: 0.7 }), from); }
        const m = people.filter((q) => q.poste === pub.id); pub.x = round(m.reduce((s, q) => s + q.x, 0) / m.length); pub.y = round(m.reduce((s, q) => s + q.y, 0) / m.length);
      },
      pause(n) {
        const out = config.terrasse ? 'terrace' : 'main', bar = furniture.find((f) => f.type === 'coffeeBar'), couches = tables.filter((t) => t.where === out && (out === 'terrace' || t.type === 'coffeeTable') && free(t).length); let left = n;
        if (bar) { const b = Space.footprint(bar), a = (bar.rotation || 0) * Math.PI / 180, k = n <= 4 ? n : Math.min(4, Math.max(2, Math.round(n * 0.35))), p = post('comptoir', 'pause', b.cx + Math.sin(a) * 1.5, b.cy + Math.cos(a) * 1.5), where = wide(kind(b.cx + Math.sin(a), b.cy + Math.cos(a))); for (let i = 0; i < k; i++) add(p, spot(p.x + (i - (k - 1) / 2) * 0.9, p.y + (i % 2 ? 0.45 : -0.1), { where, gap: 0.75 })); left -= k; }
        const from = posts[posts.length - 1] || { x: c, y: gs }; // au plus près du comptoir, et jamais seul à sa table
        for (const t of couches.sort((a, b) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y))) { if (left <= 0) break; let k = Math.min(left, free(t).length, 4); if (left - k === 1 && k > 2) k--; if (k > 1) left -= sitAt('table', 'pause', t, k); } if (left > 0) DO.discuter(left, 'pause', out);
      },
      discuter(n, activite, where) {
        const sizes = []; let left = n; while (left > 0) { const k = left <= 4 ? left : left === 5 ? 3 : 2 + Math.floor(rnd() * 3); sizes.push(k); left -= k; } if (sizes.length > 1 && sizes[sizes.length - 1] === 1) { sizes.pop(); sizes[sizes.length - 1]++; }
        const zone = where === 'terrace' ? space.zones.find((z) => z.kind === 'terrace') : null, box = zone || { x0: 1.5, y0: Math.min(4, gs / 3), x1: gs - 1.5, y1: gs - 1.5 };
        for (const k of sizes) {
          let best = null; for (let i = 0; i < 90; i++) { const x = box.x0 + rnd() * (box.x1 - box.x0), y = box.y0 + rnd() * (box.y1 - box.y0); if (!space.isFree(x, y, 0.9) || wide(kind(x, y)) !== (where || 'main') || space.stageAt(x, y)) continue; const near = Math.min(4, ...posts.map((p) => Math.hypot(p.x - x, p.y - y))) - Math.hypot(x - c, y - c) * 0.35 - (kind(x, y) !== 'main' && !zone ? 1 : 0); if (!best || near > best.near) best = { x, y, near }; }
          best = best || spot(c, c, { where: where || 'main' }); const p = post('cercle', activite || 'discuter', best.x, best.y), r = k < 3 ? 0.55 : k < 4 ? 0.68 : 0.8, a0 = rnd() * 6.28; for (let i = 0; i < k; i++) add(p, spot(best.x + Math.cos(a0 + i / k * 6.2832) * r, best.y + Math.sin(a0 + i / k * 6.2832) * r, { gap: 0.7, where: where || 'main' }));
        }
      },
      circuler(n) { const p = post('allees', 'circuler', c, c); for (let i = 0; i < n; i++) add(p, spot(1.5 + rnd() * (gs - 3), 4 + rnd() * (gs - 6)), { x: c, y: c }); },
      debat(n) {
        const p = post('debat', 'debat', c, c, { camps: Space.camps({ left: (config.camps || [])[0] || 'D\'accord', right: (config.camps || [])[1] || 'Pas d\'accord', middle: false }, gs) });
        for (let i = 0; i < n; i++) { const left = rnd() < 0.5 ? i % 2 : 1 - i % 2; add(p, spot((left ? c / 2 : c * 1.5) + (rnd() - 0.5) * c * 0.8, c + 0.8 + (rnd() - 0.5) * gs * 0.55), { x: c, y: c }); }
      },
      fete(n) { const p = post('piste', 'fete', c, c + 0.6); for (let i = 0; i < n; i++) { const r = 0.7 + Math.sqrt(i) * 0.72, a = i * 2.39996; add(p, spot(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, { gap: 0.8 })); } },
    };

    let acts = config.activite;
    if (acts === 'mixte') acts = [['collaborer', 0.42], ['reunion', config.salles || furniture.some((f) => f.type === 'privateRoom') ? 0.2 : 0], ['discuter', config.terrasse ? 0.16 : 0.32], ['pause', config.terrasse ? 0.2 : 0], ['circuler', 0.06]].map(([id, poids]) => ({ id, poids })); else { const none = acts.every((a) => a.poids === null); acts = acts.map((a) => ({ id: a.id, poids: none ? 1 : a.poids === null ? 1 : a.poids })); }
    if (config.lieu === 'conference' && config.activite === 'mixte') acts = [{ id: 'presenter', poids: 0.85 }, { id: 'discuter', poids: 0.15 }];
    const counts = split(config.personnes, acts.map((a) => a.poids)), order = ['presenter', 'reunion', 'collaborer', 'pause', 'debat', 'fete', 'discuter', 'circuler'];
    for (const id of order) { const i = acts.findIndex((a) => a.id === id); if (i >= 0 && counts[i]) DO[id](counts[i]); }

    const list = Array.isArray(config.prenoms) ? config.prenoms : shuffle(NAMES, rng('prenoms ' + config.graine)); people.forEach((p, i) => { p.prenom = list[i] || NAMES[i % NAMES.length]; });
    return { taille: gs, plan: env, annexes, meubles: furniture, personnes: people, postes: posts.filter((p) => p.membres.length) };
  }

  return { OPTIONS, ACTIVITES, MAX_PEOPLE, read, query, compose, rng, hash };
});
