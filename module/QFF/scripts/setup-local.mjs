// Create missing local settings only. Never overwrite restored credentials or data.
import { copyFile, constants, access } from 'node:fs/promises';
const qff = new URL('../', import.meta.url);
const services = ['IdentityRepository', 'QFFRepository', 'IDT/func', 'QFFMatcher/func', 'QFFExpert/func', 'SemanticDerivation'];
for (const service of services) {
  const target = new URL(`${service}/local.settings.json`, qff);
  const template = new URL(`${service}/local.settings.json.example`, qff);
  try { await access(template); }
  catch { console.log(`${service}: no settings template; see the service README`); continue; }
  try { await copyFile(template, target, constants.COPYFILE_EXCL); console.log(`${service}: created local.settings.json`); }
  catch (error) { if (error.code === 'EEXIST') console.log(`${service}: kept existing settings`); else throw error; }
}
console.log('Next: az login, start Azurite, then start the services in HANDOFF.md.');
