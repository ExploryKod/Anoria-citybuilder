# Plan : la performance par un serveur de simulation en Rust

Statut : **P0, P1 et P3 faites, P2 commencée** (la comptabilité : journal, pli, clôtures, purge) (mis à jour le 2026-12-19). Quatre décisions de conception sont **tranchées** (2026-12-17, §10) : un noyau, deux hébergements ;
hors-ligne conservé ; catalogues écrits en JS et exportés en JSON ; virgule fixe. Les points marqués **À trancher** attendent une décision du joueur-concepteur, au moment de la phase
concernée. Rust est installé (`rustc` et `cargo` 1.100.1, cible `wasm32-unknown-unknown`, `clippy`, `rustfmt`, `rust-analyzer`) ; pour qu'un shell le voie : `source "$HOME/.cargo/env"`.

## À lire en premier : où l'on en est et ce qu'il reste à faire (2026-12-20)

### Prochaines étapes

**Décision du joueur (2026-12-20)** : **toute partie** est calculée par Rust, et se sauvegarde dans les deux modes. **Fait** : le serveur ouvre la partie que le jeu lui envoie
(commande `open`, `src/composition/rustGameInputs.js`) et **renvoie tout ce qu’un jour change** (`anoria-server/src/export.rs`), que le jeu écrit dans sa base
(`src/composition/applyServerDay.js`) : la partie du navigateur reste entière et se sauvegarde. Les gestes du joueur restent en JS ; quand la base change (ou quand un mois
s’ouvre), la partie est renvoyée au serveur. Rien n’est refusé ni perdu : ce que le mois laisse au jeu (usure, dépêches « État impayé » et « impôt non perçu »,
capital des nouvelles entreprises, compaction, revalorisation de janvier, purge des vieilles années) est rendu par le serveur ou fait par le jeu
(`processHostedTurn`) ; les assureurs et les parties purgées sont joués. Restent en JS, par choix, les gestes et ce qu’ils déclenchent (accès aux routes,
événements, insolvabilité, dépêches, terrains, échéances des emprunts). Les paragraphes ci-dessous décrivent l’état d’avant la commande `open`.

**Où l'on en est** : `cargo ville` (depuis `anoria-rs/`) sert la ville de départ sur `http://127.0.0.1:3000/` ; « Jouer un jour » ouvre ses mois lui-même, fins d'année comprises, avec
`prefab-month.json` (`PREFAB_MONTH_OUT=$PWD/tests/parity/reference/prefab-month.json pnpm test tests/parity/prefabMonth`, à régénérer depuis que le climat y figure).
Branche `perf/rust`, dernier commit `27e72230`. Avant de lancer : `pnpm catalog:export` et, si `tests/parity/reference/prefab-day.json` manque,
`PREFAB_DAY_OUT=$PWD/tests/parity/reference/prefab-day.json pnpm test tests/parity/prefabSupplyDay` (depuis la racine). Façon de travailler : une tranche à la fois, proposée puis validée
par « go » ; rester simple.

**Protocole tranché (2026-12-20) : WebSocket** (§5.2). **Fait** : la crate `anoria-server` (`anoria-core` est sans réseau), les messages (`protocol.rs` : la commande
`advance`, son diff, les refus, l'instantané envoyé à l'ouverture ; `tests/protocol.rs`) et la route `GET /ws`. **Manquent** : le diff n'est envoyé qu'au client qui a
demandé ; l'origine d'une connexion n'est pas vérifiée (à faire avant les comptes).
Avant de choisir entre affichage et serveur, mesurer un jour de jeu actuel dans le navigateur (simulation, base, scène, HUD) : les mesures du §1.1 peuvent être périmées.

**Trois modes au choix (demande du joueur, 2026-12-20)** : JS (le jeu actuel), WASM (hors-ligne) et serveur Rust. Le choix se fait dans les **paramètres globaux**, avant
une partie, jamais dans les paramètres d'une partie en cours. Il faut pour cela **une seule interface** entre le jeu et la simulation (commandes et diffs), le JS en étant la
première implémentation. Tant que le JS reste, une règle corrigée ou modifiée s'écrit deux fois (JS et Rust, tenus par la parité) ; un chiffre de catalogue, une seule
(`pnpm catalog:export`). Supprimer un jour la simulation JS reste **ouvert** : cela remplace le « le JS de simulation est retiré » de P5 (§6).

**Sauvegarde (choix du joueur, 2026-12-20)** : **un seul format pour les trois modes**, gardé dans **SQLite sur le serveur**. Pour sauvegarder, il faut donc se connecter,
même en mode JS ou WASM ; sans connexion on peut jouer, mais pas sauvegarder. **Tranché** : **un compte**, pour les sauvegardes, les scores et le profil du joueur ; pour commencer, un **pseudo** et un **mot de passe**. Chaque partie a un UUID et
appartient à un compte, qui seul peut la lister, la charger ou la supprimer (l'UUID n'est pas une clé d'accès). Le pseudo suit `PlayerNamePolicy.js`, vérifié aussi par le
serveur ; le mot de passe n'est gardé que haché (Argon2) et ne circule qu'en HTTPS/WSS. Sans courriel, **un mot de passe oublié ne se récupère pas**.
**Le classement et ce qui s'y rattache (scores) sont réservés au mode serveur**, le seul où le joueur ne peut pas les falsifier.

**1. Passer au mois suivant** (la prochaine tranche, en plusieurs fois). Dans `game.rs`, au premier jour d'un mois, enchaîner les comptes dans l'ordre de `ProcessTurnBudget.js` :

| Étape du jeu | En Rust |
| --- | --- |
| Impôts des citoyens | `citizen_tax::collect_citizen_taxes` (parité : `TAX_OUT=$PWD/tests/parity/reference/citizen-tax.json pnpm test tests/parity/citizenTax`) ; pas encore branché dans `game.rs` |
| Capital des entreprises nouvelles | `founding::fund_new_companies` |
| Intérêts des dépôts | `savings::settle_deposit_interest` |
| Arriérés de l'État | `arrears::settle_state_arrears` |
| Charges des producteurs (salaires, factures, impôts) | `producer::settle_producer_charges` |
| Loyers | `rents::settle_house_rents` |
| Aide aux entreprises | `aid::settle_company_aid` |
| Épargne des ménages | `savings::settle_household_savings` |
| Crédit aux entreprises, puis banque | `bank.rs` : `settle_company_credit`, puis `settle_month` |
| Clôture du mois | `month_closing::close_month` |
| Revalorisation du salaire minimum (janvier) | `rules::revalued_minimum_wage` (le coût de la vie est donné par l'hôte ; parité : `LOANS_OUT=$PWD/tests/parity/reference/city-loans.json pnpm test tests/parity/cityLoans`) |
| Marché du travail | `rules::settle_wages` |
| Échéances des emprunts de la ville (à **chaque tour**, pas seulement au mois) | `city_loans::pay_city_loans` (même test `cityLoans`) ; le serveur ne sait pas encore lire les contrats en cours dans le journal : `journal::Line` ne garde pas le contrat d'un emprunt de la ville |

Ces fonctions demandent des valeurs « fournies par l'hôte » (loyers, besoins des entreprises, politique d'aide, valeur des stocks, etc.) que `game.rs` devra tirer de la ville et des
catalogues.

**Début du branchement** : `month_opening::open_month` enchaîne l'impôt des citoyens, l'intérêt de l'épargne et les arriérés, avec leurs valeurs tirées de la ville (pas encore le
capital des nouvelles entreprises) ; `game.rs` ne l'appelle pas, le mois restant incomplet. Il est comparé au premier mois que le jeu ouvre sur la ville de départ (tour 110,
novembre, 375 lignes ; `PREFAB_MONTH_OUT=$PWD/tests/parity/reference/prefab-month.json pnpm test tests/parity/prefabMonth`) : les 7 premières lignes, celles de l'impôt, sont
identiques.

**Charges des producteurs** (`producer::settle_producer_charges`, déjà porté : il reste à tirer ses entrées de la ville) : `producer_inputs` donne les foyers, les postes
occupés, les salaires des entreprises, la paie de l'État, le barème, les ventes entre bâtiments, les services livrés aux foyers, les entreprises des foyers, l'entretien et le
propriétaire des maisons ; avec le prêt de la banque aux entreprises à court d'argent, tout le mois des producteurs est identique. **La fin du mois** aussi (`month_end_inputs` :
denrées gâtées, loyers, stocks et constructions à la clôture ; puis aide aux entreprises, épargne, crédit aux entreprises, mois de la banque, clôture) : **les 375 lignes du tour 110
sur 375** sont celles du jeu, à l'identifiant tiré au hasard près qui relie les deux écritures d'un dépôt. Dans cette comparaison, les réglages du hameau, les salaires du marché, les prix (services,
denrées gâtées) et la valeur des stocks viennent de l'enregistrement. Non tirés de la ville : les
assureurs (`producer_inputs` les refuse : la ville de départ n'en a pas), les constructions gardées par une année purgée (refusées aussi), le capital de départ d'une entreprise
neuve.

**Le serveur passe le tour 110** (`month_play.rs`, l'enchaînement comparé ligne à ligne au jeu, appelé par `game.rs`) : avec l'enregistrement de l'ouverture du mois suivant
(`--next prefab-month.json` : réglages du hameau, salaires du marché, banque, climat, cours mondiaux, offres), il règle le mois écoulé avec les prix et les stocks de **son** carnet de
prix, puis joue jusqu'au tour 114 ; le 115 est refusé. **L'emploi est joué** : après
l'approvisionnement de chaque jour, les travailleurs sont répartis (`employment.rs`), la paie se lit sur ces postes, et à la clôture du mois le marché du travail déplace les
salaires (`rules::settle_wages`). Sur la vraie ville, la répartition et les salaires déplacés sont ceux du jeu. Les salaires déplacés ne servent pas encore : ils comptent au mois
suivant, qui n'est pas jouable. **Le logement et la santé sont joués** : chaque jour les maisons grandissent et changent de niveau, la santé est jugée le dernier jour du mois, et
après la clôture les habitants chassés par les loyers impayés s'en vont, la dette des maisons vidées étant abandonnée. Sur les derniers jours du mois de la vraie ville, bâtiments et
habitants sont ceux du jeu. Les nouveaux venus et les morts sont tirés au hasard (`chance.rs`) d'une graine prise à l'horloge ; la comparaison redonne au serveur les arrivées du jeu.
Non comparés sur la ville : les départs pour loyer impayé et l'abandon de dette (elle n'en a pas ; les départs le sont sur des villes tirées au hasard). Les habitants arrivés au
serveur n'ont pas encore de prénom, qu'une sauvegarde demandera. Sans l'option `float_roundtrip` de `serde_json`, un décimal relu d'un JSON peut différer d'un bit : la santé est
comparée à 1e-9 près.

**Le serveur ouvre ses mois lui-même** (`choices.rs`) : d'un seul enregistrement des réglages bruts du joueur (`--choices prefab-month.json`), il déduit à chaque mois les taxes
en vigueur selon les percepteurs, le taux directeur selon la banque centrale, le gel de la banque selon ses fonds propres, et tire les cours mondiaux du mois. Ces valeurs
déduites sont celles du jeu au tour 110. En janvier il tire le nouveau climat, de la ville et du monde. Reste reportée telle quelle d'un mois à l'autre l'obligation
d'assurance.

**Deux mois d'affilée sont ceux du jeu** (tours 108 à 125, `tests/prefab_months.rs` ; `PREFAB_MONTHS_OUT=$PWD/tests/parity/reference/prefab-months.json pnpm test tests/parity/prefabMonths`,
environ 8 min) : mêmes lignes de journal, mêmes bâtiments et mêmes habitants à chaque tour. Trois écarts corrigés : une affaire est ouverte tant que le stock en attente est
inférieur à ce qu'une commande prend (le serveur la jugeait ouverte une fois pour toutes) ; le carnet de prix d'un nouveau mois suit les salaires que le marché a déplacés ; un mois
se règle dans l'ordre des identifiants des bâtiments (les centimes restants d'un impôt partagé vont au dernier payeur).

**Le commerce entre villes est joué** (`city_trade.rs`) : ouverture des relations, initiatives des partenaires (embargos, rupture), exportations, importations et douanes,
satisfaction par bien, et les affaires ouvertes. La comparaison le joue jusqu'au tour 125 : mêmes relations et mêmes événements à chaque tour. Les relations, leur journal et les
limites de volume sont donnés par l'enregistrement (`trade`). Un second enregistrement fabrique ce que la ville de départ ne rencontre pas (`PREFAB_MONTHS_SCENARIO=trade`,
`PREFAB_MONTHS_OUT=.../prefab-months-trade.json`) : nos embargos et la riposte, un embargo déjà subi, des embargos spontanés, une rupture, des limites de volume, des douanes
à nouveau tolérées, une vente à l'étranger avec droit de douane. Il concorde aussi. La limite à l'exportation n'a rien à brider dans ces deux enregistrements (seule la limite
à l'importation mord). Non portés : les dépêches qu'annonce un partenaire, les gestes du joueur (don, renouer, décréter un embargo, fixer une limite), et une condition
d'ouverture d'une relation (le catalogue n'en déclare aucune ; le serveur la refuserait).

**La fin d’année est jouée** : impôts réglés sur les totaux de l’année, dividendes aux propriétaires, décembre puis janvier identiques au jeu. La ville de départ n’a ni banque centrale ni capital d’actionnaire de la ville : le résultat de la banque centrale et les dividendes de l’État ne sont pas comparés sur une partie (ils le sont dans les scénarios de comptabilité).

Ce que le serveur ne joue pas encore : les échéances des emprunts, la revalorisation de janvier d'un salaire minimum indexé (il refuse), la purge des années anciennes (au-delà de cinq), l'usure et l'effondrement des bâtiments. Les réglages viennent d'un enregistrement et
non d'une partie : ce sera le rôle des sauvegardes du serveur.

**Ordre du journal** : le jeu lit son journal du plus récent au plus ancien (`filterAndSortJournalEntries`) ; l'ordre des règlements en découle. Le cœur Rust lit dans le même
ordre (`journal::newest_first`), et les scénarios de parité aussi (`tests/helpers/journalOrder.js`).

Vérifier aussi dans `runGameTurnEconomy.js` l'ordre entre la simulation du jour et ces comptes. Un nouveau mois ouvre aussi un nouveau carnet de prix (`open_prices`).
Parité : prolonger `prefabSupplyDay.test.js` jusqu'au tour 110 et comparer les lignes de journal, tranche par tranche.

**2. Les tirages du mois** : climat, cours mondial, affaires ouvertes viennent aujourd'hui de l'enregistrement du jeu (`prefab-day.json`, valable pour un seul mois). Le serveur doit les
faire lui-même (`rules.rs` a le climat et les cours).

**3. Le jour complet** : brancher l'emploi (`employment.rs`), le logement et la santé (`housing.rs`, `health.rs`) dans l'ordre de `createGameRuntime.js`. On peut alors jouer sans limite.

**4. Sauvegarde** sur le serveur. Base conseillée : SQLite plutôt que PostgreSQL (**à trancher** par le joueur).

**5. Avant la bascule (P5)**, encore seulement en JS : commerce entre villes, construction, événements et insolvabilité, dépêches, réglages du joueur, synthèses affichées.

**Non comparé au jeu** : les coupures de service pendant un jour (branchées, jamais vérifiées), une partie dont les réglages ont été modifiés.

### Ce qui est fait

**P2, premier morceau**. Fait : le workspace `anoria-rs/`, la crate `anoria-core` (seule dépendance : `serde_json`, pour lire la référence), l'écriture en partie double (`entry.rs`, refusée si elle ne s'équilibre pas) et le pli du
journal (`fold.rs`), testés (`cargo test` dans `anoria-rs/`). **Fait aussi** : la parité avec le JS sur la référence de 30 jours, au centime, soldes et flux de trésorerie
(`cargo test -- --ignored`, `tests/reference.rs` ; la référence porte les soldes calculés par le JS).

**Fait aussi (2026-12-19)** : le refus d'une clé d'idempotence déjà passée (`journal.rs`), la purge et ses à-nouveaux (`closing.rs`). La purge de la référence (année 1) donne les mêmes
à-nouveaux que celle du JS (jambes dans le même ordre, flux de trésorerie, résumé de l'année) et ne déplace aucun solde. Les types qu'une purge garde sont exportés avec les catalogues
(`KEPT_BY_PURGE_TYPES`). Pour rejouer la parité : `pnpm catalog:export`, puis `PURGE_REFERENCE=$PWD/tests/parity/reference/anoria-tour-107-30d.json pnpm test tests/parity/purge`, puis
`cargo test -- --ignored`.

**Fait aussi** : les écritures de fin de mois (`month_closing.rs` : part chômage des cotisations, variation de stock, entrées et sorties d'immobilisations, amortissement). Le noyau ne connaît
pas encore les bâtiments : la valeur des stocks et la liste des constructions lui sont données. Parité sur un scénario de cinq mois avec une purge au milieu :
`MONTH_CLOSING_OUT=$PWD/tests/parity/reference/month-closing.json pnpm test tests/parity/monthClosing`. Deux changements du JS au passage : la clôture lit le stock porté par les à-nouveaux
(après une purge, le stock entier était recompté), et l'amortissement additionne des fractions exactes avant d'arrondir.

**Mesuré (2026-12-19)**, calcul seul sur la référence de 30 jours (2 635 lignes, 32 comptes), moyenne de 200 passages : pli du journal 2,3 ms en JS contre 0,65 ms en Rust ; lecture des soldes
0,12 ms contre 0,03 ms. Rust va 3 à 4 fois plus vite, mais un jour n'ajoute qu'environ 90 lignes, soit moins de 0,1 ms de pli en JS pour un jour de jeu d'environ 1,7 s : **le gain de P2 est
imperceptible**. La mesure ne compte ni la base ni l'affichage. Refaire : `node scripts/perf/measureAccounting.mjs tests/parity/reference/anoria-tour-107-30d.json` et, depuis `anoria-rs/`,
`cargo run --release --example measure`. **Tranché par le joueur (2026-12-19) : la migration vers Rust se fait de toute façon**, pour d'autres raisons aussi que la vitesse ; la décision 8 (§10, s'arrêter faute de gain) ne s'applique plus.

**P3 commencée** par la chaîne des prix : `money.rs` (arithmétique de `fixedPoint.js`) et `price.rs` (prix à chaque étage, prix sur coût, livraison d'import), catalogue lu strictement depuis
l'export. Parité : `PRICES_OUT=$PWD/tests/parity/reference/prices.json pnpm test tests/parity/prices`, puis `cargo test -- --ignored`. **Fait aussi** : le carnet de prix (`book.rs` : coût standard des producteurs, coût moyen des
livraisons, risque d'invendu, rareté, fraîcheur) et l'âge des stocks (`ages.rs`). Parité : `BOOK_OUT=$PWD/tests/parity/reference/price-book.json pnpm test tests/parity/priceBook`.
**Fait aussi** : les bâtiments en mémoire (`world.rs`) et la récolte (`harvest.rs` : calendrier, route et effectifs, gisements, réservoirs, recettes et cycles). Parité sur 30 mois de
production de tous les producteurs du catalogue : `HARVEST_OUT=$PWD/tests/parity/reference/harvest.json pnpm test tests/parity/harvest`. Le JS départage désormais les bâtiments à égale
distance caractère par caractère (`compareIds`), et non par `localeCompare`, que Rust ne reproduit pas.

**Fait aussi** : la façon dont un entrepôt sert ses clients (`serving.rs` : lots par provenance, priorités de chaque producteur, lot le moins cher d'abord, demande mémorisée, livraisons et
transferts). Parité sur 6 000 opérations tirées au sort (graine fixe) :
`SERVING_OUT=$PWD/tests/parity/reference/serving.json pnpm test tests/parity/hubServing`. La récolte s'en sert. Le prix d'un lot et les acheteurs extérieurs sont fournis au noyau (trait
`Market`) : le prix d'une importation n'est pas encore relié au `PriceBook` du noyau.

**Fait aussi** : la collecte d'un entrepôt chez ses producteurs (`collect.rs` : calendrier, route et portée, fenêtre de vente, ordres de stockage, argent disponible, âge des stocks,
motifs de refus). Parité sur des tirages pour tous les entrepôts du catalogue : `COLLECT_OUT=$PWD/tests/parity/reference/collect.json pnpm test tests/parity/collect`. Le prix de vente
et l'argent disponible sont fournis au noyau.

**Fait aussi** : la distribution (marchandises au tour par tour, services à capacité, manques relevés) et la consommation (`distribute.rs`). Parité :
`DISTRIBUTE_OUT=$PWD/tests/parity/reference/distribute.json pnpm test tests/parity/distribute`. L'argent des foyers, les coupures pour impayé et l'ordre de la file d'un service sont
fournis au noyau. Une erreur du JS corrigée au passage : l'argent d'un foyer se soustrayait en virgule flottante (0,30 € ne payait que deux unités à 0,10 €).

**Fait aussi** : un tour entier d'approvisionnement (`turn.rs` : vieillissement, production, collecte et ce qui l'entoure dans `surplus.rs`, achats des marchés dans `transfer.rs`,
distribution, portée, consommation), les liens entre entrepôts et distributeurs (`links.rs`) et les ventes en attente d'une maison de négociants démolie. Parité sur 200 tours d'une ville tirée,
avec démolitions et constructions : `TURN_OUT=$PWD/tests/parity/reference/turn.json pnpm test tests/parity/turn`. La trace (achats, livraisons, pertes) est rendue en événements. Une erreur
du JS corrigée au passage : le budget d'achat d'un marché se soustrayait en virgule flottante.

**Fait aussi** : les achats de terrains du mois et la croissance des forêts (`land.rs`). Parité sur 120 mois : `LAND_OUT=$PWD/tests/parity/reference/land.json pnpm test tests/parity/land`. La vente
d'un terrain (prix et écritures), le type d'une pièce de la carte et l'identifiant d'un arbre planté sont fournis au noyau.

**Fait aussi** : l'emploi (`employment.rs`) et le logement (`housing.rs` : croissance, famine, niveaux, départs ; `health.rs` : santé, invalidité, morts ; `people.rs` : les habitants). Parité sur 90 mois
d'une ville tirée : `TOWN_OUT=$PWD/tests/parity/reference/town.json pnpm test tests/parity/town`. L'ordre de priorité des métiers, les nouveaux habitants et les tirages sont fournis au noyau. Les codes
de triche (niveaux ouverts, population imposée) sont portés sans parité. **P3 est faite** pour la simulation ; les synthèses affichées (emploi, famine, santé) restent en JS jusqu'à P5.

**Fait aussi** : les salaires, le climat, les cours mondiaux, l'usure et les effondrements (`rules.rs`). Parité :
`RULES_OUT=$PWD/tests/parity/reference/rules.json pnpm test tests/parity/rules`. L'ordre de tirage des phases du climat est désormais déclaré (`CLIMATE_DRAW_ORDER`). Les cours passent par `exp` et `ln`,
que Rust et V8 ne garantissent pas identiques au dernier bit : un écart d'un millième reste possible à une demi-unité près.

**Fait aussi** : la première tranche des écritures du mois. Écrire une ligne (`ledger.rs` : les jambes selon le type, la clé d'unicité, le plancher du Trésor), les dettes d'exploitation (`debts.rs`), les loyers
et ceux des locaux (`rents.rs`), les fonds propres des entreprises nouvelles (`founding.rs`). La table des types est exportée avec les catalogues (`ledgerTypes`). Parité ligne à ligne sur 96 mois :
`LEDGER_OUT=$PWD/tests/parity/reference/ledger.json pnpm test tests/parity/ledger`. Le loyer demandé, le loyer des locaux, les besoins des entreprises et la politique d'aide sont fournis au noyau.

**Fait aussi** : les charges des producteurs (`producer.rs`, `pay.rs` : ventes, factures de services et coupures, salaires et retenues, cotisations, dettes, impôts, partage des coopératives, assurances,
arriérés de l'État). Parité sur 60 mois d'une petite ville tirée : `PRODUCER_OUT=$PWD/tests/parity/reference/producer.json pnpm test tests/parity/producer`. La banque (ce qu'elle prête à une entreprise)
et les états financiers d'une année (résultat, revenu du foyer) sont demandés à l'hôte (`Treasurer`). Deux arrondis du JS corrigés : une facture payée au centime près, et l'épargne de précaution de
l'assurance.

**Fait aussi** : l'aide aux entreprises (`aid.rs` : intérêts et remboursements, dividendes), l'épargne des ménages et ses intérêts annuels (`savings.rs`), la banque et la banque centrale
(`bank.rs`, `rates.rs` : refinancement, centralisation des comptes, garantie des dépôts, crédit aux entreprises). Parité sur 72 mois tirés :
`BANK_OUT=$PWD/tests/parity/reference/bank.json pnpm test tests/parity/bank`. Le verdict sur les fonds propres de la banque et le coût d'un mois d'entreprise sont fournis par l'hôte ;
l'identifiant d'un flux est le tour et la place de sa première ligne (le JS en tire un au hasard).

**Fait aussi** : le reste de la comptabilité du mois. Les arriérés de l'État (`arrears.rs`), l'apport ponctuel à une entreprise et la vente de parts (`aid.rs`), la liquidation d'un bâtiment démoli, tout ou rien
(`liquidation.rs`), le résultat d'une entreprise et le revenu d'un foyer sur l'année (`statements.rs`, qui répond désormais seul aux charges des producteurs avec la banque : `Books`). Parité sur 300 petits
livres tirés : `LIQUIDATION_OUT=$PWD/tests/parity/reference/liquidation.json pnpm test tests/parity/liquidation`. Les bâtiments, la valeur des stocks et les prêts de la ville à la banque sont fournis au
noyau. Un bug du JS corrigé au passage : la garantie des salaires et celle des dépôts d'une même maison portaient la même clé, et une telle banque ne pouvait pas être démolie.

**P4 commencée** : un premier serveur (`main.rs`, dans `anoria-core` pour l'instant ; `import.rs` lit les lignes du journal JS) charge la ville et son journal en mémoire et répond sur `/tresorerie`.
Lancement : `pnpm catalog:export`, puis `cargo ville` depuis `anoria-rs/` (`.cargo/config.toml` : la ville de départ à son premier tour). `/batiments` donne ce qui est debout et l'argent de chaque foyer,
`/prix` ce que demande chaque vendeur (`city_prices.rs`, égal au jeu au centime : `tests/parity/prefabPrices.test.js`, réglages et salaires par défaut).
`city_economy.rs` répond au tour (`Economy`) : argent, pouvoir d'achat, coupures, ordre de service, prix des lots, égaux au jeu au tour de départ. L'indice mondial et les droits de douane lui sont donnés par l'hôte
(le serveur ne les a pas encore : l'indice est tiré au hasard par le jeu).
Ce qu'un jour dépense est retiré (`Economy::note`) et les plafonds de stock viennent du catalogue. **L'approvisionnement des deux derniers jours du mois de départ donne le même résultat qu'au jeu** (bâtiments, livraisons, argent des foyers ; maisons vidées pour
qu'il y ait des ventes : `tests/parity/prefabSupplyDay.test.js`).
**Le serveur joue des jours** (`game.rs`, `POST /jour`, bouton sur `/`) : les ventes aux foyers sont écrites au journal, les mêmes lignes qu'au jeu. Les conditions du mois viennent de l'enregistrement du jeu (`prefab-day.json`, à produire avant `cargo ville`).
Il manque : le changement de mois (comptes du mois : salaires, factures ; il est refusé) ; les tirages du jeu (climat, cours mondial, affaires ouvertes) ; l'emploi et le logement ; une sauvegarde.
Restent aussi : les salaires négociés et les réglages du joueur ; l'enchaînement avec l'emploi, le logement et la comptabilité.
Un bug du JS corrigé au passage : la liste des prix ne prenait que la première entrée d'un rôle tenu plusieurs fois (le marché sans ses poteries, ses meubles ni son huile).

La suite est en tête de cette section. L'échelle par habitant (`scale`), qu'aucun bâtiment n'emploie, n'est pas portée (le noyau la refuse).

P1 est **validée sur 30 jours** (2026-12-19) : référence régénérée et rejeu vert (`tests/parity/reference/anoria-tour-107-30d.json`, journal 4 495 → 7 130 lignes, 2 309 tirages, environ
10 minutes par passage). Les 100 jours sont gardés pour la validation finale du noyau (§9). La référence et `catalogs/` sont ignorés par git : ils se régénèrent
(`BENCH_DAYS=30 BENCH_OUT=$PWD/tests/parity/reference/anoria-tour-107-30d.json pnpm test tests/parity`, `pnpm catalog:export`). Le repli de `OperationalGatePolicy.js` est strict ;
le rejeu fait après ce changement est vert (le journal ne bouge pas).

Le reste de cette section est écrit pour la session suivante, qui ne garde aucune mémoire de celle-ci. Lire aussi `CLAUDE.md` (règles du projet : jamais de commit sans demande explicite, pas de
repli silencieux, pas de `sed -i`, un seul plan par sujet) et la fin du §7 (inventaire des arrondis, règles de P1, hasard).

**Branche** : `perf/rust` (commits en tête de section). Dernière suite JS complète : 331 suites, 2 131 tests verts ; tests Rust : `cargo test --manifest-path anoria-rs/Cargo.toml --offline --
--include-ignored`.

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
- **Ne pas lancer le banc sans que le joueur le demande.**
- Les arrêts précédents venaient des catastrophes, actives malgré `setEventsEnabled(false)` (pas de `localStorage` sous Jest, repli silencieux de `src/config/events.js`, rendu strict
  le 2026-12-18). Le banc neutralise le système de catastrophes lui-même (`disasters: false`).
- Défauts de jeu corrigés le 2026-12-18 : une maison démolie gardait son épargne à la banque (l'intérêt annuel faisait échouer le règlement), et ses marchés en attente restaient à
  l'entrepôt (le cycle commercial échouait).

**Ordre des tâches de P1 qui restent** (chacune se termine par un test de parité ou une vérification, puis un commit si le joueur le demande) :
1. Fait : banc, rejeu et référence de 30 jours.
2. Fait (2026-12-18) : `pnpm catalog:export` écrit `catalogs/anoria-catalogs.json` (`scripts/catalog/`), comparé au catalogue chargé par `tests/parity/catalogExport.test.js`.
   Les montants et taux y sont tels que déclarés : le noyau Rust les convertit avec la même règle que `fixedPoint.js`.
3. Fait. Passer les montants en centimes entiers et les taux en dix-millièmes dans le JS de référence (§7, règles de P1) : les arrondis au centime
   en ligne de la simulation passent par `src/shared/money/roundToCentime.js` (fait le 2026-12-18, même expression, aucun montant changé) ; la chaîne des prix, les droits et la marge d'import et la TVA calculent sur
   entiers (`src/shared/money/fixedPoint.js`, 2026-12-18). Les taux déclarés de la comptabilité (cotisations, intérêts,
   impôts, subventions, partage d'une entreprise) aussi. Les ratios que le dix-millième déformerait (dividende,
   tiers reversé au chômage, parts achetées et cédées) sont des fractions exactes d'entiers (tranché le 2026-12-18). Le prix mondial (arrondi une
   fois, après la quantité) et les rendements (climat, effectif) aussi. L'indice
   mondial et le facteur climatique sont déjà gardés au millième dans les réglages (à écrire en entiers), et Rust les lit (pas de `exp`/`ln` côté Rust).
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

- **Tranché par le joueur (2026-12-20) : WebSocket**, et non une API REST. Le serveur tient l'horloge (vitesse, pause, plusieurs joueurs) et envoie les changements sans
  qu'on les demande. Le transport pèse peu sur la performance : le gain vient de l'état en mémoire, des diffs et d'un affichage qui ne redessine que ce qui a changé.
- Le client envoie des **commandes** (poser, démolir, changer une politique, injecter une aide, avancer, mettre en pause) et reçoit des **diffs** (un instantané à
  l'ouverture), jamais la ville ou le journal entiers à chaque tour. Un tour est un jour : pas de contrainte de temps réel, pas de prédiction côté client à écrire.
- **Les messages sont indépendants du transport** : les mêmes commandes, diffs et refus passent par WebSocket avec le serveur, ou par un Web Worker en solo hors-ligne (P7).
- **Quelques routes HTTP** seulement pour ce qui s'y prête : créer ou charger une partie, exporter.
- **JSON d'abord** (plus facile à déboguer), binaire (MessagePack ou bincode) si une mesure montre que l'encodage pèse ; un numéro de version du protocole refusé s'il est inconnu.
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
| P5 | **Bascule du client** (commandes et diffs) ; le JS de simulation reste un mode au choix, son retrait est ouvert (tête du document) | comparer les modes en direct |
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
