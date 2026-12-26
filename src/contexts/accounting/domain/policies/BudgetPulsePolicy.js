/**
 * The budget at a glance: the city ledger's lines gathered by theme, and how healthy that is (the coloured dot beside the funds).
 *
 * The health is an ordered list of rules over a few facts: the first one that holds wins. A new danger sign is one more fact and one more rule.
 */

import { EXPENSE_LINES, INCOME_LINES } from './CityLedgerLineMappingPolicy.js';

export const INCOME_THEMES = Object.freeze([
  { label: 'Impôts', lines: ['incomeTax', 'payrollTax', 'vat', 'corporateTaxRevenue', 'customsImport'] },
  { label: 'Cotisations', lines: ['socialContributions'] },
  { label: 'Ventes à l’étranger', lines: ['exports'] },
  { label: 'Autres recettes', lines: ['landSales', 'mortgageInterest', 'bankPremiums', 'centralBankProfit', 'benefactorGifts'] },
]);

export const EXPENSE_THEMES = Object.freeze([
  { label: 'Construction', lines: ['construction', 'constructionSubsidies', 'mortgages'] },
  { label: 'Entretien', lines: ['maintenance', 'repairs'] },
  { label: 'Services publics', lines: ['salary', 'serviceSubsidy', 'explorations'] },
  { label: 'Aides aux habitants', lines: ['unemploymentBenefit', 'sicknessBenefit', 'housingSubsidy', 'housingAid', 'guarantees'] },
  { label: 'Aides aux entreprises', lines: ['companySubsidy', 'companyFunding'] },
  { label: 'Commerce extérieur', lines: ['imports', 'commercialRoutes', 'contributions', 'diplomaticGifts'] },
  { label: 'Intérêts', lines: ['loanInterest'] },
  { label: 'Anciens impayés réglés', lines: ['stateArrearsPaid'] },
]);

/** What is no result of the year: the founding money, and a loan's capital taken and given back. */
const NOT_A_RESULT = Object.freeze(['initialFunds', 'loanCapital', 'loanRepayment']);

// A line of the ledger that no theme takes would be money left out of the summary: the module does not load.
for (const [lines, themes] of [[INCOME_LINES, INCOME_THEMES], [EXPENSE_LINES, EXPENSE_THEMES]]) {
  const themed = themes.flatMap((theme) => theme.lines);
  const missing = lines.filter((line) => !NOT_A_RESULT.includes(line) && themed.filter((other) => other === line).length !== 1);
  if (missing.length > 0) throw new Error(`[budget-pulse] ledger lines that are not in exactly one theme: ${missing.join(', ')}`);
}

/** Under this many months of running expenses in the till, while losing money, the city is in danger. */
const CRITICAL_RUNWAY_MONTHS = 3;
/** The share of the spending lost (or of the income kept) from which the colour gets one step stronger. */
const STEPS = Object.freeze([0.1, 0.25]);

const levelOf = (share) => 1 + STEPS.filter((step) => share >= step).length;

const RULES = Object.freeze([
  { status: 'critical', holds: (f) => f.arrears > 0, reason: () => 'Des sommes dues ne sont pas payées.' },
  { status: 'critical', holds: (f) => f.cash <= 0, reason: () => 'Le Trésor est vide.' },
  {
    status: 'critical',
    holds: (f) => f.runningLoss > 0 && f.cash < (f.runningLoss / f.months) * CRITICAL_RUNWAY_MONTHS,
    reason: () => `Moins de ${CRITICAL_RUNWAY_MONTHS} mois de réserve à ce rythme.`,
  },
  { status: 'declining', holds: (f) => f.net < 0, reason: () => 'La ville dépense plus qu’elle ne gagne.', level: (f) => levelOf(-f.net / f.expense) },
  { status: 'growing', holds: (f) => f.net > 0, reason: () => 'La ville gagne plus qu’elle ne dépense.', level: (f) => levelOf(f.net / f.income) },
  { status: 'steady', holds: () => true, reason: () => 'Ni gain ni perte.' },
]);

/**
 * @param {{ lines: Record<string, number>, months: number, cash: number, loanDebt: number, arrears: number }} figures
 *   `lines`: the ledger's lines over the period, in centimes (cityLedgerLineCentimes); `months`: how many months it covers; the rest in centimes
 * @returns {{ status: 'critical' | 'declining' | 'growing' | 'steady', level: number, reason: string, months: number,
 *   income: Array<{ label: string, amount: number }>, expense: Array<{ label: string, amount: number }>,
 *   net: number, borrowed: number, repaid: number, founding: number, opening: number, cash: number, loanDebt: number, arrears: number }}
 *   amounts in centimes; a theme with nothing is left out; `opening + founding + net + borrowed - repaid = cash`
 */
export function budgetPulseOf({ lines, months, cash, loanDebt, arrears }) {
  if (!Number.isInteger(months) || months < 1) throw new Error(`[budget-pulse] a period of at least one month is needed, got ${months}`);
  const themed = (themes) => themes
    .map(({ label, lines: ids }) => ({
      label,
      amount: ids.reduce((sum, id) => {
        if (!Number.isFinite(lines[id])) throw new Error(`[budget-pulse] the ledger gives no figure for the line "${id}"`);
        return sum + lines[id];
      }, 0),
    }))
    .filter((theme) => theme.amount !== 0);
  const total = (themes) => themes.reduce((sum, theme) => sum + theme.amount, 0);

  const income = themed(INCOME_THEMES);
  const expense = themed(EXPENSE_THEMES);
  const net = total(income) - total(expense);
  // A construction is paid once: it is no pace the till has to keep up with.
  const facts = { cash, arrears, months, net, income: total(income), expense: total(expense), runningLoss: -(net + lines.construction) };
  const rule = RULES.find((candidate) => candidate.holds(facts));

  return {
    status: rule.status,
    level: rule.level ? rule.level(facts) : 1,
    reason: rule.reason(facts),
    months,
    income,
    expense,
    net,
    borrowed: lines.loanCapital,
    repaid: lines.loanRepayment,
    founding: lines.initialFunds,
    // What the till held when the period began: what it holds now, less everything that moved it since.
    opening: cash - lines.initialFunds - net - lines.loanCapital + lines.loanRepayment,
    cash,
    loanDebt,
    arrears,
  };
}
