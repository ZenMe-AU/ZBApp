import { strict as assert } from 'node:assert';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, copyFile, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('exports and commits only a clean snapshot, preserving unrelated staged work', async () => {
  const root = await mkdtemp(join(tmpdir(), 'qff-export-test-'));
  const repo = join(root, 'module', 'QFF', 'QFFRepository');
  const snapshot = join(repo, 'demo-lancedb');
  const source = join(repo, '.data');
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  const run = (...args) => spawnSync(process.execPath, [join(repo, 'export-demo.mjs'), ...args], { cwd: root, encoding: 'utf8' });
  try {
    await mkdir(join(snapshot, 'old.lance'), { recursive: true });
    await mkdir(join(source, 'new.lance', '_versions'), { recursive: true });
    await copyFile(new URL('./export-demo.mjs', import.meta.url), join(repo, 'export-demo.mjs'));
    await writeFile(join(snapshot, '.gitattributes'), '*.lance binary\n');
    await writeFile(join(snapshot, 'old.lance', 'old'), 'old');
    await writeFile(join(source, '.embedding-jobs.json'), '{"version":1,"jobs":[],"streams":[]}');
    await writeFile(join(source, 'new.lance', '_versions', '1.manifest'), 'new');
    await writeFile(join(root, '.gitignore'), 'module/QFF/QFFRepository/.data/\n');
    await writeFile(join(root, 'other'), 'before');
    git('init', '-q');
    git('config', 'user.name', 'Test');
    git('config', 'user.email', 'test@example.invalid');
    git('add', '.');
    git('commit', '-qm', 'Initial');
    await writeFile(join(root, 'other'), 'staged');
    git('add', 'other');

    assert.notEqual(run().status, 0);
    const result = run('--confirm-fixtures-and-stopped');
    assert.equal(result.status, 0, result.stderr);
    assert.equal(await readFile(join(snapshot, 'new.lance', '_versions', '1.manifest'), 'utf8'), 'new');
    assert.equal(await readFile(join(snapshot, '.gitattributes'), 'utf8'), '*.lance binary\n');
    assert.equal(git('diff', '--cached', '--name-only').trim(), 'other');
    assert.match(git('show', '--format=%B', '--no-patch', 'HEAD'), /Co-authored-by: Copilot/);
    assert.equal(git('ls-tree', '-r', '--name-only', 'HEAD', '--', 'module/QFF/QFFRepository/demo-lancedb/old.lance').trim(), '');
    const revision = git('rev-parse', 'HEAD').trim();
    assert.equal(run('--confirm-fixtures-and-stopped').status, 0);
    assert.equal(git('rev-parse', 'HEAD').trim(), revision);

    const server = createServer();
    await new Promise((resolve, reject) => server.once('error', reject).listen(7182, '127.0.0.1', resolve));
    try {
      const busy = run('--confirm-fixtures-and-stopped');
      assert.notEqual(busy.status, 0);
      assert.match(busy.stderr, /Port 7182 is in use/);
    } finally {
      await new Promise(resolve => server.close(resolve));
    }

    await writeFile(join(snapshot, '.gitattributes'), 'changed');
    const dirty = run('--confirm-fixtures-and-stopped');
    assert.notEqual(dirty.status, 0);
    assert.match(dirty.stderr, /existing changes/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
