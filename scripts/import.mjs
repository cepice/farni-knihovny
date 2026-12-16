import { readFile } from 'node:fs/promises';
import { importCatalogRows } from './import-catalog-rows.mjs';

const rows = JSON.parse(await readFile(process.argv[2] ?? 'raw.json', 'utf8'));
await importCatalogRows(rows);
