/**
 * @jest-environment jsdom
 */
import { renderRichText } from '../../../../src/presentation/dom/shell/richText.js';

// The texts of the modals come from catalogs, but also from what the player types (a hamlet's name): whatever they hold only ever becomes text, never markup.
describe('richText', () => {
  test('markup in a text stays text: no element is created from it', () => {
    const container = document.createElement('div');
    renderRichText(container, '<img src=x onerror="alert(1)"> **<script>alert(1)</script>**\n\n- <b>liste</b>\n\n## <i>titre</i>');
    expect(container.querySelector('img, script, b, i')).toBeNull();
    expect(container.textContent).toContain('<img src=x onerror="alert(1)">');
    expect(container.textContent).toContain('<script>alert(1)</script>');
  });

  test('lays the text out in blocks: paragraph, list, heading, bold', () => {
    const container = document.createElement('div');
    renderRichText(container, 'Un **mot** gras.\n\n## Titre\nSuite\n- a\n- b');
    expect([...container.children].map((node) => node.tagName)).toEqual(['P', 'H3', 'P', 'UL']);
    expect(container.querySelector('strong').textContent).toBe('mot');
    expect(container.querySelectorAll('li')).toHaveLength(2);
  });

  test('a path line shows the real buttons, their icon and their name; an unknown button throws', () => {
    document.body.innerHTML = '<button id="administrator-btn" title="Panneau"><svg></svg></button><button id="admin-nav-work" title="Travail"><svg></svg></button>';
    const container = document.createElement('div');
    renderRichText(container, 'Répartissez-les.\n> administrator > work');
    const steps = [...container.querySelectorAll('.interface-path li')];
    expect(steps.map((step) => step.textContent)).toEqual(['Panneau', 'Travail']);
    expect(steps.every((step) => step.querySelector('svg'))).toBe(true);
    expect(() => renderRichText(container, '> nowhere')).toThrow('nowhere');
  });

  test('the emoji a list line starts with is its icon, apart from its text; a digit is not one', () => {
    const container = document.createElement('div');
    renderRichText(container, '- 🛣️ une **route**\n- 12 paniers');
    const [road, baskets] = container.querySelectorAll('li');
    expect([...road.children].map((node) => node.textContent)).toEqual(['🛣️', 'une route']);
    expect([...baskets.children].map((node) => node.textContent)).toEqual(['12 paniers']);
  });
});
