/** What the server is for, read from the help catalog, in the home page's own dialog (the game's modal styles are not loaded there). */
import { resolveHelp } from '../shell/HelpButton.js';
import { richTextNodes } from '../shell/richText.js';
import { button, element, lonelyButton, openDialog } from './dialog.js';

/** The "?" after the server switch. */
export function serverHelpButton() {
  const { about, title, message, items } = resolveHelp('server.role');
  const help = button('?', () => {
    const view = openDialog(title);
    const text = [message, ...items.map((item) => `## ${item.label}\n${item.text}`)].join('\n\n');
    view.body.append(element('div', { className: 'server-help' }, richTextNodes(text)), lonelyButton('Fermer', view.close, 'saves-dialog__primary'));
  }, 'site-home-bar__help');
  help.title = `Expliquez-moi : ${about}`;
  help.setAttribute('aria-label', `Expliquez-moi : ${about}`);
  return help;
}
