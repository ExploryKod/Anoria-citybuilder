import { formatEuro } from '../../../../contexts/accounting/presentation/formatMoney.js';
import { MORTGAGE_PRUDENCES } from '../../../../shared/accounting-catalog/HousingFinanceCatalog.js';
import { EXPEDITION_PAY } from '../../../../shared/population/ImmigrationCatalog.js';
import { SEARCH_REFUSALS } from '../../../../composition/housingCatalog.js';
import { openHouseDeed } from '../../housing/houseDeedModal.js';
import { buildingName } from '../../shell/CatalogVocabulary.js';
import { bindStaticHelps } from '../../shell/HelpButton.js';
import { showSuccessToast, showWarningToast } from '../../shell/ToastNotifier.js';
import { showActiveHamletNameIn } from '../hamletLabel.js';
import { createSliderRow } from '../sliderRow.js';

const euros = (centimes) => formatEuro(centimes / 100);
const percentOf = (rate) => `${(rate * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`;
const people = (count) => (count === 0 ? 'vide' : `${count} habitant${count > 1 ? 's' : ''}`);

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

const button = (label, onClick) => {
  const node = el('button', 'modal-btn secondary housing-action', label);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
};

const line = (subject, fact, action = null) => {
  const item = el('li', 'ownership-row');
  item.append(el('span', 'ownership-row__subject', subject), el('span', 'ownership-row__fact', fact));
  if (action) item.append(action);
  return item;
};

/** What each origin of the property company's money is called. */
const ORIGINS = Object.freeze({ capital: 'Apporté par la ville', rents: 'Loyers', sales: 'Maisons vendues', works: 'Maisons bâties et achetées', other: 'Entretien, impôts, parts des fondateurs' });

/** The screen of the founders' property company and of the city's loans (docs/gameplay/TENTS_AND_HOUSES.md): what each can pay for, and the choices that decide it. */
class HousingSectionPresenter {
  /** @param {{ construction: { housingDesk: ReturnType<import('../../../../composition/housingDesk.js').createHousingDesk> } }} deps */
  constructor({ construction }) {
    if (!construction?.housingDesk) throw new Error('[housing] the section needs the housing desk of the construction context');
    this.desk = construction.housingDesk;
  }

  /** @param {string} id */
  #element(id) {
    const node = document.getElementById(id);
    if (!node) throw new Error(`[housing] #${id} is missing from the page`);
    return node;
  }

  bind() {
    bindStaticHelps(this.#element('admin-section-housing'));
    this.#onAmount('housing-capital', async (amount) => {
      if (await this.desk.giveCapital(amount)) showSuccessToast(`${formatEuro(amount)} apportés à la SCI.`);
      else showWarningToast('La ville n’a pas cette somme.');
    });
    this.#onAmount('housing-fund', async (amount) => {
      const { fund, left, committed, free } = this.shown.fund;
      const [least, most] = [fund - (left - committed), fund + Math.max(0, free)];
      const wanted = Math.round(amount * 100);
      if (wanted < least) showWarningToast(`Au moins ${euros(least)} : le reste est déjà prêté ou promis.`);
      else if (wanted > most) showWarningToast(`Au plus ${euros(most)} : la ville n’a pas davantage.`);
      else await this.desk.setSettings({ mortgageFund: Math.round(amount) });
    });
  }

  /** A sum the player types, and the button that uses it. */
  #onAmount(id, use) {
    const input = this.#element(`${id}-amount`);
    this.#element(`${id}-apply`).addEventListener('click', async () => {
      const amount = Number(input.value);
      if (input.value === '' || !Number.isInteger(amount) || amount < Number(input.min)) {
        showWarningToast('Écrivez une somme entière, en euros.');
        return;
      }
      await use(amount);
      await this.refresh();
    });
  }

  async refresh() {
    this.shown = await this.desk.describeCompany();
    this.#renderCompany(this.shown);
    this.#renderTents(this.shown);
    this.#renderHouses(this.shown);
    this.#renderLoans(this.shown);
    this.#renderChoices(this.shown);
  }

  #renderCompany({ company }) {
    this.#element('housing-capital').hidden = company === null;
    const list = this.#element('housing-company');
    if (company === null) {
      list.replaceChildren(el('li', 'ownership-none', 'Les fondateurs n’ont pas encore de SCI.'));
      return;
    }
    list.replaceChildren(
      line('En caisse', euros(company.cash)),
      ...Object.entries(company.origins).filter(([, amount]) => amount !== 0).map(([id, amount]) => line(ORIGINS[id], `${amount > 0 ? '+' : '−'}${euros(Math.abs(amount))}`)),
    );
  }

  #renderTents({ tents, company }) {
    const list = this.#element('housing-tents');
    list.replaceChildren(...(tents.length === 0 ? [el('li', 'ownership-none', 'Aucune tente.')] : tents.map((tent) => {
      const affordable = company !== null && tent.missing === 0;
      const card = el('button', `housing-tent${affordable && !tent.building ? '' : ' housing-tent--short'}`);
      card.type = 'button';
      const sign = el('span', 'housing-tent__sign', tent.building ? '🏗️' : '⛺');
      sign.setAttribute('aria-hidden', 'true');
      const facts = tent.building
        ? [tent.loan ? 'En travaux, avec un prêt' : 'En travaux']
        : [
          `Prix : ${euros(tent.price)}`, `Loyer : ${euros(tent.rent)} par mois au moins`, `Revenu : ${euros(tent.income)} par mois`,
          ...(company !== null && tent.missing > 0 ? [`Il manque ${euros(tent.missing)} à la SCI`] : []),
        ];
      card.append(sign, el('strong', null, buildingName(tent.type)), el('span', null, `${people(tent.inhabitants)}, case ${tent.x} ; ${tent.y}`), ...facts.map((fact) => el('span', null, fact)));
      card.addEventListener('click', async () => {
        if (await openHouseDeed(this.desk, tent.houseId)) await this.refresh();
      });
      const item = el('li');
      item.append(card);
      return item;
    })));
  }

  #renderHouses({ houses, company }) {
    const list = this.#element('housing-houses');
    list.replaceChildren(...(houses.length === 0 ? [el('li', 'ownership-none', 'Aucune maison.')] : houses.map((house) => {
      const state = house.booked ? `${people(house.inhabitants)}, un groupe arrive` : people(house.inhabitants);
      const open = async () => {
        if (await openHouseDeed(this.desk, house.houseId)) await this.refresh();
      };
      let action = null;
      if (house.owner === 'city' && company) action = button('Céder à la SCI', open);
      else if (house.owner === 'company' && company && house.inhabitants === 0 && house.hasRoom && !house.booked) action = button(`Chercher des locataires (${formatEuro(EXPEDITION_PAY)})`, () => this.#search(house.houseId));
      return line(`${buildingName(house.type)}, case ${house.x} ; ${house.y}`, `${house.owner === 'city' ? 'À la ville' : 'À la SCI'}, ${state}`, action);
    })));
  }

  async #search(houseId) {
    const { sent, refusal } = await this.desk.searchTenants(houseId);
    if (sent) showSuccessToast('Quelqu’un part chercher des locataires.');
    else showWarningToast(`Personne ne part : ${SEARCH_REFUSALS[refusal]}.`);
    await this.refresh();
  }

  #renderLoans({ fund, costOfMoney, risk, settings }) {
    const amount = this.#element('housing-fund-amount');
    amount.value = String(Math.round(fund.fund / 100));
    const cost = costOfMoney === null
      ? 'La ville n’a aucun emprunt'
      : `${percentOf(costOfMoney)} par an payés, ${percentOf(settings.mortgageRate)} reçus${costOfMoney > settings.mortgageRate ? ' : chaque prêt coûte à la ville' : ''}`;
    this.#element('housing-loans').replaceChildren(
      line('Encore à prêter', euros(fund.left - fund.committed)),
      line('Promis aux chantiers en cours', euros(fund.committed)),
      line('Dû à la ville', euros(risk.owed)),
      line('Coût de l’argent de la ville', cost),
      line('Prêts en retard', risk.running === 0 ? 'Aucun prêt' : `${risk.late} sur ${risk.running}`),
      line('Emprunteurs avec un seul salaire ou aucun', risk.running === 0 ? 'Aucun prêt' : `${risk.singleWage} sur ${risk.running}`),
    );
  }

  #renderChoices({ settings }) {
    const store = async (partial) => {
      await this.desk.setSettings(partial);
      await this.refresh();
    };
    const slider = (options) => createSliderRow({ ariaLabel: `${options.label}, ${options.scope}`, ...options });
    this.#element('housing-loan-choices').replaceChildren(
      this.#prudenceRow(settings, store),
      slider({ label: 'Taux des prêts', scope: 'par an', min: 0, max: 30, unit: '%', value: Math.round(settings.mortgageRate * 100), store: (value) => store({ mortgageRate: value / 100 }), consequence: () => 'Plus haut, il rapporte davantage, mais les mensualités montent et moins de groupes peuvent signer.' }),
      slider({ label: 'Durée des prêts', scope: 'en mois', min: 12, max: 180, unit: 'mois', value: settings.mortgageMonths, store: (value) => store({ mortgageMonths: value }), consequence: () => 'Plus longue, elle baisse les mensualités, mais l’argent de la ville revient plus tard.' }),
    );
    this.#element('housing-build-choices').replaceChildren(
      slider({ label: 'Subvention à la construction', scope: 'des travaux', min: 0, max: 100, unit: '%', value: settings.constructionSubsidyPercent, store: (value) => store({ constructionSubsidyPercent: value }), consequence: (value) => (value === 0 ? 'Chacun paie toute sa maison.' : `La ville paie ${value} % des travaux des prochains chantiers, sans rien récupérer.`) }),
      slider({ label: 'Bénéfice gardé par la SCI', scope: 'de ses bénéfices', min: 0, max: 100, unit: '%', value: Math.round(settings.ownerRetentionRate * 100), store: (value) => store({ ownerRetentionRate: value / 100 }), consequence: (value) => (value === 0 ? 'Les fondateurs reçoivent tout : la SCI dépend de la ville pour bâtir.' : `La SCI garde ${value} % pour bâtir, les fondateurs vivent avec moins.`) }),
    );
  }

  #prudenceRow(settings, store) {
    const row = el('div', 'taxes-row');
    const head = el('div', 'taxes-row-head');
    head.append(el('span', 'taxes-row-label', 'Prudence'), el('span', 'taxes-row-scope', 'part du revenu'));
    const select = document.createElement('select');
    select.setAttribute('aria-label', 'Part du revenu qu’une mensualité peut prendre');
    select.append(...MORTGAGE_PRUDENCES.map(({ share, label }) => {
      const option = el('option', null, `${label} : ${percentOf(share)}`);
      option.value = String(share);
      option.selected = share === settings.mortgagePrudence;
      return option;
    }));
    select.addEventListener('change', () => void store({ mortgagePrudence: Number(select.value) }));
    const controls = el('div', 'commerce-customs-controls');
    controls.append(select);
    row.append(head, controls, el('p', 'commerce-customs-hint', 'Plus la part est haute, plus de groupes signent, et plus une perte d’emploi les empêche de payer.'));
    return row;
  }
}

/** @param {{ construction: object }} deps */
export function initHousingSection(deps) {
  const section = document.getElementById('admin-section-housing');
  if (!section) return;
  const presenter = new HousingSectionPresenter(deps);
  let initialized = false;
  const open = async () => {
    if (!initialized) {
      initialized = true;
      presenter.bind();
    }
    await showActiveHamletNameIn(section);
    await presenter.refresh();
  };
  new MutationObserver(() => {
    if (section.classList.contains('active')) void open();
  }).observe(section, { attributes: true, attributeFilter: ['class'] });
  if (section.classList.contains('active')) void open();
}
