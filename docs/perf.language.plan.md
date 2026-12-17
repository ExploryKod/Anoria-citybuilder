# Plan : la performance par un serveur de simulation en Rust

Statut : **P0 faite, P1 en cours, aucun code Rust** (mis à jour le 2026-12-17, soir). Quatre décisions de conception sont **tranchées** (2026-12-17, §10) : un noyau, deux hébergements ;
hors-ligne conservé ; catalogues écrits en JS et exportés en JSON ; virgule fixe. Les points marqués **À trancher** attendent une décision du joueur-concepteur, au moment de la phase
concernée. Rust est installé (`rustc` et `cargo` 1.100.1, cible `wasm32-unknown-unknown`, `clippy`, `rustfmt`, `rust-analyzer`) ; pour qu'un shell le voie : `source "$HOME/.cargo/env"`.

## À lire en premier : où l'on en est et ce qu'il reste à faire (2026-12-17, fin de session)

Cette section est écrite pour la session suivante, qui ne garde aucune mémoire de celle-ci. Lire aussi `CLAUDE.md` (règles du projet : jamais de commit sans demande explicite, pas de
repli silencieux, pas de `sed -i`, un seul plan par sujet) et la fin du §7 (inventaire des arrondis, règles de P1, hasard).

**Branche** : `perf/rust` (poussée sur `origin/perf/rust`, `develop` avance jusqu'au même commit `2f30fdae`). Les commits de la session sont : `perf(P1): one rounding rule for the centime`,
`refactor: make the scarcity and world-index fallbacks strict`, `docs(rust): read the game's randomness…`, `test(parity): the prefab runs a day headless`.

**Non commité à la fin de la session** (à vérifier avec `git status`, puis demander au joueur avant tout commit) :
- `src/contexts/gameplay/application/services/RandomEventsSimulationService.js` et `src/composition/createGameplayContext.js` : une catastrophe démolit la maison comme le joueur
  (liquidation, `bulldozeBuildingAtTile`) au lieu de retirer seulement sa ligne ; une maison non démolissable n'est pas détruite. Défaut trouvé par le banc : une maison marchande
  détruite laissait des lots qui la nommaient, et le cycle commercial lançait « house … is not in the game » chaque mois. Test : `tests/contexts/gameplay/randomDisaster.regression.test.js`.
- `tests/helpers/prefabBench.js` et `tests/parity/prefabOneDay.test.js` : le banc de référence (voir ci-dessous).
- Commits proposés : un `fix(gameplay): a disaster demolishes the house as the player does` (code + test), puis un `test(parity): the reference bench` (banc). **La suite complète n'a pas été
  relancée depuis la correction de la catastrophe** : la lancer avant de commiter (`node --experimental-vm-modules node_modules/jest/bin/jest.js`, environ 15 s ; 326 suites, 2 114 tests avant ce changement).

**Le banc de référence** (`tests/helpers/prefabBench.js`, `tests/parity/prefabOneDay.test.js`) joue le prefab `anoria-tour-107` jour par jour avec la vraie simulation, sans écran, comme le
démarrage du jeu (`GameSessionBootstrap`) : calendrier, hameaux, droits de douane, politique monétaire de la fédération, taux fiscaux, priorités d'emploi, puis par jour l'horloge
(`useGameTurnForTests` et `writeGameClock`), `runtime.runSimulation`, `processGameTurnBudget`. Il enregistre le journal écrit (date, type, clés, jambes en centimes ; les `transactionId`
qui sont des UUID deviennent `link#n`) et la **bande** de tous les tirages de `Math.random`. Il s'arrête le jour même où le jeu journalise une erreur (le jeu les attrape et continue : une
référence jouée à travers une erreur ne vaut rien) et dit le jour. Environ 25 s par jour (donc 100 jours ≈ 40 minutes) ; le prefab a 5 jours par mois.
- Référence (à lancer **depuis la racine du dépôt**, en **arrière-plan**, un seul passage à la fois, avec la sortie dans un fichier) :
  `BENCH_DAYS=100 BENCH_OUT=$PWD/tests/parity/reference/anoria-tour-107-100d.json node --experimental-vm-modules node_modules/jest/bin/jest.js tests/parity > $TMPDIR/bench100.log 2>&1`
  Avec l'outil Bash : `run_in_background: true` (on est prévenu à la fin ; ne pas sonder le fichier de sortie). Le processus **s'arrête avec la session** : ne pas fermer la session avant
  la fin (≈ 40 minutes), ou le lancer dans un terminal du joueur. Pendant qu'il tourne, **ne modifier aucun fichier du dépôt** (le code lu par le banc changerait en cours de route). À la fin,
  lire `$TMPDIR/bench100.log` : une ligne `[bench] 100 days …` en cas de succès, sinon le jour et le message de l'arrêt (`[bench] day N (turn T) stopped: …`). Le fichier n'est écrit qu'au succès.
- Rejeu (autre processus, car les contextes sont des singletons) : `BENCH_REPLAY=<ce fichier> node --experimental-vm-modules node_modules/jest/bin/jest.js tests/parity`. Sur 3 jours (un
  fin de mois, 350 écritures, 1 693 tirages) le rejeu a donné **exactement** le même journal : le contrat « même bande, même journal » tient côté JS.
- **Le fichier de référence de 100 jours n'existe pas encore** (au moment d'écrire). Essais : horloge non réglée (banc) ; une catastrophe qui ne retirait que la ligne de la maison (corrigé,
  commit `fix(gameplay)`) ; puis le banc s'est arrêté **malgré cette correction** : une maison qui disparaît (catastrophe ou autre) laisse d'autres enregistrements qui la nomment encore
  (au tour 124 : `[finance] house … is not in the game` sur une maison marchande dont les lots restent dans l'entrepôt ; au tour 120 : `[deposit] building … has no catalog name` sur l'épargne
  d'une `House-Purple` détruite au tour 114, trouvée au règlement du mois). Le défaut est plus général que la catastrophe : **la liquidation d'une maison ne clôt pas ses dépôts à la banque ni
  les lots marchands qui la nomment**, donc une démolition par le joueur d'une maison qui a de l'épargne ou des lots y est exposée aussi (à vérifier, en jeu, avant de le dire au joueur).
  **Le banc joue désormais sans catastrophes aléatoires** (`startPrefabBench(id, { disasters: false })` par défaut, `setEventsEnabled(false)`), **mais cela n'a pas suffi** : un passage sans
  catastrophes a encore perdu la même maison marchande (`House-Blue` en (5, 13), id `9551cf7d…`) après le tour 117 et s'est arrêté au tour 119 ; un autre passage sans catastrophes, de 13 jours,
  n'a rien perdu. **La disparition est intermittente et sa cause n'est PAS établie.** Pistes, à vérifier dans cet ordre : l'effondrement par usure (`WearBuildings`, tirage aléatoire), la
  liquidation d'une société insolvable (`LiquidateInsolventCompanies`), la cascade qui détruit les distributeurs d'un entrepôt (`CascadeDestroyHubDistributors`). À l'arrêt, le banc écrit
  `Buildings gone: <type> (x, y) <id> after turn N [announced: …]` : les annonces du jeu qui nomment le bâtiment (`gameplay.companyLiquidated`, `gameplay.buildingCollapsed`…) disent pourquoi.
  Le fait que ce soit la même maison dans deux passages différents (le premier, avec catastrophes, la perdait aussi) laisse penser à une règle du jeu et non au hasard pur : ne pas conclure sans
  l'annonce. Une fois la cause connue, le traiter **avec le joueur** (tâche de jeu, hors Rust) : le liquidateur doit clore l'épargne d'une maison et retirer ses lots, avec un test de non-régression.
  **Tâche suivante, avant tout autre travail** : relancer `BENCH_DAYS=100 …` (≈ 40 minutes, en arrière-plan) et lire `Buildings gone` s'il s'arrête. Aucun fichier de référence n'existe encore.
- Avant de commiter le fichier de référence (plusieurs Mo), demander au joueur : le garder dans le dépôt, l'ignorer (`.gitignore`) ou le régénérer à la demande.

**Ordre des tâches de P1 qui restent** (chacune se termine par un test de parité ou une vérification, puis un commit si le joueur le demande) :
1. Relancer et terminer le banc de 100 jours, puis son rejeu ; décider du sort du fichier.
2. Écrire `pnpm catalog:export` (à créer) : exporte les catalogues JS en JSON versionné ; un test compare l'export au catalogue chargé ; une clé manquante lève une erreur nommée (§4).
3. Passer les montants en centimes entiers et les taux en dix-millièmes dans le JS de référence (§7, règles de P1) : une seule fonction `roundToCentime` existe déjà
   (`src/shared/money/roundToCentime.js`) mais il reste une trentaine d'arrondis en ligne (`createAccountingContext.js`, `createSupplyContext.js`, `purchasingPower.js`,
   `DexieSupplyTraceabilityRepository.js`, `DescribeResidentBasket.js`, `SellCityStake.js`) ; l'indice mondial et le facteur climatique sont écrits en entiers au millième dans les réglages
   et Rust les lit (pas de `exp`/`ln` côté Rust). Puis **régénérer la référence** (un centime peut bouger sans conséquence économique).
4. Seulement ensuite P2 : le noyau Rust de la comptabilité (`anoria-core`, workspace Cargo), parité contre la référence.

**Pièges déjà rencontrés** : les contextes sont des singletons de processus (un seul démarrage de jeu par processus de test) ; la comptabilité lit l'horloge en direct par
`getSessionGameTime` (réglée par `useGameTurnForTests` dans le banc) ; les contextes gardent le `Math.random` qu'on leur donne à la construction (la bande remplace `Math.random` **avant**
`bootGameContexts`) ; le bac à sable de la session n'écrit que dans `~/devweb` et `~/.cache` (un `cargo` qui télécharge des dépendances doit être lancé par le joueur avec `!`, ou avec
`CARGO_HOME` dans `~/.cache`) ; une commande `!` doit commencer le message par `!` sans espace avant.

**Ce que le joueur a demandé** : être fidèle au réel (le jeu enseigne l'économie), ne pas mesurer la production lui-même à ma place, n'avoir aucun repli silencieux, commiter seulement sur demande
explicite et un fichier à la fois par nom.
Plan jumeau : `perf.gameplay.plan.md` (éviter le travail inutile, sans changer le résultat). Celui-ci (faire le même travail plus vite, et au bon endroit) est
**la voie principale pour la suite** depuis la décision du 2026-12-17 : le jeu enseigne l'économie, il doit rester fidèle au réel, donc les leviers qui changent le
rythme ou les prix (cycle moins fréquent, règlement étalé, hameaux agrégés) sont écartés. Un moteur plus rapide ne change rien au jeu : la sonde de parité
(`tests/helpers/supplyCadenceProbe.js`) en est la garde, et le contrat de parité de ce plan (§7) la prolonge.

Sources : `plan/upgrade_perf_oct25.md` (mesures), `architecture/RUST_WASM_ET_MODES_DE_JEU.md` (analyse et décision du 2026-10-25),
`architecture/MULTIPLAYER_ARCHITECTURE.md` et `hosting/HOSTING_WEBSOCKET.md` (ancienne tentative de multijoueur, dossier `server/`).

## 1. Ce qu'un serveur Rust règle, et ce qu'il ne règle pas

### 1.1 Le constat qui commande tout le plan

Un jour de jeu coûte ~1,7 s sur le prefab `anoria-tour-107` et **double en une centaine de jours** (`upgrade_perf_oct25.md` §2 quater). Mais :

- **Le calcul pur est petit.** `DistributeCityWorkers` : 0,2 ms de calcul pour ~50 ms de lectures et d'écritures. Avant correctif, le cycle d'approvisionnement
  faisait ~700 opérations IndexedDB par jour.
- **L'I/O de la base domine** (aller-retours, transactions, relectures de tables entières), et la présentation (scène 750 à 1 000 ms, HUD ~255 ms) pèse plus
  que toute la simulation.

Conséquence : **réécrire le même programme en Rust, avec les mêmes allers-retours vers une base, ne gagnerait presque rien.** Le gain d'un serveur Rust vient
d'un changement de modèle, pas de langage :

| Ce qui change | Effet |
|---|---|
| L'état du hameau **vit en mémoire** dans le processus (tableaux denses, identifiants entiers) | disparition des aller-retours : le coût d'un jour devient du vrai calcul |
| La base ne sert qu'à **persister** (journal ajouté, instantanés mensuels), hors du chemin chaud | l'écriture est asynchrone et groupée |
| Le calcul tourne sur **plusieurs cœurs**, un travail par hameau | le coût de N hameaux se répartit |
| La simulation sort du fil du navigateur | la scène et le HUD ne se disputent plus le fil avec le tour |

### 1.2 Ce qu'il ne règle pas

- **La présentation** : `scene.update` et le HUD restent au client. Les réduire est le levier L5 de `perf.gameplay.plan.md`, valable avec ou sans serveur.
- **Un algorithme coûteux porté tel quel** : une relecture quadratique (déjà vue : `recordEconomyMovement`, 103,7 s → 11,4 s sur le banc après deux index) reste
  quadratique en Rust. Les correctifs algorithmiques d'abord, en JS, sont aussi la spécification de ce qu'on portera.

### 1.3 Ce plan rouvre une décision

`architecture/RUST_WASM_ET_MODES_DE_JEU.md` §10 bis (2026-10-25) a **écarté** le serveur autoritaire : un serveur qui simule toutes les parties coûterait « de l'ordre
de 200 €/mois (bare metal) », hors budget d'un projet de loisir ; décision : client autoritaire, VPS léger sans simulation.

Ce plan la **rouvre**, et il faut le dire sans détour. Deux nuances à vérifier avant de la refermer ou de la confirmer :

- L'estimation de l'époque supposait la simulation JS liée à IndexedDB. Un noyau Rust avec l'état en mémoire peut coûter nettement moins de CPU par hameau-jour ;
  **de combien, personne ne le sait** : il faut un banc (§9) avant de recalculer le coût.
- Le noyau peut aussi être compilé en **WebAssembly chez le joueur** (le « modèle C » de la note existante) : même code des deux côtés, le serveur devient un
  choix d'hébergement et non une obligation. Cela garde le mode hors-ligne et le budget à zéro pour les parties solo.

**Tranché le 2026-12-17 : (c), un seul noyau, deux hébergements.** Le noyau Rust tourne chez le joueur (WebAssembly, solo sans serveur ni coût) et sur le serveur
(multijoueur, hameaux hébergés). Le serveur n'est pas obligatoire pour jouer. La décision du 25 octobre (client autoritaire, VPS léger) est donc **réaffirmée pour le solo** et
**étendue pour le multijoueur** : le serveur simulera des hameaux, et son coût se chiffre avec le banc de P2/P3 (§9), pas avant. Le coût d'un serveur simulant toutes les
parties, écarté à l'époque, ne revient pas : le solo ne coûte rien au serveur.

## 2. Architecture cible

Un workspace Cargo, un noyau pur, des enveloppes :

```
anoria-rs/
  anoria-core/    simulation pure : aucune I/O, aucune horloge système, aucun aléa non gradué
  anoria-server/  tokio, WebSocket, persistance, ordonnancement des hameaux
  anoria-cli/     rejeu d'un journal, banc de mesure, test de parité avec le JS
  anoria-wasm/    (option, §6 P7) le même noyau compilé pour un Web Worker
```

Règles du noyau :

- **Déterministe** : mêmes entrées, mêmes écritures, sur toute machine. Pas de `HashMap` itéré (ordre fixe), pas d'heure système, tirages à graine explicite.
- **Montants en centimes entiers** (déjà la règle du journal) ; les prix indexés (rareté, climat, marché mondial) en arithmétique à ordre d'opérations fixé,
  ou en virgule fixe. **À trancher** au pilote (§6 P2) : virgule fixe partout ou `f64` aux seuls endroits où le JS en utilise.
- **Données denses** : bâtiments, maisons, stocks en tableaux (structure de tableaux), identifiants chaînes internés en entiers à l'entrée. **À trancher** : un ECS
  existant (`hecs`) ou des tableaux écrits à la main ; la frontière reste la même.
- **Grain grossier** : le serveur expose des commandes et des instantanés, jamais une règle fine à travers le réseau.

## 3. Les règles du projet traversent la frontière

Ce que le noyau Rust doit tenir, tel quel, de `CLAUDE.md` :

- **Le journal est la seule trace de valeur**, en partie double : une écriture a un code de journal (`BQ`, `VT`, `AC`, `PA`, `OD`, `AN`), une date (le tour, avec l'année et le
  mois figés à l'écriture), un compte et au moins deux jambes `{ compte, débit, crédit }` qui s'équilibrent ; une écriture déséquilibrée est **refusée en la nommant**.
  La trésorerie, le bilan, le grand livre sont des sommes de jambes, jamais stockées.
- **Un seul pli** (fold) du journal, tenu à jour en n'ajoutant que les nouvelles écritures, reconstruit au chargement et après une purge, jamais dans le chemin chaud
  d'un tour. En mémoire côté serveur, il devient naturel.
- **Clés d'idempotence** des clôtures mensuelles : `type:hamletId:year:month` ; une seconde clôture de la même clé est refusée, pas recalculée.
- **La purge** ferme une année par une écriture d'à-nouveaux (`AN`), sans toucher à la trésorerie.
- **Un tour est un jour**, une horloge unique (`game.time`) ; `daysPerMonth` figé à la création de la partie ; jamais de longueur de mois écrite en dur.
- **Aucun repli silencieux** : une donnée de catalogue absente est une erreur qui nomme ce qui manque (§4).
- **Aucune sauvegarde ancienne à migrer** : l'archive est versionnée, une version inconnue est **refusée**, jamais réparée.
- **Le vocabulaire destiné au joueur reste dans le catalogue** et au client (`CatalogVocabulary`) ; le serveur n'envoie que des identifiants et des montants.

## 4. Une seule source pour les catalogues

Les règles du jeu sont des **données** dans `src/shared/` (≈ 19 000 lignes) : catalogues de bâtiments, de biens, de compétences, de banque, de prix, de climat.
Deux copies écrites à la main dans deux langages divergeraient.

- **Source unique** : les catalogues restent écrits en JavaScript (c'est là que le concepteur travaille), et un script (`pnpm catalog:export`, à créer) les exporte
  en JSON versionné que le noyau Rust charge au démarrage. Le noyau refuse un catalogue incomplet en nommant la clé manquante.
- **Tranché le 2026-12-17 : les catalogues restent écrits en JS et sont exportés en JSON** (pas de JSON source). Votre façon de concevoir ne change pas. Le risque, un
  écart entre le JS et l'export, est couvert par un test qui compare l'export au catalogue chargé.
- **Le prefab** `src/shared/prefabs/anoria-tour-107/` est lu par les deux côtés et sert de référence de parité (§7) ; toute modification de champ stocké se corrige dans le
  JSON du prefab directement (règle du projet).

## 5. Persistance, protocole, vues dérivées

### 5.1 Persistance côté serveur

- Le **journal** est un journal d'événements en ajout seul : il se persiste tel quel (une ligne par écriture, jambes comprises), par lots.
- Un **instantané mensuel** (état des bâtiments, des hameaux, des stocks, horloge) permet de redémarrer sans rejouer toute l'histoire.
- Stockage : **SQLite** pour commencer (un fichier par partie ou par monde, simple à sauvegarder), PostgreSQL si plusieurs hameaux partagent une base. **À trancher.**
- **Archive portable** versionnée (§10 de la note existante) : journal, prêts, horloge (`daysPerMonth` figé), état des bâtiments et des hameaux ; elle permet de passer
  du mode serveur au mode hors-ligne.

### 5.2 Protocole client ↔ serveur

- Le client envoie des **commandes** (poser, démolir, changer une politique, injecter une aide, avancer, mettre en pause) et reçoit des **diffs** ou des instantanés.
  Un tour est un jour : pas de contrainte de temps réel, pas de prédiction côté client à écrire.
- Encodage binaire (MessagePack ou bincode) ; un numéro de version du protocole refusé s'il est inconnu.
- Une commande que le serveur refuse revient avec une **raison** (`insufficient_funds`, `treasury_insufficient`…) que le client traduit en phrase à partir du catalogue.
- Le dossier `server/` existant (Node, WebSocket, salles) est un point de départ pour le déploiement (nginx, Docker, PM2) ; sa conception « plusieurs joueurs dans
  le même hameau » n'est **pas** reprise.

### 5.3 Le point dur : les vues dérivées de l'interface

Beaucoup d'écrans lisent aujourd'hui des figures **calculées côté client à partir de la base locale** (bilan d'une entreprise, registre de propriété, grand livre de la
ville, statut de capital d'une banque). Avec un serveur autoritaire, ces lectures doivent venir du serveur (une requête par écran) ou d'un noyau WASM côté client qui lit
les instantanés. Sans cela, le client garderait une seconde copie des règles. **À trancher** : requêtes serveur uniquement, ou noyau WASM de lecture dès P5.

## 6. Ordre de portage

Une règle : **chaque phase se termine par un test de parité** (§7) et par une mesure ; une phase sans mesure n'est pas terminée.

| Phase | Contenu | Pourquoi ici |
|---|---|---|
| P0 | Prérequis : étape 0 du plan gameplay (mesure, build de production) ; correctifs JS de pente ; installer la chaîne Rust (`cargo` et `rustc` sont absents de la machine actuelle) ; décision de coût (§1.3) | sans mesure, on porterait un coût qui n'est pas là |
| P1 | Inventaire des règles et **journal de référence** : faire tourner le JS sur le prefab 100 jours, exporter les écritures du journal et l'état par tour comme vérité de parité | le contrat existe avant le code |
| P2 | **Pilote : la comptabilité** (journal, validation d'équilibre, pli, trésorerie, clôture mensuelle idempotente, purge) | la plus autonome, règles écrites dans `CLAUDE.md`, tests de non-régression déjà là (`yearClosing.regression`, `balanceSheet`) ; 14 341 lignes JS |
| P3 | **Approvisionnement** (`supply`, 9 203 lignes, premier poste de l'ECS), puis emploi (1 655) et logement (2 697) | c'est le poste qui pèse ; l'état en mémoire en change le coût |
| P4 | **Coque serveur** : tokio, protocole, persistance, cadence des tours par hameau | avant la bascule, pour mesurer le coût réel d'un hameau-jour |
| P5 | **Bascule du client** (commandes et diffs) ; le JS de simulation est retiré, pas gardé en double | une seule vérité |
| P6 | **Ordonnancement multi-hameaux** : un travail par hameau, pool de threads ; **chaque hameau garde sa simulation complète** (l'agrégation L7 du plan gameplay est écartée pour fidélité économique) | le coût de N hameaux se répartit |
| P7 | **WASM hors-ligne** (option) : le même noyau dans un Web Worker, tableaux typés partagés | garde le solo sans serveur |

Le reste du dépôt (≈ 36 000 lignes de `contexts/`, dont 14 341 en comptabilité, 9 203 en `supply`, 2 842 en géographie, 2 108 en `gameplay`, 1 186 en `intelligence`,
1 171 en construction, 776 en parcelles, 412 en `world-layout`) ne passe pas entier en Rust : **la géographie, la construction, les parcelles et la présentation**
sont à décider cas par cas (ce qui touche le terrain et le rendu peut rester au client).

## 7. Parité et déterminisme

C'est le risque principal : deux implémentations d'une comptabilité en partie double qui divergent d'un centime détruisent la confiance dans le journal.

- **Contrat** : sur le prefab, N jours, le noyau Rust produit **exactement** les mêmes écritures (mêmes jambes, mêmes montants en centimes, même ordre) que le JS
  de référence. Le test de parité compare jour par jour et **signale le premier écart** avec son jour et sa clé d'écriture.
- **Déterminisme** : ordre d'itération fixe (jamais l'ordre d'une table de hachage), un seul tirage par année pour le climat, conservé (« drawn once and kept »), graine
  explicite.
- **Flottants** : prix de rareté, indice mondial, rendements climatiques. **Tranché le 2026-12-17 : virgule fixe** (des entiers, des centimes), donc des résultats
  identiques au centime sur toute machine. Conséquence à ne pas oublier : chaque formule de prix a un arrondi, et il faut le fixer **aussi dans le JS de référence**
  (le prefab et les tests le calculent aujourd'hui en flottants) : les deux côtés arrondissent au même endroit, sinon la parité échoue d'un centime. À faire en P1, avant tout code Rust.
- **Inventaire des arrondis (2026-12-17, lecture du code)** : le jeu calcule en euros flottants arrondis à 2 décimales et ne passe aux centimes entiers qu'à l'entrée du
  journal (`EntryLegsPolicy.toCentimes`). Chaîne de prix : `ValueChainCatalog` (`unitPriceAtStage`, `priceFromCost`) → coût standard (`StandardUnitCostPolicy`, flottant brut) →
  remise d'invendu et rareté (`PriceBook`) → fraîcheur (`FreshUnitPricer`) ; import en 7 étapes arrondies (`ImportPricePolicy`) sur un prix mondial non arrondi
  (`WorldPricePolicy` × indice) ; indice mondial (`nextWorldIndex`, `exp`/`ln`, au millième) ; climat (au millième) ; salaires (`nextWageRate`) ; TVA (`VatIncludedPolicy`).
  Points durs pour la parité : (1) `Math.exp`, `Math.log` et `**` ne sont pas garantis identiques bit à bit entre V8 et Rust ; (2) `Math.round` arrondit la moitié vers +∞, `f64::round`
  vers l'extérieur ; (3) des produits flottants comme `1,005 × 100` tombent sous le demi-centime ; (4) le hasard (lu le 2026-12-17) : **tout est `Math.random`, sans graine ni rejeu possible**. Sites qui touchent l'économie ou la population : climat de la ville et climat du monde
  (`createSupplyContext.js`, via `YearClimate`), indice mondial et événements des routes (`createTradeContext.js`, deux sources), santé des maisons (`createHousingContext.js`),
  effondrements et catastrophes (`createGameplayContext.js`, `RandomEventsSimulationService`), registre des citoyens (`citizenRegistry.js`) ; hors économie : les dépêches
  (`GenerateMonthlyCityNews` et autres). Les identifiants des citoyens (`crypto.randomUUID()`) et des dépêches (`Date.now()`) ne sont pas non plus reproductibles.
  **Conséquence pour la parité** : on ne porte pas un générateur identique. Le banc JS enregistre la suite des tirages (une « bande », en simulant `Math.random` dans le banc, sans
  toucher au code du jeu) et Rust la rejoue ; l'**ordre des tirages** devient donc une partie du contrat (même ordre d'itération, même nombre de tirages par événement). Dans le jeu réel,
  le noyau Rust a son propre générateur à graine explicite, stockée dans les réglages de la partie, et ses identifiants viennent d'un compteur.
- **Règles retenues pour P1** : montants en centimes entiers (`i64`) ; taux et facteurs en entiers au dix-millième (marge 0,2 → 2000), écrits ainsi dans l'export des catalogues ;
  **une seule règle d'arrondi** (`round_div`, moitié vers +∞, `div_euclid` côté Rust) ; l'indice mondial et le facteur climatique sont **tirés une fois et gardés** : le JS les écrit en entiers
  au millième dans les réglages de la partie et Rust les **lit** sans refaire `exp`/`ln`. Le JS change aussi (arrondi sur entiers), puis le journal de référence du prefab est régénéré :
  un centime peut bouger sans conséquence économique, et il n'y a pas de sauvegarde à migrer.
- **P1, étape 1 faite** : les copies locales de `centimes = Math.round(x·100)/100` (une quinzaine, dans la comptabilité, la géographie et le carnet de prix) passent par une fonction unique,
  `src/shared/money/roundToCentime.js`, sans changer aucun résultat (même expression, même ordre d'évaluation). Il reste une trentaine de sites en ligne (`Math.round(x * 100) / 100`
  dans `createAccountingContext.js`, `createSupplyContext.js`, `purchasingPower.js`, `DexieSupplyTraceabilityRepository.js`, `DescribeResidentBasket.js`, `SellCityStake.js`) et les
  `Math.round(amount)` des `Record*` (déjà en centimes).
- **Replis silencieux repérés, rendus stricts** (règle du projet, 2026-12-17) : la rareté (`PriceBook`) lance une erreur nommée quand un bien n'a pas de facteur, et la composition donne
  explicitement 1 aux biens que le catalogue ne rend pas rares ; l'indice mondial (`WorldMarket`) lance une erreur quand un bien traversant une frontière n'est pas dans le marché stocké.
  Rust n'aura donc aucun `?? 1` à reproduire.
- **Peu de tests** (règle du projet) : un test de parité par phase, les tests de non-régression de la comptabilité portés, et rien de plus par libellé.

## 8. Risques

| Risque | Parade |
|---|---|
| Deux implémentations qui divergent pendant la transition | parité à chaque phase ; le JS de simulation est **retiré** à P5, pas conservé |
| Projet individuel : ≈ 36 000 lignes de règles à porter, dont 23 500 en comptabilité et approvisionnement | pilote d'abord (P2), arrêt possible après P2 si le banc ne montre aucun gain |
| Gain nul si l'I/O reste dans le chemin chaud | état en mémoire dès P2 ; mesure à chaque phase |
| Catalogues dans deux langages | source unique et export (§4) |
| Coût d'hébergement (§1.3) | banc de P2/P3 avant tout engagement ; modèle C pour garder le solo sans serveur |
| Vues dérivées de l'interface (§5.3) | décision avant P5 |
| Éditeur de cartes et outils (`editor.html`, `assets.html`, `placement.html`) liés à la base locale | lister ce qui lit la base avant P5 ; ils peuvent rester côté client |
| Rust absent de la machine, outillage Vite/WASM à monter | P0 |

## 9. Modèle de coût et critères de réussite

Aucun chiffre n'est inventé ici : le banc des phases P2 et P3 remplit les cases.

```
cœurs nécessaires = (hameaux simultanés × ms par hameau-jour × jours par seconde de jeu) ÷ 1000 ÷ taux d'occupation visé
mémoire           = hameaux simultanés × octets par hameau (état + pli du journal)
```

| Mesure | Valeur à relever |
|---|---|
| ms par hameau-jour, jour 10 et jour 100 (la pente) | à mesurer au banc, sur le prefab |
| ms par hameau-jour en fin de mois | à mesurer |
| octets par hameau en mémoire | à mesurer |
| parité sur 100 jours | 100 % exigé |
| fluidité du client : durée de la boucle de rendu pendant un tour | à comparer avec aujourd'hui |

Critères de réussite : (1) parité exacte sur 100 jours ; (2) un jour de jeu **sans croissance avec l'historique** (pente plate) ; (3) la boucle de rendu du client
n'est plus ralentie par un tour ; (4) un coût d'hébergement chiffré à partir de ces mesures et accepté par le concepteur.

## 10. Décisions à prendre (joueur-concepteur)

**Tranchées le 2026-12-17 :**

1. **Le serveur** : un seul noyau, deux hébergements (WASM chez le joueur, serveur pour le multijoueur) ; le serveur n'est pas obligatoire (§1.3).
2. **Le hors-ligne est conservé** : la phase P7 (noyau en WASM dans un Web Worker) fait partie du plan.
3. **Catalogues** : écrits en JS, exportés en JSON (§4).
4. **Nombres** : virgule fixe, arrondis fixés aussi dans le JS de référence (§7).

**Restent ouvertes, à décider au moment de la phase concernée** (recommandation entre parenthèses) :

5. **SQLite ou PostgreSQL** pour la persistance côté serveur (SQLite pour commencer, PostgreSQL seulement si plusieurs hameaux partagent une base) : à P4.
6. **ECS existant** (`hecs`) ou tableaux écrits à la main (tableaux simples d'abord ; le noyau doit rester lisible) : à P2.
7. **Vues dérivées** : requêtes au serveur, ou noyau WASM de lecture dans le client (le noyau WASM, puisque le hors-ligne est conservé : un seul code de lecture) : avant P5.
8. **Arrêt possible après P2** : accepter de s'arrêter au pilote si le banc ne montre pas de gain (oui : c'est la sortie sans regret du plan).

## 11. Règles du projet à respecter pendant le travail

- Aucun repli silencieux ; une donnée manquante lève une erreur qui la nomme.
- Le journal reste la seule trace de valeur ; aucune valeur dérivée n'est stockée ; la trésorerie et le bilan se lisent du pli.
- Aucune migration de sauvegardes anciennes ; archive versionnée, version inconnue refusée.
- Le calendrier : `daysPerMonth` figé à la création, jamais une longueur de mois en dur.
- Le vocabulaire pour le joueur vient du catalogue, côté client.
- Peu de tests : parité par phase et non-régression des bugs corrigés.
- Ne pas committer sans demande ; changer les fichiers avec les outils d'édition, une commande simple à la fois.
