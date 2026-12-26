import { WEALTHY_HOME_LEVEL } from './ImmigrationCatalog.js';

/**
 * Why people leave a house: a whole group each time (HouseMovesCatalog.js). Data only: the engine (RunDepartures.js) knows no cause by name, it reads each one from here.
 *
 * - `signal`: the name of what is measured for a house, a count of days or months in a row of distress (0 = fine).
 * - `unit`: `day` or `month`, what the counts of the cause are in, and how often it is judged.
 * - `warnFrom`: from this many the house voices a warning (no one has left yet).
 * - `threshold`: from this many a group leaves, each time it is judged while it lasts.
 * - `wholeHouse`: everyone leaves at once, instead of a group (they lose the house itself).
 * - `repopulationDelay`: once the distress is over, nobody moves into a house that lost people to it for this long (a penalty).
 * - Words, as the Messages tab shows them: `icon` and `label` (the warning, short), `warning` (its tooltip; `{left}` = what is left before the first departure, with its unit),
 *   `reason` (the tooltip of the departures: "<left> of the <of> inhabitants left: <reason>"; said of an empty house too). The visible text of the departures is "<icon> x/y" (inhabitants left / inhabitants when
 *   the distress began). `penalty` and `penaltyDetail` (`{left}`) word the `repopulationDelay` the house is serving, in the same way. `advice` is what the dépêche of the first
 *   warning tells the player to do.
 */
export const DEPARTURE_CAUSES = Object.freeze({
  rentUnpaid: Object.freeze({
    signal: 'rentUnpaid',
    unit: 'month',
    warnFrom: 1,
    threshold: 2,
    repopulationDelay: 2,
    icon: '🏚️',
    label: 'Loyer impayé',
    warning: 'Nous ne pouvons plus payer le loyer : sans paiement, un groupe d’habitants partira dans {left}',
    reason: 'la maison ne pouvait plus payer son loyer',
    penalty: 'Repeuplement bloqué',
    penaltyDetail: 'Personne ne veut s’installer ici avant {left} : les anciens habitants sont partis sans payer le loyer',
    advice: 'Donnez un **emploi payé** à ces habitants, ou augmentez les **aides** de la ville.',
  }),
  mortgageUnpaid: Object.freeze({
    signal: 'mortgageUnpaid',
    unit: 'month',
    warnFrom: 1,
    threshold: 3,
    wholeHouse: true,
    repopulationDelay: 1,
    icon: '🔑',
    label: 'Mensualité impayée',
    warning: 'Nous ne pouvons plus rembourser la maison : sans paiement, nous la perdrons et partirons tous dans {left}',
    reason: 'ils ne pouvaient plus rembourser le prêt de leur maison',
    penalty: 'Repeuplement bloqué',
    penaltyDetail: 'Personne ne veut s’installer ici avant {left} : les anciens habitants ont perdu la maison, faute de la rembourser',
    advice: 'Donnez un **emploi payé** à ces habitants, ou **reportez** leurs mensualités : bouton « Propriété » de la maison.',
  }),
  disappointed: Object.freeze({
    signal: 'disappointed',
    unit: 'month',
    warnFrom: 3,
    threshold: 6,
    wholeHouse: true,
    repopulationDelay: 1,
    icon: '💎',
    label: 'Fortunés déçus',
    warning: `Nous attendons une maison de niveau ${WEALTHY_HOME_LEVEL} et un métier à notre mesure : sinon, nous repartirons tous avec notre fortune dans {left}`,
    reason: 'la ville ne leur a pas offert la vie ni le métier qu’ils attendaient',
    penalty: 'Repeuplement bloqué',
    penaltyDetail: 'Personne ne veut s’installer ici avant {left} : les anciens habitants sont repartis déçus',
    advice: `Ces habitants fortunés veulent une maison de **niveau ${WEALTHY_HOME_LEVEL}**, puis un **métier** que ce niveau ouvre. La fiche de leur maison dit ce qui lui manque.`,
  }),
  jobless: Object.freeze({
    signal: 'jobless',
    unit: 'day',
    warnFrom: 5,
    threshold: 15,
    repopulationDelay: 15,
    icon: '💼',
    label: 'Aucun emploi',
    warning: 'Personne ici n’a d’emploi payé : un groupe d’habitants partira dans {left}',
    reason: 'personne n’y avait d’emploi payé',
    penalty: 'Repeuplement bloqué',
    penaltyDetail: 'Personne ne veut s’installer ici avant {left} : les anciens habitants n’ont pas trouvé d’emploi',
    advice: 'Un seul **emploi payé** par maison suffit à la garder. Cueillir ou bâtir en amateur n’en est pas un : ouvrez des **postes** pour leur métier.',
  }),
  hungry: Object.freeze({
    signal: 'hungry',
    unit: 'day',
    warnFrom: 4,
    threshold: 10,
    repopulationDelay: 15,
    icon: '🍽️',
    label: 'Aucun repas',
    warning: 'Nous n’avons plus rien à manger : un groupe d’habitants partira dans {left}',
    reason: 'ils n’avaient plus rien à manger',
    penalty: 'Repeuplement bloqué',
    penaltyDetail: 'Personne ne veut s’installer ici avant {left} : les anciens habitants y ont eu faim',
    advice: 'Mettez plus d’habitants à **cueillir**, ou approvisionnez le **marché** qui les sert.',
  }),
});

/** @returns {ReadonlyArray<[string, typeof DEPARTURE_CAUSES[keyof typeof DEPARTURE_CAUSES]]>} every cause with its id, in the order of the ids: the server judges them in the same one */
export function departureCauses() {
  return Object.entries(DEPARTURE_CAUSES).sort(([a], [b]) => (a < b ? -1 : 1));
}

/** "3 jours", "1 jour", "2 mois". @param {{ unit: string }} cause @param {number} count */
export const departureDelay = (cause, count) => `${count} ${cause.unit === 'month' ? 'mois' : count > 1 ? 'jours' : 'jour'}`;
