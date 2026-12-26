import { compareIds } from '../../../../shared/ordering/compareIds.js';
import { MORTGAGE_DEFERRAL_MONTHS } from '../../../../shared/accounting-catalog/HousingFinanceCatalog.js';
import { MONTHS_PER_YEAR } from '../../../../shared/time/TimeCalendar.js';
import { PERSONAL_ACCOUNT } from '../../domain/policies/AccountKeyPolicy.js';
import { HOUSE_TITLE_TYPE } from '../../domain/policies/HouseTitlePolicy.js';
import { dueOf, instalmentOf, mortgagesOf } from '../../domain/policies/MortgagePolicy.js';

const deferralKey = (houseId, year, monthIndex) => `info_mortgage_deferred:${houseId}:${year}:${monthIndex}`;

/**
 * The loans of the city to the households that have their house built, and the titles of the houses, written in the journal (MortgagePolicy.js, HouseTitlePolicy.js). The player signs,
 * puts off and closes them here; the instalments of the month and what becomes of the loan of a household that left are played by the server too (anoria-rs/anoria-core/src/mortgages.rs).
 */
export class MortgageBook {
  /**
   * @param {object} deps
   * @param {() => string} deps.requireActiveHamletId
   * @param {(turn: number) => { year: number, monthIndex: number, month?: string }} deps.getTimeInfo
   * @param {() => number} deps.getDaysPerMonth
   * @param {(houseId: string) => Promise<string>} deps.nameOf the house as the catalog names it, for the journal
   * @param {(houseId: string) => Promise<number>} deps.fundsOf what the household has on its personal account, in centimes
   * @param {() => Promise<Array<object>>} deps.getJournalEntries the latest first
   * @param {(params: object) => Promise<{ recorded: boolean, reason?: string }>} deps.recordLedgerEntry
   */
  constructor(deps) {
    this.deps = deps;
  }

  /** The loans still running. @returns {Promise<Map<string, import('../../domain/policies/MortgagePolicy.js').Mortgage>>} */
  async open() {
    return mortgagesOf(await this.deps.getJournalEntries());
  }

  /** The household signs. @param {{ turn: number, houseId: string, principal: number, rate: number, months: number }} params `principal`: the most the city lends, in centimes */
  async sign({ turn, houseId, principal, rate, months }) {
    if ((await this.open()).has(houseId)) throw new Error(`[mortgage] the household of ${houseId} already has a loan`);
    await this.#must({
      ...(await this.#line(houseId, turn, 'info_mortgage_signed', 'Prêt immobilier signé')), amount: principal / 100,
      loan: { interestRate: rate, durationMonths: months }, businessKey: `info_mortgage_signed:${houseId}:${turn}`,
    });
  }

  /** The house stands: the instalments begin. @param {{ turn: number, houseId: string }} params */
  async start({ turn, houseId }) {
    const loan = (await this.open()).get(houseId);
    if (!loan) throw new Error(`[mortgage] the house ${houseId} stands and its household has no loan`);
    if (loan.drawn === 0) throw new Error(`[mortgage] the house ${houseId} stands and nothing was lent for it`);
    const instalment = instalmentOf({ principal: loan.drawn, rate: loan.rate, months: loan.months });
    await this.#must({ ...(await this.#line(houseId, turn, 'info_mortgage_started', 'Première mensualité fixée')), amount: instalment / 100, businessKey: `info_mortgage_started:${houseId}:${turn}` });
  }

  /** Who the house belongs to from now on. @param {{ turn: number, houseId: string, owner: { buildingId: string, accountKind: string } | null }} params null for the city */
  async giveTitle({ turn, houseId, owner }) {
    await this.#must({
      turn, type: HOUSE_TITLE_TYPE, amount: 0, description: `Titre de propriété - ${await this.deps.nameOf(houseId)}`, buildingInstanceId: houseId,
      accountBuildingId: owner?.buildingId ?? null, accountKind: owner?.accountKind ?? null, businessKey: `${HOUSE_TITLE_TYPE}:${houseId}:${turn}:${owner?.buildingId ?? 'city'}`,
    });
  }

  /** The player puts the next instalments off, the one of the month under way included: the loan lasts longer. @param {{ turn: number, houseId: string }} params */
  async defer({ turn, houseId }) {
    if ((await this.open()).get(houseId)?.instalment == null) throw new Error(`[mortgage] the household of ${houseId} has no instalment to put off`);
    const { year, monthIndex } = this.deps.getTimeInfo(turn);
    const common = await this.#line(houseId, turn, 'info_mortgage_deferred', 'Mensualité reportée');
    for (let later = 0; later < MORTGAGE_DEFERRAL_MONTHS; later += 1) {
      const key = year * MONTHS_PER_YEAR + monthIndex + later;
      const result = await this.deps.recordLedgerEntry({ ...common, amount: 0, businessKey: deferralKey(houseId, Math.floor(key / MONTHS_PER_YEAR), key % MONTHS_PER_YEAR) });
      if (!result.recorded && result.reason !== 'duplicate_business_key') throw new Error(`[mortgage] the deferral of ${houseId} was not recorded: ${result.reason}`);
    }
  }

  /** The instalments of a month, after the rents and before the savings: paid whole out of the household's account, or not at all. @param {{ time: number, deliveredTime: number }} params */
  async settleMonth({ time, deliveredTime }) {
    const { year, monthIndex } = this.deps.getTimeInfo(deliveredTime);
    const firstDay = deliveredTime - (deliveredTime % this.deps.getDaysPerMonth());
    const entries = await this.deps.getJournalEntries();
    const putOff = new Set(entries.filter(({ type }) => type === 'info_mortgage_deferred').map(({ businessKey }) => businessKey));
    for (const loan of [...mortgagesOf(entries).values()].sort((a, b) => compareIds(a.houseId, b.houseId))) {
      const { houseId } = loan;
      if (loan.instalment === null || loan.startedTurn > firstDay || putOff.has(deferralKey(houseId, year, monthIndex))) continue;
      const due = dueOf(loan);
      const month = `${houseId}:${year}:${monthIndex}`;
      if ((await this.deps.fundsOf(houseId)) < due.total) {
        await this.#must({ ...(await this.#line(houseId, time, 'info_mortgage_missed', 'Mensualité impayée')), amount: due.total / 100, businessKey: `info_mortgage_missed:${month}` });
        continue;
      }
      await this.#pay({ time, houseId, kind: 'interest', centimes: due.interest, key: month });
      await this.#pay({ time, houseId, kind: 'principal', centimes: due.principal, key: month });
      if (due.principal === loan.owed) await this.#close({ turn: time, houseId, label: 'Prêt immobilier remboursé' });
    }
  }

  /**
   * The household is gone, or its house is: what it has on its account repays the loan first, the rest is lost for the city.
   * @param {{ turn: number, houseId: string, funds: number }} params `funds`: what it can pay with, in centimes
   * @returns {Promise<number>} what it paid, in centimes
   */
  async foreclose({ turn, houseId, funds }) {
    const loan = (await this.open()).get(houseId);
    if (!loan) return 0;
    const paid = Math.min(loan.owed, Math.max(0, funds));
    const key = `${houseId}:closed:${turn}`;
    await this.#pay({ time: turn, houseId, kind: 'principal', centimes: paid, key });
    const lost = loan.owed - paid;
    if (lost > 0) {
      const common = { turn, amount: lost / 100, description: `Prêt immobilier perdu - ${await this.deps.nameOf(houseId)}`, buildingInstanceId: houseId, transactionId: `mortgage_lost:${key}` };
      await this.#must({ ...common, type: 'od_mortgage_lost', counterpartyBuildingId: houseId, businessKey: `od_mortgage_lost:${key}` });
      await this.#must({ ...common, type: 'od_mortgage_abandoned', accountBuildingId: houseId, accountKind: PERSONAL_ACCOUNT, businessKey: `od_mortgage_abandoned:${key}` });
    }
    await this.#close({ turn, houseId, label: 'Prêt immobilier clos' });
    return paid;
  }

  async #close({ turn, houseId, label }) {
    await this.#must({ ...(await this.#line(houseId, turn, 'info_mortgage_closed', label)), amount: 0, businessKey: `info_mortgage_closed:${houseId}:${turn}` });
  }

  /** Both sides of a payment. */
  async #pay({ time, houseId, kind, centimes, key }) {
    if (centimes <= 0) return;
    const [paid, received, label] = kind === 'interest'
      ? ['mortgage_interest_paid', 'mortgage_interest_received', 'Intérêts du prêt immobilier']
      : ['mortgage_repaid', 'mortgage_repayment_received', 'Prêt immobilier remboursé'];
    const common = { turn: time, amount: centimes / 100, description: `${label} - ${await this.deps.nameOf(houseId)}`, buildingInstanceId: houseId, transactionId: `mortgage_${kind}:${key}` };
    await this.#must({ ...common, type: paid, accountBuildingId: houseId, accountKind: PERSONAL_ACCOUNT, businessKey: `${paid}:${key}` });
    await this.#must({ ...common, type: received, counterpartyBuildingId: houseId, businessKey: `${received}:${key}` });
  }

  async #line(houseId, turn, type, label) {
    return { turn, type, description: `[Informatif] ${label} - ${await this.deps.nameOf(houseId)}`, buildingInstanceId: houseId, accountBuildingId: houseId, accountKind: PERSONAL_ACCOUNT };
  }

  async #must(line) {
    const result = await this.deps.recordLedgerEntry(line);
    if (!result.recorded) throw new Error(`[mortgage] the ${line.type} line "${line.description}" was not recorded: ${result.reason}`);
  }
}
