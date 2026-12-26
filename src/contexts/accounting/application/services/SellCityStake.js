import { accountKeyOf, PERSONAL_ACCOUNT } from '../../domain/policies/AccountKeyPolicy.js';
import { aidEntriesOf, bookEquityOf, companyAidOf, costOfShares, sharesHeldIn } from '../../domain/policies/CompanyAidLedgerPolicy.js';
import { valueOfShares } from '../../domain/policies/CompanyAidPolicy.js';

/**
 * Application service — the city sells shares it holds in a company to a private holder: the property company, out of its account, or a household, out of its savings at the
 * bank. They are sold at what they are worth now (the price of a share, CompanyAidPolicy); the city books the difference with what they cost it as a gain or a loss, and the
 * dividends of the shares go to their new holder (SettleCompanyAid). A sale the buyer cannot pay, or of shares the city does not hold, is refused with its reason.
 */
export class SellCityStake {
  /**
   * @param {object} deps
   * @param {() => string} deps.requireActiveHamletId
   * @param {() => Promise<Array<object>>} deps.getJournalEntries
   * @param {() => Promise<import('../../domain/policies/LegsFold.js').LegsFold>} deps.getLegsFold
   * @param {() => Promise<Array<{ id: string, accountKind: string, name: string, money: number, bankId?: string }>>} deps.listBuyers who can buy: the property company, and the households with
   *   savings (`bankId`: the bank that keeps them); `money`: what each can spend, in euros
   * @param {(buildingId: string) => Promise<boolean>} deps.isCompany
   * @param {(params: object) => Promise<{ recorded: boolean, reason?: string }>} deps.recordWithdrawal RecordHouseholdWithdrawal.execute
   * @param {(params: object) => Promise<{ recorded: boolean, reason?: string }>} deps.recordLedgerEntry
   */
  constructor(deps) {
    this.deps = deps;
  }

  /**
   * @param {{ buildingId: string, shares: number, buyerId: string, time: number }} params
   * @returns {Promise<{ sold: true, shares: number, amount: number, gain: number } | { sold: false, reason: 'no_buyer' | 'buyer_insufficient_funds' | 'not_enough_shares', amount?: number }>} euros
   */
  async execute({ buildingId, shares, buyerId, time }) {
    if (!Number.isFinite(shares) || !(shares > 0)) throw new Error(`[stake] the shares sold must be more than 0, got ${shares}`);
    if (!(await this.deps.isCompany(buildingId))) throw new Error(`[stake] building ${buildingId} is not a company: it has no shares`);
    const entries = aidEntriesOf(await this.deps.getJournalEntries());
    const aid = companyAidOf(entries, buildingId);
    if (shares > sharesHeldIn(entries, buildingId).city + 1e-9) return { sold: false, reason: 'not_enough_shares' };
    const buyer = (await this.deps.listBuyers()).find((candidate) => candidate.id === buyerId);
    if (!buyer) return { sold: false, reason: 'no_buyer' };
    const hamletId = this.deps.requireActiveHamletId();
    const equity = bookEquityOf((await this.deps.getLegsFold()).totalsOf({ hamletId, accountKey: accountKeyOf({ accountBuildingId: buildingId }) }));
    const centimes = valueOfShares({ shares, equity, totalShares: aid.totalShares });
    const gain = centimes - costOfShares(aid, shares);
    // Savings are drawn in whole euros: what is over stays in the household's cash.
    const spent = buyer.accountKind === PERSONAL_ACCOUNT ? Math.ceil(centimes / 100) * 100 : centimes;
    if (Math.round(buyer.money * 100) < spent) return { sold: false, reason: 'buyer_insufficient_funds', amount: centimes / 100 };

    const words = `(${Math.round(shares * 100) / 100} parts)`;
    if (buyer.accountKind === PERSONAL_ACCOUNT) {
      const drawn = await this.deps.recordWithdrawal({ turn: time, houseId: buyer.id, bankId: buyer.bankId, amount: spent / 100, description: `Retrait sur l'épargne pour acheter des parts ${words}` });
      if (!drawn.recorded) throw new Error(`[stake] the savings of ${buyer.id} were not drawn: ${drawn.reason}`);
    }
    const common = { turn: time, amount: centimes / 100, shares, description: `Parts cédées par la ville ${words}`, buildingInstanceId: buildingId, transactionId: `stake:${buildingId}:${time}`, counterpartyBuildingId: buildingId };
    const key = (type) => `${type}:${hamletId}:${accountKeyOf({ accountBuildingId: buildingId })}:${time}`;
    const lines = [
      { ...common, type: 'stake_sold', accountBuildingId: null },
      { ...common, type: 'stake_bought', accountBuildingId: buyer.id, accountKind: buyer.accountKind },
    ];
    if (gain !== 0) {
      lines.push({
        turn: time, type: gain > 0 ? 'od_stake_gain' : 'od_stake_loss', amount: Math.abs(gain) / 100, description: `[OD] ${gain > 0 ? 'Gain' : 'Perte'} sur les parts cédées ${words}`,
        buildingInstanceId: buildingId, accountBuildingId: null, counterpartyBuildingId: buildingId,
      });
    }
    for (const line of lines) {
      const result = await this.deps.recordLedgerEntry({ ...line, businessKey: key(line.type) });
      if (!result.recorded) throw new Error(`[stake] the ${line.type} line was not recorded: ${result.reason}`);
    }
    return { sold: true, shares, amount: centimes / 100, gain: gain / 100 };
  }
}
