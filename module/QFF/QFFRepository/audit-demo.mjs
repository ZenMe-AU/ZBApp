// Read-only comparison: no repository initialization, migration, seeding or writes.
import { connect } from '@lancedb/lancedb';
import { access } from 'node:fs/promises';
import { resolve } from 'node:path';
const paths = process.argv.slice(2);
if (paths.length && paths.length !== 2) throw new Error('Usage: node audit-demo.mjs [local-path demo-path]');
const [localPath, demoPath] = paths.length ? paths : ['.data', 'demo-lancedb'].map(p => resolve(import.meta.dirname, p));
async function inspect(path) {
  await access(path); // connect must not create a missing dataset.
  const db = await connect(path), tables = [];
  for (const name of (await db.tableNames()).sort()) {
    const table = await db.openTable(name);
    tables.push({ name, rows: await table.countRows(), schema: (await table.schema()).fields.map(f => [f.name, String(f.type), f.nullable]) });
  }
  const experts = (await db.tableNames()).includes('expert_configurations')
    ? (await (await db.openTable('expert_configurations')).query().toArray()).map(r => ({ id: r.expert_id, name: r.name, deleted: r.deleted, revision: r.revision })) : [];
  return { path, tables, experts };
}
const [local, demo] = await Promise.all([inspect(localPath), inspect(demoPath)]);
console.log(JSON.stringify({ local, demo, demoExpertsAbsentLocally: demo.experts.filter(d => !d.deleted && !local.experts.some(l => !l.deleted && l.id === d.id)).map(d => d.name) }, null, 2));
