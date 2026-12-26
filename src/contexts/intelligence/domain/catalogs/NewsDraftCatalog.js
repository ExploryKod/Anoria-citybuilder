/**
 * Catalogue des dépêches jouables (données gameplay).
 *
 * Le pipeline intelligence (génération, modal, archives) reste branché ;
 * seules ces listes déterminent ce qui est produit en jeu.
 *
 * Réactiver les brouillons MVP :
 *   export const CITY_NEWS_ENTRIES = CITY_NEWS_ENTRIES_MVP;
 *   export const CARAVAN_NEWS_ENTRIES = CARAVAN_NEWS_ENTRIES_MVP;
 */

import { getFoundingCamp } from '../../../../shared/gameplay/foundingCamp.js';
import { getBuildingDefinition } from '../../../../shared/building-catalog/buildingCatalog.js';
import { STARVATION_DAYS } from '../../../../shared/population/MealCatalog.js';
import { FOUNDER_POSTS, FORAGER_POST, TAX_COLLECTOR_POST } from '../../../../shared/population/FounderPostCatalog.js';
import { EXPEDITION_MAX_GROUPS, EXPEDITION_MEALS_PER_GROUP, EXPEDITION_PAY, EXPLORER_WORDS, WEALTHY_HOME_LEVEL } from '../../../../shared/population/ImmigrationCatalog.js';
import { DEPARTURE_CAUSES } from '../../../../shared/population/DepartureCauseCatalog.js';
import { LEVEL_FACTORS } from '../../../../shared/population/CityLevelCatalog.js';
import { prestigeFacts } from '../../../../shared/population/PrestigePolicy.js';
import { harvestEntryOf } from '../../../../shared/building-catalog/openPosts.js';
import { getResourceCategoryPresentation } from '../../../../shared/resource-catalog/ResourceCategoryCatalog.js';
import { DIPLOMATIC_GESTURES, TRADE_FLOW_WORDING } from '../../../../shared/trade-catalog/TradeCatalog.js';
import { MONTHS } from '../../../../shared/time/TimeCalendar.js';
import { ratingReasonsOf, RATING_UNMOVED } from '../../../../shared/accounting-catalog/ratingWording.js';

/**
 * @typedef {object} CityNewsSignals
 * @property {number} [famishedPopulation]
 * @property {number} [totalPopulation]
 * @property {number} [unemploymentPercentage]
 * @property {number} [lack]
 */

/**
 * @typedef {object} CityNewsEntry
 * @property {string} [id]
 * @property {(signals: CityNewsSignals, rng: () => number) => boolean} when
 * @property {(signals: CityNewsSignals) => object} draft
 * @property {number} [sortScore]
 */

/**
 * @typedef {object} CaravanNewsEntry
 * @property {string} categoryId
 * @property {string} title
 * @property {string} body
 * @property {string} teaser
 * @property {number} weight
 */

/** Brouillons ville MVP (référence — non actifs en jeu). */
export const CITY_NEWS_ENTRIES_MVP = [
  {
    id: 'famine_revelation',
    sortScore: 0,
    when: (signals) => {
      const famished = Math.max(0, Number(signals.famishedPopulation) || 0);
      const pop = Math.max(0, Number(signals.totalPopulation) || 0);
      if (famished <= 0) return false;
      const ratio = pop > 0 ? famished / pop : 1;
      return ratio >= 0.15 || famished >= 20;
    },
    draft: (signals) => {
      const famished = Math.max(0, Number(signals.famishedPopulation) || 0);
      return {
        sourceId: 'city',
        categoryId: 'revelation',
        title: 'Les greniers se vident',
        body: `Des familles affamées sont signalées en ville (${famished} personnes). Vérifiez la distribution alimentaire et les stocks des maisons.`,
        teaser: 'Des rumeurs de famine circulent…',
        reliability: 'trusted',
        revelation: 'free',
      };
    },
  },
  {
    id: 'famine_complaint',
    sortScore: 1,
    when: (signals) => {
      const famished = Math.max(0, Number(signals.famishedPopulation) || 0);
      const pop = Math.max(0, Number(signals.totalPopulation) || 0);
      if (famished <= 0) return false;
      const ratio = pop > 0 ? famished / pop : 1;
      return ratio < 0.15 && famished < 20;
    },
    draft: (signals) => {
      const famished = Math.max(0, Number(signals.famishedPopulation) || 0);
      return {
        sourceId: 'city',
        categoryId: 'complaint',
        title: 'Plainte : « On a faim ! »',
        body: `Des citoyens se plaignent du manque de nourriture. Environ ${famished} personnes n'auraient pas mangé correctement ce mois-ci.`,
        teaser: 'Des habitants grognent près du forum…',
        reliability: famished > 0 ? 'trusted' : 'uncertain',
        revelation: 'free',
      };
    },
  },
  {
    id: 'employment_complaint',
    sortScore: 1,
    when: (signals) => {
      const unemployment = Math.max(0, Number(signals.unemploymentPercentage) || 0);
      const lack = Math.max(0, Number(signals.lack) || 0);
      return unemployment >= 25 || lack >= 10;
    },
    draft: (signals) => {
      const unemployment = Math.max(0, Number(signals.unemploymentPercentage) || 0);
      const lack = Math.max(0, Number(signals.lack) || 0);
      return {
        sourceId: 'city',
        categoryId: 'complaint',
        title: 'Plainte : chômage et bras inutiles',
        body:
          unemployment >= 25
            ? `Le chômage atteint environ ${Math.round(unemployment)} %. Des oisifs s'agglutinent aux carrefours.`
            : `Des postes restent vacants (manque estimé : ${lack}). Les ateliers peinent à recruter.`,
        teaser: 'Remue-ménage sur la place du travail…',
        reliability: 'uncertain',
        revelation: 'free',
      };
    },
  },
  {
    id: 'flavour',
    sortScore: 0,
    when: (_signals, rng) => rng() < 0.35,
    draft: () => ({
      sourceId: 'city',
      categoryId: 'revelation',
      title: 'Nouvelle du quartier',
      body: 'Les rues sont calmes ce mois-ci. Les citoyens vaquent à leurs occupations sans incident notable.',
      teaser: 'Un messager apporte une dépêche…',
      reliability: 'trusted',
      revelation: 'free',
    }),
  },
];

/** Brouillons caravane MVP (référence — non actifs en jeu). */
export const CARAVAN_NEWS_ENTRIES_MVP = [
  {
    categoryId: 'trade_rumor',
    title: 'Rumeur sur les marchés étrangers',
    body: 'Un commerçant de passage affirme que le blé se vend cher chez un partenaire voisin. Vérifiez vos stocks avant d’ouvrir de nouveaux échanges.',
    teaser: 'Un caravanier murmure des nouvelles des routes…',
    weight: 0.34,
  },
  {
    categoryId: 'partner_news',
    title: 'Tension chez un partenaire',
    body: 'Des voyageurs rapportent des troubles politiques chez l’un de vos partenaires commerciaux. Les prochaines caravanes pourraient être moins régulières.',
    teaser: 'Des nouvelles inquiétantes arrivent avec les mulets…',
    weight: 0.33,
  },
  {
    categoryId: 'foreign_market',
    title: 'Opportunité sur un marché extérieur',
    body: 'Un négociant propose une piste d’export rentable pour le bois, si vos granges et quotas le permettent. L’information seule ne crée pas le contrat.',
    teaser: 'Un négociant veut vendre une information…',
    weight: 0.33,
  },
];

/** The way to the Travail screen, drawn with its buttons (interfacePath.js). */
const WAY_TO_WORK = '> administrator > work';

/** A yearly rate as the player reads it. */
const ratePercent = (rate) => `${(rate * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`;

const housingNews = ({ title, body, teaser }) => ({ sourceId: 'city', categoryId: 'announcement', title, body: body.join('\n\n'), teaser, reliability: 'trusted', revelation: 'free' });

/**
 * Les dépêches qui marquent un moment de la partie (récit écrit à la main), une par identifiant de jalon : voir AnnounceMilestone.js.
 * Chacune reçoit ce que son texte demande (une somme déjà écrite par la monnaie du jeu, par exemple).
 * @type {Record<string, (params: any) => object>}
 */
const MILESTONE_DRAFTS = {
  // Avant le tour où la ville reçoit son argent de départ : le trésor trouvé en chemin (`amountLabel` : « 500 € »), et le campement des fondateurs, déjà debout.
  // Le nombre de fondateurs et leurs postes viennent des catalogues. Invite le joueur à les répartir (écran Travail).
  'starting-fortune': ({ amountLabel }) => {
    const { founders } = getFoundingCamp();
    const posts = Object.entries(FOUNDER_POSTS);
    // A new game has them all at the post served first.
    const [[, first], ...others] = [...posts].sort(([, a], [, b]) => a.priority - b.priority);
    const collector = FOUNDER_POSTS[TAX_COLLECTOR_POST].label.toLowerCase();
    return {
      sourceId: 'city',
      categoryId: 'announcement',
      title: 'Vous décidez de rester',
      body: [
        `Vos **${founders} fondateurs** ont dressé leur **campement** : il est déjà sur la carte. Le trésor trouvé en chemin, **${amountLabel}**, dote le budget de la ville.`,
        `## Que font-ils ?\nPour l’instant, les ${founders} sont **${first.plural.toLowerCase()}**. À vous de décider qui fait quoi. Ils peuvent aussi être :`,
        others.map(([, post]) => `- ${post.emoji} **${post.label}**`).join('\n'),
        `## Répartissez-les\n${WAY_TO_WORK}`,
        `Tant qu’aucun fondateur n’est **${collector}**, la ville ne lève **aucun impôt**.`,
      ].join('\n\n'),
      teaser: 'Vous avez fait votre choix…',
      reliability: 'trusted',
      revelation: 'free',
    };
  },
  // The first house whose business received its founding capital (FundNewCompanies.js): why the city paid, told once in the game. The sums are already written in euros.
  'first-cooperative': ({ houseType, capitalLabel, upkeepLabel, cityPercent }) => {
    const { displayName } = getBuildingDefinition(houseType);
    return {
      sourceId: 'city',
      categoryId: 'announcement',
      title: 'Une coopérative s’installe',
      body: [
        `Vos fondateurs ont déposé une part du **trésor**, convertie en euros, dans la maison « ${displayName} ». De quoi **attirer ses habitants** et les aider à lancer leur petite **coopérative**.`,
        `## Ce que paie la ville\n- 🪙 **Fonds de départ** : **${capitalLabel}**, une seule fois par maison\n- 🔧 **Entretien** : ${cityPercent > 0 ? `**${cityPercent} %** des **${upkeepLabel}** par mois` : 'rien, vous ne le subventionnez pas'}`,
        `## Changer l’aide à l’entretien\n> administrator > services`,
      ].join('\n\n'),
      teaser: 'Une maison attend ses habitants…',
      reliability: 'trusted',
      revelation: 'free',
    };
  },
  // From the tents to the real houses (housingGuidance.js): each told once, when it can be of use.
  'first-tent': () => housingNews({
    title: 'Ils dorment sous la tente',
    body: [
      'Vos premiers habitants vivent sous une **tente**. Elle est gratuite, mais ils y tombent plus souvent malades et ne font que les métiers **indispensables**.',
      '## Bâtir de vraies maisons\n- 🏢 **La SCI des fondateurs** : elle bâtit et loue, avec un capital que vous lui apportez\n- 🏦 **Un prêt aux habitants** : ils deviennent propriétaires et remboursent la ville',
      'Chaque choix a son prix. Rien ne presse : on peut vivre longtemps sous la tente.',
      '> administrator > housing',
    ],
    teaser: 'Des toiles claquent au vent…',
  }),
  'tents-without-yard': ({ yardType }) => housingNews({
    title: 'Personne pour bâtir de vraies maisons',
    body: [
      `Seuls des **professionnels** bâtissent une vraie maison. Il faut un bâtiment « **${getBuildingDefinition(yardType).displayName}** », avec une route et des salariés.`,
      'Ses salaires font aussi vivre des habitants.',
    ],
    teaser: 'Les marteaux se taisent…',
  }),
  'company-can-build': () => housingNews({
    title: 'La SCI peut faire bâtir',
    body: ['La SCI des fondateurs a de quoi remplacer une **tente** par une vraie maison. Elle la louera ensuite à ses habitants.', '> administrator > housing'],
    teaser: 'La caisse des fondateurs se remplit…',
  }),
  'loan-ready': () => housingNews({
    title: 'Des habitants voudraient acheter leur maison',
    body: [
      'Un groupe a un **salaire** suffisant pour rembourser un prêt, mais la ville n’a réservé **aucun argent** pour cela.',
      'Vous pouvez en réserver. Cet argent ne servira plus à autre chose, et si le groupe perd son emploi, la ville peut le **perdre**.',
      '> administrator > housing',
    ],
    teaser: 'On frappe à la porte de la ville…',
  }),
  'lending-at-a-loss': ({ paid, received }) => housingNews({
    title: 'La ville prête à perte',
    body: [
      `Elle paie **${ratePercent(paid)}** par an sur ses emprunts, et ses prêts aux habitants lui rapportent **${ratePercent(received)}**.`,
      'Aider les habitants peut valoir ce prix. Sinon, relevez le **taux** des prêts ou remboursez vos emprunts.',
      '> administrator > housing',
    ],
    teaser: 'Les comptes grincent…',
  }),
  'mortgage-lost': ({ houses }) => housingNews({
    title: houses > 1 ? `${houses} foyers partis pour dettes` : 'Un foyer parti pour dettes',
    body: [
      'Ils n’arrivaient plus à **rembourser** leur maison et ont quitté la ville. Ce qu’ils devaient encore est **perdu**.',
      'La ville récupère les murs. Elle peut les laisser à de nouveaux habitants sans loyer, les **vendre** ou les **donner** à la SCI.',
      '> administrator > housing',
    ],
    teaser: 'Une porte reste fermée…',
  }),
  'wealthy-arrived': () => housingNews({
    title: 'Des habitants fortunés s’installent',
    body: [
      'Votre **prestige** a attiré des gens riches. Ils ont acheté leur maison avec leur propre argent, venu d’ailleurs.',
      `## Ce qu’ils attendent\n- 🏠 Une maison de **niveau ${WEALTHY_HOME_LEVEL}**\n- 💼 Un **métier** que ce niveau ouvre : ils refusent les autres`,
      `En attendant, ils vivent de leur **fortune**, sans aide de la ville. Déçus pendant **${DEPARTURE_CAUSES.disappointed.threshold} mois**, ils repartent avec elle.`,
    ],
    teaser: 'De beaux équipages passent la porte…',
  }),
  // A founder has gone without a meal long enough to work less well (MealCatalog.js): told once in the game.
  'founders-hungry': ({ workPercent, canDie }) => ({
    sourceId: 'city',
    categoryId: 'announcement',
    title: 'Vos fondateurs ont faim',
    body: [
      `Il n’y a plus assez à manger au campement. Affamés, vos fondateurs travaillent moins bien : ils sont à **${workPercent} %** de leur forme.`,
      foragersAdvice(),
      canDie ? `Sans rien manger, un fondateur meurt au bout de **${STARVATION_DAYS} jours**, et les autres abandonnent la ville.` : 'Bien nourris, ils retrouveront leur forme en quelques jours.',
    ].join('\n\n'),
    teaser: 'Les ventres crient au campement…',
    reliability: 'trusted',
    revelation: 'free',
  }),
  // A founder is about to starve to death, which ends the game: told as the day comes closer.
  'founders-starving': ({ daysLeft, workPercent }) => ({
    sourceId: 'city',
    categoryId: 'announcement',
    title: `Un fondateur va mourir de faim : ${daysLeft} jour${daysLeft > 1 ? 's' : ''}`,
    body: [
      `Sans repas, il mourra dans **${daysLeft} jour${daysLeft > 1 ? 's' : ''}**. Les autres perdront la foi et **abandonneront la ville** : ce sera la fin de la partie.`,
      `Ils ne sont plus qu’à **${workPercent} %** de leur forme.`,
      foragersAdvice(),
    ].join('\n\n'),
    teaser: 'Un fondateur ne se lève plus…',
    reliability: 'trusted',
    revelation: 'free',
  }),
  // A harvest is a month away and the order of work in force would leave its fields short of hands. `fields`: by type of field, the hands missing; `tab`: the tab of the Travail screen that staffs them.
  'harvest-hands': ({ monthIndex, fields, tab }) => {
    const missing = fields.reduce((sum, field) => sum + field.missing, 0);
    return {
      sourceId: 'city',
      categoryId: 'announcement',
      title: `Récolte de ${MONTHS[monthIndex].toLowerCase()} : il manquera ${missing} ${missing > 1 ? 'saisonniers' : 'saisonnier'}`,
      body: [
        `Dans un mois, ces champs manqueront de bras :\n${fields.map((field) => `- ${getResourceCategoryPresentation(harvestEntryOf(field.type).categories[0]).emoji} ${getBuildingDefinition(field.type).displayName} : **${field.missing}**`).join('\n')}`,
        'Chaque jour sans saisonnier fait perdre une **part de la récolte**.',
        `## Que faire ?\nFaites passer les champs **avant** les autres métiers et les chantiers. Les saisonniers repartiront seuls à la fin du mois.\n${WAY_TO_WORK}`,
      ].join('\n\n'),
      teaser: 'Les champs seront bientôt mûrs…',
      reliability: 'trusted',
      revelation: 'free',
      quietAfterFirst: true,
      action: { kind: 'openWork', tab: tab },
    };
  },
  // Houses whose people will leave if nothing changes (DepartureCauseCatalog.js): told once a month for each cause.
  'group-leaving': ({ houses, label, icon, delay, advice }) => ({
    sourceId: 'city',
    categoryId: 'announcement',
    title: `${label} : des habitants vont partir`,
    body: [
      `${icon} **${houses} maison${houses > 1 ? 's' : ''}** ${houses > 1 ? 'sont concernées' : 'est concernée'}. Sans changement, un premier groupe s’en ira dans **${delay}**.`,
      `## Que faire ?\n${advice}`,
      'Une maison quittée reste **vide** un moment avant que d’autres veuillent s’y installer.',
    ].join('\n\n'),
    teaser: 'On parle de faire ses bagages…',
    reliability: 'trusted',
    revelation: 'free',
    quietAfterFirst: true,
  }),
  // A first house stands, and nobody has heard of the hamlet: only an explorer brings people (docs/gameplay/IMMIGRATION_AND_PRESTIGE.md). Told once in the game.
  'explorer-needed': () => ({
    sourceId: 'city',
    categoryId: 'announcement',
    title: 'Personne ne connaît votre hameau',
    body: [
      'Vos maisons sont **vides**, et le resteront : dans la région, personne ne sait que le hameau existe.',
      `## Que faire ?\nNommez un ${EXPLORER_WORDS.emoji} **${EXPLORER_WORDS.label.toLowerCase()}** parmi vos fondateurs. Il ira parler du hameau dans les villes voisines.\n${WAY_TO_WORK}`,
      `## Ce qu’il lui faut\n- 🏠 une **maison libre** à proposer\n- 🍖 **${EXPEDITION_MEALS_PER_GROUP} repas** de provisions, pris chez lui\n- 🪙 **${EXPEDITION_PAY} €**, payés par la ville`,
      `Chaque groupe lui demande **${EXPEDITION_MEALS_PER_GROUP} jours** et **${EXPEDITION_MEALS_PER_GROUP} repas**. Si sa maison a de quoi, il en cherche jusqu’à **${EXPEDITION_MAX_GROUPS}** par voyage. Dès qu’il a convaincu un groupe, la maison réservée l’indique sur sa fiche.`,
    ].join('\n\n'),
    teaser: 'Les maisons neuves restent silencieuses…',
    reliability: 'trusted',
    revelation: 'free',
  }),
  // The city has reached a level of prestige it never had (PRESTIGE_LEVELS): told once for each level.
  'prestige-level': ({ level }) => {
    const { label, asks, everyDays, waitingGroups } = prestigeFacts(level);
    return {
      sourceId: 'city',
      categoryId: 'announcement',
      title: `Prestige ${level} : ${label.toLowerCase()}`,
      body: [
        `La réputation de la ville grandit. Un groupe vient maintenant **de lui-même** ${everyDays === 1 ? '**chaque jour**' : `tous les **${everyDays} jours**`}, tant qu’il reste des maisons libres.`,
        ...(waitingGroups > 0 ? [`Quand tout est plein, jusqu’à **${waitingGroups} groupes** attendent qu’une maison se construise, et s’y installent aussitôt.`] : []),
        `## Rien n’est acquis\nLe prestige **baisse** dès que la ville passe sous l’un de ces seuils :\n${Object.entries(asks).map(([factor, threshold]) => `- ${LEVEL_FACTORS[factor].emoji} **${threshold}${LEVEL_FACTORS[factor].unit}** ${LEVEL_FACTORS[factor].label.toLowerCase()}`).join('\n')}`,
      ].join('\n\n'),
      teaser: 'On parle de vous sur les routes…',
      reliability: 'trusted',
      revelation: 'free',
      quietAfterFirst: true,
    };
  },
  // Most houses earn enough to pay their rent: the city can lower its housing aid (HousingAidPolicy.js).
  'housing-aid-ready': ({ houses, able, percent, halfPercent, shortAtHalf }) => ({
    sourceId: 'city',
    categoryId: 'announcement',
    title: 'Les habitants peuvent payer leur loyer',
    body: [
      `Depuis deux mois, **${able} maison${able > 1 ? 's' : ''} sur ${houses}** ${able > 1 ? 'gagnent' : 'gagne'} assez pour payer tout ${able > 1 ? 'leur' : 'son'} loyer, une fois les dépenses courantes payées.`,
      `La ville paie encore **${percent} %** des loyers.`,
      `## Que faire ?\nBaissez l’**aide au logement**. À **${halfPercent} %**, ${shortAtHalf === 0 ? 'toutes les maisons paieraient leur part' : `**${shortAtHalf} maison${shortAtHalf > 1 ? 's' : ''}** ne ${shortAtHalf > 1 ? 'pourraient' : 'pourrait'} plus payer`}.\n> administrator > services`,
    ].join('\n\n'),
    teaser: 'Les bourses se remplissent…',
    reliability: 'trusted',
    revelation: 'free',
    quietAfterFirst: true,
    action: { kind: 'openServices' },
  }),
  // November came and no founder is at the collector's post: the housing tax of the year was not collected. Says who collects it.
  'tax-uncollected': () => {
    const collector = FOUNDER_POSTS[TAX_COLLECTOR_POST].label.toLowerCase();
    return {
      sourceId: 'city',
      categoryId: 'announcement',
      title: "L'impôt n'a pas été levé",
      body: [
        `Aucun fondateur n'est **${collector}** : la taxe d’habitation de l'année **n'a pas été collectée**.`,
        `## Que faire ?\nMettez au moins un fondateur au poste de **${collector}**.\n${WAY_TO_WORK}`,
      ].join('\n\n'),
      teaser: 'Les caisses restent vides…',
      reliability: 'trusted',
      revelation: 'free',
    };
  },
  // The State may not spend more than its Treasury holds (docs/gameplay/PLAN_BANK_MONEY.md): in a month it could not pay what it owed, the player is told what stayed unpaid
  // and how to fill the Treasury again. `items`: what was left unpaid, by kind of payment (`{ label, amount }` in euros).
  'state-unpaid': ({ items }) => {
    if (!Array.isArray(items) || items.length === 0) throw new Error('[news] the State\'s unpaid payments are announced with what stayed unpaid (items)');
    const total = items.reduce((sum, item) => sum + item.amount, 0);
    // One list line per payment: the amount in bold, the label first (the layout is richText.js's: headings with `## `, lists with `- `, bold with `**`).
    const listOf = (list, icon) => list.map((item) => `- ${icon} ${item.label} : **${item.amount.toLocaleString('fr-FR')} €**`).join('\n');
    // What the State still owes (it will pay it, the households first, as soon as its Treasury allows) is told apart from what is lost for good.
    const carried = items.filter((item) => item.carried);
    const lost = items.filter((item) => !item.carried);
    return {
      sourceId: 'city',
      categoryId: 'announcement',
      title: `Trésor vide : ${total.toLocaleString('fr-FR')} € impayés`,
      body: [
        carried.length > 0 ? `## Payé plus tard\n${listOf(carried, '⏳')}` : null,
        lost.length > 0 ? `## Perdu\n${listOf(lost, '❌')}` : null,
        '**À faire :** impôts, exportations ou emprunt.',
      ].filter(Boolean).join('\n\n'),
      teaser: 'Les caisses de l\'État sonnent creux…',
      reliability: 'trusted',
      revelation: 'free',
      quietAfterFirst: true,
    };
  },
  // The year opens in a phase that is not an ordinary one (src/shared/climate): the fields will yield more or less than the catalog says.
  'climate-year': ({ year, phase, harvestFactor }) => {
    const words = {
      plentiful: { title: 'Une année généreuse s’annonce', body: 'Le ciel est clément : les champs promettent plus que de coutume. Les greniers se rempliront, mais une récolte trop abondante fait baisser les prix.' },
      poor: { title: 'Une mauvaise année s’annonce', body: 'Le temps est mauvais : les champs donneront moins que de coutume. Les grains seront plus rares et plus chers.' },
      disastrous: { title: 'Une année désastreuse s’annonce', body: 'Hiver rigoureux, pluies noyées : les récoltes seront très en deçà de ce que la ville mange. Prévoyez des greniers, et attendez-vous à la cherté du grain.' },
    }[phase];
    if (!words) throw new Error(`[news] "${phase}" is not a phase of the climate that is announced`);
    const share = Math.round(harvestFactor * 100);
    return {
      sourceId: 'city',
      categoryId: 'announcement',
      title: words.title,
      body: `${words.body} (Année ${year + 1} : les récoltes de blé seront à environ ${share} % de l'ordinaire.)`,
      teaser: words.title,
      reliability: 'trusted',
      revelation: 'free',
    };
  },
  // A partner city offers the city a gift when it has no money left (BenefactorGiftCatalog.js). The dépêche's button accepts it, its choice refuses it (no consequence yet).
  'benefactor-gift': ({ cityName, amount }) => {
    if (!cityName || !Number.isFinite(amount)) throw new Error(`[news] the gift needs the benefactor city's name and the amount, got ${cityName} and ${amount}`);
    const sum = amount.toLocaleString('fr-FR');
    return {
      sourceId: 'city',
      categoryId: 'announcement',
      title: `${cityName} vous offre un don`,
      body: `Curieuse, ${cityName} aimerait vous voir évoluer et sait que vous le lui revaudrez : elle vous donne donc ${sum} € pour vous aider à démarrer.`,
      teaser: `${cityName} tend la main…`,
      action: { kind: 'acceptGift', cityName, amount },
      choices: [{ label: 'Refuser', action: { kind: 'refuseGift' }, page: { body: `Vous remerciez ${cityName} et déclinez son offre. Elle n'en tiendra pas rigueur.` } }],
      reliability: 'trusted',
      revelation: 'free',
    };
  },
  // A partner city decrees an embargo on us (PartnerPolicy): to answer an embargo of ours, or of its own initiative. `flow` is ours (`export`: it stops buying our good, `import`: it stops selling us its own).
  'trade-partner-embargo': ({ cityName, goodName, flow, months, reason }) => {
    if (!cityName || !goodName || !TRADE_FLOW_WORDING[flow] || !Number.isFinite(months)) throw new Error(`[news] a partner embargo needs the city, the good, the flow and its length, got ${cityName}, ${goodName}, ${flow}, ${months}`);
    if (!['retaliation', 'spontaneous'].includes(reason)) throw new Error(`[news] "${reason}" is not a reason of a partner embargo`);
    const why = reason === 'retaliation'
      ? `C'est la **réponse** à l'embargo que vous avez décrété : ${cityName} ne laisse pas passer.`
      : `Ses marchands jugent la relation **dégradée** : un climat tendu, des **droits de douane** trop hauts ou vos propres **embargos** pèsent sur la décision.`;
    return {
      sourceId: 'city',
      categoryId: 'announcement',
      title: `${cityName} décrète un embargo`,
      body: [
        `**${cityName}** a décrété un embargo sur **${goodName}** (${TRADE_FLOW_WORDING[flow]}) pour **${months} mois**.`,
        `## Pourquoi ?\n${why}`,
        '## Que faire ?\n- 🤝 **lever vos propres embargos** sur cette ville\n- 🎁 **faire un don** pour apaiser la relation\n- ⏳ **attendre** : l\'embargo se lève à son terme',
      ].join('\n\n'),
      teaser: `${cityName} ferme sa porte à ${goodName}…`,
      reliability: 'trusted',
      revelation: 'free',
    };
  },
  // A partner city cuts the relation (its `embargoReaction` is to break, and the relation fell under its threshold): no more exchange until a mission renews it.
  'trade-relation-broken': ({ cityName }) => {
    if (!cityName) throw new Error('[news] a broken relation needs the partner\'s name');
    const { cooldownMonths, cost } = DIPLOMATIC_GESTURES.renewal;
    return {
      sourceId: 'city',
      categoryId: 'announcement',
      title: `${cityName} rompt la relation`,
      body: [
        `**${cityName}** met fin à toutes ses relations commerciales avec vous : **plus aucun échange** tant que la relation n'est pas renouée.`,
        `## Que faire ?\nAttendez **${cooldownMonths} mois**, puis envoyez une **mission de renouement** (**${cost.toLocaleString('fr-FR')} €**) depuis la fiche de la ville.\n> administrator > commerce`,
      ].join('\n\n'),
      teaser: `${cityName} tourne le dos…`,
      reliability: 'trusted',
      revelation: 'free',
    };
  },
  // The city's credit rating, with what moved it (SovereignRatingPolicy.js): the price and the length of what it can borrow.
  'credit-rating': ({ grade, criteria }) => {
    if (!grade || !criteria) throw new Error('[news] the credit rating needs its grade and its criteria');
    const reasons = ratingReasonsOf({ criteria }).map(({ text, up }) => `- ${up ? '✅' : '⚠️'} ${text}`);
    return {
      sourceId: 'city',
      categoryId: 'announcement',
      title: `Note de la ville : ${grade}`,
      body: [
        grade === 'D' ? 'La ville est en **défaut** : **plus personne ne lui prête**.' : `La ville est notée **${grade}** : la note fixe le **taux** et la **durée** de ses prêts.`,
        reasons.length ? `## Ce qui la fait\n${reasons.join('\n')}` : RATING_UNMOVED,
      ].join('\n\n'),
      teaser: 'Les prêteurs ont fait leurs comptes…',
      reliability: 'trusted',
      revelation: 'free',
    };
  },
  // The bank's capital is thin against its loans: warned, then its lending frozen by the supervisor (LoanRatePolicy.capitalStatusOf), before it is insolvent.
  'bank-capital': ({ bankType, status, ratio }) => {
    const bank = getBuildingDefinition(bankType)?.displayName;
    if (!bank) throw new Error(`[news] the bank (${bankType}) has no catalog name: its capital cannot be announced`);
    if (!['warning', 'frozen'].includes(status)) throw new Error(`[news] "${status}" is not a state of the bank's capital that is announced`);
    const share = `${(ratio * 100).toFixed(1).replace('.', ',')} %`;
    const frozen = status === 'frozen';
    return {
      sourceId: 'city',
      categoryId: 'announcement',
      title: frozen ? `${bank} ne peut plus prêter` : `${bank} manque de fonds propres`,
      body: `Les fonds propres de la banque ne représentent plus que ${share} de ses prêts. `
        + (frozen
          ? 'Le superviseur a gelé ses prêts : ni la ville ni les entreprises ne peuvent emprunter, tant qu\'elle n\'est pas recapitalisée ou que ses prêts n\'ont pas diminué. '
          : 'Si cela baisse encore, le superviseur gèlera ses prêts. ')
        + '\n\n## Que faire ?\nLa ville peut la **recapitaliser**.\n> administrator > centralBank',
      teaser: frozen ? 'Le crédit est gelé…' : 'La banque s\'amincit…',
      reliability: 'trusted',
      revelation: 'free',
    };
  },
  // The bank's losses ate its capital: it is insolvent. Once a month while it stays so, the player is told what he can do, from the central bank's section.
  'bank-insolvent': ({ bankType, equity }) => {
    const bank = getBuildingDefinition(bankType)?.displayName;
    if (!bank) throw new Error(`[news] the bank (${bankType}) has no catalog name: the insolvency cannot be announced`);
    const shortfall = Math.ceil(-equity).toLocaleString('fr-FR');
    return {
      sourceId: 'city',
      categoryId: 'announcement',
      title: `${bank} est insolvable`,
      body: `Ses pertes dépassent son capital de ${shortfall} € : elle doit plus qu'elle ne possède. Tant que rien n'est décidé, elle continue de fonctionner.\n\n`
        + '## Que faire ?\n- 💰 **la recapitaliser** : la ville apporte ce qui manque\n'
        + '- 🔚 **la liquider** : ses épargnants sont remboursés, la ville garantissant ce que sa caisse ne couvre pas\n'
        + '> administrator > centralBank',
      teaser: 'Les épargnants s\'inquiètent…',
      reliability: 'trusted',
      revelation: 'free',
    };
  },
};

/** What feeds the founders again, said the same way in every dépêche about their hunger. */
function foragersAdvice() {
  return `## Que faire ?\nMettez plus de **${FOUNDER_POSTS[FORAGER_POST].plural.toLowerCase()}**. Ils ne trouvent que la nourriture **sauvage, proche et de saison** ; un marché nourrit aussi les fondateurs.\n${WAY_TO_WORK}`;
}

/**
 * @param {string} milestoneId
 * @param {object} [params]
 */
export function milestoneDraft(milestoneId, params = {}) {
  const draft = MILESTONE_DRAFTS[milestoneId];
  if (!draft) throw new Error(`[news] "${milestoneId}" is not a milestone of NewsDraftCatalog.js: it has no dépêche to announce`);
  return draft(params);
}

/** Catalogue actif — vide jusqu’au prochain design gameplay. */
export const CITY_NEWS_ENTRIES = [];

/** Catalogue actif — vide jusqu’au prochain design gameplay. */
export const CARAVAN_NEWS_ENTRIES = [];
