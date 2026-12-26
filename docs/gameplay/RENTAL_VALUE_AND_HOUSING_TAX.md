# Valeur locative, loyers et taxe d'habitation

Décidé et construit le 2026-12-25. Ce document explique la règle et ses raisons ; les chiffres vivent dans les catalogues cités.

## En une phrase

**La maison évolue → sa valeur locative monte → son loyer et sa taxe d'habitation montent.**

## La valeur locative

- C'est ce que vaut une maison, par an, pour qui l'habite. Elle est fixée par le **niveau** de la maison : `rentalValue`, dans `socialCategoryCatalog.js`, à côté de `maxPopulation`.
- Premières valeurs, à régler en jouant : **100 € par place**, soit 600 € au niveau 1, 1 200 € au niveau 2, jusqu'à 3 600 € au niveau 6. La maison des fondateurs, qui loge six personnes à tout
  niveau, vaut 600, 750 puis 900 €.
- Elle se **déduit** (`rentalValue.js`, `rental_value` dans `people.rs`), elle n'est écrite sur aucune maison. Un niveau sans valeur est une erreur, jamais un zéro.

## Les loyers

- Loyer d'une maison = **une part de sa valeur locative** (`rentYield`, 8 % par an, `LegalFormCatalog.js`), qui fait vivre les fondateurs, **plus sa part des charges** du propriétaire.
- Les charges : l'entretien de toutes les maisons, vides comprises, moins la subvention du hameau. Elles sont **partagées entre les maisons louées selon leur valeur locative** (`rentQuoteOf`, `RentPolicy.js` ;
  `rentals`, `month_end_inputs.rs`). Avec la subvention par défaut (tout l'entretien), elles sont nulles : il reste la part de la valeur locative.
- Exemple, sans charges : 4 € par mois au niveau 1, 8 € au niveau 2, 24 € au niveau 6. Une maison qui évolue rapporte plus.
- **Les fondateurs ne se paient pas de loyer** et entretiennent eux-mêmes leur maison (entretien 0) : au premier jour, rien ne sort de la caisse.
- Pourquoi (2026-12-25) : les loyers ne couvraient que l'entretien, déjà subventionné, donc ils valaient zéro. Les fondateurs vivaient d'un traitement versé d'office à chacun, même au chasseur-cueilleur. Le hameau
  ne paie plus que ceux qui tiennent une **fonction publique**, percepteur ou banque centrale (`foundersInOffice`, `founders_in_office`, réglage `administratorStipend`). Les autres vivent de la cueillette, puis
  des loyers que leur société leur distribue.
- **La ville en paie une part, l'aide au logement** (`housingAidRate`, 100 % au départ, réglable) : le foyer ne doit que le reste. Quand le Trésor est vide, c'est la ville qui doit, jamais le foyer.
- Le loyer du local d'une coopérative ne suit pas la valeur locative : il reste sa part de l'entretien.

## L'encadrement des loyers

- Le plafond est un **pourcentage de la valeur locative, par an** (`rentCapRate`, 4 % par défaut), et non plus un montant par maison : un montant unique n'aurait touché que les belles maisons.
- Le loyer mensuel ne dépasse donc pas `valeur locative × plafond ÷ 12`. Ce que le plafond empêche de couvrir est la perte du propriétaire.
- À 4 %, il réduit de moitié ce que les fondateurs demandent pour eux (8 %).

## La taxe d'habitation

- Elle remplace l'« impôt citoyen » (25 € par habitant), qui n'existe pas dans la réalité.
- Chaque **novembre**, les habitants d'une maison paient `valeur locative × taux` (arrondi à l'euro). Le taux est réglé par le joueur (`housingTaxRate`, 25 % par défaut ; facile 40 %, difficile
  15 %, extrême 5 %).
- **Exonérées** : les maisons de niveau 1, qui vivent de leur terre, et les maisons vides (c'est l'occupant qui doit la taxe).
- Le nombre d'habitants ne compte pas : une maison à moitié pleine paie autant qu'une pleine.
- Elle est assise sur la **valeur locative et non sur le loyer payé** : c'est la règle réelle, et plafonner les loyers ne prive pas la ville de recettes.
- Elle n'est levée que si un fondateur est percepteur, et la faim des fondateurs en réduit le taux levé (`PLAN_CONSTRUCTION_SITES.md`).
- Recette : au taux par défaut, 25 € par place, contre 25 € par habitant avant. Une maison de niveau 2 paie 300 € par an : autant qu'avant quand elle est pleine, le double quand elle est à moitié
  pleine. Dans la ville de départ (66 habitants, 6 maisons taxées), cela fait 1 688 € contre 1 650 €.

Dans le journal : `housing_tax` pour la ville (M57, 73111 « Impôts directs locaux ») et `housing_tax_paid` pour chaque maison (447). Code : `HousingTaxPolicy.js`, `CollectHousingTax.js`,
`housing_tax.rs`. Compétence qui la perçoit : `perception_th`.

En France, la taxe d'habitation ne subsiste depuis 2023 que pour les résidences secondaires : le jeu garde la forme d'avant, quand toutes les maisons la payaient.

## Où le joueur le lit

- Fiche d'une maison, onglet **Évolution** : sa valeur locative, et celle du niveau suivant.
- Fiche du campement, onglet **Entreprises** : le loyer de chaque locataire et le total.
- Administration : le taux dans **Taxes**, le plafond et les loyers demandés dans **Salaires**.

## Pour plus tard

- La valeur du **quartier** (école, commerces, pollution) pourrait s'ajouter à celle du niveau.
- Une **taxe foncière**, due par le propriétaire, pourrait compléter la taxe d'habitation.
