import '../../styles/modals/stock-grid.css';
import { getAppService } from '../../../../composition/appServices.js';
import { infoObjectCloseBtn } from '../../shell/nodes.js';

/**
 * The way from a building's sheet to who works there: closes the sheet and opens the Travail screen on the tab that speaks of this building. It heads the first
 * tab of the sheet, whatever the building.
 * @param {HTMLElement} panel the first tab's panel
 * @param {string} tabId the tab of the Travail screen (the employment's `getStaffingTab`)
 */
export function prependWorkButton(panel, tabId) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'building-info-work-btn';
  button.textContent = '👷 Travail : répartir les postes';
  button.addEventListener('click', () => {
    // The sheet's own close button: it gives the map and the clock back.
    infoObjectCloseBtn.click();
    getAppService('workSectionPresenter').open(tabId);
  });
  panel.prepend(button);
}
