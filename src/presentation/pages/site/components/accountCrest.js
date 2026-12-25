/** The crest of an account, the same for everyone for now. It is the account's sign on every page: a profile never carries it. */
import { element } from '../../../dom/saves/dialog.js';

/** @param {string} className @param {number} size its side, in px */
export const accountCrest = (className, size) => element('img', { className, src: '/icons/flag_trefle.png', alt: '', width: size, height: size });
