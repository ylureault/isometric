// La page « composer » : on règle, on voit, on copie l'adresse. Tous les réglages
// viennent de shared/scene.js, la documentation aussi : rien à tenir à jour deux fois.

import { $, el, fill, copy } from '../util.js';
import { button, choice, toggle, slider, toast } from '../ui/kit.js';

const { Scenes, Environments } = window.INSUFFLE, OPT = Scenes.OPTIONS, origin = document.body.dataset.origin;
const parse = (q) => Scenes.read(Object.fromEntries(new URLSearchParams(q))).config;
let config = parse(location.search), preset = null;
const MODELS = [
  ['Une équipe au travail', ''], ['Un séminaire', 'lieu=conference&personnes=24&salles=0&activite=presenter&terrasse=non&ecran=Bienvenue|Le+cap|À+vous+de+jouer'], ['World café', 'lieu=world-cafe&personnes=22&salles=0&terrasse=non&activite=collaborer:18,circuler:4'],
  ['La pause', 'personnes=14&salles=0&activite=pause:12,circuler:2&lumiere=nature'], ['Débat mouvant', 'lieu=vide&salles=0&terrasse=non&personnes=18&activite=debat'], ['La fête', 'lieu=vide&salles=0&terrasse=non&personnes=26&activite=fete&lumiere=festif'], ['Le tour du lieu', 'taille=26&salles=3&personnes=40&cadre=tout&camera=tourne'],
];

/* ---- L'aperçu : la nouvelle scène se prépare derrière l'ancienne ---- */
const frame = $('#cadre'), wait = el('span.attend', {}, 'La scène se prépare'); frame.append(wait); let coming = null, timer = 0;
const address = () => { const q = Scenes.query(config); return '/scene' + (q ? '?' + q : ''); };
function show() {
  clearTimeout(timer); if (coming) coming.remove(); frame.classList.add('occupe'); const n = coming = el('iframe', { title: 'Aperçu de la scène', src: address() }); frame.insertBefore(n, wait);
  timer = setTimeout(() => reveal(n), 12000);
}
function reveal(n) { if (n !== coming) return; clearTimeout(timer); coming = null; frame.classList.remove('occupe'); n.classList.add('vue'); const old = [...frame.querySelectorAll('iframe')].filter((f) => f !== n); setTimeout(() => old.forEach((f) => f.remove()), 480); }
addEventListener('message', (e) => { if (e.origin === location.origin && e.data && e.data.type === 'insuffle:scene' && coming && e.source === coming.contentWindow) reveal(coming); });

/* ---- L'adresse et le code à copier ---- */
const line = (label, done) => { const i = el('input', { type: 'text', readOnly: true, 'aria-label': label, onfocus: () => i.select() }), b = button(label, { onclick: async () => { const ok = await copy(i.value); if (!ok) i.select(); toast(ok ? done : 'Sélectionné. Faites Ctrl+C.', ok ? { icon: 'check' } : {}); } }, 'copy'); return { i, row: el('div.copie', {}, i, b), b }; };
const code = line('Copier le code', 'Le code est copié. Collez-le dans votre page.'), url = line('Copier l\'adresse', 'L\'adresse est copiée.'), look = el('a.link', { target: '_blank', rel: 'noopener' }, 'Voir la scène en grand'); code.b.classList.add('primary'); fill($('#sortie'), code.row, url.row, look);
function out() {
  const u = origin + address(); url.i.value = u; look.href = address(); code.i.value = `<iframe src="${u.replace(/&/g, '&amp;')}" title="Une salle animée" loading="lazy" style="width:100%;aspect-ratio:16/9;border:0"></iframe>`;
  history.replaceState(null, '', location.pathname + address().replace('/scene', '')); for (const b of $('#modeles').children) b.classList.toggle('on', b.dataset.q === preset);
}
let soon = 0; const changed = (now) => { out(); clearTimeout(soon); soon = setTimeout(show, now ? 0 : 420); };
const set = (k, v) => { config[k] = v; preset = null; changed(); };

/* ---- Les réglages, un par option ---- */
const cap = (s) => s.slice(0, 1).toUpperCase() + s.slice(1), LABEL = { lieu: 'Le plan', taille: 'Taille', salles: 'Salles de réunion', terrasse: 'La terrasse', meubles: 'Meubles en plus', personnes: 'Combien', activite: 'Ce qu\'elles font', rythme: 'Le rythme', prenoms: 'Prénoms', tenues: 'Couleurs des hauts', reactions: 'Émojis', bulles: 'Bulles au sol', lumiere: 'La lumière', fond: 'Le fond', accent: 'Couleur d\'accent', ecran: 'Sur l\'écran', idees: 'Sur les post-it', camps: 'Les deux côtés du débat', camera: 'Mouvement', cadre: 'Cadrage', angle: 'Angle', hauteur: 'Hauteur', zoom: 'Zoom', graine: 'Les personnes', qualite: 'Qualité' };
const SHORT = { seminaire: 'Séminaire', 'open-space': 'Open space', bureau: 'Bureau', conference: 'Conférence', coworking: 'Coworking', 'world-cafe': 'World café', 'forum-ouvert': 'Forum ouvert', fishbowl: 'Fishbowl', '1-2-4-tous': '1-2-4-Tous', cercle: 'Cercle', vide: 'Vide', mixte: 'Un peu de tout', presenter: 'Présenter', reunion: 'Réunion', debat: 'Débat', fete: 'Fête', legere: 'Légère', piece: 'La pièce', gens: 'Les personnes', tout: 'Tout le lieu' };
const nice = (v) => SHORT[v] || cap(v), field = (k, ...c) => el('div.field', {}, el('span', {}, LABEL[k]), c), hint = (k) => el('small', {}, OPT[k].aide);
const typed = (k, value, from, ph) => { const i = el('input', { type: 'text', value, placeholder: ph || '', 'aria-label': LABEL[k], spellcheck: false }); i.addEventListener('change', () => { const c = Scenes.read({ [k]: i.value }); if (c.notes.length) toast(c.notes[0], { kind: 'bad' }); set(k, from ? from(i.value, c.config[k]) : c.config[k]); }); return i; };
const flat = (k) => { const q = new URLSearchParams(Scenes.query(Object.assign(parse(''), { [k]: config[k] }))); return q.get(k) || ''; };
const paint = (k, label) => { const i = el('input', { type: 'color', value: /^#/.test(config[k]) ? config[k] : '#ffde59', 'aria-label': label, onchange: () => set(k, i.value) }); return i; };
const CONTROL = {
  choix: (k, o) => field(k, choice(Object.entries(o.valeurs).map(([v, t]) => [v, nice(v), t]), config[k], (v) => set(k, v), 'chips')),
  nombre: (k, o) => { const auto = o.defaut === 'auto', s = slider(LABEL[k], { min: auto ? o.min - 1 : o.min, max: o.max, step: o.decimal ? 0.1 : 1, value: config[k] === 'auto' ? o.min - 1 : config[k], format: (v) => (auto && v < o.min ? 'Automatique' : k === 'taille' ? v + ' m' : k === 'angle' || k === 'hauteur' ? v + '°' : k === 'zoom' ? '× ' + String(v).replace('.', ',') : String(v)), onchange: (v) => set(k, auto && v < o.min ? 'auto' : v) }); return s; },
  'oui-non': (k, o) => toggle(LABEL[k], config[k], (v) => set(k, v), o.aide),
  liste: (k) => field(k, typed(k, flat(k)), hint(k)), couleurs: (k) => field(k, typed(k, flat(k), null, '1f3a8b,ffde59'), hint(k)), meubles: (k) => field(k, typed(k, flat(k), null, 'chaise:4,4;plante:2,6'), hint(k)),
  prenoms: (k) => field(k, typed(k, flat(k), null, 'oui, ou Léa,Karim,Inès'), hint(k)),
  couleur: (k) => field(k, el('div.row', {}, paint(k, LABEL[k]), config[k] ? el('button.link.reset', { type: 'button', onclick: () => { config[k] = ''; build(); changed(); } }, 'Revenir à la couleur du thème') : el('small', {}, OPT[k].aide))),
  fond: (k) => { const p = paint(k, 'Couleur du fond'), row = el('div.row', {}, choice([['ciel', 'Le ciel'], ['transparent', 'Transparent'], ['couleur', 'Une couleur']], /^#/.test(config.fond) ? 'couleur' : config.fond, (v) => { p.hidden = v !== 'couleur'; set(k, v === 'couleur' ? p.value : v); }, 'chips'), p); p.hidden = !/^#/.test(config.fond); return field(k, row); },
  activites: (k, o) => {
    const on = () => (config[k] === 'mixte' ? ['mixte'] : config[k].map((a) => a.id)), n = el('div.choice.chips', { role: 'group', 'aria-label': LABEL[k] }), mark = () => { const l = on(); for (const b of n.children) { b.classList.toggle('on', l.includes(b.dataset.v)); b.setAttribute('aria-pressed', l.includes(b.dataset.v)); } };
    for (const [v, t] of Object.entries(o.valeurs)) n.append(el('button', { type: 'button', title: t, data: { v }, onclick: () => { let l = config[k] === 'mixte' || v === 'mixte' ? [] : config[k].slice(); if (v !== 'mixte') l = l.some((a) => a.id === v) ? l.filter((a) => a.id !== v) : l.concat({ id: v, poids: null }).map((a) => ({ id: a.id, poids: null })); set(k, l.length ? l : 'mixte'); mark(); } }, nice(v)));
    mark(); return field(k, n, el('small', {}, 'Plusieurs à la fois si vous voulez. Pour doser, écrivez « collaborer:10,pause:5 » dans l\'adresse.'));
  },
  texte: (k) => field(k, el('div.row', {}, button('D\'autres personnes', { class: 'sm', onclick: () => set(k, String(Math.floor(Math.random() * 9000) + 1000)) }, 'dice')), el('small', {}, 'Mêmes réglages, d\'autres têtes et d\'autres places.')),
};
function build() {
  const box = $('#reglages'), open = new Set([...box.querySelectorAll('details[open]')].map((d) => d.dataset.g)), first = !box.children.length, groups = {}; for (const [k, o] of Object.entries(OPT)) (groups[o.groupe] = groups[o.groupe] || []).push([k, o]);
  fill(box, Object.entries(groups).map(([g, l], i) => el('details', { open: first ? i < 2 : open.has(g), data: { g } }, el('summary', {}, g), el('div.dedans', {}, l.map(([k, o]) => { const n = CONTROL[o.type](k, o); n.dataset.reglage = k; return n; })))));
}
fill($('#modeles'), MODELS.map(([name, q]) => el('button', { type: 'button', data: { q }, onclick: () => { config = parse(q); preset = q; build(); changed(true); } }, name)));

/* ---- La documentation ---- */
const types = { nombre: (o) => `de ${String(o.min).replace('.', ',')} à ${o.max}`, 'oui-non': () => 'oui, non', liste: (o) => `${o.max} textes au plus`, couleur: () => 'une couleur : 1f3a8b', couleurs: () => 'des couleurs : 1f3a8b,ffde59', fond: () => 'ciel, transparent, ou une couleur', prenoms: () => 'non, oui, ou une liste', meubles: () => 'type:x,y,rotation', texte: () => 'un mot, un nombre' };
const values = (o) => (o.valeurs ? Object.entries(o.valeurs).map(([v, t]) => el('div', {}, el('code', {}, v), ' ' + t)) : types[o.type](o)), byDefault = (o) => (o.defaut === true ? 'oui' : o.defaut === false ? 'non' : o.defaut === '' ? 'rien' : String(o.defaut).replace('.', ','));
fill($('#table tbody'), Object.entries(OPT).map(([k, o]) => el('tr', {}, el('td', {}, el('code', {}, k)), el('td', {}, o.aide), el('td', {}, values(o)), el('td', {}, byDefault(o)))));
fill($('#routes'), [['GET /scene?…', 'La scène, à poser dans une iframe. C\'est la seule page du site qui s\'affiche chez les autres.'], ['GET /api/scene?…', 'La même scène en JSON : le lieu, les meubles, les personnes, qui fait quoi et où. Avec l\'adresse et le code à coller. Appelable depuis n\'importe quel site.'], ['GET /api/scene/options', 'Tous les réglages et tous les meubles, en JSON.']].flatMap(([a, b]) => [el('dt', {}, el('code', {}, a)), el('dd', {}, b)]));
const slug = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
fill($('#types'), 'Les types : ', [...new Set(Object.values(Environments.furnitureTypes).map((d) => slug(d.name)))].flatMap((t, i) => [i ? ', ' : '', el('code', {}, t)]), '. La rotation est en degrés : 0 regarde vers le bas du plan, 90 vers la droite.');

const same = MODELS.find((m) => Scenes.query(parse(m[1])) === Scenes.query(config)); preset = same ? same[1] : null; build(); out(); show();
