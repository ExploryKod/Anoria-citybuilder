import {
  buildInfoMovementBusinessKey,
  formatInfoMovementDescription,
  infoJournalTypeFor,
} from '../../domain/policies/LedgerInformativeTypePolicy.js';
import { roundToCentime } from '../../../../shared/money/roundToCentime.js';

/**
 * Application service — the principal of a loan installment the Treasury could not pay (informative journal only: the capital is already owed on 164).
 */
export class RecordInfoLoanInstallment {
  /**
   * @param {import('../commands/journal/RecordLedgerEntry.js').RecordLedgerEntry} recordLedgerEntry
   */
  constructor(recordLedgerEntry) {
    this.recordLedgerEntry = recordLedgerEntry;
  }

  /**
   * @param {object} params
   * @param {number} params.turn
   * @param {number} params.principalAmount
   * @param {string} params.loanId
   * @param {string} [params.loanType] — `bank` | `commercial`
   * @returns {Promise<{ recorded: boolean, skipped: boolean, reason?: string }>}
   */
  async execute({ turn, principalAmount, loanId, loanType = 'bank' }) {
    if (!loanId) return { recorded: false, skipped: true, reason: 'missing_loan_id' };
    const amount = roundToCentime(principalAmount);
    if (!(amount > 0)) return { recorded: false, skipped: true, reason: 'zero_amount' };

    const typeLabel = loanType === 'commercial' ? 'commercial' : 'bank';
    const result = await this.recordLedgerEntry.execute({
      turn,
      type: infoJournalTypeFor('loan_repayment'),
      amount,
      description: formatInfoMovementDescription('loan_repayment', `impayé, prêt ${typeLabel} (${loanId})`),
      businessKey: buildInfoMovementBusinessKey('loan_repayment', loanId, turn),
      loanId,
    });
    return result.recorded ? { recorded: true, skipped: false } : { recorded: false, skipped: true, reason: result.reason };
  }
}
