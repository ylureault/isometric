# Parcours réels

De vrais navigateurs, un vrai serveur jetable par scénario, de faux micros et de faux écrans.

```bash
npm i --no-save playwright && npx playwright install chromium
npm run test:e2e                 # tout, deux scénarios à la fois
npm run test:e2e -- voix monde   # au choix
SHOTS=/tmp/captures npm run test:e2e -- tableaux   # avec captures d'écran
```

| Scénario | Ce qu'il vérifie |
| --- | --- |
| `accueil` | la salle jouable, créer, rejoindre par code, retrouver ses salles, page sans 3D |
| `lieu` | grande pièce, terrasse, salles de réunion : portes, voix, mini-carte, meubles |
| `voix` | qui entend qui : distance, table, salle vitrée, estrade, micros coupés |
| `monde` | marcher, s'asseoir, monter sur l'estrade, caméra, vue de dessus |
| `tableaux` | écrire à plusieurs, voter, annuler, ne rien perdre |
| `ecran` | partager son écran à la bonne audience, le voir en grand |
| `animation` | groupes, minuteur, vote, tirage, jeu, réglages de la salle |
| `amenager` | glisser, déplacer, tourner, annuler, relier les portails |
| `retours` | revenir, coupure réseau, second onglet, salle fermée, téléphone |

Chaque personne a son propre contexte navigateur : dans un seul, tout le monde partagerait la même session.
Un scénario échoue aussi si une erreur apparaît dans la console d'un navigateur ou du serveur.
