import '../../styles/modals/stock-grid.css';
import { getAppService } from '../../../../composition/appServices.js';
import { SITES_TAB } from '../../admin/work/staffingBoardView.js';
import { infoObjectCloseBtn } from '../../shell/nodes.js';

/**
 * The way from a building's sheet to who works there: closes the sheet and opens the Travail screen on the tab that speaks of this building. It heads the first
 * tab of the sheet, whatever the building.
 * @param {HTMLElement} panel the first tab's panel
 * @param {string} tabId the tab of the Travail screen (the employment's `getStaffingTab`)
 */
export function prependWorkButton(panel, tabId) {
  prependButton(panel, tabId, '👷 Travail : répartir les postes');
}

/** The way from a construction company's sheet to the order of the construction sites. @param {HTMLElement} panel */
export function prependSitesButton(panel) {
  prependButton(panel, SITES_TAB, 'Chantiers : régler les priorités');
}

function prependButton(panel, tabId, label) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'building-info-work-btn';
  button.textContent = label;
  button.addEventListener('click', () => {
    // The sheet's own close button: it gives the map and the clock back.
    infoObjectCloseBtn.click();
    getAppService('workSectionPresenter').open(tabId);
  });
  panel.prepend(button);
}
