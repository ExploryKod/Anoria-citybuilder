import { compareIds } from '../../../../shared/ordering/compareIds.js';
import { accountKeyOf, PERSONAL_ACCOUNT } from '../../domain/policies/AccountKeyPolicy.js';
import { CASH_ACCOUNTS } from '../../domain/policies/EntryLegsPolicy.js';

/** The household's claim on its bank: its savings. */
export const SAVINGS_ACCOUNT = '275';

/**
 * Application service — the people who leave the city take their money along: their share of what their household holds, its account and its savings (the bank gives them
 * back first). A house nobody lives in any more keeps nothing on its personal account, whatever emptied it: only its walls and the capital of its business stay
 * (docs/gameplay/IMMIGRATION_AND_PRESTIGE.md). What it owes the city for its house is taken first (MortgageBook.js). The money goes abroad: the central bank converts it at the month's close, from balances
 * (BankRefinancing.centraliseExternal). The server writes the same lines (`anoria-rs/anoria-core/src/immigration.rs`).
 */
export class SettleEmigration {
  /**
   * @param {object} deps
   * @param {() => string} deps.requireActiveHamletId
   * @param {() => Promise<Array<{ id: string, name: string, pop: number }>>} deps.listHouses every house of the hamlet, with who lives there once they have left
   * @param {() => Promise<string | null>} deps.findBankBuildingId
   * @param {(params: { turn: number, houseId: string, funds: number }) => Promise<number>} deps.leaveHouse the house is empty: its loan is closed with that money and, if the household owned it, the city takes it back; returns what was paid, in centimes
   * @param {() => Promise<import('../../domain/policies/LegsFold.js').LegsFold>} deps.getLegsFold
   * @param {(params: object) => Promise<{ recorded: boolean, reason?: string }>} deps.recordLedgerEntry
   */
  constructor(deps) {
    this.deps = deps;
  }

  /**
   * @param {{ time: number, stage: 'day' | 'month', leavers: ReadonlyArray<{ houseId: string, left: number, before: number }> }} params `stage`: the departures of the day, or those the
   *   month's settlement caused on the same day
   */
  async execute({ time, stage, leavers }) {
    const hamletId = this.deps.requireActiveHamletId();
    const gone = new Map(leavers.map((move) => [move.houseId, move]));
    const bankId = await this.deps.findBankBuildingId();
    for (const { id, name, pop } of (await this.deps.listHouses()).sort((a, b) => compareIds(a.id, b.id))) {
      const move = gone.get(id);
      if (pop > 0 && !move) continue;
      const accountKey = accountKeyOf({ accountBuildingId: id, accountKind: PERSONAL_ACCOUNT });
      const fold = await this.deps.getLegsFold();
      const held = (accounts) => accounts.reduce((sum, account) => sum + fold.balanceOf(account, { hamletId, accountKey }), 0);
      const shareOf = (centimes) => Math.max(0, pop === 0 ? centimes : Math.floor((centimes * move.left) / move.before));
      const [cash, savings] = [shareOf(held([...CASH_ACCOUNTS])), bankId ? shareOf(held([SAVINGS_ACCOUNT])) : 0];
      const key = `emigration:${stage}:${time}:${id}`;
      if (savings > 0) {
        const common = { turn: time, amount: savings / 100, description: `Épargne rendue à ceux qui partent - ${name}`, transactionId: `${key}:savings` };
        await this.#record({ ...common, type: 'withdrawal', accountBuildingId: id, accountKind: PERSONAL_ACCOUNT, counterpartyBuildingId: bankId, businessKey: `${key}:savings` });
        await this.#record({ ...common, type: 'withdrawal_paid', accountBuildingId: bankId, accountKind: null, counterpartyBuildingId: id, businessKey: `${key}:savings:bank` });
      }
      const repaid = pop === 0 ? await this.deps.leaveHouse({ turn: time, houseId: id, funds: cash + savings }) : 0;
      const taken = cash + savings - repaid;
      if (taken > 0) {
        await this.#record({
          turn: time, type: 'emigration_transfer', amount: taken / 100, description: `Argent emporté par ceux qui partent - ${name}`,
          accountBuildingId: id, accountKind: PERSONAL_ACCOUNT, businessKey: key,
        });
      }
    }
  }

  async #record(line) {
    const result = await this.deps.recordLedgerEntry(line);
    if (!result.recorded && result.reason !== 'duplicate_business_key') throw new Error(`[emigration] the ${line.type} line "${line.description}" was not recorded: ${result.reason}`);
  }
}
