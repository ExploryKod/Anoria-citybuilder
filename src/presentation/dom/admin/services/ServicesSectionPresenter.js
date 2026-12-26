import { getResourceRoles } from '../../../../shared/building-catalog/resourceRoleQueries.js';
import { getServiceCategories } from '../../../../shared/resource-catalog/ResourceCategoryCatalog.js';
import { formatEuro } from '../../../../contexts/accounting/presentation/formatMoney.js';
import { goodLabel } from '../../shell/CatalogVocabulary.js';
import { createSliderRow } from '../sliderRow.js';

/**
 * The Services tab, for the active hamlet. First what the city's aids cost, then the share of the rents and of the houses' upkeep the city pays, then one subsidy slider per social service. A service that no building
 * of the hamlet provides yet is greyed out and disabled: a subsidy needs a service to pay for.
 */
export class ServicesSectionPresenter {
  /** @param {{ accounting: object, construction: object }} deps */
  constructor({ accounting, construction }) {
    this.accounting = accounting;
    this.construction = construction;
    this.bounds = accounting.getFiscalSliderBounds();
  }

  async refresh() {
    const board = document.getElementById('services-board');
    if (!board) throw new Error('[services] #services-board is missing from the page');

    const [subsidies, rows, houseMaintenanceSubsidyRate, housingAidRate, affordability, aidBoard] = await Promise.all([
      this.accounting.getServiceSubsidies(),
      this.construction.listAllBuildingRows(),
      this.accounting.getHouseMaintenanceSubsidyRate(),
      this.accounting.getHousingAidRate(),
      this.accounting.getHousingAffordability(),
      this.accounting.getCityAidBoard(),
    ]);
    const provided = providedServices(rows);

    // The rents: the city pays the share the player sets to the owner, the household owes the rest only.
    const housingAid = createSliderRow({
      label: 'Aide au logement',
      scope: 'Part des loyers',
      min: this.bounds.housingAidPercent.min,
      max: this.bounds.housingAidPercent.max,
      value: Math.round(housingAidRate * 100),
      unit: '%',
      ariaLabel: 'Aide au logement, en pourcentage du loyer : la ville paie cette part au propriétaire, les habitants paient le reste',
      consequence: (percent) => housingConsequence(percent, affordability),
      store: (value) => this.accounting.setHousingAidRate(value / 100),
    });

    // The upkeep of the houses: the hamlet pays the share the player sets to the owner (the property company), which bears the rest and covers it with the rents.
    const upkeep = createSliderRow({
      label: 'Entretien des maisons',
      scope: 'Subvention',
      min: this.bounds.houseMaintenanceSubsidyPercent.min,
      max: this.bounds.houseMaintenanceSubsidyPercent.max,
      value: Math.round(houseMaintenanceSubsidyRate * 100),
      unit: '%',
      ariaLabel: "Subvention de l'entretien des maisons, en pourcentage : le hameau paie cette part au propriétaire, qui porte le reste et le couvre avec les loyers",
      store: (value) => this.accounting.setHouseMaintenanceSubsidyRate(value / 100),
    });
    const upkeepHint = document.createElement('p');
    upkeepHint.className = 'commerce-customs-hint';
    upkeepHint.textContent = "Le hameau paie cette part de l'entretien de chaque maison à son propriétaire (la SCI), qui porte le reste : ce sont les loyers qui le couvrent.";

    board.replaceChildren(
      aidBoardCard(aidBoard),
      housingAid,
      upkeep,
      upkeepHint,
      ...getServiceCategories().map((service) =>
        createSliderRow({
          label: goodLabel(service),
          scope: provided.has(service) ? 'Subvention' : 'Aucun bâtiment',
          active: provided.has(service),
          min: this.bounds.serviceSubsidyPercent.min,
          max: this.bounds.serviceSubsidyPercent.max,
          value: subsidies[service],
          unit: '%',
          ariaLabel: `Subvention du service ${goodLabel(service)}, en pourcentage`,
          dataset: { service },
          store: (value) => this.accounting.setServiceSubsidy(service, value),
        })
      )
    );
  }

}

/**
 * What the housing aid would do at a rate, from what the houses earned over the last months.
 * @param {number} percent
 * @param {{ houses: number, shortAt: (rate: number) => number } | null} affordability
 */
export function housingConsequence(percent, affordability) {
  if (!affordability) return 'Il faut deux mois de comptes et une maison louée pour savoir qui pourrait payer.';
  const short = affordability.shortAt(percent / 100);
  if (short === 0) return `À ${percent} %, toutes les maisons peuvent payer leur part.`;
  return `À ${percent} %, ${short} maison${short > 1 ? 's' : ''} ne ${short > 1 ? 'pourraient' : 'pourrait'} plus payer.`;
}

/**
 * "Aides de la ville": what each aid cost over the last month, the total, what the city earned, and how long its Treasury lasts at this pace.
 * @param {{ aids: Array<{ label: string, cost: number }>, total: number, income: number, spending: number, monthsLeft: number | null } | null} board null before the first month is settled
 */
function aidBoardCard(board) {
  const card = document.createElement('div');
  card.className = 'taxes-row';
  const title = document.createElement('h3');
  title.className = 'taxes-row-label city-aids__title';
  title.textContent = 'Aides de la ville';
  card.append(title);
  if (!board) {
    const hint = document.createElement('p');
    hint.className = 'commerce-customs-hint';
    hint.textContent = 'Le premier bilan arrive à la fin du mois.';
    card.append(hint);
    return card;
  }
  const list = document.createElement('dl');
  list.className = 'city-aids';
  const line = (label, value, strong = false) => {
    const row = document.createElement('div');
    row.className = `city-aids__line${strong ? ' city-aids__line--total' : ''}`;
    const term = document.createElement('dt');
    term.textContent = label;
    const figure = document.createElement('dd');
    figure.textContent = value;
    row.append(term, figure);
    list.append(row);
  };
  for (const { label, cost } of board.aids) line(label, formatEuro(cost));
  line('Total des aides du mois', formatEuro(board.total), true);
  line('Recettes de la ville', formatEuro(board.income));
  line('Dépenses de la ville', formatEuro(board.spending));
  line('Le trésor tient encore', board.monthsLeft === null ? 'il ne baisse pas' : `${board.monthsLeft} mois`, true);
  card.append(list);
  return card;
}

/**
 * The services the buildings of the given rows provide: a building's `distributor` role names what it gives to houses.
 * @param {ReadonlyArray<{ type: string }>} rows
 * @returns {Set<string>}
 */
export function providedServices(rows) {
  const services = new Set(getServiceCategories());
  const provided = new Set();
  for (const row of rows) {
    for (const entry of getResourceRoles(row.type)) {
      if (entry.role !== 'distributor') continue;
      for (const category of entry.categories) {
        if (services.has(category)) provided.add(category);
      }
    }
  }
  return provided;
}
