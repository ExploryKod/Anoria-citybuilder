import { formatEuro } from '../../../../contexts/accounting/presentation/formatMoney.js';
import { DEPARTURE_CAUSES, departureDelay } from '../../../../shared/population/DepartureCauseCatalog.js';
import { groupsToFind } from '../../../../shared/population/ExpeditionPolicy.js';
import { ADVISED_SERVICES } from '../../../../shared/population/DevelopmentCatalog.js';
import { HEALTH_SICK_BELOW } from '../../../../shared/population/HealthFactorCatalog.js';
import { HEALTH_MAX } from '../../../../shared/population/CitizenCatalog.js';
import { skillNameInSentence } from '../../../../shared/population/skillCatalog.js';
import { buildingName, goodLabel } from '../../shell/CatalogVocabulary.js';

/**
 * What the chief advisor says of the hamlet, theme by theme: one finding each, in one or two lines (the Rapport tab, as the chief advisor of Caesar 3).
 *
 * A theme is an ordered list of rules over the facts (`readAdvisorFacts`), the gravest first: the first one that holds speaks. The last one always holds. A new sign to watch is one
 * more rule. A finding says what is, with its figure and its cause; it does not dictate what to do. `mood` finishes the headline "La ville va bien, mais …" (a finding that is
 * fine or not of concern has none); `section` is the tab of the administrator panel to look at, when it is not the theme's own (a function when it depends on the cause).
 */

/** How a theme fares, in the order the report shows them. */
export const REPORT_STATES = Object.freeze([
  Object.freeze({ id: 'problem', label: 'À régler' }),
  Object.freeze({ id: 'watch', label: 'À surveiller' }),
  Object.freeze({ id: 'fine', label: 'Tout va bien' }),
  Object.freeze({ id: 'idle', label: 'Pas encore concerné' }),
]);

/** From what figure a sign is worth a word, or is a problem. First values, to tune by playing. */
export const ADVISOR_THRESHOLDS = Object.freeze({
  unemploymentWatch: 5, // percent of those who look for a job
  unemploymentProblem: 20,
  vacantProblem: 0.5, // share of the posts nobody holds
  sickProblem: 0.2, // share of the inhabitants
  debtProblemMonths: 3, // months in a row a company cannot pay what it owes
  coldRelation: -16, // the satisfaction of a partner, from "fraîche" down
});

const T = ADVISOR_THRESHOLDS;
const many = (count, one, more) => `${count} ${count > 1 ? more : one}`;
const people = (count) => many(count, 'habitant', 'habitants');
const signed = (euros) => `${euros > 0 ? '+' : ''}${formatEuro(euros)}`;

/** The biggest of the named counts. @param {Record<string, number>} counts */
const biggest = (counts) => Object.entries(counts).sort(([, a], [, b]) => b - a)[0][0];

const jobless = (count) => `${many(count, 'habitant', 'habitants')} sans emploi`;
const WHY_JOBLESS = Object.freeze({
  unemployedNoPosts: ({ jobs }) => `${jobless(jobs.unemployed)} (${jobs.unemploymentPercentage} %) : il n’y a pas assez de postes.`,
  unemployedNoSkill: ({ jobs }) => `${jobless(jobs.unemployed)} (${jobs.unemploymentPercentage} %) : les postes vides demandent un autre métier, d’abord « ${missingSkill(jobs)} ».`,
  unemployedNoRoad: ({ jobs }) => `${jobless(jobs.unemployed)} (${jobs.unemploymentPercentage} %) : aucune route ne relie leur maison à un travail.`,
});
const whyJobless = (facts) => {
  const { unemployedNoPosts, unemployedNoSkill, unemployedNoRoad } = facts.jobs.causes;
  return WHY_JOBLESS[biggest({ unemployedNoPosts, unemployedNoSkill, unemployedNoRoad })](facts);
};
/** The trade most asked for among the empty posts. */
function missingSkill(jobs) {
  return skillNameInSentence(biggest(Object.fromEntries(Object.entries(jobs.bySkill).map(([skill, { need }]) => [skill, need]))));
}
const vacancies = ({ jobs }) => `${many(jobs.lack, 'poste vide', 'postes vides')} sur ${jobs.totalNeed} : le métier le plus demandé est « ${missingSkill(jobs)} ».`;

const money = ({ budget }) => `${budget.reason} ${signed(budget.net / 100 / budget.months)} par mois en moyenne, ${formatEuro(budget.cash / 100)} en caisse.`;

const hungry = ({ hunger }) => {
  const { disette, penurie } = hunger;
  if (disette > 0 && penurie > 0) return `${people(hunger.famished)} ont faim : ${penurie} n’ont rien à acheter, ${disette} n’ont pas de quoi payer.`;
  return `${people(hunger.famished)} ${hunger.famished > 1 ? 'ont' : 'a'} faim : ${penurie > 0 ? 'il n’y a rien à acheter' : 'l’argent manque pour payer la nourriture'}.`;
};
/** Who will take the free places. */
function whoComes({ bookings, explorers }) {
  if (bookings.length > 0) return `${many(bookings.length, 'groupe est attendu', 'groupes sont attendus')}`;
  if (explorers.some((trip) => groupsToFind(trip) > 0)) return 'un explorateur cherche des habitants';
  return 'des groupes viendront d’eux-mêmes';
}
const shortReserve = ({ food }) => food.find(({ coverMonths, expectedMonths }) => coverMonths < expectedMonths);
const monthsOf = (months) => `${months.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} mois`;

/** The crisis closest to its next departure, days before months. */
const closestLeaving = (houses) => {
  const unitRank = ({ causeId }) => (DEPARTURE_CAUSES[causeId].unit === 'day' ? 0 : 1);
  return [...houses.leaving].sort((a, b) => Number(a.left > 0) - Number(b.left > 0) || unitRank(a) - unitRank(b) || a.left - b.left)[0];
};
/** Where the cause of a departure is looked into. */
const LEAVING_SECTIONS = Object.freeze({ rentUnpaid: 'services', mortgageUnpaid: 'work', disappointed: 'services', jobless: 'work', hungry: 'market' });
const nextLeaving = ({ houses }) => {
  const crisis = closestLeaving(houses);
  const cause = DEPARTURE_CAUSES[crisis.causeId];
  const when = crisis.left === 0 ? 'les départs ont commencé' : `prochain départ dans ${departureDelay(cause, crisis.left)}`;
  return `${many(crisis.houses, 'maison se vide', 'maisons se vident')} (${cause.label.toLowerCase()}) : ${when}.`;
};

/** The service of a theme that fails the most people, by a count (`losing` or `lacking`); undefined when it fails nobody. */
const worstService = (facts, theme, count) => ADVISED_SERVICES[theme]
  .map((category) => ({ category, ...facts.services[category] }))
  .filter((service) => service[count] > 0)
  .sort((a, b) => b[count] - a[count])[0];
const whyUnserved = ({ buildings, workers }) => {
  if (buildings === 0) return 'le service n’existe pas en ville';
  return workers === 0 ? 'personne n’y travaille' : 'le service ne les atteint pas';
};
/** The rules every theme made of services shares. */
const serviceRules = (theme, mood) => [
  {
    state: 'problem', mood, section: 'services', holds: (f) => worstService(f, theme, 'losing'),
    says: (f) => {
      const service = worstService(f, theme, 'losing');
      return `${goodLabel(service.category)} : ${people(service.losing)} n’en profitent plus, leur maison va perdre un niveau (${whyUnserved(service)}).`;
    },
  },
  {
    state: 'watch', mood, section: 'services', holds: (f) => worstService(f, theme, 'lacking'),
    says: (f) => {
      const service = worstService(f, theme, 'lacking');
      return `${goodLabel(service.category)} : attendu par ${people(service.lacking)} pour évoluer (${whyUnserved(service)}).`;
    },
  },
];
const servicesAsked = (facts, theme) => ADVISED_SERVICES[theme].filter((category) => facts.services[category].asked > 0);
const serviceTheme = ({ id, label, mood }) => ({
  id, label, section: 'services',
  rules: [
    ...serviceRules(id, mood),
    { state: 'idle', holds: (f) => servicesAsked(f, id).length === 0, says: () => 'Personne n’en a encore besoin.' },
    { state: 'fine', holds: () => true, says: (f) => `Tous ceux qui en ont besoin sont servis : ${servicesAsked(f, id).map(goodLabel).join(', ')}.` },
  ],
});

const WAITS = Object.freeze({ builders: 'personne pour y travailler', goods: 'il manque des matériaux', money: 'il manque de l’argent' });
const stoppedSites = ({ sites }) => sites.filter(({ waiting }) => waiting !== null);
/** Up to two names of the buildings concerned. */
const names = (list) => [...new Set(list.map(({ type }) => buildingName(type)))].slice(0, 2).join(', ');

const coldest = ({ trade }) => [...trade.relations].sort((a, b) => a.satisfaction - b.satisfaction)[0];
const balance = ({ trade }) => `${signed(trade.year.currentBalance)} cette année`;

/** @type {ReadonlyArray<{ id: string, label: string, section: string, rules: ReadonlyArray<{ state: string, holds: (facts: object) => unknown, says: (facts: object) => string, mood?: string, section?: string | ((facts: object) => string) }> }>} */
export const ADVISOR_THEMES = Object.freeze([
  {
    id: 'food', label: 'Alimentation', section: 'market',
    rules: [
      { state: 'problem', mood: 'elle a faim', holds: (f) => f.hunger.famished > 0, says: hungry },
      {
        state: 'watch', mood: 'la faim menace', holds: (f) => f.hunger.atRisk.disette + f.hunger.atRisk.penurie > 0,
        says: (f) => `${people(f.hunger.atRisk.disette + f.hunger.atRisk.penurie)} sans assez de nourriture pour finir le mois.`,
      },
      {
        state: 'watch', mood: 'ses réserves sont basses', holds: shortReserve,
        says: (f) => `Réserves basses : ${monthsOf(shortReserve(f).coverMonths)} de nourriture, il en faudrait ${monthsOf(shortReserve(f).expectedMonths)}.`,
      },
      { state: 'fine', holds: () => true, says: () => 'Tout le monde mange à sa faim.' },
    ],
  },
  {
    id: 'finances', label: 'Finances', section: 'finances',
    rules: [
      { state: 'problem', mood: 'son Trésor est en danger', holds: (f) => f.budget.status === 'critical', says: money },
      { state: 'watch', mood: 'elle dépense trop', holds: (f) => f.budget.status === 'declining', says: money },
      { state: 'fine', holds: () => true, says: money },
    ],
  },
  {
    id: 'employment', label: 'Emploi', section: 'work',
    rules: [
      { state: 'problem', mood: 'le chômage y est fort', holds: (f) => f.jobs.unemploymentPercentage >= T.unemploymentProblem, says: whyJobless },
      { state: 'problem', mood: 'elle manque de bras', holds: (f) => f.jobs.lack > 0 && f.jobs.lack / f.jobs.totalNeed >= T.vacantProblem, says: vacancies },
      { state: 'watch', mood: 'du travail y manque', holds: (f) => f.jobs.unemploymentPercentage >= T.unemploymentWatch, says: whyJobless },
      { state: 'watch', mood: 'des postes y restent vides', holds: (f) => f.jobs.lack > 0, says: vacancies },
      { state: 'idle', holds: (f) => f.jobs.totalNeed === 0, says: () => 'La ville n’a encore aucun poste à pourvoir.' },
      { state: 'fine', holds: () => true, says: (f) => `${many(f.jobs.totalAssigned, 'poste occupé', 'postes occupés')}, aucun poste vide.` },
    ],
  },
  {
    id: 'housing', label: 'Habitants et logement', section: 'services',
    rules: [
      { state: 'problem', mood: 'des habitants la quittent', holds: (f) => f.houses.leaving.length > 0, says: nextLeaving, section: (f) => LEAVING_SECTIONS[closestLeaving(f.houses).causeId] },
      { state: 'idle', holds: (f) => f.houses.count === 0, says: () => 'Seuls les fondateurs vivent ici.' },
      {
        state: 'watch', mood: 'des maisons y restent évitées', holds: (f) => f.houses.banned > 0,
        says: (f) => `Personne ne veut s’installer dans ${many(f.houses.banned, 'maison', 'maisons')} : les anciens habitants en sont partis.`,
      },
      {
        state: 'watch', mood: 'des familles sont en deuil', holds: (f) => f.houses.mourning > 0,
        says: (f) => `${many(f.houses.mourning, 'maison', 'maisons')} en deuil : personne ne s’y installe pour l’instant.`,
      },
      {
        state: 'watch', mood: 'elle n’a plus de place', holds: (f) => f.houses.calling === 0,
        says: (f) => `Les maisons sont pleines (${people(f.houses.inhabitants)}) : personne d’autre ne peut s’installer.`,
      },
      {
        state: 'watch', mood: 'personne ne la connaît', section: 'work',
        holds: ({ arrivals }) => !arrivals.cityKnown && arrivals.bookings.length === 0 && arrivals.explorers.every((trip) => groupsToFind(trip) === 0 && trip.found === 0),
        says: (f) => `${many(f.houses.free, 'place libre', 'places libres')}, mais la ville est inconnue : sans explorateur, personne ne viendra.`,
      },
      { state: 'fine', holds: () => true, says: (f) => `${many(f.houses.free, 'place libre', 'places libres')} : ${whoComes(f.arrivals)}.` },
    ],
  },
  {
    id: 'health', label: 'Santé', section: 'health',
    rules: [
      {
        state: 'problem', mood: 'elle est malade', holds: (f) => f.health.average !== null && (f.health.average < HEALTH_SICK_BELOW || f.health.sick / f.health.citizens >= T.sickProblem),
        says: (f) => `${many(f.health.sick, 'malade', 'malades')} sur ${people(f.health.citizens)}, santé moyenne de ${Math.round(f.health.average)} sur ${HEALTH_MAX}.`,
      },
      ...serviceRules('health', 'les soins y manquent'),
      {
        state: 'watch', mood: 'elle compte des malades', holds: (f) => f.health.sick > 0,
        says: (f) => `${many(f.health.sick, 'malade', 'malades')} sur ${people(f.health.citizens)}, santé moyenne de ${Math.round(f.health.average)} sur ${HEALTH_MAX}.`,
      },
      { state: 'idle', holds: (f) => f.health.average === null, says: () => 'Les fondateurs se portent bien.' },
      { state: 'fine', holds: () => true, says: (f) => `Aucun malade, santé moyenne de ${Math.round(f.health.average)} sur ${HEALTH_MAX}.` },
    ],
  },
  serviceTheme({ id: 'education', label: 'Éducation', mood: 'l’instruction y manque' }),
  serviceTheme({ id: 'security', label: 'Sécurité', mood: 'elle est mal protégée' }),
  serviceTheme({ id: 'leisure', label: 'Loisirs', mood: 'elle s’ennuie' }),
  {
    id: 'companies', label: 'Entreprises', section: 'companyAid',
    rules: [
      {
        state: 'problem', mood: 'sa banque vacille', section: 'centralBank', holds: (f) => ['frozen', 'insolvent'].includes(f.companies.bank?.capitalStatus),
        says: (f) => (f.companies.bank.insolvent ? 'La banque a perdu plus que son capital.' : 'La banque n’a plus assez de capital : elle ne prête plus.'),
      },
      { state: 'problem', mood: 'une entreprise va fermer', holds: (f) => f.companies.threats.length > 0, says: (f) => closing(f) },
      { state: 'problem', mood: 'ses entreprises sont en difficulté', holds: (f) => f.companies.indebted[0]?.months >= T.debtProblemMonths, says: (f) => debts(f) },
      { state: 'watch', mood: 'des entreprises s’endettent', holds: (f) => f.companies.indebted.length > 0, says: (f) => debts(f) },
      {
        state: 'watch', mood: 'sa banque est fragile', section: 'centralBank', holds: (f) => f.companies.bank?.capitalStatus === 'warning',
        says: () => 'Le capital de la banque devient mince face à ses prêts.',
      },
      { state: 'idle', holds: (f) => f.companies.count === 0, says: () => 'Aucune entreprise en ville.' },
      { state: 'fine', holds: () => true, says: (f) => (f.companies.count > 1 ? `Les ${f.companies.count} entreprises paient ce qu’elles doivent.` : 'L’entreprise de la ville paie ce qu’elle doit.') },
    ],
  },
  {
    id: 'trade', label: 'Commerce extérieur', section: 'commerce',
    rules: [
      { state: 'idle', holds: (f) => f.trade.relations.length === 0, says: () => 'Aucune ville partenaire.' },
      {
        state: 'problem', mood: 'son commerce est rompu', holds: (f) => f.trade.relations.some(({ status }) => status !== 'active'),
        says: (f) => `Échanges arrêtés avec ${f.trade.relations.filter(({ status }) => status !== 'active').map(({ name }) => name).join(', ')}.`,
      },
      {
        state: 'watch', mood: 'un partenaire se lasse', holds: (f) => coldest(f).satisfaction <= T.coldRelation,
        says: (f) => `Relation ${coldest(f).satisfactionTier} avec ${coldest(f).name}. Balance : ${balance(f)}.`,
      },
      { state: 'watch', mood: 'elle achète plus qu’elle ne vend', holds: (f) => f.trade.year.currentBalance < 0, says: (f) => `La ville achète plus qu’elle ne vend : ${balance(f)}.` },
      { state: 'fine', holds: () => true, says: (f) => `${many(f.trade.relations.length, 'ville prête à commercer', 'villes prêtes à commercer')}. Balance : ${balance(f)}.` },
    ],
  },
  {
    id: 'buildings', label: 'Bâtiments', section: 'finances',
    rules: [
      {
        state: 'problem', mood: 'des bâtiments vont s’écrouler', holds: (f) => f.buildings.atRisk.length > 0,
        says: (f) => `${many(f.buildings.atRisk.length, 'bâtiment peut', 'bâtiments peuvent')} s’écrouler, faute d’entretien payé : ${names(f.buildings.atRisk)}.`,
      },
      {
        state: 'watch', mood: 'ses murs s’abîment', holds: (f) => f.buildings.worn.length > 0,
        says: (f) => `${many(f.buildings.worn.length, 'bâtiment s’abîme', 'bâtiments s’abîment')}, faute d’entretien payé : ${names(f.buildings.worn)}.`,
      },
      {
        state: 'watch', mood: 'un chantier est arrêté', section: 'work', holds: (f) => stoppedSites(f).length > 0,
        says: (f) => {
          const [first, ...others] = stoppedSites(f);
          return `Chantier arrêté, ${buildingName(first.type)} : ${WAITS[first.waiting]}.${others.length > 0 ? ` ${many(others.length, 'autre attend', 'autres attendent')}.` : ''}`;
        },
      },
      { state: 'fine', holds: () => true, says: (f) => `Tout est solide.${f.sites.length > 0 ? ` ${many(f.sites.length, 'chantier avance', 'chantiers avancent')}.` : ''}` },
    ],
  },
]);

function closing({ companies }) {
  const [first] = companies.threats;
  return `${buildingName(first.type)} risque de fermer ${first.monthsLeft === 0 ? 'ce mois-ci' : `dans ${first.monthsLeft} mois`} : ses dettes ne sont pas payées.`;
}

function debts({ companies }) {
  const { indebted, count } = companies;
  const owed = indebted.reduce((sum, company) => sum + company.owed, 0);
  return `${many(indebted.length, 'entreprise', 'entreprises')} sur ${count} en retard de paiement (${formatEuro(owed)}) : ${names(indebted)}.`;
}

/**
 * @param {Awaited<ReturnType<typeof import('../../../../composition/advisorFacts.js').readAdvisorFacts>>} facts
 * @returns {{ headline: string, groups: Array<{ id: string, label: string, findings: Array<{ id: string, label: string, state: string, text: string, section: string, mood?: string }> }> }}
 *   the findings by state, the gravest first, in the order of the themes within a state; a state nobody is in is left out
 */
export function advisorReportOf(facts) {
  const findings = ADVISOR_THEMES.map(({ id, label, section, rules }) => {
    const rule = rules.find(({ holds }) => holds(facts));
    const place = typeof rule.section === 'function' ? rule.section(facts) : (rule.section ?? section);
    if (!place) throw new Error(`[advisor] the finding of "${id}" names no section of the administrator panel to look into`);
    return { id, label, state: rule.state, text: rule.says(facts), section: place, mood: rule.mood };
  });
  const groups = REPORT_STATES.map((state) => ({ ...state, findings: findings.filter((finding) => finding.state === state.id) })).filter((group) => group.findings.length > 0);
  return { headline: headlineOf(findings), groups };
}

/** From this many problems the city is said to fare badly. */
const BAD_FROM = 3;

/** The feeling of the whole city, from its gravest findings. */
function headlineOf(findings) {
  const moods = (state) => findings.filter((finding) => finding.state === state).map(({ mood }) => mood);
  const problems = moods('problem');
  if (problems.length >= BAD_FROM) return `La ville va mal : ${problems[0]} et ${problems[1]}.`;
  if (problems.length > 0) return `La ville tient bon, mais ${problems.join(' et ')}.`;
  const [watched] = moods('watch');
  return watched ? `La ville va bien, mais ${watched}.` : 'La ville va bien.';
}
