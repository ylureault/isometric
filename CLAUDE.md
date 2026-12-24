# Guide pour Claude : Insuffle Espace

Salle de travail virtuelle en 3D isométrique. Serveur Node.js (Express + Socket.io), client en modules JavaScript natifs avec Three.js (copie locale dans `client/vendor/three`). Pas d'étape de build. L'usage est décrit dans `docs/GUIDE.md`, le fonctionnement dans `docs/TECHNIQUE.md`. Tenez-les à jour quand un comportement change.

## Lancer en local

```bash
npm install
npm start          # http://localhost:3000, code de création : insuffle
npm test           # 178 tests Jest, doivent rester verts
npm run test:e2e   # parcours réels dans Chromium (Playwright), voir tests/e2e/README.md
node scripts/apercus.js   # refait les images du site (serveur lancé)
```

## À savoir avant de modifier

- Les règles d'audition, de collision et de chemin sont dans `shared/space.js`, communes au serveur et au navigateur. Ne pas les dupliquer.
- Toutes les salles ont le même lieu : `Space.place('commun', 26)`, soit une grande pièce, une terrasse et trois salles de réunion (les « annexes »). L'interface ne propose ni plan, ni taille, ni création d'espace.
- 1 case = 1 mètre. Dans la 3D, `x` = `x` de la grille et `z` = `y` de la grille.
- Le serveur décide des droits (`server/realtime.js`). Le client ne fait que les refléter.
- L'API de scènes (`/scene`, `/api/scene`) est publique et en lecture seule : elle ne doit jamais rien écrire. Ses réglages ont une seule source, `OPTIONS` dans `shared/scene.js`. `/scene` s'affiche dans une iframe de n'importe quel site. Une salle (`/r/…`) ne s'affiche que chez les sites de `EMBED_ORIGINS` (par défaut la-facilitation.fr). Aucune autre page ne s'affiche ailleurs : dans une salle intégrée (`embedded`), ne jamais renvoyer vers l'accueil.
- Au téléphone aussi : pas de table d'imports (`importmap`), Three.js s'appelle par son chemin relatif. Le parcours `mobile` doit rester vert.
- Les pages HTML sont des gabarits : `{{BASE}}` donne une adresse versionnée, ce qui évite tout problème de cache.
- Textes en français, phrases courtes, vouvoiement, pas de tiret long.

## Déployer

Il faut un hébergeur qui supporte **Node.js 18+** et les **WebSockets** (VPS, Render, Railway, Fly.io).

1. **Build** : `npm install`. **Démarrage** : `npm start`.
2. **Variables** : `PORT` (défaut 3000), `PUBLIC_URL` (adresse du site), `CLIENT_ORIGIN` (domaine exact), `INSUFFLE_CREATE_CODE` et `INSUFFLE_ADMIN_KEY` (à changer : les valeurs par défaut sont publiques), `TURN_URLS` + `TURN_SECRET` si un relais existe déjà (sinon `scripts/relais-voix.sh DOMAINE` l'installe sur le serveur ; sans relais, pas de voix pour beaucoup de téléphones en 4G ou 5G). Liste complète dans le `README.md`.
3. **HTTPS obligatoire** : sans lui, ni micro, ni caméra, ni partage d'écran. Sur un VPS, mettre Caddy ou nginx + Let's Encrypt devant, avec les WebSockets activés.
4. **Persistance** : les salles sont dans `data/rooms/` (ou `DATA_DIR`). Ne jamais effacer ce dossier. Sur un hébergeur cloud, y attacher un disque persistant.
5. **Vérifier** : `GET /health` répond `{ status: "ok", … }`.

Mise à jour sur le VPS :

```bash
bash scripts/mise-en-ligne.sh [branche]   # sauvegarde les salles, installe, redémarre, vérifie, revient en arrière si besoin
```

Depuis une session Claude ouverte sur l'ordinateur de la personne (son accès SSH suffit, le script trouve le site tout seul) :

```bash
B=nom-de-la-branche
ssh -t COMPTE@SERVEUR "bash -c \"\$(curl -fsSL https://raw.githubusercontent.com/ylureault/isometric/$B/scripts/mise-en-ligne.sh)\" maj $B"
```

La branche doit être poussée avant. Depuis une session cloud, c'est impossible : le SSH sortant y est bloqué vers tous les serveurs. Après la mise en ligne, vérifier que `/health` affiche la bonne version.
