/** The explanations of the help catalog on the pages outside the game, in their own dialog (the game's modal styles are not loaded there). */
import { resolveHelp } from '../shell/HelpButton.js';
import { richTextNodes } from '../shell/richText.js';
import { button, element, lonelyButton, openDialog } from './dialog.js';

/** @param {string} id an entry of HelpCatalog.js */
export function openHelpDialog(id) {
  const { title, message, items } = resolveHelp(id);
  const view = openDialog(title);
  const text = [message, ...items.map((item) => `## ${item.label}\n${item.text}`)].join('\n\n');
  view.body.append(element('div', { className: 'server-help' }, richTextNodes(text)), lonelyButton('Fermer', view.close, 'saves-dialog__primary'));
}

/** The "?" after the server switch. */
export function serverHelpButton() {
  const { about } = resolveHelp('server.role');
  const help = button('?', () => openHelpDialog('server.role'), 'site-home-bar__help');
  help.title = `Expliquez-moi : ${about}`;
  help.setAttribute('aria-label', `Expliquez-moi : ${about}`);
  return help;
}
