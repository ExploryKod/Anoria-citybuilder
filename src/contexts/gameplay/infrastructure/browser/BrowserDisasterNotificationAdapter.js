/**
 * Browser toast for disaster events (via js-toast-notifier).
 */

import { showFlashToast } from '../../../../presentation/dom/shell/flashToast.js';

export class BrowserDisasterNotificationAdapter {
  /**
   * @param {object} event
   * @param {string} event.name
   * @param {string} event.description
   * @param {number} event.cost
   * @param {{ x: number, y: number }} house
   */
  show(event, house) {
    if (typeof document === 'undefined') {
      return;
    }

    showFlashToast('error', `⚠️ ${event.name} : une maison détruite.`, {
      title: event.name,
      message: `${event.description}\n\n- 🏚️ Maison détruite : case (${house.x}, ${house.y})\n- 🧾 Réparation : **${event.cost} €**`,
    });
  }
}
