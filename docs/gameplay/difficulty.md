# Niveaux de difficulté

Choisi sur la fiche de la mission, écrit dans la partie à sa création. Les valeurs vivent dans `src/contexts/accounting/domain/catalogs/DifficultyPresetCatalog.js` ;
ce document dit pourquoi elles sont là.

## Trésorerie de départ (2026-12-22)

Mesuré sur une partie jouée (« alegria », réglages ordinaires, aide au fonds de roulement à 20 %) :

| Poste | Montant |
|---|---|
| Constructions (mairie, maisons, routes, 8 champs de blé, grenier, marché, entrepôt commercial, école, 2 cabinets, citerne) | 830 € |
| Capital versé aux entreprises au premier mois | 2 940 € |
| Dont entrepôt commercial / grenier / marché / 8 champs | 1 049 / 732 / 432 / 512 € |

Soit environ 3 800 € pour un quartier complet, et 2 200 € pour le strict nécessaire (maisons, champs, grenier, marché, citerne). Les 2 000 € d'alors ne suffisaient pas.
En marche, un mois ordinaire rapportait environ 100 € pour 75 à 120 € de dépenses, et l'impôt par habitant ne tombe qu'en novembre.

| Niveau | Départ | Ce que ça permet |
|---|---|---|
| Facile | 6 000 € | le quartier complet, avec une large réserve, sans emprunt |
| Moyen | 4 500 € | le quartier complet, avec une réserve mince |
| Difficile | 3 000 € | le strict nécessaire si l'aide aux entreprises est ramenée à 20 % ; le reste par emprunt |
| Extrême | 2 000 € | le strict nécessaire seulement avec l'aide ramenée près de 0 % ; sinon emprunt |

La part du fonds de roulement pèse le plus : à 60 % (Difficile tel que livré) le grenier et le marché demandent environ 3 200 € à eux seuls, à 100 % (Extrême) environ 5 300 €.
C'est le réglage à aller corriger avant la fin du premier mois.

Chiffres non éprouvés en jeu à ces niveaux.

## Durées des prêts

Les durées sont en mois (`LoanDurationCatalog`), les mêmes pour tous les prêteurs : **trésorerie** (1, 3, 6 mois) pour renflouer et rembourser vite, **investissement**
(1, 2, 3, 5 ans) pour étaler une grosse dépense. Une échéance tombe chaque jour, au centime.

Comme dans une vraie banque :

- **Échéance constante**, intérêts sur le capital restant dû ; la dernière paie ce qui reste du capital.
- **Un impayé reste dû**, même après la fin de la durée. Ce que le Trésor a va à la dette la plus ancienne d'abord, les intérêts avant le capital (Code civil, art. 1343-1).
- **Intérêts de retard** : 3 points de plus par an sur ce qui est en retard (`LOAN_LATE_SURCHARGE_RATE`), stipulés au contrat.
- **En comptabilité**, l'intérêt échu non payé est une charge et une dette (66111 / 1688), comptée dans la dette publique ; le capital reste au compte d'emprunt (1641). La banque ne compte que ce qu'elle encaisse.

Pas encore fait : un prêteur réel refuserait un nouveau prêt à une ville en retard de paiement.
