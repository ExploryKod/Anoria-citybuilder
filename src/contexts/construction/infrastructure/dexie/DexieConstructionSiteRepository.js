import db from '../../../../core/persistence/dexie/db.js';
import { requireActiveHamletId } from '../../../../core/persistence/hamlet/hamletSession.js';

/** @implements {import('../../application/ports/ConstructionSiteRepository.js').ConstructionSiteRepository} */
export class DexieConstructionSiteRepository {
  async list() {
    return db.constructionSites.where('hamletId').equals(requireActiveHamletId()).toArray();
  }

  async findById(id) {
    return db.constructionSites.get(id);
  }

  async save(site) {
    await db.constructionSites.put(site);
  }

  async update(id, fields) {
    return (await db.constructionSites.update(id, fields)) > 0;
  }

  async remove(id) {
    await db.constructionSites.delete(id);
  }
}
