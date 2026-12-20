# Plan — les chantiers, les fondateurs et la terre

Décidé le 2026-12-20, rien n'est construit. Règle de méthode (`CLAUDE.md`, « Go straight to the target design ») : on construit sur la cible, sans chemin provisoire,
et on suit l'ordre des dépendances ci-dessous sans s'arrêter à chaque étape.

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
8. **Constructeur, métier futur** : une compétence appartient à une seule catégorie sociale (règle du projet).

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
3. **5 fondateurs** au départ (valeur de départ du catalogue, réglable).

4. **Les ouvriers passent par le moteur d'emploi** : un chantier est un poste de travail comme un autre, avec une particularité : **seuls des inoccupés le prennent, et seulement
   s'ils sont nourris**. Les 5 fondateurs sont les seuls dispensés d'être nourris ; ils restent **identifiables** dans le jeu (statut propre, lisible sur leur fiche).
5. **Le départ à zéro vaut pour toutes les parties** : une seule règle, toute construction passe par un chantier. La ville de départ actuelle garde ses bâtiments finis
   et reçoit ses fondateurs ; les missions aussi.

6. **L'entreprise de chantier** (maison d'artisans de niveau 2) : elle **recrute automatiquement des chômeurs** quand il y a des chantiers, puis les **libère** (retour au
   chômage) quand ils sont finis. Avant elle, seuls les 5 fondateurs construisent ; après elle, le travail est celui d'une entreprise, avec ses salaires au journal (PA) payés
   par le client du chantier (la ville ou une entreprise), qui lui achète le travail. Lancer de grands chantiers fait donc baisser le chômage (effet keynésien) par les flux
   d'argent déjà existants : salaires, cotisations, consommation des ménages, allocations chômage économisées. Il n'y a pas de règle spéciale à écrire pour l'effet.
   Conséquences : le besoin en ouvriers de cette entreprise **n'est pas fixe** (il suit les chantiers ouverts, plafonné par les chômeurs disponibles) ; un chantier peut attendre
   faute d'ouvriers ; l'entreprise est une entreprise comme les autres (capital de fondation, crédit, difficultés de trésorerie), payée par étapes d'avancement pour ne pas se
   mettre en difficulté entre la commande et la livraison.

7. **Qui l'entreprise peut embaucher** : tous les chômeurs nourris, toutes catégories sociales. Les postes de manœuvre du chantier ne demandent **aucune compétence** (c'est ce
   qui les rend ouverts à tous ; la règle « une compétence, une catégorie » ne s'applique pas à un poste sans compétence). Un éventuel chef de chantier demanderait, lui, une
   compétence accordée par la seule maison d'artisans de niveau 2. À vérifier dans le moteur d'emploi : un poste sans compétence n'y existe peut-être pas encore, et les
   écrans de chômage par catégorie devront dire à qui ces postes sont attribués.

8. **Le noyau permanent de l'entreprise de chantier : 2 artisans, avec la compétence `constructeur`.** Compétence nouvelle, à un seul niveau, accordée par la seule maison
   d'artisans de niveau 2 (aujourd'hui `artisanat` et `energie` y sont accordées : `socialCategoryCatalog.js`), donc une catégorie, comme la règle l'exige. Ces 2 postes sont fixes
   et déclarés au catalogue comme ceux de toute entreprise (`workerNeed: 2`, `requiredSkill: 'constructeur'`) : le moteur d'emploi actuel les sait pourvoir. Seule la part des
   manœuvres (point 7) est variable. Sans ces 2 artisans l'entreprise ne mène aucun chantier, et ne peut donc pas embaucher de manœuvres.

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
