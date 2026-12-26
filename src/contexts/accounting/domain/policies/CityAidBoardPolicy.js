/**
 * The city's aids over the last month, and how long its Treasury lasts at this pace, read from the city's own lines of the journal (docs/gameplay/PLAN_SETTLERS.plan.md, §5).
 */
import { cashChangeOfLegs, isEcriture } from './EntryLegsPolicy.js';

/** The aids, in the order they are shown, each with the lines that make its cost: what was paid, and what was owed instead when the Treasury was empty. */
const AIDS = Object.freeze({
  housing: { label: 'Logement', types: ['housing_aid', 'od_state_arrears_housing_aid'] },
  houseUpkeep: { label: 'Entretien des maisons', types: ['subsidy_housing'] },
  services: { label: 'Services', types: ['service_subsidy', 'od_state_arrears_service_subsidy'] },
  companies: { label: 'Entreprises (entretien, capital, prêts)', types: ['subsidy_companies', 'company_capital_paid', 'shareholder_capital_paid', 'aid_loan_paid'] },
  unemployment: { label: 'Chômage', types: ['unemployment_benefit', 'od_state_arrears_unemployment_benefit'] },
});

/** Money that comes once and says nothing of the city's pace. */
const ONE_OFF_TYPES = Object.freeze(['capital_funds', 'loan_capital', 'benefactor_gift', 'stake_sold', 'land_sale']);

/**
 * @param {{ entries: Array<object>, turn: number, days: number, treasury: number }} params `days`: the turns of a month: the last `days` turns always hold one settlement and one month of trade;
 *   `treasury`: the Treasury now, in euros
 * @returns {{ aids: Array<{ id: string, label: string, cost: number }>, total: number, income: number, spending: number, monthsLeft: number | null }} euros; `income` and `spending`: what came
 *   into the Treasury and left it, but for the one-off sums; `monthsLeft`: null when the Treasury does not go down
 */
export function cityAidBoardOf({ entries, turn, days, treasury }) {
  const lines = entries.filter((entry) => (entry.accountBuildingId ?? null) === null && entry.turn > turn - days && entry.turn <= turn && isEcriture(entry.type));
  const centimesOf = (types) => lines.filter((line) => types.includes(line.type)).reduce((sum, line) => sum + Math.round(line.amount * 100), 0);
  const aids = Object.entries(AIDS).map(([id, { label, types }]) => ({ id, label, cost: centimesOf(types) / 100 }));
  let income = 0;
  let spending = 0;
  for (const line of lines) {
    if (ONE_OFF_TYPES.includes(line.type)) continue;
    const change = cashChangeOfLegs(line.legs);
    if (change > 0) income += change;
    else spending -= change;
  }
  return {
    aids,
    total: Math.round(aids.reduce((sum, aid) => sum + aid.cost * 100, 0)) / 100,
    income: income / 100,
    spending: spending / 100,
    monthsLeft: spending > income ? Math.max(0, Math.floor((treasury * 100) / (spending - income))) : null,
  };
}
