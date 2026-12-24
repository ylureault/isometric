// L'API de scènes animées, en lecture seule : aucune clé, rien d'enregistré.
//
//   GET /scene?…             la scène, à mettre dans une <iframe> sur n'importe quel site
//   GET /scene/composer      la page où l'on règle sa scène et où l'on copie l'adresse
//   GET /api/scene?…         la même scène, décrite en JSON
//   GET /api/scene/options   tous les réglages et leurs valeurs

const Scenes = require('../shared/scene');
const CONSTANTS = require('../shared/constants');

// Rien ne presse et tout se rejoue : on garde les dernières scènes calculées.
const KEEP = 200, cache = new Map();
function describe(req) {
  const { config, notes } = Scenes.read(req), key = Scenes.query(config);
  if (!cache.has(key)) { if (cache.size >= KEEP) cache.delete(cache.keys().next().value); cache.set(key, Scenes.compose(config)); }
  return { config, notes, key, scene: cache.get(key) };
}

module.exports = function mountScenes(app, pages) {
  const open = (res) => res.set('Access-Control-Allow-Origin', '*').set('Cross-Origin-Resource-Policy', 'cross-origin').set('Cache-Control', 'public, max-age=3600');

  app.get('/api/scene/options', (req, res) => open(res).json({ version: CONSTANTS.VERSION, reglages: Scenes.OPTIONS, meubles: Object.entries(require('../client/js/environments').furnitureTypes).map(([type, d]) => ({ type, nom: d.name, largeur: d.width, profondeur: d.height })) }));
  app.get('/api/scene', (req, res) => {
    const { config, notes, key, scene } = describe(req.query), url = pages.origin(req) + '/scene' + (key ? '?' + key : '');
    open(res).json({ version: CONSTANTS.VERSION, url, iframe: `<iframe src="${url.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}" title="Une salle animée" loading="lazy" style="width:100%;aspect-ratio:16/9;border:0"></iframe>`, reglages: config, notes, scene });
  });

  // Cette page, et elle seule, peut s'afficher sur un autre site. Elle ne demande
  // ni micro, ni caméra, ne pose aucun cookie et ne parle à personne.
  app.get('/scene', (req, res) => {
    res.removeHeader('X-Frame-Options');
    res.set('Content-Security-Policy', 'frame-ancestors *').set('Permissions-Policy', 'camera=(), microphone=(), display-capture=(), geolocation=()').set('Cross-Origin-Resource-Policy', 'cross-origin');
    pages.send(res, pages.render('scene.html', {}));
  });
  app.get('/scene/composer', (req, res) => pages.send(res, pages.render('composer.html', { ORIGIN: pages.origin(req), VERSION: CONSTANTS.VERSION })));
};
