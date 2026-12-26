import { ROAD_RUNTIME_MARKER, isRoadRuntimeMarker, isRoadType } from '../../shared/building-catalog/roadQueries.js';
import { getResourceStockShape, getAllCategoriesForRole, getResourceRoles, isWorkplaceType, requiresRoad } from '../../shared/building-catalog/resourceRoleQueries.js';
import { getBuildingDefinition } from '../../shared/building-catalog/buildingCatalog.js';
import * as THREE from 'three';
import { WebGPURenderer } from 'three/webgpu';
import { isWebGpuEnabled, setWebGpuEnabled } from '../../config/renderBackend.js';
import {createCamera} from './camera.js';
import { createPerfHud } from './PerfHud.js';
import { logRenderLoad } from './renderLoadBreakdown.js';
import { adoptHudFabDockChildren } from '../dom/shell/hudFabDock.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { AnimationMixer } from 'three';
import {applyHoverColor, resetHoveredObject, resetObjectColor} from './meshs/meshUtils.js';
import { instanceIdFromHouseRow } from '../../shared/building-identity/index.js';
import { workPercentOf } from '../../shared/population/HouseMealPolicy.js';
import { houseIsOutsideHealth } from '../../shared/population/workforceQueries.js';
import { emptyHouseMeaning, mourningMeaning } from '../dom/info/presenters/formats/houseMovesFormat.js';
import { solidityOf, solidityStatusOf } from '../../shared/solidity/SolidityPolicy.js';
import { resolveIconAppearance, STATUS_ICON_DEFAULTS } from './meshs/statusIconAnchors.js';
import { textures, whenTexturesLoaded } from './meshs/data.js'
import {
    bulldozeSelected,
    delayBox,
    displayDelayUI,
    gameWindow,
} from '../dom/shell/nodes.js';
import {
    buildingPlacementCatalog,
    buildingsObjects,
} from '../../shared/building-catalog/index.js';
import { houses } from './assets/buildingCategories.js';
import { applyRoleStatusSprites } from './meshs/roleStatusSprites.js';
import { setupRoadAccessIcons } from '../../contexts/parcels/infrastructure/presentation/roadAccessIcons.js';
import { LightingManager } from './managers/LightingManager.js';
import { BackdropManager } from './managers/BackdropManager.js';
import { PerformanceManager } from './managers/PerformanceManager.js';
import { DecorativeVillageManager } from './managers/DecorativeVillageManager.js';
import { listUnlockedNeighborHamletIds } from '../../core/persistence/hamlet/hamletAccess.js';
import gameUIDefault from '../dom/shell/GameUI.js';
import { syncPopRailHud } from '../../composition/syncSessionHud.js';
import { CitizenManager } from './managers/CitizenManager.js';
import { CitizenPathfinding } from './managers/CitizenPathfinding.js';
import { createWalkerEventController } from './walkers/WalkerEventController.js';
import { createWildlifeController } from './walkers/WildlifeController.js';
import { LIVESTOCK } from './assets/walkerAssets.js';
import { resolveFootprint } from '../../shared/asset-footprint/resolveFootprint.js';
import { awayFrom } from '../../shared/population/ExpeditionPolicy.js';
import { createTaskPeopleController } from './walkers/TaskPeopleController.js';
import { createCampResidentsController } from './walkers/CampResidentsController.js';
import { getSharedEventBus } from '../../composition/sharedEventBus.js';
import { TileGridOverlay } from './managers/TileGridOverlay.js';
import {
  MapOverlayVisibility,
  spriteNamesOfFilter,
} from './managers/MapOverlayVisibility.js';
import { cleanupOrphanedBuildings } from './sync/cleanupOrphanedBuildings.js';
import { registerAppService } from '../../composition/appServices.js';
import {
  getSessionService,
  getSessionGameUI,
  getSessionGameTime,
} from '../../composition/sessionRuntime.js';
import { createPlacementGhostController } from './placement/placementGhost.js';
import { createReachOverlay } from './overlays/reachOverlay.js';
import { createRoadPaintPreview } from './overlays/roadPaintPreview.js';
import { createSiteWorks } from './overlays/siteWorks.js';
import { loadKenneyGlbTemplate } from './adapters/kenney-glb/kenneyGlbBuildingAdapter.js';
import { pickTileFromRaycast } from './scene-board/tileRaycast.js';
import { pickEditorTileOnGroundPlane } from './scene-board/editorTileGroundPick.js';
import loaderManager from '../dom/shell/LoaderManager.js';
import { showWarningToast, showInfoToast } from '../dom/shell/ToastNotifier.js';
import { noticeModal } from '../dom/shell/ConfirmModal.js';
import { ASSET_CATALOG, resolveAndCreateBuildingMesh, resolveVisualBuildingId } from './meshs/resolveBuildingMesh.js';
import { scenePresentation } from './presentationConfig.js';
import { createSceneFog } from '../../shared/terrain-catalog/terrainAtmosphere.js';
import { isEditorMode } from '../../composition/sessionShell.js';
import { isCustomMapLayoutActive } from '../../shared/gameplay/customMapLayout.js';
import { resolveKenneyGltfPresentationMode } from './adapters/kenney-nature/kenneyGltfPresentation.js';
import { getTerrainZoneCounts, resolveTerrainZoneIndex } from '../../shared/terrain-catalog/terrainZoneLayout.js';
import { spawnIslandShore } from './scene-board/terrain/spawnIslandShore.js';
import {
  restoreGrassMaterialOnTerrainTile,
} from './scene-board/terrain/terrainSceneTileOps.js';
import { createKenneyNatureSceneTile } from './scene-board/nature/createKenneyNatureSceneTile.js';
import { createKenneyTerrainSceneTile } from './scene-board/terrain/createKenneyTerrainSceneTile.js';
import { attachSceneTilePort } from './scene-board/SceneTilePort.js';
import {
  addEditorStackObject,
  getEditorStackObjects,
  getEditorStackObjectsAt,
  removeEditorStackObjectById,
  removeEditorStackObjectsAtTile,
  removeTopEditorStackObjectAt,
  resetEditorNatureLayout,
} from './editor/editorNatureLayout.js';
import {
  resolveEditorPlacementTarget,
  resolveEditorStackPlacement,
  resolveEditorGhostPlacementPreview as computeEditorGhostPlacementPreview,
} from '../../shared/editor-catalog/editorStackPlacement.js';
import { applyKenneyVerticalEdgeMountToObject } from '../../shared/editor-catalog/editorVerticalFaceMount.js';
import { propRecordSpec } from '../../shared/editor-catalog/naturePropCatalog.js';
import { getGroundElevation, getGroundSurface } from '../../shared/editor-catalog/kenneyPlacementProfile.js';
import { applyGroundShear } from './placement/groundShear.js';
import { plotFencePieces } from '../../shared/land-catalog/plotLayout.js';
import { WORLD_PLATFORM_Y } from '../../shared/terrain-catalog/terrainWorldContract.js';
import { EDITOR_SEA_TERRAIN_ID, isEditorSeaTerrain } from '../../shared/terrain-catalog/editorSeaTerrain.js';
import { crewFactsOf } from '../../shared/building-catalog/siteCrewQueries.js';
import { HamletResourceRegistry } from './hamlet/HamletResourceRegistry.js';
import { tickPerfEnabled } from '../../core/diagnostics/tickPerf.js';

/** Terminaux tactiles / petits écrans — GPU plus souvent limité (mémoire, contexte WebGL). */
function isMobileDevice() {
    const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    const smallViewport = window.matchMedia?.('(max-width: 1024px)').matches ?? false;
    const mobileUA = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
    return coarsePointer || smallViewport || mobileUA;
}

/**
 * @param {*} _gameStore
 * @param {object} assetManager
 * @param {object} deps
 * @param {object} deps.parcels
 * @param {object} deps.supply
 * @param {object} deps.housing
 * @param {object} deps.construction
 * @param {object} deps.employment
 * @param {() => void} [deps.resetProcessTurnBudget]
 * @param {() => Promise<Map<string, number>>} deps.listLiquidationThreats the companies in debt that will be liquidated, with the months left (see accounting.listLiquidationThreats)
 * @param {object} [deps.gameUI]
 * @param {{ getActivePopups?: () => unknown[] } | null} [deps.popupManager]
 */
export function createScene(_gameStore, assetManager, deps) {
    const {
      parcels,
      supply,
      housing,
      construction,
      employment,
      resetProcessTurnBudget = () => {},
      listLiquidationThreats,
      gameUI = getSessionGameUI() ?? gameUIDefault,
      popupManager = null,
    } = deps;

    const findBuildingAtTile = (params) => construction.findBuildingAtTile(params);
    const getBuildingById = (id) => construction.getBuildingById(id);
    const getBuildingField = (id, key) => construction.getBuildingField(id, key);
    const listAllBuildingRows = () => construction.listAllBuildingRows();

    const scene = new THREE.Scene();
    // Everything the current hamlet's scene creates is tracked here, so changing hamlet frees it.
    const hamletRegistry = new HamletResourceRegistry({
        scene,
        sharedResources: () => assetManager.getSharedResources(),
    });
    try {
        scene.fog = usesEditorLikePresentation() ? null : createSceneFog({ editor: false });
    } catch (_) {}

    const placementGhost = createPlacementGhostController({ scene, assetManager });
    // For what lies on the ground (the previews, the walkers): outside the city there is no relief, a tile drawn there lies flat
    const groundElevationAt = (x, y) => (currentCity?.tiles?.[x]?.[y] ? resolveGroundElevation(x, y, 1, 1) : 0);
    const groundPoseAt = (x, y) => ({ elevation: groundElevationAt(x, y), slope: resolveGroundSlope(x, y) });
    const reachOverlay = createReachOverlay({ scene, getGroundPose: groundPoseAt });
    const roadPaintPreview = createRoadPaintPreview({ scene, getGroundPose: groundPoseAt });
    // The land of the plots a company has bought, in dark green: it stands out from the plots still for sale (the fences alone)
    const OWNED_PLOT_COLOR = 0x1b5e20;
    const ownedPlotTint = createRoadPaintPreview({ scene, getGroundPose: groundPoseAt, validColor: OWNED_PLOT_COLOR });
    // The ground of the construction sites: ochre where the builders are at work, amber (the tint's `area`) where the work waits for something
    const SITE_COLOR = 0xc77d3b;
    const siteTint = createRoadPaintPreview({ scene, getGroundPose: groundPoseAt, validColor: SITE_COLOR });
    const siteWorks = createSiteWorks({ scene, host: gameWindow, getGroundElevation: groundElevationAt });
    // The roads laid and paid whose surroundings (icons, access) are still being brought up to date: amber, until the sweep that covers them is done
    const ROAD_PENDING_COLOR = 0xf0b429;
    const roadPendingTint = createRoadPaintPreview({ scene, getGroundPose: groundPoseAt, validColor: ROAD_PENDING_COLOR });

    // Initialize managers
    const lightingManager = new LightingManager(scene);
    const backdropManager = new BackdropManager(scene);
    const citizenManager = new CitizenManager(scene, assetManager);
    const tileGridOverlay = new TileGridOverlay();
    const mapOverlayVisibility = new MapOverlayVisibility();
    const syncRoadAccess = setupRoadAccessIcons(parcels, { assetManager, textures });

    /**
     * Whether a map filter is on: a status sprite it governs is shown only then (the caller says whether the sprite has anything to say).
     * @param {string} filterId one of MAP_FILTERS
     * @returns {boolean}
     */
    function mapFilterOn(filterId) {
      return mapOverlayVisibility.isOn(filterId);
    }

    /** Immediately hide the sprites a filter governs (it was switched off) without waiting for scene.update. */
    function hideFilteredSpritesNow(filterId) {
      if (!buildings) return;
      const names = new Set(spriteNamesOfFilter(filterId));
      for (let x = 0; x < buildings.length; x++) {
        const row = buildings[x];
        if (!row) continue;
        for (let y = 0; y < row.length; y++) {
          const mesh = row[y];
          if (!mesh?.children) continue;
          for (const child of mesh.children) {
            if (child?.type === 'Sprite' && names.has(child.name)) {
              child.visible = false;
            }
          }
        }
      }
    }

    backdropManager.applyAtmosphere();
    
    // Initialize citizen manager
    citizenManager.initialize();
    
    // PerformanceManager and CitizenPathfinding will be created in initialize() after zoneGroups/buildings/terrain are set up
    let performanceManager = null;
    let citizenPathfinding = null;
    let walkerEventController = null;
    /** The founders standing by their camp. */
    let campResidentsController = null;
    /** The animals of the map, fewer as they are hunted or fished. */
    let wildlifeController = null;
    /** The founders who gather and the builders on their sites. */
    let taskPeopleController = null;

    const camera = createCamera(gameWindow);
    const runningOnMobile = isMobileDevice();
    // WebGPURenderer bascule automatiquement sur un backend WebGL2 si le
    // navigateur n'expose pas `navigator.gpu` (Safari en retard, contexte
    // restreint, etc.) — pas de détection manuelle à faire ici.
    const renderer = new WebGPURenderer({
        // Sur mobile, on désactive l'antialiasing (coûteux en mémoire GPU) et on
        // évite que le navigateur refuse purement et simplement le contexte WebGL
        // sur un GPU jugé "faible" (failIfMajorPerformanceCaveat bloquerait sinon
        // la création du renderer sur pas mal de terminaux Android d'entrée de gamme).
        antialias: !runningOnMobile,
        // WebGL2 unless the player asked for WebGPU (Paramètres, tab Performance; config/renderBackend.js): WebGL2 is the backend the game was built and played on
        // (see the note below: WebGPU never started before 2026-11-11), and the first try of WebGPU lost its device at once (a Vulkan error of Chrome on Linux).
        forceWebGL: !isWebGpuEnabled(),
        // No `powerPreference` here: three hands it as it is to WebGPU's `requestAdapter`, which knows only 'low-power' and 'high-performance'. 'default' (a WebGL
        // value) made that call throw, and three then fell back to WebGL2 on every browser, saying "WebGPU is not available" whatever the browser could do.
        failIfMajorPerformanceCaveat: false,
        preserveDrawingBuffer: false,
    });
    // Le backend (WebGPU ou WebGL2 de secours) n'est prêt qu'après cette
    // promesse : tout rendu avant résolution serait silencieusement ignoré.
    let rendererReady = renderer.init();
    // The player asked for WebGPU and the browser could not give it: three fell back to WebGL2 on its own (it says so in the console only). The player is told,
    // once the loader is gone, with a notice that has nothing to decide; the setting is switched off so the next game does not try (and fail) again.
    rendererReady.then(() => {
        if (!isWebGpuEnabled() || renderer.backend?.isWebGPUBackend) return;
        setWebGpuEnabled(false);
        const showNotice = () => {
            if (loaderManager.isShowing()) {
                setTimeout(showNotice, 500);
                return;
            }
            void noticeModal({
                title: 'WebGPU indisponible',
                message: [
                    'Vous avez choisi **WebGPU** dans les paramètres, mais **votre navigateur ou votre carte graphique ne le prend pas en charge**.',
                    'Le jeu fonctionne avec **WebGL2**, comme d’habitude. Rien n’est perdu et vous n’avez rien à faire.',
                    'Le réglage a été désactivé : vous pourrez le réactiver dans Paramètres, onglet Performance.',
                ].join('\n\n'),
            });
        };
        showNotice();
    });
    // Dev only: lets the console read GPU memory (renderer.info) when checking a hamlet switch.
    if (import.meta.env.DEV) Object.assign(window, { __renderer: renderer, __threeScene: scene, __reachOverlay: reachOverlay, __roadPaintPreview: roadPaintPreview, __placementGhost: placementGhost });
    renderer.setSize(gameWindow.offsetWidth, gameWindow.offsetHeight);
    if (runningOnMobile) {
        // Cap le pixel ratio sur mobile pour limiter la pression mémoire GPU
        // (une des causes les plus fréquentes de perte de contexte WebGL).
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    }

    // Overlay perf : FPS + MS + MB, net, ~20% largeur, bas-droite
    // (stats.js en CSS scale était flou et ne montrait qu'un panneau)
    // A click on its graphs writes to the console what the draw calls are made of (renderLoadBreakdown.js; the scene and the renderer exist by the time it is clicked).
    const stats = createPerfHud({ widthRatio: 0.2, bottom: 96, right: 16, onDetail: () => logRenderLoad(scene, renderer) });
    document.body.appendChild(stats.dom);
    adoptHudFabDockChildren();
    
    // Add WebGL error handling
    const canvas = renderer.domElement;
    let webglContextLost = false;

    // Handle WebGL context lost — fréquent sur mobile (GPU/mémoire limités).
    // preventDefault() est indispensable : sans lui, le navigateur ne tente
    // jamais de restaurer le contexte et ne déclenche pas 'webglcontextrestored'.
    canvas.addEventListener('webglcontextlost', (event) => {
        event.preventDefault();
        webglContextLost = true;
        console.error('[WebGL] Context lost — ressources GPU insuffisantes (fréquent sur mobile).');

        // Le loader peut encore être visible au moment de la perte de contexte
        // (pendant scene.initialize) : on le masque pour éviter qu'il reste bloqué
        // indéfiniment, l'utilisateur reçoit le toast d'erreur à la place.
        loaderManager.hide(0);

        showWarningToast(
            "Le rendu 3D a rencontré un problème (ressources graphiques insuffisantes). Tentative de récupération automatique…",
            { timeout: 6000 }
        );
    });

    // Handle WebGL context restored — reconstruit la scène car toutes les
    // ressources GPU (textures, géométries) ont été perdues avec le contexte.
    canvas.addEventListener('webglcontextrestored', async () => {
        console.warn('[WebGL] Context restored, reconstruction de la scène…');
        webglContextLost = false;
        try {
            if (currentCity) {
                await initialize(currentCity);
                await update(currentCity, lastSceneUpdateTime);
            }
            showInfoToast('Affichage 3D restauré.', { timeout: 3000 });
        } catch (error) {
            console.error('[WebGL] Échec de la reconstruction après restauration du contexte:', error);
            showWarningToast(
                'Impossible de restaurer complètement l\'affichage. Merci de recharger la page.',
                { timeout: 8000 }
            );
        }
    });

    // Pendant, `onDeviceLost` couvre les deux backends (natif WebGPU et
    // fallback WebGL2) ; les listeners 'webglcontextlost/restored' ci-dessus
    // ne se déclenchent que sous le backend WebGL2.
    renderer.onDeviceLost = (info) => {
        if (webglContextLost) return;
        webglContextLost = true;
        console.error('[WebGPU] Device lost — ressources GPU insuffisantes.', info);
        loaderManager.hide(0);
        if (renderer.backend?.isWebGPUBackend) {
            // A lost WebGPU device does not come back, and the scene cannot change backend while it runs: the player's choice is switched off, and they are told
            // what to do. Left on, every reload would lose the device again.
            setWebGpuEnabled(false);
            showWarningToast(
                'Le moteur WebGPU a cessé de fonctionner sur cet appareil. Il a été désactivé dans les paramètres : rechargez la page pour reprendre avec WebGL2.',
                { timeout: 20000 }
            );
            return;
        }
        showWarningToast(
            "Le rendu 3D a rencontré un problème (ressources graphiques insuffisantes). Tentative de récupération automatique…",
            { timeout: 6000 }
        );
    };

    renderer.setClearColor(0x000000, 0);
    if (!runningOnMobile) {
        renderer.setPixelRatio(window.devicePixelRatio);
    }
    
    // Ensure canvas allows touch events on mobile
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.style.pointerEvents = 'auto';
    
    // ORIGINAL ANORIA RENDERER SHADOW SETUP (restored exactly)
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Rebuild the shadow map only when requested (placement / throttled), not every frame.
    // Per-frame autoUpdate is what made walking citizens flash the whole board.
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    scene.userData.requestShadowRefresh = () => {
        renderer.shadowMap.needsUpdate = true;
    };
    
    const controls = new OrbitControls(camera.camera, renderer.domElement);
    // Disable OrbitControls so custom camera controls handle input
    controls.enabled = false;
    controls.enableRotate = false;
    controls.enablePan = false;
    controls.enableZoom = false;
    
    // Update OrbitControls camera reference when camera mode toggles
    camera.setOnCameraChanged((newCamera) => {
        controls.object = newCamera;
        controls.update();
    });
    gameWindow.appendChild(renderer.domElement);
    
    // Helper function to check if info modal is open
    function isInfoModalOpen() {
        const infoOverlay = document.querySelector('.info-building-overlay');
        return infoOverlay && infoOverlay.classList.contains('active');
    }

    /**
     * Keys a focused control of the build bar owns (moving through the pills and the tools,
     * activating one). Everything else — R, S, +, -, Enter on the map… — still drives construction:
     * the bar being open does not freeze the world.
     */
    const BUILD_BAR_OWNED_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter', ' ', 'Home', 'End', 'Tab']);
    function isBuildBarKeyOwnedByBar(event) {
        return BUILD_BAR_OWNED_KEYS.has(event.key)
            && event.target instanceof Element
            && Boolean(event.target.closest('#mobile-build-bar'));
    }

    /**
     * True while a dialog / overlay owns the UI — no camera pan, placement nudge, or scene keys.
     * (EventBlocker lets keys through when focus is inside the modal so Tab/fields work;
     * this guard freezes the game world separately.)
     */
    function isGameWorldInputLocked() {
        if (isInfoModalOpen()) return true;
        if ((popupManager?.getActivePopups?.() || []).length > 0) return true;
        if (document.getElementById('parameters-panel')?.classList.contains('visible')) return true;
        if (document.getElementById('tutorial-panel')?.classList.contains('visible')) return true;
        if (document.getElementById('objectives-panel')?.classList.contains('visible')) return true;
        if (loaderManager.isShowing()) return true;
        return false;
    }

    function resetCameraDragState() {
        camera.onMouseUp({ button: 0 });
        camera.onMouseUp({ button: 1 });
        camera.onMouseUp({ button: 2 });
        isLeftPointerDown = false;
    }

    // Selections d'un objet
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();
    let selectedObject = undefined; // Object that is currently selected (clicked)
    let focusedObject = undefined; // Object currently under cursor (hover)
    /** @type {((focused: object | null) => void) | undefined} */
    let onPlacementHoverHandler = undefined;
    // Référence une fonction appelée si un objet est sélectionné
    let onObjectSelected = undefined;

    // Suppress scene input for a short time (e.g., just after closing a modal)
    let suppressInputUntilMs = 0;
    function suppressInput(ms = 200) {
        suppressInputUntilMs = performance.now() + ms;
        // Ensure any drag states are cleared
        camera.onMouseUp({ button: 0 });
        camera.onMouseUp({ button: 1 });
        camera.onMouseUp({ button: 2 });
    }

    // Touch tracking for tap vs drag detection
    let touchStartPos = null;
    let touchStartObject = null;
    let touchHasMoved = false;
    let cameraTouchInitialized = false; // Track if we've initialized camera for this touch
    // The finger on screen is dragging out a road / a row of houses or fields (the game decides, see `preferPlacementPaintDrag`): it anchors on touch start,
    // stretches while it moves, and on release the game keeps the plan to be confirmed instead of laying it at once.
    let touchPainting = false;
    // The tile in focus comes from the finger (touch) and not from the mouse: the frame loop must not replace it by what lies under the mouse, which a
    // touch screen never moves (the ghost would be wiped one frame after the finger put it down). Any real mouse move gives the focus back to the mouse.
    let focusDrivenByTouch = false;
    const TAP_THRESHOLD = 10; // pixels - movement below this is considered a tap

    function getPointerClientXY(event) {
        const mouse = (getSessionService('inputManager')?.mouse ?? null);
        if (mouse) {
            return { x: mouse.x, y: mouse.y };
        }
        return { x: event.clientX, y: event.clientY };
    }

    //  Variables de items
    let terrain = [];
    let buildings = [];
    /** @type {Map<string, import('three').Object3D>} */
    const editorStackMeshes = new Map();
    /** The fences around the plots for sale (not pieces of the editor's stack): they follow the plots the town hall holds. */
    const plotFenceMeshes = new Map();
    let currentCitySize = 16; // Store current city size for citizen pathfinding
    let currentCity = null; // Store current city object for citizen updates
    let lastSceneUpdateTime = 0;
    // Note: per-turn budget orchestration lives in ProcessTurnBudget (accounting BC) via scene.update
    // Note: Citizen-related variables and CitizenData class moved to CitizenManager
    
    // OPTIMIZATION: Create a separate group for interactive objects (buildings + terrain)
    // This allows raycasting to test only relevant objects instead of all scene children
    const interactiveGroup = new THREE.Group();
    interactiveGroup.name = 'interactive-objects';
    scene.add(interactiveGroup);
    
    // OPTIMIZATION: Zone groups for frustum culling
    // Group buildings/terrain by zones (4x4 tiles per zone) for efficient frustum culling
    const zoneGroups = [];
    const ZONE_SIZE = 4; // 4x4 tiles per zone
    let terrainZonePadding = 0;
    let zoneGroupsInitialized = false;
    let editorStackHydrationEnabled = false;

    function usesEditorLikePresentation() {
        return isEditorMode() || isCustomMapLayoutActive();
    }

    // Variables de gameplay
    let delay = 0;
    const decorativeVillageManager = new DecorativeVillageManager(scene, assetManager);

    async function syncNeighborHamletDeco(city) {
        const citySize = city?.size;
        if (typeof citySize !== 'number' || citySize <= 0) return;
        const unlockedHamletIds = await listUnlockedNeighborHamletIds();
        decorativeVillageManager.syncUnlockedNeighborHamlets(citySize, unlockedHamletIds);
    }

    async function initialize(city, options = {}) {
        await rendererReady;
        // The nature of the grid (trees, rocks...) is pieces of the map in the stack, in every mode: they are always put on the scene
        editorStackHydrationEnabled = true;

        // Free the previous hamlet's GPU resources first: scene.clear() only detaches them.
        hamletRegistry.disposeAll();
        // Shadow maps are GPU render targets; setUpLights only frees the ones still in the scene.
        scene.traverse((object) => {
            if (object.isLight) object.shadow?.dispose();
        });
        placementGhost.clear();
        reachOverlay.clear();
        roadPaintPreview.clear();
        ownedPlotTint.clear();
        siteTint.clear();
        siteWorks.clear();
        decorativeVillageManager.dispose();
        scene.clear();
        zoneGroups.length = 0;
        zoneGroupsInitialized = false;
        // Re-apply fog and flat background after clear
        try {
            scene.fog = usesEditorLikePresentation() ? null : createSceneFog({ editor: false });
        } catch (_) {}
        backdropManager.applyAtmosphere();
        terrain = [];
        buildings = [];
        editorStackMeshes.clear();
        plotFenceMeshes.clear();
        // A blank editor starts from an empty stack; one opened on a map keeps the pieces the map was just applied with
        if (isEditorMode() && options.hydrateEditorLayout !== true) {
            resetEditorNatureLayout();
        }
        
        // Store city object and size for citizen pathfinding and World platform scaling
        currentCity = city;
        const citySize = city && typeof city.size === 'number' ? city.size : 16;
        if (city && typeof city.size === 'number') {
            currentCitySize = city.size;
        }
        
        // Reset citizen state
        citizenManager.reset();
        citizenManager.setCitySize(citySize);
        
        // Reset budget processor tracking
        resetProcessTurnBudget();
        
        // Recreate interactive group after scene.clear()
        const existingGroup = scene.getObjectByName('interactive-objects');
        if (existingGroup) {
            scene.remove(existingGroup);
        }
        const newInteractiveGroup = new THREE.Group();
        newInteractiveGroup.name = 'interactive-objects';
        scene.add(newInteractiveGroup);
        // Update reference
        Object.defineProperty(scene, 'interactiveGroup', {
            value: newInteractiveGroup,
            writable: true,
            configurable: true
        });

        // Wait for all terrain to be created
        const interactiveGroupRef = scene.interactiveGroup || scene.getObjectByName('interactive-objects');
        
        // OPTIMIZATION: Initialize zone groups for frustum culling
        if (!zoneGroupsInitialized) {
            const organicPadding = scenePresentation.islandShoreOrganicPadding
                ?? scenePresentation.islandBeachBorderRingWidth
                ?? 4;
            terrainZonePadding = scenePresentation.islandBeachBorderEnabled
                ? Math.ceil((organicPadding + 1) / ZONE_SIZE)
                : 0;
            const { numZonesX, numZonesY } = getTerrainZoneCounts(
                city.size,
                ZONE_SIZE,
                terrainZonePadding
            );

            for (let zoneX = 0; zoneX < numZonesX; zoneX++) {
                for (let zoneY = 0; zoneY < numZonesY; zoneY++) {
                    const zoneGroup = new THREE.Group();
                    zoneGroup.name = `zone_${zoneX}_${zoneY}`;
                    zoneGroup.userData = {
                        zoneX,
                        zoneY,
                        minX: (zoneX - terrainZonePadding) * ZONE_SIZE,
                        minY: (zoneY - terrainZonePadding) * ZONE_SIZE,
                    };
                    scene.add(hamletRegistry.track(zoneGroup));
                    zoneGroups.push(zoneGroup);
                }
            }
            zoneGroupsInitialized = true;
        }
        
        // OPTIMIZATION: Create terrain synchronously but efficiently
        // Chunking with requestAnimationFrame added overhead, so we use direct creation
        // but optimize by batching DOM updates and deferring non-critical work
        
        // Create initial empty arrays for buildings
        for(let x = 0; x < city.size; x++) {
            buildings.push([...Array(city.size)]);
        }
        
        // Create terrain efficiently — editor starts empty (sea tiles, no base meshes).
        for(let x = 0; x < city.size; x++) {
            let column = [];
            for(let y = 0; y < city.size; y++) {
                const terrainId = city.tiles[x][y].terrainId;
                if (usesEditorLikePresentation() || isEditorSeaTerrain(terrainId)) {
                    column.push(null);
                    continue;
                }
                const mesh = assetManager.createAsset(terrainId, x, y);
                mesh.name = terrainId;
                hamletRegistry.track(mesh);
                
                // OPTIMIZATION: Add to zone group (zone groups are in scene)
                // This allows frustum culling to work properly
                const zoneIndex = resolveTerrainZoneIndex(
                    x,
                    y,
                    city.size,
                    ZONE_SIZE,
                    terrainZonePadding
                );
                
                // For roads, ensure they are properly positioned above World platform
                // and force matrix update to ensure visibility
                if (terrainId === ROAD_RUNTIME_MARKER && mesh.userData?.isRoad) {
                    mesh.updateMatrixWorld(true);
                }
                
                if (zoneGroups[zoneIndex]) {
                    zoneGroups[zoneIndex].add(mesh);
                } else {
                    // Fallback: add directly to scene if zone group doesn't exist
                    scene.add(mesh);
                }
                
                column.push(mesh);  
            }
            terrain.push(column);
        }
        
        // CRITICAL FIX: Set up lights ONCE after terrain is created, not in the loop
        // Previously this was called 16 times for a 16×16 city, creating 80 lights!
        lightingManager.setUpLights(city.size);
        scene.userData.requestShadowRefresh?.();

        backdropManager.syncGroundFill(citySize);

        if (scenePresentation.islandBeachBorderEnabled && !usesEditorLikePresentation()) {
            const organicPadding = scenePresentation.islandShoreOrganicPadding
                ?? scenePresentation.islandBeachBorderRingWidth
                ?? 4;
            const beach = spawnIslandShore({
                citySize,
                zoneSize: ZONE_SIZE,
                zonePadding: terrainZonePadding,
                zoneGroups,
                scene,
                padding: organicPadding,
                seed: scenePresentation.islandShoreSeed ?? 42,
            });
            if (beach.tileCount === 0) {
                console.warn('[Scene] Island beach border: no tiles spawned');
            }
        }

        // Visual tile grid (indication only — rebuilt after scene.clear())
        tileGridOverlay.rebuild(scene, city.size, isEditorMode());
        
        // HUD placeholders — GameUI owns DOM (Barre D)
        // Placeholders ("…", never 0), then the real figures straight away: the reset may run after a first sync has already filled them.
        const resetAndSyncPopRail = () => {
            gameUI.resetInitialHud?.();
            syncPopRailHud(gameUI);
        };
        if (typeof requestIdleCallback !== 'undefined') {
            requestIdleCallback(resetAndSyncPopRail, { timeout: 1000 });
        } else {
            setTimeout(resetAndSyncPopRail, 0);
        }
        
        await whenTexturesLoaded();

        await syncEditorStackFromLayout();
        
        // Set camera bounds based on city size (with small margins)
        if (camera.setBounds && city && typeof city.size === 'number') {
            const organicPadding = scenePresentation.islandShoreOrganicPadding
                ?? scenePresentation.islandBeachBorderRingWidth
                ?? 4;
            const beachMargin = scenePresentation.islandBeachBorderEnabled
                ? organicPadding + 1
                : 2;
            camera.setBounds({
                minX: -beachMargin,
                maxX: city.size + beachMargin - 1,
                minZ: -beachMargin,
                maxZ: city.size + beachMargin - 1,
            });
            
            // Center camera on the city (critical for proper raycasting coordinates)
            if (camera.centerOnCity) {
                camera.centerOnCity(city.size);
            }
        }

        // No extra backdrop — syncGroundFill covers the infinite ground aspect.

        await syncNeighborHamletDeco(city);
        
        // Initialize PerformanceManager after zoneGroups are set up
        performanceManager = new PerformanceManager(scene, camera, zoneGroups, buildings);
        
        // Initialize CitizenPathfinding after buildings and terrain are created
        citizenPathfinding = new CitizenPathfinding(buildings, terrain);

        // Event-driven walkers: spawns a character whenever a bounded
        // context publishes an event listed in WALKER_EVENT_CATALOG (e.g.
        // Supply's 'supply.resourceDeliveryRoute') through the shared event
        // bus. See src/presentation/three/walkers/WalkerEventController.js
        // and shared/gameplay/walkerEventCatalog.js.
        campResidentsController = createCampResidentsController({
            citizenManager,
            addToScene: (character) => scene.add(hamletRegistry.track(character)),
            getGroundElevation: groundElevationAt,
            openTilesAround: (params) => construction.openTilesAround(params),
        });
        taskPeopleController = createTaskPeopleController({
            citizenManager,
            addToScene: (character) => scene.add(hamletRegistry.track(character)),
            getGroundElevation: groundElevationAt,
            isWalkable: (params) => construction.isWalkable(params),
            loadModel: (glb) => loadKenneyGlbTemplate(glb, true),
        });
        wildlifeController = createWildlifeController({
            citizenManager,
            addToScene: (character) => scene.add(hamletRegistry.track(character)),
            getGroundElevation: groundElevationAt,
            openTilesAround: (params) => construction.openTilesAround(params),
        });
        walkerEventController = createWalkerEventController({
            scene,
            citizenManager,
            citizenPathfinding,
            buildings,
            city: currentCity,
            eventPublisher: getSharedEventBus(),
            getGroundElevation: groundElevationAt,
        });
    }

    /** The animals follow what is left of the wild food on the pieces of nature, and the livestock farms that stand. */
    async function syncWildlife(city) {
        if (!wildlifeController || isEditorMode()) return;
        const rows = await listAllBuildingRows();
        const pieces = rows.filter((row) => row.piece);
        await wildlifeController.sync(city, pieces.map((row) => ({ id: row.instanceId, x: row.x, y: row.y, stocks: row.stocks })));
        await wildlifeController.syncPens(rows.filter((row) => LIVESTOCK[row.type]).map((row) => {
            // The pens are square: a turned one covers the same tiles
            const { width, depth } = resolveFootprint(row.type);
            return { id: row.instanceId, type: row.type, x: row.x, y: row.y, width, height: depth };
        }));
    }

    /** The people seen: those at a task on the map, then those who stand by their camp, who follow the houses' residents and the free ground around them. */
    async function syncCampResidents(city) {
        if (!campResidentsController || isEditorMode()) return;
        const byHouse = new Map();
        for (const [key, house] of await housing.getResidentialHouseTileIndex()) {
            const [x, y] = key.split(',').map(Number);
            const known = byHouse.get(house.id);
            if (known) known.tiles.push({ x, y });
            else byHouse.set(house.id, { house, tiles: [{ x, y }] });
        }
        const houses = [...byHouse.values()].map(({ house, tiles }) => {
            const xs = tiles.map((tile) => tile.x);
            const ys = tiles.map((tile) => tile.y);
            const x = Math.min(...xs);
            const y = Math.min(...ys);
            return { id: house.id, type: house.type, level: house.level, pop: house.pop, x, y, width: Math.max(...xs) - x + 1, height: Math.max(...ys) - y + 1 };
        });
        // Who moved in or out: a month's departures are known after the day was drawn, so the day before counts too.
        const recent = (move) => move && move.turn >= lastSceneUpdateTime - 1;
        const movers = houses.flatMap((home) => {
            const { movedIn, movedOut, expedition } = byHouse.get(home.id).house;
            return [
                ...(recent(movedIn) ? [{ id: `in:${home.id}:${movedIn.turn}`, home, count: movedIn.count, arriving: true, explorer: false }] : []),
                ...(recent(movedOut) ? [{ id: `out:${home.id}:${movedOut.turn}`, home, count: movedOut.count, arriving: false, explorer: false }] : []),
                // An explorer is seen on the day he leaves, then on the eve of his return
                ...(expedition && expedition.left >= lastSceneUpdateTime - 1 ? [{ id: `explores:${home.id}:${expedition.left}`, home, count: 1, arriving: false, explorer: true }] : []),
                ...(expedition && expedition.back <= lastSceneUpdateTime + 1 ? [{ id: `returns:${home.id}:${expedition.back}`, home, count: 1, arriving: true, explorer: true }] : []),
            ];
        });
        await taskPeopleController.sync(city, await construction.listVisibleTasks({ houses }), movers);
        await campResidentsController.sync(city, houses.map((house) => ({ ...house, pop: Math.max(0, house.pop - awayFrom(byHouse.get(house.id).house) - taskPeopleController.countOut(house.id)) })));
    }

    /** @type {Promise<void>} */
    let updateQueue = Promise.resolve();

    async function update(city, time = 0, options = {}) {
        // Serialize updates — concurrent scene.update (placement + game loop) raced on Dexie writes
        const run = () => runUpdate(city, time, options);
        const queued = updateQueue.then(run, run);
        updateQueue = queued.then(
            () => undefined,
            () => undefined
        );
        return queued;
    }

    /**
     * @param {object} city
     * @param {number} [time]
     * @param {{ meshAt?: { x: number, y: number } }} [_options] `meshAt`: draw only the building just placed on that tile (see below), not the whole city
     */
    async function runUpdate(city, time = 0, _options = {}) {
        // A one-tile draw is not a day: it must not move the scene's clock
        if (!_options.meshAt) lastSceneUpdateTime = time;

        // Measurement only: the milliseconds each section of this update took, reported at its end (dev builds).
        const sectionMs = {};
        let sectionStartedAt = performance.now();
        const lap = (section) => {
            const now = performance.now();
            sectionMs[section] = now - sectionStartedAt;
            sectionStartedAt = now;
        };
        // What the tile loop spends in each call that awaits (measurement only): { name: { ms, calls } }.
        const tileCalls = {};
        const timed = async (name, call) => {
            const startedAt = performance.now();
            try {
                return await call();
            } finally {
                const spent = tileCalls[name] ?? (tileCalls[name] = { ms: 0, calls: 0 });
                spent.ms += performance.now() - startedAt;
                spent.calls += 1;
            }
        };

        /**
         * The residential house on a tile, from ONE read of the houses of the hamlet per update: asking the database tile by tile read the
         * whole table for every tile of every house, which is what made each update (and so each placement) take seconds.
         */
        let residentialTileIndex = null;
        async function residentialHouseAt(x, y) {
            residentialTileIndex ??= new Map([...await housing.getResidentialHouseTileIndex(), ...await employment.getSiteCompanyTileIndex()]);
            return residentialTileIndex.get(`${x},${y}`) ?? null;
        }

        /**
         * Housing ECS may rename persisted id/type (Blue→Red, etc.) while the mesh
         * still carries the old userData. Resolve by tile before existence checks.
         */
        const changesWithLevel = (buildingId) => houses.includes(buildingId) || crewFactsOf(buildingId) !== null;
        async function syncResidentialHouseMeshFromDb(x, y, meshBuildingId) {
            if (!meshBuildingId || !changesWithLevel(meshBuildingId)) {
                return { buildingId: meshBuildingId, instanceId: null, synced: false };
            }

            const tileHouse = await residentialHouseAt(x, y);
            if (!tileHouse || !buildings[x]?.[y]) {
                return {
                    buildingId: meshBuildingId,
                    instanceId: city.tiles[x]?.[y]?.instanceId ?? buildings[x]?.[y]?.userData?.instanceId ?? null,
                    synced: false,
                };
            }

            const nextType = tileHouse.type;
            const instanceId = tileHouse.id;
            // Tier-aware mesh id — same logical house type can render a
            // different (declaratively-mapped) mesh per level, see
            // resolveVisualBuildingId in resolveBuildingMesh.js. `nextType`
            // itself (the real house type persisted everywhere else — city
            // tiles, instance tracking) is never replaced by this.
            const nextVisualId = resolveVisualBuildingId(nextType, tileHouse.level);

            // city.tiles is placement SoT — do not rewrite a cleared (bulldozed) tile
            if (city.tiles[x]?.[y]?.buildingId) {
                city.tiles[x][y].buildingId = nextType;
                city.tiles[x][y].instanceId = instanceId;
            }

            const currentVisualId = buildings[x]?.[y]?.userData?.visualBuildingId ?? meshBuildingId;
            if (nextVisualId !== currentVisualId) {
                removeInteractiveObject(buildings[x][y]);
                // resolveAndCreateBuildingMesh is already fully source-agnostic — it
                // routes through buildingSourceAdapterRegistry by the catalog entry's
                // own `source` (the 'sceneTile' adapter itself delegates to
                // assetManager.createAsset internally). Never branch on source here.
                let nextMesh;
                try {
                    nextMesh = await resolveAndCreateBuildingMesh({
                        buildingId: nextType, level: tileHouse.level, x, y, rotationStep: city.tiles[x]?.[y]?.placementRotationStep ?? 0, assetManager,
                    });
                } catch (error) {
                    console.warn(`[scene] Failed to resolve mesh for "${nextVisualId}":`, error);
                }
                if (!nextMesh) {
                    return {
                        buildingId: meshBuildingId,
                        instanceId,
                        synced: false,
                    };
                }
                buildings[x][y] = nextMesh;
                liftToGround(nextMesh, x, y);
                // No manual centering here: resolveAndCreateBuildingMesh's contract
                // (buildingSourceAdapterRegistry.js) is to return a FULLY positioned
                // mesh, footprint centering included — the adapter owns that, not
                // this caller (see the fix note in
                // contexts/supply/docs/period-lock-catalog-refactor.md — this used to
                // double-center Kenney meshes, since KenneyCityKitMeshAdapter already
                // centers internally).
                scene.userData.requestShadowRefresh?.();
                const citySize = city.size || 16;
                const zoneIndex = resolveTerrainZoneIndex(
                    x,
                    y,
                    citySize,
                    ZONE_SIZE,
                    terrainZonePadding
                );
                hamletRegistry.track(nextMesh);
                if (zoneGroups[zoneIndex]) {
                    zoneGroups[zoneIndex].add(nextMesh);
                } else {
                    scene.add(nextMesh);
                }
            }

            if (buildings[x]?.[y]) {
                buildings[x][y].userData.instanceId = instanceId;
                buildings[x][y].userData.type = nextType;
                buildings[x][y].userData.id = nextType;
                buildings[x][y].userData.visualBuildingId = nextVisualId;
                buildings[x][y].userData.catalogId = nextType;
            }

            return { buildingId: nextType, instanceId, synced: true };
        }


        async function placeTileMeshIfNeeded(x, y, needsMeshPlacement, tileBuildingId) {
            if (!needsMeshPlacement || !tileBuildingId) {
                return;
            }
            const newBuildingId = tileBuildingId;

            const buildingData = buildingPlacementCatalog[newBuildingId];
            const gridSize = buildingData?.gridSize || 1;
            const placedInstanceId = city.tiles[x]?.[y]?.instanceId;

            // Origin = min (x,y) of this instance's footprint (not merely same building type).
            let isOriginTile = true;
            if (gridSize > 1) {
                if (placedInstanceId) {
                    if (
                        (x > 0 && city.tiles[x - 1]?.[y]?.instanceId === placedInstanceId) ||
                        (y > 0 && city.tiles[x]?.[y - 1]?.instanceId === placedInstanceId)
                    ) {
                        isOriginTile = false;
                    }
                } else if (
                    (x > 0 && city.tiles[x - 1]?.[y]?.buildingId === newBuildingId) ||
                    (y > 0 && city.tiles[x]?.[y - 1]?.buildingId === newBuildingId)
                ) {
                    isOriginTile = false;
                }
            }

            const placementRotationStep = city.tiles[x]?.[y]?.placementRotationStep ?? 0;

            if (isOriginTile) {
                const catalogEntry = ASSET_CATALOG[newBuildingId];
                if (!catalogEntry) {
                    throw new Error(`[buildingAssets] No catalog entry for "${newBuildingId}"`);
                }

                // One flow regardless of source — resolveAndCreateBuildingMesh already
                // routes through buildingSourceAdapterRegistry by the catalog entry's
                // own `source`; this function never needs to know Kenney from
                // sceneTile itself. (Previously split in two here, which is how the
                // instanceId/parcels-sync below went missing for every Kenney-sourced
                // building — nothing about them made it wrong, it was just never added
                // when the Kenney branch was split out.)
                // A building that changes with its level is drawn at its own from the start: a new dwelling is a tent, never a house first.
                const level = changesWithLevel(newBuildingId) ? (await residentialHouseAt(x, y))?.level : undefined;
                const mesh = await resolveAndCreateBuildingMesh({
                    buildingId: newBuildingId,
                    level,
                    x,
                    y,
                    rotationStep: placementRotationStep,
                    assetManager,
                });
                removeInteractiveObject(buildings[x][y]);
                buildings[x][y] = mesh;
                liftToGround(mesh, x, y);
                // No manual centering here — resolveAndCreateBuildingMesh's contract
                // is to return a fully positioned mesh, footprint centering included
                // (see buildingSourceAdapterRegistry.js and the sceneTile/Kenney
                // adapters). This used to double-center Kenney meshes and skip
                // centering for sceneTile's own multi-tile meshes entirely.
                scene.userData.requestShadowRefresh?.();
                const citySize = city.size || 16;
                const zoneIndex = resolveTerrainZoneIndex(
                    x,
                    y,
                    citySize,
                    ZONE_SIZE,
                    terrainZonePadding
                );
                const interactiveGroupRef =
                    scene.interactiveGroup || scene.getObjectByName('interactive-objects');
                hamletRegistry.track(mesh);
                if (zoneGroups[zoneIndex]) {
                    zoneGroups[zoneIndex].add(mesh);
                } else if (interactiveGroupRef) {
                    interactiveGroupRef.add(mesh);
                } else {
                    scene.add(mesh);
                }

                if (placedInstanceId) {
                    mesh.userData.instanceId = placedInstanceId;
                }

                if (placedInstanceId) {
                    try {
                        await parcels.syncPlacedBuilding({
                            instanceId: placedInstanceId,
                            x,
                            y,
                            type: newBuildingId,
                        });
                    } catch (err) {
                        console.warn('[Scene] Failed parcels place for', placedInstanceId, err);
                    }
                }
            }
        }

        // `meshAt`: a placement shows its building at once, the moment it is paid and written, instead of waiting for the sweep of every tile below
        // (which the game still runs after, and which finds this tile already drawn). Same queue as a full update, so no two touch the scene together.
        if (_options.meshAt) {
            const { x: meshX, y: meshY } = _options.meshAt;
            const tileBuildingId = city.tiles[meshX]?.[meshY]?.buildingId;
            const meshType = buildings[meshX]?.[meshY]?.userData?.catalogId;
            const drawnType = meshType && meshType !== 'grass' ? meshType : null;
            await placeTileMeshIfNeeded(meshX, meshY, Boolean(tileBuildingId && tileBuildingId !== drawnType), tileBuildingId);
            // Whoever stood on the tile steps aside
            await syncCampResidents(city);
            await syncWildlife(city);
            return;
        }

        // Population for HUD / citizens (gameplay persist + turn budget owned by game tick)
        const popSummary = await housing.getCityPopulationSummary();
        const totalPop = popSummary.totalPop;
        lap('population');

        // --- BOUCLE SUR LA VILLE ----
        // UUID on meshes so the grid scan the walkers use (zoneBordersBuildings) resolves each building
        for (let sx = 0; sx < city.size; sx++) {
            for (let sy = 0; sy < city.size; sy++) {
                const inst = city.tiles[sx]?.[sy]?.instanceId;
                if (!inst) continue;
                const mesh = buildings[sx]?.[sy];
                if (mesh?.userData) {
                    mesh.userData.instanceId = inst;
                }
            }
        }

        // Status icon defaults — shared with /placement.html, see meshs/statusIconAnchors.js
        const statutsIconsMeta = STATUS_ICON_DEFAULTS;
        const roleSpriteContext = {
            assetManager,
            textures,
            statusIcons: STATUS_ICON_DEFAULTS,
            resolveIconAppearance,
            mapFilterOn,
            supply,
            time,
        };

        // The buildings that exist, from ONE read of the table: asking for the building of each tile cost a read per tile at every update.
        const existingBuildingIds = new Set((await timed('listRows', () => listAllBuildingRows())).map((row) => row.instanceId));

        for(let x = 0; x < city.size; x++) {
            for(let y = 0; y < city.size; y++) {
                // Processing city tile
              // A mesh's logical identity (see resolveBuildingMesh.js), NOT its type / id: those are the visual
              // ones, and a mesh built from a shared kit wears the kit piece's.
              let currentBuildingId = buildings[x][y]?.userData?.catalogId;
              const tileBuildingId = city.tiles[x][y]?.buildingId;
              const tileInstanceId = city.tiles[x][y]?.instanceId;
              // Mesh may still be grass while city.tiles already holds the placed building
              if ((!currentBuildingId || currentBuildingId === 'grass') && tileBuildingId) {
                  currentBuildingId = tileBuildingId;
              }
              const meshBuildingType = buildings[x][y]?.userData?.catalogId;
              const effectiveMeshType =
                  meshBuildingType && meshBuildingType !== 'grass' ? meshBuildingType : null;
              const needsMeshPlacement = Boolean(
                  tileBuildingId && tileBuildingId !== effectiveMeshType
              );
              if (!currentBuildingId && terrain[x] && terrain[x][y] && (terrain[x][y].userData?.isRoad || terrain[x][y].name === ROAD_RUNTIME_MARKER)) {
                  // Only treat as road if it's also marked in city.tiles (was properly placed)
                  if (isRoadRuntimeMarker(tileBuildingId)) {
                      currentBuildingId = ROAD_RUNTIME_MARKER;
                      // Ensure road is in buildings array for neighbor detection
                      if (!buildings[x][y]) {
                          buildings[x][y] = terrain[x][y];
                      }
                  } else {
                      // Terrain has road material but city.tiles doesn't - restore to grass
                      const terrainNode = terrain[x][y];
                      const sharedMaterials = assetManager.getSharedTerrainMaterials();
                      if (sharedMaterials?.grass) {
                          restoreGrassMaterialOnTerrainTile(
                              terrainNode,
                              sharedMaterials.grass,
                              { x, y }
                          );
                      }
                  }
              }
              const currentBuilding = buildings[x][y];
              const newBuildingId = city.tiles[x][y]?.buildingId;
              const buildingInfo =  city.tiles[x][y];

              // Check bounds for neighbor processing (avoid accessing out-of-bounds neighbors)
              const isInCityLimits = x >= 0 && x < city.size && y >= 0 && y < city.size;
              // Check if building is on edge (need special handling for neighbors)
              const isOnEdge = x === 0 || x === city.size - 1 || y === 0 || y === city.size - 1;

              // Create/replace the mesh first (grass in terrain[] ≠ building in buildings[])
              await timed('placeMesh', () => placeTileMeshIfNeeded(x, y, needsMeshPlacement, tileBuildingId));

              if (tileInstanceId && buildings[x]?.[y]?.userData) {
                  buildings[x][y].userData.instanceId = tileInstanceId;
              }

              if((currentBuildingId || tileBuildingId) && isInCityLimits) {
                let currentInstanceId =
                    tileInstanceId
                    ?? buildings[x][y]?.userData?.instanceId
                    ?? null;

                // Only resolve/backfill instanceId when the tile still claims a building.
                // After bulldoze, city.tiles is cleared first — looking up Dexie would
                // briefly resurrect buildingId/instanceId and flash a mesh/sprite.
                if (!currentInstanceId && tileBuildingId) {
                    const atTile = await timed('findAtTile', () => findBuildingAtTile({ x, y }));
                    currentInstanceId = atTile?.instanceId ?? atTile?.id ?? null;
                    if (currentInstanceId && city.tiles[x]?.[y]) {
                        city.tiles[x][y].instanceId = currentInstanceId;
                    }
                }

                // Tile claims a building but instanceId not resolved yet — wait for next frame
                if (!currentInstanceId && tileBuildingId) {
                    continue;
                }

                // Bulldozed / ghost road: tile cleared but mesh or terrain material still present.
                // Must run even without instanceId (otherwise roads look uneraseable).
                {
                    const ghostMesh = buildings[x]?.[y];
                    const ghostType =
                        ghostMesh?.userData?.type
                        || ghostMesh?.userData?.id
                        || currentBuildingId;
                    const ghostIsRoad =
                        Boolean(ghostMesh?.userData?.isRoad)
                        || isRoadType(ghostType)
                        || (
                            !tileBuildingId
                            && terrain[x]?.[y]
                            && (terrain[x][y].userData?.isRoad || terrain[x][y].name === ROAD_RUNTIME_MARKER)
                        );
                    if (!tileBuildingId && ghostIsRoad) {
                        if (terrain[x] && terrain[x][y]) {
                            const sharedMaterials = assetManager.getSharedTerrainMaterials();
                            if (sharedMaterials?.grass) {
                                restoreGrassMaterialOnTerrainTile(
                                    terrain[x][y],
                                    sharedMaterials.grass,
                                    { x, y }
                                );
                            }
                        }
                        if (ghostMesh && ghostMesh !== terrain[x]?.[y]) {
                            removeInteractiveObject(ghostMesh);
                        }
                        buildings[x][y] = undefined;
                        continue;
                    }
                }

                if (!currentInstanceId) {
                    continue;
                }

                // Never sync residential FROM Dexie onto a cleared tile (bulldoze / orphan)
                if (
                    tileBuildingId &&
                    changesWithLevel(currentBuildingId)
                ) {
                    const residentialSync = await timed('syncHouseMesh', () => syncResidentialHouseMeshFromDb(
                        x,
                        y,
                        currentBuildingId
                    ));
                    currentBuildingId = residentialSync.buildingId;
                    if (residentialSync.instanceId) {
                        currentInstanceId = residentialSync.instanceId;
                    }
                }
                
                // Vérifier si le bâtiment existe encore dans la base de données
                // Si non, le supprimer de la scène (cas des événements aléatoires, etc.)
                // IMPORTANT: Ne pas supprimer si un nouveau bâtiment est en cours de création (newBuildingId existe)
                const meshTypeForRoad =
                    buildings[x][y]?.userData?.type
                    || buildings[x][y]?.userData?.id
                    || currentBuildingId;
                const isRoad =
                    Boolean(buildings[x][y]?.userData?.isRoad)
                    || isRoadType(meshTypeForRoad);
                const hasNewBuilding = needsMeshPlacement;
                
                // city.tiles is SoT for roads: clear terrain material + MacadamRoad mesh when tile empty
                // (bulldoze / failed payment). Previously only cleared buildings[] when it === terrain,
                // so MacadamRoad meshes were left behind and looked "uneraseable".
                if (isRoad) {
                    const tileBuilding = city.tiles[x][y]?.buildingId;
                    const tileHasRoad =
                        Boolean(tileBuilding)
                        && isRoadType(tileBuilding);
                    if (!tileHasRoad) {
                        if (terrain[x] && terrain[x][y]) {
                            const sharedMaterials = assetManager.getSharedTerrainMaterials();
                            if (sharedMaterials?.grass) {
                                restoreGrassMaterialOnTerrainTile(
                                    terrain[x][y],
                                    sharedMaterials.grass,
                                    { x, y }
                                );
                            }
                        }
                        const roadMesh = buildings[x][y];
                        if (roadMesh && roadMesh !== terrain[x]?.[y]) {
                            removeInteractiveObject(roadMesh);
                        }
                        buildings[x][y] = undefined;
                        continue;
                    }
                }
                
                // Ne vérifier la suppression que si aucun nouveau bâtiment n'est en cours de création
                if (!isRoad && !hasNewBuilding) {
                    let buildingExists = existingBuildingIds.has(currentInstanceId);
                    // Resurrect from Housing only when the tile still claims this building
                    if (
                        !buildingExists &&
                        tileBuildingId &&
                        houses.includes(currentBuildingId)
                    ) {
                        const tileHouse = await residentialHouseAt(x, y);
                        if (tileHouse) {
                            currentInstanceId = tileHouse.id;
                            currentBuildingId = tileHouse.type;
                            if (city.tiles[x]?.[y]) {
                                city.tiles[x][y].buildingId = tileHouse.type;
                                city.tiles[x][y].instanceId = tileHouse.id;
                            }
                            const meshType =
                                buildings[x][y]?.userData?.type ||
                                buildings[x][y]?.userData?.id;
                            if (tileHouse.type !== meshType) {
                                await syncResidentialHouseMeshFromDb(x, y, meshType);
                            }
                            buildingExists = await getBuildingById(currentInstanceId);
                        }
                    }
                    if (!buildingExists) {
                        const isTerrain = buildings[x][y] === terrain[x][y];
                        if (!isTerrain) {
                            removeInteractiveObject(buildings[x][y]);
                            buildings[x][y] = undefined;
                        }
                        if (city.tiles[x]?.[y]) {
                            city.tiles[x][y].buildingId = undefined;
                            city.tiles[x][y].instanceId = undefined;
                        }
                        continue;
                    }
                }
                
                // Defer sprites until the building mesh exists (grass in terrain[] is not a building mesh)
                if (!buildings[x][y]?.userData) {
                    continue;
                } else {



                // Processing building: ${currentBuildingId}
                const buildingData = {
                    city,
                    buildings,
                    x,
                    y,
                    currentBuildingId,
                    currentInstanceId,
                    terrain
                };

                if(!newBuildingId && currentBuildingId) {
                    if(bulldozeSelected.classList.contains('selected') && currentBuildingId) {
                        // Debug: Verify building exists at coordinates
                        if (!buildings[x] || !buildings[x][y]) {
                            console.warn('[scene.js] Building not found in buildings array at removal:', {
                                x, y,
                                currentBuildingId,
                                buildingsExists: !!buildings[x],
                                buildingAtXY: !!buildings[x]?.[y]
                            });
                        }
                        
                        // Handle geometry-based roads ('roads') and MacadamRoad meshes
                        if (isRoadType(currentBuildingId)) {
                            try {
                                await parcels.syncRemovedBuilding({ instanceId: currentInstanceId });
                            } catch (err) {
                                console.warn('[Scene] Failed parcels remove for road', currentInstanceId, err);
                            }
                            if (terrain[x] && terrain[x][y]) {
                                const sharedMaterials = assetManager.getSharedTerrainMaterials();
                                if (sharedMaterials?.grass) {
                                    restoreGrassMaterialOnTerrainTile(
                                        terrain[x][y],
                                        sharedMaterials.grass,
                                        { x, y }
                                    );
                                }
                            }
                            if (buildings[x][y] && buildings[x][y] !== terrain[x]?.[y]) {
                                removeInteractiveObject(buildings[x][y]);
                            }
                            buildings[x][y] = undefined;
                            if (city.tiles[x] && city.tiles[x][y]) {
                                city.tiles[x][y].buildingId = undefined;
                                city.tiles[x][y].instanceId = undefined;
                            }
                        } else {
                            try {
                                await parcels.syncRemovedBuilding({ instanceId: currentInstanceId });
                            } catch (err) {
                                console.warn('[Scene] Failed parcels remove for', currentInstanceId, err);
                            }
                            removeInteractiveObject(buildings[x][y]);
                            buildings[x][y] = undefined;
                        }
                    }
                }

                // Skip all further processing if building was just removed
                if(!buildings[x][y]) {
                    // Building was removed (bulldozed), skip the rest
                    continue;
                }

                // What the building IS for the catalog, stamped once on every mesh (see resolveBuildingMesh.js);
                // its `type` / `id` are the visual ones and can be a kit piece's.
                const catalogTypeId = buildings[x][y]?.userData?.catalogId;

                // What each building is doing, by the roles the catalog gives it (hub, distributor, producer).
                // Road / worker / resource statuses come first, from refreshEmploymentPresentation.
                if (buildings[x][y]) {
                    await timed('roleSprites', () => applyRoleStatusSprites(roleSpriteContext, {
                        mesh: buildings[x][y],
                        type: catalogTypeId,
                        instanceId: currentInstanceId,
                    }));
                }

                // A house's stocks are not copied onto its mesh: IndexedDB (the Supply BC) is their only source, and the one thing that read the copy (the
                // walkers' neighbourhood scan) only looks at roads. The copy cost one supply-view read per house at every sweep of the scene.
                // A house's hunger is not drawn on its mesh either: the player reads it (disette / pénurie) in its panel and messages.


                }

              }

            }

        }

        lap('tiles');

        // Sync residential road icons once every tile mesh is up to date (evolution may have run in ECS)
        for (let nx = 0; nx < city.size; nx++) {
            for (let ny = 0; ny < city.size; ny++) {
                const tileType = city.tiles[nx]?.[ny]?.buildingId;
                const instanceId = city.tiles[nx]?.[ny]?.instanceId;
                if (!instanceId || !tileType) continue;
                const isResidential = houses.includes(tileType);
                if (!isResidential) continue;
                const meshType = buildings[nx]?.[ny]?.userData?.type || buildings[nx]?.[ny]?.userData?.id;
                await syncResidentialHouseMeshFromDb(nx, ny, meshType || tileType);
                const mesh = buildings[nx]?.[ny];
                if (!mesh?.userData) continue;
                const residentialRoadIcon = resolveIconAppearance(mesh, 'road', statutsIconsMeta.road.position, statutsIconsMeta.road.scale);
                await syncRoadAccess({
                    instanceId,
                    mesh,
                    position: residentialRoadIcon.position,
                    scale: residentialRoadIcon.scale,
                });
            }
        }

        lap('houseRoadIcons');
        await syncCampResidents(city);
        lap('campResidents');

        // Cleanup: Remove orphaned house records from IndexedDB
        try {
            await cleanupOrphanedBuildings({
                city,
                buildings,
                listAllBuildingRows,
                syncRemovedBuilding: (params) => parcels.syncRemovedBuilding(params),
            });
        } catch (error) {
            console.warn('[Scene] Error during orphaned house cleanup:', error);
        }
        lap('cleanup');

        // A piece of nature stands while its record does: one used up (a tree a lumberjack took whole) leaves the grid with it
        if (!isEditorMode()) {
            const pieceRows = (await listAllBuildingRows()).filter((row) => row.piece);
            const rowAtTile = new Map(pieceRows.map((row) => [`${row.x},${row.y}`, row]));
            for (const piece of getEditorStackObjects().filter((obj) => propRecordSpec(obj.assetId) !== null)) {
                const row = rowAtTile.get(`${piece.x},${piece.y}`);
                // A tree planted on a plot changes with its record (plant, tree, high tree): the piece standing is the one the record says
                if (!row || (row.planted && row.piece.assetId !== piece.assetId)) removeEditorStackById(piece.id);
            }
            // ...and a planted record whose piece is not standing (just planted, or just grown) is drawn
            const standing = new Set(getEditorStackObjects().filter((obj) => propRecordSpec(obj.assetId) !== null).map((obj) => `${obj.x},${obj.y}`));
            for (const row of pieceRows.filter((candidate) => candidate.planted && !standing.has(`${candidate.x},${candidate.y}`))) {
                // Said loudly, not thrown: one tree that cannot be drawn must not stop the day of the whole city
                await standPieceOfRecord(row).catch((error) => console.error(`[Scene] the planted tree "${row.piece.assetId}" at (${row.x}, ${row.y}) could not be drawn:`, error));
            }
            lap('naturePieces');
            await syncWildlife(city);
            lap('wildlife');
        }
        if (tickPerfEnabled()) {
            const sections = Object.entries(sectionMs).map(([section, ms]) => `${section}=${ms.toFixed(1)}`).join(' ');
            const calls = Object.entries(tileCalls).map(([name, spent]) => `${name}=${spent.ms.toFixed(0)}ms/${spent.calls}`).join(' ');
            console.info(`[tick-perf] scene.update day=${time} ${sections} | tile calls: ${calls}`);
        }

        // Gestion de la barre des délais
        if(delayBox && displayDelayUI) {
            if(delay > 0 && delay < 80) {
                delayBox.style.opacity = 1
                displayDelayUI.textContent += '****'
            } else {
                delayBox.style.opacity = 0.5
                displayDelayUI.textContent += ''
            }
        }


        // Display results in UI — population read at start of update (ECS already applied)
        // Famished / deaths / pop rail — owned by syncPopRailHud (tick + refreshEmploymentPresentation)

        // Walkers are event-driven now (see walkerEventController above) —
        // no per-turn scan needed here.
    }

    /**
     * Refresh employment bar + no-work icons from Employment BC read model.
     * Sole source of truth for no-work sprites on workplaces.
     * Call after scene.update; redistribution runs in ECS before the second scene pass.
     * @param {object} city
     */
    async function refreshEmploymentPresentation(city) {
        await syncPopRailHud(gameUI);

        /** @type {string[]} */
        let understaffedBuildingIds = [];

        try {
            const summary = await employment.getCityEmploymentSummary();
            understaffedBuildingIds = summary.understaffedBuildingIds;
        } catch (error) {
            console.warn('[scene.js] Error calculating employment summary:', error);
        }

        const understaffed = new Set(understaffedBuildingIds);

        /** @type {Set<string>} */
        let noResourceBuildingIds = new Set();
        try {
            noResourceBuildingIds = new Set(await supply.listNoResourceBuildingIds());
        } catch (error) {
            console.warn('[scene.js] Error reading no-resource buildings:', error);
        }
        // The buildings worn out by missing upkeep (docs/gameplay/PLAN_COLLAPSE.md): their alert shows whether or not they are workplaces.
        const wornBuildingIds = new Set();
        const hungryFoundersIds = new Set();
        const emptyHouses = new Map();
        const mourningHouses = new Map();
        for (const row of await listAllBuildingRows()) {
            if (houseIsOutsideHealth(row.type) && workPercentOf(row.mealTable) < 100) hungryFoundersIds.add(instanceIdFromHouseRow(row));
            if (getBuildingDefinition(row.type)?.residentialGroup && row.pop === 0) emptyHouses.set(instanceIdFromHouseRow(row), emptyHouseMeaning(row));
            const mourning = row.lastDeaths ? mourningMeaning(row, getSessionGameTime()) : null;
            if (mourning) mourningHouses.set(instanceIdFromHouseRow(row), mourning);
            const solidity = solidityOf(row);
            if (solidity !== null && solidityStatusOf(solidity) !== 'sound') wornBuildingIds.add(instanceIdFromHouseRow(row));
        }
        const liquidationThreats = await listLiquidationThreats();
        const noWorkSpriteColor = 0xFF0000;
        const noWorkBackgroundColor = 0xFFE8E8;

        for (let x = 0; x < city.size; x++) {
            for (let y = 0; y < city.size; y++) {
                const mesh = buildings[x]?.[y];
                if (!mesh?.userData) continue;

                // What the building IS for the catalog (see the same note in scene.update).
                const currentBuildingId = mesh.userData.catalogId;
                if (!currentBuildingId) continue;

                const instanceId =
                    mesh.userData.instanceId
                    ?? city.tiles?.[x]?.[y]?.instanceId
                    ?? null;
                if (!instanceId) continue;

                // Assembled meshes (e.g. a planted field) react to having workers or not —
                // same rule as the no-work icon below: understaffed = no worker at all.
                mesh.userData.isUnderstaffed = understaffed.has(instanceId);
                mesh.userData.applyStaffing?.(!mesh.userData.isUnderstaffed);

                // The collapse alert outranks every other status (docs/gameplay/PLAN_COLLAPSE.md): a worn-out building shows it alone, and the activity sprites,
                // which only show on a staffed, connected building, are told it is not (roleStatusSprites.js).
                const collapseSprite = mesh.getObjectByName('collapse-risk');
                mesh.userData.collapseRisk = wornBuildingIds.has(instanceId);
                if (mesh.userData.collapseRisk) {
                    for (const name of ['no-road', 'no-work', 'no-resource', 'unpaid-debts', 'founders-hungry', 'empty-house', 'mourning']) assetManager.removeStatusSprite(mesh, name);
                    // The road icon is gone from the mesh: it is judged again once the building is out of danger.
                    syncRoadAccess.forget(instanceId);
                    if (collapseSprite) {
                        collapseSprite.visible = mapFilterOn('alerts');
                    } else {
                        const collapseIcon = resolveIconAppearance(
                            mesh, 'collapse-risk', STATUS_ICON_DEFAULTS['collapse-risk'].position, STATUS_ICON_DEFAULTS['collapse-risk'].scale
                        );
                        assetManager.setStatusSprite(mesh, textures['collapse-risk'], 'collapse-risk', collapseIcon.scale, collapseIcon.position, mapFilterOn('alerts'));
                    }
                    continue;
                }
                if (collapseSprite) assetManager.removeStatusSprite(mesh, 'collapse-risk');

                // A company in debt, before it is liquidated: the padlock, gone as soon as everything is paid. The months left are what the hover says.
                mesh.userData.liquidationInMonths = liquidationThreats.get(instanceId) ?? null;
                const debtsSprite = mesh.getObjectByName('unpaid-debts');
                if (mesh.userData.liquidationInMonths === null) {
                    if (debtsSprite) assetManager.removeStatusSprite(mesh, 'unpaid-debts');
                } else if (debtsSprite) {
                    debtsSprite.visible = mapFilterOn('alerts');
                    mesh.getObjectByName('unpaid-debts-bg').visible = debtsSprite.visible;
                } else {
                    const debtsMeta = STATUS_ICON_DEFAULTS['unpaid-debts'];
                    const debtsIcon = resolveIconAppearance(mesh, 'unpaid-debts', debtsMeta.position, debtsMeta.scale);
                    assetManager.setStatusSprite(
                        mesh, textures['unpaid-debts'], 'unpaid-debts', debtsIcon.scale, debtsIcon.position, mapFilterOn('alerts'), debtsMeta.spriteColor, debtsMeta.backgroundColor
                    );
                }

                const showAlert = (name, shown) => {
                    const sprite = mesh.getObjectByName(name);
                    if (!shown) {
                        if (sprite) assetManager.removeStatusSprite(mesh, name);
                    } else if (sprite) {
                        sprite.visible = mapFilterOn('alerts');
                        mesh.getObjectByName(`${name}-bg`).visible = sprite.visible;
                    } else {
                        const meta = STATUS_ICON_DEFAULTS[name];
                        const icon = resolveIconAppearance(mesh, name, meta.position, meta.scale);
                        assetManager.setStatusSprite(mesh, textures[name], name, icon.scale, icon.position, mapFilterOn('alerts'), meta.spriteColor, meta.backgroundColor);
                    }
                };
                // The founders' camp, while hunger weakens them.
                showAlert('founders-hungry', hungryFoundersIds.has(instanceId));
                // A house nobody lives in, or one that mourns, once a road reaches it (without one, the road icon says why nobody comes).
                mesh.userData.emptyMeaning = emptyHouses.get(instanceId) ?? null;
                mesh.userData.mourningMeaning = mourningHouses.get(instanceId) ?? null;
                showAlert('empty-house', emptyHouses.has(instanceId) && mesh.userData.hasRoadAccess !== false);
                showAlert('mourning', mourningHouses.has(instanceId) && mesh.userData.hasRoadAccess !== false);

                // Every workplace (a building the catalog gives staff to hire) follows the same status rules —
                // no type is named here, only what the catalog says the building is.
                const isWorkplace = isWorkplaceType(currentBuildingId);

                if (isWorkplace && requiresRoad(currentBuildingId)) {
                    const roadIcon = resolveIconAppearance(
                        mesh, 'road', STATUS_ICON_DEFAULTS.road.position, STATUS_ICON_DEFAULTS.road.scale
                    );
                    await syncRoadAccess({
                        instanceId,
                        mesh,
                        position: roadIcon.position,
                        scale: roadIcon.scale,
                    });
                }

                // Status layers are exclusive, in this order: no road → only no-road; no worker → only
                // no-work; only a road-connected, staffed building shows that it has no resource left in
                // range. The sprite is created once and only shown/hidden after, so it never flickers.
                const hasNoResource = noResourceBuildingIds.has(instanceId)
                    && mesh.userData.hasRoadAccess !== false
                    && !understaffed.has(instanceId);
                const noResourceSprite = mesh.getObjectByName('no-resource');
                if (hasNoResource) {
                    if (noResourceSprite) {
                        noResourceSprite.visible = mapFilterOn('alerts');
                    } else {
                        const noResourceIcon = resolveIconAppearance(
                            mesh, 'no-resource',
                            STATUS_ICON_DEFAULTS['no-resource'].position,
                            STATUS_ICON_DEFAULTS['no-resource'].scale
                        );
                        assetManager.setStatusSprite(
                            mesh,
                            textures['no-resource'],
                            'no-resource',
                            noResourceIcon.scale,
                            noResourceIcon.position,
                            mapFilterOn('alerts')
                        );
                    }
                } else if (noResourceSprite) {
                    assetManager.removeStatusSprite(mesh, 'no-resource');
                }

                if (!isWorkplace) continue;

                // No road → the no-road icon is the only status: no-work only makes sense once
                // the building is connected (there can be no worker without a road).
                const hasRoadAccess = mesh.userData.hasRoadAccess !== false;
                if (understaffed.has(instanceId) && hasRoadAccess) {
                    // A producer's icon sits at the corner of its site; a service or hub building is compact.
                    const isProducer = getResourceRoles(currentBuildingId).some((entry) => entry.role === 'producer');
                    const noWorkMeta = isProducer
                        ? STATUS_ICON_DEFAULTS['no-work']
                        : STATUS_ICON_DEFAULTS['no-work-service'];
                    const noWorkIcon = resolveIconAppearance(mesh, 'no-work', noWorkMeta.position, noWorkMeta.scale);

                    assetManager.setStatusSprite(
                        mesh,
                        textures['no-work'],
                        'no-work',
                        noWorkIcon.scale,
                        noWorkIcon.position,
                        mapFilterOn('alerts'),
                        noWorkSpriteColor,
                        noWorkBackgroundColor
                    );
                } else {
                    assetManager.removeStatusSprite(mesh, 'no-work');
                    assetManager.removeStatusSprite(mesh, 'no-work-bg');
                }
            }
        }
    }

    // Note: setUpLights() moved to LightingManager

    // Note: All citizen-related functions moved to CitizenManager and CitizenPathfinding

    /**
     * Helper function to get interactive objects for raycasting
     * OPTIMIZATION: Returns only buildings + terrain, not backdrop/lights/etc.
     * Since objects are now in zone groups, we collect them from all zone groups
     */
    function getInteractiveObjects(zones = zoneGroups) {
        const objects = [];
        zones.forEach((zoneGroup) => {
            zoneGroup.children.forEach((child) => {
                if (child.userData?.isDecorative) return;
                if (child.userData?.nonInteractive) return;
                if (child.name?.startsWith('decorative-')) return;
                objects.push(child);
            });
        });
        // Only when the city has no zone content at all (not when a narrowed list of zones holds nothing: the ray simply crosses none)
        if (objects.length === 0 && zones === zoneGroups) {
            scene.children.forEach((child) => {
                if (child.userData?.isDecorative) return;
                if (child.userData?.nonInteractive) return;
                if (child.name?.startsWith('decorative-')) return;
                if (
                    child.name === 'world-platform'
                    || child.name === 'kenney-ground-fill'
                    || child.name === 'infinite-ground-base'
                    || child.name === 'infinite-ground-large'
                ) {
                    return;
                }
                objects.push(child);
            });
        }
        return objects;
    }

    /**
     * Helper function to remove an object from scene, interactive group, and zone groups
     * OPTIMIZATION: Ensures objects are properly cleaned up from all groups
     */
    /**
     * Helper function to remove an object from scene and zone groups
     * OPTIMIZATION: Ensures objects are properly cleaned up
     * Objects are now in zone groups (not directly in scene or interactive group)
     */
    function addMeshToTileZone(mesh, x, y, citySize = currentCitySize) {
        const zoneIndex = resolveTerrainZoneIndex(
            x,
            y,
            citySize,
            ZONE_SIZE,
            terrainZonePadding
        );
        hamletRegistry.track(mesh);
        if (zoneGroups[zoneIndex]) {
            zoneGroups[zoneIndex].add(mesh);
            zoneGroups[zoneIndex].visible = true;
        } else {
            scene.add(mesh);
        }
        mesh.updateMatrixWorld(true);
        performanceManager?.invalidateFrustumCache();
    }

    /**
     * Replace the Kenney terrain mesh at (x, y). Updates `terrain[][]` only.
     * @param {object} city
     * @param {number} x
     * @param {number} y
     * @param {string} terrainId
     * @param {number} [rotationStep=0]
     * @returns {boolean}
     */
    function replaceTerrainAt(city, x, y, terrainId, rotationStep = 0) {
        const oldMesh = terrain[x]?.[y];
        if (oldMesh) {
            removeInteractiveObject(oldMesh);
        }

        const mesh = assetManager.createAsset(terrainId, x, y);
        if (!mesh) {
            console.warn('[Scene] replaceTerrainAt: failed to create mesh', { terrainId, x, y });
            return false;
        }

        const normalizedStep = ((rotationStep % 4) + 4) % 4;
        mesh.rotation.y = normalizedStep * (Math.PI / 2);
        mesh.name = terrainId;
        if (!terrain[x]) {
            terrain[x] = [];
        }
        terrain[x][y] = mesh;
        addMeshToTileZone(mesh, x, y, city?.size ?? currentCitySize);
        scene.userData.requestShadowRefresh?.();
        return true;
    }

    /**
     * @param {import('./editor/editorNatureLayout.js').EditorStackObject} entry
     * @returns {Promise<import('three').Object3D | null>}
     */
    async function createEditorStackMesh(entry) {
        const {
            assetId,
            x,
            y,
            rotationY,
            baseLocalY,
            id,
            mountMode,
            faceDirection,
            hostAssetId,
        } = entry;
        const kenneyPresentation = resolveKenneyGltfPresentationMode();

        if (assetId.startsWith('nature-prop:')) {
            const { getKenneyNaturePropAdapter } = await import(
                './adapters/kenney-nature-props/KenneyNaturePropAdapter.js'
            );
            await getKenneyNaturePropAdapter().ensurePropLoaded(assetId, kenneyPresentation);
            const port = createKenneyNatureSceneTile(assetId, x, y, rotationY ?? 0, {
                baseLocalY,
                editorStackId: id,
                presentation: kenneyPresentation,
            });
            attachSceneTilePort(port);
            port.root.traverse((child) => {
                child.frustumCulled = false;
            });
            return port.root;
        }

        const { getKenneyNatureTerrainAdapter } = await import(
            './adapters/kenney-nature-terrain/KenneyNatureTerrainAdapter.js'
        );
        await getKenneyNatureTerrainAdapter().ensureTerrainTemplate(assetId, kenneyPresentation);
        const port = createKenneyTerrainSceneTile(assetId, x, y, {
            presentation: kenneyPresentation,
            baseLocalY,
            editorStackId: id,
            rotationY: rotationY ?? 0,
        });
        attachSceneTilePort(port);
        port.root.traverse((child) => {
            child.frustumCulled = false;
        });

        if (mountMode === 'verticalFace' && faceDirection) {
            port.root.rotation.set(0, 0, 0);
            applyKenneyVerticalEdgeMountToObject(
                port.root,
                faceDirection,
                assetId,
                x,
                y,
                baseLocalY,
                WORLD_PLATFORM_Y
            );
        }

        return port.root;
    }

    /**
     * A building (or a road) stands on the ground of its tile: its mesh, made fully positioned on flat ground, is lifted by how high that ground stands (0 on
     * plain grass), so that it stands on its plateau and not in it.
     * @param {import('three').Object3D} mesh
     * @param {number} x
     * @param {number} y
     */
    function liftToGround(mesh, x, y) {
        const width = mesh.userData?.footprintWidth ?? mesh.userData?.gridSize ?? 1;
        const depth = mesh.userData?.footprintDepth ?? mesh.userData?.gridSize ?? 1;
        mesh.position.y += resolveGroundElevation(x, y, width, depth);
        // A road on a slope is sheared along it (see groundShear.js): the turn the planner chose stays what it is
        applyGroundShear(mesh, resolveGroundSlope(x, y));
    }

    /**
     * The slope of a tile, if it is one (the neighbour it rises toward, and by how much): what lies on it is sheared along it. Null on flat ground, and outside
     * the city.
     * @param {number} x
     * @param {number} y
     * @returns {{ dx: number, dy: number, rise: number } | null}
     */
    function resolveGroundSlope(x, y) {
        return currentCity?.tiles?.[x]?.[y]?.relief?.slope ?? null;
    }

    /**
     * The editor changed what stands on a tile (a piece stacked, removed, the base terrain replaced): the ground it offers a building is read again.
     * @param {number} x
     * @param {number} y
     */
    function refreshTileRelief(x, y) {
        const tile = currentCity?.tiles?.[x]?.[y];
        if (!tile) return;
        tile.relief = getGroundSurface(getEditorStackObjects(), x, y, tile.terrainId);
    }

    /**
     * How high the ground stands under a building that would cover `width` x `depth` tiles from (x, y), above the flat grass the game builds on: the
     * highest of its tiles (a footprint straddling two levels is refused by the placement rule, so this only matters for the picture of the ghost there).
     * @param {number} x
     * @param {number} y
     * @param {number} width
     * @param {number} depth
     * @returns {number}
     */
    function resolveGroundElevation(x, y, width, depth) {
        if (!currentCity?.tiles) {
            throw new Error('[Scene] resolveGroundElevation: no city is loaded');
        }
        const stackObjects = getEditorStackObjects();
        let highest = null;
        for (let dx = 0; dx < width; dx += 1) {
            for (let dy = 0; dy < depth; dy += 1) {
                const tile = currentCity.tiles[x + dx]?.[y + dy];
                // A tile of the footprint outside the city has no ground to read (the placement rule refuses it)
                if (!tile) continue;
                const elevation = getGroundElevation(stackObjects, x + dx, y + dy, tile.terrainId);
                highest = highest === null ? elevation : Math.max(highest, elevation);
            }
        }
        if (highest === null) {
            throw new Error(`[Scene] resolveGroundElevation: (${x}, ${y}) is outside the city`);
        }
        return highest;
    }

    /**
     * @param {number} x
     * @param {number} y
     * @param {object | null | undefined} pickedObject
     * @param {string} childToolId
     * @returns {number | null}
     */
    function resolveEditorPlacementAnchorLocalY(x, y, pickedObject, childToolId) {
        const terrainId = currentCity?.tiles?.[x]?.[y]?.terrainId ?? 'grass';
        const target = resolveEditorPlacementTarget(
            pickedObject,
            x,
            y,
            terrainId,
            getEditorStackObjects()
        );
        const placement = resolveEditorStackPlacement(target, childToolId, getEditorStackObjects());
        return placement.ok ? placement.baseLocalY : null;
    }

    /**
     * @param {number} x
     * @param {number} y
     * @param {object | null | undefined} pickedObject
     * @param {string} childToolId
     * @param {number} [rotationStep=0]
     */
    function resolveEditorGhostPlacementPreview(x, y, pickedObject, childToolId, rotationStep = 0) {
        const terrainId = currentCity?.tiles?.[x]?.[y]?.terrainId ?? 'grass';
        const citySize = currentCity?.size ?? 0;
        return computeEditorGhostPlacementPreview(
            pickedObject,
            x,
            y,
            terrainId,
            childToolId,
            getEditorStackObjects(),
            rotationStep,
            citySize,
            (tx, ty) => currentCity?.tiles?.[tx]?.[ty]?.terrainId ?? 'grass'
        );
    }

    /**
     * @param {number} x
     * @param {number} y
     * @param {string} assetId
     * @param {number} [rotationY=0]
     * @param {object | null | undefined} [pickedObject]
     * @param {{ mountMode?: import('../../shared/editor-catalog/editorKenneyAssetBehavior.js').EditorAssetMountMode, faceDirection?: import('../../shared/editor-catalog/editorKenneyAssetBehavior.js').EditorVerticalFaceDirection }} [mountOptions]
     * @returns {Promise<boolean>}
     */
    async function placeEditorStackObject(x, y, assetId, rotationY = 0, pickedObject = null, mountOptions = {}) {
        const terrainId = currentCity?.tiles?.[x]?.[y]?.terrainId ?? 'grass';
        const target = resolveEditorPlacementTarget(
            pickedObject,
            x,
            y,
            terrainId,
            getEditorStackObjects()
        );
        const placement = resolveEditorStackPlacement(
            target,
            assetId,
            getEditorStackObjects(),
            {
                ...mountOptions,
                citySize: currentCity?.size ?? 0,
                getTerrainIdAt: (tx, ty) => currentCity?.tiles?.[tx]?.[ty]?.terrainId ?? 'grass',
            }
        );
        if (!placement.ok) {
            return false;
        }

        const placedAssetId = placement.placedAssetId ?? assetId;
        const entry = addEditorStackObject(
            placedAssetId,
            placement.x,
            placement.y,
            rotationY,
            placement
        );
        const mesh = await createEditorStackMesh(entry);
        if (!mesh) {
            removeEditorStackObjectById(entry.id);
            return false;
        }

        editorStackMeshes.set(entry.id, mesh);
        addMeshToTileZone(mesh, placement.x, placement.y);
        refreshTileRelief(placement.x, placement.y);
        scene.userData.requestShadowRefresh?.();
        return true;
    }

    /**
     * Stands a piece of the map the hamlet's records say should stand (a tree planted on a plot): at the height its record keeps, on the ground of its tile, with no
     * editor placement rule (those are for the pieces a player picks, and know only the editor's own catalog).
     * @param {{ x: number, y: number, piece: { assetId: string, rotationY: number, baseLocalY: number } }} row
     * @returns {Promise<void>}
     */
    async function standPieceOfRecord({ x, y, piece }) {
        const entry = addEditorStackObject(piece.assetId, x, y, piece.rotationY, {
            baseLocalY: piece.baseLocalY,
            parentId: null,
            anchor: 'terrain',
            mountMode: 'surface',
            faceDirection: null,
        });
        let mesh;
        try {
            mesh = await createEditorStackMesh(entry);
        } catch (error) {
            removeEditorStackObjectById(entry.id);
            throw error;
        }
        if (!mesh) {
            removeEditorStackObjectById(entry.id);
            throw new Error(`[Scene] no mesh for the piece "${piece.assetId}" at (${x}, ${y})`);
        }
        editorStackMeshes.set(entry.id, mesh);
        addMeshToTileZone(mesh, x, y);
        refreshTileRelief(x, y);
        scene.userData.requestShadowRefresh?.();
    }

    /** @deprecated use placeEditorStackObject */
    async function placeEditorNatureProp(x, y, propId, rotationY = 0) {
        return placeEditorStackObject(x, y, propId, rotationY, null);
    }

    /**
     * Bulldoze tile base terrain to editor sea. Removes all stack pieces on the tile.
     * @param {object} city
     * @param {number} x
     * @param {number} y
     * @returns {boolean}
     */
    function clearEditorTileBaseToSea(city, x, y) {
        const terrainId = city?.tiles?.[x]?.[y]?.terrainId;
        if (!terrainId || isEditorSeaTerrain(terrainId)) {
            return false;
        }

        const removedStacks = removeEditorStackObjectsAtTile(x, y);
        for (const obj of removedStacks) {
            const mesh = editorStackMeshes.get(obj.id);
            if (mesh) {
                removeInteractiveObject(mesh);
                editorStackMeshes.delete(obj.id);
            }
        }

        const oldMesh = terrain[x]?.[y];
        if (oldMesh) {
            removeInteractiveObject(oldMesh);
        }
        if (!terrain[x]) {
            terrain[x] = [];
        }
        terrain[x][y] = null;
        city.tiles[x][y].terrainId = EDITOR_SEA_TERRAIN_ID;
        refreshTileRelief(x, y);
        scene.userData.requestShadowRefresh?.();
        return true;
    }

    /**
     * @param {string} stackId
     * @returns {boolean}
     */
    function removeEditorStackById(stackId) {
        const mesh = editorStackMeshes.get(stackId);
        if (mesh) {
            removeInteractiveObject(mesh);
            editorStackMeshes.delete(stackId);
            scene.userData.requestShadowRefresh?.();
        }
        const removed = removeEditorStackObjectById(stackId);
        if (removed) refreshTileRelief(removed.x, removed.y);
        return Boolean(removed || mesh);
    }

    /**
     * Playing: clears what the map set on a tile that is not ground (trees, rocks, bushes, flowers...: the `nature-prop:` pieces), whatever the height it
     * stands at; the terrain, plateau and cliff pieces stay. The tile's relief is read again, so a cleared tile takes a building.
     * @param {number} x
     * @param {number} y
     * @returns {Array<{ id: string, assetId: string }>} the props that were cleared
     */
    function removeNaturePropsAt(x, y) {
        const props = getEditorStackObjectsAt(x, y).filter((obj) => obj.assetId.startsWith('nature-prop:'));
        return props.filter((prop) => removeEditorStackById(prop.id));
    }

    /**
     * The fences around the plots for sale, drawn again from the plots the town hall holds: each stands on the ground of its tile.
     * @param {Array<{ x: number, y: number, use: string, owner: string | null }>} plots `owner`: the company that bought it, null while it is for sale
     * @returns {Promise<void>}
     */
    async function setPlotFences(plots) {
        ownedPlotTint.show({ valid: plots.filter((plot) => plot.owner !== null), blocked: [] });
        for (const mesh of plotFenceMeshes.values()) removeInteractiveObject(mesh);
        plotFenceMeshes.clear();
        for (const fence of plotFencePieces(plots)) {
            const baseLocalY = resolveGroundElevation(fence.x, fence.y, 1, 1);
            const mesh = await createEditorStackMesh({ ...fence, baseLocalY });
            if (!mesh) throw new Error(`[Scene] setPlotFences: no mesh for the fence "${fence.id}" (${fence.assetId})`);
            plotFenceMeshes.set(fence.id, mesh);
            addMeshToTileZone(mesh, fence.x, fence.y);
        }
        scene.userData.requestShadowRefresh?.();
    }

    /**
     * @param {number} x
     * @param {number} y
     * @returns {boolean}
     */
    function removeEditorNaturePropAt(x, y) {
        const top = removeTopEditorStackObjectAt(x, y);
        if (!top) return false;
        return removeEditorStackById(top.id);
    }

    /**
     * Hydrate editor stack meshes from the in-memory layout (after initialize).
     */
    async function syncEditorStackFromLayout() {
        if (!editorStackHydrationEnabled) return;
        for (const obj of getEditorStackObjects()) {
            if (editorStackMeshes.has(obj.id)) continue;
            const mesh = await createEditorStackMesh(obj);
            if (!mesh) continue;
            editorStackMeshes.set(obj.id, mesh);
            addMeshToTileZone(mesh, obj.x, obj.y);
        }
        scene.userData.requestShadowRefresh?.();
    }

    /** @deprecated */
    async function syncEditorNaturePropsFromLayout() {
        return syncEditorStackFromLayout();
    }

    function removeInteractiveObject(object) {
        if (!object) return;
        
        // Remove from zone groups (this also removes from scene since zone groups are in scene)
        zoneGroups.forEach(zoneGroup => {
            if (zoneGroup.children.includes(object)) {
                zoneGroup.remove(object);
            }
        });
        
        // Fallback: remove directly from scene if not in any zone group
        if (scene.children.includes(object)) {
            scene.remove(object);
        }
        scene.userData.requestShadowRefresh?.();
    }

    // Note: updateFrustumCulling() and updateShadowCasting() moved to PerformanceManager

    /**
     * Updates the focused object (object under cursor) via raycasting
     * Called every frame in the render loop
     * OPTIMIZED: Only raycast against interactive objects (buildings + terrain)
     * instead of all scene children (backdrop, lights, etc.)
     */
    function pickInteractiveTile(raycaster, roots = getInteractiveObjects()) {
        return pickTileFromRaycast(raycaster, roots)
            ?? (isEditorMode() && currentCity
                ? pickEditorTileOnGroundPlane(raycaster, currentCity.size)
                : null);
    }

    /**
     * What a hover pick walks: the zones the ray crosses, not every mesh of the city (undefined before the zones exist: the pick then walks them all, as a click does).
     * Only the hover uses it; a click always picks among everything.
     */
    function hoverPickRoots(pickRaycaster) {
        return performanceManager ? getInteractiveObjects(performanceManager.zonesAlongRay(pickRaycaster.ray)) : undefined;
    }

    // What the last hover pick was made from: the pointer, the camera and what the zones held. The pick runs again only when one of them moved
    // (it walks every mesh it may hit, which at every frame was the frame's biggest cost); a still screen keeps its focus.
    const lastHoverPick = {
        pointerX: NaN,
        pointerY: NaN,
        contentVersion: -1,
        cameraWorld: new THREE.Matrix4(),
        cameraProjection: new THREE.Matrix4(),
    };

    function updateFocusedObject() {
        if (focusDrivenByTouch) {
            return;
        }
        const inputMouse = (getSessionService('inputManager')?.mouse ?? null);
        if (!inputMouse) {
            return;
        }

        const { x: clientX, y: clientY } = inputMouse;
        const cameraObject = camera.camera;
        const contentVersion = performanceManager?.contentVersion ?? -1;
        const unchanged = clientX === lastHoverPick.pointerX
            && clientY === lastHoverPick.pointerY
            && contentVersion === lastHoverPick.contentVersion
            && cameraObject.matrixWorld.equals(lastHoverPick.cameraWorld)
            && cameraObject.projectionMatrix.equals(lastHoverPick.cameraProjection);
        if (unchanged) {
            return;
        }

        mouse.x = (clientX / renderer.domElement.clientWidth) * 2 - 1;
        mouse.y = -(clientY / renderer.domElement.clientHeight) * 2 + 1;

        raycaster.setFromCamera(mouse, cameraObject);

        const roots = hoverPickRoots(raycaster);
        lastHoverPick.pointerX = clientX;
        lastHoverPick.pointerY = clientY;
        lastHoverPick.contentVersion = performanceManager?.contentVersion ?? -1;
        lastHoverPick.cameraWorld.copy(cameraObject.matrixWorld);
        lastHoverPick.cameraProjection.copy(cameraObject.projectionMatrix);

        const newFocusedObject = pickInteractiveTile(raycaster, roots);
        
        // Only update if changed (prevent unnecessary updates)
        if (newFocusedObject !== focusedObject) {
            // DISABLED: Don't change material color on hover/focus
            // Clear previous focus (if object supports it)
            // if (focusedObject && typeof focusedObject.setFocused === 'function') {
            //     focusedObject.setFocused(false);
            // }
            focusedObject = newFocusedObject;
            // DISABLED: Don't change material color on hover/focus
            // Set new focus (if object supports it)
            // if (focusedObject && typeof focusedObject.setFocused === 'function') {
            //     focusedObject.setFocused(true);
            // }
        }
    }

    /**
     * Updates the selected object and calls the selection callback
     * @param {THREE.Object3D} object - The object to select (or null to deselect)
     */
    function updateSelectedObject(object, options) {
        // Clear previous selection highlight if existed
        // DISABLED: Don't change material color when selecting objects for info panel
        // if (selectedObject && typeof selectedObject.setSelected === 'function') {
        //     selectedObject.setSelected(false);
        // }

        selectedObject = object;

        // Set new selection highlight if exists
        // DISABLED: Don't change material color when selecting objects for info panel
        // if (selectedObject && typeof selectedObject.setSelected === 'function') {
        //     selectedObject.setSelected(true);
        // }

        // Call the selection callback if registered
        if (this.onObjectSelected && object) {
            Promise.resolve(this.onObjectSelected(object, options)).catch((error) => {
                console.error('[scene.js] onObjectSelected failed:', error);
            });
        }
    }

    // Performance statistics (optional, can be enabled via localStorage)
    let performanceStats = {
        enabled: localStorage.getItem('show-performance-stats') === 'true',
        frameCount: 0,
        lastLogTime: performance.now()
    };
    
    function logPerformanceStats() {
        if (!performanceStats.enabled) return;
        
        performanceStats.frameCount++;
        const now = performance.now();
        
        // Log stats every second
        if (now - performanceStats.lastLogTime > 1000) {
            const info = renderer.info;
            const fps = performanceStats.frameCount;
            const drawCalls = info.render.drawCalls;
            const triangles = info.render.triangles;
            const geometries = info.memory.geometries;
            const textures = info.memory.textures;
            
            // Removed console.log to reduce JavaScript execution time
            
            performanceStats.frameCount = 0;
            performanceStats.lastLogTime = now;
        }
    }
    
    // Expose function to toggle stats
    registerAppService('togglePerformanceStats', function() {
        performanceStats.enabled = !performanceStats.enabled;
        localStorage.setItem('show-performance-stats', performanceStats.enabled.toString());
        return performanceStats.enabled;
    });

    registerAppService('toggleStatsJs', function() {
        return stats.toggle();
    });
    
    // Store last frame time for animation delta calculation
    let lastFrameTime = performance.now();

    // `[frame-perf]`: a frame slower than SLOW_FRAME_MS says where it went (walkers, hover pick, culling, shadows, render) and what the render drew, at most once a second.
    // Same switch as the turn's `[tick-perf]`: always in dev; in a build `localStorage.setItem('show-tick-perf', 'true')`, then reload.
    const SLOW_FRAME_MS = 40;
    const frameTiming = tickPerfEnabled();
    let lastSlowFrameReportAt = 0;

    function reportSlowFrame(frameMs) {
        if (!frameMs) return;
        const total = Object.values(frameMs).reduce((sum, ms) => sum + ms, 0);
        const now = performance.now();
        if (total < SLOW_FRAME_MS || now - lastSlowFrameReportAt < 1000) return;
        lastSlowFrameReportAt = now;
        const sections = Object.entries(frameMs).map(([section, ms]) => `${section}=${ms.toFixed(1)}`).join(' ');
        const { drawCalls, triangles } = renderer.info.render;
        const { geometries, textures } = renderer.info.memory;
        console.info(`[frame-perf] ${total.toFixed(0)}ms ${sections} | drawCalls=${drawCalls} triangles=${triangles} geometries=${geometries} textures=${textures}`);
    }

    // Note: updateCitizen() moved to CitizenManager.updateAllCitizens()
    
    function draw() {
        // Contexte WebGL perdu (mobile) : on suspend le travail (culling, citoyens,
        // pathfinding) le temps que 'webglcontextrestored' reconstruise la scène.
        if (webglContextLost) {
            return;
        }

        stats.begin();

        // Calculate delta time for animations (in seconds)
        const currentTime = performance.now();
        const deltaTime = (currentTime - lastFrameTime) / 1000; // Convert to seconds
        lastFrameTime = currentTime;

        // Measurement only (`[frame-perf]`, see frameTiming below): where the milliseconds of a slow frame went.
        const frameMs = frameTiming ? {} : null;
        let frameLapAt = currentTime;
        const frameLap = (section) => {
            if (!frameMs) return;
            const now = performance.now();
            frameMs[section] = now - frameLapAt;
            frameLapAt = now;
        };

        // Legacy border-bounce citizen spawn/update (CitizenManager.updateCitizens /
        // updateAllCitizens) retired — superseded by walkerEventController below.

        const isSeen = seenBy(camera.camera);
        if (walkerEventController && !gameUI.isPaused) {
            walkerEventController.update(deltaTime, { isSeen });
            taskPeopleController.update(deltaTime, { isSeen });
        }
        // Standing still is no act of the game: they breathe during a pause too, and the animals live on
        campResidentsController?.update(deltaTime, { isSeen });
        wildlifeController?.update(deltaTime, { isSeen, people: taskPeopleController.places() });
        siteWorks.update(gameUI.isPaused ? 0 : deltaTime, camera.camera);
        frameLap('walkers');

        updateFocusedObject(); // Update focused object every frame
        frameLap('hoverPick');
        if (typeof onPlacementHoverHandler === 'function') {
            onPlacementHoverHandler(focusedObject ?? null);
        }
        frameLap('hoverHandler');
        // OPTIMIZATION: Update frustum culling for zone groups (throttled)
        if (performanceManager) {
            performanceManager.updateFrustumCulling(usesEditorLikePresentation());
            frameLap('culling');
            // OPTIMIZATION: Update shadow casting based on camera distance (throttled, not every frame)
            performanceManager.updateShadowCasting(50); // 50 unit distance threshold - objects beyond this won't cast shadows
            frameLap('shadows');
        }
        renderer.render(scene, camera.camera);
        frameLap('render');
        reportSlowFrame(frameMs);
        logPerformanceStats(); // Log performance stats if enabled

        // `info.render.drawCalls` is this frame's draw calls; `info.render.calls` of the WebGPU renderer is the number of `render()` calls since the app started (it only grows).
        stats.end({ drawCalls: renderer.info.render.drawCalls });
    }

    const seenFrustum = new THREE.Frustum();
    const seenMatrix = new THREE.Matrix4();
    const seenSphere = new THREE.Sphere(new THREE.Vector3(), 1);
    /** What the camera shows: whether someone standing at a point of the map is on screen, for the animations not to be worked out for whom nobody sees. */
    function seenBy(viewer) {
        seenMatrix.multiplyMatrices(viewer.projectionMatrix, viewer.matrixWorldInverse);
        seenFrustum.setFromProjectionMatrix(seenMatrix, viewer.coordinateSystem, viewer.reversedDepth);
        return (x, y) => {
            seenSphere.center.set(x, WORLD_PLATFORM_Y + groundElevationAt(Math.round(x), Math.round(y)), y);
            return seenFrustum.intersectsSphere(seenSphere);
        };
    }

    function start() {
        renderer.setAnimationLoop(draw);
    }

    function stop(){
        renderer.setAnimationLoop(null);
    }

    // Neighbor hamlet outskirts → DecorativeVillageManager.syncUnlockedNeighborHamlets()
    
    // Note: addBackdrop() moved to BackdropManager

    let hoveredObject = null
    let hoveredObjectName = null
    let isLeftPointerDown = false;
    let rightPointerDownPos = null;
    let rightPointerHasMoved = false;

    function resolveInteractiveObjectAtEvent(event) {
        let objectToSelect = focusedObject;
        if (!objectToSelect) {
            const p = getPointerClientXY(event);
            mouse.x = (p.x / renderer.domElement.clientWidth) * 2 - 1;
            mouse.y = -(p.y / renderer.domElement.clientHeight) * 2 + 1;
            raycaster.setFromCamera(mouse, camera.camera);
            objectToSelect = pickInteractiveTile(raycaster);
        }
        return objectToSelect;
    }

    function isInspectableBuilding(object) {
        const buildingId = object?.userData?.id;
        if (buildingId && buildingsObjects.includes(buildingId)) return true;
        // A piece of nature on the grid is a record of the hamlet too (what it holds, who draws on it): playing, it has its info panel (the editor has no records)
        const propId = object?.userData?.propId;
        return !isEditorMode() && typeof propId === 'string' && propRecordSpec(propId) !== null;
    }

    function onMouseDown(event){
        // Block interaction if a popup is open or info modal is open
        if (popupManager?.getActivePopups?.()?.length > 0) {
            return;
        }
        if (isInfoModalOpen()) {
            return;
        }
        if (performance.now() < suppressInputUntilMs) {
            return;
        }

        if (event.button === 0) {
            isLeftPointerDown = true;
        }

        if (event.button === 2) {
            rightPointerDownPos = getPointerClientXY(event);
            rightPointerHasMoved = false;
        }

        camera.onMouseDown(event);

        // Placement / selection: left click only
        // Right-click: camera pan on drag; short click inspects buildings (see onMouseUp)
        if (event.button !== 0) {
            return;
        }

        const objectToSelect = resolveInteractiveObjectAtEvent(event);

        // Update selected object using unified method
        if (objectToSelect) {
            updateSelectedObject.call(this, objectToSelect);
        }
    }

    function onMouseUp(event){
        // Always clear camera drag flags first (even if UI blocks the rest),
        // otherwise right-pan stays stuck after release.
        camera.onMouseUp(event);

        if (event.button === 0) {
            isLeftPointerDown = false;
            if (
                typeof this.onRoadPaintEnd === 'function'
                && !(popupManager?.getActivePopups?.()?.length > 0)
                && !isInfoModalOpen()
                && performance.now() >= suppressInputUntilMs
            ) {
                Promise.resolve(this.onRoadPaintEnd()).catch((error) => {
                    console.error('[scene.js] onRoadPaintEnd failed:', error);
                });
            }
        }

        if (event.button === 2) {
            const wasRightTap = Boolean(rightPointerDownPos) && !rightPointerHasMoved;
            rightPointerDownPos = null;
            rightPointerHasMoved = false;

            if (
                wasRightTap
                && !(popupManager?.getActivePopups?.()?.length > 0)
                && !isInfoModalOpen()
                && performance.now() >= suppressInputUntilMs
            ) {
                const objectToInspect = resolveInteractiveObjectAtEvent(event);
                if (isInspectableBuilding(objectToInspect)) {
                    // Switch to select tool (toolbar highlight) then open building info
                    if (typeof this.onEnterSelectMode === 'function') {
                        this.onEnterSelectMode();
                    }
                    updateSelectedObject.call(this, objectToInspect);
                }
            }
        }
    }

/** The status icons showing on the building of a tile (their sprite names, without the backgrounds), so the interface can say what they mean. */
function buildingMeshAt(tile) {
    const { x, y } = tile?.userData ?? {};
    return typeof x === 'number' && typeof y === 'number' ? buildings?.[x]?.[y] : undefined;
}

function statusSpriteNamesAt(tile) {
    const mesh = buildingMeshAt(tile);
    if (!mesh?.children) return [];
    return mesh.children
        .filter((child) => child?.type === 'Sprite' && child.visible && !child.name.endsWith('-bg'))
        .map((child) => child.name);
}

function onMouseMove(event) {
    // Block interaction if a popup is open or info modal is open
    if (popupManager?.getActivePopups?.()?.length > 0) {
        return;
    }
    if (isInfoModalOpen()) {
        resetCameraDragState();
        return;
    }
    if (performance.now() < suppressInputUntilMs) {
        return;
    }
    
    camera.onMouseMove(event);
    // The mouse events a browser replays after a touch (compatibility events) are not a mouse that moved
    if (!event.sourceCapabilities?.firesTouchEvents) {
        focusDrivenByTouch = false;
    }

    // Track right-drag vs short right-click (inspect)
    if (rightPointerDownPos && (event.buttons & 4) === 4) {
        const p = getPointerClientXY(event);
        const deltaX = Math.abs(p.x - rightPointerDownPos.x);
        const deltaY = Math.abs(p.y - rightPointerDownPos.y);
        if (Math.sqrt(deltaX * deltaX + deltaY * deltaY) > TAP_THRESHOLD) {
            rightPointerHasMoved = true;
        }
    }

    // Update the mouse coordinates for raycasting
    const p = getPointerClientXY(event);
    mouse.x = (p.x / renderer.domElement.clientWidth) * 2 - 1;
    mouse.y = -(p.y / renderer.domElement.clientHeight) * 2 + 1;

    // Perform raycasting (OPTIMIZED: only interactive objects)
    raycaster.setFromCamera(mouse, camera.camera);
    focusedObject = pickInteractiveTile(raycaster, hoverPickRoots(raycaster));
    hoveredObjectName = focusedObject?.name || '';

    if (typeof this.onPlacementHover === 'function') {
        this.onPlacementHover(focusedObject);
    }
    if (typeof this.onStatusHover === 'function') {
        const { liquidationInMonths = null, emptyMeaning = null, mourningMeaning: mourning = null } = buildingMeshAt(focusedObject)?.userData ?? {};
        this.onStatusHover(statusSpriteNamesAt(focusedObject), p.x, p.y, { liquidationInMonths, emptyMeaning, mourningMeaning: mourning });
    }

    // Cesar III style road paint: while LMB held, paint each hovered tile
    if (
        isLeftPointerDown
        && (event.buttons & 1) === 1
        && focusedObject
        && typeof this.onRoadPaintMove === 'function'
    ) {
        Promise.resolve(this.onRoadPaintMove(focusedObject)).catch((error) => {
            console.error('[scene.js] onRoadPaintMove failed:', error);
        });
    }
}


function prefersPlacementTouchDrag() {
    return typeof this.preferPlacementTouchDrag === 'function'
        && this.preferPlacementTouchDrag();
}

function raycastTouchClient(clientX, clientY) {
    mouse.x = (clientX / renderer.domElement.clientWidth) * 2 - 1;
    mouse.y = -(clientY / renderer.domElement.clientHeight) * 2 + 1;
    raycaster.setFromCamera(mouse, camera.camera);
    return pickInteractiveTile(raycaster);
}

function emitPlacementHoverFromTouch(object) {
    focusDrivenByTouch = true;
    focusedObject = object;
    hoveredObjectName = object?.name || '';
    if (typeof this.onPlacementHover === 'function') {
        this.onPlacementHover(focusedObject);
    }
}

function onTouchStart(event) {
    // If canvas has pointer-events-disabled, touch events won't reach us at all
    // But if they do, we should still check for blocking popups
    // BUT: panel-layout should not block events (it's configured with shouldBlockEvents: false)
    const activePopups = popupManager?.getActivePopups?.() || [];
    const blockingPopups = activePopups.filter(id => {
        const config = popupManager?.popupConfigs?.get(id);
        return config && config.shouldBlockEvents;
    });
    
    if (blockingPopups.length > 0) {
        return;
    }
    if (isInfoModalOpen()) {
        return;
    }
    if (performance.now() < suppressInputUntilMs) {
        return;
    }
    
    // Reset touch tracking
    touchHasMoved = false;
    touchStartPos = null;
    touchStartObject = null;
    cameraTouchInitialized = false;
    
    // Handle object selection for single touch
    if (event.touches.length === 1) {
        const touch = event.touches[0];
        touchStartPos = { x: touch.clientX, y: touch.clientY };
        touchStartObject = raycastTouchClient(touch.clientX, touch.clientY);

        // Placement tool: show green/red ghost immediately under the finger.
        if (prefersPlacementTouchDrag.call(this)) {
            emitPlacementHoverFromTouch.call(this, touchStartObject);
            // A road or a row of plots: the touch anchors it, like the press of the mouse button
            touchPainting = Boolean(touchStartObject) && typeof this.preferPlacementPaintDrag === 'function' && this.preferPlacementPaintDrag();
            if (touchPainting) {
                updateSelectedObject.call(this, touchStartObject, { touchPaint: true });
            }
        }
        
        // Don't update selection yet - wait for touchEnd to determine if it was a tap
        
        // For single touch, we'll handle camera in onTouchMove only if movement is significant
        // But we still need to prevent default behavior (scrolling)
        event.preventDefault();
    } else if (event.touches.length === 2) {
        // Multi-touch: always allow camera handling (pinch to zoom)
        camera.onTouchStart(event);
        cameraTouchInitialized = true;
    } else {
        // Other cases: allow camera handling
        camera.onTouchStart(event);
        cameraTouchInitialized = true;
    }
}

function onTouchMove(event) {
    // Block interaction if a popup is open or info modal is open
    if (popupManager?.getActivePopups?.()?.length > 0) {
        return;
    }
    if (isInfoModalOpen()) {
        return;
    }
    if (performance.now() < suppressInputUntilMs) {
        return;
    }
    
    // Check if touch has moved significantly (indicating a drag/pan)
    if (touchStartPos && event.touches.length === 1) {
        const touch = event.touches[0];
        const deltaX = Math.abs(touch.clientX - touchStartPos.x);
        const deltaY = Math.abs(touch.clientY - touchStartPos.y);
        const distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY);

        // Build tool active: 1-finger drag drives placement ghost (not camera).
        // Pan / zoom remains available with 2 fingers.
        if (prefersPlacementTouchDrag.call(this)) {
            event.preventDefault();
            if (distance > TAP_THRESHOLD) {
                touchHasMoved = true;
            }
            // A finger that drags takes the ghost that was waiting for its confirmation along with it (a finger that only taps does not)
            if (touchHasMoved && typeof this.onPlacementTouchDrag === 'function') {
                this.onPlacementTouchDrag();
            }
            const object = raycastTouchClient(touch.clientX, touch.clientY);
            emitPlacementHoverFromTouch.call(this, object);
            if (touchPainting && object && typeof this.onRoadPaintMove === 'function') {
                Promise.resolve(this.onRoadPaintMove(object)).catch((error) => {
                    console.error('[scene.js] onRoadPaintMove (touch) failed:', error);
                });
            }
            return;
        }
        
        if (distance > TAP_THRESHOLD) {
            touchHasMoved = true;
            // Movement is significant - this is a drag, so allow camera panning
            // Need to call camera.onTouchStart first if we haven't already (for single touch)
            if (!cameraTouchInitialized) {
                camera.onTouchStart(event);
                cameraTouchInitialized = true;
            }
            camera.onTouchMove(event);
        }
        // If movement is below threshold, don't call camera handlers to prevent accidental panning
    } else {
        // For multi-touch or when touchStartPos is not set, always allow camera handling
        camera.onTouchMove(event);
    }
}

function onTouchEnd(event) {
    // Block interaction if a popup is open or info modal is open
    const activePopups = popupManager?.getActivePopups?.() || [];
    const blockingPopups = activePopups.filter(id => {
        const config = popupManager?.popupConfigs?.get(id);
        return config && config.shouldBlockEvents;
    });
    
    if (blockingPopups.length > 0) {
        return;
    }
    if (isInfoModalOpen()) {
        return;
    }
    if (performance.now() < suppressInputUntilMs) {
        return;
    }

    const placementDrag = prefersPlacementTouchDrag.call(this);

    if (touchPainting) {
        // The finger lifted after dragging out a road or a row of plots: the game keeps the plan to be confirmed. A single tile is the ordinary
        // flow instead (it has its shape and its turn to choose), so it is selected as a tap now.
        touchPainting = false;
        const touch = event.changedTouches?.[0];
        const lastObject = (touch ? raycastTouchClient(touch.clientX, touch.clientY) : null) || focusedObject;
        event.preventDefault();
        Promise.resolve(this.onTouchPaintEnd()).then((outcome) => {
            if (outcome === 'single' && lastObject) updateSelectedObject.call(this, lastObject);
        }).catch((error) => {
            console.error('[scene.js] onTouchPaintEnd failed:', error);
        });
    } else if (
        // Tap (no pan) — or placement drag release: place / anchor at finger tile.
        event.changedTouches
        && event.changedTouches.length > 0
        && (placementDrag || !touchHasMoved)
    ) {
        const touch = event.changedTouches[0];
        const objectToSelect = raycastTouchClient(touch.clientX, touch.clientY)
            || (placementDrag ? focusedObject : null);
        
        if (objectToSelect) {
            updateSelectedObject.call(this, objectToSelect);
            event.preventDefault();
            // Touch has no mouseup paint trail — close the paint session (road, house or demolition) after each gesture.
            if (typeof this.onRoadPaintEnd === 'function') {
                Promise.resolve(this.onRoadPaintEnd()).catch((error) => {
                    console.error('[scene.js] onRoadPaintEnd (touch) failed:', error);
                });
            }
        } else if (placementDrag) {
            emitPlacementHoverFromTouch.call(this, null);
        }
    }
    
    // Reset touch tracking
    touchStartPos = null;
    touchStartObject = null;
    touchHasMoved = false;
    
    // Only call camera.onTouchEnd if we initialized camera touch handling
    if (cameraTouchInitialized || event.touches.length > 0) {
        camera.onTouchEnd(event);
    }
    cameraTouchInitialized = false;
}

 function handleHover(intersections, hexColor, objectName="roads") {
    if (intersections.length > 0) {
        const intersectedObject = intersections[0].object;

        // Check if the intersected object is the one we want to interact with
        if (intersectedObject.name === objectName) {

            // If the hovered object has changed
            if (hoveredObject !== intersectedObject) {
                // Handling hover object
                if (hoveredObject) {
                    resetObjectColor(hoveredObject);
                }

                hoveredObject = intersectedObject;
                applyHoverColor(hoveredObject, hexColor, objectName);
            }
        } else {
            resetHoveredObject(hoveredObject);
        }


    } else {
        resetHoveredObject(hoveredObject);
    }
}





    function onKeyBoardDown(event){
        if (
            event.key === 'Escape'
            && typeof this.shouldEscapeToSelectMode === 'function'
            && this.shouldEscapeToSelectMode()
            && typeof this.onEnterSelectMode === 'function'
        ) {
            this.onEnterSelectMode();
            event.preventDefault?.();
            return;
        }

        if (isBuildBarKeyOwnedByBar(event)) {
            return;
        }

        if (isGameWorldInputLocked()) {
            return;
        }
        // Build behavior: R rotates the ghost (or is reserved); camera R runs only in select behavior
        if (
            event.key
            && event.key.toLowerCase() === 'r'
            && !event.ctrlKey
            && !event.altKey
            && !event.metaKey
            && typeof this.onRotateBuildingTool === 'function'
        ) {
            const handled = this.onRotateBuildingTool(event);
            if (handled) {
                event.preventDefault?.();
                return;
            }
        }

        // Build behavior: S picks the next mesh among the tool's selectableMeshes
        if (
            event.key
            && event.key.toLowerCase() === 's'
            && !event.ctrlKey
            && !event.altKey
            && !event.metaKey
            && typeof this.onCycleMeshSelection === 'function'
        ) {
            const handled = this.onCycleMeshSelection(event);
            if (handled) {
                event.preventDefault?.();
                return;
            }
        }

        // Placeable tool: arrows nudge the ghost; Enter confirms placement (keyboard autonomy).
        if (typeof this.onPlacementKeyboard === 'function') {
            const handled = this.onPlacementKeyboard(event);
            if (handled) {
                event.preventDefault?.();
                return;
            }
        }

        camera.onKeyBoardDown(event);
        // Raycasting need y and x axis as + on the terrain (plan) (y-1,y1,x1,x-1)
        // (number btw 0 and 1) * 2 - 1 > to get the value between -1 and 1
        const p = (getSessionService('inputManager')?.mouse ?? null) ?? { x: undefined, y: undefined };
        if (p.x !== undefined && p.y !== undefined) {
            mouse.x = (p.x / renderer.domElement.clientWidth) * 2 - 1;
            mouse.y = -(p.y / renderer.domElement.clientHeight) * 2 + 1;
        }

        raycaster.setFromCamera(mouse, camera.camera);
        // array of object > all objects from our scene that intersect with the ray (false = non recursive = only the first object)
        // array of intersections sorted by distance with the closest object 
        // OPTIMIZED: Only test interactive objects
        const intersections = raycaster.intersectObjects(getInteractiveObjects(), false);
    
        if(intersections.length > 0) {
            // get the first object (the intersection) of the array of intersections
            const selected = intersections[0].object;
            if(selected) {
                // Material selected
            }
            // selected.material.emissive.setHex(0xff0000);
            // Object selection complete
        }

    }

    function onKeyBoardUp(event){
        // Always clear zoom/pan key flags so a modal open mid-hold cannot stick the camera.
        camera.onKeyBoardUp(event);
    }

    function onMouseWheel(event) {
        // Block interaction if a popup is open or info modal is open
        if (popupManager?.getActivePopups?.()?.length > 0) {
            return;
        }
        if (isInfoModalOpen()) {
            return;
        }
        if (performance.now() < suppressInputUntilMs) {
            return;
        }
        
        // Prevent browser zoom when Ctrl+wheel is used (for camera zoom)
        if (event.ctrlKey) {
            event.preventDefault();
            event.stopPropagation();
        }
        
        if (camera.onWheel) {
            camera.onWheel(event);
        }
    }

    /**
     * Immediately update a road tile visually without waiting for full scene update
     * This provides instant feedback when placing roads
     * @param {number} x - X coordinate
     * @param {number} y - Y coordinate
     */
    // updateRoadImmediate removed - roads are now 3D meshes created like other buildings

    // make the game know the object userData I selected (to reach x and y position of the object or its id from asset
    return {
        onObjectSelected,
        initialize,
        update,
        replaceTerrainAt,
        placeEditorStackObject,
        placeEditorNatureProp,
        removeEditorNaturePropAt,
        removeNaturePropsAt,
        setPlotFences,
        removeEditorStackById,
        clearEditorTileBaseToSea,
        resolveEditorPlacementAnchorLocalY,
        resolveGroundElevation,
        resolveGroundSlope,
        resolveEditorGhostPlacementPreview,
        syncNeighborHamletDeco,
        start,
        stop,
        onMouseDown,
        onMouseUp,
        onMouseMove, 
        onKeyBoardDown,
        onKeyBoardUp,
        onMouseWheel,
        onTouchStart,
        onTouchMove,
        onTouchEnd,
        delay,
        /** @type {((object: object) => void | Promise<void>) | undefined} */
        onRoadPaintMove: undefined,
        /** @type {(() => void | Promise<void>) | undefined} */
        onRoadPaintEnd: undefined,
        /** @type {((event?: KeyboardEvent) => boolean) | undefined} */
        onRotateBuildingTool: undefined,
        /** @type {((event?: KeyboardEvent) => boolean) | undefined} */
        onCycleMeshSelection: undefined,
        /**
         * Keyboard placement while a build tool is active (arrows nudge, Enter places).
         * @type {((event: KeyboardEvent) => boolean) | undefined}
         */
        onPlacementKeyboard: undefined,
        /** @type {((focused: object | null) => void) | undefined} */
        get onPlacementHover() {
            return onPlacementHoverHandler;
        },
        set onPlacementHover(handler) {
            onPlacementHoverHandler = handler;
        },
        /**
         * When true, single-finger drag updates the placement ghost instead of panning.
         * @type {(() => boolean) | undefined}
         */
        preferPlacementTouchDrag: undefined,
        // Touch: whether the finger drags out a road / a row of plots (true), and what the game does with it once the finger lifts ('single' | 'pending' | 'none')
        preferPlacementPaintDrag: undefined,
        onPlacementTouchDrag: undefined,
        onTouchPaintEnd: undefined,
        /**
         * Switch to select behavior (toolbar + activeToolId). Orthogonal to map mode (editor / solo).
         * @type {(() => void) | undefined}
         */
        onEnterSelectMode: undefined,
        /**
         * When true, Escape should switch back to select behavior (from build or erase).
         * @type {(() => boolean) | undefined}
         */
        shouldEscapeToSelectMode: undefined,
        // Expose focused/selected for external access if needed
        get focusedObject() { return focusedObject; },
        get selectedObject() { return selectedObject; },
        get isLeftPointerDown() { return isLeftPointerDown; },
        // Expose controls to enable/disable OrbitControls when modal opens/closes
        get controls() { return controls; },
        // Expose canvas element to attach precise listeners
        get domElement() { return renderer.domElement; },
        // Expose camera for mobile controls
        get camera() { return camera; },
        suppressInput,
        refreshEmploymentPresentation,
        /** Semi-transparent placement preview (MacadamRoad trial). */
        placementGhost,
        reachOverlay,
        roadPaintPreview,
        roadPendingTint,
        siteTint,
        siteWorks,
        /** Live mesh grid for turn-budget maintenance input. */
        get buildings() { return buildings; },
        setTileGridVisible(visible) {
            tileGridOverlay.setVisible(visible);
        },
        isTileGridVisible() {
            return tileGridOverlay.isVisible();
        },
        setMapFilterOn(filterId, on) {
            mapOverlayVisibility.setOn(filterId, on);
            if (!mapOverlayVisibility.isOn(filterId)) hideFilteredSpritesNow(filterId);
            // Icons of one filter share a name with another's (a house's business and a producer's): the refresh puts back the ones another filter still shows.
            if (currentCity) {
                void refreshEmploymentPresentation(currentCity);
                void update(currentCity, lastSceneUpdateTime);
            }
        },
        isMapFilterOn(filterId) {
            return mapOverlayVisibility.isOn(filterId);
        },
    }
}