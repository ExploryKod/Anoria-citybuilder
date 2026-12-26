/**
 * @jest-environment jsdom
 */
import { showFlashToast } from '../../../../src/presentation/dom/shell/flashToast.js';

// A flash message is one sentence; its "?" opens the explanation, by mouse and by keyboard, and what it says stays text.
describe('flash toast', () => {
  test('the "?" closes the toast and opens the explanation', async () => {
    // jsdom has no matchMedia, which the library reads (the reduced-motion preference).
    window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    showFlashToast('warning', 'Le chantier de <b>Zoé</b> attend.', { title: 'Trouver des bâtisseurs', message: '## Avec une entreprise\n- 🛣️ une **route**' });
    // The library shows the toast on the next frame, and closes it by taking `toast-show` away.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const toast = document.querySelector('.toast');
    expect(toast.querySelector('b')).toBeNull();
    expect(toast.textContent).toContain('Le chantier de <b>Zoé</b> attend.');

    const help = toast.querySelector('.toast-help');
    help.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(toast.classList.contains('toast-show')).toBe(true);

    help.click();
    expect(toast.classList.contains('toast-show')).toBe(false);
    expect(document.querySelector('.confirm-modal h2').textContent).toBe('Trouver des bâtisseurs');
    expect(document.querySelector('.confirm-modal li strong').textContent).toBe('route');
  });

  test('a "?" with nothing to say is refused', () => {
    expect(() => showFlashToast('info', 'Bref.', { title: 'Titre', message: '' })).toThrow('no explanation');
  });
});
