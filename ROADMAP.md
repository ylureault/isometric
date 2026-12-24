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

## Version 3.2 : tenir une séance de bout en bout

- Lien d'animation, votes et débats gardés, décisions notées.
- Déroulé préparé, consigne affichée, groupes composés à la main, débat mouvant.
- Images et PDF sur les tableaux, plusieurs éléments à la fois.
- Voix placées à gauche ou à droite.
- Compte rendu en PDF ou en Word.
- API de scènes : une salle animée sur n'importe quel site, par simple adresse.
- Téléphone : écran allumé, retour après un appel, sortie des navigateurs d'applications, barre entière.

## Ensuite

1. **Relais audio et vidéo (SFU).** Aujourd'hui, tout passe directement entre les navigateurs. Au-delà d'une dizaine de personnes qui s'écoutent au même endroit, un relais comme LiveKit soulagerait les connexions.
2. **Relais TURN en production**, pour la 4G, la 5G et les entreprises : le script est prêt (`scripts/relais-voix.sh`), à lancer sur le serveur. Ensuite, le même relais en TLS sur le port 443, pour les réseaux les plus fermés.
3. **Modèles de salle** : enregistrer son aménagement et le réutiliser.

## Règles de travail

- Un changement visuel se vérifie avec une capture avant et après, de jour et de nuit.
- Un parcours à plusieurs se teste avec plusieurs contextes navigateur (`npm run test:e2e`).
- Fermer quelque chose ramène toujours à la vue d'avant.
