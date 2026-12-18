/** `pnpm catalog:export`: writes the simulation's catalogs to catalogs/anoria-catalogs.json (see catalogExport.js). */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCatalogExport } from './catalogExport.js';

const target = fileURLToPath(new URL('../../catalogs/anoria-catalogs.json', import.meta.url));
const document = buildCatalogExport();
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, `${JSON.stringify(document, null, 2)}\n`);
console.log(`${Object.keys(document.catalogs).length} catalogs (version ${document.version}) written to ${target}`);
