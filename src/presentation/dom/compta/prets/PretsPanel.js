/**
 * PretsPanel — popup prêts bancaires (DOM + événements + commandes UI).
 * Rendu : PretsPresenter.js
 */

import {
  updateLoansElement,
  renderRating,
  renderLoanRates,
  renderExternalLenders,
  renderActiveLoansHtml,
  renderActiveLoansErrorHtml,
  parkLoanForm,
} from './PretsPresenter.js';
import { createModalFocusSession } from '../../shell/modalFocus.js';
import { formatEuro, formatYearlyRate } from '../../../../contexts/accounting/presentation/formatMoney.js';
import { buildingName } from '../../shell/CatalogVocabulary.js';
import { noticeModal } from '../../shell/ConfirmModal.js';
import { html } from '../../shell/safeHtml.js';
import { durationLabel } from '../../../../shared/time/durationLabel.js';
import { getDaysPerMonth } from '../../../../config/events.js';

/** The durations of the form, cash loans then investment loans, up to the longest the city's rating opens. */
function fillDurations(select) {
  if (!borrowingTerms) throw new Error('[loans] the durations are filled before the rating was read');
  const longest = borrowingTerms.maxMonths * getDaysPerMonth();
  const groups = deps.accounting.getLoanDurations()
    .map((group) => ({ ...group, options: group.options.filter((option) => option.turns <= longest) }))
    .filter((group) => group.options.length > 0);
  select.replaceChildren(...groups.map((group) => {
    const optgroup = document.createElement('optgroup');
    optgroup.label = group.label;
    optgroup.append(...group.options.map((option) => new Option(option.label, String(option.turns), option.preferred, option.preferred)));
    return optgroup;
  }));
  // The usual duration may be closed to this rating: the longest one left is then offered.
  if (!groups.some((group) => group.options.some((option) => option.preferred))) select.selectedIndex = select.options.length - 1;
}

/** The rating and its terms as last read (accounting.getCityBorrowing), for the form that opens. */
let borrowingTerms = null;

/** @returns {string | null} why this lender does not lend at the city's rating, or null */
function ratingRefusalOf(grade, minimumGrade) {
  if (deps.accounting.isRatingAtLeast(grade, minimumGrade)) return null;
  return `Note insuffisante : ${grade}, il faut au moins ${minimumGrade}.`;
}

/** What the city owes a partner city now, in euros. */
async function owedToCity(cityId) {
  const loans = await deps.accounting.getActiveLoans();
  return loans.filter((loan) => loan.lenderCityId === cityId).reduce((sum, loan) => sum + loan.amount, 0);
}

/**
 * @type {{
 *   accounting: object,
 *   popupManager?: object | null,
 *   updateTreasuryDisplay: () => Promise<void>,
 * } | null}
 */
let deps = null;

/** @type {ReturnType<typeof createModalFocusSession> | null} */
let loansFocusSession = null;

/**
 * @param {{
 *   accounting: object,
 *   popupManager?: object | null,
 *   updateTreasuryDisplay: () => Promise<void>,
 * }} panelDeps
 */
export function initLoansPopup(panelDeps) {
  deps = panelDeps;
  if (typeof document === 'undefined') {
    return;
  }

  const { popupManager } = deps;

  const loansBtn = document.getElementById('loans-btn');
  const loansPanel = document.getElementById('loans-panel');
  const loansCloseBtn = document.querySelector('.loans-panel-close-btn');
  const loanSelectBtns = document.querySelectorAll('.loan-select-btn');
  const loanCancelBtn = document.getElementById('loan-cancel-btn');
  const loanContractBtn = document.getElementById('loan-contract-btn');
  const loanAmountInput = document.getElementById('loan-amount-input');
  const loanDurationInput = document.getElementById('loan-duration-input');

  if (!loansBtn || !loansPanel || !loansCloseBtn) {
    console.warn('Loans popup elements not found');
    return;
  }

  loansBtn.addEventListener('click', () => {
    openLoans();
  });

  function openLoans() {
    loansPanel.classList.add('active');
    popupManager?.forceOpenPopup('loans-panel');
    updateLoansDisplay();
    loansFocusSession?.release({ restoreFocus: false });
    loansFocusSession = createModalFocusSession({
      panel: loansPanel,
      onEscape: closeLoans,
      initialFocus: '.loans-panel-close-btn',
    });
  }

  function closeLoans() {
    loansFocusSession?.release();
    loansFocusSession = null;
    loansPanel.classList.remove('active');
    popupManager?.forceClosePopup('loans-panel');
  }

  loansCloseBtn.addEventListener('click', () => {
    closeLoans();
  });

  loansPanel.addEventListener('click', (e) => {
    if (e.target === loansPanel) {
      closeLoans();
    }
  });

  loanSelectBtns.forEach((btn) => {
    btn.addEventListener('click', () => toggleLoanForm(btn, btn.dataset.loanType));
  });
  // The partner cities that lend are listed when the panel opens: their buttons are born then, so the click is heard on their container.
  document.getElementById('external-loans')?.addEventListener('click', (event) => {
    const btn = event.target.closest('.loan-select-btn');
    if (btn) toggleLoanForm(btn, 'external', { cityId: btn.dataset.lenderCity, cityName: btn.dataset.lenderName, maxAmount: Number(btn.dataset.maxAmount), minimumGrade: btn.dataset.minimumGrade });
  });

  if (loanCancelBtn) {
    loanCancelBtn.addEventListener('click', () => {
      hideLoanForm();
    });
  }

  if (loanContractBtn) {
    loanContractBtn.addEventListener('click', () => {
      contractLoan();
    });
  }

  if (loanAmountInput && loanDurationInput) {
    loanAmountInput.addEventListener('input', updateLoanSummary);
    loanDurationInput.addEventListener('change', updateLoanSummary);
  }
}

/** The partner cities that lend the city now (the ones it trades with and the catalog names), each with the rate it would ask. */
async function showExternalLenders() {
  const { accounting, trade } = deps;
  const partnerIds = trade ? (await trade.getAllRelations()).filter((relation) => relation.status === 'active').map((relation) => relation.cityId) : [];
  const lenders = accounting.listExternalLenders({ partnerIds });
  const withRates = await Promise.all(
    lenders.map(async (lender) => ({
      ...lender,
      // In default no one lends: there is no rate to ask.
      yearlyRate: borrowingTerms.spread === null
        ? null
        : (await accounting.getLoanTerms({ loanType: 'external', amount: 100, durationTurns: 20, lenderCityId: lender.cityId })).yearlyRate,
    }))
  );
  renderExternalLenders(withRates, borrowingTerms.maxMonths === 0 ? '—' : `jusqu'à ${durationLabel(borrowingTerms.maxMonths * getDaysPerMonth(), getDaysPerMonth())}`);
}

/**
 * A loan that cannot be asked has its button greyed and says why, under it, so the player learns the cause before trying (contractLoan still checks, for what depends on the amount).
 * The bank's loans need a bank that stands, is staffed and is not frozen by the supervisor; every lender needs the city rated at least at its minimum.
 */
async function refreshLoanAvailability() {
  const { accounting } = deps;
  const { grade } = borrowingTerms;
  const minimums = accounting.getLoanMinimumGrades();
  const bankId = await accounting.findBankBuildingId();
  const solvency = bankId ? await accounting.getBankSolvency() : null;
  let bankRefusal = null;
  if (!bankId) bankRefusal = `Aucune ${buildingName('Bank').toLowerCase()} construite.`;
  else if (!(await accounting.isBankStaffed(bankId))) bankRefusal = `La ${buildingName('Bank').toLowerCase()} est à l'arrêt : personne n'y travaille.`;
  else if (solvency.capitalStatus === 'frozen' || solvency.insolvent) bankRefusal = 'Le superviseur a gelé les prêts de la banque (fonds propres trop faibles).';

  document.querySelectorAll('#loans-panel .loan-select-btn').forEach((btn) => {
    const external = btn.dataset.loanType === 'external';
    const minimum = external ? btn.dataset.minimumGrade : minimums[btn.dataset.loanType];
    const refusal = ratingRefusalOf(grade, minimum) ?? (external ? null : bankRefusal);
    const option = btn.closest('.loan-option');
    option?.querySelector('.loan-unavailable')?.remove();
    btn.disabled = refusal !== null;
    if (refusal) {
      const note = document.createElement('div');
      note.className = 'loan-unavailable';
      note.textContent = refusal;
      btn.insertAdjacentElement('afterend', note);
    }
  });
}

export async function updateLoansDisplay() {
  if (!deps?.accounting) return;
  const { accounting } = deps;

  try {
    const currentBudget = await accounting.getTreasurySnapshot();

    updateLoansElement('loans-date', `Tour ${currentBudget.turn || 0}`);

    borrowingTerms = await accounting.getCityBorrowing();
    renderRating(borrowingTerms);
    // The rates follow the policy rate in force (the central bank's, or the catalog's while none works) and the city's rating.
    renderLoanRates((await accounting.getPolicyRate()).loanRates);
    await showExternalLenders();
    await refreshLoanAvailability();
    loadActiveLoans();
  } catch (error) {
    console.error('Error updating loans display:', error);
  }
}

/**
 * The "Contracter" button of an offer opens its contract right under it, and a second click closes it again: the player sees which offer is open, and where the form is.
 * @param {HTMLButtonElement} button
 * @param {string} loanType
 * @param {{ cityId: string, cityName: string, maxAmount: number } | null} [lender]
 */
function toggleLoanForm(button, loanType, lender = null) {
  const option = button.closest('.loan-option');
  if (!option) throw new Error('[loans] a "Contracter" button is not inside an offer (.loan-option)');
  const wasOpen = option.classList.contains('is-open');
  hideLoanForm();
  if (wasOpen) return;
  showLoanForm(loanType, lender, { option, button });
}

function showLoanForm(loanType, lender = null, { option, button }) {
  const loanFormSection = document.getElementById('loan-form-section');
  if (loanFormSection) {
    loanFormSection.style.display = 'block';
    // Under the offer that was picked, which wears the "open" mark; the form is brought into view and the amount is ready to type.
    option.after(loanFormSection);
    option.classList.add('is-open');
    button.setAttribute('aria-expanded', 'true');
    button.textContent = 'Fermer';

    const loanAmountInput = document.getElementById('loan-amount-input');
    const loanDurationInput = document.getElementById('loan-duration-input');

    if (loanType === 'bank') {
      if (loanAmountInput) {
        loanAmountInput.min = '100';
        loanAmountInput.max = '1000';
        loanAmountInput.value = '500';
      }
    } else if (loanType === 'commercial') {
      if (loanAmountInput) {
        loanAmountInput.min = '200';
        loanAmountInput.max = '2000';
        loanAmountInput.value = '1000';
      }
    } else if (loanType === 'external') {
      if (!lender) throw new Error('[loans] an external loan is contracted with a lender city');
      loanFormSection.dataset.minimumGrade = lender.minimumGrade;
      if (loanAmountInput) {
        loanAmountInput.min = '100';
        loanAmountInput.max = String(lender.maxAmount);
        loanAmountInput.value = String(Math.min(1000, lender.maxAmount));
      }
    }

    if (loanDurationInput) fillDurations(loanDurationInput);
    loanFormSection.dataset.loanType = loanType;
    if (lender) {
      loanFormSection.dataset.lenderCity = lender.cityId;
      loanFormSection.dataset.lenderName = lender.cityName;
      loanFormSection.dataset.maxAmount = String(lender.maxAmount);
    } else {
      delete loanFormSection.dataset.lenderCity;
      delete loanFormSection.dataset.lenderName;
      delete loanFormSection.dataset.maxAmount;
    }
    updateLoanSummary();
    loanFormSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    document.getElementById('loan-amount-input')?.focus({ preventScroll: true });
  }
}

function hideLoanForm() {
  parkLoanForm();
}

function updateLoanSummary() {
  if (!deps?.accounting) return;
  const { accounting } = deps;

  const loanAmountInput = document.getElementById('loan-amount-input');
  const loanDurationInput = document.getElementById('loan-duration-input');
  const loanFormSection = document.getElementById('loan-form-section');

  if (!loanAmountInput || !loanDurationInput || !loanFormSection) return;

  const amount = parseInt(loanAmountInput.value) || 0;
  const durationTurns = parseInt(loanDurationInput.value);
  // The form is opened by showLoanForm, which sets the type: none here is a defect, never a bank loan by default.
  const loanType = loanFormSection.dataset.loanType;
  if (!loanType) throw new Error('[loans] the loan form has no loan type: it must be opened by showLoanForm');

  accounting.getLoanTerms({ loanType, amount, durationTurns, lenderCityId: loanFormSection.dataset.lenderCity ?? null }).then(({ yearlyRate, interest, total, turnsPerYear, lateSurchargeRate }) => {
    updateLoansElement('loan-principal-display', formatEuro(amount));
    updateLoansElement('loan-rate-display', formatYearlyRate(yearlyRate));
    updateLoansElement('loan-interest-display', formatEuro(interest));
    updateLoansElement('loan-total-display', formatEuro(total));
    const { payment } = accounting.loanInstallmentOf({ total, interest, interestRate: yearlyRate, turnsPerYear, lateSurchargeRate, duration: durationTurns, amount, remainingTurns: durationTurns, arrearsInterest: 0 });
    updateLoansElement('loan-installment-display', `${formatEuro(payment)} par jour (${formatEuro(payment * Math.min(durationTurns, getDaysPerMonth()))} par mois)`);
  });
}

export async function contractLoan() {
  if (!deps?.accounting) return;
  const { accounting, updateTreasuryDisplay } = deps;

  const loanAmountInput = document.getElementById('loan-amount-input');
  const loanDurationInput = document.getElementById('loan-duration-input');
  const loanFormSection = document.getElementById('loan-form-section');

  if (!loanAmountInput || !loanDurationInput || !loanFormSection) return;

  const amount = parseInt(loanAmountInput.value);
  const duration = parseInt(loanDurationInput.value);
  const loanType = loanFormSection.dataset.loanType;

  const refuse = (message) => noticeModal({ title: 'Prêt refusé', message });

  if (!amount || amount < 100) {
    await refuse("Le montant doit être d'au moins 100€.");
    return;
  }

  try {
    // No bank, no real lender: a loan is now a bank's own money, not a city-level abstraction (see
    // RecordLoanCapitalIncome.js). The bank must also actually hold the amount it is about to lend out: what it lacks, it borrows
    // from the central bank when one works (BankRefinancing.js); otherwise the loan is refused.
    // A loan from a partner city is foreign money: no bank lends it, and no bank's reserves are asked for it.
    const external = loanType === 'external';
    const lenderCityId = external ? loanFormSection.dataset.lenderCity : null;
    // Lenders judge the State by its rating, read again here: a payment may have been missed since the panel was drawn.
    const { grade, maxMonths } = await accounting.getCityBorrowing();
    const minimum = external ? loanFormSection.dataset.minimumGrade : accounting.getLoanMinimumGrades()[loanType];
    const refusedByRating = ratingRefusalOf(grade, minimum);
    if (refusedByRating) {
      await refuse(refusedByRating);
      return;
    }
    if (duration > maxMonths * getDaysPerMonth()) {
      await refuse(`Avec la note ${grade}, les prêteurs ne vont pas au-delà de ${durationLabel(maxMonths * getDaysPerMonth(), getDaysPerMonth())}.`);
      return;
    }
    if (external) {
      const maximum = Number(loanFormSection.dataset.maxAmount);
      const owed = await owedToCity(lenderCityId);
      if (owed + amount > maximum) {
        await refuse(`${loanFormSection.dataset.lenderName} ne prête pas plus de ${formatEuro(maximum)} à la fois : la ville lui doit déjà ${formatEuro(owed)}.`);
        return;
      }
    }
    const lenderBuildingId = external ? null : await accounting.findBankBuildingId();
    if (!external && !lenderBuildingId) {
      await refuse(`Aucune ${buildingName('Bank').toLowerCase()} construite : impossible de contracter un prêt.`);
      return;
    }
    // A bank with no one at the counter lends nothing: the staff must be in post before the loan is asked.
    if (!external && !(await accounting.isBankStaffed(lenderBuildingId))) {
      await refuse(`La ${buildingName('Bank').toLowerCase()} est à l'arrêt : personne n'y travaille. Logez des travailleurs qualifiés pour la faire fonctionner, puis redemandez le prêt.`);
      return;
    }
    const { turn } = await accounting.getTreasurySnapshot();
    // A loan to the State takes the bank's reserves (the money goes to the Treasury's account at the central bank), and must leave it the reserve the ratio asks.
    const { covered, reason } = external ? { covered: true } : await accounting.coverBankShortfall({ turn, bankId: lenderBuildingId, reservesOut: amount, depositsAdded: 0 });
    if (!covered) {
      const { bankPosition } = await accounting.getPolicyRate();
      if (reason === 'capital') {
        await refuse(`Le superviseur a gelé les prêts de la banque : ses fonds propres sont trop faibles par rapport à ses prêts. La ville peut la recapitaliser depuis la section « ${buildingName(accounting.getCentralBankType())} » du panneau d'administration.`);
        return;
      }
      if (reason === 'collateral') {
        await refuse(`La banque n'a plus de garanties à remettre à ${buildingName(accounting.getCentralBankType())} : elle ne peut pas être refinancée de plus (${formatEuro(bankPosition.loans)} de prêts, ${formatEuro(bankPosition.owedMain + bankPosition.owedMarginal)} déjà dus, ${formatEuro(bankPosition.collateralCapacity)} encore possibles).`);
        return;
      }
      await refuse(`La banque n'a pas les réserves pour ce prêt tout en gardant la réserve obligatoire (${formatEuro(bankPosition.reserves)} de réserves, ${formatEuro(bankPosition.requiredReserve)} à garder), et ne peut pas être refinancée sans ${buildingName(accounting.getCentralBankType())} en activité dans cet État.`);
      return;
    }

    // The terms the panel showed: the yearly rate in force and the interest for the loan's duration. The rate is stamped on the contract and never re-read.
    const { yearlyRate, interest, total, turnsPerYear, lateSurchargeRate } = await accounting.getLoanTerms({ loanType, amount, durationTurns: duration, lenderCityId });

    const loan = {
      id: `loan_${Date.now()}`,
      type: loanType,
      amount,
      total,
      interest,
      interestRate: yearlyRate,
      turnsPerYear,
      lateSurchargeRate,
      duration,
      remainingTurns: duration,
      lenderBuildingId,
      // The city that lends it, for a loan from a partner city (null for a bank's): its name is stamped so the list of loans says who lent.
      ...(external ? { lenderCityId, lenderCityName: loanFormSection.dataset.lenderName } : {}),
    };

    await accounting.recordLoanCapital(amount, `Prêt ${loanType} contracté (${durationLabel(duration, getDaysPerMonth())})`, loan, lenderBuildingId);

    await updateTreasuryDisplay();

    hideLoanForm();
    await loadActiveLoans();
    await refreshLoanAvailability();
    // The form closes and the list of loans comes into view, so the player sees the new loan without scrolling for it.
    document.getElementById('active-loans-list')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

    await noticeModal({
      title: 'Prêt contracté',
      message: `${formatEuro(amount)} sont versés au Trésor. À rembourser : ${formatEuro(total)} sur ${durationLabel(duration, getDaysPerMonth())}.`,
    });
  } catch (error) {
    console.error('Error contracting loan:', error);
    await noticeModal({ title: 'Le prêt a échoué', message: error.message });
  }
}

export async function loadActiveLoans() {
  if (!deps?.accounting) return;
  const activeLoansList = document.getElementById('active-loans-list');
  if (!activeLoansList) return;

  try {
    const activeLoans = await deps.accounting.getActiveLoans();
    activeLoansList.innerHTML = html`${renderActiveLoansHtml(activeLoans, deps.accounting, getDaysPerMonth())}`;
  } catch (error) {
    console.error('Error loading active loans:', error);
    activeLoansList.innerHTML = html`${renderActiveLoansErrorHtml()}`;
  }
}

/**
 * Traite les paiements de prêts à chaque tour.
 * Ce qui ne peut être payé reste dû : les intérêts deviennent une dette (1688), le capital reste au compte d'emprunt.
 */
export async function processLoanPayments() {
  if (!deps?.accounting) return;
  const { accounting, updateTreasuryDisplay } = deps;

  try {
    const activeLoans = await accounting.getActiveLoans();
    if (activeLoans.length === 0) return;

    for (const loan of activeLoans) {
      const due = accounting.loanInstallmentOf(loan);
      const budget = await accounting.getTreasurySnapshot();

      // What the Treasury holds goes to the oldest debt first, interest before capital; what it cannot cover stays owed.
      let cash = Math.max(0, Math.round(budget.funds * 100));
      const take = (amount) => {
        const paid = Math.min(cash, Math.round(amount * 100));
        cash -= paid;
        return paid / 100;
      };
      const arrearsInterest = take(due.arrearsInterest);
      const interest = take(due.interest);
      const arrearsPrincipal = take(due.arrearsPrincipal);
      const principal = take(due.principal);
      const unpaidInterest = (Math.round(due.interest * 100) - Math.round(interest * 100)) / 100;
      const unpaidPrincipal = (Math.round(due.principal * 100) - Math.round(principal * 100)) / 100;

      if (arrearsInterest > 0) {
        await accounting.recordLoanArrearsInterest(arrearsInterest, `Intérêts en retard, prêt ${loan.type} (${loan.id})`, loan.id, loan.lenderBuildingId);
      }
      if (interest > 0) {
        await accounting.recordLoanInterest(interest, `Intérêts prêt ${loan.type} (${loan.id})`, loan.id, loan.lenderBuildingId);
      }
      const repaid = (Math.round(arrearsPrincipal * 100) + Math.round(principal * 100)) / 100;
      if (repaid > 0) {
        await accounting.recordLoanRepayment(repaid, `Remboursement prêt ${loan.type} (${loan.id})`, loan.id, loan.lenderBuildingId);
      }
      if (unpaidInterest > 0) {
        await accounting.recordLoanInterestDue(unpaidInterest, `Intérêts impayés, prêt ${loan.type} (${loan.id})`, loan.id);
      }
      if (unpaidPrincipal > 0) {
        await accounting.recordInfoLoanInstallment({ principalAmount: unpaidPrincipal, loanId: loan.id, loanType: loan.type });
      }
    }

    await updateTreasuryDisplay();
  } catch (error) {
    console.error('Error processing loan payments:', error);
  }
}

/**
 * @param {{
 *   bindProcessLoanPayments?: (fn: typeof processLoanPayments) => void,
 *   registerHandler?: (name: string, fn: Function) => void,
 * }} [hooks]
 */
export function initLoanPaymentSystem(hooks = {}) {
  hooks.bindProcessLoanPayments?.(processLoanPayments);
  hooks.registerHandler?.('processLoanPayments', processLoanPayments);
}
