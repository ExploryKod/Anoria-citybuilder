import { getResidentialGroupLabel } from '../../shell/ResidentialGroupLabels.js';
import { listHamlets, requireActiveHamletId } from '../../../../core/persistence/hamlet/hamletSession.js';
import { showErrorToast } from '../../shell/ToastNotifier.js';
import { glossaryButton } from '../../shell/glossary.js';
import { LABOUR_SIGNS, signElement } from '../../shell/SignCatalog.js';
import { makeBlocksDraggable, renderStaffingBoard } from './staffingBoardView.js';

/** The tab of the skills several groups hold: no social category, so no name in the catalog. */
const SHARED_TAB_LABEL = 'Commun';

/**
 * Quick changes (posts opened one by one) are applied once, this long after the last (milliseconds): the workers are shared out again each time, and a server
 * day computed meanwhile is dropped and played again.
 */
const APPLY_DELAY = 400;

function required(id) {
  const node = document.getElementById(id);
  if (!node) throw new Error(`[work] #${id} is missing from game.html`);
  return node;
}

/** The Travail section: the staffing plan of the hamlet the player is in (priority boxes, open posts), one tab per social group. */
export class WorkSectionPresenter {
  #applying = null;
  #board = null;
  #tabId = null;
  #drag;

  /**
   * @param {{ employment: object, refreshStatus: () => Promise<void> }} deps `refreshStatus` redraws the status bar and the map's icons
   */
  constructor({ employment, refreshStatus }) {
    this.employment = employment;
    this.refreshStatus = refreshStatus;
    // Each figure has its sign; a narrow panel shows it without its word, which the glossary behind the "?" gives.
    for (const item of required('work-board').querySelectorAll('[data-sign]')) {
      const sign = LABOUR_SIGNS[item.dataset.sign];
      if (!sign) throw new Error(`[work] "${item.dataset.sign}" is not a sign of SignCatalog.js`);
      item.title = sign.name;
      item.prepend(signElement(sign));
    }
    required('work-glossary').append(glossaryButton());
    this.#drag = makeBlocksDraggable(required('staffing-board'), {
      onDrop: (type, priority) => this.#change(type, { priority }),
      onEnd: () => { void this.load(); },
    });
  }

  /** Reads the board and draws it. Nothing is drawn under a pressed pointer: the change it ends on, or the next day, loads again. */
  async load() {
    const [board, summary, hamlets] = await Promise.all([this.employment.getStaffingBoard(), this.employment.getCityEmploymentSummary(), listHamlets()]);
    if (this.#drag.held()) return;
    const hamlet = hamlets.find(({ id }) => id === requireActiveHamletId());
    if (!hamlet) throw new Error(`[work] active hamlet ${requireActiveHamletId()} is not in the catalogue`);
    required('work-hamlet-label').textContent = hamlet.name;
    required('work-employed').textContent = String(summary.totalAssigned);
    required('work-lack').textContent = String(summary.lack);
    required('work-unemployed').textContent = `${summary.unemployed} (${summary.unemploymentPercentage} %)`;

    this.#board = board;
    if (!board.tabs.some((tab) => tab.id === this.#tabId)) this.#tabId = board.tabs[0].id;
    this.#render();
  }

  #render() {
    required('work-group-tabs').replaceChildren(...this.#board.tabs.map((tab) => {
      const active = tab.id === this.#tabId;
      const node = document.createElement('button');
      node.type = 'button';
      node.className = `work-tab-btn${active ? ' active' : ''}`;
      node.textContent = tab.shared ? SHARED_TAB_LABEL : getResidentialGroupLabel(tab.id);
      node.setAttribute('role', 'tab');
      node.setAttribute('aria-selected', String(active));
      node.addEventListener('click', () => {
        this.#tabId = tab.id;
        this.#render();
      });
      return node;
    }));
    const { blocks, figures } = this.#board.tabs.find((tab) => tab.id === this.#tabId);
    required('work-group-employed').textContent = String(figures.workers);
    required('work-group-lack').textContent = String(figures.vacancies);
    // The shared tab is no one group's: it has no unemployed of its own.
    required('work-group-unemployed').textContent = figures.unemployed ? `${figures.unemployed.count} (${figures.unemployed.percentage} %)` : '—';
    renderStaffingBoard(required('staffing-board'), { boxes: this.#board.boxes, blocks }, {
      onMove: (type, priority) => this.#change(type, { priority }),
      onLimit: (type, limit) => this.#change(type, { limit }),
    });
  }

  /** Changes a rule, shows it at once, and hires by it a moment after the last change. */
  #change(type, change) {
    this.employment.changeStaffingRule(type, change);
    void this.load();
    clearTimeout(this.#applying);
    this.#applying = setTimeout(() => { void this.#apply(); }, APPLY_DELAY);
  }

  async #apply() {
    try {
      await this.employment.applyStaffingPlan();
      await this.load();
      await this.refreshStatus();
    } catch (error) {
      console.error('[work] the staffing plan could not be applied:', error);
      showErrorToast(`Les travailleurs n'ont pas pu être répartis : ${error.message}`);
    }
  }
}
