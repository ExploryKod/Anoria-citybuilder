/**
 * Reset the journal (the treasury's only record) and record a new starting capital. New game only.
 */
export class ForceReinitializeTreasury {
  /**
   * @param {import('./InitializeTreasury.js').InitializeTreasury} initializeTreasury
   * @param {{ clear: () => Promise<void> }} journalClearPort
   */
  constructor(initializeTreasury, journalClearPort) {
    this.initializeTreasury = initializeTreasury;
    this.journalClearPort = journalClearPort;
  }

  /** @param {number|null} [startingFunds] */
  async execute(startingFunds = null) {
    await this.journalClearPort.clear();
    return this.initializeTreasury.execute(startingFunds);
  }
}
