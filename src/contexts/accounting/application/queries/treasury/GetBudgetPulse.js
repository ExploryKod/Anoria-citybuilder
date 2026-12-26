import { MONTHS_PER_YEAR } from '../../../../../shared/time/TimeCalendar.js';
import { cityFlowsOf, cityLedgerLineCentimes } from '../../../domain/policies/CityLedgerLineMappingPolicy.js';
import { budgetPulseOf } from '../../../domain/policies/BudgetPulsePolicy.js';

/**
 * The city's budget over the last twelve months (a whole cycle of harvests and taxes), read from the fold of the journal's legs like the treasury and the livret:
 * no line is read a second time, nothing is stored.
 */
export class GetBudgetPulse {
  /**
   * @param {{ getLegsFold: () => Promise<import('../../../domain/policies/LegsFold.js').LegsFold> }} journalRepository
   * @param {{ cashOf: () => Promise<number> }} getTreasurySnapshot
   * @param {import('../../ports/GameTimePort.js').GameTimePort} gameTimePort
   * @param {() => number} getDaysPerMonth
   */
  constructor(journalRepository, getTreasurySnapshot, gameTimePort, getDaysPerMonth) {
    this.journalRepository = journalRepository;
    this.getTreasurySnapshot = getTreasurySnapshot;
    this.gameTimePort = gameTimePort;
    this.getDaysPerMonth = getDaysPerMonth;
  }

  async execute() {
    // The cash first: a brand-new game has no journal until its capital is written.
    const cash = Math.round((await this.getTreasurySnapshot.cashOf()) * 100);
    const fold = await this.journalRepository.getLegsFold();
    const turn = this.gameTimePort.currentTurn();
    const { year, monthIndex } = this.gameTimePort.getTimeInfo(turn);
    // A young game has lived fewer months than the period.
    const months = Math.min(MONTHS_PER_YEAR, Math.floor(turn / this.getDaysPerMonth()) + 1);

    const flows = new Map();
    for (let back = 0; back < months; back += 1) {
      const index = year * MONTHS_PER_YEAR + monthIndex - back;
      const monthFlows = cityFlowsOf(fold, { year: Math.floor(index / MONTHS_PER_YEAR), month: (((index % MONTHS_PER_YEAR) + MONTHS_PER_YEAR) % MONTHS_PER_YEAR) + 1 });
      for (const [account, flow] of monthFlows) {
        const sum = flows.get(account) ?? { in: 0, out: 0 };
        flows.set(account, { in: sum.in + flow.in, out: sum.out + flow.out });
      }
    }

    // What the city owes: the credit balance of its loans (1641) and of what it could not pay when due (401).
    const owed = (account) => Math.max(0, -fold.balanceOf(account));
    return budgetPulseOf({ lines: cityLedgerLineCentimes(flows), months, cash, loanDebt: owed('1641'), arrears: owed('401') });
  }
}
