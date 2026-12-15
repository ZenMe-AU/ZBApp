import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, cp, lstat, mkdtemp, readdir, readFile, rename, rm } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { join, relative } from 'node:path';

const root = import.meta.dirname;
const source = join(root, '.data');
const snapshot = join(root, 'demo-lancedb');
const pathspec = ':(top)module/QFF/QFFRepository/demo-lancedb';
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });

async function listening(host, port) {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host, port });
    socket.setTimeout(2000);
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('timeout', () => { socket.destroy(); reject(new Error(`Cannot verify ${host}:${port}.`)); });
    socket.once('error', error => {
      if (['ECONNREFUSED', 'EADDRNOTAVAIL', 'ENETUNREACH', 'EAFNOSUPPORT'].includes(error.code)) resolve(false);
      else reject(error);
    });
  });
}

async function checkPorts() {
  for (const port of [7181, 7182]) {
    for (const host of ['127.0.0.1', '::1']) {
      if (await listening(host, port)) throw new Error(`Port ${port} is in use. Stop all dataset writers before exporting.`);
    }
  }
}

async function files(dir, base = dir) {
  const result = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Symbolic links are not allowed in the dataset: ${path}`);
    if (entry.isDirectory()) result.push(...await files(path, base));
    else if (entry.isFile()) result.push(relative(base, path));
    else throw new Error(`Unsupported dataset entry: ${path}`);
  }
  return result.sort();
}

async function digest(dir, names) {
  const hash = createHash('sha256');
  for (const name of names) {
    const content = await readFile(join(dir, name));
    hash.update(JSON.stringify([name, content.length])).update(content);
  }
  return hash.digest('hex');
}

async function main() {
  if (process.argv.length !== 3 || process.argv[2] !== '--confirm-fixtures-and-stopped') {
    throw new Error('Stop all writers and verify the full dataset and history are safe to commit, then pass --confirm-fixtures-and-stopped.');
  }
  await checkPorts();
  if (git('status', '--porcelain', '--untracked-files=all', '--', pathspec).trim()
      || git('ls-files', '--others', '--ignored', '--exclude-standard', '--', pathspec).trim()) {
    throw new Error('The demo snapshot has existing changes or ignored files. Preserve them before exporting.');
  }
  const names = await files(source);
  if (!names.includes('.embedding-jobs.json') || !names.some(name => name.endsWith('.manifest'))) {
    throw new Error('The local dataset is missing its index state or LanceDB manifests.');
  }
  const before = await digest(source, names);
  const temp = await mkdtemp(join(root, '.demo-export-'));
  const staged = join(temp, 'snapshot');
  const backup = join(temp, 'previous');
  let replaced = false;
  let committed = false;
  try {
    await cp(source, staged, { recursive: true, dereference: false });
    await copyFile(join(snapshot, '.gitattributes'), join(staged, '.gitattributes'));
    await checkPorts();
    if (JSON.stringify(await files(source)) !== JSON.stringify(names) || await digest(source, names) !== before
        || await digest(staged, names) !== before) {
      throw new Error('The dataset changed during export. Stop all writers and retry.');
    }
    if (!(await lstat(snapshot)).isDirectory()) throw new Error('The demo snapshot is not a directory.');
    await rename(snapshot, backup);
    try { await rename(staged, snapshot); }
    catch (error) { await rename(backup, snapshot); throw error; }
    replaced = true;
    git('add', '-A', '--', pathspec);
    if (!git('diff', '--cached', '--name-only', '--', pathspec).trim()) {
      console.log('The demo snapshot is already current; nothing to commit.');
      committed = true;
      return;
    }
    console.log(git('commit', '--only', '-m', 'Update QFF demo dataset\n\nCo-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>', '--', pathspec));
    committed = true;
  } finally {
    if (!replaced || committed) await rm(temp, { recursive: true, force: true });
    else console.error(`Export failed after updating the snapshot. Previous snapshot retained at ${backup}; inspect Git status before retrying.`);
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
