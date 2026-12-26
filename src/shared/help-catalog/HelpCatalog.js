import { LEVEL_FACTORS } from '../population/CityLevelCatalog.js';
import { EXPEDITION_MAX_GROUPS, PRESTIGE_LEVELS, WEALTHY_HOME_LEVEL } from '../population/ImmigrationCatalog.js';
import { CITY_MEAL_WORDS } from '../population/MealCatalog.js';

/**
 * The help behind the "?" of the screens (HelpButton.js): one catalog, hand-written, in the code. Nothing is stored in IndexedDB and nothing is generated: what
 * the player reads is chosen here, ahead of the events, and only the figures of the moment are filled in.
 *
 * An entry is `{ about, title, message, items?, figures?, states? }`:
 *   - `about`: what the "?" is about (its tooltip and its label for assistive technology);
 *   - `figures`: the live figures the text names, each with its kind (`euro`; `percent`, given as a ratio; `index`, three decimals), written `{name}` in the text. The caller gives
 *     every one of them, and nothing else: a missing or an unknown figure throws, and so does a figure no state of the entry writes (the test of the catalog), so a text and its
 *     figures cannot drift apart. A state may leave one out: its text need not name every figure of the entry;
 *   - `states`: the few situations the text is written for (a loss, a gain). The caller names the one the city is in; a text that is a `{ [state]: text }` object
 *     is read in that state, an item with a `when` is shown in that state only. A situation nobody wrote is not improvised: it is not a state of the entry.
 *     An entry with no `states` is the same whatever happens.
 *
 * Only what is not obvious has an entry (a term of accounting, a line whose size surprises); a line that says what it is has none. An account of the city's books
 * is `city.account.<number>`, so a line asks for it by its account (`helpIdOfAccount`). Adding a "?" is an entry here and a call on the screen, nothing else.
 */

/** @typedef {string | Readonly<Record<string, string>>} HelpText */
/** @typedef {{ label: HelpText, text: HelpText, when?: string | ReadonlyArray<string> } | { fragment: string }} HelpItem an item, or the name of a `FRAGMENTS` item shared by several entries (it names no figure) */
/** @typedef {{ about: string, title: string, message: HelpText, items?: ReadonlyArray<HelpItem>, figures?: Readonly<Record<string, 'euro' | 'percent' | 'index' | 'count' | 'text'>>, states?: ReadonlyArray<string> }} HelpEntry */

const LOSS_OR_GAIN = Object.freeze(['loss', 'gain']);

/**
 * Items several entries share, written once (an entry says `{ fragment: 'name' }`): a sentence that must be the same wherever it is read, so that changing it changes it
 * everywhere. A fragment names no figure: it is plain text.
 * @type {Readonly<Record<string, { label: string, text: string }>>}
 */
export const FRAGMENTS = Object.freeze({
  notTreasury: { label: 'Ce n’est pas la trésorerie', text: 'Un résultat compare des recettes et des dépenses ; la trésorerie est l’argent en caisse. Une ville peut avoir un bon résultat et peu d’argent (elle a investi), ou l’inverse (elle a emprunté).' },
  perYear: { label: 'Sur une année', text: 'Chiffre annuel : il agrège les mois écoulés, ramenés à une année quand la partie est jeune.' },
});

/** @type {Readonly<Record<string, HelpEntry>>} */
export const HELP = Object.freeze({
  // The balance sheet of the city: the Finances tab and the Patrimoine section read it the same way.
  'city.balanceSheet': {
    about: 'le bilan de la ville',
    title: 'Lire le bilan de la ville',
    message: 'Le **bilan** est une photo de la ville aujourd’hui.\n\nIl a **deux colonnes qui valent toujours la même somme** : à gauche ce que la ville **détient**, à droite **d’où cela vient** (ce qu’elle doit, l’argent qu’on lui a donné, ce qu’elle a gagné ou perdu).',
    figures: { assets: 'euro', liabilities: 'euro', cash: 'euro', result: 'euro' },
    states: LOSS_OR_GAIN,
    items: [
      { label: 'À gauche : {assets}', text: 'Tout ce que la ville possède : de l’argent, des bâtiments, des parts d’entreprises, ce qu’on lui doit. Seuls {cash} sont de l’argent disponible tout de suite : le reste est immobilisé.' },
      { label: 'À droite : {liabilities}', text: 'Les dettes de la ville, l’argent de départ qui lui a été donné, et son résultat. Les deux colonnes sont égales parce que chaque mouvement d’argent du journal est écrit des deux côtés.' },
      { when: 'loss', label: 'Perte : {result}', text: 'La ville a dépensé plus qu’elle n’a reçu depuis le début. La perte figure à gauche : c’est ce qui équilibre les colonnes.' },
      { when: 'gain', label: 'Résultat : {result}', text: 'La ville a reçu plus qu’elle n’a dépensé depuis le début.' },
    ],
  },
  'city.result.year': {
    about: 'le résultat de l’exercice',
    title: 'Résultat de l’exercice',
    message: {
      loss: 'La ville a **perdu** {result} cette année.\n\nSes **dépenses** (entretien, subventions, allocations, salaires) ont dépassé ses **recettes** (impôts, ventes, dividendes).',
      gain: 'La ville a **gagné** {result} cette année.\n\nSes **recettes** ont dépassé ses **dépenses**.',
    },
    figures: { result: 'euro' },
    states: LOSS_OR_GAIN,
    items: [{ fragment: 'notTreasury' }],
  },
  'city.result.previous': {
    about: 'les résultats des exercices précédents',
    title: 'Résultats des exercices précédents',
    message: {
      loss: 'Les années passées ont fait **perdre** {result} à la ville.\n\nSes **dépenses** ont dépassé ses **recettes**.',
      gain: 'Les années passées ont fait **gagner** {result} à la ville.\n\nSes **recettes** ont dépassé ses **dépenses**.',
    },
    figures: { result: 'euro' },
    states: LOSS_OR_GAIN,
    items: [{ fragment: 'notTreasury' }],
  },
  'city.result.total': {
    about: 'le résultat de la ville',
    title: 'Le résultat de la ville',
    message: {
      loss: 'Depuis le début de la partie, la ville a **perdu** {result}.\n\nSes **dépenses** (entretien, subventions, allocations, salaires) ont dépassé ses **recettes** (impôts, ventes, dividendes).',
      gain: 'Depuis le début de la partie, la ville a **gagné** {result}.\n\nSes **recettes** ont dépassé ses **dépenses**.',
    },
    figures: { result: 'euro' },
    states: LOSS_OR_GAIN,
    items: [
      { when: 'loss', label: 'Pourquoi à gauche ?', text: 'Une perte n’est pas un bien que la ville détient : elle est écrite à gauche pour que les deux colonnes du bilan soient égales.' },
      { fragment: 'notTreasury' },
    ],
  },
  'city.account.261': {
    about: 'les titres de participation',
    title: 'Titres de participation',
    message: 'La ville a mis {amount} dans le **capital des entreprises** qu’elle a fondées (capital de départ, aides).\n\nCet argent **n’est plus en caisse** : il est devenu des **parts d’entreprises**.',
    figures: { amount: 'euro' },
    items: [
      { label: 'Quand redevient-il de l’argent ?', text: 'Par les dividendes que les entreprises versent chaque janvier à leurs actionnaires, ou si la ville vend ses parts à la société immobilière (fiche de l’entreprise, « Aide de la ville »).' },
      { label: 'Le risque', text: 'Si une entreprise est liquidée, la ville récupère ce qu’elle a prêté avant tout ; le capital restant est perdu.' },
    ],
  },
  'city.account.1021': {
    about: 'les dotations',
    title: 'Dotations',
    message: 'Les {amount} que la ville a reçus à sa fondation : l’**argent de départ**, créé pour elle par sa banque centrale.\n\nCe **n’est pas une dette** : personne ne le réclame.',
    figures: { amount: 'euro' },
    items: [{ label: 'Pourquoi à droite ?', text: 'Parce que le bilan montre d’où vient ce que la ville détient. Cet argent a pu être dépensé ou placé : il reste inscrit ici comme origine.' }],
  },
  // The compte de résultat, and the balance of the accounts.
  'city.incomeStatement': {
    about: 'le compte de résultat',
    title: 'Lire le compte de résultat',
    message: 'Le **compte de résultat** raconte l’année.\n\nÀ gauche ce que la ville a **dépensé** (les **charges**), à droite ce qu’elle a **reçu** (les **produits**). La différence est le **résultat** de l’année.',
    figures: { charges: 'euro', products: 'euro', result: 'euro' },
    states: ['deficit', 'excess'],
    items: [
      { label: 'Charges : {charges}', text: 'Salaires, entretien, subventions, intérêts : tout ce qui est sorti de la caisse de la ville, ou qu’elle doit.' },
      { label: 'Produits : {products}', text: 'Impôts, ventes, dividendes, dotations : tout ce qui est entré, ou qu’on lui doit.' },
      { when: 'deficit', label: 'Déficit : {result}', text: 'Les charges dépassent les produits : la ville s’appauvrit cette année. Le déficit est ajouté côté produits pour que les deux colonnes soient égales.' },
      { when: 'excess', label: 'Excédent : {result}', text: 'Les produits dépassent les charges : la ville s’enrichit cette année. L’excédent est ajouté côté charges pour que les deux colonnes soient égales.' },
      { label: 'Un investissement n’est pas une charge', text: 'Le capital mis dans une entreprise, ou un prêt qu’on lui fait, est un placement : il ne figure pas ici mais au bilan.' },
    ],
  },
  'city.trialBalance': {
    about: 'la balance des comptes',
    title: 'Lire la balance',
    message: 'La **balance** liste chaque compte de la ville avec tout ce qui y a été débité et crédité depuis le début.\n\nC’est le **contrôle** de la comptabilité : le total des débits est toujours **égal** au total des crédits.',
    items: [
      { label: 'Débit et crédit', text: 'Ce ne sont ni des gains ni des pertes. Un débit est une écriture à gauche d’un compte, un crédit une écriture à droite ; chaque mouvement d’argent est écrit des deux côtés.' },
      { label: 'Solde', text: 'La différence entre les débits et les crédits d’un compte : débiteur s’il y a plus de débits, créditeur sinon.' },
    ],
  },
  // The global indices of the economy panel (EconomyPanel.js).
  'economy.gdp': {
    about: 'le PIB',
    title: 'Le produit intérieur brut (PIB)',
    message: 'Le **PIB** mesure ce que l’économie de la ville **produit en une année** : {gdp}.\n\nIl additionne ce que les entreprises ajoutent aux biens qu’elles achètent (leur **valeur ajoutée**) et les **salaires de la ville** (son administration).',
    figures: { gdp: 'euro' },
    items: [
      { label: 'À quoi il sert', text: 'Il mesure la taille de l’économie, et c’est la base de ce que les prêteurs acceptent de prêter à la ville : sa dette est plafonnée à une part du PIB.' },
      { fragment: 'perYear' },
    ],
  },
  'economy.gdpOrigin': {
    about: 'd’où vient le PIB',
    title: 'D’où vient le PIB',
    message: 'Le PIB est la **somme de deux parts**.\n\nLa **valeur ajoutée des entreprises** : ce qu’elles ont vendu, moins ce qu’elles ont acheté pour produire (matières, énergie…). Elle est **négative** quand elles achètent plus qu’elles ne vendent : une entreprise qui ne produit pas (faute d’ouvriers, par exemple) ne vend rien, mais paie encore son entretien.\n\nLes **salaires de la ville** (l’administration) : la ville ne vend rien, on compte donc ce qu’elle paie à ses propres salariés comme sa production. Les salariés des **entreprises** ne sont pas ici : leurs salaires sont déjà dans la valeur ajoutée de leur entreprise, on ne les compte pas deux fois.\n\nLes parts s’additionnent à **100 %**. Une part négative en fait dépasser une autre au-delà de 100 %.',
  },
  'economy.gdpPpp': {
    about: 'le PIB en parité de pouvoir d’achat',
    title: 'Le PIB en parité de pouvoir d’achat (PPA)',
    message: 'Le **PIB en PPA** corrige le PIB par les **prix** : il se demande ce que les habitants peuvent réellement **acheter**.\n\nIl est égal au PIB multiplié par le prix d’un panier de référence ailleurs, divisé par son prix ici.',
    items: [
      { label: 'Lecture', text: 'Si tout est moins cher ici qu’ailleurs, le PIB en PPA est plus grand que le PIB : un euro y achète plus. Il sert de revenu à l’indice de développement humain.' },
      { label: 'Tant qu’il n’y a pas de marché', text: 'On ne peut pas comparer des prix qui n’existent pas encore : le chiffre attend un marché plutôt que d’être deviné.' },
    ],
  },
  'economy.gni': {
    about: 'le PNB',
    title: 'Le produit national brut (PNB)',
    message: 'Le **PNB** est ce qui reste **vraiment aux habitants** : le PIB, moins les **intérêts versés hors du jeu** par la ville et ses entreprises ({interest} cette année).',
    figures: { interest: 'euro' },
    items: [{ label: 'Pourquoi cette différence', text: 'Un prêt venu de l’étranger rapporte des intérêts à un prêteur qui n’est pas dans la ville : cet argent sort de l’économie. Un prêt d’une banque du jeu garde ses intérêts à l’intérieur.' }],
  },
  'economy.debt': {
    about: 'la dette publique et la note de la ville',
    title: 'La dette de la ville et sa note',
    message: 'La **dette brute** de la ville (prêts, découvert, fournisseurs impayés) est de {gross}.\n\nIl n’y a **pas de plafond** : la **note de crédit** fixe le **prix** et la **durée** de ce qu’on lui prête.',
    figures: { gross: 'euro' },
    items: [
      { label: 'Brute et nette', text: 'La dette brute est tout ce que la ville doit. La dette nette en retire ce qu’elle détient et peut récupérer (trésorerie, créances, prêts aux entreprises) : négative, la ville est créancière nette. Les participations ne sont pas retirées, car elles ne sont pas liquides.' },
      { label: 'Du PIB', text: 'La colonne « Du PIB » compare chaque dette à ce que produit l’économie : une même dette pèse moins pour une ville qui produit plus.' },
      { label: 'La note', text: 'De AAA à CCC, puis D (défaut : plus personne ne prête). Une ville neuve part en BBB. Elle est revue chaque année, et dès qu’un paiement manque ; le panneau Prêts dit ce qui la fait.' },
    ],
  },
  'economy.hdi': {
    about: 'l’indice de développement humain',
    title: 'L’indice de développement humain (IDH)',
    message: {
      valid: 'L’**IDH** de la ville est de {hdi}, sur une échelle de 0 à 1.\n\nC’est la **moyenne géométrique** de trois dimensions : la **santé**, l’**éducation** et le **revenu**.',
      invalid: 'L’**IDH** n’est **pas encore calculable**.\n\nIl faut que chacune de ses trois dimensions (**santé**, **éducation**, **revenu**) dépasse 0.',
    },
    figures: { hdi: 'index' },
    states: ['valid', 'invalid'],
    items: [
      { label: 'Pourquoi une moyenne géométrique', text: 'Une dimension très basse tire tout l’indice vers le bas : on ne compense pas une ville sans école par beaucoup de revenu.' },
      { label: 'Ce que le jeu mesure', text: 'Le jeu n’a ni espérance de vie ni années d’école : la santé est dite par la faim et les soins, l’éducation par l’école primaire, l’école et la bibliothèque, le revenu par le PIB en PPA par habitant.' },
    ],
  },
  // The central bank's panel (initCentralBankSection.js): money, the levers of the federation and the bank's health.
  'bank.policyRate': {
    about: 'le taux directeur',
    title: 'Le taux directeur',
    message: 'Le **taux directeur** ({rate} par an) est le **prix de base de l’argent** dans toute la fédération.\n\nLa banque centrale s’en sert pour prêter à la banque, et **tous les autres taux s’y accrochent**.',
    figures: { rate: 'percent', marginalSpread: 'percent', depositSpread: 'percent' },
    items: [
      { label: 'Le couloir de taux', text: 'La banque centrale prête à la banque au taux directeur (refinancement), {marginalSpread} de plus en urgence (prêt marginal), et rémunère ses réserves excédentaires {depositSpread} de moins (facilité de dépôt).' },
      { label: 'Ce que le joueur ressent', text: 'Un taux plus haut renchérit les prêts à la ville et aux entreprises : on emprunte moins. Il fait mieux rémunérer l’épargne : les ménages placent davantage à la banque.' },
      { label: 'Un levier de la fédération', text: 'Il est le même pour tous les États, et ne peut être déplacé que tant que la banque centrale travaille (ses postes pourvus par nomination).' },
    ],
  },
  'bank.reserveRatio': {
    about: 'la réserve obligatoire',
    title: 'La réserve obligatoire',
    message: 'La **réserve obligatoire** : la banque doit garder {ratio} des dépôts de ses clients en réserve à la banque centrale.\n\nC’est de l’argent qu’elle **ne peut pas prêter**.',
    figures: { ratio: 'percent' },
    items: [
      { label: 'Si on la monte', text: 'La banque peut prêter moins pour un même montant de dépôts, et doit plus souvent se refinancer à la banque centrale.' },
      { label: 'Si on la baisse', text: 'La banque prête plus : plus de crédit possible, mais moins de marge si les clients retirent leur argent.' },
    ],
  },
  'bank.reservePosition': {
    about: 'les réserves de la banque',
    title: 'Les réserves de la banque',
    message: {
      ok: 'La banque détient {reserves} de **réserves** et doit en garder {required}.\n\nElle est **au-dessus** de la réserve obligatoire.',
      short: 'La banque ne détient que {reserves} de **réserves** pour {required} à garder.\n\nIl lui **manque** de quoi tenir la réserve obligatoire.',
    },
    figures: { reserves: 'euro', required: 'euro' },
    states: ['ok', 'short'],
    items: [
      { label: 'Ce que sont ses réserves', text: 'Son propre argent et celui de ses clients, déposé à la banque centrale. Un paiement d’un client à un autre ne les change pas ; un prêt accordé crée un dépôt et fait monter la réserve due.' },
      { when: 'short', label: 'Ce qui se passe', text: 'La banque centrale lui prête ce qui manque, contre garanties, au taux de refinancement. Sans garanties, sans banque centrale en activité ou avec des fonds propres trop faibles, le retrait ou le prêt est refusé.' },
    ],
  },
  'bank.capitalRatio': {
    about: 'les fonds propres de la banque',
    title: 'Fonds propres et prêts de la banque',
    message: {
      sound: 'Les **fonds propres** de la banque font {ratio} de ses prêts.\n\nAu-dessus de {warning}, le superviseur est **tranquille**.',
      warning: 'Les **fonds propres** de la banque font {ratio} de ses prêts.\n\nSous {warning}, le superviseur **avertit** la ville chaque mois. Sous {minimum}, il **gèlera ses prêts**.',
      frozen: 'Les **fonds propres** de la banque font {ratio} de ses prêts.\n\nSous le minimum de {minimum}, le superviseur a **gelé ses prêts**.',
      insolvent: 'La banque est **insolvable** : ses pertes dépassent son capital.',
    },
    figures: { ratio: 'percent', warning: 'percent', minimum: 'percent', cap: 'euro' },
    states: ['sound', 'warning', 'frozen', 'insolvent'],
    items: [
      { label: 'Pourquoi ce ratio', text: 'Les fonds propres sont ce qui absorbe les pertes de la banque quand un emprunteur ne rembourse pas. Plus elle a prêté, plus il lui en faut.' },
      { when: 'frozen', label: 'Ce que gèle le superviseur', text: 'Plus aucun prêt à la ville, plus aucun crédit aux entreprises, jusqu’à ce que la banque soit recapitalisée ou que ses prêts diminuent.' },
      { when: ['warning', 'frozen'], label: 'Ce qu’on peut faire', text: 'Recapitaliser : la ville apporte du capital à la banque, jusqu’au seuil d’alerte.' },
      { when: 'insolvent', label: 'Ce qu’on peut faire', text: 'Recapitaliser, ou liquider la banque : les prêts sont rappelés d’un coup, et la ville ne garantit chaque épargnant que jusqu’à {cap}.' },
    ],
  },
  'bank.corridor': {
    about: 'le couloir de taux',
    title: 'Le couloir de taux de la banque centrale',
    message: 'Trois taux **encadrent** le taux directeur : la **facilité de dépôt** ({deposit}), le **refinancement** ({main}) et le **prêt marginal** ({marginal}).',
    figures: { deposit: 'percent', main: 'percent', marginal: 'percent' },
    items: [
      { label: 'Facilité de dépôt', text: 'Ce que la banque centrale verse à la banque pour les réserves qu’elle garde au-delà de la réserve obligatoire : le plancher.' },
      { label: 'Refinancement', text: 'Ce que la banque paie pour l’argent que la banque centrale lui prête afin de tenir sa réserve en fin de mois : le taux directeur.' },
      { label: 'Prêt marginal', text: 'Ce que la banque paie pour un prêt d’urgence, quand il lui manque de l’argent pour un retrait ou un prêt : le plafond.' },
    ],
  },
  'bank.collateral': {
    about: 'les garanties de la banque',
    title: 'Les garanties de la banque',
    message: 'La banque centrale ne prête à la banque que **contre garanties** : ses propres prêts, diminués d’une **décote** de {haircut}.\n\nIl lui reste {capacity} de garanties à remettre.',
    figures: { capacity: 'euro', haircut: 'percent' },
    items: [{ label: 'Quand il n’y en a plus', text: 'La banque ne peut plus être refinancée : un retrait ou un prêt qu’elle ne peut pas payer avec ses réserves est refusé, et la ville ne peut plus emprunter.' }],
  },
  'bank.refinancing': {
    about: 'le refinancement dû',
    title: 'Le refinancement dû par la banque',
    message: 'La banque **doit** {owed} à la banque centrale : l’argent qu’elle lui a **emprunté** pour tenir sa réserve ou payer un retrait.',
    figures: { owed: 'euro' },
    items: [{ label: 'Comment elle le rembourse', text: 'Chaque mois, la banque paie d’abord les intérêts, puis rembourse avec ce qu’elle garde au-delà de sa réserve. Les intérêts qu’elle ne peut pas payer s’ajoutent à sa dette.' }],
  },
  'bank.savingShare': {
    about: 'la part du surplus mise de côté',
    title: 'La part du surplus mise de côté',
    message: 'Chaque mois, un ménage garde de quoi **vivre un mois**, puis **place à la banque** {share} de ce qu’il a en plus.',
    figures: { share: 'percent' },
    items: [
      { label: 'Ce qui la fait monter', text: 'Plus l’épargne rapporte, plus la part est grande : c’est le chemin par lequel le taux directeur atteint les ménages.' },
      { label: 'Quand il manque', text: 'Un ménage puise dans son épargne quand il lui manque de quoi vivre. Un ménage endetté rembourse avant d’épargner.' },
    ],
  },
  'bank.companyCredit': {
    about: 'le crédit aux entreprises',
    title: 'Le crédit aux entreprises',
    message: 'Une entreprise **à court de trésorerie** pour payer son mois **emprunte ce qui manque** à la banque, au taux de {rate} par an.\n\nPlafond : {months} mois de ses charges.',
    figures: { rate: 'percent', months: 'count' },
    items: [
      { label: 'Plus il est cher, moins on emprunte', text: 'Quand le taux monte, une entreprise emprunte une part plus faible de son plafond.' },
      { label: 'Au-delà', text: 'Ce que l’entreprise ne peut pas emprunter devient une dette envers son créancier (salaires, impôts, loyer), réglée quand elle a l’argent.' },
      { label: 'Banque gelée', text: 'Si le superviseur a gelé les prêts de la banque, aucune entreprise n’emprunte.' },
    ],
  },
  // The taxes of the city (TaxesSectionPresenter.js). Every tax is levied only while someone holds its collection: the state says which.
  'tax.housing': {
    about: 'la taxe d’habitation',
    title: 'La taxe d’habitation',
    message: {
      collected: 'Chaque **novembre**, les habitants d’une maison paient à la ville {rate} de sa **valeur locative**.\n\nLes maisons de **niveau 1**, qui vivent encore de leur terre, et les maisons **vides** ne paient rien.',
      uncollected: 'Personne ne perçoit la taxe d’habitation : elle **n’est pas levée**.\n\nL’avis au-dessus de la ligne dit qui peut le percevoir.',
    },
    figures: { rate: 'percent' },
    states: ['collected', 'uncollected'],
    items: [
      { when: 'collected', label: 'La valeur locative', text: 'Ce que vaut une maison par an pour qui l’habite. Elle monte avec son niveau, et le loyer monte avec elle. Vous la lisez sur la fiche de la maison, onglet Évolution.' },
      { when: 'collected', label: 'Une fois par an', text: 'Elle est levée en novembre, d’un seul coup : la caisse de la ville se remplit à ce moment, pas au fil des mois.' },
      { when: 'collected', label: 'L’effet', text: 'Plus le taux est haut, plus la ville encaisse, et moins il reste aux ménages. Le nombre d’habitants ne change rien : une maison à moitié pleine paie autant.' },
    ],
  },
  'tax.corporate': {
    about: 'l’impôt sur les sociétés',
    title: 'L’impôt sur les sociétés (IS)',
    message: {
      collected: 'Chaque entreprise paie {rate} de son **résultat de l’année avant impôt**.\n\nUne entreprise qui **perd** de l’argent ne paie **rien**.',
      uncollected: 'Personne ne perçoit l’impôt sur les sociétés : il **n’est pas levé**.\n\nL’avis au-dessus de la ligne dit qui peut le percevoir.',
    },
    figures: { rate: 'percent' },
    states: ['collected', 'uncollected'],
    items: [
      { when: 'collected', label: 'Une fois par an', text: 'Il est réglé à la clôture de l’année, sur le résultat courant de l’année qui s’achève. Une entreprise qui n’a pas l’argent le doit : l’impôt devient une dette, payée plus tard.' },
      { when: 'collected', label: 'L’effet', text: 'Un taux haut remplit la caisse de la ville, mais réduit ce qui reste aux entreprises pour grandir, rembourser leurs prêts et verser des dividendes.' },
    ],
  },
  'tax.income': {
    about: 'l’impôt sur le revenu',
    title: 'L’impôt sur le revenu (IR)',
    message: {
      collected: 'L’impôt sur le revenu est **progressif**, par tranches, sur le revenu **du mois** :\n\n- 🟢 **Rien** jusqu’à {threshold1}\n- 🟡 {rate1} sur la part entre {threshold1} et {threshold2}\n- 🟠 {rate2} sur la part au-delà de {threshold2}',
      uncollected: 'Personne ne perçoit l’impôt sur le revenu : il **n’est pas levé**.\n\nL’avis au-dessus de la ligne dit qui peut le percevoir.',
    },
    figures: { threshold1: 'euro', rate1: 'percent', threshold2: 'euro', rate2: 'percent' },
    states: ['collected', 'uncollected'],
    items: [
      { when: 'collected', label: 'Chaque tranche ne taxe que sa part', text: 'Un revenu au-dessus du second seuil n’est pas taxé en entier au second taux : seule la part au-dessus du seuil l’est.' },
      { when: 'collected', label: 'Retenu à la source', text: 'Chaque employeur (et la ville pour ses propres versements) retient l’impôt sur la paie avant de la verser. Un ménage qui touche de plusieurs payeurs est taxé sur le total de ses revenus du mois.' },
      { when: 'collected', label: 'L’effet', text: 'Il pèse sur le revenu des ménages donc sur ce qu’ils dépensent et épargnent ; il ne touche pas les ménages sous le premier seuil.' },
    ],
  },
  'tax.vat': {
    about: 'la TVA',
    title: 'La taxe sur la valeur ajoutée (TVA)',
    message: {
      uniform: 'La **TVA** s’ajoute au **prix hors taxe** de chaque vente aux maisons, au **même taux** de {rate} pour tous les produits.',
      byCategory: 'La **TVA** s’ajoute au **prix hors taxe** de chaque vente aux maisons, à un **taux propre à chaque catégorie** de produits.',
      uncollected: 'Personne ne perçoit la TVA : elle **n’est pas levée**.\n\nL’avis au-dessus de la ligne dit qui peut la percevoir.',
    },
    figures: { rate: 'percent' },
    states: ['uniform', 'byCategory', 'uncollected'],
    items: [
      { when: ['uniform', 'byCategory'], label: 'Sur la dernière vente', text: 'La TVA porte sur la dernière vente d’un bien ou d’une prestation aux maisons. Le prix hors taxe est celui du vendeur, y compris la part de la ville ; la TVA s’y ajoute pour former le prix toutes taxes comprises.' },
      { when: ['uniform', 'byCategory'], label: 'Une subvention ne la réduit pas', text: 'Une subvention directement liée au prix d’une prestation fait partie de la base imposable.' },
      { when: ['uniform', 'byCategory'], label: 'Exonérer', text: 'Cocher « exonéré » retire la TVA de ce bien ou de cette prestation, quel que soit le taux de sa catégorie.' },
      { when: 'uniform', label: 'Un seul taux', text: 'Décocher « même taux pour tous les produits » permet de régler un taux par catégorie.' },
    ],
  },
  // The commentary under the trade balance (EconomyPanel.js, tradeBalanceCommentary.js): the state, what weighs, what it brings in the game, what can be done.
  // Each entry is one paragraph of it; the builder picks the entries the state calls for. `period` is a word ("ce mois", "cette année").
  'trade.balance': {
    about: 'la balance commerciale',
    title: 'La balance commerciale',
    message: {
      none: 'Aucun échange avec l’étranger {period}.',
      deficit: 'La ville a **acheté plus qu’elle n’a vendu** {period} : un solde de **−{balance}**. Les ventes ne couvrent que {coverage} des achats.',
      balanced: 'Les ventes et les achats **s’équilibrent** {period} : un solde de {balance}, les ventes couvrent {coverage} des achats.',
      surplus: 'La ville a **vendu plus qu’elle n’a acheté** {period} : un solde de **+{balance}**. Les ventes couvrent {coverage} des achats.',
      'surplus-only': 'La ville a **vendu {period} sans rien acheter** : un solde de **+{balance}**.',
    },
    figures: { period: 'text', balance: 'euro', coverage: 'percent' },
    states: ['none', 'deficit', 'balanced', 'surplus', 'surplus-only'],
    items: [
      { when: 'none', label: 'Pourquoi', text: 'Les négociants échangent quand une ville partenaire cherche un bien que la ville produit, ou en offre un qu’elle achète.' },
      { when: 'deficit', label: 'Ce que cela fait', text: 'Un déficit **fait sortir de l’argent** de l’économie : la banque centrale **cède des devises**, et ses réserves de change baissent.' },
      { when: ['surplus', 'surplus-only'], label: 'Ce que cela fait', text: 'Un excédent **fait entrer de l’argent** : les réserves de change de la banque centrale augmentent.' },
      { when: ['surplus', 'surplus-only'], label: 'Le revers', text: 'La ville dépend de ses clients : un embargo de leur part la toucherait fort.' },
      { when: 'balanced', label: 'Ce que cela fait', text: 'Presque aucun argent n’entre ni ne sort par le commerce.' },
    ],
  },
  'trade.balance.trend': {
    about: 'l’évolution de la balance',
    title: 'L’évolution de la balance',
    message: {
      better: 'Par rapport à {previous}, le solde s’est **amélioré** de {change}.',
      same: 'Par rapport à {previous}, le solde est **stable**.',
      worse: 'Par rapport à {previous}, le solde s’est **dégradé** de {change}.',
    },
    figures: { previous: 'text', change: 'euro' },
    states: ['better', 'same', 'worse'],
  },
  'trade.balance.causes': {
    about: 'ce qui pèse sur la balance',
    title: 'Ce qui pèse sur la balance',
    message: {
      deficit: 'Ce qui creuse le plus l’écart : **{good}**, et **{city}** est le partenaire qui pèse le plus.',
      'deficit-goods': 'Ce qui creuse le plus l’écart : **{good}**.',
      surplus: 'Ce qui rapporte le plus : **{good}**, et **{city}** est le partenaire qui pèse le plus.',
      'surplus-goods': 'Ce qui rapporte le plus : **{good}**.',
    },
    figures: { good: 'text', city: 'text' },
    states: ['deficit', 'deficit-goods', 'surplus', 'surplus-goods'],
  },
  'trade.balance.interest': {
    about: 'les intérêts versés à l’étranger',
    title: 'Les intérêts versés à l’étranger',
    message: {
      some: 'Les prêts de villes partenaires ont coûté **{interest}** d’intérêts sur douze mois : cet argent **quitte l’économie** (le PNB passe sous le PIB), et la dette de la ville est plafonnée.',
      none: 'Aucun intérêt n’est versé à l’étranger : la ville n’a pas de prêt de ville partenaire.',
    },
    figures: { interest: 'euro' },
    states: ['some', 'none'],
  },
  'trade.balance.levers': {
    about: 'ce qu’on peut faire',
    title: 'Ce qu’on peut faire',
    message: 'Les **droits de douane** renchérissent les achats à l’étranger et rapportent à la ville : c’est le levier d’aujourd’hui contre un déficit.\n> administrator > customs',
  },
  'trade.dependence.exportPartner': {
    about: 'la dépendance à un client',
    title: 'La dépendance à un client',
    message: {
      warning: '**{share}** de vos ventes passent par **{name}** : un seul client pèse plus que tous les autres ensemble.',
      strong: '**{share}** de vos ventes passent par **{name}** : un embargo de sa part vous priverait de l’essentiel.',
    },
    figures: { share: 'percent', name: 'text' },
    states: ['warning', 'strong'],
  },
  'trade.dependence.importPartner': {
    about: 'la dépendance à un fournisseur',
    title: 'La dépendance à un fournisseur',
    message: {
      warning: '**{share}** de vos achats viennent de **{name}** : un seul fournisseur pèse plus que tous les autres ensemble.',
      strong: '**{share}** de vos achats viennent de **{name}** : s’il vous coupait ses livraisons, la ville s’en ressentirait partout.',
    },
    figures: { share: 'percent', name: 'text' },
    states: ['warning', 'strong'],
  },
  'trade.dependence.exportGood': {
    about: 'la dépendance à un produit',
    title: 'La dépendance à un produit',
    message: {
      warning: '**{share}** de vos ventes à l’étranger reposent sur un seul bien : **{name}**.',
      strong: '**{share}** de vos ventes à l’étranger reposent sur un seul bien, **{name}** : si son marché se ferme, la ville perd l’essentiel de ses exportations.',
    },
    figures: { share: 'percent', name: 'text' },
    states: ['warning', 'strong'],
  },
  // The climate of the business with a partner city (the Commerce section of the admin panel, the world map): its commercial satisfaction, good by good.
  'trade.satisfaction': {
    about: 'le climat des affaires',
    title: 'Le climat des affaires',
    message: 'Le **climat des affaires** dit si les négociants de la ville ont envie de commercer un bien avec vous. Il se lit **bien par bien**, de −100 à +100 ; celui de la ville est leur moyenne, pesée par les quantités.\n\nIl **monte** quand les commandes sont honorées et que les accords attendent en entrepôt. Il **baisse** quand rien ne se passe, ou quand nos **droits de douane** renchérissent l’échange.\n\nIl **ne coupe jamais** le commerce : un climat glacial fait seulement commander **moins** (jusqu’à {floor} de la quantité habituelle) et payer **moins cher**, et il remonte dès que les échanges reprennent.',
    figures: { floor: 'percent' },
  },
  // The relation with a partner city (the Commerce section of the admin panel): the memory between the two States, read from the journal of what marked it.
  'trade.relation': {
    about: 'la relation avec la ville',
    title: 'La relation',
    message: 'La **relation** est la mémoire entre deux États : ce qui l’a marquée, **même il y a longtemps**. Elle est différente du climat des affaires, qui ne parle que du commerce d’aujourd’hui.\n\nChaque événement pèse au départ, puis la ville l’**oublie peu à peu**, plus ou moins vite selon son caractère (un partenaire « tenace » oublie lentement, un « oublieux » vite). Il en reste toujours **un résidu**.\n\nPour l’instant, ce sont **nos droits de douane** qui la marquent : s’ils dépassent ce que la ville tolère, elle le prend pour un acte hostile ; s’ils redescendent, elle s’apaise un peu.',
  },
  // What a building shows of itself (the État tab of its sheet): the same text for every building, the figures its own.
  'building.solidity': {
    about: 'la solidité du bâtiment',
    title: 'La solidité',
    message: {
      sound: 'Le bâtiment est **solide** ({percent}) : il est bien entretenu.',
      warning: 'Le bâtiment est **fragilisé** ({percent}).\n\nSans entretien, il **risque de s’effondrer** dans les mois qui viennent.',
      'at-risk': 'Le bâtiment est **en danger** ({percent}).\n\nIl peut **s’effondrer à tout moment**.',
    },
    figures: { percent: 'percent', wear: 'percent', repair: 'percent', warningBelow: 'percent', riskBelow: 'percent', chance: 'percent', casualty: 'percent' },
    states: ['sound', 'warning', 'at-risk'],
    items: [
      { label: 'Comment elle baisse', text: 'Chaque mois **sans entretien payé**, il perd {wear} de solidité. Seul l’entretien compte : une entreprise en retard sur ses salaires garde ses murs. L’entretien d’un bâtiment public est payé par la ville : un Trésor vide laisse tout s’user.' },
      { label: 'Les seuils', text: 'Sous {warningBelow}, le bâtiment porte une alerte. Sous {riskBelow}, il peut s’effondrer chaque mois, avec un risque qui monte jusqu’à {chance} à zéro.' },
      { label: 'Un effondrement', text: 'Le bâtiment est démoli comme si vous l’aviez fait, et {casualty} des personnes qui s’y trouvent meurent.' },
      { when: 'sound', label: 'Rien à faire', text: 'Tant que l’entretien est payé, la barre reste pleine.' },
      { when: 'warning', label: 'À faire maintenant', text: 'Payer l’entretien : la barre remonte de {repair} par mois.' },
      { when: 'at-risk', label: 'À faire maintenant', text: 'Payer l’entretien : la barre remonte de {repair} par mois, et le risque disparaît au-dessus de {riskBelow}.' },
    ],
  },
  // The same bar on a farm, said as land that is kept (solidityFormat.js).
  'farm.solidity': {
    about: 'l’entretien de l’exploitation',
    title: 'L’entretien',
    message: {
      sound: 'L’exploitation est **bien tenue** ({percent}).',
      warning: 'L’exploitation est **négligée** ({percent}).\n\nSans entretien, elle **risque d’être perdue** dans les mois qui viennent.',
      'at-risk': 'L’exploitation est **à l’abandon** ({percent}).\n\nElle peut **être perdue à tout moment**.',
    },
    figures: { percent: 'percent', wear: 'percent', repair: 'percent', warningBelow: 'percent', riskBelow: 'percent', chance: 'percent', casualty: 'percent' },
    states: ['sound', 'warning', 'at-risk'],
    items: [
      { label: 'Comment il baisse', text: 'Chaque mois **sans entretien payé**, elle perd {wear}. Seul l’entretien compte : une ferme en retard sur ses salaires n’est pas perdue pour autant.' },
      { label: 'Les seuils', text: 'Sous {warningBelow}, la ferme porte une alerte. Sous {riskBelow}, elle peut être perdue chaque mois, avec un risque qui monte jusqu’à {chance} à zéro.' },
      { label: 'Une ferme perdue', text: 'Elle est démolie comme si vous l’aviez fait, et {casualty} des personnes qui s’y trouvent meurent.' },
      { when: 'sound', label: 'Rien à faire', text: 'Tant que l’entretien est payé, la barre reste pleine.' },
      { when: 'warning', label: 'À faire maintenant', text: 'Payer l’entretien : la barre remonte de {repair} par mois.' },
      { when: 'at-risk', label: 'À faire maintenant', text: 'Payer l’entretien : la barre remonte de {repair} par mois, et le risque disparaît au-dessus de {riskBelow}.' },
    ],
  },
  // The Patrimoine section.
  'housing.company': {
    about: 'la SCI des fondateurs',
    title: 'Comment avoir de vraies maisons ?',
    message: 'Une tente est gratuite. Une vraie maison est bâtie par des **professionnels payés** : quelqu’un doit payer.',
    items: [
      { label: '🏢 La SCI, avec l’argent de la ville', text: 'Vous lui apportez un **capital** : il ne revient pas au Trésor. Elle bâtit, loue, et la ville récupère une partie de l’argent par le terrain et les impôts.' },
      { label: '🏢 La SCI, avec ses loyers', text: 'Laissez-lui une part de ses **bénéfices** : elle bâtit sans vous, mais les fondateurs vivent avec moins.' },
      { label: '🏦 Un prêt aux habitants', text: 'Ils deviennent **propriétaires** et remboursent la ville, tant qu’ils ont un salaire.' },
      { label: '💰 Des arrivants riches', text: `Avec beaucoup de **prestige**, certains achètent une maison vide avec leur propre argent, si tout y est réuni pour atteindre vite le **niveau ${WEALTHY_HOME_LEVEL}**. Ils ne prennent que les métiers de ce niveau, et repartent s’ils sont déçus.` },
    ],
  },
  'housing.loans': {
    about: 'les prêts de la ville aux habitants',
    title: 'Prêter aux habitants : ce que la ville risque',
    message: 'L’argent **réservé aux prêts** ne peut plus servir à autre chose. Les remboursements y reviennent.',
    items: [
      { label: 'Qui peut signer ?', text: 'Un groupe qui touche un **salaire**, si la mensualité ne dépasse pas la part de son revenu que vous fixez.' },
      { label: 'S’il ne paie plus', text: 'Après **trois mensualités manquées de suite**, les habitants partent. La ville perd le reste du prêt et récupère la maison vide.' },
      { label: 'Le cercle dangereux', text: 'Moins d’habitants, c’est moins d’impôts et de ventes, donc moins d’emplois, donc d’autres impayés. Si la ville a **emprunté** pour prêter, elle doit quand même rembourser.' },
      { label: 'Avant de prêter', text: 'Comparez le taux que la ville **paie** à celui qu’elle **reçoit**. Un seul salaire par foyer, c’est un prêt fragile.' },
    ],
  },
  'city.ownership.claims': {
    about: 'les dettes et créances',
    title: 'Dettes et créances',
    message: 'Chaque ligne est une **somme due**, vue des deux côtés.\n\nLe **créancier** est celui à qui on doit, le **débiteur** celui qui doit. Une même dette est la créance de l’un et la dette de l’autre.',
    items: [
      { label: 'Les vues', text: '« Ce que la ville doit » ne garde que les dettes dont la ville est débitrice, « Ce qu’on doit à la ville » que celles dont elle est créancière.' },
      { label: 'Un loyer impayé', text: 'Une entreprise qui ne peut pas payer son loyer ne le perd pas : il devient une dette, réglée plus tard quand elle a l’argent.' },
    ],
  },
  // The home page's "?" after the server switch: what the server does, and why the player may choose.
  'server.role': {
    about: 'le serveur',
    title: 'À quoi sert le serveur ?',
    message: 'Le **serveur** est un programme lancé à part, qui aide le jeu.\n\nVous choisissez de l’utiliser **ou non**, avant une partie : le jeu reste **complet** dans les deux cas.',
    items: [
      { label: 'Avec le serveur', text: 'Il **calcule les jours** de la ville (production, commerce, habitants, comptes) bien plus vite que le navigateur. Il **garde vos sauvegardes** sur votre compte, et vos **profils**.' },
      { label: 'Sans le serveur', text: 'Tout se calcule **dans votre navigateur**, sans connexion : le jeu se joue partout, même hors ligne. C’est **plus lent** quand la ville grandit, et **la partie ne se sauvegarde pas** ; les profils créés restent dans ce navigateur.' },
      { label: 'Pourquoi un choix', text: 'Le serveur demande d’être lancé et de se connecter. Certains joueurs veulent jouer simplement et tout de suite ; d’autres veulent une grande ville et des sauvegardes.' },
      { label: 'Les voyants', text: '**Vert** : le serveur répond. **Orange** : il est activé mais ne répond pas (lancez-le, puis « Réessayer »). **Rond barré** : vous l’avez désactivé.' },
      { label: 'Quand le changer', text: 'Le choix compte pour la **prochaine partie** ouverte. Il ne se change pas en pleine partie.' },
    ],
  },
  // The "?" of the prestige, in its panel under the top bar (cityLevelsHud.js).
  'city.prestige': {
    about: 'le prestige de la ville',
    title: 'Le prestige de la ville',
    message: `Plus la ville est **connue**, plus on vient y vivre.\n\nLe prestige suit ce que la ville est **aujourd’hui** : il monte et il peut **baisser**.`,
    items: [
      { label: 'Ville inconnue', text: `Personne ne vient tout seul. Seul un **explorateur** amène des habitants, jusqu’à ${EXPEDITION_MAX_GROUPS} groupes par voyage.` },
      { label: `Niveaux 1 à ${PRESTIGE_LEVELS.length}`, text: 'Chaque niveau fixe un **seuil par facteur**, et il faut les atteindre **tous**. Les groupes viennent alors d’eux-mêmes, de plus en plus souvent.' },
      { label: 'Ce qui compte', text: `${[...new Set(PRESTIGE_LEVELS.flatMap(({ asks }) => Object.keys(asks)))].map((factor) => LEVEL_FACTORS[factor].label).join(', ')}. Une ville voisine compte si l’on a **vraiment échangé** avec elle depuis un an.` },
      { label: 'La liste d’attente', text: `Une ville attirante a des demandeurs même quand ses maisons sont pleines : ils occupent une maison neuve **dès qu’elle est construite**.` },
    ],
  },
  // The "?" of the food bar, in the economy's panel under the top bar (foodGauge.js). The names of the buildings come from the catalog.
  'city.food': {
    about: 'la nourriture de la ville',
    title: 'La nourriture de la ville',
    message: 'La barre compare les repas **prêts à manger** au nombre d’habitants. Elle est pleine quand tout le monde peut manger demain.',
    figures: { inHouses: 'count', inMarkets: 'count', inHubs: 'count', atProducers: 'count', gathered: 'count', markets: 'text', hubs: 'text' },
    items: [
      { label: '🏠 Dans les maisons', text: '{inHouses} repas' },
      { label: '🛒 {markets}', text: '{inMarkets} repas' },
      { label: '📦 {hubs}', text: '{inHubs} repas' },
      { label: `${CITY_MEAL_WORDS.wild.emoji} Cueillette et chasse`, text: '{gathered} repas par jour' },
      { label: '🌾 Récoltes pas encore vendues', text: '{atProducers} repas, **non comptés** : personne ne peut les manger tant qu’ils restent chez le producteur.' },
      { label: '📅 Et sur l’année ?', text: 'Ce que la ville **produit** face à ce qu’elle **mange** :\n\n> supplyBalance' },
    ],
  },
  // The "?" beside the profile's name, on the missions page and on the profile's page.
  'profile.role': {
    about: 'les profils',
    title: 'Qu’est-ce qu’un profil ?',
    message: 'Un **profil** est le **joueur** qui mène une mission.\n\nUne partie se termine, le profil **continue** : il passe d’une mission à l’autre.',
    items: [
      { label: 'Plusieurs profils', text: 'Un même compte peut en avoir plusieurs, un pour **chaque personne** qui joue, par exemple.' },
      { label: 'La page du profil', text: 'Elle est prévue pour son **score**, ses **bonus**, les **biens** à réutiliser, ses **rapports de mission**, ses **quêtes** et ses **révisions**, pour revoir ce que le jeu apprend. Le jeu n’en donne pas encore : la page est vide pour le moment.' },
      { label: 'Avec le serveur', text: 'Le profil est gardé sur **votre compte** : vous le retrouvez sur un autre appareil. Lui seul a une page.' },
      { label: 'Sans le serveur', text: 'Le profil reste dans **ce navigateur** : il sert à jouer, n’a pas de page, et disparaît si vous effacez les données du navigateur.' },
    ],
  },
  'city.ownership.shareholders': {
    about: 'les actionnaires',
    title: 'Les entreprises et leurs actionnaires',
    message: 'Chaque entreprise a un **capital**, réparti en **parts**.\n\nQui détient des parts touche la part correspondante des **dividendes**, versés chaque **janvier**.',
    items: [{ label: 'Part du capital, part des dividendes', text: 'La part du capital est ce qu’on détient ; la part des dividendes est ce qu’on touche. Elles diffèrent quand du capital a été apporté sans donner de parts (une participation).' }],
  },
});

/**
 * The entry of a line of the city's books, told by its account, or null when the line is plain and has no help.
 * @param {string} account
 * @returns {string | null} the id of the entry in `HELP`
 */
export function helpIdOfAccount(account) {
  const id = `city.account.${account}`;
  return Object.hasOwn(HELP, id) ? id : null;
}
