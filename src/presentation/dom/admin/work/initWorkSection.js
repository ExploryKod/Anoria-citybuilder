import { getGame } from '../../../../composition/sessionShell.js';
import { getSharedEventBus } from '../../../../composition/sharedEventBus.js';
import { WorkSectionPresenter } from './WorkSectionPresenter.js';

/**
 * @param {{
 *   employment: object,
 *   construction: object,
 *   registerAppService?: (name: string, instance: *) => void,
 * }} deps
 */
export function initWorkSection(deps) {
  if (typeof document === 'undefined') return;

  const workSection = document.getElementById('admin-section-work');
  if (!workSection) return;

  const presenter = new WorkSectionPresenter({ employment: deps.employment, construction: deps.construction, refreshStatus: () => getGame().refreshEmployment() });
  deps.registerAppService?.('workSectionPresenter', presenter);

  // Read when it is shown, and again each day while it stays open: the workers are shared out every day.
  const loadIfShown = () => {
    if (workSection.classList.contains('active')) void presenter.load();
  };
  new MutationObserver(loadIfShown).observe(workSection, { attributes: true, attributeFilter: ['class'] });
  getSharedEventBus().subscribe('game.turnAdvanced', loadIfShown);
  loadIfShown();
}
