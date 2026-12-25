import { housingTaxBreakdownOf, housingTaxByHouse } from '../../../domain/policies/HousingTaxPolicy.js';
import { buildHousingTaxPaymentBusinessKey } from '../../../domain/policies/LedgerBusinessKeys.js';
import { PERSONAL_ACCOUNT } from '../../../domain/policies/AccountKeyPolicy.js';

/**
 * Collect the housing tax (taxe d'habitation) once per fiscal year in November: the city's lump sum (`housing_tax`, unchanged), and one
 * `housing_tax_paid` debit per taxed house on its own personal account — the house's share must show on its own
 * Finances tab, not only disappear into the city-wide total.
 */
export class CollectHousingTax {
  /**
   * @param {object} deps
   * @param {import('../../queries/treasury/GetTreasurySnapshot.js').GetTreasurySnapshot} deps.getTreasurySnapshot
   * @param {{ execute: Function }} deps.recordHousingTaxIncome
   * @param {{ execute: Function }} deps.recordLedgerEntry
   * @param {{ listHouses: () => Promise<Array<object>> }} deps.houseReadPort
   * @param {() => Promise<number>} deps.getHousingTaxRate the rate levied, a fraction of the rental value
   * @param {(time: number) => { year: number, monthIndex: number }} deps.getTimeInfo
   * @param {() => Promise<boolean>} deps.hasTaxCollector whether a founder is at the tax collector's post
   */
  constructor({
    getTreasurySnapshot,
    recordHousingTaxIncome,
    recordLedgerEntry,
    houseReadPort,
    getHousingTaxRate,
    getTimeInfo,
    hasTaxCollector,
    requireActiveHamletId,
  }) {
    this.requireActiveHamletId = requireActiveHamletId;
    this.hasTaxCollector = hasTaxCollector;
    this.getTreasurySnapshot = getTreasurySnapshot;
    this.recordHousingTaxIncome = recordHousingTaxIncome;
    this.recordLedgerEntry = recordLedgerEntry;
    this.houseReadPort = houseReadPort;
    this.getHousingTaxRate = getHousingTaxRate;
    this.getTimeInfo = getTimeInfo;
  }

  /** @param {{ time?: number }} [params] */
  async execute({ time = 0 } = {}) {
    const timeInfo = this.getTimeInfo(time);

    if (timeInfo.monthIndex !== 10) {
      return this.getTreasurySnapshot.execute();
    }

    const budget = await this.getTreasurySnapshot.execute();
    const lastTaxYear = budget.lastTaxYear ?? -1;

    if (timeInfo.year === lastTaxYear) {
      return budget;
    }

    // Nobody collects the tax without a tax collector (the mayor's house): nothing is written, and the turn says so (its dépêche is announced
    // once a year). It stays to be collected the day a collector lives in the city, within the same November.
    if (!(await this.hasTaxCollector())) {
      return { ...budget, housingTaxUncollectedYear: timeInfo.year };
    }

    const houses = await this.houseReadPort.listHouses();
    const owed = housingTaxByHouse(houses, await this.getHousingTaxRate());
    if (owed.length === 0) {
      return budget;
    }

    const taxBreakdown = housingTaxBreakdownOf(owed);
    await this.recordHousingTaxIncome.execute({
      turn: budget.turn,
      amount: taxBreakdown.total,
      description: `Taxe d’habitation (${owed.length} log.) - Novembre`,
      taxYear: timeInfo.year,
      taxBreakdown,
    });

    const hamletId = this.requireActiveHamletId();
    for (const { houseId, rentalValue, amount } of owed) {
      await this.recordLedgerEntry.execute({
        turn: budget.turn,
        type: 'housing_tax_paid',
        amount,
        description: `Taxe d’habitation (valeur locative ${rentalValue} €) - Novembre`,
        businessKey: buildHousingTaxPaymentBusinessKey(houseId, timeInfo.year, hamletId),
        accountBuildingId: houseId,
        accountKind: PERSONAL_ACCOUNT,
        taxYear: timeInfo.year,
      });
    }

    return this.getTreasurySnapshot.execute();
  }
}
