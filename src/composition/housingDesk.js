import { isTent } from '../shared/building-identity/houseLevel.js';
import { BUILDING_KIND_HOUSE, resolveBuildingKind } from '../shared/building-identity/BuildingKind.js';
import { houseIsOutsideHealth } from '../shared/population/workforceQueries.js';
import { residentsCountOf } from '../shared/population/residentsCount.js';
import { rentalValueOf } from '../shared/population/rentalValue.js';
import { compareIds } from '../shared/ordering/compareIds.js';
import { MONTHS_PER_YEAR } from '../shared/time/TimeCalendar.js';
import { LEGAL_FORMS } from '../shared/accounting-catalog/LegalFormCatalog.js';
import { MORTGAGE_DEFERRAL_MONTHS } from '../shared/accounting-catalog/HousingFinanceCatalog.js';
import { dueOf, scheduleOf } from '../contexts/accounting/domain/policies/MortgagePolicy.js';
import { canTakeGroup } from '../contexts/housing/domain/policies/HouseCallPolicy.js';

/** What a house of the first level is let for each month, in centimes: the share of its rental value the property company asks, its costs apart. @param {string} type */
const firstRentOf = (type) => {
  const { rentYield } = LEGAL_FORMS.sci.regime;
  if (!(rentYield > 0)) throw new Error('[housing] the property company\'s legal form gives no rentYield');
  return Math.round((rentalValueOf(type, 1) * rentYield * 100) / MONTHS_PER_YEAR);
};

/**
 * Composition: what the player reads and orders about the real houses (docs/gameplay/TENTS_AND_HOUSES.md), whether from the property company's screen, from the sheet of a house or for
 * the guiding dépêches. Amounts are centimes, but for the settings (euros and fractions, as they are kept).
 * @param {object} deps
 * @param {() => object} deps.accounting
 * @param {() => object} deps.housing
 * @param {ReturnType<import('./housingWorks.js').createHousingWorks>} deps.housingWorks
 * @param {() => Promise<ReadonlyArray<object>>} deps.listRows the buildings of the hamlet
 * @param {() => number} deps.currentTurn
 * @param {() => Promise<void>} deps.showFunds shows what the city can spend, after an order that may have moved it
 */
export function createHousingDesk({ accounting, housing, housingWorks, listRows, currentTurn, showFunds }) {
  const books = () => accounting().housing;
  const ordered = async (order) => {
    const result = await order;
    await showFunds();
    return result;
  };
  const dwellings = async () => (await listRows())
    .filter(({ type }) => resolveBuildingKind(type) === BUILDING_KIND_HOUSE && !houseIsOutsideHealth(type))
    .sort((a, b) => compareIds(a.instanceId, b.instanceId));

  /** The yearly rate the city pays on what it borrowed, weighted by what each loan was; null when it owes nothing. */
  async function costOfMoney() {
    const loans = await accounting().getActiveLoans();
    const amount = loans.reduce((sum, loan) => sum + loan.amount, 0);
    return amount > 0 ? loans.reduce((sum, loan) => sum + loan.amount * loan.interestRate, 0) / amount : null;
  }

  /** How the loans to the households stand: how many run, how many are late, how many households live on a single wage. */
  async function riskOf(loans) {
    const running = [...loans.values()];
    const wages = await Promise.all(running.map(async ({ houseId }) => (await accounting().getHouseResidents(houseId)).filter(({ status }) => status === 'worker').length));
    return { running: running.length, late: running.filter(({ missedInARow }) => missedInARow > 0).length, singleWage: wages.filter((count) => count <= 1).length, owed: running.reduce((sum, { owed }) => sum + owed, 0) };
  }

  return {
    /** All the property company's screen shows. */
    async describeCompany() {
      const [rows, account, settings, fund, loans] = [await dwellings(), await books().companyAccount(), await books().getSettings(), await books().fund(), await books().openLoans()];
      const ownerOf = await books().ownersOf();
      const tents = [];
      for (const row of rows.filter(isTent)) {
        const { works, quote, company, offer, loan } = await housingWorks.describe(row.instanceId);
        tents.push({ houseId: row.instanceId, type: row.type, x: row.x, y: row.y, inhabitants: residentsCountOf(row), price: quote.own, rent: firstRentOf(row.type), income: offer?.income ?? null, missing: company?.missing ?? null,
          building: works !== null, loan: loan !== null,
          // The money alone may be missing: the household itself could repay.
          creditworthy: offer !== null && (offer.refusal === null || offer.refusal === 'fund') });
      }
      const turn = currentTurn();
      const houses = rows.filter((row) => !isTent(row)).map((row) => ({
        houseId: row.instanceId, type: row.type, level: row.level, x: row.x, y: row.y, inhabitants: residentsCountOf(row), booked: Boolean(row.booking), hasRoom: canTakeGroup({ ...row, pop: residentsCountOf(row) }, turn),
        owner: ownerOf(row.instanceId), price: books().priceOf(row),
      })).filter(({ owner }) => owner !== 'household');
      return {
        company: account && { cash: await books().cashOf(account), origins: await books().companyOrigins() },
        settings, fund, costOfMoney: await costOfMoney(), risk: await riskOf(loans), tents, houses,
      };
    },

    /** All the sheet of a house says of its walls: who owns them, the works, the loan and what could be done. @param {string} houseId */
    async describeHouse(houseId) {
      const found = await housingWorks.describe(houseId);
      const { loan, house } = found;
      const due = loan && loan.instalment !== null ? dueOf(loan) : null;
      const hasCompany = (await books().companyAccount()) !== null;
      return {
        ...found, hasCompany, deferralMonths: MORTGAGE_DEFERRAL_MONTHS,
        loan: loan && { ...loan, due, schedule: due ? scheduleOf(loan) : [] },
        price: found.tent ? null : books().priceOf(house),
        rent: found.tent ? firstRentOf(house.type) : null,
        household: house.wealthy === true && house.pop > 0 ? { fortune: await books().householdMoney(houseId) } : null,
      };
    },

    /** @param {number} amount in euros @returns {Promise<boolean>} false when the Treasury cannot */
    giveCapital: (amount) => ordered(books().giveCapital({ turn: currentTurn(), amount })),
    setSettings: (partial) => ordered(books().setSettings(partial)),
    /** @param {string} houseId */
    orderForCompany: (houseId) => ordered(housingWorks.orderForCompany({ houseId, turn: currentTurn() })),
    /** @param {string} houseId */
    lendToHousehold: (houseId) => ordered(housingWorks.lendToHousehold({ houseId, turn: currentTurn() })),
    /** @param {string} houseId */
    defer: (houseId) => books().book.defer({ turn: currentTurn(), houseId }),
    /** @param {{ houseId: string, centimes: number }} params */
    cede: ({ houseId, centimes }) => ordered(books().cede({ turn: currentTurn(), houseId, centimes })),
    /** @param {string} houseId */
    searchTenants: (houseId) => housing().searchTenants({ turn: currentTurn(), houseId }),
  };
}
