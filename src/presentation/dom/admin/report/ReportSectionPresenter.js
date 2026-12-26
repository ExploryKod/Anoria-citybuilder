import { readAdvisorFacts } from '../../../../composition/advisorFacts.js';
import { showAdministratorSection } from '../AdministratorPanel.js';
import { advisorReportOf } from './advisorThemes.js';
import { prestigeBoard } from './prestigeBoard.js';

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

/** The chief advisor's report: a headline, then one finding per theme, the gravest first. Each opens the section where the player can look into it. */
export class ReportSectionPresenter {
  #reading = 0;

  /** @param {Parameters<typeof readAdvisorFacts>[0]} deps */
  constructor(deps) {
    this.deps = deps;
  }

  #element(id) {
    const node = document.getElementById(id);
    if (!node) throw new Error(`[report] #${id} is missing from the page`);
    return node;
  }

  async refresh() {
    this.#reading += 1;
    const reading = this.#reading;
    this.#element('report-headline').textContent = '…';
    this.#element('report-groups').replaceChildren();
    this.#element('report-prestige').replaceChildren();
    const facts = await readAdvisorFacts(this.deps);
    const { headline, groups } = advisorReportOf(facts);
    // Opened again meanwhile: the later reading is the one to show.
    if (reading !== this.#reading) return;
    this.#element('report-headline').textContent = headline;
    this.#element('report-prestige').replaceChildren(prestigeBoard(facts.prestige, facts.turn));
    this.#element('report-groups').replaceChildren(...groups.map((group) => this.#group(group)));
  }

  #group({ id, label, findings }) {
    const group = el('section', `report-group report-group--${id}`);
    const list = el('ul', 'report-list');
    list.append(...findings.map(({ label: theme, text, section }) => {
      const item = el('li', 'report-item');
      const button = el('button', 'report-item__button');
      button.type = 'button';
      button.append(el('span', 'report-item__theme', theme), el('span', 'report-item__text', text));
      button.addEventListener('click', () => showAdministratorSection(section));
      item.append(button);
      return item;
    }));
    group.append(el('h3', 'report-group__title', label), list);
    return group;
  }
}
