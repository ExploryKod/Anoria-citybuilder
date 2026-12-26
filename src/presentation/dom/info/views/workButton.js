import { getAppService } from '../../../../composition/appServices.js';
import { SITES_TAB } from '../../admin/work/staffingBoardView.js';
import { infoObjectCloseBtn } from '../../shell/nodes.js';
import { addInfoAction } from './infoActions.js';

/** Closes the sheet and opens the Travail screen on a tab. @param {string} tabId */
function openWork(tabId) {
  // The sheet's own close button: it gives the map and the clock back.
  infoObjectCloseBtn.click();
  getAppService('workSectionPresenter').open(tabId);
}

/**
 * The way from a building's sheet to who works there, whatever the building.
 * @param {HTMLElement} panel the first tab's panel
 * @param {string} tabId the tab of the Travail screen (the employment's `getStaffingTab`)
 */
export function addWorkAction(panel, tabId) {
  addInfoAction(panel, { icon: '👷', label: 'Priorités', title: 'répartir les postes', run: () => openWork(tabId) }, { first: true });
}

/** The way from a construction company's sheet to the order of the construction sites. @param {HTMLElement} panel */
export function addSitesAction(panel) {
  addInfoAction(panel, { icon: '🏗️', label: 'Chantiers', title: 'régler l’ordre des chantiers', run: () => openWork(SITES_TAB) }, { first: true });
}
