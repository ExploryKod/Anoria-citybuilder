import * as THREE from "three";

const loader = new THREE.TextureLoader();

/** One promise per texture file: resolved when its image is decoded, rejected when the file cannot be read. */
const pendingTextures = [];

export function loadTextures(path, flipY = false) {
    let resolveLoaded;
    let rejectLoaded;
    pendingTextures.push(new Promise((resolve, reject) => {
        resolveLoaded = resolve;
        rejectLoaded = reject;
    }));
    const texture = loader.load(
        path,
        () => resolveLoaded(),
        undefined,
        (error) => rejectLoaded(new Error(`[texture] ${path} could not be loaded`, { cause: error }))
    );
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(1,1);
    texture.flipY = flipY;
    return texture;
}

/** The side of the canvas an icon of `public/icons` is drawn on, in pixels: those files are 24 px wide, too few for a sprite seen close. */
const ICON_TEXTURE_SIZE = 128;

/** A line icon of `public/icons` as a texture, drawn sharp from its vector file (which is left as it is). It needs a `backgroundColor`: its lines are black on nothing. */
function loadIconTexture(path) {
    const texture = new THREE.Texture();
    texture.flipY = true;
    pendingTextures.push(new Promise((resolve, reject) => {
        new THREE.ImageLoader().load(
            path,
            (image) => {
                const canvas = document.createElement('canvas');
                canvas.width = ICON_TEXTURE_SIZE;
                canvas.height = ICON_TEXTURE_SIZE;
                canvas.getContext('2d').drawImage(image, 0, 0, ICON_TEXTURE_SIZE, ICON_TEXTURE_SIZE);
                texture.image = canvas;
                texture.needsUpdate = true;
                resolve();
            },
            undefined,
            (error) => reject(new Error(`[texture] ${path} could not be loaded`, { cause: error }))
        );
    }));
    return texture;
}

export const textures = Object.freeze({
    'roads': loadTextures(`/resources/textures/grounds/ground_cobblestone5.png`),
    'grass': loadTextures(`/resources/textures/grounds/grass_rough2.png`),
    'decal': loadTextures(`/resources/textures/skies/plain_sky.jpg`),
    'no-roads': loadTextures(`/resources/textures/status/no-road.png`),
    'no-power': loadTextures(`/resources/textures/status/no-road.png`),
    'base' : loadTextures(`/resources/textures/maps/base.png`),
    'specular' : loadTextures(`/resources/textures/maps/specular.png`),
    'grid': loadTextures(`/resources/textures/maps/grid.png`),
    // A farm left fallow for the season
    'fallow': loadTextures(`/resources/textures/status/fallow.png`, true),
    // Farm season sprites
    'grow-food': loadTextures(`/resources/textures/status/grow_food.png`, true),
    'harvest': loadTextures(`/resources/textures/status/harvest.png`, true),
    'sell-food': loadTextures(`/resources/textures/status/sell_food.png`, true),
    // Market buying sprite
    'isBuying': loadTextures(`/resources/textures/status/isBuying.png`, true),
    // Windmill collecting sprite (reuse isBuying icon)
    'isCollecting': loadTextures(`/resources/textures/status/isBuying.png`, true),
    // A hub that has reached its ceiling
    'hub-full': loadTextures(`/resources/textures/status/hub-full.svg`, true),
    // A sale window closed with goods unsold (no room in the hub, none in range…)
    'failed-sell': loadTextures(`/resources/textures/status/failed-sell.svg`, true),
    // A recipe is stuck waiting for an input it could not get (a raw-material shortage on its own business)
    'input-shortage': loadTextures(`/resources/textures/status/input-shortage.svg`, true),
    // No worker sprite (black) - shown when building has no employees
    'no-work': loadTextures(`/resources/textures/status/no-work.png`, true),
    // No natural resource left in range of a raw-material producer (see the catalog's `source` fact)
    'no-resource': loadTextures(`/resources/textures/status/no-resource.svg`, true),
    // A building worn out by missing upkeep, a few months before it may collapse (see src/shared/solidity/)
    'collapse-risk': loadTextures(`/resources/textures/status/collapse-risk.svg`, true),
    // A company whose unpaid debts lead to its liquidation (LiquidateInsolventCompanies.js)
    'unpaid-debts': loadIconTexture('/icons/lock.svg'),
    // The founders go hungry (HouseMealPolicy.js)
    'founders-hungry': loadIconTexture('/icons/triangle-exclamation-point.svg'),
    // A house nobody lives in (Kenney, Board Game Icons)
    'empty-house': loadIconTexture(encodeURI('/icons/kenney_board-game-icons/PNG/Double (128px)/character_remove.png')),
    // A house that mourns one of its people (MourningPolicy.js)
    'mourning': loadIconTexture('/resources/textures/status/tombstone-blank.svg')
})

/** Resolves once every texture of the game has loaded: the scene must not show before its sprites exist. */
export function whenTexturesLoaded() {
    return Promise.all(pendingTextures);
}

// Economy catalog (buildingPlacementCatalog, type lists) → src/shared/building-catalog/
