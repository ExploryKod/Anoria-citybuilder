import {
  STORY_MISSIONS,
  OPEN_MISSIONS,
  getMissionById,
  isOpenMission,
} from './missionCatalog.js';
import { createProfilePanel } from './profilePanel.js';
import { html } from '../../dom/shell/safeHtml.js';
import {
  setBootMode,
  setMissionId,
  setProfileName,
} from '../site/bootSession.js';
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
const startBtn = document.getElementById('mission-start-btn');

/** @type {import('../../../contexts/world-layout/domain/EditorMapLayout.js').EditorMapSummary[]} */
let mapSummaries = [];

let selectedMissionId = STORY_MISSIONS[0]?.id ?? '';
/** Carte choisie pour la mission open (public/maps), indépendante de l'id mission. */
let selectedMapLayoutId = null;

const profiles = createProfilePanel(() => updateStartButtonState());

function getSelectedMission() {
  return getMissionById(selectedMissionId);
}

function updateStartButtonState() {
  if (!startBtn) return;
  const openReady = !isOpenMission(getSelectedMission()) || Boolean(selectedMapLayoutId);
  startBtn.disabled = !profiles.selected() || !openReady;
}

function selectMapLayout(mapId) {
  selectedMapLayoutId = mapId;
  renderDetail(getSelectedMission());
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

function renderDetail(mission) {
  if (!detailEl) return;

  const myMapHtml = isOpenMission(mission)
    ? renderMyMapSection(selectedMapLayoutId)
    : '';

  detailEl.innerHTML = html`
    <div class="missions-detail-header">
      <div class="missions-preview" aria-hidden="true">${mission.previewEmoji}</div>
      <div class="missions-detail-titles">
        <h2>${mission.name}</h2>
        <p class="missions-detail-subtitle">${mission.title}</p>
      </div>
    </div>
    <ul class="missions-meta">
      <li>Taille de la cité : <strong>${mission.citySize} × ${mission.citySize}</strong></li>
    </ul>
    <div class="mission-profile" id="mission-profile"></div>
    ${myMapHtml}
  `;

  profiles.mount(document.getElementById('mission-profile'));

  if (isOpenMission(mission)) {
    bindMyMapPanel();
  }

  updateStartButtonState();
}

function renderMissionList() {
  if (!listEl) return;

  const storyItems = STORY_MISSIONS.map((mission) => html`
    <li
      class="missions-list-item${mission.id === selectedMissionId ? ' is-selected' : ''}"
      data-id="${mission.id}"
      role="button"
      tabindex="0"
    >${mission.name}</li>
  `);

  const openItems = OPEN_MISSIONS.map((mission) => html`
    <li
      class="missions-list-item${mission.id === selectedMissionId ? ' is-selected' : ''}"
      data-id="${mission.id}"
      role="button"
      tabindex="0"
    >${mission.name}</li>
  `);

  listEl.innerHTML = html`
    <li class="missions-list-section" aria-hidden="true">Missions scénarisées</li>
    ${storyItems}
    <li class="missions-list-section" aria-hidden="true">Open mission</li>
    ${openItems}
  `;

  listEl.querySelectorAll('.missions-list-item').forEach((item) => {
    item.addEventListener('click', () => selectMission(item.dataset.id));
    item.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        selectMission(item.dataset.id);
      }
    });
  });
}

function selectMission(id) {
  if (!id) return;
  selectedMissionId = id;
  if (!isOpenMission(getMissionById(id))) {
    selectedMapLayoutId = null;
  }
  renderMissionList();
  renderDetail(getSelectedMission());
}

async function refreshMaps() {
  mapSummaries = await loadAvailableEditorMaps();
  if (selectedMapLayoutId && !mapSummaries.some((m) => m.id === selectedMapLayoutId)) {
    selectedMapLayoutId = null;
  }
}

function startMission() {
  const profileName = profiles.selected();
  if (!profileName) return;

  const mission = getSelectedMission();
  if (isOpenMission(mission) && !selectedMapLayoutId) {
    return;
  }

  setBootMode('mission');
  setMissionId(mission.id);
  setProfileName(profileName);
  if (isOpenMission(mission) && selectedMapLayoutId) {
    setMissionMapLayoutId(selectedMapLayoutId);
  } else {
    clearMissionMapLayout();
  }
  window.location.href = '/game';
}

if (startBtn) {
  startBtn.addEventListener('click', (e) => {
    e.preventDefault();
    startMission();
  });
}

(async () => {
  await refreshMaps();
  renderMissionList();
  selectMission(selectedMissionId);
  await profiles.load();
})();
