import { getVatCategories, getVatCategoryLabel, getVatItemsOf } from '../../../../shared/resource-catalog/VatCategoryCatalog.js';
import { goodLabel } from '../../shell/CatalogVocabulary.js';
import { createSliderRow } from '../sliderRow.js';
import { TAX_COLLECTION_SKILLS } from '../../../../shared/population/socialCategoryCatalog.js';
import { applyTaxCollection } from '../taxCollectionNotice.js';
import { helpButton } from '../../shell/HelpButton.js';

/**
 * The Taxes section, in two sub-tabs. "Impôts": the taxes the city collects — the housing tax and the progressive
 * income tax (three bands: exempt, then two taxed thresholds/rates) are the active hamlet's, customs have their own section (CustomsSectionPresenter).
 * "TVA": the value-added tax, one rate per VAT category, with a uniform switch that puts every category at one general
 * rate.
 */
export class TaxesSectionPresenter {
  /** @param {{ accounting: object }} deps */
  constructor({ accounting }) {
    this.accounting = accounting;
    this.bounds = accounting.getFiscalSliderBounds();
  }

  /** Reads every rate from its owner (the hamlet's row, the city's storage) and shows it. */
  async refresh() {
    const [housingTaxRate, corporateTaxRate, salary, vat, collection] = await Promise.all([
      this.accounting.getHousingTaxRate(),
      this.accounting.getCorporateTaxRate(),
      this.accounting.getSalarySettings(),
      this.accounting.getVatSettings(),
      this.accounting.getTaxCollection(),
    ]);
    // A tax nobody collects is in force at 0 %, as if the player had set it so, and its controls are locked (see taxCollectionNotice.js).
    this.#show('tax-housing', collection.housing ? Math.round(housingTaxRate * 100) : 0, '%');
    this.#show('tax-corporate', collection.corporate ? Math.round(corporateTaxRate * 100) : 0, '%');
    this.#show('tax-threshold-1', salary.salaryTaxThreshold1, '€');
    this.#show('tax-salary-1', collection.income ? Math.round(salary.salaryTaxRate1 * 100) : 0, '%');
    this.#show('tax-threshold-2', salary.salaryTaxThreshold2, '€');
    this.#show('tax-salary-2', collection.income ? Math.round(salary.salaryTaxRate2 * 100) : 0, '%');
    this.#showVat(vat, collection.vat);
    applyTaxCollection({
      collected: collection.housing,
      skill: TAX_COLLECTION_SKILLS.housing,
      notice: this.#element('tax-housing-notice'),
      controls: [this.#element('tax-housing-slider')],
    });
    applyTaxCollection({
      collected: collection.corporate,
      skill: TAX_COLLECTION_SKILLS.corporate,
      notice: this.#element('tax-corporate-notice'),
      controls: [this.#element('tax-corporate-slider')],
    });
    applyTaxCollection({
      collected: collection.income,
      skill: TAX_COLLECTION_SKILLS.income,
      notice: this.#element('tax-income-notice'),
      controls: ['tax-threshold-1', 'tax-salary-1', 'tax-threshold-2', 'tax-salary-2'].map((prefix) => this.#element(`${prefix}-slider`)),
    });
    applyTaxCollection({
      collected: collection.vat,
      skill: TAX_COLLECTION_SKILLS.vat,
      notice: this.#element('tax-vat-notice'),
      controls: [this.#element('tax-vat-uniform'), this.#element('tax-vat-general-slider')],
    });

    // The "?" of each tax (HelpCatalog.js), told in the state it is in: levied or not, and for the VAT one rate or one per category.
    const state = (collected) => (collected ? 'collected' : 'uncollected');
    this.#help('tax-housing-slider', 'tax.housing', { state: state(collection.housing), figures: { rate: housingTaxRate } });
    this.#help('tax-corporate-slider', 'tax.corporate', { state: state(collection.corporate), figures: { rate: corporateTaxRate } });
    this.#help('tax-threshold-1-slider', 'tax.income', {
      state: state(collection.income),
      figures: { threshold1: salary.salaryTaxThreshold1, rate1: salary.salaryTaxRate1, threshold2: salary.salaryTaxThreshold2, rate2: salary.salaryTaxRate2 },
    });
    this.#help('tax-vat-general-slider', 'tax.vat', {
      state: collection.vat ? (vat.uniform ? 'uniform' : 'byCategory') : 'uncollected',
      figures: { rate: vat.generalRatePercent / 100 },
    });
  }

  /**
   * A "?" after the label of the row of a slider: what the tax is and what it does, with the figures set now.
   * @param {string} sliderId
   * @param {string} id the entry of the help catalog
   * @param {{ state: string, figures: Record<string, number> }} reading
   */
  #help(sliderId, id, reading) {
    const label = this.#element(sliderId).closest('.taxes-row')?.querySelector('.taxes-row-label');
    if (!label) throw new Error(`[taxes] #${sliderId} is not in a row with a label to put a "?" on`);
    label.querySelector(':scope > .help-btn')?.remove();
    label.append(helpButton(id, reading));
  }

  /** @param {string} id */
  #element(id) {
    const node = document.getElementById(id);
    if (!node) throw new Error(`[taxes] #${id} is missing from the page`);
    return node;
  }

  /** Binds the sub-tabs and the sliders once: a move shows the value, the release stores it. */
  bind() {
    this.#bindSubTabs();
    this.#bindSlider('tax-housing', '%', async (value) => {
      await this.accounting.setHousingTaxRate(value / 100);
    });
    this.#bindSlider('tax-corporate', '%', async (value) => {
      await this.accounting.setCorporateTaxRate(value / 100);
    });
    this.#bindSlider('tax-threshold-1', '€', async (value) => {
      await this.accounting.setSalarySettings({ salaryTaxThreshold1: value });
    });
    this.#bindSlider('tax-salary-1', '%', async (value) => {
      await this.accounting.setSalarySettings({ salaryTaxRate1: value / 100 });
    });
    this.#bindSlider('tax-threshold-2', '€', async (value) => {
      await this.accounting.setSalarySettings({ salaryTaxThreshold2: value });
    });
    this.#bindSlider('tax-salary-2', '%', async (value) => {
      await this.accounting.setSalarySettings({ salaryTaxRate2: value / 100 });
    });

    this.#fit('tax-housing', this.bounds.housingTaxPercent);
    this.#fit('tax-corporate', this.bounds.corporateTaxPercent);
    this.#fit('tax-threshold-1', this.bounds.salaryTaxThreshold1);
    this.#fit('tax-salary-1', this.bounds.salaryTaxPercent1);
    this.#fit('tax-threshold-2', this.bounds.salaryTaxThreshold2);
    this.#fit('tax-salary-2', this.bounds.salaryTaxPercent2);
    this.#fit('tax-vat-general', this.bounds.vatPercent);
    this.#bindSlider('tax-vat-general', '%', async (value) => {
      await this.accounting.setVatGeneralRate(value);
      await this.refresh();
    });
    const uniform = this.#checkbox('tax-vat-uniform');
    uniform.addEventListener('change', async () => {
      await this.accounting.setVatUniform(uniform.checked);
      await this.refresh();
    });
  }

  /** @param {{ uniform: boolean, generalRatePercent: number, categoryRatesPercent: Record<string, number>, exempt: Record<string, boolean> }} vat */
  #showVat({ uniform, generalRatePercent, categoryRatesPercent, exempt }, collected) {
    this.#checkbox('tax-vat-uniform').checked = uniform;
    this.#show('tax-vat-general', collected ? generalRatePercent : 0, '%');
    const board = document.getElementById('vat-board');
    if (!board) throw new Error('[taxes] #vat-board is missing from the page');
    board.replaceChildren(
      ...getVatCategories().map((category) => this.#vatCategoryBlock(category, { uniform, collected, rate: categoryRatesPercent[category], exempt }))
    );
  }

  /**
   * One VAT category: its rate slider, then a box per item of the category that exempts it from VAT.
   * @param {string} category
   * @param {{ uniform: boolean, collected: boolean, rate: number, exempt: Record<string, boolean> }} state `collected` false: nobody collects the VAT, it is shown at 0 % and locked
   */
  #vatCategoryBlock(category, { uniform, collected, rate, exempt }) {
    const label = getVatCategoryLabel(category);
    const block = document.createElement('div');
    block.className = 'vat-category';
    const slider = createSliderRow({
      label,
      scope: uniform ? 'Taux général' : 'Catégorie',
      min: this.bounds.vatPercent.min,
      max: this.bounds.vatPercent.max,
      value: collected ? rate : 0,
      unit: '%',
      ariaLabel: `TVA sur ${label}, en pourcentage du prix HT`,
      dataset: { vatCategory: category },
      store: (value) => this.accounting.setVatCategoryRate(category, value),
    });
    slider.querySelector('input').disabled = uniform || !collected;

    const exemptionsTitle = document.createElement('span');
    exemptionsTitle.className = 'vat-items-title';
    exemptionsTitle.textContent = 'Exonérations';
    const items = document.createElement('div');
    items.className = 'vat-items';
    for (const item of getVatItemsOf(category)) {
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = exempt[item];
      box.disabled = !collected;
      box.addEventListener('change', () => {
        void this.accounting.setVatExempt(item, box.checked);
      });
      const text = document.createElement('span');
      text.textContent = goodLabel(item);
      const option = document.createElement('label');
      option.className = 'vat-item';
      option.append(box, text);
      items.append(option);
    }
    block.append(slider, exemptionsTitle, items);
    return block;
  }

  #bindSubTabs() {
    for (const tab of document.querySelectorAll('[data-taxes-tab]')) {
      tab.addEventListener('click', () => this.#selectSubTab(tab.dataset.taxesTab));
    }
  }

  /** @param {string} name */
  #selectSubTab(name) {
    const panel = document.querySelector(`[data-taxes-panel="${name}"]`);
    if (!panel) throw new Error(`[taxes] the sub-tab "${name}" has no panel in the page`);
    for (const tab of document.querySelectorAll('[data-taxes-tab]')) {
      const selected = tab.dataset.taxesTab === name;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
    }
    for (const other of document.querySelectorAll('[data-taxes-panel]')) {
      other.hidden = other.dataset.taxesPanel !== name;
    }
  }

  /** @param {string} prefix @param {{ min: number, max: number }} range the slider's range, from the catalog */
  #fit(prefix, range) {
    const slider = document.getElementById(`${prefix}-slider`);
    if (!slider) throw new Error(`[taxes] ${prefix}-slider is missing from the page`);
    slider.min = String(range.min);
    slider.max = String(range.max);
  }

  /** @param {string} id */
  #checkbox(id) {
    const box = document.getElementById(id);
    if (!box) throw new Error(`[taxes] #${id} is missing from the page`);
    return box;
  }

  /** @param {string} prefix @param {number} value @param {string} unit */
  #show(prefix, value, unit) {
    const slider = document.getElementById(`${prefix}-slider`);
    const label = document.getElementById(`${prefix}-value`);
    if (!slider || !label) throw new Error(`[taxes] ${prefix} controls are missing from the page`);
    slider.value = String(value);
    label.textContent = `${value} ${unit}`;
  }

  /**
   * @param {string} prefix
   * @param {string} unit
   * @param {(value: number) => Promise<void>} store
   */
  #bindSlider(prefix, unit, store) {
    const slider = document.getElementById(`${prefix}-slider`);
    const label = document.getElementById(`${prefix}-value`);
    if (!slider || !label) throw new Error(`[taxes] ${prefix} controls are missing from the page`);
    slider.addEventListener('input', () => {
      label.textContent = `${slider.value} ${unit}`;
    });
    slider.addEventListener('change', () => {
      void store(Number(slider.value));
    });
  }
}
