# De la tente à la maison

Construit le 2026-12-26. Ce document explique la règle et ses raisons ; le plan d'origine, avec ce qui a été décidé par le joueur, est dans `TENTS_AND_HOUSES.plan.md`. Les chiffres vivent dans
`HousingFinanceCatalog.js`, `FiscalRateCatalog.js` (réglages de départ), `ConstructionSiteCatalog.js` et `ImmigrationCatalog.js`. Ce sont de premières valeurs, calculées et pas encore jouées.

## En une phrase

**Une tente est gratuite, une vraie maison se paie** : le joueur décide à qui il confie l'argent, et avec quel risque.

## La tente

- C'est une maison de **niveau 0** (`TENT_LEVEL`), bâtie par les fondateurs, habitée tout de suite, pour les trois catégories.
- Elle n'ouvre que les métiers indispensables. On y est plus fragile, et elle compte contre le prestige (`realHomes`).
- Ni loyer, ni taxe d'habitation, ni coopérative, ni niveau 2. Y vivre ne fait jamais partir personne : sans argent, une tente reste une tente, et le jeu continue.

## La vraie maison

Son commerce ne tourne que si quelqu'un y habite (`hasMakers`, `houseLevel.js`) : vide, elle n'achète, ne fabrique et ne transforme rien. Ce qu'elle avait commencé attend les habitants suivants.

- Un chantier de professionnels prend la **place** de la tente (`replaces`) ; les habitants y restent jusqu'à la livraison. Il coûte environ 218 € : 40 € de terrain, versés à la ville, et 178 € de travaux.
- Le chantier dit **qui paie** (`payer`, `null` : la ville) et la part de la ville (`subsidyPercent`), figés à la commande. Il est facturé jour après jour.

| Qui paie | Propriétaire | Le risque |
|---|---|---|
| La SCI, avec un capital de la ville | la SCI | l'apport ne revient pas au Trésor |
| La SCI, avec ses bénéfices gardés | la SCI | aucun pour la ville ; les fondateurs vivent avec moins |
| Les habitants, avec un prêt de la ville | les habitants | trois mensualités manquées : habitants et argent perdus |
| Des arrivants riches | eux | ils partent avec leur fortune si la ville déçoit |

**À qui est une maison** se lit dans le journal (`info_house_title`, `HouseTitlePolicy.js`) : sans titre, elle est à la SCI. Une maison revenue à la ville loge ses habitants sans loyer jusqu'à ce qu'elle soit cédée.

## Le prêt

- L'**enveloppe** (`mortgageFund`) est un réglage. Ce qui en est prêté se déduit du journal (2748, et 6542 pour les pertes). La part pas encore prêtée est retirée de ce que la ville peut dépenser : le HUD montre
  l'argent **disponible**, et le résumé du budget dit ce qui est bloqué.
- Un groupe signe s'il a touché un salaire deux mois de suite et si la mensualité ne dépasse pas la part de son revenu que le joueur fixe (`HousingLoanOfferPolicy.js`).
- La mensualité est payée en entier ou pas du tout. **Trois manquées de suite** : tout le foyer part (`mortgageUnpaid`), son argent rembourse ce qu'il peut, la ville perd le reste et récupère la maison vide.
- Le joueur peut reporter trois mensualités : le prêt dure plus longtemps.
- **Le cercle dangereux est voulu** : des impayés font partir des habitants, donc des impôts et des ventes, donc des emplois. L'écran dit ce que coûte l'argent de la ville, combien de prêts sont en retard et combien
  d'emprunteurs n'ont qu'un salaire, pour que ce soit un risque pris et non subi.

## La SCI

- L'apport de la ville est une **participation** (`company_capital_paid`, aucune part), pour ne garder qu'une forme simple à expliquer.
- Elle garde la part de bénéfice que le joueur fixe (`ownerRetentionRate`), 0 % au départ.
- « Chercher des locataires » : quelqu'un sans emploi part comme un explorateur, payé par elle (`tenant_search_pay`), pour **une** maison précise (`expedition.placeId`).

## Les arrivants riches

Des riches sont un **pari sur la ville** : ils paient tout eux-mêmes, mais exigent un niveau de vie et un métier.

- **Ils viennent** à partir du prestige 4, un groupe sur dix, puis sept, puis quatre (`wealthyEvery`), et seulement s'il existe une **vraie maison vide** où tout est réuni pour atteindre vite le niveau 3
  (`WealthyHomePolicy.js`). Sinon, c'est un groupe ordinaire qui vient. Une maison vide ne consomme rien et ne dit donc pas si elle serait bien servie : la route et l'entrepôt se lisent sur elle, les besoins et les
  services aussi chez les voisins habités, à 8 cases au plus.
- **Ils achètent** la maison comptant, à la SCI ou à la ville. Leur fortune (`immigration_fortune`) vient de l'étranger et passe par la banque centrale.
- **Ils refusent les basses besognes** : seuls les métiers ouverts par une maison de niveau 3 leur conviennent (`wouldWorkAs`). En attendant, ils vivent de leur fortune : ni chômage, ni cueillette, ni chantier, et ils ne
  comptent pas comme chômeurs. Une maison qui redescend perd ces métiers, comme toute maison.
- **Déçus, ils repartent tous** avec ce qui leur reste (cause `disappointed`) : six mois sans atteindre le niveau 3, ou six mois à ce niveau sans que l'un d'eux ait un métier, ou dès que la fortune passe sous 100 € sans
  métier. Le compte (`awaiting`) repart quand l'attente change. Leur maison revient à la ville.
- Personne d'autre ne s'installe chez eux : à six, leur maison ne dépasse pas le niveau 3.

**Pourquoi** : une première version les laissait vivre sans rien faire tant que la fortune durait. Ils n'apportaient alors aucun choix au joueur.

## Où c'est

- Écran : Administrateur, « Maisons et SCI » (`admin/housing/`) ; fiche d'une maison, bouton « Vraie maison » ou « Propriété » (`housing/houseDeedModal.js`). Les deux passent par `housingDesk.js`.
- Dépêches de guidage : `housingGuidance.js`, chacune une fois.
- Le joueur commande dans le navigateur (JS seul). Ce qui se joue tout seul existe des deux côtés : `sites.rs`, `mortgages.rs`, `immigration.rs`, comparés par les scénarios `sites`, `town`, `producer` et `ledger`.

## Limites à lever

- La SCI ne reçoit de la ville ni prêt ni capital avec dividende.
- Les prêts viennent de la ville seulement, pas d'une banque.
