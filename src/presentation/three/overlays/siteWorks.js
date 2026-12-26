import * as THREE from 'three';
import '../../dom/styles/site-progress.css';
import { sitePercent, unusedGoods } from '../../../contexts/construction/application/queries/ReadConstructionSite.js';
import { KENNEY_GLB_PLATFORM_HEIGHT, loadKenneyGlbTemplate } from '../adapters/kenney-glb/kenneyGlbBuildingAdapter.js';
import { PILE_BASE, siteGoodLook } from '../assets/siteGoodsAssets.js';

/** How high over the ground the label of a site floats, in tiles. */
const LABEL_HEIGHT = 0.9;
const GROUND_LIFT = 0.1;

/** Where each unit of a pile lies: rows shorter and shorter, one on the other. @param {number} units @param {{ step: number, rise: number }} pile */
function pilePlaces(units, { step, rise }) {
  const places = [];
  for (let row = 0; row < PILE_BASE; row += 1) {
    const length = PILE_BASE - row;
    for (let at = 0; at < length && places.length < units; at += 1) places.push({ x: (at - (length - 1) / 2) * step, y: row * rise });
  }
  return places;
}

/**
 * What is seen of the construction sites: the goods lying there, one model a unit, fewer as they are built with, and how far the work is, in percent over the ground.
 * Pure display. The game counts the work once a day: the figure goes from the last one to the new one during the day that follows, and never past it.
 *
 * @param {{ scene: THREE.Scene, host: HTMLElement, getGroundElevation: (x: number, y: number) => number }} deps `host`: the element the canvas fills
 */
export function createSiteWorks({ scene, host, getGroundElevation }) {
  /** @type {Map<string, { label: HTMLElement, place: THREE.Vector3, shown: number, target: number, perSecond: number, written: number | null }>} */
  const labels = new Map();
  let piles = new THREE.Group();
  let latest = 0;
  const point = new THREE.Vector3();

  function clear() {
    latest += 1;
    piles.removeFromParent();
    for (const { label } of labels.values()) label.remove();
    labels.clear();
  }

  function followProgress(sites, daySeconds) {
    for (const [id, { label }] of [...labels]) {
      if (sites.some((site) => site.id === id)) continue;
      label.remove();
      labels.delete(id);
    }
    for (const site of sites) {
      const target = sitePercent(site);
      let entry = labels.get(site.id);
      if (!entry) {
        const label = document.createElement('span');
        label.className = 'site-progress';
        // The site's own sheet says it to a screen reader
        label.setAttribute('aria-hidden', 'true');
        host.append(label);
        const [x, y] = [site.x + (site.width - 1) / 2, site.y + (site.height - 1) / 2];
        entry = { label, place: new THREE.Vector3(x, KENNEY_GLB_PLATFORM_HEIGHT + getGroundElevation(site.x, site.y) + LABEL_HEIGHT, y), shown: target, target, perSecond: 0, written: null };
        labels.set(site.id, entry);
      }
      entry.label.classList.toggle('is-waiting', site.waiting !== null);
      if (target !== entry.target) Object.assign(entry, { target, perSecond: Math.abs(target - entry.shown) / daySeconds });
    }
  }

  async function pileGoods(sites) {
    latest += 1;
    const drawn = latest;
    const heaps = sites.flatMap((site) => Object.entries(unusedGoods(site)).map(([good, units]) => ({ site, units, look: siteGoodLook(good) })));
    const templates = await Promise.all(heaps.map(({ look }) => loadKenneyGlbTemplate(look.glb, true)));
    // The sites changed while the models came
    if (drawn !== latest) return;
    const next = new THREE.Group();
    heaps.forEach(({ site, units, look: { pile } }, at) => {
      for (const { x, y } of pilePlaces(units, pile)) {
        const unit = templates[at].clone(true);
        unit.scale.setScalar(pile.scale);
        unit.position.set(
          site.x - 0.5 + site.width * pile.across + x,
          KENNEY_GLB_PLATFORM_HEIGHT + GROUND_LIFT + getGroundElevation(site.x, site.y) + y,
          site.y - 0.5 + site.height * pile.down,
        );
        next.add(unit);
      }
    });
    // Never picked: a click on a pile is a click on its site
    next.traverse((object) => { object.raycast = () => {}; });
    piles.removeFromParent();
    piles = next;
    scene.add(piles);
  }

  /**
   * @param {ReadonlyArray<import('../../../contexts/construction/domain/policies/SiteWorkPolicy.js').ConstructionSite>} sites
   * @param {{ daySeconds: number }} pace how long a day of the game lasts now
   */
  async function show(sites, { daySeconds }) {
    if (!(daySeconds > 0)) throw new Error(`[site works] a day lasts some seconds, got ${daySeconds}`);
    followProgress(sites, daySeconds);
    await pileGoods(sites);
  }

  /** @param {number} seconds of the game since the last frame (0 while it is paused) @param {THREE.Camera} camera */
  function update(seconds, camera) {
    if (labels.size === 0) return;
    const { clientWidth, clientHeight } = host;
    for (const entry of labels.values()) {
      const left = entry.target - entry.shown;
      entry.shown += Math.sign(left) * Math.min(Math.abs(left), entry.perSecond * seconds);
      const percent = Math.floor(entry.shown);
      if (percent !== entry.written) {
        entry.label.textContent = `${percent} %`;
        entry.label.style.setProperty('--done', `${percent}%`);
        entry.written = percent;
      }
      point.copy(entry.place).project(camera);
      const seen = Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1 && point.z < 1;
      entry.label.hidden = !seen;
      if (seen) entry.label.style.transform = `translate(${((point.x + 1) / 2) * clientWidth}px, ${((1 - point.y) / 2) * clientHeight}px) translate(-50%, -100%)`;
    }
  }

  return { show, update, clear };
}
