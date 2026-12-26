import { EXPEDITION_PAY } from '../../../../shared/population/ImmigrationCatalog.js';
import { PERSONAL_ACCOUNT } from '../../domain/policies/AccountKeyPolicy.js';

/** Application service — the city pays an explorer's journey to his household when he leaves; a Treasury that cannot pay it keeps him home. */
export class PayExplorer {
  /** @param {(params: object) => Promise<{ recorded: boolean, reason?: string }>} recordLedgerEntry */
  constructor(recordLedgerEntry) {
    this.recordLedgerEntry = recordLedgerEntry;
  }

  /** @param {{ turn: number, houseId: string, cityName: string }} params @returns {Promise<boolean>} whether it was paid */
  async execute({ turn, houseId, cityName }) {
    const key = `exploration:${turn}:${houseId}`;
    const common = { turn, amount: EXPEDITION_PAY, description: `Voyage d’un explorateur à ${cityName}`, transactionId: key };
    const paid = await this.recordLedgerEntry({ ...common, type: 'exploration_pay', accountBuildingId: null, counterpartyBuildingId: houseId, businessKey: key });
    if (!paid.recorded && paid.reason === 'treasury_insufficient') return false;
    const received = paid.recorded
      ? await this.recordLedgerEntry({ ...common, type: 'household_exploration_pay', accountBuildingId: houseId, accountKind: PERSONAL_ACCOUNT, businessKey: `${key}:household` })
      : paid;
    if (!received.recorded) throw new Error(`[explorer] the pay of the journey ${key} was not recorded: ${received.reason}`);
    return true;
  }
}
