import { buildLoanInstallmentBusinessKey } from '../../domain/policies/LedgerBusinessKeys.js';
import { roundToCentime } from '../../../../shared/money/roundToCentime.js';

/**
 * Application service — a city loan's interest that falls due unpaid, and its payment later. Unpaid, it is booked as a charge and a debt (1688). Paid, the debt
 * closes, and the lending bank, which only counts what it receives, takes it as interest then.
 */
export class RecordLoanArrears {
  /** @param {import('../commands/journal/RecordLedgerEntry.js').RecordLedgerEntry} recordLedgerEntry */
  constructor(recordLedgerEntry) {
    this.recordLedgerEntry = recordLedgerEntry;
  }

  /** @param {{ turn: number, amount: number, description: string, loanId: string }} params */
  async due({ turn, amount, description, loanId }) {
    const rounded = roundToCentime(amount);
    if (!(rounded > 0)) return { recorded: false, reason: 'zero_amount' };
    return this.recordLedgerEntry.execute({
      turn,
      type: 'od_loan_interest_due',
      amount: rounded,
      description,
      businessKey: buildLoanInstallmentBusinessKey('od_loan_interest_due', loanId, turn),
      loanId,
    });
  }

  /** @param {{ turn: number, amount: number, description: string, loanId: string, lenderBuildingId?: string | null }} params */
  async pay({ turn, amount, description, loanId, lenderBuildingId = null }) {
    const rounded = roundToCentime(amount);
    if (!(rounded > 0)) return { recorded: false, reason: 'zero_amount' };
    const transactionId = `loan:${loanId}:arrears:${turn}`;
    const paid = await this.recordLedgerEntry.execute({
      turn,
      type: 'loan_arrears_interest_paid',
      amount: rounded,
      description,
      businessKey: buildLoanInstallmentBusinessKey('loan_arrears_interest_paid', loanId, turn),
      loanId,
      transactionId,
    });
    if (!paid.recorded || !lenderBuildingId) return paid;
    const received = await this.recordLedgerEntry.execute({
      turn,
      type: 'loan_interest_received',
      amount: rounded,
      description,
      businessKey: `loan_interest_received:arrears:${loanId}:${turn}`,
      loanId,
      accountBuildingId: lenderBuildingId,
      transactionId,
    });
    if (!received.recorded && received.reason !== 'duplicate_business_key') {
      throw new Error(`[loan] the lender's overdue interest line for ${loanId} (turn ${turn}) was not recorded: ${received.reason}`);
    }
    return paid;
  }
}
