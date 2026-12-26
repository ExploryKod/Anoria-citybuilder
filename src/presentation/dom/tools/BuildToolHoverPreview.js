import { BUILDING_ASSETS } from '../../three/assets/buildingAssets.js';
import { NATURE_ASSETS } from '../../three/assets/natureAssets.js';
import { TERRAIN_ASSETS } from '../../three/assets/terrainAssets.js';
import { buildingPlacementCatalog } from '../../../shared/building-catalog/index.js';
import { siteKindOf, siteQuoteOf } from '../../../shared/construction-catalog/constructionSiteQueries.js';
import { harvestMonthOf } from '../../../shared/building-catalog/openPosts.js';
import { resolveFootprint } from '../../../shared/asset-footprint/resolveFootprint.js';
import { getDaysPerMonth } from '../../../config/events.js';
import { getSessionGameTime } from '../../../composition/sessionRuntime.js';
import { TimeManager } from '../../../shared/time/TimeManager.js';
import { firstHarvestLabel } from '../shell/CatalogVocabulary.js';
import { capitalNote, freeWorkNote, priceLabelOf } from '../construction/siteCost.js';
import { formatEuro } from '../../../contexts/accounting/presentation/formatMoney.js';
import { trimmedPicture } from './trimmedPicture.js';

/** How large the card draws what a picture shows, in pixels, and the most a small picture is enlarged (beyond, it is only a blur). */
const PICTURE_SIZE = 200;
const MAX_ENLARGEMENT = 3;

/**
 * Same catalog ToolPanel.js resolves carousel icons from — a tool's large
 * hover preview must show the exact PNG its button icon uses, not a second,
 * independently-sourced guess.
 */
const ASSET_CATALOG = { ...BUILDING_ASSETS, ...NATURE_ASSETS, ...TERRAIN_ASSETS };

/** @type {HTMLElement | null} */
let overlayEl = null;

/** @type {HTMLImageElement | null} */
let imageEl = null;

/** @type {HTMLElement | null} */
let priceEl = null;

/** What the player must know before placing it (a field's first harvest, who builds it for nothing, the capital the city leaves in it). @type {HTMLElement | null} */
let noteEl = null;

/** @type {string | null} */
let visibleToolId = null;

/**
 * What a building costs: its price, and for one that takes time to build the days of its builders too (the construction company's quote).
 * @param {string} toolId
 * @returns {number | null}
 */
function catalogPrice(toolId) {
  const price = buildingPlacementCatalog[toolId]?.price ?? null;
  if (price === null || siteKindOf(toolId) === null) return price;
  const { width, depth } = resolveFootprint(toolId);
  return siteQuoteOf(siteKindOf(toolId), { tiles: width * depth, price, daysPerMonth: getDaysPerMonth() });
}

/**
 * @param {string} toolId
 * @returns {{ kind: string, value: string } | null}
 */
function catalogIcon(toolId) {
  return ASSET_CATALOG[toolId]?.button?.icon ?? null;
}

/**
 * Kenney city-kit carousel PNGs are 64×64 — show them larger with smooth HTML scaling.
 * Nature / editor isometric PNGs are 512×512 — keep the preview modest.
 *
 * @param {string} toolId
 * @returns {'city-kit' | 'high-res'}
 */
export function resolveToolPreviewProfile(toolId) {
  if (BUILDING_ASSETS[toolId]?.geometry?.kit) {
    return 'city-kit';
  }
  return 'high-res';
}

const PREVIEW_PROFILE_CLASSNAMES = Object.freeze([
  'build-tool-hover-preview--city-kit',
  'build-tool-hover-preview--high-res',
]);

/**
 * @param {string} toolId
 */
function applyPreviewProfile(toolId) {
  if (!overlayEl) return;
  const profile = resolveToolPreviewProfile(toolId);
  for (const className of PREVIEW_PROFILE_CLASSNAMES) {
    overlayEl.classList.remove(className);
  }
  overlayEl.classList.add(`build-tool-hover-preview--${profile}`);
}

/**
 * @param {string} toolId
 * @returns {string | null}
 */
export function resolveToolPreviewUrl(toolId) {
  const icon = catalogIcon(toolId);
  return icon?.kind === 'png' ? icon.value : null;
}

export function initBuildToolHoverPreview() {
  if (overlayEl) return;

  overlayEl = document.getElementById('build-tool-hover-preview');
  if (!overlayEl) {
    overlayEl = document.createElement('div');
    overlayEl.id = 'build-tool-hover-preview';
    overlayEl.className = 'build-tool-hover-preview';
    overlayEl.hidden = true;
    overlayEl.setAttribute('aria-hidden', 'true');

    const frame = document.createElement('div');
    frame.className = 'build-tool-hover-preview__frame';

    imageEl = document.createElement('img');
    imageEl.className = 'build-tool-hover-preview__img';
    imageEl.alt = '';
    imageEl.decoding = 'async';
    frame.appendChild(imageEl);

    priceEl = document.createElement('div');
    priceEl.className = 'build-tool-hover-preview__price';
    frame.appendChild(priceEl);

    noteEl = document.createElement('div');
    noteEl.className = 'build-tool-hover-preview__note';
    frame.appendChild(noteEl);

    overlayEl.appendChild(frame);
    document.body.appendChild(overlayEl);
  } else {
    imageEl = overlayEl.querySelector('.build-tool-hover-preview__img');
    priceEl = overlayEl.querySelector('.build-tool-hover-preview__price');
    noteEl = overlayEl.querySelector('.build-tool-hover-preview__note');
  }

  window.addEventListener('anoria:mobile-build-bar-change', (event) => {
    if (!event.detail?.open) {
      hideBuildToolHoverPreview();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      hideBuildToolHoverPreview();
    }
  });
}

/** Draws the tool's picture once it is ready, if the card still shows that tool: until then no picture, never the one of the tool before. */
async function drawPicture(toolId, previewUrl) {
  const { src, width, height } = await trimmedPicture(previewUrl);
  if (visibleToolId !== toolId) return;
  imageEl.src = src;
  imageEl.style.width = `${Math.round(width * Math.min(PICTURE_SIZE / width, PICTURE_SIZE / height, MAX_ENLARGEMENT))}px`;
  imageEl.hidden = false;
}

/**
 * @param {string} toolId
 * @param {string | null} previewUrl null for a tool drawn as an emoji: the card then only holds its texts
 */
function showBuildToolHoverPreview(toolId, previewUrl) {
  if (!overlayEl || !imageEl) return;

  applyPreviewProfile(toolId);

  const price = catalogPrice(toolId);
  const onSite = price !== null && siteKindOf(toolId) !== null;
  if (priceEl) {
    if (price === null) {
      priceEl.hidden = true;
      priceEl.textContent = '';
    } else {
      priceEl.hidden = false;
      priceEl.textContent = onSite ? priceLabelOf(siteKindOf(toolId), price) : formatEuro(price);
    }
  }

  const notes = [
    firstHarvestLabel(toolId, TimeManager.getTimeInfo(getSessionGameTime()).monthIndex),
    ...(onSite ? [freeWorkNote(siteKindOf(toolId), price), capitalNote(toolId, siteKindOf(toolId))] : []),
  ].filter((note) => note !== null);
  noteEl.hidden = notes.length === 0;
  noteEl.replaceChildren(...notes.map((note) => {
    const line = document.createElement('p');
    line.textContent = note;
    return line;
  }));
  if (visibleToolId !== toolId) {
    visibleToolId = toolId;
    imageEl.hidden = true;
    imageEl.removeAttribute('src');
    if (previewUrl !== null) drawPicture(toolId, previewUrl).catch((error) => console.error(`[preview] the picture of "${toolId}" could not be drawn (${previewUrl}):`, error));
  }
  overlayEl.hidden = false;
  overlayEl.classList.add('build-tool-hover-preview--visible');
  overlayEl.setAttribute('aria-hidden', 'false');
}

export function hideBuildToolHoverPreview() {
  if (!overlayEl) return;
  visibleToolId = null;
  overlayEl.hidden = true;
  overlayEl.classList.remove('build-tool-hover-preview--visible');
  for (const className of PREVIEW_PROFILE_CLASSNAMES) {
    overlayEl.classList.remove(className);
  }
  overlayEl.setAttribute('aria-hidden', 'true');
}

/**
 * Large isometric preview while hovering a build-carousel tool (hidden on select).
 * Desktop: hover/focus shows preview; mouse click hides it.
 * Touch: press-and-hold on the carousel icon shows preview until the finger lifts.
 *
 * @param {HTMLButtonElement} button
 * @param {string} toolId
 */
export function attachBuildToolHoverPreview(button, toolId) {
  const previewUrl = resolveToolPreviewUrl(toolId);
  if (!previewUrl && harvestMonthOf(toolId) === null) return;

  const show = () => {
    showBuildToolHoverPreview(toolId, previewUrl);
  };

  button.addEventListener('pointerenter', (event) => {
    if (event.pointerType === 'touch') return;
    show();
  });

  button.addEventListener('pointerleave', () => {
    hideBuildToolHoverPreview();
  });

  button.addEventListener('focus', show);

  button.addEventListener('blur', () => {
    hideBuildToolHoverPreview();
  });

  button.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'touch') {
      show();
      return;
    }
    hideBuildToolHoverPreview();
  });

  button.addEventListener('pointerup', (event) => {
    if (event.pointerType === 'touch') {
      hideBuildToolHoverPreview();
    }
  });

  button.addEventListener('pointercancel', (event) => {
    if (event.pointerType === 'touch') {
      hideBuildToolHoverPreview();
    }
  });
}
