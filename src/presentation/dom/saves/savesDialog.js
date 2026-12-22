/**
 * The saved games: a list to load from, or to save into. Each can be renamed and deleted (the bin, hit twice); saving writes a new one under a
 * name, or over one already there.
 */
import { accountLimits, createSave, deleteSave, inMegabytes, listSaves, overwriteSave, renameSave } from '../../../composition/savesApi.js';
import { button, confirmButton, element, lonelyButton, openDialog } from './dialog.js';

const when = (updated) => new Date(updated).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });

/**
 * @param {object} params
 * @param {(save: { id: string, name: string }) => Promise<void>} [params.onLoad] load mode: opens the chosen game
 * @param {() => Promise<{ turn: number, data: object }>} [params.capture] save mode: the game to write
 * @param {boolean} [params.leaveAfter] save mode: the player is leaving, so the window closes once the game is saved; otherwise it stays open
 * @returns {Promise<boolean>} closed: whether a game was saved
 */
export async function openSaves({ onLoad, capture, leaveAfter = false }) {
  const view = openDialog(capture ? 'Sauvegarder' : 'Charger une partie');
  const list = element('ul', { className: 'saves-list' });
  let saved = false;
  let busy = false;

  /** One action at a time; what fails is said in the dialog. */
  const run = async (work, done = '') => {
    if (busy) return;
    busy = true;
    view.status('En cours…');
    try {
      await work();
      view.status(done);
    } catch (error) {
      console.error('[saves]', error);
      view.status(error.message);
    } finally {
      busy = false;
    }
  };

  const quota = element('p', { className: 'saves-dialog__quota' });
  const fill = element('span');
  const gauge = element('div', { className: 'saves-gauge', role: 'meter', ariaLabel: 'Place occupée sur le serveur' }, fill);
  const room = element('p', { className: 'saves-dialog__quota' });
  /** The place taken on the server by the saved games of every account. */
  const showRoom = ({ used, total }) => {
    const share = Math.min(used / total, 1);
    fill.style.width = `${share * 100}%`;
    gauge.dataset.level = share >= 0.9 ? 'full' : share >= 0.7 ? 'high' : 'low';
    gauge.setAttribute('aria-valuemin', '0');
    gauge.setAttribute('aria-valuemax', '100');
    gauge.setAttribute('aria-valuenow', String(Math.round(share * 100)));
    room.textContent = `Serveur : ${inMegabytes(used)} occupés sur ${inMegabytes(total)}, reste ${inMegabytes(Math.max(total - used, 0))}.`;
  };
  let limits = null;
  let newSave = null;
  let nameInput = null;

  const write = async (id, name) => {
    const { turn, data } = await capture();
    // Said here, before the game is sent for nothing.
    const size = new Blob([JSON.stringify({ name, turn, data })]).size;
    if (size > limits.saveBytes) throw new Error(`Cette partie pèse ${inMegabytes(size)} : ce compte ne garde pas de sauvegarde de plus de ${inMegabytes(limits.saveBytes)}. Elle reste dans ce navigateur.`);
    if (id) await overwriteSave(id, turn, data);
    else await createSave(name, turn, data);
    saved = true;
    // Saving to carry on playing: the player stays on this list, which shows the new save. Saving to leave: nothing more to do here.
    if (leaveAfter) {
      view.close();
      return;
    }
    if (nameInput) nameInput.value = '';
    await refresh();
  };

  const rename = (save, row) => {
    const input = element('input', { type: 'text', value: save.name, maxLength: 60, required: true, ariaLabel: 'Nouveau nom' });
    const form = element('form', { className: 'saves-list__rename' }, input, element('button', { type: 'submit', textContent: 'Valider' }));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      void run(async () => {
        await renameSave(save.id, input.value);
        await refresh();
      }, 'Sauvegarde renommée.');
    });
    row.replaceChildren(form);
    input.focus();
  };

  const rowOf = (save) => {
    const row = element('li');
    const label = element('span', { className: 'saves-list__name' },
      element('strong', { textContent: save.name }),
      element('small', { textContent: `Jour ${save.turn} · ${when(save.updated)} · ${inMegabytes(save.size)}` }));
    const act = capture
      ? confirmButton('Écraser', 'Confirmer ?', () => void run(() => write(save.id), 'Partie sauvegardée.'))
      : button('Charger', () => void run(() => onLoad(save)), 'saves-dialog__primary');
    // No label: the bin is an icon (saves.css), the words show only while it waits for the second hit.
    const remove = confirmButton('', 'Supprimer ?', () => void run(async () => {
      await deleteSave(save.id);
      await refresh();
    }, 'Sauvegarde supprimée.'), { className: 'saves-list__delete', title: `Supprimer « ${save.name} »` });
    row.append(label, act, button('Renommer', () => rename(save, row)), remove);
    return row;
  };

  async function refresh() {
    limits = await accountLimits();
    const { saves, storage } = await listSaves();
    showRoom(storage);
    const full = saves.length >= limits.saves;
    quota.textContent = `${saves.length} sauvegarde${saves.length > 1 ? 's' : ''} sur ${limits.saves}, de ${inMegabytes(limits.saveBytes)} au plus chacune.`
      + (full && capture ? ' Limite atteinte : écrasez-en une ou supprimez-en une.' : '');
    for (const control of newSave?.elements ?? []) control.disabled = full;
    list.replaceChildren(...(saves.length ? saves.map(rowOf) : [element('li', { textContent: 'Aucune sauvegarde.' })]));
  }

  if (capture) {
    const input = element('input', { type: 'text', maxLength: 60, required: true, placeholder: 'Nom de la sauvegarde', ariaLabel: 'Nom de la sauvegarde' });
    const form = element('form', { className: 'saves-new' }, input, element('button', { type: 'submit', textContent: 'Nouvelle sauvegarde', className: 'saves-dialog__primary' }));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      void run(() => write(null, input.value), 'Partie sauvegardée.');
    });
    view.body.append(form);
    newSave = form;
    nameInput = input;
  }
  view.body.append(quota, list, gauge, room, lonelyButton('Retour', view.close));
  await run(refresh);
  await view.closed;
  return saved;
}
