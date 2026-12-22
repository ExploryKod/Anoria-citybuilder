import {
  createCityLedgerYearLines,
} from '../value-objects/CityLedgerYearLines.js';

/**
 * Domain policy — what moved the city's cash in a year, by account → city-ledger line amounts.
 *
 * The city's ledger (the livret) is not a second reader of the journal: it reads the same fold of the journal's legs as the treasury, the grand livre and the
 * balance (LegsFold), through the M57 accounts of the city's own account. Each line of the livret is the money that came from, or went to, some accounts of the
 * M57 chart (PcgJournalCatalog): an account the city booked money against that no line takes throws, naming it, so no flow of the city is left out of the ledger.
 */

/** The M57 accounts of what came in, and of what went out, for each line. A line may also take off what went the other way (a refund). */
const LINES = Object.freeze({
  initialFunds: { in: ['1021'] },
  // The gift of a partner city when the city is out of money (BenefactorGiftCatalog.js), and the premium the banks pay for the deposit guarantee (BankCatalog.js).
  benefactorGifts: { in: ['1025'] },
  bankPremiums: { in: ['7588'] },
  incomeTax: { in: ['73111'] },
  // The income tax the households paid, less what the city gave back at the year's close (an advance that was too high): a refund reduces the line it comes
  // from, so the ledger's totals still agree with the treasury.
  payrollTax: { in: ['738'], takeOff: ['7398'] },
  vat: { in: ['735'] },
  exports: { in: ['7348'] },
  // The duty our merchants pay on what they import: the city's income.
  customsImport: { in: ['73431'] },
  // The social contributions, the employers' and the employees', held by the city's social security (it pays the unemployment benefit out of them).
  // What a company owed and paid late reaches the cash against the receivable the city booked (4387 for the contributions, 411 for the tax).
  socialContributions: { in: ['431', '4387'] },
  loanCapital: { in: ['1641'] },
  // What the central bank earned on refinancing the bank and pays over to the city every January (BankRefinancing.js).
  centralBankProfit: { in: ['758'] },
  corporateTaxRevenue: { in: ['73118', '411'] },
  // The constructions, and the founding capital the city pays the companies: both are the city's investments, one line; a refund takes off.
  // A building the city holds through the owner (261), its own building (2131) or its roads (2151).
  // The loans of working capital the city grants its companies are investments too (274): what a company pays back takes off.
  construction: { out: ['2131', '261', '2151', '274'], takeOff: ['2131', '261', '2151', '274'] },
  // The upkeep of the buildings the hamlet does not run itself is the rent it pays their owner: one line, "Entretien".
  maintenance: { out: ['6156', '613'] },
  salary: { out: ['6411'] },
  // The unemployment benefit is paid out of the unemployment fund (4378), the sickness allowance out of the health fund (431): see SocialFundsCatalog.js.
  unemploymentBenefit: { out: ['4378'] },
  sicknessBenefit: { out: ['431'] },
  serviceSubsidy: { out: ['65738'] },
  // What the city gives its companies, less what comes back from them: the interest of its loans (7626) and the dividends of its holdings (761).
  companySubsidy: { out: ['65742'], takeOff: ['7626', '761'] },
  housingSubsidy: { out: ['65741'] },
  repairs: { out: ['615221'] },
  commercialRoutes: { out: ['622'] },
  contributions: { out: ['6281'] },
  // The gifts the city makes to a partner city to mend a relation (DIPLOMATIC_GESTURES).
  diplomaticGifts: { out: ['6568'] },
  imports: { out: ['607'] },
  loanInterest: { out: ['66111', '1688'] },
  loanRepayment: { out: ['1641'] },
  // What the State pays later of what it could not pay when it fell due (StateArrearsCatalog.js): the arrears are an expense of the month they were booked in, paid in cash now.
  stateArrearsPaid: { out: ['401'] },
});

export const INCOME_LINES = ['initialFunds', 'incomeTax', 'payrollTax', 'vat', 'corporateTaxRevenue', 'exports', 'customsImport', 'socialContributions', 'centralBankProfit', 'bankPremiums', 'benefactorGifts', 'loanCapital'];
export const EXPENSE_LINES = [
  'construction', 'maintenance', 'salary', 'unemploymentBenefit', 'sicknessBenefit', 'serviceSubsidy', 'companySubsidy', 'housingSubsidy', 'repairs', 'commercialRoutes',
  'contributions', 'diplomaticGifts', 'imports', 'loanInterest', 'loanRepayment', 'stateArrearsPaid',
];

/**
 * What moved on each line of the ledger.
 * @param {Map<string, { in: number, out: number }>} flows what moved the city's cash, by account, in centimes (LegsFold.cashFlowsOf)
 * @returns {Record<string, number>} by line (INCOME_LINES and EXPENSE_LINES), in centimes
 */
export function cityLedgerLineCentimes(flows) {
  const mapped = new Set(Object.values(LINES).flatMap((line) => [...(line.in ?? []), ...(line.out ?? []), ...(line.takeOff ?? [])]));
  for (const account of flows.keys()) {
    if (!mapped.has(account)) throw new Error(`[city-ledger] the city's cash moved against the account ${account}, which no line of its ledger takes`);
  }
  const sum = (accounts, side) => (accounts ?? []).reduce((total, account) => total + (flows.get(account)?.[side] ?? 0), 0);
  // A refund is money that came in against an account the line paid out (a construction refunded) or money that went out against one the line took in (a tax refunded).
  return Object.fromEntries(Object.entries(LINES).map(([line, rule]) => [line, sum(rule.in, 'in') + sum(rule.out, 'out') - (rule.in ? sum(rule.takeOff, 'out') : sum(rule.takeOff, 'in'))]));
}

/**
 * @param {number} year the fiscal year
 * @param {Map<string, { in: number, out: number }>} flows what moved the city's cash that year, by account, in centimes (LegsFold.cashFlowsOf)
 * @param {{ balanceForYear: number, previousNetFlow: number }} figures
 *   `balanceForYear`: the cash of the year-end (the treasury's); `previousNetFlow`: the year before's net flow, carried into this year (a gain on the income
 *   side, a loss on the expense side). It is not added to the totals: the year's totals are its own flows.
 * @returns {import('../value-objects/CityLedgerYearLines.js').CityLedgerYearLines}
 */
export function cityLedgerYearLinesFromCashFlows(year, flows, { balanceForYear, previousNetFlow }) {
  const byLine = cityLedgerLineCentimes(flows);
  const centimes = (line) => byLine[line];
  const euros = (line) => Math.round(centimes(line) / 100);
  const carryForwardIncome = previousNetFlow >= 0 ? previousNetFlow : 0;
  const carryForwardExpense = previousNetFlow < 0 ? -previousNetFlow : 0;
  const totalIncome = INCOME_LINES.reduce((sum, line) => sum + centimes(line), 0) / 100;
  const totalExpenses = EXPENSE_LINES.reduce((sum, line) => sum + centimes(line), 0) / 100;

  return createCityLedgerYearLines({
    year,
    initialFunds: euros('initialFunds'),
    incomeTax: euros('incomeTax'),
    payrollTax: euros('payrollTax'),
    vat: euros('vat'),
    exports: euros('exports'),
    customsImport: euros('customsImport'),
    socialContributions: euros('socialContributions'),
    centralBankProfit: euros('centralBankProfit'),
    bankPremiums: euros('bankPremiums'),
    benefactorGifts: euros('benefactorGifts'),
    loanCapital: euros('loanCapital'),
    carryForwardIncome: Math.round(carryForwardIncome),
    totalIncome: Math.round(totalIncome),
    construction: euros('construction'),
    maintenance: euros('maintenance'),
    salary: euros('salary'),
    unemploymentBenefit: euros('unemploymentBenefit'),
    sicknessBenefit: euros('sicknessBenefit'),
    serviceSubsidy: euros('serviceSubsidy'),
    corporateTaxRevenue: euros('corporateTaxRevenue'),
    companySubsidy: euros('companySubsidy'),
    housingSubsidy: euros('housingSubsidy'),
    repairs: euros('repairs'),
    commercialRoutes: euros('commercialRoutes'),
    contributions: euros('contributions'),
    diplomaticGifts: euros('diplomaticGifts'),
    imports: euros('imports'),
    loanInterest: euros('loanInterest'),
    loanRepayment: euros('loanRepayment'),
    stateArrearsPaid: euros('stateArrearsPaid'),
    carryForwardExpense: Math.round(carryForwardExpense),
    totalExpenses: Math.round(totalExpenses),
    balance: Math.round(balanceForYear),
  });
}
