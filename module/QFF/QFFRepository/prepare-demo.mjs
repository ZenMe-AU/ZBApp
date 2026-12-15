// Populate only a new local demo. Never merge files into an existing LanceDB.
import { cp, mkdtemp, readdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';

const target = join(import.meta.dirname, '.data');
const existing = await readdir(target).catch(error => {
  if (error.code !== 'ENOENT') throw error;
  return [];
});
if (!existing.length && !process.env.QFF_DATASET_PATH && !process.env.WEBSITE_SITE_NAME) {
  const temp = await mkdtemp(target + '-demo-');
  try {
    await cp(join(import.meta.dirname, 'demo-lancedb'), temp, {
      recursive: true, filter: file => !file.endsWith('.gitattributes'),
    });
    await rename(temp, target);
    console.log('Initialized the local QFF demo database.');
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
