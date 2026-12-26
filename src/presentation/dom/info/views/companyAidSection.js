/**
 * The city's aid to a company, on the Finances tab of its sheet: what the city holds in it (its capital, its stake as a shareholder, the price of a share, the loans it still
 * owes) and the form to put money into it, as a shareholder, a loan or a participation. The same contribution as the admin panel's, made from the building itself.
 * Nothing is shown for a building that is not a company (the list of the companies says which are).
 */

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const percent = (share) => `${Math.round(share * 1000) / 10} %`;
const euros = (amount) => `${Math.round(amount).toLocaleString('fr-FR')} €`;

/**
 * @param {{ accounting: { describeAidCompanies: () => Promise<Array<object>>, injectCompanyAid: (params: object) => Promise<unknown> }, buildingId: string }} model
 * @returns {Promise<HTMLElement | null>} the section, null when the building is not a company
 */
export async function companyAidSection({ accounting, buildingId }) {
  const section = el('section', 'company-aid');
  const render = async () => {
    const company = (await accounting.describeAidCompanies()).find((candidate) => candidate.buildingId === buildingId);
    if (!company) return false;

    const held = el(
      'p',
      'building-finance-note',
      `Valeur : ${euros(company.equity)} · prix d'une part : ${Math.round(company.sharePrice * 100) / 100} € · part de l'État : ${percent(company.stake)}${company.loanOutstanding > 0 ? ` · prêt dû : ${euros(company.loanOutstanding)}` : ''}`,
    );

    const form = el('select', 'company-aid-field');
    form.setAttribute('aria-label', 'Forme du versement');
    for (const [value, label] of [['shareholder', "L'État actionnaire (capital et dividendes)"], ['loan', 'Prêt'], ['participation', 'Participation (capital sans contrepartie)']]) form.append(new Option(label, value));
    const amount = el('input', 'company-aid-field');
    amount.type = 'number';
    amount.min = '1';
    amount.step = '1';
    amount.value = '100';
    amount.inputMode = 'numeric';
    amount.setAttribute('aria-label', 'Montant, en euros');
    const preview = el('p', 'building-finance-note');
    const error = el('p', 'building-finance-note company-aid-error');
    error.hidden = true;
    const apply = el('button', 'company-aid-apply', 'Verser');
    apply.type = 'button';

    const showPreview = () => {
      const value = Number(amount.value);
      const bought = Number.isFinite(value) && value > 0 ? value / company.sharePrice : null;
      preview.textContent = form.value === 'shareholder' && bought !== null ? `Après ce versement, la part de l'État serait de ${percent((company.shareholderShares + bought) / (company.shares + bought))}.` : '';
    };
    form.addEventListener('input', showPreview);
    amount.addEventListener('input', showPreview);
    showPreview();

    apply.addEventListener('click', async () => {
      error.hidden = true;
      try {
        await accounting.injectCompanyAid({ buildingId, amount: Number(amount.value), form: form.value });
        await render();
      } catch (failure) {
        error.textContent = failure.message.replace(/^\[company-aid\]\s*/, '');
        error.hidden = false;
      }
    });

    // The city may sell the shares it holds, at what they are worth now, to the property company or to a household with savings: the buyer then gets their dividends.
    const sale = [];
    if (company.shareholderShares > 0) {
      const buyers = await accounting.listStakeBuyers();
      const buyer = el('select', 'company-aid-field');
      buyer.setAttribute('aria-label', 'Acheteur');
      for (const { id, name, money } of buyers) buyer.append(new Option(`${name} (${euros(money)})`, id));
      buyer.disabled = buyers.length === 0;
      const sold = el('input', 'company-aid-field');
      sold.type = 'number';
      sold.min = '0.01';
      sold.step = 'any';
      sold.value = String(Math.min(1, Math.floor(company.shareholderShares * 100) / 100));
      sold.inputMode = 'decimal';
      sold.setAttribute('aria-label', 'Parts à vendre');
      const saleError = el('p', 'building-finance-note company-aid-error');
      saleError.hidden = true;
      const sell = el('button', 'company-aid-apply', 'Vendre');
      sell.type = 'button';
      sell.disabled = buyers.length === 0;
      const price = el('p', 'building-finance-note');
      const showPrice = () => {
        const value = Number(sold.value);
        price.textContent = buyers.length === 0 ? refusals.no_buyer : value > 0 ? `Prix : ${(Math.round(value * company.sharePrice * 100) / 100).toLocaleString('fr-FR')} €` : '';
      };
      sold.addEventListener('input', showPrice);
      const refusals = {
        no_buyer: 'Personne ne peut acheter : ni société propriétaire, ni maison avec de l’épargne.',
        buyer_insufficient_funds: 'Cet acheteur n’a pas assez d’argent pour ces parts.',
        not_enough_shares: 'L’État ne détient pas autant de parts.',
      };
      showPrice();
      sell.addEventListener('click', async () => {
        saleError.hidden = true;
        try {
          const outcome = await accounting.sellCityStake({ buildingId, shares: Number(sold.value), buyerId: buyer.value });
          if (outcome.sold) await render();
          else {
            saleError.textContent = refusals[outcome.reason];
            saleError.hidden = false;
          }
        } catch (failure) {
          saleError.textContent = failure.message.replace(/^\[stake\]\s*/, '');
          saleError.hidden = false;
        }
      });
      sale.push(el('p', 'building-finance-note', `L'État détient ${Math.round(company.shareholderShares * 100) / 100} parts de cette entreprise.`), buyer, sold, price, saleError, sell);
    }

    section.replaceChildren(el('h4', 'company-aid-title', 'Aide de la ville'), held, form, amount, preview, error, apply, ...sale);
    return true;
  };
  return (await render()) ? section : null;
}
