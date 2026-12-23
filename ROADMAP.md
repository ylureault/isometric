# Feuille de route

> L'esprit : un lieu où l'on se déplace, se regroupe et se parle comme en vrai.
> Chaque ajout doit servir cette sensation. Mieux vaut une chose finie que trois à moitié.

## Version 3 : la salle en vraie 3D

- Monde en 3D (Three.js) : caméra libre, ombres, matières, cinq ambiances.
- Un lieu commun : grande pièce, trois salles de réunion, terrasse, reliées par des portes.
- Voix de proximité refaite : cercles de parole, tables, salles vitrées, estrade, portée réglable.
- Écran partagé affiché dans la salle, tableaux et post-it à plusieurs, notes de table.
- Animation : groupes, minuteur, votes, tirage, annonce à toute la salle, jeu.
- Aménagement à la souris, annulation, portails, espaces dessinés.
- Page d'accueil avec une salle jouable.

## Ensuite

1. **Relais audio et vidéo (SFU).** Aujourd'hui, tout passe directement entre les navigateurs. Au-delà d'une dizaine de personnes qui s'écoutent au même endroit, un relais comme LiveKit soulagerait les connexions.
2. **Relais TURN en production** pour les réseaux d'entreprise fermés. Le serveur sait déjà le déclarer (`TURN_URLS`, `TURN_SECRET`).
3. **Compte rendu d'atelier** : exporter en un document les tableaux, les notes et les votes.
4. **Modèles de salle** : enregistrer son aménagement et le réutiliser.

## Règles de travail

- Un changement visuel se vérifie avec une capture avant et après, de jour et de nuit.
- Un parcours à plusieurs se teste avec plusieurs contextes navigateur (`npm run test:e2e`).
- Fermer quelque chose ramène toujours à la vue d'avant.
