import { buildRentBusinessKey } from '../../domain/policies/LedgerBusinessKeys.js';
import { PERSONAL_ACCOUNT, businessAccountOf } from '../../domain/policies/AccountKeyPolicy.js';
import { houseEnterpriseOf, houseEnterprises } from '../../../../shared/population/workforceQueries.js';
import { rentDebtsOf, rentOfMonth } from '../../domain/policies/RentPolicy.js';
import { STATE_ARREARS_KINDS, stateArrearsTypesOf } from '../../../../shared/accounting-catalog/StateArrearsCatalog.js';
import { scaleEuros } from '../../../../shared/money/fixedPoint.js';
import { payablesOf, planCompanyPayments } from '../../domain/policies/DebtPolicy.js';
import { PAYABLE_KINDS } from '../../domain/catalogs/PayableCatalog.js';

/**
 * Application service — once a month, every house but the owner's own pays its rent to the owner (the mayor's house, whose residents hold the owner
 * skill). The rent falls due whether or not the house can pay (`info_rent_due`); the house pays what it owes, its debt included, as far as its money
 * goes (`rent_paid` on its personal account, `rent_received` on the owner's business account), and what it cannot pay stays a debt, derived from the
 * journal (see RentPolicy.js). With no owner there is nobody to be paid: no rent falls due. Run after the month's other charges, so the money a house
 * has is what is left of its month. Each line is written once per house and per month: the business key refuses a second one.
 *
 * The city's housing aid pays the owner a share of each rent (`housing_aid`): the house owes the rest only, so neither its debt nor its departure ever comes from that
 * share. When the Treasury is empty, the city owes the owner its share (StateArrearsCatalog.js).
 */
export class SettleHouseRents {
  /**
   * @param {object} deps
   * @param {(turn: number) => { year: number, monthIndex: number, month?: string }} deps.getTimeInfo
   * @param {() => number} deps.getDaysPerMonth
   * @param {() => Promise<{ ownerId: string, ownerType: string, ownerName: string, tenants: Array<{ id: string, name: string, livedInSince: number }> } | null>} deps.getRentalHouses the house of the owner and the houses
   *   that pay it (named as the catalog names them, for the journal lines), or null when no house is an owner
   * @param {(rentals: object) => Promise<{ rents: Record<string, number> }>} deps.getRentQuote the monthly rent the owner asks each house, by its id: it shares the upkeep it bears by their rental value,
   *   within the hamlet's rent control (see rentQuoteOf)
   * @param {() => Promise<number>} deps.getHousingAidRate the share of each rent the city pays, a fraction
   * @param {(rentals: object, houseType: string) => Promise<number>} deps.getPremisesRent the monthly rent of the premises a house's business works in (see premisesRentOf)
   * @param {(houseId: string, businessAccount: string) => Promise<number>} deps.businessFundsOf what a business account of a house holds now
   * @param {() => Promise<Array<object>>} deps.getJournalEntries the journal lines (the debts are derived from them)
   * @param {(houseId: string) => Promise<number>} deps.fundsOf what a house has in its personal account now
   * @param {(params: object) => Promise<{ recorded: boolean, reason?: string }>} deps.recordLedgerEntry
   */
  constructor(deps) {
    this.deps = deps;
  }

  /**
   * @param {object} params
   * @param {number} params.time the turn the lines are dated by
   * @param {number} params.deliveredTime a turn of the month being settled
   * @returns {Promise<{ stateUnpaid: Record<string, number> }>} what the city's Treasury could not pay, in euros by kind of payment
   */
  async execute({ time, deliveredTime }) {
    const rentals = await this.deps.getRentalHouses();
    if (!rentals) return { stateUnpaid: {} };
    const aidRate = await this.deps.getHousingAidRate();
    if (!(aidRate >= 0 && aidRate <= 1)) throw new Error(`[rent] the housing aid is a share between 0 and 1, got ${aidRate}`);
    let aidUnpaid = 0;
    const timeInfo = this.deps.getTimeInfo(deliveredTime);
    const { rents } = await this.deps.getRentQuote(rentals);
    const entries = await this.deps.getJournalEntries();
    const debts = rentDebtsOf(entries);
    const payables = payablesOf(entries);
    const monthLabel = `${timeInfo.month} ${timeInfo.year}`;
    const { ownerId } = rentals;
    // The rents are the income of the owner's property company: its business account, not the house's other enterprises'.
    const ownerBusinessAccount = businessAccountOf(houseEnterpriseOf(rentals.ownerType, 'rental').id);

    if (STATE_ARREARS_KINDS.housing_aid.creditorAccount !== ownerBusinessAccount) {
      throw new Error(`[rent] the housing aid is owed to "${STATE_ARREARS_KINDS.housing_aid.creditorAccount}" (StateArrearsCatalog), but the owner's account is "${ownerBusinessAccount}"`);
    }

    for (const { id: tenantId, type, name, livedInSince } of rentals.tenants) {
      // A household that moved in during the month owes nothing for it: its first rent is the next month's, which it lived in whole.
      if (!Number.isInteger(livedInSince)) throw new Error(`[rent] house ${tenantId} does not say since when it is lived in, got ${livedInSince}`);
      if (livedInSince > deliveredTime - (deliveredTime % this.deps.getDaysPerMonth())) continue;
      const aid = Math.round(scaleEuros(rents[tenantId], aidRate) * 100);
      const month = rentOfMonth({
        rent: (Math.round(rents[tenantId] * 100) - aid) / 100,
        debt: debts.get(tenantId) ?? 0,
        funds: await this.deps.fundsOf(tenantId),
      });
      const names = `${name} → ${rentals.ownerName}`;

      if (aid > 0 && !(await this.#payAid({ aid, tenantId, ownerId, ownerBusinessAccount, names, time, timeInfo, monthLabel }))) aidUnpaid += aid;

      if (month.due > 0) {
        await this.#record({
          turn: time,
          type: 'info_rent_due',
          amount: month.due,
          description: `[Informatif] Loyer dû ${names} - ${monthLabel}`,
          businessKey: buildRentBusinessKey('info_rent_due', tenantId, ownerId, timeInfo.year, timeInfo.monthIndex),
          accountBuildingId: ownerId,
          accountKind: ownerBusinessAccount,
          counterpartyBuildingId: tenantId,
        });
      }
      if (month.paid > 0) {
        await this.#record({
          turn: time,
          type: 'rent_paid',
          amount: month.paid,
          description: `Loyer payé ${names} - ${monthLabel}`,
          businessKey: buildRentBusinessKey('rent_paid', tenantId, ownerId, timeInfo.year, timeInfo.monthIndex),
          accountBuildingId: tenantId,
          accountKind: PERSONAL_ACCOUNT,
          counterpartyBuildingId: ownerId,
          transactionId: `${timeInfo.year}:${timeInfo.monthIndex}:rent:${tenantId}:${ownerId}`,
        });
        await this.#record({
          turn: time,
          type: 'rent_received',
          amount: month.paid,
          description: `Loyer perçu ${names} - ${monthLabel}`,
          businessKey: buildRentBusinessKey('rent_received', tenantId, ownerId, timeInfo.year, timeInfo.monthIndex),
          accountBuildingId: ownerId,
          accountKind: ownerBusinessAccount,
          counterpartyBuildingId: tenantId,
          transactionId: `${timeInfo.year}:${timeInfo.monthIndex}:rent:${tenantId}:${ownerId}`,
        });
      }

      await this.#settlePremises({ tenant: { id: tenantId, type, name }, rentals, ownerBusinessAccount, payables, time, timeInfo, monthLabel });
    }
    return { stateUnpaid: aidUnpaid > 0 ? { housing_aid: aidUnpaid / 100 } : {} };
  }

  /** The city's share of one rent, the city's line first: a Treasury that cannot pay it owes it. @returns {Promise<boolean>} whether it was paid */
  async #payAid({ aid, tenantId, ownerId, ownerBusinessAccount, names, time, timeInfo, monthLabel }) {
    const line = (type, description, account) => ({
      turn: time, type, amount: aid / 100, description,
      businessKey: buildRentBusinessKey(type, tenantId, ownerId, timeInfo.year, timeInfo.monthIndex),
      ...account,
    });
    const city = { accountBuildingId: null, counterpartyBuildingId: ownerId };
    const transactionId = `${timeInfo.year}:${timeInfo.monthIndex}:housing_aid:${tenantId}:${ownerId}`;
    const words = `Aide au logement ${names} - ${monthLabel}`;
    const paid = await this.deps.recordLedgerEntry({ ...line('housing_aid', words, city), transactionId });
    if (!paid.recorded && paid.reason === 'treasury_insufficient') {
      await this.#record(line(stateArrearsTypesOf('housing_aid').payable, `[OD] ${words} : à payer`, city));
      return false;
    }
    if (!paid.recorded && paid.reason !== 'duplicate_business_key') throw new Error(`[rent] the housing aid "${words}" was not recorded: ${paid.reason}`);
    await this.#record({ ...line('housing_aid_received', words, { accountBuildingId: ownerId, accountKind: ownerBusinessAccount, counterpartyBuildingId: tenantId }), transactionId });
    return true;
  }

  /**
   * The business of a house (its cooperative) rents the premises it works in from the owner, apart from the household's rent. It pays its old debt of
   * rent first, then the rent of the month, as far as its own account goes; what it cannot pay is a debt (see DebtPolicy.js), booked on both sides: a charge
   * to pay for the business, an income to collect for the owner.
   */
  async #settlePremises({ tenant, rentals, ownerBusinessAccount, payables, time, timeInfo, monthLabel }) {
    const business = houseEnterprises(tenant.type).enterprises.find((enterprise) => enterprise.activity === 'recipes');
    if (!business) return;
    const rent = await this.deps.getPremisesRent(rentals, tenant.type);
    const businessAccount = businessAccountOf(business.id);
    const { ownerId } = rentals;
    const owed = [...payables.values()].find((debt) => debt.debtorId === tenant.id && debt.accountKind === businessAccount && debt.kind === 'premises_rent' && debt.creditorId === ownerId);
    if (!(rent > 0) && !owed) return;
    const rank = PAYABLE_KINDS.premises_rent.rank;
    const plan = planCompanyPayments({
      cash: Math.round((await this.deps.businessFundsOf(tenant.id, businessAccount)) * 100),
      debts: owed ? [{ id: 'debt', rank, amount: owed.centimes }] : [],
      charges: [{ id: 'rent', rank, amount: Math.round(rent * 100) }],
    });
    const names = `${tenant.name} · ${business.label} → ${rentals.ownerName}`;
    // The tenant pays and the owner receives: two écritures, one flow.
    const pay = async (paidType, receivedType, centimes, label) => {
      if (centimes <= 0) return;
      const key = (type) => buildRentBusinessKey(type, tenant.id, ownerId, timeInfo.year, timeInfo.monthIndex);
      const transactionId = `${timeInfo.year}:${timeInfo.monthIndex}:${paidType}:${tenant.id}:${ownerId}`;
      await this.#record({ turn: time, type: paidType, amount: centimes / 100, description: `${label} payé ${names} - ${monthLabel}`, businessKey: key(paidType), accountBuildingId: tenant.id, accountKind: businessAccount, counterpartyBuildingId: ownerId, transactionId });
      await this.#record({ turn: time, type: receivedType, amount: centimes / 100, description: `${label} perçu ${names} - ${monthLabel}`, businessKey: key(receivedType), accountBuildingId: ownerId, accountKind: ownerBusinessAccount, counterpartyBuildingId: tenant.id, transactionId });
    };
    await pay(PAYABLE_KINDS.premises_rent.settlement, 'premises_rent_debt_received', plan.debtPaid.get('debt') ?? 0, 'Loyer du local impayé');
    await pay('premises_rent_paid', 'premises_rent_received', plan.chargePaid.get('rent') ?? 0, 'Loyer du local');
    const unpaid = plan.chargeUnpaid.get('rent') ?? 0;
    if (unpaid > 0) {
      await this.#record({ turn: time, type: PAYABLE_KINDS.premises_rent.payable, amount: unpaid / 100, description: `[OD] Loyer du local non payé ${names} - ${monthLabel}`, businessKey: buildRentBusinessKey(PAYABLE_KINDS.premises_rent.payable, tenant.id, ownerId, timeInfo.year, timeInfo.monthIndex), buildingInstanceId: tenant.id, accountBuildingId: tenant.id, accountKind: businessAccount, counterpartyBuildingId: ownerId, transactionId: `${timeInfo.year}:${timeInfo.monthIndex}:rent_due:${tenant.id}` });
      await this.#record({ turn: time, type: 'od_receivable_premises_rent', amount: unpaid / 100, description: `[OD] Loyer du local à encaisser ${names} - ${monthLabel}`, businessKey: buildRentBusinessKey('od_receivable_premises_rent', tenant.id, ownerId, timeInfo.year, timeInfo.monthIndex), buildingInstanceId: tenant.id, accountBuildingId: ownerId, accountKind: ownerBusinessAccount, counterpartyBuildingId: tenant.id, transactionId: `${timeInfo.year}:${timeInfo.monthIndex}:rent_due:${tenant.id}` });
    }
  }

  /** A month already settled is not charged again; any other refusal is a defect, not a skipped line. */
  async #record(line) {
    const result = await this.deps.recordLedgerEntry(line);
    if (!result.recorded && result.reason !== 'duplicate_business_key') {
      throw new Error(`[rent] the ${line.type} line "${line.description}" was not recorded: ${result.reason}`);
    }
  }
}
