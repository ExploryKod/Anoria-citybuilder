# Plan — les chantiers, les fondateurs et la terre

Décidé le 2026-12-20. Construit : le campement des fondateurs au premier jour (2026-12-25), la nourriture sauvage de la carte (2026-12-25), le chemin de terre gratuit (2026-12-25), les chantiers des bâtiments (2026-12-25 : règles et chiffres dans `CONSTRUCTION_SITES.md`). Règle de méthode (`CLAUDE.md`, « Go straight to the target design ») : on construit sur la cible, sans chemin provisoire,
et on suit l'ordre des dépendances ci-dessous sans s'arrêter à chaque étape.

## Les postes des fondateurs (2026-12-25, construit)

- Les fondateurs (nom donné partout aux anciens « administrateurs ») ont leur onglet dans la section Travail, avec trois postes : **chasseur-cueilleur**, **bâtisseur-amateur**,
  **percepteur** (`FounderPostCatalog.js`). Mêmes cases de priorité et mêmes limites que les bâtiments, rangées au même endroit (`employmentStaffing` du hameau) ; chaque poste peut
  les prendre tous les 6. Une partie commence avec les 6 chasseurs-cueilleurs, et la première dépêche invite à les répartir.
- Qui est où se **déduit** (`FounderPostPolicy.js`, `founders.rs`) : jamais écrit. Les nommés à la banque centrale sont pris d'abord. Un poste vide n'est pas un poste à pourvoir.
- **Percepteur** : sans un fondateur à ce poste, aucun impôt n'est levé (JS et serveur Rust). La ville de départ en a un.
- **Chasseur-cueilleur** : nourrit les fondateurs (section suivante). **Bâtisseur-amateur** : bâtit les maisons des artisans (`CONSTRUCTION_SITES.md`).

## Trois bâtisseurs, une compétence chacun (décidé le 2026-12-25)

| Nom | Compétence | Qui | Ce qu'il bâtit |
|---|---|---|---|
| **Bâtisseur-amateur** | `construction-amateur` | les fondateurs | les maisons des artisans et les dépôts de chantier, et rien d'autre |
| **Bâtisseur-artisan** | `construction-simple` | les artisans, niveau 1 | les maisons des artisans (avec les fondateurs), les bâtiments simples (bois, pierre) et la route de pierre |
| **Bâtisseur du BTP** | `btp` | les artisans, niveau 2 | les gros chantiers et le macadam ; tous les métiers du BTP |

C'est ce qui répond à « qui bâtit la première maison ? » : les fondateurs bâtissent les premières maisons des artisans, qui bâtissent ensuite les suivantes avec eux et tout le reste. Si les artisans partent, les fondateurs peuvent
recommencer. C'est construit : `SITE_KINDS` dit les compétences de chaque genre de chantier, et la fiche du chantier dit au joueur qui peut le bâtir.

## La faim des fondateurs (2026-12-25, construit)

Règles (`FounderHungerPolicy.js`, `FeedFounders.js`, `founders.rs`), chiffres dans `FounderHungerCatalog.js`, à régler en jouant :

- **Un repas par fondateur et par jour**. Un panier nourrit une personne un mois, donc il vaut autant de repas qu'un mois a de jours.
- **D'abord la cueillette**, ensuite les paniers que le **marché** a livrés à leur maison (la livraison et le paiement sont ceux de toute maison ; seule la consommation est quotidienne).
- Un chasseur-cueilleur bien nourri rapporte **4,4 repas par jour** : deux suffisent pour six. Il prend la nourriture sauvage **de saison**, à **12 cases** du campement au plus, la plus
  proche d'abord. La réserve s'arrête à **4 mois** de repas par fondateur, de quoi passer une saison qui ne donne rien (au printemps il n'y a que le poisson).
- **Chaque fondateur a son compteur** de jours sans manger ; le plus affamé mange le premier ; un repas efface **3 jours**.
- La faim **affaiblit sans arrêter** : 100 % du travail jusqu'à 2 jours, **50 %** dès 3 jours, **25 %** dès 15 jours. Cela vaut pour la cueillette et pour les impôts (seule cette part des
  taux est levée). C'est la moyenne des fondateurs qui compte, pas celle de chaque poste.
- **30 jours** sans manger : il meurt, les autres perdent la foi et abandonnent la ville, **la partie est perdue**. Seulement si le réglage « On peut perdre la partie » est activé (page Paramètres, avant la partie, puis figé). Ils ne meurent de rien d'autre.
- Pas de spirale sans issue : six cueilleurs à 25 % rapportent encore plus que six repas, tant qu'il reste de la nourriture sauvage à portée.

- **Chaque aliment est compté à part** (réserve, rapporté, mangé) : la fiche du campement, onglet Ressources, dit ce qui a été mangé au dernier jour et ce qu'il reste. Un repas est fait de ce dont il y a le plus.

Non fait, connu : la nourriture de la réserve ne se gâte pas.

## Le jeu voulu

- La partie commence **sans maison** : le maire et les fondateurs arrivent sur la carte et se l'approprient (droit du premier arrivant, si personne n'y est).
- La première maison (« du maire », en réalité celle des fondateurs) est la **première commande de construction**. Elle se bâtit avec le bois et la pierre de la carte.
- Tout bâtiment et toute route est un **chantier** : il faut des constructeurs libres, des biens livrés sur le site, et de l'argent. Sans outil, on construit lentement.
- Plus l'asset est grand, plus il demande de travail. Le joueur répartit les ouvriers entre les chantiers (nombre voulu, priorité, plusieurs groupes en parallèle).
- Le site est visible : un emplacement réservé, teinté, un tooltip qui dit ce qu'il deviendra, ce qui lui manque et son **pourcentage** d'avancement, qui monte sous les yeux du joueur.
- La maison des fondateurs **loue ensuite toute la terre** aux arrivants. Ceux-ci ne sont pas fondateurs : ils arrivent plus tard, on les voit arriver.
- Plus tard : assets 3D (caisses, bûches, pierres), outils et machines qui accélèrent le travail.

## Principes

1. **Le chantier est une donnée à part** : sa propre table, jamais un bâtiment à moitié fini. Tous les autres systèmes (accès à la route, approvisionnement, emploi, habitants,
   import du serveur Rust) ne voient que des bâtiments finis, donc ne changent pas. La fin du chantier crée le vrai bâtiment par le chemin de pose actuel.
2. **Pourcentage dérivé** : travail fait ÷ travail total, jamais stocké. Le travail est en nombres entiers.
3. **Une route tracée est un seul ordre** qui avance tuile par tuile, pas autant de chantiers que de tuiles.
4. **Les biens passent par la chaîne d'approvisionnement** dès la première ligne, côté JS et côté Rust (le serveur joue l'approvisionnement) : le chantier en est un
   consommateur, il n'a pas de livraison privée. Les besoins d'un type de bâtiment sont déclarés dans le catalogue.
5. **Le jeu est l'horloge** : la durée se compte en tours, jamais en millisecondes. Un chantier ne se termine que lorsque le travail est fait *et* que l'asset est prêt
   (c'est le temps de chantier qui absorbe la latence des assets 3D et les courses critiques d'affichage).
6. **Comptabilité** : la dépense est inscrite en immobilisations en cours (231) et passe au compte de l'immobilisation à la fin ; l'amortissement ne démarre qu'alors.
   Le bois et la pierre pris sur la carte sont valorisés à un prix de référence (production immobilisée) — *à confirmer, voir plus bas*.
7. **La terre** : le propriétaire est lu du journal et des bâtiments (registre dérivé). Le loyer foncier des fondateurs est un cas du système unifié de dividendes
   (`project_unified_dividends_owner_system`), pas un correctif du loyer actuel.
8. **Trois métiers de bâtisseur**, un par compétence, chacune à une seule catégorie sociale (tableau plus haut). Reste à faire : l'entreprise de construction (postes fixes et manœuvres).

## Ordre des dépendances

1. **Le cœur du chantier** : table des chantiers (type, position, rotation, travail total du catalogue, travail fait, priorité, ouvriers voulus, besoins en biens), système
   quotidien du travail, affectation des ouvriers, ordre de construction, annulation, fin qui crée le bâtiment. Le placement réserve l'empreinte.
2. **L'affichage des chantiers** : emplacement teinté (la teinte instanciée du tracé des routes), tooltip (nom du catalogue, besoins, pourcentage), préchargement de l'asset
   à la commande, remplacement par le vrai mesh à la fin.
3. **Les biens du chantier** : besoins par type déclarés dans le catalogue, chantier consommateur de la chaîne d'approvisionnement (JS et Rust), ressources de la carte
   (arbres, rochers qui s'épuisent) comme sources, attente visible dans le tooltip, écritures (immobilisations en cours, production immobilisée).
4. **Le départ à zéro** : la partie sans maison, les fondateurs (statut distinct des arrivants), la première commande, la prise de la carte, le tutoriel réécrit.
   Le prefab de départ reste fait de bâtiments finis ; vérifier ses champs stockés si le catalogue change (règle du prefab).
5. **La terre et le loyer** : propriété du premier arrivant, loyer foncier aux arrivants par le système de dividendes, fin de l'achat de terrain tel qu'il est.
6. **Les arrivants** : immigration visible (personnages qui entrent sur la carte), logés dans des maisons qui sont de nouveaux chantiers.
7. **Outils et machines** : multiplicateur de travail issu de biens du jeu, puis assets 3D (caisses, bûches, pierres).

## Ce que cela touche

- Catalogue : travail total par type (proportionnel à l'empreinte), besoins en biens, rôle de constructeur ; une seule source, comme `buildingEconomy.js`.
- Validation de pose (réserver l'empreinte), tutoriel, multijoueur (synchroniser les chantiers), export de la ville, serveur Rust (chantiers consommateurs).
- Interface : mobile d'abord pour le tooltip et la répartition des ouvriers.
- Performance : peu de chantiers × peu d'ouvriers, calcul négligeable ; le coût est l'affichage, déjà couvert par les calques instanciés.

## Décisions prises (2026-12-20, selon les recommandations)

1. Le bois et la pierre pris sur la carte sont valorisés à un **prix de référence** dans les comptes (production immobilisée).
2. La première maison ne coûte que du **travail et des matériaux** ; l'argent apparaît avec le premier loyer.
3. **6 fondateurs** au départ (valeur du catalogue, `foundingCamp` dans `buildingEconomy.js` ; 5 jusqu'au 2026-12-25). Ils sont là dès le premier jour, dans un **campement de tentes**
   posé au milieu de la carte, sans rien coûter. Ce campement *est* la maison des administrateurs à son premier niveau ; ses habitants se tiennent debout autour, au repos, jusqu'à ce
   qu'elle devienne une vraie maison.

4. **Les ouvriers passent par le moteur d'emploi** : un chantier est un poste de travail comme un autre, avec une particularité : **seuls des inoccupés le prennent, et seulement
   s'ils sont nourris**. Les 6 fondateurs mangent aussi (décidé le 2026-12-25, à la place de la dispense d'abord prévue) : la faim les ralentit sans les arrêter ; ils restent **identifiables** dans le jeu (statut propre, lisible sur leur fiche).
5. **Le départ à zéro vaut pour toutes les parties** : une seule règle, toute construction passe par un chantier. La ville de départ actuelle garde ses bâtiments finis
   et reçoit ses fondateurs ; les missions aussi.

**Les points 6 à 8 sont remplacés (2026-12-25)** par le dépôt de chantier, construit : un bâtiment dès le premier niveau d'artisans, des artisans seulement, 2 organisateurs fixes. Voir `CONSTRUCTION_SITES.md`.

6. **L'entreprise de chantier** (maison d'artisans de niveau 2) : elle **recrute automatiquement des chômeurs** quand il y a des chantiers, puis les **libère** (retour au
   chômage) quand ils sont finis. Avant elle, seuls les 6 fondateurs construisent ; après elle, le travail est celui d'une entreprise, avec ses salaires au journal (PA) payés
   par le client du chantier (la ville ou une entreprise), qui lui achète le travail. Lancer de grands chantiers fait donc baisser le chômage (effet keynésien) par les flux
   d'argent déjà existants : salaires, cotisations, consommation des ménages, allocations chômage économisées. Il n'y a pas de règle spéciale à écrire pour l'effet.
   Conséquences : le besoin en ouvriers de cette entreprise **n'est pas fixe** (il suit les chantiers ouverts, plafonné par les chômeurs disponibles) ; un chantier peut attendre
   faute d'ouvriers ; l'entreprise est une entreprise comme les autres (capital de fondation, crédit, difficultés de trésorerie), payée par étapes d'avancement pour ne pas se
   mettre en difficulté entre la commande et la livraison.

7. **Qui l'entreprise peut embaucher** : tous les chômeurs nourris, toutes catégories sociales. Les postes de manœuvre du chantier ne demandent **aucune compétence** (c'est ce
   qui les rend ouverts à tous ; la règle « une compétence, une catégorie » ne s'applique pas à un poste sans compétence). Un éventuel chef de chantier demanderait, lui, une
   compétence accordée par la seule maison d'artisans de niveau 2. À vérifier dans le moteur d'emploi : un poste sans compétence n'y existe peut-être pas encore, et les
   écrans de chômage par catégorie devront dire à qui ces postes sont attribués.

8. **Le noyau permanent de l'entreprise de chantier : 2 artisans, avec la compétence `btp`.** Compétence nouvelle, à un seul niveau, accordée par la seule maison
   d'artisans de niveau 2 (aujourd'hui `artisanat` et `energie` y sont accordées : `socialCategoryCatalog.js`), donc une catégorie, comme la règle l'exige. Ces 2 postes sont fixes
   et déclarés au catalogue comme ceux de toute entreprise (`workerNeed: 2`, `requiredSkill: 'btp'`) : le moteur d'emploi actuel les sait pourvoir. Seule la part des
   manœuvres (point 7) est variable. Sans ces 2 artisans l'entreprise ne mène aucun chantier, et ne peut donc pas embaucher de manœuvres.

## La nourriture sauvage (2026-12-25)

Construit : gibier (autour des arbres), baies (buissons), fruits (arbres fruitiers) et poissons (pièces d'eau) sont des dépôts de la carte comme le bois et la pierre, mais ils
**reviennent** : chaque mois de leur saison, lentement, sur la pièce qui les porte, sans dépasser ce qu'elle peut porter. Baies et fruits non pris sont perdus en hiver. Abattre un arbre
emporte son gibier. Saisons et vitesses : `WildFoodCatalog.js` ; quantités par pièce : `naturePropCatalog.js`. Le joueur lit ce qui reste dans l'onglet nature et sur la fiche de la pièce.
C'est le navigateur qui joue la repousse, dans les deux modes, comme les forêts plantées.

Les fondateurs la cueillent (section « La faim des fondateurs ») : ils respectent la saison (`gatheredIn`) et ne retirent jamais une pièce vidée. À faire le jour où un bâtiment en prélève :

- son prélèvement ne doit retirer une pièce que lorsque ses dépôts **qui ne reviennent pas** sont à zéro : aujourd'hui (`ProduceResource`, `harvest.rs`) elle part quand tout est à zéro, ce qui
  supprimerait un buisson vidé et garderait un arbre sans bois mais giboyeux ;
- une durée de conservation et un cycle de livraison par denrée, dès qu'elle est stockée.

## Le chemin de terre (2026-12-25)

Construit : deuxième outil de route, gratuit à poser et sans entretien, qui relie comme la route de pierre. Chaque pièce dit son outil (`roadTool`) et chaque outil sa qualité
(`roadGrade`) : une route de pierre tracée sur un chemin le remplace, jamais l'inverse. Un chemin qui croise une route de pierre change seulement la forme de la case de pierre, au prix de la pierre.

Trois routes, chacune remplaçant celle d'en dessous (`builtWithSkill`, `roadGrade`) :
- `DirtPath-001`, chemin de terre : gratuit, sans compétence ;
- `StonePath-001`, chemin de pierre (dalles du Nature Kit de Kenney) : `construction-simple`, compétence des artisans dès le niveau 1, 3 € la case et 2 € d'entretien ;
- `MacadamRoad-001`, route en macadam (l'ancien « Chemin de pierre », renommé) : `btp`, compétence des artisans au niveau 2, 5 € et 4 € d'entretien.

Une case déjà en pierre ou en macadam peut changer de forme sans la compétence. L'entreprise de construction demandera la même compétence `btp` (point 8).
Les trois routes forment le groupe « Routes » des artisans ; la dernière prise est celle du bouton rapide, gardée avec la partie (`gameSettings`/`quickRoad`).

À décider : ce qu'une meilleure route apporte de plus (rien aujourd'hui).

## Ce que le code actuel impose (lu le 2026-12-20)

- Pose : `PlaceBuildingAtTile` valide l'empreinte, paie (`PlaceBuildingWithPayment`, une dépense au journal) puis écrit la ligne du bâtiment et marque les tuiles. C'est ce chemin
  que la fin d'un chantier doit emprunter ; la commande, elle, paie et réserve l'empreinte sans écrire de bâtiment.
- Emploi : un poste est un bâtiment avec `employment.workerNeed > 0` et, pour la plupart, une route (`roadCount > 0`) ; la redistribution lit les maisons avec route. Un chantier n'a
  ni route ni maison : le moteur doit apprendre le poste de chantier (sans route, sans compétence de catégorie, réservé aux inoccupés nourris) et le serveur Rust, qui lit
  l'emploi, doit le connaître aussi.
- Les fondateurs sont des citoyens : ils ont besoin d'un logement de départ (un campement posé au démarrage, comme la maison du maire l'est aujourd'hui), sinon tout ce qui lit
  « un citoyen a une maison » (hameau, impôts, nourriture, import serveur) casse.
- Nature : les dépôts de la carte (bois d'un arbre, roche d'un rocher) sont déjà des faits du catalogue (`naturalResource`, `deposits`, `depositQueries.js`) et un rôle de bûcheron existe
  (`lumberjack`, `buildingEconomy.js`) : le ramassage des chantiers se lit de là, il ne s'invente pas.
