/** What the journal's JSON export holds: a use case's output, not a screen's wording. */

/**
 * @param {object} params
 * @param {Array<object>} params.entries
 * @param {Array<object>} params.yearlySummary
 */
export function buildJournalExportPayload({ entries, yearlySummary }) {
  return {
    exportDate: new Date().toISOString(),
    // Every stored field, unchanged (year/month stamp, hamletId, businessKey, partnerId, buildingInstanceId…):
    // the export is the audit trail, so it must not drop anything the journal holds.
    entries: entries.map((entry) => ({ ...entry })),
    yearlySummary: yearlySummary.map((year) => ({
      year: year.year,
      income: year.income.total,
      expenses: year.expenses.total,
      netFlow: year.netFlow,
      monthCount: year.monthCount,
    })),
  };
}

/** @param {ReturnType<typeof buildJournalExportPayload>} payload */
export function serializeJournalExportPayload(payload) {
  return JSON.stringify(payload, null, 2);
}
