/**
 * The durations a loan can be asked for, in months, whoever lends: a cash loan refills the Treasury and is soon paid back, an investment loan spreads a large
 * expense over years. An installment is due every turn whatever the duration.
 */
export const LOAN_DURATION_GROUPS = Object.freeze([
  Object.freeze({ id: 'cash', label: 'Prêt de trésorerie', months: Object.freeze([1, 3, 6]) }),
  Object.freeze({ id: 'investment', label: 'Prêt d’investissement', months: Object.freeze([12, 24, 36, 60]) }),
]);

/** What the form proposes first. */
export const DEFAULT_LOAN_DURATION_MONTHS = 24;

/** The late interest a contract stipulates on what is overdue, per year, on top of the loan's rate (the usual three points). */
export const LOAN_LATE_SURCHARGE_RATE = 0.03;
