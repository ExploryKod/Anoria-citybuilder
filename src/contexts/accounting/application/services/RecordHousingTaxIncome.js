import { buildLedgerBusinessKey } from '../../domain/policies/LedgerBusinessKeys.js';

/**
 * Application service — yearly housing tax income (journal + treasury), charged to the active hamlet.
 */
export class RecordHousingTaxIncome {
  /**
   * @param {import('../commands/journal/RecordLedgerEntry.js').RecordLedgerEntry} recordLedgerEntry
   */
  constructor(recordLedgerEntry, requireActiveHamletId) {
    this.recordLedgerEntry = recordLedgerEntry;
    this.requireActiveHamletId = requireActiveHamletId;
  }

  /**
   * @param {object} params
   * @param {number} params.turn
   * @param {number} params.amount
   * @param {string} params.description
   * @param {number} params.taxYear Civil year of collection (for treasury + businessKey)
   * @param {object|null} [params.taxBreakdown]
   * @returns {Promise<{ recorded: boolean, skipped: boolean, reason?: string }>}
   */
  async execute({ turn, amount, description, taxYear, taxBreakdown = null }) {
    const roundedAmount = Math.round(amount);

    if (roundedAmount <= 0) {
      return {
        recorded: false,
        skipped: true,
        reason: 'zero_amount',
      };
    }

    if (typeof taxYear !== 'number' || Number.isNaN(taxYear)) {
      return {
        recorded: false,
        skipped: true,
        reason: 'invalid_tax_year',
      };
    }

    const ledgerResult = await this.recordLedgerEntry.execute({
      turn,
      type: 'housing_tax',
      amount: roundedAmount,
      description,
      businessKey: buildLedgerBusinessKey('housing_tax', { year: taxYear }, this.requireActiveHamletId()),
      taxYear,
      taxBreakdown,
    });

    if (!ledgerResult.recorded) {
      return {
        recorded: false,
        skipped: true,
        reason: ledgerResult.reason,
      };
    }

    return {
      recorded: true,
      skipped: false,
    };
  }
}
