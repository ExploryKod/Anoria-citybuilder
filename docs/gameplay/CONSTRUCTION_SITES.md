# Les chantiers et l'entreprise de construction

Un bâtiment posé n'est pas debout : c'est un **chantier** qui avance chaque jour. Les fondateurs bâtissent les premières maisons ; tout le reste passe par une entreprise, le **dépôt de chantier**
(`BuildersYard`), avec ses salariés, sa cour et ses comptes. Les chiffres sont dans `src/shared/construction-catalog/ConstructionSiteCatalog.js` (les chantiers) et dans `employment.siteCrews` de
`BuildersYard` (`buildingEconomy.js`), lus par le jeu et par le serveur Rust (`node scripts/catalog/exportCatalogs.mjs` après un changement, puis redémarrer le serveur). Aucun n'est écrit ailleurs.

## Régler les délais et les prix

- Durée ≈ travail du chantier ÷ (bâtisseurs × `BUILDER_DAILY_WORK`). Le travail est `work` + `workPerTile` × cases, plus `HAUL_WORK_PER_UNIT` par unité de bois ou de pierre à apporter.
- `maxBuilders` : le nombre de bâtisseurs qui peuvent travailler ensemble. `SITE_GATHERING_RANGE` : jusqu'où ils cherchent.
- **Devis** (`siteQuoteOf`) = prix du bâtiment au catalogue + journées de travail au tarif `monthlyRate` du genre de chantier. Le prix seul (10 à 30 €) ne paierait pas les salaires : l'entreprise ferait
  faillite à chaque petite maison. `monthlyRate` doit rester au-dessus du salaire et des cotisations d'un bâtisseur, sinon l'entreprise perd de l'argent en travaillant.
- `SITE_KIND_BY_CATEGORY` et `SITE_KIND_BY_TYPE` disent le genre de chantier de chaque bâtiment ; `null` : il est debout tout de suite (routes, nature, décoration, campement).

## Qui bâtit

| Qui | Bâtiment | Ce qu'il bâtit | Payé par |
|---|---|---|---|
| Bâtisseurs-amateurs (fondateurs) | aucun | les **tentes** des trois catégories, les dépôts de chantier | personne |
| Bâtisseurs artisans | dépôt, niveau 1 (un enclos) | les mêmes, et tout ce qui est simple | le dépôt |
| Bâtisseurs du BTP | dépôt, niveau 2 (un atelier) | les gros chantiers | le dépôt, plus cher |

- Les fondateurs prennent les places d'abord, et leur part n'est jamais facturée. Ils peuvent bâtir un dépôt parce que, sans cela, personne ne pourrait bâtir le premier.
- **Le joueur choisit qui vient** (`withCompany`, sur la fiche du chantier) : ce que les fondateurs savent bâtir leur est réservé au départ, donc gratuit. S'il fait venir l'entreprise, elle prend les places
  qu'ils laissent et facture sa part : c'est plus rapide. Un chantier réservé aux fondateurs n'ouvre aucun poste au dépôt. Sans ce choix, un chantier commencé gratuitement devenait payant tout seul.
- **Le niveau n'est pas acheté** : le dépôt est au niveau le plus haut dont on trouve les organisateurs dans la ville. Il redescend s'ils partent.

Une **vraie maison** prend la place d'une tente : c'est un chantier de professionnels, payé par la SCI ou par ses habitants ([TENTS_AND_HOUSES.md](TENTS_AND_HOUSES.md)).

## L'embauche

- **2 organisateurs fixes** (`workerNeed`). Sans un organisateur au travail, le dépôt n'embauche pas et aucun de ses chantiers n'avance.
- **Les bâtisseurs suivent les chantiers ouverts** : autant de postes que les chantiers ont de places, partagés à parts égales entre les dépôts, avec `maxBuildersPerSkill` par métier et par dépôt.
- **Un poste ouvert dure jusqu'à la paie** (`crewFloor`) : sans cela, un bâtisseur qui a travaillé 20 jours et dont le chantier finit le 21 ne serait jamais payé, car la paie lit les postes du premier jour du mois.
- Les métiers sont comptés à part (`employees.crews`), parce qu'ils n'ont pas le même salaire. Les autres champs de l'emploi restent des totaux.
- Seuls les artisans sont embauchés. Le chômage des autres catégories aura ses propres remèdes.

## Une journée

1. Les organisateurs remplissent la cour avec le bois et la pierre de la nature proche (`unitsPerOrganiser` chacun, jusqu'à `yardGoods`). Cela ne coûte rien.
2. Chantier après chantier (par boîte de priorité, 1 d'abord, puis le plus ancien) : les fondateurs, puis chaque dépôt. Les biens de la cour arrivent d'abord, puis ceux de la nature autour du chantier
   (jamais une pièce plantée), puis ceux achetés à un entrepôt, avec l'argent de l'entreprise (celui de la ville pour les fondateurs).
3. L'entreprise **facture le travail du jour**, payé aussitôt. Si la ville ne peut pas payer, l'entreprise n'envoie personne ce jour-là.

Un jour n'est travaillé qu'une fois (`workedTurn`) : une pose en cours de journée rejoue la simulation, pas les chantiers. Un chantier compte dans les limites (un seul par hameau, tant par entrepôt), mais
ne sert pas de bâtiment requis tant qu'il n'est pas fini. C'est une donnée à part (table `constructionSites`) : les autres systèmes ne voient que des bâtiments finis.

**Commander** ne coûte rien ce jour-là, mais la ville doit avoir de quoi payer ce qui reste à facturer sur tous ses chantiers. **Annuler** : ce qui est facturé est perdu, le reste du devis n'est pas demandé, et les
matériaux pas encore utilisés vont aux autres chantiers.

## L'ordre des chantiers

Chaque chantier est dans une boîte de priorité, de 1 (servi en premier) à `SITE_PRIORITY_BOXES`, `DEFAULT_SITE_PRIORITY` au départ. Le joueur les range dans l'écran Travail, onglet **Chantiers**, ouvert aussi par la
fiche d'un dépôt et par celle d'un chantier.

## Ce qu'on voit sur la carte

- **Les trajets** : le chantier garde d'où vient chaque unité du dernier jour (`trips`, écrit par le JS et par le serveur). Le bâtisseur va à cet arbre, ce rocher, cet entrepôt ou cette cour, et revient l'unité dans
  les mains (`TaskPeopleController.js`). Une unité demande une journée (`HAUL_WORK_PER_UNIT` = `BUILDER_DAILY_WORK`) : c'est ce qui laisse le temps de le voir. Le travail de construction a été réduit d'autant, donc la
  durée et le devis d'un chantier n'ont pas changé.
- **Les tas** : une bûche ou une pierre par unité pas encore utilisée, dix au plus par tas (`siteWorks.js`, `siteGoodsAssets.js`).
- **Le pourcentage** : le calcul est fait une fois par jour ; l'étiquette glisse de l'ancien chiffre au nouveau pendant la journée qui suit et ne le dépasse jamais.

## Les comptes

- **La ville** : factures, matériaux achetés pour les fondateurs et matériaux pris dans la nature (à `SITE_GOOD_VALUES`, production immobilisée, 722) vont en immobilisations en cours (231). À la livraison, tout
  passe au compte du bâtiment (`od_site_delivered`), et l'amortissement ne commence qu'alors ; à l'annulation, c'est une perte (675).
- **L'entreprise** : ventes en « Travaux » (704, `works_revenue`), achats de matériaux, salaires par métier, cotisations, entretien, impôt. Capital de fondation, crédit, dettes et faillite comme toute entreprise.

## Où c'est

`DepotStaffingPolicy.js` (les postes), `SiteWorkforcePolicy.js` (qui travaille), `SiteWorkPolicy.js`, `WorkConstructionSites.js`, `SiteMaterials.js`, `RecordSiteCosts.js`, `payrollCrewsOf` ; côté serveur
`depots.rs`, `sites.rs`, `employment.rs`, `producer.rs`. Le serveur joue la journée, le navigateur livre le bâtiment. Comparés par les scénarios `sites`, `town` et `producer` de `tests/parity`.

## Limites à lever

- Les routes de pierre et de macadam se posent encore d'un coup, sans entreprise.
- Les travaux sont facturés sans TVA.
- Un seul client : la ville. Les autres entreprises ne commandent pas de travaux.
- En multijoueur, les autres voient le bâtiment quand il est livré, pas le chantier.
- Les chiffres sont des premières valeurs, pas encore réglées en jouant.
