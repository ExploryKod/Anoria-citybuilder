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
- Il part si trois conditions sont réunies, dans cet ordre : une maison a une place à proposer que personne d'autre ne cherche à remplir, sa maison a **2 repas** de provisions, et le Trésor peut lui payer
  **10 €**. Sinon sa maison dit ce qui manque (`expeditionWait`). Les cueilleurs de sa maison ramassent de quoi remplir son sac.
- **Un groupe = 2 repas = 2 jours.** Il va dans une ville, y convainc un groupe qui **réserve** une maison, puis passe à la ville suivante ou rentre. Avec 2 repas il cherche un groupe, avec 4 deux,
  avec 6 trois (le maximum), et jamais plus que les places libres. Le groupe arrive 3 jours après avoir réservé.
- Il part dès 2 repas, quoi qu'il reste. Il n'en prend 4 ou 6 que si chacun de ceux qui restent garde encore un repas. Pourquoi : à 6 repas obligatoires, un seul départ affamait les autres fondateurs.
- Son salaire est le même quel que soit le nombre de groupes : un long voyage coûte moins cher au Trésor.
- Pendant le voyage il ne mange pas chez lui, ne tient aucun poste, et sa maison n'est pas comptée sans emploi. Un seul voyage à la fois par maison.
- La paie va à son foyer, sans impôt ni cotisation. Elle est écrite au départ : une ligne de l'État (`exploration_pay`), une ligne du foyer (`household_exploration_pay`).

## Le prestige

C'est un niveau de 0 à 6, **toujours déduit** de ce que la ville est aujourd'hui (`PrestigePolicy.js`), jamais enregistré. **Tout peut baisser.**

Un niveau est un **palier** : un seuil chiffré par facteur (`asks`), et il faut les atteindre **tous**, ceux des paliers précédents compris.

| Niveau | Nom | Habitants | Villes | Alimentation | Santé | Emploi | Confort | Vraies maisons | Un groupe tous les | Groupes en attente |
|---|---|---|---|---|---|---|---|---|---|---|
| 0 | Inconnue | – | – | – | – | – | – | – | jamais | 0 |
| 1 | On en parle | 24 | – | 50 % | – | – | – | – | 10 jours | 0 |
| 2 | Connue | 48 | – | 60 % | 50 % | 30 % | – | 20 % | 6 jours | 0 |
| 3 | Réputée | 90 | 1 | 70 % | 55 % | 45 % | – | 35 % | 4 jours | 0 |
| 4 | Attirante | 150 | 2 | 75 % | 60 % | 60 % | 25 % | 50 % | 3 jours | 3 |
| 5 | Recherchée | 240 | 3 | 85 % | 65 % | 75 % | 40 % | 65 % | 2 jours | 6 |
| 6 | Convoitée | 360 | 4 | 95 % | 75 % | 85 % | 60 % | 80 % | 1 jour | 10 |

- **Pourquoi des paliers et non une somme** : une première version additionnait les habitants et 12 par ville partenaire. Le prestige se lisait comme un nombre d'habitants, et le nombre rattrapait tout le reste.
- Les six fondateurs seuls restent au niveau 0 : les premiers groupes viennent de l'explorateur.
- **Villes** : celles avec qui l'on a **vraiment échangé** depuis moins d'un an (`lastTradedTurn` de la relation, `isTradingWith`). Une relation ouverte ne compte pas : le jeu les ouvre toutes le premier jour.
- Alimentation, santé, emploi et confort sont lus sur les colons, pas sur les fondateurs.
- **Vraies maisons** : la part des colons qui ne vivent pas sous une tente ([TENTS_AND_HOUSES.md](TENTS_AND_HOUSES.md)).
- À partir du niveau 4, la ville crée une **demande de logement**, et quelques groupes arrivent **riches**, là où une maison peut vite atteindre le niveau 3.

## Les trois niveaux du HUD

Prestige, **économie** et **santé** sont affichés en permanence en haut de l'écran (`cityLevelsHud.js`), chacun de 0 à 6. Au survol, ou d'un appui (qui le garde ouvert), un panneau montre tous
les facteurs : ce que demande le niveau suivant, puis ceux qui ne comptent que plus haut. L'économie et la santé suivent la même
règle de paliers (`LevelPolicy.js`, seuils dans `CityLevelCatalog.js`) et ne font qu'informer : elles ne changent rien au jeu. Rien n'est enregistré, les niveaux sont relus chaque jour.

- **Économie** : le nombre de travailleurs, la part des habitants qui ont un emploi, puis dès le niveau 3 la production par habitant. Celle-ci n'est connue qu'après six mois de comptes.
- **Santé** : la santé physique, la santé mentale et la part des habitants qui ne sont pas malades. Sans colon elle n'est pas mesurée, et le HUD montre une icône à la place du chiffre.

## Les demandeurs de logement

- Quand toutes les maisons sont prises, les groupes attendent, **par catégorie sociale**. Une maison qui se construit est alors remplie **le jour même**.
- La liste est gardée sur la maison des fondateurs (`applicants`). Le groupe suivant rejoint la file la plus courte.
- Une ville qui perd du prestige perd les derniers de la file la plus longue.

## Une maison vide ne garde rien

- **Ceux qui partent emportent leur argent** (`SettleEmigration.js`) : leur part du compte courant et de l'épargne, tout quand la maison se vide. La banque rend d'abord l'épargne (`withdrawal`, `withdrawal_paid`), puis
  l'argent quitte la ville (`emigration_transfer`, compte 467). La banque centrale le convertit à la clôture du mois, contre ses réserves de change, comme tout argent qui part à l'étranger.
- Elle dit **pourquoi ses derniers habitants sont partis** : toutes les difficultés du foyer ce jour-là (`movedOut.causes`), pas seulement celle qui a déclenché le départ. Sur sa fiche, et au survol de son icône.
- Il reste **les murs et le capital de l'entreprise** de la maison.
- **Le premier loyer est celui du premier mois entier** : `livedInSince` dit depuis quel jour un foyer habite la maison. Un foyer arrivé en cours de mois ne doit rien pour ce mois.
- Cet argent n'est ni un revenu ni une dépense du foyer : l'épargne du mois l'ignore.

## Le deuil

Une maison qui perd un habitant (maladie, suicide, accident au travail) est en deuil `MOURNING_DAYS` jours, comptés depuis son dernier décès : aucun groupe ne la réserve ni ne s'y installe, et une réservation
déjà faite est perdue, comme pour une maison en détresse. La ligne garde le dernier jour de décès (`lastDeaths`), le deuil en est déduit (`MourningPolicy`, `immigration.rs`). Une maison dont personne n'a
survécu n'a personne pour porter le deuil : elle reprend un groupe. La maison des fondateurs n'est pas concernée, puisque personne ne s'y installe.
Sur la carte, une pierre tombale est affichée au-dessus d'une maison en deuil (filtre « Alertes ») ; la survoler dit combien de jours il reste.

## Ce que le joueur voit

- Sur la maison : qui a réservé, d'où il vient et quand il arrive ; l'explorateur absent, sa destination et son retour ; ce qui retient celui qui est prêt. En bas du panneau du prestige, tous les explorateurs, maison par maison.
- Le bouton **Historique** sur l'accueil de la maison : qui est arrivé, qui est parti, à quelle date et pourquoi. Il est tenu dans le navigateur (table `houseMoves`, écrite par `composition/houseMoves.js` après chaque jour,
  qu'il soit calculé par le JS ou par le serveur). Les décès y sont aussi, avec leur cause (maladie, suicide, accident). La fiche d'accueil d'une maison vide ne montre que le dernier départ.
- Un message quand une place est réservée, une dépêche quand il faut un explorateur, quand un groupe part et quand le prestige change.
- Le panneau Prestige du HUD montre ses facteurs, qui va arriver et qui attend une maison. Le rapport du conseiller principal n'en parle pas : ce sont deux fonctions séparées. Il dit seulement, au thème du
  logement, quand des places restent libres faute d'explorateur.
- Sur la carte, l'explorateur s'en va avec ses provisions et revient.

## Le serveur

`anoria-rs/anoria-core/src/immigration.rs` suit les mêmes règles, et trois scénarios comparent les deux côtés : `tests/parity/town.test.js` (arrivées, prestige, files d'attente, voyages), `founders.test.js` (repas
et provisions), `ledger.test.js` (paie, argent emporté, premier loyer).

## Limites connues

- Les **parts de société** (261) d'un foyer qui se vide restent attachées à la maison : les vendre demande un acheteur, ou un rachat par la ville.
- Un explorateur convainc toujours quelqu'un s'il reste une place : ni la distance ni la ville visitée ne comptent encore.
