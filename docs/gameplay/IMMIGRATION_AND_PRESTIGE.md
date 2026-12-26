# Immigration, explorateur et prestige

Décidé et construit le 2026-12-26. Ce document explique la règle et ses raisons ; les chiffres vivent dans `src/shared/population/ImmigrationCatalog.js` et `HouseMovesCatalog.js`. Ce sont de premières valeurs, à
régler en jouant.

## En une phrase

**Personne ne vient dans une ville dont il n'a pas entendu parler** : d'abord un explorateur va le dire, puis le prestige de la ville s'en charge, et de plus en plus vite.

## Pourquoi

- Avant, une maison appelait un groupe d'elle-même dès qu'elle avait de la place. Le joueur ne savait ni qui venait, ni pourquoi, et n'y pouvait rien.
- Une maison vide montrait encore les comptes et le loyer de ceux qui l'avaient quittée, ou de ceux qui n'étaient pas arrivés.

## L'explorateur

- C'est un **poste des fondateurs** (`FounderPostCatalog.js`, un seul au départ) et une **activité libre** des citoyens sans emploi, dans chaque catégorie sociale (`FreeActivityCatalog.js`, aucun tant que le joueur
  n'en demande pas).
- Il part si trois conditions sont réunies, dans cet ordre : une maison a une place à proposer que personne d'autre ne cherche à remplir, sa maison a **6 repas** de provisions, et le Trésor peut lui payer
  **10 €**. Sinon sa maison dit ce qui manque (`expeditionWait`). Les cueilleurs de sa maison ramassent de quoi remplir son sac.
- Il atteint une ville de la région en **3 jours**, y convainc un groupe qui **réserve** une maison, et rentre au bout de **6 jours**. Le groupe arrive 3 jours après avoir réservé.
- Pendant le voyage il ne mange pas chez lui, ne tient aucun poste, et sa maison n'est pas comptée sans emploi. Un seul voyage à la fois par maison.
- La paie va à son foyer, sans impôt ni cotisation. Elle est écrite au départ : une ligne de l'État (`exploration_pay`), une ligne du foyer (`household_exploration_pay`).

## Le prestige

C'est un niveau de 0 à 6, **toujours déduit** de ce que la ville est aujourd'hui (`PrestigePolicy.js`), jamais enregistré. **Tout peut baisser.**

| Niveau | Nom | Renommée | Atouts | Un groupe tous les | Groupes en attente |
|---|---|---|---|---|---|
| 0 | Inconnue | – | – | jamais | 0 |
| 1 | On en parle | 30 | – | 10 jours | 0 |
| 2 | Connue | 70 | – | 6 jours | 0 |
| 3 | Réputée | 130 | – | 4 jours | 0 |
| 4 | Attirante | 220 | 50 % | 3 jours | 3 |
| 5 | Recherchée | 350 | 65 % | 2 jours | 6 |
| 6 | Convoitée | 550 | 80 % | 1 jour | 10 |

- **Renommée** = les habitants, plus 12 par partenaire commercial dont la relation est active.
- **Atouts** = la moyenne de quatre parts : alimentation, santé, emploi, confort des maisons. Elles sont lues sur les colons, pas sur les fondateurs.
- Jusqu'au niveau 3, il suffit d'être connu. À partir du niveau 4, la ville attire pour ce qu'elle offre, et cela crée une **demande de logement**.

## Les demandeurs de logement

- Quand toutes les maisons sont prises, les groupes attendent, **par catégorie sociale**. Une maison qui se construit est alors remplie **le jour même**.
- La liste est gardée sur la maison des fondateurs (`applicants`). Le groupe suivant rejoint la file la plus courte.
- Une ville qui perd du prestige perd les derniers de la file la plus longue.

## Une maison vide ne garde rien

- **Ceux qui partent emportent leur argent** (`SettleEmigration.js`) : leur part du compte courant et de l'épargne, tout quand la maison se vide. La banque rend d'abord l'épargne (`withdrawal`, `withdrawal_paid`), puis
  l'argent quitte la ville (`emigration_transfer`, compte 467). La banque centrale le convertit à la clôture du mois, contre ses réserves de change, comme tout argent qui part à l'étranger.
- Il reste **les murs et le capital de l'entreprise** de la maison.
- **Le premier loyer est celui du premier mois entier** : `livedInSince` dit depuis quel jour un foyer habite la maison. Un foyer arrivé en cours de mois ne doit rien pour ce mois.
- Cet argent n'est ni un revenu ni une dépense du foyer : l'épargne du mois l'ignore.

## Ce que le joueur voit

- Sur la maison : qui a réservé, d'où il vient et quand il arrive ; l'explorateur absent, sa destination et son retour ; ce qui retient celui qui est prêt.
- Un message quand une place est réservée, une dépêche quand il faut un explorateur, quand un groupe part et quand le prestige change.
- Le rapport du conseiller principal montre le prestige, les atouts et ceux qui attendent.
- Sur la carte, l'explorateur s'en va avec ses provisions et revient.

## Le serveur

`anoria-rs/anoria-core/src/immigration.rs` suit les mêmes règles, et trois scénarios comparent les deux côtés : `tests/parity/town.test.js` (arrivées, prestige, files d'attente, voyages), `founders.test.js` (repas
et provisions), `ledger.test.js` (paie, argent emporté, premier loyer).

## Limites connues

- Les **parts de société** (261) d'un foyer qui se vide restent attachées à la maison : les vendre demande un acheteur, ou un rachat par la ville.
- Un explorateur convainc toujours quelqu'un s'il reste une place : ni la distance ni la ville visitée ne comptent encore.
