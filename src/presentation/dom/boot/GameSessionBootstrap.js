import {
  registerAppService,
  registerAppFunction,
  updateDisplayedFunds,
  getGameTime,
  getObjectivesManager,
  getObjectivesTracker,
  getObjectivesHistory,
  getTutorialManager,
  pauseGame,
  playGame,
  invokeStartObjectives,
  invokeStartTutorial,
} from '../../../composition/sessionShell.js';
import { getOrCreateGameSessionContext } from '../../../composition/createGameSessionContext.js';
import {
  bindSessionRuntime,
  getSessionApi,
  getSessionCity,
  getSessionPopupManager,
  getSessionService,
  updateSessionDisplayedFunds,
} from '../../../composition/sessionRuntime.js';
import { createEmptyGameDatabase, deleteGameDatabase, waitForDatabaseReady } from '../../../core/persistence/dexie/db.js';
import { importPrefab } from '../../../core/persistence/prefab/importPrefab.js';
import { ensureHamletCatalog, listHamlets, parseGameHamletPath } from '../../../core/persistence/hamlet/hamletSession.js';
import { initGameCalendar } from '../../../config/events.js';
import { initGameLoseMode } from '../../../config/loseMode.js';
import { createGame } from '../../three/game.js';
import { DEFAULT_CITY_SIZE } from '../../../shared/gameplay/SimulationDefaults.js';
import {
  clearMissionId,
  clearProfileName,
  consumeBootMode,
  isFreshGameIntent,
  getChosenDifficulty,
  clearChosenDifficulty,
  getMissionId,
  getProfileName,
  redirectToLandingUnlessEntryAllowed,
} from '../../pages/site/bootSession.js';
import { getMissionById } from '../../pages/missions/missionCatalog.js';
import { loadEditorMapLayout } from '../../../contexts/world-layout/application/queries/LoadEditorMapLayout.js';
import { getEditorMapRepository } from '../../../composition/editorMapRepository.js';
import { setMissionMapLayoutId, getMissionMapLayoutId, clearMissionMapLayout, peekPendingEditorMap } from '../../../shared/gameplay/customMapLayout.js';
import { readEditorMapDocument } from '../../../contexts/world-layout/application/queries/EditorMapDocument.js';
import {
  gameModeFromBootMode,
  isEditorMode,
  setGameMode,
} from '../../../shared/gameplay/gameMode.js';
import { applyEditorModeUi } from '../editor/applyEditorModeUi.js';
import {
  initCarteVillePopup,
  generateCarteVille,
} from '../carte-ville/CarteVillePanel.js';
import {
  initLoansPopup,
  initLoanPaymentSystem,
} from '../compta/prets/PretsPanel.js';
import { initJournalPopup } from '../compta/journal/JournalPanel.js';
import { initSupplyTraceabilityPopup } from '../admin/supply-traceability/SupplyTraceabilityPanel.js';
import { initBudgetPulseHud } from '../shell/budgetPulseHud.js';
import { initCityLevelsHud } from '../shell/cityLevelsHud.js';
import { initSupplyBalancePopup } from '../supply-balance/SupplyBalancePanel.js';
import { initEconomyPopup } from '../economy/EconomyPanel.js';
import { initNewsEventModal, presentIncomingNewsEvents, waitForNewsModalClosed } from '../intelligence/NewsEventModal.js';
import { awaitTreasuryReady, endOpening, failOpening } from '../../../composition/budgetReadyGate.js';
import { formatEuro } from '../../../contexts/accounting/presentation/formatMoney.js';
import { bindObjectivesHistoryDeps } from '../onboarding/objectives-history.js';
import { initObjectivesPanel } from '../onboarding/ObjectivesPanel.js';
import loaderManager from '../shell/LoaderManager.js';
import { initTutorialPanel } from '../onboarding/TutorialPanel.js';
import { initTutorialHistory } from '../onboarding/TutorialHistory.js';
import { entryRoadTool, isRoadType } from '../../../shared/building-catalog/roadQueries.js';
import { readGameQuickRoad } from '../../../core/persistence/game-city/gameQuickRoad.js';
import { showQuickRoadTool } from '../tools/quickRoadTool.js';
import { activateBuildToolButton } from '../tools/ToolPanel.js';
import { readGameCitySize, writeGameCitySize } from '../../../core/persistence/game-city/gameCitySize.js';
import { writeGameDifficulty } from '../../../core/persistence/game-city/gameDifficulty.js';
import { GUIDED_DIFFICULTY } from '../../../shared/gameplay/difficulty.js';

/** Why a prefab start is refused outside localhost. */
const PREFAB_DEV_ONLY = '[prefab] the starter prefab is for development only: the production build does not ship it';

function persistCitySize(size) {
  try {
    localStorage.setItem('selectedCitySize', String(size));
    localStorage.setItem('multiplayer-enabled', 'false');
  } catch {
    /* ignore */
  }
}

/**
 * @param {string} bootMode
 * @param {number | null} prefabCitySize the side of the city of the prefab being started (null when none is)
 */
function resolveBootSelection(bootMode, prefabCitySize) {
  if (bootMode === 'tutorial') {
    clearMissionMapLayout();
    return {
      size: DEFAULT_CITY_SIZE,
      multiplayer: false,
      pseudo: null,
      roomId: null,
      action: 'tutorial',
    };
  }

  if (bootMode === 'mission') {
    const mission = getMissionById(getMissionId() ?? '');
    const profileName = getProfileName();
    const mapLayoutId = getMissionMapLayoutId();
    clearMissionId();
    clearProfileName();
    return {
      size: mission.citySize,
      multiplayer: false,
      pseudo: profileName || null,
      roomId: null,
      action: 'mission',
      missionId: mission.id,
      mapLayoutId,
    };
  }

  if (bootMode === 'prefab') {
    clearMissionMapLayout();
    return {
      size: prefabCitySize,
      multiplayer: false,
      pseudo: null,
      roomId: null,
      action: 'prefab',
    };
  }

  if (bootMode === 'editor') {
    clearMissionMapLayout();
    return {
      size: DEFAULT_CITY_SIZE,
      multiplayer: false,
      pseudo: null,
      roomId: null,
      action: 'editor',
    };
  }

  if (bootMode === 'new' || bootMode === 'load') {
    clearMissionMapLayout();
  }

  return {
    size: DEFAULT_CITY_SIZE,
    multiplayer: false,
    pseudo: null,
    roomId: null,
    action: 'solo',
  };
}

export async function bootstrapGameSession(assetManager) {
  if (redirectToLandingUnlessEntryAllowed()) {
    // No game boots (the page is leaving for the menu): the caller must not read the game's database, which would create it.
    return false;
  }

  // Shown until the game is ready: the database reset, the hamlets and the scene all happen under it.
  loaderManager.show('Préparation de la partie…');

  // Map mode: session is runtime SoT. Write only on explicit menu entry (consumeBootMode).
  const bootMode = consumeBootMode();
  // Any menu choice but a reload of a saved game starts from an empty database.
  const startsFromScratch = bootMode !== null && bootMode !== 'load';
  // A menu choice of a new game (new, tutorial, mission, editor, prefab) starts from a database of its own: whatever stands is deleted (a game left by the door left
  // none, a tab closed on a game left its own), and a new one is created here, under the loader, which says so. A reload opens the game's database as it is.
  if (startsFromScratch) {
    loaderManager.setStep('Suppression des données de la partie précédente…');
    await deleteGameDatabase();
    loaderManager.setStep('Création de la base de données de la partie…');
    await createEmptyGameDatabase();
  } else {
    await waitForDatabaseReady();
  }
  if (bootMode !== null) {
    setGameMode(gameModeFromBootMode(bootMode));
  }
  let prefabCitySize = null;
  if (bootMode === 'prefab') {
    // The starter prefab is a development tool (its menu button exists on localhost only): the production build does not ship it. `import.meta.env.DEV`
    // is a constant of the build, so the block under it, with the import of the prefab and its data, is dropped from the production code.
    if (import.meta.env.DEV) {
      const { loadPrefab, START_PREFAB_ID } = await import('../../../shared/prefabs/prefabCatalog.js');
      loaderManager.setStep('Chargement de la sauvegarde…');
      const prefab = await loadPrefab(START_PREFAB_ID);
      await importPrefab(prefab);
      prefabCitySize = prefab.citySize;
    } else {
      throw new Error(PREFAB_DEV_ONLY);
    }
  }

  // Before any context is built: the game's calendar is loaded here (frozen from the pre-game choice on a new game).
  loaderManager.setStep('Chargement du calendrier…');
  await initGameCalendar();
  await initGameLoseMode();
  // The road of the quick button is the game's: the first one until the player takes another
  showQuickRoadTool((await readGameQuickRoad()) ?? entryRoadTool());
  // The hamlets exist before any reader runs (the treasury and the panels file their rows under the active hamlet).
  // A new game starts at the starting hamlet; a reload keeps the hamlet its URL names.
  const isNewGame = isFreshGameIntent();
  loaderManager.setStep('Création des hameaux…');
  const activeHamletId = await ensureHamletCatalog({
    requestedId: isNewGame ? null : parseGameHamletPath(window.location.pathname),
  });
  // The address names the active hamlet before the game exists: the game never starts on a bare /game.
  if (parseGameHamletPath(window.location.pathname) !== activeHamletId) {
    window.history.replaceState(null, '', `/game/${activeHamletId}`);
  }
  if (parseGameHamletPath(window.location.pathname) !== activeHamletId) {
    throw new Error(`[bootstrap] the address does not name the active hamlet ${activeHamletId}: the game does not start`);
  }

  const selectionResult = resolveBootSelection(bootMode ?? 'new', prefabCitySize);
  if (!Number.isInteger(selectionResult.size) || selectionResult.size <= 0) {
    throw new Error(`[bootstrap] the boot selection "${selectionResult.action}" gives no city size`);
  }
  let selectedCitySize = selectionResult.size;

  if (selectionResult.mapLayoutId) {
    setMissionMapLayoutId(selectionResult.mapLayoutId);
    try {
      const layout = await loadEditorMapLayout(
        getEditorMapRepository(),
        selectionResult.mapLayoutId
      );
      selectedCitySize = layout.citySize;
    } catch (error) {
      console.error('[Bootstrap] Failed to resolve custom map size:', error);
    }
  }

  // An editor opened on a map chosen in the editor menu is created at that map's size (an invalid map stops the boot, saying why)
  const editorMap = bootMode === 'editor' ? peekPendingEditorMap() : null;
  if (editorMap) {
    selectedCitySize = readEditorMapDocument(editorMap).citySize;
  }

  // The size of the map belongs to the game: frozen when the game is created (the menu's choice), read back when it is reloaded — a reload has
  // no menu choice, and the default size was put over a city of another size.
  if (startsFromScratch) {
    await writeGameCitySize(selectedCitySize);
    // Before any setting is written: what the game starts with follows from it. A mission's card says it (a missing choice throws); the other starts are guided.
    await writeGameDifficulty(bootMode === 'mission' ? getChosenDifficulty() : GUIDED_DIFFICULTY);
    clearChosenDifficulty();
  } else {
    selectedCitySize = await readGameCitySize();
  }
  persistCitySize(selectedCitySize);
  const multiplayerEnabled = selectionResult.multiplayer || false;
  const playerPseudo = selectionResult.pseudo || null;

  loaderManager.setStep('Mise en place de la ville…');
  const gameSession = getOrCreateGameSessionContext();
  const game = createGame(gameSession, assetManager, selectedCitySize);

  bindSessionRuntime({ game });

  // Dev only: console commands that hand a diagnostic to the dev server (see composition/devDiagnostics.js).
  if (import.meta.env.DEV) {
    import('../../../composition/devDiagnostics.js').then(({ registerDevDiagnostics }) =>
      registerDevDiagnostics({ getScene: () => game.scene })
    );
  }

  if (
    multiplayerEnabled &&
    playerPseudo &&
    (selectionResult.action === 'create' || selectionResult.action === 'join')
  ) {
    try {
      const { getMultiplayerManager } = await import('../../../infrastructure/multiplayer/MultiplayerManager.js');
      const multiplayerManager = getMultiplayerManager(game, game.scene);

      const action = selectionResult.action;
      let roomIdOrCitySize;
      let roomName = null;
      if (action === 'join' && selectionResult.roomId) {
        roomIdOrCitySize = selectionResult.roomId;
      } else if (action === 'create') {
        roomIdOrCitySize = selectedCitySize;
        roomName = selectionResult.roomName || null;
      }

      const getWebSocketUrl = (await import('../../../config/websocket.js')).default;
      const wsUrl = getWebSocketUrl();

      await multiplayerManager.enable(wsUrl, playerPseudo, roomIdOrCitySize, action, roomName);
      bindSessionRuntime({ multiplayerManager });
      registerAppService('multiplayerManager', multiplayerManager);
    } catch (error) {
      console.error('[Multiplayer] Erreur d\'activation:', error);
    }
  }

  const sessionApi = getSessionApi();
  if (!sessionApi) {
    throw new Error('sessionApi is not bound after createGame');
  }
  await sessionApi.accounting.ensureCustomsDuties();
  // The federation's monetary policy (one policy rate and one reserve ratio for every State), held once for the game.
  await sessionApi.accounting.ensureFederalMonetaryPolicy();
  // Every hamlet carries its fiscal rates (written once, at creation): a hamlet unlocked later already has them.
  for (const hamlet of await listHamlets()) {
    await sessionApi.accounting.ensureHamletFiscalRates(hamlet.id);
  }

  const popupManager = getSessionPopupManager();
  const panelDeps = {
    accounting: sessionApi.accounting,
    construction: sessionApi.construction,
    housing: sessionApi.housing,
    supply: sessionApi.supply,
    parcels: sessionApi.parcels,
    employment: sessionApi.employment,
    intelligence: sessionApi.intelligence,
    trade: getSessionService('trade') ?? null,
    popupManager,
    gameStore: gameSession,
    getCity: () => game.city ?? null,
  };

  initJournalPopup(panelDeps);
  initCarteVillePopup(panelDeps);
  initLoansPopup({
    accounting: sessionApi.accounting,
    trade: getSessionService('trade') ?? null,
    popupManager,
    updateTreasuryDisplay: async () => {
      const { funds } = await sessionApi.accounting.getSpendableFunds();
      updateSessionDisplayedFunds(funds);
    },
  });
  initLoanPaymentSystem({
    bindProcessLoanPayments: (fn) => bindSessionRuntime({ processLoanPayments: fn }),
    registerHandler: registerAppFunction,
  });
  initBudgetPulseHud({ accounting: sessionApi.accounting });
  initCityLevelsHud({ housing: sessionApi.housing, accounting: sessionApi.accounting, supply: sessionApi.supply });
  initSupplyTraceabilityPopup({ supply: sessionApi.supply });
  initSupplyBalancePopup({ supply: sessionApi.supply, housing: sessionApi.housing, popupManager });
  initEconomyPopup({ supply: sessionApi.supply, accounting: sessionApi.accounting, popupManager });

  if (sessionApi.intelligence) {
    initTutorialHistory({ intelligence: sessionApi.intelligence, popupManager });
    // A partner city's gift is open to an answer until the player has given one (the dépêche's button accepts, its choice refuses).
    const gift = await sessionApi.accounting.getBenefactorGift();
    let giftOffered = !gift || gift.status === 'offered';
    initNewsEventModal({
      intelligence: sessionApi.intelligence,
      isGiftOffered: () => giftOffered,
      answerGift: (accept) => {
        giftOffered = false;
        void sessionApi.accounting.answerBenefactorGift({ accept });
      },
      getGameTime,
      popupManager,
      registerAppService,
      // A dépêche's button that offers a building to place: the tool is lit in the toolbar and put in hand.
      activateBuildTool: (toolId) => {
        if (isRoadType(toolId)) showQuickRoadTool(toolId);
        activateBuildToolButton(toolId);
        game.setActiveToolId(toolId);
      },
      // Whether the hamlet already has that building: a button offering to place it has nothing left to offer.
      isBuilt: (toolId) => (getSessionCity()?.tiles ?? []).some((column) => (column ?? []).some((tile) => tile?.buildingId === toolId)),
    });
  }

  // A new game opens with a prelude at turn 0, before the first day: the founder's story (the tutorial's, when the player chose it), then the
  // dépêche of the treasure found on the way, which is the city's starting funds. The game's clock and construction were held at boot
  // (bootTreasuryHud); the funds show, and day 1 starts, once the player has read both. (A saved game or the starter city has funds of its
  // own: no prelude.)
  if (isNewGame) {
    const announcesGift = bootMode !== 'prefab' && !isEditorMode() && Boolean(sessionApi.intelligence);
    (async () => {
      await awaitTreasuryReady();
      await game.whenSceneReady();
      const { funds } = await sessionApi.accounting.getTreasurySnapshot();
      if (bootMode === 'tutorial') {
        // The loader is fading out (see the scene's gate): the story opens once it is gone.
        await new Promise((resolve) => setTimeout(resolve, 800));
        const tutorial = getTutorialManager();
        if (!tutorial?.waitForClose || !invokeStartTutorial()) {
          throw new Error('[prelude] the founder story could not be opened: the tutorial panel is not ready');
        }
        await tutorial.waitForClose();
      }
      if (announcesGift) {
        await sessionApi.intelligence.announceMilestone({ milestoneId: 'starting-fortune', turn: getGameTime(), params: { amountLabel: formatEuro(funds) } });
        await presentIncomingNewsEvents();
        await waitForNewsModalClosed();
      }
      updateSessionDisplayedFunds(funds);
    })().then(endOpening, failOpening);
  }

  // The administrator panel's sections are their own chunk (loaded here, with the session, not with the page): the game's chunk stays under the size limit
  const { initAdminSections } = await import('../admin/initAdminSections.js');
  await initAdminSections({
    ...panelDeps,
    employment: sessionApi.employment,
    intelligence: sessionApi.intelligence,
    gameplay: sessionApi.gameplay,
    land: getSessionService('land'),
    registerAppService,
    registerAppFunction,
    updateDisplayedFunds,
    getGameTime,
  });

  bindObjectivesHistoryDeps({
    accounting: sessionApi.accounting,
    getObjectivesManager,
    registerAppService,
  });

  initObjectivesPanel({
    accounting: sessionApi.accounting,
    pauseGame,
    playGame,
    registerAppService,
    registerAppFunction,
    getObjectivesTracker,
    getObjectivesHistory,
    getObjectivesManager,
    invokeStartObjectives,
  });
  initTutorialPanel({
    pauseGame,
    playGame,
    registerAppService,
    registerAppFunction,
    getTutorialManager,
    invokeStartTutorial,
  });

  if (isEditorMode()) {
    applyEditorModeUi();
    pauseGame();
  }

  registerAppFunction('generateCarteVille', generateCarteVille);
}
