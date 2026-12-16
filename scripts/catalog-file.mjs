import { randomUUID } from 'node:crypto';
import { open, readFile, rename, rm, writeFile } from 'node:fs/promises';

export async function editCatalog(path, { dryRun = false } = {}, edit) {
  const lockPath = path + '.lock';
  const lock = dryRun ? null : await open(lockPath, 'wx').catch(error => {
    if (error.code === 'EEXIST') throw new Error('Katalog právě upravuje jiný proces nebo po přerušení zůstal zamčený.');
    throw error;
  });

  try {
    const raw = await readFile(path, 'utf8').catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    const catalog = await edit(raw === null ? null : JSON.parse(raw));
    if (dryRun || !catalog) return;

    const temporary = path + '.' + randomUUID() + '.tmp';
    try {
      await writeFile(temporary, JSON.stringify(catalog), { encoding: 'utf8', flag: 'wx' });
      await rename(temporary, path);
    } finally {
      await rm(temporary, { force: true });
    }
  } finally {
    if (lock) {
      await lock.close();
      await rm(lockPath, { force: true });
    }
  }
}
