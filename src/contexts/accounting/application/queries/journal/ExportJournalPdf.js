/**
 * Export journal data as PDF blob (browser/jsPDF).
 */
export class ExportJournalPdf {
  /**
   * @param {import('../../ports/JournalRepository.js').JournalRepository} journalRepository
   * @param {{ export: (journal: { entries: object[], yearlySummary: object[] }) => Promise<Blob> | Blob }} pdfExporter
   */
  constructor(journalRepository, pdfExporter) {
    if (!pdfExporter) throw new Error('[journal] the PDF export needs its exporter');
    this.journalRepository = journalRepository;
    this.pdfExporter = pdfExporter;
  }

  /** @returns {Promise<Blob>} */
  async execute() {
    const [entries, yearlySummary] = await Promise.all([
      this.journalRepository.getJournalEntries(),
      this.journalRepository.getYearlyFinancialSummary(),
    ]);

    return this.pdfExporter.export({ entries, yearlySummary });
  }
}
