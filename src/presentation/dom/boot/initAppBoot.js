import SceneAssetManager from '../../three/meshs/SceneAssetManager.js';
import {
  registerAppFunction,
  registerAppService,
  pauseGame,
  playGame,
  replayGame,
  invokeSetActiveTool,
  getTimeManager,
} from '../../../composition/sessionShell.js';
import { getSessionGame, getSessionScene } from '../../../composition/sessionRuntime.js';
import { registerActiveToolHandler } from './ActiveToolRegistration.js';
import { loadGameAssets, initButtonStateRegistry } from './AssetLoader.js';
import { bootstrapGameSession } from './GameSessionBootstrap.js';
import { initPlaybackControls } from './PlaybackControls.js';
import { initSpeedControls } from './SpeedControls.js';
import { initLeaveGame } from './LeaveGameFlow.js';
import { initToolBarBindings } from './ToolBarBindings.js';
import { initMobileToolbar } from './ToolbarShell.js';
import { initHudTimeBarMinWidth } from '../shell/hudTimeBarSizing.js';
import { initHudPopRailTabs } from '../shell/hudPopRailTabs.js';
import { initHudPopRailCollapse } from '../shell/hudPopRailCollapse.js';
import { initHudFoldGroup } from '../shell/hudFoldGroup.js';
import { initHudTopRight } from '../shell/hudTopRight.js';
import { initHelpMenu } from '../shell/helpMenu.js';
import { initHudPopRailScope } from '../shell/hudPopRailScope.js';
import { adoptHudFabDockChildren } from '../shell/hudFabDock.js';
import { initCheatCodePrompt } from '../shell/CheatCodePrompt.js';
import { initCompactToolbar, close as closeBuildBar } from '../tools/CompactToolbar.js';
import {
  initConstructionMode,
  enterConstructionMode,
  exitConstructionMode,
  isConstructionModeActive,
} from '../tools/ConstructionMode.js';
import { initHamletSwitcher } from '../hamlets/hamletSwitcher.js';
import { initBottomModeRadio } from '../tools/BottomModeRadio.js';
import { initBuildToolHoverPreview } from '../tools/BuildToolHoverPreview.js';
import { initEditorNatureToolbar } from '../editor/EditorNatureToolbar.js';
import { initMobileClickStateFab } from '../tools/MobileClickStateFab.js';
import { initMissingTooltips, observeMissingTooltips } from './TooltipTitles.js';
import { bindToolPanelDeps } from '../tools/ToolPanel.js';
import { bindPopupManagerDeps, popupManager } from '../shell/PopupManager.js';
import { buttonStateManager } from '../shell/ButtonStateManager.js';
import '../shell/EventBlocker.js';
import { initParametersPanel } from '../parametres/ParametersPanel.js';
import { initMapFiltersPanel } from '../filters/MapFiltersPanel.js';
import { mountCookieConsent } from '../../pages/site/mountCookieBanner.js';

export async function initAppBoot() {
  const assetManager = new SceneAssetManager();

  bindPopupManagerDeps({ pauseGame, playGame });

  registerActiveToolHandler({
    registerAppFunction,
    popupManager,
    getGame: getSessionGame,
  });
  await loadGameAssets(assetManager);
  initButtonStateRegistry(buttonStateManager);
  bindToolPanelDeps({
    popupManager,
    buttonStateManager,
    playGame,
    invokeSetActiveTool,
  });
  initPlaybackControls({
    popupManager,
    pauseGame,
    playGame,
    replayGame,
    getScene: getSessionScene,
  });
  initSpeedControls({ getGame: getSessionGame });
  initLeaveGame({ pauseGame, playGame });
  initToolBarBindings({
    buttonStateManager,
    invokeSetActiveTool,
  });
  initCompactToolbar({
    invokeSetActiveTool,
    buttonStateManager,
  });
  initConstructionMode({
    // The hammer starts the mode, or ends it (the build bar goes with it)
    onToggle: () => {
      if (isConstructionModeActive()) {
        closeBuildBar();
        exitConstructionMode();
      } else {
        enterConstructionMode();
      }
    },
  });
  initHamletSwitcher({ getGame: getSessionGame });
  initBottomModeRadio({ getGame: getSessionGame });
  initBuildToolHoverPreview();
  initEditorNatureToolbar({ invokeSetActiveTool });
  initMobileClickStateFab({ invokeSetActiveTool });
  initHudTimeBarMinWidth();
  initMobileToolbar();
  initHudPopRailTabs();
  initHudPopRailCollapse();
  initHudTopRight();
  initHelpMenu();
  initHudFoldGroup({
    rootSelector: '.hud-side-actions',
    toggleId: 'hud-side-actions-toggle',
    storageKey: 'anoria.hudSideActionsCollapsed',
    foldedLabel: 'Ouvrir les outils',
    unfoldedLabel: 'Réduire les outils',
    foldedOnTouch: true,
    openerIds: ['map-filters-btn', 'help-menu-btn'],
  });
  initHudFoldGroup({
    rootSelector: '.legend-btns-container--mobile',
    toggleId: 'hud-build-row-toggle',
    storageKey: 'anoria.hudBuildRowCollapsed',
    foldedLabel: 'Ouvrir la barre de construction',
    unfoldedLabel: 'Réduire la barre de construction',
    foldedOnTouch: false,
    // The menus it opens (construction bar, hamlets) would be left floating with no opener in sight
    openerIds: ['toolbar-mobile-toggle', 'hamlet-switcher-btn'],
    scrollArrowId: 'hud-build-row-next',
    exclusiveWith: 'hud-actions-toggle',
  });
  initHudFoldGroup({
    rootSelector: '.hud-actions',
    toggleId: 'hud-actions-toggle',
    storageKey: 'anoria.hudActionsCollapsed',
    foldedLabel: 'Ouvrir la barre de commandes',
    unfoldedLabel: 'Réduire la barre de commandes',
    foldedOnTouch: false,
    scrollArrowId: 'hud-actions-next',
    exclusiveWith: 'hud-build-row-toggle',
  });
  initHudPopRailScope();
  const parametersPanel = initParametersPanel({
    pauseGame,
    playGame,
    registerAppService,
    getTimeManager,
    getGame: getSessionGame,
    getScene: getSessionScene,
  });
  const redirected = (await bootstrapGameSession(assetManager)) === false;
  if (!redirected) await parametersPanel.showGameCalendar();
  initCheatCodePrompt();
  initMapFiltersPanel({
    getScene: getSessionScene,
  });
  initMissingTooltips();
  observeMissingTooltips();
  await mountCookieConsent();
  adoptHudFabDockChildren();
}
