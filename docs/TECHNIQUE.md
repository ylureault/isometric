# Fonctionnement technique

Comment Insuffle Espace est fait, et comment le faire tourner.
L'usage est décrit dans [GUIDE.md](GUIDE.md).

**Sommaire**

1. [Vue d'ensemble](#1-vue-densemble)
2. [Les fichiers](#2-les-fichiers)
3. [De l'accueil à la salle](#3-de-laccueil-à-la-salle)
4. [L'espace : qui entend qui](#4-lespace--qui-entend-qui)
5. [Voix, caméra, écran](#5-voix-caméra-écran)
6. [Déplacements](#6-déplacements)
7. [La 3D](#7-la-3d)
8. [Rôles et droits](#8-rôles-et-droits)
9. [Sauvegarde](#9-sauvegarde)
10. [API HTTP](#10-api-http)
11. [Événements temps réel](#11-événements-temps-réel)
12. [Limites et garde-fous](#12-limites-et-garde-fous)
13. [Sécurité et vie privée](#13-sécurité-et-vie-privée)
14. [Mettre en ligne](#14-mettre-en-ligne)
15. [Surveiller](#15-surveiller)
16. [Tester](#16-tester)
17. [Modifier](#17-modifier)
18. [Limites connues](#18-limites-connues)
19. [L'API de scènes](#19-lapi-de-scènes)

---

## 1. Vue d'ensemble

```text
 Navigateur A  ◄──────── voix, caméra, écran (WebRTC, direct) ────────►  Navigateur B
      │                                                                       │
      │  positions, tableaux, messages, droits (Socket.io)                    │
      └──────────────────────────►  Serveur Node.js  ◄────────────────────────┘
                                          │
                                   data/rooms/*.json
```

- **Serveur** : Node.js 18+, Express pour les pages et l'API, Socket.io pour le temps réel. Pas de base de données : un fichier JSON par salle.
- **Client** : modules JavaScript natifs, sans étape de build ni framework. Three.js est copié dans `client/vendor/three`.
- **Audio et vidéo** : directement entre navigateurs. Le serveur ne fait que transmettre les messages de mise en relation.

Deux principes tiennent l'ensemble :

- **Le serveur décide.** Droits, contenus, limites : tout est vérifié là. Le navigateur ne fait que refléter.
- **Une seule règle pour l'espace.** `shared/space.js` est lu par le serveur et par le navigateur. Ne la recopiez nulle part ailleurs.

**1 case = 1 mètre**, partout. En 3D, `x` est le `x` de la grille et `z` est le `y` de la grille.

## 2. Les fichiers

```text
server/
  index.js          démarrage, API HTTP, arrêt propre
  pages.js          pages HTML, adresses versionnées, aperçus de lien
  realtime.js       événements Socket.io : droits, limites de débit, diffusion
  room-manager.js   état des salles et règles métier. Aucun réseau ici.
  seance.js         déroulé, consigne, décisions, votes gardés, groupes, débat, lien d'animation
  images.js         images collées sur les tableaux : réception, rangement, ménage
  scenes.js         l'API de scènes : /scene, /api/scene, /scene/composer
  persistence.js    lecture et écriture des salles sur le disque
  dashboard.js      page de suivi /insuffle-read
  ice.js            serveurs STUN et TURN donnés aux navigateurs (variables, sinon data/relais.json)
shared/
  constants.js      limites et valeurs par défaut
  space.js          audition, collisions, chemins, groupes, emprise des meubles, camps du débat
  scene.js          réglages d'une scène, et qui se place où
client/
  index.html        accueil            room.html   salle
  scene.html        scène à intégrer   composer.html  réglage d'une scène
  js/environments.js   catalogue du mobilier et plans (lu aussi par le serveur)
  app/
    landing.js      page d'accueil     demo.js     salle jouable de l'accueil
    main.js         entrée de la salle
    state.js        état local (S) et bus d'événements internes
    net.js          connexion, retour après coupure, réception
    game.js         boucle de jeu : souris, clavier, marche, qui entend qui
    rtc.js          liaisons WebRTC    media.js    micro, caméra, écran
    phone.js        écran allumé et retour sur la page    device.js  sur quel appareil on est
    sound.js        petits sons        tag.js      gendarmes et voleurs
    board-paint.js  dessin d'un tableau, et les modèles
    export/         compte rendu PDF et Word, fabriqués dans le navigateur
    scene/          scène à intégrer : vie des personnages, caméra, diapositives, page composer
    ui/             lobby, hud, people, chat, share, board, animate, session, groups, debate, report, build, kit
    world/          world, room, terrace, ground, furniture, avatar, materials, palette,
                    fx, overlay, minimap, geo, camps
  vendor/           Three.js et pdf.js, copiés tels quels. pdf.js ne se charge que si on dépose un PDF.
scripts/
  mise-en-ligne.sh  mise à jour du serveur, avec retour arrière
  relais-voix.sh    installe le relais des voix (coturn)
  apercus.js        refait les images du site
tests/              Jest à la racine, parcours Playwright dans tests/e2e
```

## 3. De l'accueil à la salle

1. `POST /api/rooms` crée la salle et pose le mobilier du lieu commun. La réponse contient un `creatorToken`.
2. Le navigateur range ce jeton dans son stockage local et ouvre `/r/<id>`.
3. La page d'entrée demande `GET /api/rooms/:id` : nom, présents, mot de passe ou non.
4. `join-room` part avec le prénom, la tenue, le mot de passe éventuel, le jeton s'il existe et un `clientId`.
5. Le serveur vérifie, dans l'ordre : salle fermée, exclusion en cours, verrou, mot de passe, nombre de places. Le jeton du créateur dispense de ces contrôles, sauf le nombre de places.
6. La réponse contient tout l'état : participants, mobilier, partages, votes et minuteurs en cours, derniers messages.

**Le `clientId`** est un identifiant au hasard, gardé par le navigateur. Il permet de retrouver sa place, ses droits et son statut, et d'éviter les doubles. Une même personne qui entre deux fois remplace sa première connexion.

**Coupure réseau** : la personne reste affichée, grisée, pendant 45 secondes. Le navigateur se reconnecte seul et renvoie `join-room`. Passé ce délai, elle sort.

### Ce que garde le navigateur

| Clé | Contenu |
| --- | --- |
| `creatorToken:<salle>` | Le droit d'animer sur les salles qu'on a créées |
| `hostKey:<salle>` | La clé d'un lien d'animation ouvert sur cet ordinateur |
| `insuffle_client` | L'identifiant de la personne |
| `insuffle_session`, `insuffle_avatar` | Prénom, micro et caméra voulus, tenue |
| `insuffle_settings`, `insuffle_mic`, `insuffle_cam`, `insuffle_out` | Réglages et appareils |
| `insuffle_recent` | Les dernières salles, pour la page d'accueil |

## 4. L'espace : qui entend qui

Tout est dans `shared/space.js`. `build(meubles, taille, annexes)` prépare l'espace. `hearing(auditeur, orateur, portée, déjà, mêmeGroupe)` rend `null`, ou un volume et une raison.

| Ordre | Raison | Condition | Volume |
| --- | --- | --- | --- |
| 1 | annonce | l'orateur parle à tous | 1 |
| 2 | mur | une salle fermée ou la terrasse les sépare (`sealed`) | rien |
| 2 bis | salle fermée | les deux sont dans la même | 1 |
| 3 | estrade | l'orateur est dessus | 1 |
| 4 | espace | même zone, même espace collab ou même table de travail | 1 |
| 5 | distance | à portée, ou dans le même groupe | voir dessous |

**La distance** : volume plein jusqu'à 55 % de la portée, puis baisse jusqu'à 0,25 au bord. Une fois la conversation ouverte, elle se ferme à 1,12 fois la portée. Sans cette marge, le son hacherait à la limite.

**Les groupes** : `clusters()` relie de proche en proche les personnes à portée les unes des autres, hors des espaces. Deux membres d'un même groupe s'entendent jusqu'à 1,8 fois la portée, à 0,35. C'est aussi ce qui dessine le cercle au sol.

**La table de travail** porte sa bulle jusqu'à 1,4 mètre autour d'elle.

**Un point à connaître** : l'estrade est à sens unique. L'orateur est entendu dans toute la grande pièce, mais n'entend que ceux qui sont à portée.

### Le lieu : une grande pièce et ses annexes

`Space.place('commun', 26)` rend tout : `{ annexes, furniture }`. La grande pièce est un carré qui part de `(0, 0)`. Une **annexe** se colle à l'un de ses murs, avec une porte.

```js
{ id: 'annexe_est', side: 1, size: 'm', layout: 'cercle', name: 'Salle Simone', at: 10, door: 13.5 }
```

- `side` : 0 sud, 1 est, 2 nord, 3 ouest. `at` : où elle commence le long du mur. `door` : le milieu de la porte.
- `size` : `s`, `m`, `l`, ou `t` pour la terrasse. `layout` : `reunion`, `cercle` ou `terrasse`.
- `annexBox()` en tire l'emprise au sol, le mur commun et la zone de parole. Hors de la grande pièce, les coordonnées sont négatives ou plus grandes que la taille : c'est normal.
- `zoneAt()` rend l'annexe comme un espace : `closed` pour une salle, `terrace` pour la terrasse. Le reste du code n'a rien de spécial à savoir.
- `keepIn()` ramène un meuble tout entier dans la pièce la plus proche. `blocksDoor()` dit s'il gêne un passage. `freeDoors()` et `relocate()` dégagent les portes d'un plan.

Le mobilier d'une annexe est dans la même liste que le reste : il se déplace, se sauvegarde et se diffuse pareil.

Le même fichier gère les corps (rayon de 25 cm), les collisions, les portes (1,5 m), les sièges et les chemins (A* sur une grille de 40 cm, puis lissage).

## 5. Voix, caméra, écran

`client/app/rtc.js` ouvre une liaison par paire de personnes. Chaque liaison a dès le départ **quatre canaux fixes** : micro, caméra, écran, son de l'écran. Ouvrir la caméra ou l'écran remplace la piste dans son canal, sans renégocier.

**Qui se connecte à qui** : jusqu'à 13 personnes dans la salle, tout le monde. Au-delà, seulement les personnes proches, celles qui s'entendent et celles qui regardent un écran partagé.

**Ce qui est réellement envoyé** : une piste ne part que vers ceux qui y ont droit. Derrière la porte d'une salle fermée, le son n'est pas « baissé », il n'est pas envoyé.

> Ce tri est fait par le navigateur de la personne qui parle. Le serveur ne voit pas passer l'audio, il ne peut donc pas l'imposer.

**Mise en relation** : celui dont l'identifiant est le plus petit appelle toujours. Pas d'appels croisés. En cas d'échec, la liaison se relance seule, de plus en plus espacée. Après trois échecs, un message prévient.

**Débits** : la caméra vise 640 × 480 à 24 images par seconde, entre 120 et 650 kbit/s. L'écran vise 15 images par seconde, entre 0,5 et 3,2 Mbit/s, netteté d'abord. L'enveloppe est partagée entre les personnes qui reçoivent.

**Micro** : annulation d'écho, réduction de bruit et gain automatique du navigateur.

**Voix dans l'espace** : chaque voix passe par un `StereoPannerNode`, réglé sur la position à l'écran. Le son traité par Web Audio n'est pas toujours vu par l'anti-écho du navigateur. C'est donc actif par défaut là où c'est sûr (Chrome, Firefox et Safari sur ordinateur), coupé ailleurs, et chacun peut choisir. Si le contexte audio ne démarre pas, la voix reprend le chemin simple, sans coupure.

### Relais TURN

Deux navigateurs se trouvent grâce à STUN. En 4G, en 5G ou derrière un pare-feu d'entreprise, ça ne suffit souvent pas : on entre, on voit tout le monde, mais on n'entend personne. Il faut alors un relais, [coturn](https://github.com/coturn/coturn). **À installer dès que des personnes viennent au téléphone.**

Sur le serveur, dans le dossier de l'application :

```bash
bash scripts/relais-voix.sh votre-domaine.fr
```

Le script installe coturn, écrit `/etc/turnserver.conf`, ouvre les ports si `ufw` est actif, et range l'adresse et la clé dans `data/relais.json`. Le site lit ce fichier à chaque demande : rien à redémarrer. Un relais déjà réglé autrement n'est jamais modifié. Le relais refuse l'accès aux adresses internes. Ports à ouvrir chez l'hébergeur s'il a son propre pare-feu : 3478 (TCP et UDP), 49160 à 51160 (UDP).

Pour vérifier : `/api/ice` doit donner une adresse en `turn:`.

Avec un relais installé ailleurs, passez par les variables, qui l'emportent sur le fichier :

```bash
TURN_URLS=turn:turn.exemple.fr:3478,turns:turn.exemple.fr:5349
TURN_SECRET=le-secret-de-coturn        # option use-auth-secret
```

Dans les deux cas, le serveur fabrique des identifiants valables 12 heures et ne donne jamais la clé.

### Au téléphone

Un téléphone coupe tout quand l'écran s'éteint ou qu'on change d'application. `phone.js` garde l'écran allumé (`wakeLock`) et, au retour sur la page, rouvre la connexion, relance le son, refait les liaisons tombées et reprend le micro si le téléphone l'a gardé. `device.js` reconnaît l'appareil, uniquement pour donner la bonne marche à suivre : autoriser le micro, ou sortir du navigateur caché d'une application comme LinkedIn, qui n'a pas droit au micro.

## 6. Déplacements

- Le navigateur calcule sa propre marche et envoie sa position, 15 fois par seconde au plus, seulement si elle change.
- Marche : 3,6 m/s. Course : 6,4 m/s.
- Les autres sont affichés avec 130 ms de retard, en interpolant entre deux positions reçues. C'est le prix de la fluidité.
- Un saut de plus de 3 mètres est affiché comme une téléportation.
- Le serveur borne la position à la salle. Il ne vérifie ni la vitesse ni les murs : ce n'est pas un jeu à score.

Rassembler, répartir et remettre l'espace d'origine passent par le serveur, qui place chacun sur un point libre.

## 7. La 3D

Three.js, WebGL 2, caméra isométrique. Tous les meubles et les personnages sont fabriqués par le code, sans fichier de modèle.

- `world.js` : la scène, la caméra, le rendu, la qualité.
- `palette.js` : les cinq lumières (`jour`, `nuit`, `corporate`, `nature`, `festif`) et les teintes.
- `furniture.js`, `avatar.js` : les meubles et les personnages.
- `room.js` : murs, vitres, portes et fenêtres. Un mur est haut quand il est au fond, bas quand il est devant. Le mur commun change de rôle quand la caméra vise l'intérieur d'une salle. Les portes glissent quand quelqu'un arrive.
- `terrace.js` : la façade, le deck, le jardin et les guirlandes.
- `ground.js` : l'ombre au pied des objets, peinte une fois dans une texture, et les flaques de lumière.
- `overlay.js` : prénoms, visages et réactions au-dessus des têtes, en HTML.

La qualité **Automatique** mesure le temps par image et allège si besoin. Une machine sans carte graphique démarre directement en léger. Sans WebGL 2, la page d'accueil reste lisible et la salle explique le problème. Si le téléphone vide la carte graphique en arrière-plan, les reflets sont recalculés au retour.

Les modules appellent Three.js par son chemin relatif, sans table d'imports : les iPhone d'avant iOS 16.4 ne la comprennent pas. Un petit script en tête de `room.html` prévient si la salle n'arrive pas à démarrer.

## 8. Rôles et droits

| Rôle | Comment on l'obtient | Où il est gardé |
| --- | --- | --- |
| Création | Le `creatorToken` donné à la création | Le navigateur qui a créé la salle, et le fichier de la salle |
| Animation | Confiée par une personne qui anime, ou lien d'animation | Le fichier de la salle, par `clientId` |
| Participant | Par défaut | |

Le tableau complet des droits est dans le [guide](GUIDE.md#14-qui-a-le-droit-de-faire-quoi).

**Le lien d'animation** est `/r/<id>#animateur=<clé>`. Ce qui suit le `#` n'est jamais envoyé au serveur par le navigateur, donc jamais écrit dans un journal. La page range la clé, la retire de la barre d'adresse, et la présente dans `join-room`. Elle dispense du verrou, du mot de passe et de la fermeture, comme le jeton de création. Elle ne permet ni de fermer la salle, ni de voir ou de changer le lien.

**Rendre l'animation à quelqu'un qui l'a perdue**, quand personne d'autre n'anime la salle et que le lien d'animation est perdu :

1. Sur le serveur, ouvrez `data/rooms/<id>.json` et lisez `creatorToken`. L'`id` est dans l'adresse de la salle.
2. Dans le navigateur de la personne, sur le site, ouvrez la console et tapez :
   `localStorage.setItem('creatorToken:<id>', '<jeton>')`
3. Rechargez la salle.

Ce jeton donne tous les droits. Ne l'envoyez pas dans une conversation ouverte.

## 9. Sauvegarde

Un fichier par salle : `data/rooms/<id>.json`, ou dans `DATA_DIR`. Les images collées sur les tableaux sont à côté, dans `images/<id>/`.

- Écriture regroupée : au plus une toutes les 1,5 seconde par salle, plus une toutes les 15 secondes si quelqu'un est là.
- Écriture sûre : fichier temporaire, puis renommage. Une panne ne laisse pas de fichier à moitié écrit.
- À l'arrêt (`SIGINT`, `SIGTERM`), tout est écrit avant de partir.
- Une salle vide quitte la mémoire au bout d'une minute. Son fichier reste. Elle se recharge à la prochaine visite.

| Gardé | Pas gardé |
| --- | --- |
| Nom, taille, annexes, lumière, portée, verrou, mot de passe, code d'invitation, clé d'animation | Votes en cours |
| Mobilier, noms, portails, espaces | Minuteurs |
| Tableaux : traits, textes, post-it, points, images, modèle, titre | Partages d'écran |
| Déroulé, consigne, décisions, groupes gardés, débat en cours, résultats des votes et des débats | |
| Notes de table | Mains levées |
| 200 derniers messages à toute la salle | Messages de groupe |
| Pour chaque personne : prénom, place, droits, statut, micro coupé par l'animation (400 personnes au plus) | Exclusions de dix minutes, si le serveur redémarre |

**Images** : une salle qui s'endort jette celles qui ne sont plus sur aucun tableau depuis un jour. Supprimer la salle depuis la page de suivi supprime aussi ses images.

**Sauvegarder** : copiez le dossier. **Restaurer** : arrêtez le serveur, remettez le dossier, redémarrez. **Supprimer une salle** : la page de suivi, ou effacer son fichier quand elle est vide.

Aucune salle n'est effacée automatiquement. Pensez-y si vous devez respecter une durée de conservation.

**Anciennes salles** : un fichier d'avant la version 3 est converti à la première ouverture. Tables et sous-salles deviennent du mobilier, les tableaux gardent leur contenu. Un fichier sans `annexes` (avant la 3.1) reçoit la terrasse et les trois salles. Si la salle n'avait pas été réaménagée, elle prend le plan commun, à 26 mètres au moins. Sinon, son mobilier ne bouge pas, sauf ce qui boucherait une porte.

## 10. API HTTP

| Route | Rôle | Réponse |
| --- | --- | --- |
| `GET /health` | État du serveur | `{ status, version, rooms, uptime }` |
| `POST /api/rooms` | Créer une salle. Corps : `name`, `code`, et au choix `environment`, `gridSize`, `password` | `{ roomId, url, creatorToken }` |
| `GET /api/rooms/:id` | Informations publiques | nom, plan, annexes, présents, verrou, mot de passe ou non |
| `GET /api/invite/:code` | Trouver une salle par son code | `{ roomId, url }` |
| `GET /api/ice` | Serveurs STUN et TURN | `{ iceServers }` |
| `POST /api/rooms/:id/images` | Envoyer une image de tableau. En-tête `X-Upload-Key`, reçu en entrant dans la salle | `{ success, file }` |
| `GET /images/:id/:nom` | Une image de tableau | L'image |
| `GET /scene`, `GET /api/scene`, `GET /api/scene/options`, `GET /scene/composer` | Scènes à intégrer, voir le [chapitre 19](#19-lapi-de-scènes) | HTML ou JSON |
| `GET /`, `GET /r/:id` | Accueil, salle | HTML |

Erreurs : `403 invalid_code`, `400 name_required`, `404 room_not_found`, `413 too_large`, `429 too_many_requests`, `503 server_full`.

Les anciennes adresses `/client/index.html` et `/client/room.html?room=<id>` marchent toujours.

Exemple :

```bash
curl -X POST https://votre-site/api/rooms -H 'Content-Type: application/json' \
  -d '{"name":"Atelier","code":"votre-code"}'
```

`environment` et `gridSize` sont facultatifs, et l'interface ne les propose pas. Sans eux, c'est le lieu commun, à 26 mètres. Les autres plans restent dans le code, pour plus tard : `open-space`, `bureau`, `salle-de-conference`, `coworking`, `world-cafe`, `forum-ouvert`, `cercle`, `fishbowl`, `1-2-4-all`. `gridSize` : de 10 à 100.

## 11. Événements temps réel

Le navigateur envoie, le serveur vérifie, applique, puis diffuse. La plupart répondent par un accusé : `{ success: true, … }` ou `{ error: '…' }`.

**A** : réservé à l'animation. **C** : réservé à la création.

| Envoyé par le navigateur | Droit | Diffusé à la salle |
| --- | :---: | --- |
| `join-room`, `leave-room` | | `participant-joined`, `participant-left` |
| `position-update` | | `participant-moved` |
| `rtc-signal` | | `rtc-signal`, au seul destinataire |
| `share-start`, `share-stop` | | `share-started`, `share-stopped` |
| `speaking-changed`, `mute-changed`, `set-video-mode` | | `participant-speaking-changed`, `participant-mute-changed`, `participant-video-mode-changed` |
| `toggle-hand`, `set-status`, `update-profile`, `reaction` | | `hand-toggled`, `status-changed`, `profile-changed`, `reaction` |
| `chat-message`, `chat-typing` | | de même nom. En `group`, seulement à ceux qui entendent la personne |
| `board-open`, `board-close`, `board-peek` | | `board-users` |
| `board-put`, `board-remove`, `board-vote`, `board-meta`, `board-live` | | `board-put`, `board-remove`, `board-meta`, `board-live` |
| `board-put-many`, `board-remove-many`, `board-shift` | | de même nom, pour un paquet d'éléments |
| `get-notes`, `update-notes` | | `notes-updated` |
| `cast-vote` | | `vote-updated` |
| `broadcast` | A | `participant-broadcast-changed` |
| `admin-teleport` | A | `participants-teleported` |
| `trigger-effect` (`confetti`, `applause`, `spotlight`, `gong`) | A | `effect-triggered` |
| `create-vote`, `end-vote` | A | `vote-created`, `vote-ended` |
| `forget-vote` | A | `vote-forgotten`. Un vote terminé part à tous avec `vote-logged`. |
| `set-brief`, `set-agenda`, `go-step` | A | `brief`, `agenda`. Le déroulé complet ne part qu'aux personnes qui animent. |
| `put-decision`, `remove-decision` | A | `decision`, `decision-removed` |
| `save-groups`, `remove-groups` | A | `group-sets`, aux personnes qui animent |
| `start-debate`, `end-debate` | A | `debate`. C'est le serveur qui compte, d'après les positions. |
| `report` | A | Rien. Rend la matière du compte rendu. |
| `create-timer`, `pause-timer`, `extend-timer`, `cancel-timer` | A | `timer-changed`, `timer-ended`, `timer-cancelled` |
| `mute-all`, `set-participant-muted`, `lower-all-hands` | A | `participant-mute-changed`, `all-hands-lowered` |
| `kick-participant` | A | `participant-left`, et `kicked` à la personne |
| `promote-admin` | A | `role-changed` |
| `update-room`, `update-theme` | A | `room-updated`, `theme-changed` |
| `reset-layout`, `change-environment`, `resize-grid` | A | `layout-changed`. L'interface n'utilise que le premier. |
| `add-furniture`, `update-furniture`, `remove-furniture` | A | `furniture-changed`, `furniture-removed` |
| `board-clear` | A | `board-cleared` |
| `game-event` | A pour `start` et `stop` | `game-event` |
| `demote-admin` | C | `role-changed` |
| `host-link`, `renew-host-link` | C | Rien, ou `role-changed` |
| `close-room` | C | `room-closed` |

Un partage à toute la salle demandé sans en avoir le droit n'est pas refusé : il devient un partage de proximité.

## 12. Limites et garde-fous

Tout est dans `shared/constants.js`.

| | Limite |
| --- | --- |
| Personnes par salle | 50 |
| Salles en mémoire | 200. Les vides cèdent la place, leurs fichiers restent. |
| Taille | 10 à 100 m de côté |
| Portée de la voix | 0,5 à 20 m, 3 par défaut |
| Meubles | 600 |
| Tableaux | 80, avec 5 000 traits, 500 textes, 300 post-it et 80 images chacun |
| Images | 950 Ko chacune, 400 et 150 Mo par salle. Le navigateur réduit avant d'envoyer. |
| Séance | 40 étapes, 200 décisions, 200 résultats, 20 compositions de groupes, consigne de 400 caractères |
| Votes par points | 3 par personne et par tableau |
| Votes et minuteurs en même temps | 20 et 20 |
| Notes | 10 000 caractères par table |
| Message | 500 caractères |

**Débit par connexion** : 30 positions, 80 modifications de tableau, 20 autres événements par seconde. Un message toutes les 400 ms. Au-delà, le serveur répond `too_fast`.

**Par adresse IP** : 20 essais par minute, créations et codes d'invitation confondus. Et 100 scènes nouvelles par minute sur `/api/scene` : une scène déjà calculée ne compte pas, et l'iframe non plus, elle se calcule dans le navigateur.

**Images** : le type est lu dans les octets, jamais dans ce que dit le navigateur. PNG, JPEG, WebP et GIF seulement. Elles sont servies sous un nom impossible à deviner, avec une politique qui interdit d'exécuter quoi que ce soit.

Un message mal formé ne peut pas faire tomber le serveur : chaque gestionnaire est isolé, et chaque contenu est nettoyé avant d'être gardé.

## 13. Sécurité et vie privée

**Ce que le serveur voit** : prénoms, positions, tableaux, notes, messages, présence. **Ce qu'il ne voit pas** : la voix, la caméra et l'écran, chiffrés entre navigateurs. Avec un relais TURN, ces flux passent par le relais, toujours chiffrés.

**Aucun suivi**, aucune publicité, aucun compte. Les polices et Three.js sont servis par le site. Seul appel extérieur par défaut : les serveurs STUN publics de Google, qui voient l'adresse IP. `STUN_URLS` permet d'en choisir d'autres.

**À savoir avant de confier du sensible à une salle :**

- L'adresse d'une salle suffit pour entrer, sauf mot de passe ou verrou. Elle contient dix caractères au hasard, on ne la devine pas. Mais on peut la transférer.
- **Le mot de passe d'une salle est écrit en clair** dans son fichier, comme les notes et les messages. Protégez l'accès au serveur, et n'y mettez pas un mot de passe utilisé ailleurs.
- L'exclusion de dix minutes repose sur le navigateur. Une fenêtre privée la contourne. Pour être tranquille, verrouillez aussi l'entrée.
- La confidentialité d'une salle fermée repose sur les navigateurs des participants. Un participant n'y entend rien depuis l'extérieur avec l'application normale.
- En WebRTC, les participants d'une même conversation peuvent connaître leurs adresses IP respectives.

**À changer en ligne, sans exception** : `INSUFFLE_CREATE_CODE` et `INSUFFLE_ADMIN_KEY`. Leurs valeurs par défaut sont publiques. En production, le serveur le rappelle au démarrage.

## 14. Mettre en ligne

Il faut Node.js 18 ou plus, les WebSockets, **HTTPS** (sans lui, ni micro ni caméra) et un disque qui survit aux mises à jour.

### Variables

| Variable | Défaut | Rôle |
| --- | --- | --- |
| `PORT` | `3000` | Port d'écoute |
| `PUBLIC_URL` | déduit de la requête | Adresse du site, pour les aperçus de lien |
| `CLIENT_ORIGIN` | toutes | Domaines autorisés, séparés par des virgules |
| `EMBED_ORIGINS` | `https://la-facilitation.fr` | Sites qui peuvent afficher une salle, séparés par des virgules. Vide : aucun |
| `DATA_DIR` | `data/rooms` | Le dossier **exact** des fichiers de salle |
| `INSUFFLE_CREATE_CODE` | `insuffle` | Code pour ouvrir une salle. **À changer** |
| `INSUFFLE_ADMIN_KEY` | `insuffle-read` | Clé de la page de suivi. **À changer** |
| `STUN_URLS` | serveurs de Google | Serveurs STUN |
| `TURN_URLS` | `data/relais.json` | Relais TURN |
| `TURN_SECRET` | | Secret du relais, identifiants de 12 h |
| `TURN_USERNAME`, `TURN_CREDENTIAL` | | Ou identifiants fixes |
| `NODE_ENV` | | `production` active les avertissements, `development` recharge les pages |
| `PERSIST` | | `off` coupe la sauvegarde |

### Devant le serveur

Avec Caddy, une ligne suffit : HTTPS et WebSockets sont inclus.

```text
votre-site.fr {
  reverse_proxy localhost:3000
}
```

Avec nginx, pensez aux WebSockets :

```nginx
location / {
  proxy_pass http://localhost:3000;
  proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $remote_addr;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_read_timeout 3600s;
}
```

### Afficher une salle dans un autre site

```html
<iframe src="https://votre-site/r/IDENTIFIANT#nom=Marie%20Dupont" title="La salle"
  allow="microphone; camera; display-capture; fullscreen; autoplay; clipboard-write"
  style="width:100%;height:80vh;border:0"></iframe>
```

Le site doit être dans `EMBED_ORIGINS`. Sans `allow`, ni micro ni caméra. `#nom=` préremplit le prénom et n'est jamais envoyé au serveur. « Quitter » reste dans le cadre et propose de revenir.

### Mettre à jour

Sur le serveur, dans le dossier de l'application :

```bash
bash scripts/mise-en-ligne.sh nom-de-la-branche
```

Le script trouve le site qui tourne (pm2 ou systemd), sauvegarde les salles, installe la version, redémarre et interroge `/health`. Si la nouvelle version ne répond pas, il remet l'ancienne. Tant que les contrôles du début ne sont pas passés, il ne touche à rien.

Depuis un ordinateur qui a l'accès SSH, sans rien installer :

```bash
B=nom-de-la-branche
ssh -t COMPTE@SERVEUR "bash -c \"\$(curl -fsSL https://raw.githubusercontent.com/ylureault/isometric/$B/scripts/mise-en-ligne.sh)\" maj $B"
```

Vérifiez ensuite que `/health` affiche la bonne `version`. Les personnes en salle sont coupées quelques secondes, puis reviennent seules, mais avec l'ancienne page. Il faut qu'elles rechargent. Les minuteurs et les votes en cours sont perdus. Mettez donc à jour hors séance.

**Pas de problème de cache** : les fichiers sont servis sous `/v/<empreinte>/`. L'empreinte change dès qu'un fichier du client change. Personne ne se retrouve avec un mélange d'ancien et de nouveau.

**Un seul processus.** L'état des salles est en mémoire. N'utilisez pas le mode cluster de pm2 et ne lancez pas deux instances sur le même dossier.

## 15. Surveiller

- **`/health`** : à brancher sur un outil de surveillance.
- **`/insuffle-read`** : les salles en mémoire, leurs participants, et un bouton pour en fermer une. Demande `INSUFFLE_ADMIN_KEY`.

> **Attention.** Le bouton « Fermer » de cette page **efface la salle pour de bon**, tableaux et notes compris. Ce n'est pas la même chose que « Fermer la salle » depuis l'intérieur, qui garde tout.

- **Journaux** : le serveur écrit peu. `[temps réel]` signale une erreur dans un événement, `[sécurité]` un réglage par défaut, `[arrêt]` une sauvegarde incomplète.

## 16. Tester

```bash
npm test                          # 178 tests : règles d'espace, salles, séance, scènes, serveur
npm run test:e2e                  # 18 parcours réels dans Chromium
npm run test:e2e -- voix ecran    # seulement ceux-là
```

Les parcours lancent un serveur jetable et plusieurs navigateurs avec de faux micros. Le détail est dans [tests/e2e/README.md](../tests/e2e/README.md).

Pour regarder la voix de près, `rtc.js` expose `debug()` et `stats(id)` : état de chaque liaison, pistes envoyées, volume.

## 17. Modifier

```bash
npm install
npm run dev      # http://localhost:3000, redémarre à chaque changement du serveur
```

**Ajouter un meuble**

1. Déclarez-le dans `client/js/environments.js`, dans `furnitureTypes` : nom, catégorie, taille, et ses propriétés (`seats`, `isBoard`, `isZone`…).
2. Dessinez-le dans `client/app/world/furniture.js`.
3. Il apparaît dans le catalogue, avec sa vignette. Le serveur l'accepte aussitôt.

**Ajouter un plan** : une entrée dans `presets` ou `facilitationPresets` du même fichier, puis son nom dans `ENVIRONMENTS` de `shared/constants.js`. Les tests vérifient chaque plan de 10 à 40 mètres : rien d'encastré, tout est atteignable, terrasse et salles comprises. L'interface ne propose pas encore de choisir un plan : le lieu est toujours le même.

**Ajouter un événement** : la règle dans `room-manager.js`, l'écoute dans `realtime.js`, la réception dans `net.js`. Vérifiez le droit côté serveur, toujours.

**Ajouter un modèle de tableau** : une entrée dans `TEMPLATES`, dans `client/app/board-paint.js`.

**Changer une limite** : `shared/constants.js`.

Avant de proposer un changement : `npm test` au vert, et le parcours concerné. Les règles de contribution sont dans [CONTRIBUTING.md](../CONTRIBUTING.md), la suite prévue dans [ROADMAP.md](../ROADMAP.md).

## 18. Limites connues

- **Tout est direct entre navigateurs.** Chaque personne envoie sa voix, sa caméra et son écran à chacun de ceux qui la reçoivent. Au-delà d'une dizaine de personnes au même endroit avec la caméra, il faudrait un relais (SFU, comme LiveKit).
- **Une seule machine.** Pas de répartition entre plusieurs serveurs.
- **Pas de comptes.** Le droit de création est lié à un navigateur.
- **Un vote en cours** est perdu si le serveur redémarre. Les votes terminés sont gardés.
- **La configuration s'exporte, mais ne s'importe pas** depuis l'interface.
- **Notes de table** : le dernier qui écrit l'emporte. Pas de fusion de texte.
- **Après une coupure**, un partage d'écran à toute la salle reprend en partage de proximité. Il faut le relancer.

## 19. L'API de scènes

Une salle qui vit toute seule, à poser dans une page. **Lecture seule** : aucune clé, aucun compte, rien n'est créé ni gardé sur le serveur. L'adresse contient tout.

| Route | Rend |
| --- | --- |
| `GET /scene?…` | La scène, en HTML, pour une iframe |
| `GET /api/scene?…` | La même en JSON : `{ url, iframe, reglages, notes, scene }`. Ouverte à tous les sites (CORS), gardée une heure en cache. |
| `GET /api/scene/options` | Tous les réglages, leurs valeurs, leurs défauts, et les meubles |
| `GET /scene/composer` | La page pour régler, voir et copier |

```bash
curl 'https://votre-site/api/scene?personnes=15&activite=collaborer:10,pause:5&lumiere=nuit'
```

**Comment ça marche**

- `shared/scene.js` lit les réglages (`read`), écarte ce qu'il ne comprend pas en le disant dans `notes`, et compose la scène (`compose`) : le lieu, les postes, qui fait quoi et où. Le hasard vient de `graine` : même adresse, même scène, sur le serveur comme dans le navigateur.
- `client/app/scene/life.js` fait vivre les personnages : marcher par les chemins de `space.js`, écrire au tableau, se rendre visite, changer de camp. `camera.js` cadre quelle que soit la forme de l'iframe.
- C'est le moteur de la salle (`client/app/world`), sans réseau, sans micro, sans stockage.

**`OPTIONS`, dans `shared/scene.js`, est la seule liste de réglages.** L'API, la page composer et son tableau en sortent. Ajouter un réglage, c'est ajouter une entrée, puis s'en servir dans `compose` ou dans `client/app/scene`.

**Intégration** : `/scene` s'affiche chez tout le monde (`frame-ancestors *`). Une salle ne s'affiche que chez les sites de `EMBED_ORIGINS`. Toutes les autres pages gardent `X-Frame-Options: SAMEORIGIN`. Si un nginx ajoute cet en-tête de son côté, il faut l'en dispenser pour `/scene`.

**Messages** : la scène envoie à la page qui la porte `{ type: 'insuffle:scene', etat: 'prete' }` à la première image, ou `etat: 'image'` si la 3D manque.

**Sobriété** : pause hors de l'écran, image fixe si l'appareil demande moins d'animations, qualité adaptée à la machine.
