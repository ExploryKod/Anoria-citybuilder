import {
  ALL_MISSIONS,
  STORY_MISSIONS,
  getMissionById,
  isOpenMission,
} from './missionCatalog.js';
import { createProfilePanel } from '../profile/profilePanel.js';
import { html } from '../../dom/shell/safeHtml.js';
import {
  setBootMode,
  setMissionId,
  setProfileName,
  setChosenDifficulty,
} from '../site/bootSession.js';
import { DIFFICULTY_LEVELS, GUIDED_DIFFICULTY } from '../../../shared/gameplay/difficulty.js';
import { SERVER_STATES, switchServer } from '../../../composition/serverStatus.js';
import { startingFundsOf } from '../../../composition/difficultyOverview.js';
import {
  setMissionMapLayoutId,
  clearMissionMapLayout,
} from '../../../shared/gameplay/customMapLayout.js';
import { bootSiteChrome } from '../site/bootSiteChrome.js';
import {
  deleteEditorMapById,
  loadAvailableEditorMaps,
  renderMapGrid,
  renderMyMapSection,
  uploadEditorMapFile,
} from './mapLayoutPanel.js';

bootSiteChrome();

const listEl = document.getElementById('missions-list');
const detailEl = document.getElementById('mission-detail');
const selectEl = document.getElementById('missions-select');
const profileEl = document.getElementById('mission-profile');
const startNoteEl = document.getElementById('mission-start-note');
const startBtn = document.getElementById('mission-start-btn');
if (!listEl || !selectEl || !detailEl || !profileEl || !startNoteEl || !startBtn) {
  throw new Error('[missions] an element of the page is missing from missions.html');
}

/** @type {import('../../../contexts/world-layout/domain/EditorMapLayout.js').EditorMapSummary[]} */
let mapSummaries = [];

let selectedMissionId = STORY_MISSIONS[0]?.id ?? '';
/** Carte choisie pour la mission open (public/maps), indépendante de l'id mission. */
let selectedMapLayoutId = null;
/** The level shown ticked on the card, kept from one mission to another. */
let selectedDifficulty = GUIDED_DIFFICULTY;

const profiles = createProfilePanel({ host: profileEl, onChange: () => updateStart() });

function getSelectedMission() {
  return getMissionById(selectedMissionId);
}

/** Why the game will not be saved, or an empty text. */
function unsaved() {
  if (!profiles.inBrowser()) return '';
  return profiles.state() === SERVER_STATES.OFFLINE ? 'Partie non sauvegardée : le serveur ne répond pas.' : 'Partie non sauvegardée : le serveur est désactivé.';
}

/** The start button, and beside it what it waits for or what the player must know before starting. */
function updateStart() {
  const mapMissing = isOpenMission(getSelectedMission()) && !selectedMapLayoutId;
  const missing = profiles.missing() || (mapMissing ? 'Choisissez une carte pour commencer.' : '');
  startBtn.disabled = missing !== '';
  const note = missing || unsaved();
  // Written again, the same words would be read aloud again.
  if (startNoteEl.textContent !== note) startNoteEl.textContent = note;
}

function selectMapLayout(mapId) {
  selectedMapLayoutId = mapId;
  renderDetail(getSelectedMission());
  // The card was drawn again: the keyboard stays on the map just chosen.
  detailEl.querySelector(`[data-map-id="${CSS.escape(mapId)}"] button`)?.focus();
}

function bindMyMapPanel() {
  const uploadInput = document.getElementById('mission-map-upload');
  const statusEl = document.getElementById('mission-map-upload-status');
  const gridEl = document.getElementById('mission-map-grid');
  const openEditorBtn = document.getElementById('mission-map-open-editor');

  openEditorBtn?.addEventListener('click', () => {
    window.location.href = '/editor';
  });

  const showStatus = (message, isError = false) => {
    if (!statusEl) return;
    statusEl.hidden = false;
    statusEl.textContent = message;
    statusEl.classList.toggle('is-error', isError);
  };

  renderMapGrid(
    gridEl,
    mapSummaries,
    selectedMapLayoutId,
    selectMapLayout,
    async (mapId) => {
      if (!window.confirm('Supprimer cette carte ?')) {
        return;
      }
      try {
        await deleteEditorMapById(mapId);
        if (selectedMapLayoutId === mapId) {
          selectedMapLayoutId = null;
        }
        await refreshMaps();
        renderDetail(getSelectedMission());
      } catch (error) {
        showStatus(
          error instanceof Error ? error.message : 'Suppression impossible',
          true
        );
      }
    }
  );

  uploadInput?.addEventListener('change', async () => {
    const file = uploadInput.files?.[0];
    uploadInput.value = '';
    if (!file) return;

    try {
      const summary = await uploadEditorMapFile(file);
      showStatus(`Carte « ${summary.name} » enregistrée.`);
      await refreshMaps();
      selectMapLayout(summary.id);
    } catch (error) {
      showStatus(
        error instanceof Error ? error.message : 'Téléversement impossible',
        true
      );
    }
  });
}

function bindDifficulty() {
  const summary = document.getElementById('mission-difficulty-summary');
  const show = () => {
    const funds = startingFundsOf(selectedDifficulty).toLocaleString('fr-FR');
    summary.textContent = `${DIFFICULTY_LEVELS.find((level) => level.id === selectedDifficulty).summary} Trésorerie de départ : ${funds} €.`;
  };
  for (const input of detailEl.querySelectorAll('input[name="difficulty"]')) {
    input.checked = input.value === selectedDifficulty;
    input.addEventListener('change', () => {
      selectedDifficulty = input.value;
      show();
    });
  }
  show();
}

/** What the land is, in a few words: the map's own size for a mission played on a map of the player's. */
function factsOf(mission) {
  if (!isOpenMission(mission)) return [mission.land, `${mission.citySize} × ${mission.citySize} cases`];
  const map = mapSummaries.find((summary) => summary.id === selectedMapLayoutId);
  return map ? [map.name, `${map.citySize} × ${map.citySize} cases`] : [];
}

function renderDetail(mission) {
  const facts = factsOf(mission);
  detailEl.innerHTML = html`
    <div class="missions-detail-header">
      <span class="missions-preview" aria-hidden="true">${mission.previewEmoji}</span>
      <div class="missions-detail-titles">
        <h2 id="mission-name">${mission.name}</h2>
        <p class="missions-detail-subtitle">${mission.title}</p>
      </div>
    </div>
    ${facts.length > 0 ? html`<ul class="missions-facts" aria-label="Caractéristiques">${facts.map((fact) => html`<li>${fact}</li>`)}</ul>` : ''}
    ${isOpenMission(mission) ? renderMyMapSection() : ''}
    <fieldset class="mission-difficulty">
      <legend>Niveau</legend>
      <div class="mission-difficulty__levels">
        ${DIFFICULTY_LEVELS.map((level) => html`
          <label class="mission-difficulty__level">
            <input type="radio" name="difficulty" value="${level.id}" aria-describedby="mission-difficulty-summary">
            <span>${level.label}</span>
          </label>
        `)}
      </div>
      <p class="mission-difficulty__summary" id="mission-difficulty-summary"></p>
    </fieldset>
  `;

  bindDifficulty();
  if (isOpenMission(mission)) bindMyMapPanel();
  updateStart();
}

/** Draws the two choices of a mission once: after that, only what is ticked changes. */
function renderMissionChoice() {
  listEl.innerHTML = html`${ALL_MISSIONS.map((mission) => html`
    <label class="missions-list-item">
      <input type="radio" name="mission" value="${mission.id}">
      <span>${mission.name}</span>
    </label>
  `)}`;
  selectEl.innerHTML = html`${ALL_MISSIONS.map((mission) => html`<option value="${mission.id}">${mission.name}</option>`)}`;
  listEl.addEventListener('change', (event) => selectMission(event.target.value));
  selectEl.addEventListener('change', () => selectMission(selectEl.value));
}

function selectMission(id) {
  selectedMissionId = id;
  if (!isOpenMission(getMissionById(id))) {
    selectedMapLayoutId = null;
  }
  selectEl.value = id;
  for (const input of listEl.querySelectorAll('input')) input.checked = input.value === id;
  renderDetail(getSelectedMission());
}

async function refreshMaps() {
  mapSummaries = await loadAvailableEditorMaps();
  if (selectedMapLayoutId && !mapSummaries.some((m) => m.id === selectedMapLayoutId)) {
    selectedMapLayoutId = null;
  }
}

async function startMission() {
  const profileName = profiles.selected();
  if (!profileName) return;

  const mission = getSelectedMission();
  if (isOpenMission(mission) && !selectedMapLayoutId) {
    return;
  }

  // A profile of this browser is unknown to the server: the game is computed here, as the panel says.
  if (profiles.inBrowser()) await switchServer(false);
  setBootMode('mission');
  setMissionId(mission.id);
  setProfileName(profileName);
  setChosenDifficulty(selectedDifficulty);
  if (isOpenMission(mission) && selectedMapLayoutId) {
    setMissionMapLayoutId(selectedMapLayoutId);
  } else {
    clearMissionMapLayout();
  }
  window.location.href = '/game';
}

startBtn.addEventListener('click', () => void startMission());

(async () => {
  await refreshMaps();
  renderMissionChoice();
  selectMission(selectedMissionId);
  await profiles.load();
})();
