<div align="center">

# Insuffle Espace

**Une salle en 3D où l'on se parle en s'approchant.**
Réunions, ateliers et séminaires à distance. Sans compte, sans installation.

[![Licence : MIT](https://img.shields.io/badge/Licence-MIT-yellow.svg)](LICENSE)
[![Node](https://img.shields.io/badge/Node-%3E%3D18-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![CI](https://github.com/ylureault/isometric/actions/workflows/ci.yml/badge.svg)](https://github.com/ylureault/isometric/actions/workflows/ci.yml)

<img src="client/img/apercu.jpg" alt="La salle en 3D d'Insuffle Espace" width="820">

[Guide d'usage](docs/GUIDE.md) · [Fonctionnement technique](docs/TECHNIQUE.md) · [Une scène sur votre site](#une-scène-animée-sur-votre-site)

[Démarrer](#démarrer) · [Ce qu'on y fait](#ce-quon-y-fait) · [Architecture](#architecture) · [Mettre en ligne](#mettre-en-ligne) · [Contribuer](CONTRIBUTING.md)

</div>

---

## Documentation

- **[Guide d'usage](docs/GUIDE.md)** : participer, animer, aménager. Qui entend qui, qui a le droit de quoi, ce qui est gardé, quoi faire quand ça coince.
- **[Fonctionnement technique](docs/TECHNIQUE.md)** : architecture, voix, sauvegarde, API, événements, sécurité, mise en ligne.

## Démarrer

Il faut [Node.js 18 ou plus](https://nodejs.org).

```bash
git clone https://github.com/ylureault/isometric.git
cd isometric
npm install
npm start          # http://localhost:3000
```

Ouvrez la page, donnez un nom à la salle, entrez. En local, le code de création est `insuffle`.
Envoyez le lien de la salle : les invités donnent un prénom et arrivent.

## Ce qu'on y fait

**Se parler.** La voix suit la distance. On s'approche, la conversation s'ouvre et un cercle au sol montre qui entend. Autour d'une table, on s'entend d'un bout à l'autre. Dans une salle vitrée, rien ne sort. Sur l'estrade, toute la salle écoute. La portée se règle, et chaque voix vient du côté où se tient la personne.

**Bouger.** On clique au sol, on marche au clavier, on s'assoit, on suit quelqu'un. La caméra tourne, zoome et passe en vue de dessus.

**Produire.** Des tableaux et des murs de post-it autant qu'on veut, avec images et PDF collés dessus, modèles, votes et export en image. Des notes par table. Tout est écrit à plusieurs et tout reste.

**Montrer.** L'écran partagé s'allume sur l'écran de l'estrade ou au-dessus de la table. Un clic le met en grand.

**Animer.** Un déroulé préparé qu'on lance étape par étape, une consigne affichée à tous, des groupes composés à la main ou au hasard, un débat où l'on répond en marchant, votes, minuteur, tirage au sort, et une partie de gendarmes et voleurs en deux minutes.

**Garder une trace.** Un compte rendu en PDF ou en Word : décisions, votes, tableaux en image, notes. Il se fabrique dans le navigateur.

**Le lieu.** Toujours le même : une grande pièce de 26 mètres avec son estrade, trois salles de réunion vitrées où tout le monde s'entend sans que rien ne sorte, et une terrasse arborée pour la pause café. On passe de l'une à l'autre par les portes.

**Aménager.** Du mobilier à glisser, des espaces à dessiner, cinq ambiances, et un bouton pour tout remettre comme au départ.

**Revenir.** Même lien deux semaines plus tard : les meubles, les tableaux, les notes, les votes et les droits d'animation sont là. Un lien d'animation permet de reprendre la main depuis un autre ordinateur.

## Une scène animée sur votre site

Une adresse, et une salle vivante s'affiche dans n'importe quelle page. Sans clé, en lecture seule, rien n'est enregistré.

```html
<iframe src="https://votre-site/scene?personnes=15&amp;activite=collaborer" title="Une salle animée"
  loading="lazy" style="width:100%;aspect-ratio:16/9;border:0"></iframe>
```

Le lieu, les personnes, ce qu'elles font, la lumière, la caméra : tout se règle dans l'adresse. La page `/scene/composer` montre le résultat et donne le code à copier. `/api/scene` rend la même scène en JSON. Détails dans la [doc technique](docs/TECHNIQUE.md#19-lapi-de-scènes).

### Raccourcis

| Touche | Action |
| --- | --- |
| `Z` `Q` `S` `D` ou flèches | Marcher (`Maj` pour courir) |
| `E` | S'asseoir, ouvrir un tableau |
| `M` · `X` | Micro · caméra |
| `Espace` maintenu | Parler quand le micro est coupé |
| `H` · `1` à `7` | Lever la main · réagir |
| `V` · `C` | Vue de dessus · revenir sur soi |
| Clic droit glissé, molette | Tourner, zoomer |
| `P` · `G` · `B` | Personnes · visages · aménager |
| `?` | Tous les raccourcis |

## Architecture

Un serveur Node.js (Express et Socket.io), un client en modules JavaScript natifs, [Three.js](https://threejs.org) pour la 3D, WebRTC pour la voix, la caméra et l'écran. Pas d'étape de build : on modifie, on recharge.

```text
server/
  index.js         HTTP, API, démarrage
  pages.js         gabarits HTML, adresses versionnées (/v/<empreinte>/…), aperçus de partage
  realtime.js      tous les événements temps réel, droits et limites de débit
  room-manager.js  les salles : règles, contenus, nettoyage
  seance.js        déroulé, consigne, décisions, votes gardés, groupes, débat
  images.js        images collées sur les tableaux
  scenes.js        l'API de scènes
  persistence.js   sauvegarde sur disque (data/rooms)
  dashboard.js     page de suivi pour l'exploitant
  ice.js           serveurs STUN et TURN
shared/            règles communes au serveur et au navigateur
  space.js         qui entend qui, collisions, chemins, plans de salle
  scene.js         réglages et composition d'une scène
  constants.js     limites et valeurs par défaut
client/
  index.html, room.html, scene.html, composer.html
  app/             l'application
    world/         la 3D : salle, meubles, personnages, lumière, matières
    ui/            l'interface : barre, panneaux, tableaux, aménagement
    export/        compte rendu PDF et Word
    scene/         scène à intégrer et page composer
    rtc.js         voix, caméra, écran
    demo.js        la salle jouable de la page d'accueil
scripts/apercus.js refait les images du site avec le moteur de la salle
tests/             Jest (règles et serveur), Playwright (parcours réels dans tests/e2e)
```

La voix, la caméra et l'écran passent **directement** entre les navigateurs. Le serveur ne les reçoit pas et n'enregistre rien.

## Mettre en ligne

Un hébergeur Node.js avec WebSockets, en HTTPS (sans HTTPS, pas de micro). Le dossier `data/` doit survivre aux déploiements.

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `PORT` | `3000` | Port d'écoute |
| `PUBLIC_URL` | déduit de la requête | Adresse publique, pour les aperçus de partage |
| `CLIENT_ORIGIN` | toutes | Origines autorisées, séparées par des virgules |
| `EMBED_ORIGINS` | `https://la-facilitation.fr` | Sites qui peuvent afficher une salle dans une `<iframe>`, séparés par des virgules. Vide : aucun. `#nom=Marie` à la fin du lien préremplit le prénom. |
| `DATA_DIR` | `data/rooms` | Où sont gardées les salles |
| `INSUFFLE_CREATE_CODE` | `insuffle` | Code demandé pour ouvrir une salle. **À changer en ligne** |
| `INSUFFLE_ADMIN_KEY` | `insuffle-read` | Clé de la page de suivi. **À changer en ligne** |
| `STUN_URLS` | serveurs publics de Google | Serveurs STUN, séparés par des virgules |
| `TURN_URLS` | `data/relais.json` | Relais TURN, nécessaire en 4G, en 5G et dans certaines entreprises |
| `TURN_SECRET` | | Secret du relais (identifiants éphémères) |
| `TURN_USERNAME`, `TURN_CREDENTIAL` | | Ou identifiants fixes |

`GET /health` répond `{ "status": "ok", … }`.

### Mettre à jour

Sur le serveur, depuis le dossier de l'application :

```bash
bash scripts/mise-en-ligne.sh            # ou : bash scripts/mise-en-ligne.sh nom-de-branche
```

Le script repère pm2 ou systemd, sauvegarde les salles, installe, redémarre et vérifie. Si la nouvelle version ne répond pas, il remet l'ancienne.

Les navigateurs prennent la nouvelle version tout seuls : chaque fichier porte l'empreinte de la version.

## Tests

```bash
npm test                              # règles et serveur
npm i --no-save playwright && npx playwright install chromium
npm run test:e2e                      # parcours réels, plusieurs participants
npm run test:e2e -- voix ecran        # seulement ceux-là
```

## Limites connues

- 50 personnes par salle. Voix, caméra et écran étant directs, l'envoi d'un écran grandit avec le nombre de spectateurs.
- En 4G, en 5G et derrière certains pare-feu, la voix a besoin d'un relais : `bash scripts/relais-voix.sh votre-domaine.fr` l'installe.
- La salle demande WebGL 2, présent dans les navigateurs récents. Sur une petite machine, choisissez la qualité légère dans les réglages.

## Licence

MIT, voir [LICENSE](LICENSE). Three.js est sous licence MIT, pdf.js sous licence Apache 2.0. Les polices Inter et Poppins sont sous [SIL Open Font License](https://openfontlicense.org).

© 2026 Yoan Lureault / [Insuffle](https://www.insuffle.com)
