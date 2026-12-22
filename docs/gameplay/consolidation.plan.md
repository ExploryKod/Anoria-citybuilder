# Plan : consolider l'acquis

Décidé le 2026-12-23 : avant de créer du nouveau, on consolide ce qui existe. Source : les notes de jeu (`Notes_perso_gameplay_v1`). Les points sont classés du plus rapide au plus long.
Règle pour tous : mobile d'abord, mots du joueur tirés du catalogue, aucune figure recalculée une seconde fois.

## Lot 1 : rapide (texte et style)

Où on en est (2026-12-23) : les points 1 à 4 sont codés, **pas encore vus dans le navigateur** ; le point 5 attend des captures des écrans serrés.

| # | Point | Ce qu'on fait | Où |
|---|---|---|---|
| 1 | « Le Trésor est vide, à lire dans les archives » | le message dit ce qui reste impayé, et un clic ouvre la dépêche | `NewsEventModal.js`, `ToastNotifier.js`, `NewsDraftCatalog.js` |
| 2 | Les fermes « risquent de s'effondrer » | des mots d'usure par type de bâtiment, déclarés au catalogue (la règle d'usure ne change pas) | `solidityFormat.js`, `problemsInfoFormat.js`, `StatusIconTooltip.js`, `HelpCatalog.js`, toasts de `game.js` |
| 3 | « Serveur actif » et son commentaire mal placés | intégrés au HUD, avec le même style que le reste | `serverMode.js`, `server-mode.css`, `server-indicator.css` |
| 4 | Grand livre : déroulants de navigateur | un style à nous pour les plis de compte et les listes de choix, aligné à gauche | `accountLedgerView.js`, `JournalPanel.js`, CSS |
| 5 | Marges et espacements sous les textes | une passe écran par écran, avec des espacements communs | CSS ; des captures des écrans fautifs aident |

## Lot 2 : moyen (un composant à revoir)

| # | Point | Ce qu'on fait |
|---|---|---|
| 6 | Menu de droite compliqué, flèche au milieu | la flèche reste en place et la colonne s'ouvre vers le bas (codé le 2026-12-23, pas vu à l'écran). Légende, tutoriel, historique et objectifs regroupés sous un bouton « Aide » (même état) |
| 7 | Budget au survol (codé le 2026-12-23, pas vu à l'écran) | une pastille de couleur à côté des fonds (verts en hausse, oranges en baisse, rouge clignotant en danger ; règles dans `BudgetPulsePolicy.js`) et un résumé par thème sur les 12 derniers mois. La prévision de l'année, comme Nova Roma, est laissée de côté (décidé le 2026-12-23) |

## Lot 3 : long (refonte d'écrans)

| # | Point | Ce qu'on fait |
|---|---|---|
| 8 | Stock d'un entrepôt en cases | une grille d'emplacements (icône, quantité, maximum, bien), en lecture seule : le joueur voit tout, ne choisit rien |
| 9 | Stock d'un marché | la même grille, avec des pastilles pour filtrer par type de commerce |
| 10 | Fiches de bâtiment fatigantes | un premier onglet **Résumé** (problèmes d'abord), puis des icônes avec chiffres à la place des listes |

L'ordre compte : la grille (8) sert au marché (9), et les deux au résumé (10).

## En parallèle : la trésorerie à sec

Ce n'est pas rapide, mais c'est ce qui empêche de jouer. Suivre l'argent d'une partie mois par mois, séparer les défauts des mauvais réglages, puis corriger.

## Après la consolidation (du nouveau)

- Contraintes de terrain : fertilité, gisements, eau, montagne ; emplacements plus ou moins attirants.
- Bonheur, avec son résumé simple, et son effet sur l'immigration.

## Le cap donné au jeu

Le joueur est un maire, avec peu de leviers directs : ce sont les effets indirects de sa politique qui comptent (plus proche de SimCity). Il voit tout, mais ne règle pas le détail.
