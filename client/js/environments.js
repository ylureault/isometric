// Catalogue du mobilier et plans d'aménagement des salles.
// Chargé par le serveur (require) ET par le client (balise script) : c'est la
// seule source de vérité sur ce qui existe et où ça se pose.
//
// Repère : 1 case = 1 mètre. x va vers l'est, y vers le sud. `width` × `height`
// est l'emprise au sol quand rotation = 0, c'est-à-dire quand la face avant
// regarde le sud (+y). 90 = est, 180 = nord, 270 = ouest.
//
// Champs d'un type :
//   body    emprise réellement solide, centrée ([largeur, profondeur])
//   tall    hauteur en mètres (sert à masquer ce qui cache l'avatar)
//   seats   places assises, en coordonnées locales [dx, dy]
//   cat     onglet du catalogue ; hidden = hors catalogue

const Environments = {
  furnitureTypes: {
    /* ---- Espaces : ils organisent qui entend qui ---- */
    zoneMarker: { name: 'Zone de discussion', width: 5, height: 5, solid: false, isZone: true, cat: 'espaces', hint: 'Tout le monde s\'entend dedans' },
    collabSpace: { name: 'Espace collab', width: 5, height: 5, solid: false, isZone: true, isCollabSpace: true, cat: 'espaces', hint: 'On s\'entend et on partage un écran' },
    privateRoom: { name: 'Salle fermée', width: 6, height: 5, solid: false, isZone: true, isPrivate: true, tall: 2.3, cat: 'espaces', hint: 'Rien ne sort, rien n\'entre' },
    stage: { name: 'Estrade', width: 5, height: 3, solid: false, isStage: true, cat: 'espaces', hint: 'D\'ici, toute la salle vous entend' },
    smallStage: { name: 'Petite estrade', width: 3, height: 2, solid: false, isStage: true, cat: 'espaces', hint: 'D\'ici, toute la salle vous entend' },
    door: { name: 'Portail', width: 1, height: 1, solid: false, isDoor: true, tall: 2.1, cat: 'espaces', hint: 'Se relie à un autre portail' },

    /* ---- Travailler ensemble ---- */
    workTable: { name: 'Table de travail', width: 3, height: 2, solid: true, body: [2.7, 1.6], tall: 0.75, isWorkTable: true, cat: 'travail', hint: 'Sa bulle de parole, ses notes, son tableau' },
    whiteboard: { name: 'Tableau blanc', width: 2, height: 1, solid: true, body: [1.9, 0.4], tall: 1.9, isBoard: true, isWhiteboard: true, cat: 'travail', hint: 'Dessiner et écrire à plusieurs' },
    postItBoard: { name: 'Mur de post-it', width: 2, height: 1, solid: true, body: [1.9, 0.4], tall: 1.9, isBoard: true, isPostItBoard: true, cat: 'travail', hint: 'Post-it, votes, regroupements' },
    flipchart: { name: 'Paperboard', width: 1, height: 1, solid: true, body: [0.7, 0.5], tall: 1.75, isBoard: true, isWhiteboard: true, isFlipchart: true, cat: 'travail', hint: 'Le tableau d\'un petit groupe' },
    screen: { name: 'Écran', width: 3, height: 1, solid: true, body: [2.6, 0.4], tall: 2.15, isScreen: true, cat: 'travail', hint: 'Les partages d\'écran s\'affichent ici' },
    podium: { name: 'Pupitre', width: 1, height: 1, solid: true, body: [0.6, 0.45], tall: 1.1, isPodium: true, cat: 'travail' },

    /* ---- Tables et bureaux ---- */
    desk: { name: 'Bureau', width: 2, height: 1, solid: true, body: [1.7, 0.8], tall: 1.1, cat: 'tables' },
    roundTable: { name: 'Table ronde', width: 2, height: 2, solid: true, body: [1.15, 1.15], tall: 0.75, isRound: true, cat: 'tables' },
    largeTable: { name: 'Grande table', width: 4, height: 2, solid: true, body: [3.7, 1.4], tall: 0.75, cat: 'tables' },
    highTable: { name: 'Mange-debout', width: 1, height: 1, solid: true, body: [0.6, 0.6], tall: 1.05, isRound: true, cat: 'tables' },
    coffeeTable: { name: 'Table basse', width: 1, height: 1, solid: true, body: [0.8, 0.8], tall: 0.4, isRound: true, cat: 'tables' },
    standingDesk: { name: 'Bureau debout', width: 2, height: 1, solid: true, body: [1.7, 0.8], tall: 1.3, hidden: true, cat: 'tables' },

    /* ---- S'asseoir ---- */
    chair: { name: 'Chaise', width: 1, height: 1, solid: true, body: [0.5, 0.5], tall: 0.9, seats: [[0, 0.02]], cat: 'assises' },
    pouf: { name: 'Pouf', width: 1, height: 1, solid: true, body: [0.6, 0.6], tall: 0.4, seats: [[0, 0]], cat: 'assises' },
    couch: { name: 'Canapé', width: 2, height: 1, solid: true, body: [1.8, 0.8], tall: 0.8, seats: [[-0.42, 0.08], [0.42, 0.08]], cat: 'assises' },

    /* ---- Ambiance ---- */
    plant: { name: 'Plante', width: 1, height: 1, solid: true, body: [0.5, 0.5], tall: 1.3, isPlant: true, cat: 'ambiance' },
    palmTree: { name: 'Palmier', width: 1, height: 1, solid: true, body: [0.5, 0.5], tall: 2.2, isPlant: true, cat: 'ambiance' },
    carpet: { name: 'Tapis', width: 3, height: 3, solid: false, isCarpet: true, cat: 'ambiance' },
    largeCarpet: { name: 'Grand tapis', width: 5, height: 5, solid: false, isCarpet: true, cat: 'ambiance' },
    lamp: { name: 'Lampadaire', width: 1, height: 1, solid: true, body: [0.35, 0.35], tall: 1.8, isLamp: true, cat: 'ambiance' },
    bookshelf: { name: 'Bibliothèque', width: 2, height: 1, solid: true, body: [1.9, 0.45], tall: 1.9, hidden: true, cat: 'ambiance' },
    partition: { name: 'Cloison vitrée', width: 3, height: 1, solid: true, body: [3, 0.14], tall: 1.7, isPartition: true, hidden: true, cat: 'ambiance' },
    projector: { name: 'Projecteur', width: 1, height: 1, solid: true, body: [0.5, 0.5], tall: 1.3, hidden: true, cat: 'ambiance' },
    waterCooler: { name: 'Fontaine à eau', width: 1, height: 1, solid: true, body: [0.45, 0.45], tall: 1.3, hidden: true, cat: 'ambiance' },
    filingCabinet: { name: 'Classeur', width: 1, height: 1, solid: true, body: [0.55, 0.6], tall: 1.2, hidden: true, cat: 'ambiance' },
    conferencePhone: { name: 'Téléphone de conférence', width: 1, height: 1, solid: true, body: [0.4, 0.4], tall: 0.8, hidden: true, cat: 'ambiance' },
    trashBin: { name: 'Corbeille', width: 1, height: 1, solid: true, body: [0.35, 0.35], tall: 0.4, hidden: true, cat: 'ambiance' },

    /* ---- Dehors ---- */
    coffeeBar: { name: 'Comptoir à café', width: 4, height: 1, solid: true, body: [3.6, 0.95], tall: 2.5, cat: 'dehors', hint: 'Le point de départ de toutes les pauses' },
    parasolTable: { name: 'Table à parasol', width: 2, height: 2, solid: true, body: [1.1, 1.1], tall: 2.6, isRound: true, isShade: true, cat: 'dehors' },
    bistroTable: { name: 'Table de bistrot', width: 1, height: 1, solid: true, body: [0.7, 0.7], tall: 0.75, isRound: true, cat: 'dehors' },
    gardenChair: { name: 'Chaise de jardin', width: 1, height: 1, solid: true, body: [0.5, 0.5], tall: 0.9, seats: [[0, 0.02]], cat: 'dehors' },
    gardenCouch: { name: 'Canapé de jardin', width: 2, height: 1, solid: true, body: [1.8, 0.8], tall: 0.75, seats: [[-0.42, 0.08], [0.42, 0.08]], cat: 'dehors' },
    bench: { name: 'Banc', width: 2, height: 1, solid: true, body: [1.8, 0.55], tall: 0.8, seats: [[-0.42, 0.06], [0.42, 0.06]], cat: 'dehors' },
    firePit: { name: 'Brasero', width: 1, height: 1, solid: true, body: [0.85, 0.85], tall: 0.5, isRound: true, isLamp: true, glow: [0.62, 1.5, '#ff9d45'], cat: 'dehors' },
    tree: { name: 'Arbre', width: 1, height: 1, solid: true, body: [0.8, 0.8], tall: 3.2, isPlant: true, cat: 'dehors' },
    planter: { name: 'Jardinière', width: 2, height: 1, solid: true, body: [1.8, 0.5], tall: 0.8, isPlant: true, cat: 'dehors' },

    clock: { name: 'Horloge', width: 1, height: 1, solid: true, body: [0.5, 0.3], tall: 1.9, hidden: true, cat: 'ambiance' },
  },

  CATEGORIES: [
    { id: 'espaces', name: 'Espaces' },
    { id: 'travail', name: 'Travailler' },
    { id: 'tables', name: 'Tables' },
    { id: 'assises', name: 'S\'asseoir' },
    { id: 'ambiance', name: 'Ambiance' },
    { id: 'dehors', name: 'Terrasse' },
  ],

  /* ===== Petites aides de composition ===== */

  // Pose un meuble par son centre.
  _at(type, cx, cy, rotation, extra) {
    const def = this.furnitureTypes[type];
    const rot = ((Math.round((rotation || 0) / 15) * 15) % 360 + 360) % 360;
    const w = (extra && extra.width) || def.width;
    const h = (extra && extra.height) || def.height;
    const quarter = Math.round(rot / 90) % 2 === 1;
    const fw = quarter ? h : w, fh = quarter ? w : h;
    return Object.assign({ type, x: cx - fw / 2, y: cy - fh / 2, rotation: rot }, extra || {});
  },

  // `count` assises en cercle, toutes tournées vers le centre.
  _ring(cx, cy, radius, count, type, from) {
    const out = [];
    for (let i = 0; i < count; i++) {
      const a = (from || 0) + (i / count) * Math.PI * 2;
      const x = cx + Math.cos(a) * radius, y = cy + Math.sin(a) * radius;
      // La face avant (+y à rotation 0) doit regarder le centre.
      const rot = Math.atan2(cx - x, cy - y) * 180 / Math.PI;
      out.push(this._at(type || 'chair', x, y, rot));
    }
    return out;
  },

  // Une table et ses chaises.
  _tableSet(type, cx, cy, seats) {
    const out = [this._at(type, cx, cy, 0)];
    if (this.furnitureTypes[type].isRound) return out.concat(this._ring(cx, cy, 1.25, seats || 4, 'chair', Math.PI / 4));
    const def = this.furnitureTypes[type];
    const perSide = Math.max(1, Math.floor((seats || 6) / 2));
    for (let i = 0; i < perSide; i++) {
      const x = cx + (i - (perSide - 1) / 2) * ((def.width - 0.6) / perSide);
      out.push(this._at('chair', x, cy - def.height / 2 - 0.15, 0));
      out.push(this._at('chair', x, cy + def.height / 2 + 0.15, 180));
    }
    return out;
  },

  // Coin salon : canapés face à face autour d'une table basse.
  _lounge(cx, cy) {
    return [
      this._at('carpet', cx, cy, 0),
      this._at('couch', cx, cy - 1.6, 0),
      this._at('couch', cx, cy + 1.6, 180),
      this._at('coffeeTable', cx, cy, 0),
      this._at('pouf', cx + 1.5, cy, 270),
    ];
  },

  // Estrade contre le mur du fond, son écran et son pupitre.
  _scene(gs, big) {
    const c = gs / 2;
    return big
      ? [this._at('stage', c, 1.7, 0), this._at('screen', c, 0.45, 0), this._at('podium', c + 1.9, 2.4, 0)]
      : [this._at('smallStage', c, 1.4, 0), this._at('screen', c, 0.45, 0)];
  },

  // `count` chaises en arc de cercle, tournées vers (cx, cy), au sud de ce point.
  _arc(cx, cy, radius, count, spread) {
    const out = [];
    for (let i = 0; i < count; i++) {
      const a = Math.PI / 2 + (count > 1 ? i / (count - 1) - 0.5 : 0) * spread, x = cx + Math.cos(a) * radius, y = cy + Math.sin(a) * radius;
      out.push(this._at('chair', x, y, Math.atan2(cx - x, cy - y) * 180 / Math.PI));
    }
    return out;
  },

  _corners(gs, types) {
    const t = types || ['plant', 'plant', 'plant', 'palmTree'];
    const spots = [[0.7, 0.7], [gs - 0.7, 0.7], [0.7, gs - 0.7], [gs - 0.7, gs - 0.7]];
    return spots.map((p, i) => t[i] && this._at(t[i], p[0], p[1], 0)).filter(Boolean);
  },

  presets: {
    // Le lieu commun à toutes les salles. La terrasse et les trois salles de
    // réunion viennent autour (voir WINGS dans shared/space.js) ; les murs restent
    // donc dégagés devant leurs portes, et le milieu reste libre pour circuler.
    'commun': {
      name: 'L\'espace commun',
      floorColor1: '#e6dcc8', floorColor2: '#ddd1ba', wallColor: '#f4efe4',
      description: 'Une grande pièce avec estrade, une terrasse pour la pause café et trois salles de réunion.',
      furniture(gs) {
        const E = Environments, c = gs / 2, far = gs - 4.5, roomy = gs >= 22;
        const out = [].concat(E._scene(gs, true), E._corners(gs, ['plant', 'palmTree', 'palmTree', 'plant']));
        // Un petit amphithéâtre face à l'estrade.
        if (gs >= 16) out.push(...E._arc(c, 0.4, 6.1, roomy ? 7 : 5, roomy ? 1.35 : 1.1)); if (roomy) out.push(...E._arc(c, 0.4, 7.5, 8, 1.35));
        out.push(E._at('whiteboard', c + 4.6, 0.5, 0));
        out.push(E._at('zoneMarker', 5, 5.5, 0, { label: 'Table ronde' }), ...E._tableSet('roundTable', 5, 5.5, 4), E._at('postItBoard', 0.5, 5.5, 90));
        if (gs >= 14) out.push(E._at('zoneMarker', 5, far, 0, { label: 'Le salon' }), ...E._lounge(5, far), E._at('lamp', 2.2, far - 2.8, 0));
        if (roomy) {
          out.push(...E._tableSet('workTable', gs - 5, far, 6), E._at('flipchart', gs - 1, far - 0.2, 270));
          out.push(E._at('highTable', gs - 5.6, 7.2, 0), E._at('highTable', gs - 3.4, 6, 0), E._at('highTable', gs - 3.8, 8.4, 0));
        }
        return out;
      },
    },
    'open-space': {
      name: 'Open space',
      floorColor1: '#e6dcc8', floorColor2: '#ddd1ba', wallColor: '#f4efe4',
      description: 'Une estrade, des tables, un salon, une salle fermée. Pour se retrouver et bosser.',
      furniture(gs) {
        const E = Environments, c = gs / 2;
        const q = gs * 0.24, far = gs * 0.77;
        const out = [].concat(E._scene(gs, true), E._corners(gs, ['plant', 'palmTree', 'plant', gs >= 15 ? null : 'plant']));
        out.push(E._at('whiteboard', gs - 2.6, 0.5, 0), E._at('postItBoard', 0.5, c - 1, 90));
        out.push(...E._tableSet('roundTable', q, q + 1.2, 4));
        out.push(...E._lounge(q + 0.2, far));
        out.push(E._at('lamp', q - 2, far - 1.8, 0));
        if (gs >= 15) {
          out.push(E._at('privateRoom', gs - 3.2, gs - 3.2, 0, { width: 5, height: 5, label: 'Le Bocal' }));
          out.push(...E._ring(gs - 3.2, gs - 3.2, 1.25, 4, 'chair', Math.PI / 4), E._at('roundTable', gs - 3.2, gs - 3.2, 0));
        }
        if (gs >= 18) {
          out.push(...E._tableSet('largeTable', gs - 4.2, c - 1.6, 6));
          out.push(E._at('highTable', c - 0.2, gs - 2.6, 0), E._at('highTable', c + 1.6, gs - 2, 0));
        }
        return out;
      },
    },
    'bureau': {
      name: 'Bureau',
      floorColor1: '#d9c5a4', floorColor2: '#cfb992', wallColor: '#f2ede3',
      description: 'Des postes de travail, un coin réunion et de quoi afficher.',
      furniture(gs) {
        const E = Environments, c = gs / 2;
        const out = [].concat(E._scene(gs, false), E._corners(gs));
        const cols = gs >= 24 ? 3 : 2, rows = gs >= 24 ? 3 : 2;
        for (let r = 0; r < rows; r++) {
          for (let k = 0; k < cols; k++) {
            const x = 3 + k * 3.4, y = 5.2 + r * 3.6;
            out.push(E._at('desk', x, y, 0), E._at('chair', x, y - 0.95, 0));
            out.push(E._at('desk', x, y + 0.95, 180), E._at('chair', x, y + 1.9, 180));
          }
        }
        out.push(E._at('whiteboard', gs - 2.8, 0.5, 0), E._at('postItBoard', 0.5, c, 90));
        out.push(E._at('bookshelf', 2.4, 0.5, 0));
        if (gs >= 14) out.push(...E._tableSet('largeTable', gs - 4, gs - 4.2, 6), E._at('screen', gs - 0.5, gs - 4.2, 270));
        if (gs >= 18) out.push(...E._lounge(gs - 3.6, c - 3));
        return out;
      },
    },
    'salle-de-conference': {
      name: 'Salle de conférence',
      floorColor1: '#cfd6de', floorColor2: '#c3ccd6', wallColor: '#eff2f6',
      description: 'Une estrade, un public. Celui qui monte parle à toute la salle.',
      furniture(gs) {
        const E = Environments, c = gs / 2;
        const out = [].concat(E._scene(gs, true), E._corners(gs));
        const rows = Math.max(2, Math.min(6, Math.floor((gs - 9) / 1.7)));
        const half = Math.max(2, Math.min(5, Math.floor((gs - 6) / 2 / 1.15)));
        for (let r = 0; r < rows; r++) {
          for (let i = 0; i < half; i++) {
            const y = 5.6 + r * 1.7;
            out.push(E._at('chair', c - 1.1 - i * 1.15, y, 180), E._at('chair', c + 1.1 + i * 1.15, y, 180));
          }
        }
        out.push(E._at('whiteboard', gs - 2.8, 0.5, 0), E._at('postItBoard', 0.5, 4, 90));
        out.push(E._at('highTable', 2.2, gs - 2, 0), E._at('highTable', gs - 2.2, gs - 2, 0));
        return out;
      },
    },
    'coworking': {
      name: 'Coworking',
      floorColor1: '#d8cdb4', floorColor2: '#cdc1a5', wallColor: '#f2ecdf',
      description: 'Quatre ambiances dans une salle. On circule, on se croise.',
      furniture(gs) {
        const E = Environments, c = gs / 2, q = gs * 0.26, f = gs * 0.76;
        const out = [].concat(E._scene(gs, false), E._corners(gs, ['plant', 'palmTree', 'plant', null]));
        out.push(E._at('zoneMarker', q, q + 0.8, 0, { label: 'Brainstorm' }), ...E._tableSet('roundTable', q, q + 0.8, 4));
        out.push(E._at('postItBoard', 0.5, q + 0.8, 90));
        out.push(E._at('collabSpace', f, q + 0.8, 0, { label: 'Focus' }));
        out.push(E._at('desk', f - 1.2, q - 0.1, 0), E._at('chair', f - 1.2, q - 1.05, 0), E._at('desk', f + 1.2, q - 0.1, 0), E._at('chair', f + 1.2, q - 1.05, 0));
        out.push(E._at('screen', gs - 0.5, q + 0.8, 270));
        out.push(E._at('zoneMarker', q, f, 0, { label: 'Détente' }), ...E._lounge(q, f));
        if (gs >= 18) out.push(E._at('privateRoom', gs - 4, f, 0, { width: 7, height: 5, label: 'Salle Miro' }), ...E._tableSet('largeTable', gs - 4, f, 6));
        else out.push(E._at('privateRoom', gs - 3.2, f, 0, { width: 5, height: 5, label: 'Salle Miro' }), ...E._tableSet('roundTable', gs - 3.2, f, 4));
        out.push(E._at('whiteboard', gs - 2.8, 0.5, 0), E._at('lamp', c, c + 2.4, 0));
        return out;
      },
    },
  },

  // ===== Formats de facilitation (dispositifs réels, prêts à l'emploi) =====
  facilitationPresets: {
    'world-cafe': {
      name: 'World café',
      floorColor1: '#cfae84', floorColor2: '#c39f73', wallColor: '#f0e6d6',
      description: 'De petites tables, chacune son paperboard. Les conversations essaiment.',
      furniture(gs) {
        const E = Environments;
        const out = [].concat(E._scene(gs, false), E._corners(gs, ['plant', 'palmTree', 'plant', 'palmTree']));
        const n = gs >= 26 ? 3 : 2, rows = gs < 14 ? 1 : n;
        const names = ['Table Satie', 'Table Barbara', 'Table Nina', 'Table Miles', 'Table Django', 'Table Ella', 'Table Chopin', 'Table Billie', 'Table Coltrane'];
        const top = gs < 18 ? 3.4 : 4.6, step = (gs - (gs < 14 ? 0.6 : 4)) / n, rowH = (gs - top - 0.6) / rows;
        const zw = Math.min(5, Math.floor(step)), zh = Math.min(5, Math.floor(rowH));
        for (let r = 0; r < rows; r++) {
          for (let k = 0; k < n; k++) {
            const x = (gs - step * n) / 2 + step * (k + 0.5), y = top + rowH * (r + 0.5);
            out.push(E._at('zoneMarker', x, y, 0, { width: zw, height: zh, label: names[r * n + k] }));
            out.push(...E._tableSet('roundTable', x, y, 4));
            out.push(E._at('flipchart', x + zw / 2 - 0.6, y - zh / 2 + 0.6, 315));
          }
        }
        out.push(E._at('whiteboard', gs - 2.8, 0.5, 0), E._at('postItBoard', 2.8, 0.5, 0));
        return out;
      },
    },
    'forum-ouvert': {
      name: 'Forum ouvert',
      floorColor1: '#d5d0b8', floorColor2: '#c9c4a9', wallColor: '#efeadb',
      description: 'Le grand cercle, la place du marché, un coin par sujet.',
      furniture(gs) {
        const E = Environments, c = gs / 2;
        const out = [].concat(E._scene(gs, false));
        const r = Math.max(2.4, gs * 0.18);
        out.push(...E._ring(c, c + 0.6, r, Math.max(8, Math.min(20, Math.floor(r * 3.4))), 'chair', 0.2));
        const k = Math.max(3.2, gs * 0.17), s = Math.min(5, gs * 0.26);
        [[k, k + 0.6], [gs - k, k + 0.6], [k, gs - k], [gs - k, gs - k]].forEach((p, i) => {
          out.push(E._at('zoneMarker', p[0], p[1], 0, { width: Math.round(s), height: Math.round(s), label: 'Sujet ' + (i + 1) }));
          out.push(E._at('flipchart', p[0] + (i % 2 ? 1.5 : -1.5), p[1] - 1.5, i % 2 ? 315 : 45));
          out.push(E._at('pouf', p[0] - 0.8, p[1] + 0.8, 135), E._at('pouf', p[0] + 0.8, p[1] + 0.8, 225), E._at('pouf', p[0], p[1] - 0.6, 0));
        });
        out.push(E._at('postItBoard', 0.5, c, 90, { label: 'Place du marché' }), E._at('whiteboard', gs - 0.5, c, 270));
        return out;
      },
    },
    'fishbowl': {
      name: 'Fishbowl',
      floorColor1: '#c5d3db', floorColor2: '#b8c8d2', wallColor: '#edf2f5',
      description: 'Cinq chaises débattent, les autres écoutent. Une chaise reste libre pour entrer.',
      furniture(gs) {
        const E = Environments, c = gs / 2, cy = gs / 2 + 1.2;
        const out = [].concat(E._scene(gs, false), E._corners(gs));
        out.push(E._at('largeCarpet', c, cy, 0), ...E._ring(c, cy, 1.7, 5, 'chair', -Math.PI / 2));
        const r = Math.min(gs / 2 - 1.6, 5);
        out.push(...E._ring(c, cy, r, Math.floor(r * 3), 'chair', 0.1));
        out.push(E._at('whiteboard', gs - 2.8, 0.5, 0), E._at('postItBoard', 2.8, 0.5, 0));
        return out;
      },
    },
    '1-2-4-all': {
      name: '1-2-4-Tous',
      floorColor1: '#d9d0b6', floorColor2: '#cec4a6', wallColor: '#f1ecdc',
      description: 'Seul, à deux, à quatre, puis tous. Un coin pour chaque temps.',
      furniture(gs) {
        const E = Environments, c = gs / 2, q = gs * 0.22, f = gs * 0.78;
        const out = [].concat(E._scene(gs, false), E._corners(gs, ['plant', 'plant', 'palmTree', 'palmTree']));
        for (let i = 0; i < (gs >= 13 ? 4 : 2); i++) out.push(E._at('desk', 1.6 + (i % 2) * 2.6, q + 0.6 + Math.floor(i / 2) * 2.4, 180), E._at('chair', 1.6 + (i % 2) * 2.6, q + 1.6 + Math.floor(i / 2) * 2.4, 180));
        for (let i = 0; i < 3; i++) {
          const y = q + 0.2 + i * 2.1;
          out.push(E._at('chair', f - 0.7, y, 90), E._at('chair', f + 0.7, y, 270));
        }
        out.push(E._at('zoneMarker', q, f, 0, { label: 'Les quatre, A' }), ...E._tableSet('roundTable', q, f, 4), E._at('flipchart', q + 1.9, f - 1.9, 315));
        out.push(E._at('zoneMarker', f, f, 0, { label: 'Les quatre, B' }), ...E._tableSet('roundTable', f, f, 4), E._at('flipchart', f - 1.9, f - 1.9, 45));
        out.push(E._at('largeCarpet', c, c, 0), E._at('whiteboard', gs - 2.8, 0.5, 0), E._at('postItBoard', 2.8, 0.5, 0));
        return out;
      },
    },
    'cercle': {
      name: 'Cercle (codéveloppement)',
      floorColor1: '#cbbba0', floorColor2: '#bfae90', wallColor: '#f0e9dc',
      description: 'Un cercle resserré, un paperboard. Codir, codév, rétro.',
      furniture(gs) {
        const E = Environments, c = gs / 2;
        const out = [].concat(E._scene(gs, false), E._corners(gs, ['plant', 'palmTree', 'plant', 'plant']));
        const r = Math.max(2, Math.min(3.2, gs * 0.16));
        out.push(E._at('largeCarpet', c, c + 0.8, 0), ...E._ring(c, c + 0.8, r, Math.floor(r * 3.4), 'chair', Math.PI / 2));
        out.push(E._at('flipchart', c + r + 1, c - r + 0.4, 315), E._at('postItBoard', 0.5, c, 90), E._at('whiteboard', gs - 2.8, 0.5, 0));
        if (gs >= 16) out.push(...E._lounge(gs - 3.2, gs - 3.4));
        return out;
      },
    },
  },

  getPreset(envType) {
    return this.presets[envType] || this.facilitationPresets[envType] || this.presets['open-space'];
  },

  // Mobilier de départ d'une salle. Identifiants stables : deux appels donnent
  // exactement le même résultat.
  getFurniture(envType, gridSize) {
    const items = this.getPreset(envType).furniture(gridSize);
    items.forEach((it, i) => {
      if (!it.id) it.id = 'furn_init_' + i + '_' + it.type;
      it.x = Math.round(Math.max(0, Math.min(gridSize - 0.5, it.x)) * 100) / 100;
      it.y = Math.round(Math.max(0, Math.min(gridSize - 0.5, it.y)) * 100) / 100;
      it.rotation = it.rotation || 0;
    });
    return items;
  },
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = Environments;
}
