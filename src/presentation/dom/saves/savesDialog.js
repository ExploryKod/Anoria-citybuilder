/**
 * The saved games: a list to load from, or to save into. Each can be renamed and deleted (the bin, hit twice); saving writes a new one under a
 * name, or over one already there.
 */
import { createSave, deleteSave, listSaves, overwriteSave, renameSave } from '../../../composition/savesApi.js';
import { button, confirmButton, element, openDialog } from './dialog.js';

const when = (updated) => new Date(updated).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });

/**
 * @param {object} params
 * @param {(save: { id: string, name: string }) => Promise<void>} [params.onLoad] load mode: opens the chosen game
 * @param {() => Promise<{ turn: number, data: object }>} [params.capture] save mode: the game to write
 * @returns {Promise<boolean>} closed: whether a game was saved
 */
export async function openSaves({ onLoad, capture }) {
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

  const write = async (id, name) => {
    const { turn, data } = await capture();
    if (id) await overwriteSave(id, turn, data);
    else await createSave(name, turn, data);
    saved = true;
    view.close();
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
      element('small', { textContent: `Jour ${save.turn} · ${when(save.updated)}` }));
    const act = capture
      ? confirmButton('Écraser', 'Confirmer ?', () => void run(() => write(save.id)))
      : button('Charger', () => void run(() => onLoad(save)), 'saves-dialog__primary');
    const remove = confirmButton('🗑', 'Supprimer ?', () => void run(async () => {
      await deleteSave(save.id);
      await refresh();
    }, 'Sauvegarde supprimée.'), { className: 'saves-list__delete', title: `Supprimer « ${save.name} »` });
    row.append(label, act, button('Renommer', () => rename(save, row)), remove);
    return row;
  };

  async function refresh() {
    const saves = await listSaves();
    list.replaceChildren(...(saves.length ? saves.map(rowOf) : [element('li', { textContent: 'Aucune sauvegarde.' })]));
  }

  if (capture) {
    const input = element('input', { type: 'text', maxLength: 60, required: true, placeholder: 'Nom de la sauvegarde', ariaLabel: 'Nom de la sauvegarde' });
    const form = element('form', { className: 'saves-new' }, input, element('button', { type: 'submit', textContent: 'Nouvelle sauvegarde', className: 'saves-dialog__primary' }));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      void run(() => write(null, input.value));
    });
    view.body.append(form);
  }
  view.body.append(list, button('Retour', view.close));
  await run(refresh);
  await view.closed;
  return saved;
}
