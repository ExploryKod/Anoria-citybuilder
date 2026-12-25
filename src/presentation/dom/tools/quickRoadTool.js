import { entryRoadTool, listRoadTools } from '../../../shared/building-catalog/roadQueries.js';
import { buildingIconHtml, buildingName } from '../shell/CatalogVocabulary.js';
import { raw } from '../shell/safeHtml.js';

/**
 * The quick road button, next to the house button (roads are placed all the time): one road tool at a time, the last one the player took in the "Routes" group of the
 * build bar. A game starts with the first road of the catalog's grades; the choice is kept with the game (gameQuickRoad.js).
 */

const BUTTON_ID = 'toolbar-road-btn';

let buttonStateManager = null;
let shown = null;

function quickButton() {
  const button = document.getElementById(BUTTON_ID);
  if (!button) throw new Error(`[quickRoadTool] #${BUTTON_ID} is missing from game.html`);
  return button;
}

/** Puts a road tool on the button. @param {string} toolId */
export function showQuickRoadTool(toolId) {
  if (!listRoadTools().includes(toolId)) throw new Error(`[quickRoadTool] "${toolId}" is not a road tool of the catalog`);
  const button = quickButton();
  if (shown) buttonStateManager.detachButton(shown, button);
  shown = toolId;
  const name = buildingName(toolId);
  button.dataset.toolid = toolId;
  button.title = name;
  button.setAttribute('aria-label', name);
  button.querySelector('.toolbar-toggle-icon').innerHTML = raw(buildingIconHtml(toolId));
  button.querySelector('.sr-only').textContent = name;
  buttonStateManager.registerButton(toolId, button);
}

/**
 * @param {{ buttonStateManager: object, onPick: (event: Event, button: HTMLButtonElement) => void }} params `onPick`: the player pressed the button, its tool goes in hand
 */
export function mountQuickRoadTool({ buttonStateManager: manager, onPick }) {
  buttonStateManager = manager;
  const button = quickButton();
  showQuickRoadTool(entryRoadTool());
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    if (buttonStateManager.isEnabled(shown)) onPick(event, button);
  });
}
