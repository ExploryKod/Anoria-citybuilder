import { getResidentialGroupLabel } from '../../shell/ResidentialGroupLabels.js';
import { listHamlets, requireActiveHamletId } from '../../../../core/persistence/hamlet/hamletSession.js';
import { showErrorToast } from '../../shell/ToastNotifier.js';
import { glossaryButton } from '../../shell/glossary.js';
import { openAdministratorSection } from '../AdministratorPanel.js';
import { LABOUR_SIGNS, signElement } from '../../shell/SignCatalog.js';
import { sitePercent } from '../../../../contexts/construction/application/queries/ReadConstructionSite.js';
import { SITE_PRIORITY_BOXES } from '../../../../shared/construction-catalog/ConstructionSiteCatalog.js';
import { SITES_TAB, makeBlocksDraggable, renderStaffingBoard } from './staffingBoardView.js';

/** The tab of the skills several groups hold: no social category, so no name in the catalog. */
const SHARED_TAB_LABEL = 'Commun';

const SITES_TAB_LABEL = 'Chantiers';
const SITES_HINT = 'Chaque jour, la priorité 1 reçoit ses bâtisseurs d’abord ; dans une même priorité, le plus ancien passe avant.';

const WORKPLACE_HINT = 'Un bâtiment dont vous fermez des postes produit moins, mais libère des bras pour les autres. Cueillir et bâtir en amateur sont des activités libres, sans salaire, et ceux qui les font restent sans emploi.';
const FOUNDERS_HINT = 'La priorité 1 est servie d’abord, et les postes d’une même priorité se partagent les fondateurs.';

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

/** @param {ReadonlyArray<import('../../../../contexts/construction/domain/policies/SiteWorkPolicy.js').ConstructionSite>} sites in the order they are served */
function sitesTab(sites) {
  return {
    id: SITES_TAB,
    boxes: SITE_PRIORITY_BOXES,
    blocks: sites.map((site) => ({ type: site.id, priority: site.priority, buildingType: site.type, percent: sitePercent(site), builders: site.builders, waiting: site.waiting })),
  };
}

/** The Travail section: the staffing plan of the hamlet the player is in (priority boxes, open posts), one tab per social group, then the construction sites. */
export class WorkSectionPresenter {
  #applying = null;
  #board = null;
  #tabId = null;
  #drag;

  /**
   * @param {{ employment: object, construction: object, refreshStatus: () => Promise<void> }} deps `refreshStatus` redraws the status bar and the map's icons
   */
  constructor({ employment, construction, refreshStatus }) {
    this.employment = employment;
    this.construction = construction;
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
      onDrop: (type, priority) => this.#move(type, priority),
      onEnd: () => { void this.load(); },
    });
  }

  /** Opens the section on a tab of the board (a building's sheet leads here). @param {string} tabId */
  open(tabId) {
    this.#tabId = tabId;
    openAdministratorSection('work');
    // The section may be the one already on show, which tells nobody.
    void this.load();
  }

  /** Reads the board and draws it. Nothing is drawn under a pressed pointer: the change it ends on, or the next day, loads again. */
  async load() {
    const [board, summary, hamlets, sites] = await Promise.all([
      this.employment.getStaffingBoard(), this.employment.getCityEmploymentSummary(), listHamlets(), this.construction.listOpenSites(),
    ]);
    if (this.#drag.held()) return;
    const hamlet = hamlets.find(({ id }) => id === requireActiveHamletId());
    if (!hamlet) throw new Error(`[work] active hamlet ${requireActiveHamletId()} is not in the catalogue`);
    required('work-hamlet-label').textContent = hamlet.name;
    required('work-employed').textContent = String(summary.totalAssigned);
    required('work-lack').textContent = String(summary.lack);
    required('work-unemployed').textContent = `${summary.unemployed} (${summary.unemploymentPercentage} %)`;

    this.#board = { ...board, tabs: [...board.tabs, sitesTab(sites)] };
    const { tabs } = this.#board;
    if (!tabs.some((tab) => tab.id === this.#tabId)) this.#tabId = (tabs.find((tab) => tab.blocks.length > 0) ?? tabs[0]).id;
    this.#render();
  }

  #render() {
    required('work-group-tabs').replaceChildren(...this.#board.tabs.map((tab) => {
      const active = tab.id === this.#tabId;
      const node = document.createElement('button');
      node.type = 'button';
      node.className = `work-tab-btn${active ? ' active' : ''}`;
      node.textContent = tab.id === SITES_TAB ? SITES_TAB_LABEL : tab.shared ? SHARED_TAB_LABEL : getResidentialGroupLabel(tab.id);
      node.setAttribute('role', 'tab');
      node.setAttribute('aria-selected', String(active));
      node.addEventListener('click', () => {
        this.#tabId = tab.id;
        this.#render();
      });
      return node;
    }));
    const { blocks, figures, founders, boxes = this.#board.boxes } = this.#board.tabs.find((tab) => tab.id === this.#tabId);
    const kind = this.#tabId === SITES_TAB ? 'sites' : founders ? 'founders' : 'workplaces';
    required('staffing-hint').textContent = { sites: SITES_HINT, founders: FOUNDERS_HINT, workplaces: WORKPLACE_HINT }[kind];
    renderStaffingBoard(required('staffing-board'), { boxes, blocks, kind }, {
      onMove: (type, priority) => this.#move(type, priority),
      onLimit: (type, limit) => this.#change(type, { limit }),
    });
    // A site has no posts: the figures of a group say nothing of it.
    required('work-group-summary').hidden = kind === 'sites';
    if (kind === 'sites') return;
    required('work-group-employed').textContent = String(figures.workers);
    // The founders' posts lack nobody: any number of them may stay empty.
    required('work-group-lack').textContent = figures.vacancies === null ? '—' : String(figures.vacancies);
    // The shared tab is no one group's: it has no unemployed of its own.
    required('work-group-unemployed').textContent = figures.unemployed ? `${figures.unemployed.count} (${figures.unemployed.percentage} %)` : '—';
  }

  /** Puts a block of the tab on screen in another box. */
  #move(type, priority) {
    if (this.#tabId === SITES_TAB) void this.#moveSite(type, priority);
    else this.#change(type, { priority });
  }

  /** The builders go by it from the next day on. A site finished meanwhile is no longer on the board once it is read again. */
  async #moveSite(id, priority) {
    try {
      await this.construction.setSitePriority({ id, priority });
    } catch (error) {
      console.error('[work] the priority of a construction site could not be kept:', error);
      showErrorToast(`La priorité du chantier n'a pas pu être changée : ${error.message}`);
      return;
    }
    try {
      await this.load();
    } catch (error) {
      console.error('[work] the board could not be read again:', error);
      showErrorToast(`La priorité du chantier est enregistrée, mais l'écran Travail n'a pas pu être relu : ${error.message}`);
    }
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
