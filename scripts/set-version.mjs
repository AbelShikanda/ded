import { readFileSync, writeFileSync } from 'node:fs';

const version = process.argv[2];
if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
  console.error(`Usage: node scripts/set-version.mjs <major.minor.patch> (received: ${version ?? 'nothing'})`);
  process.exit(1);
}

const [major, minor, patch] = version.split('.').map(Number);
const jsonFiles = ['package.json', 'apps/api/package.json', 'apps/web/package.json', 'packages/shared/package.json'];

for (const file of jsonFiles) {
  const pkg = JSON.parse(readFileSync(file, 'utf8'));
  pkg.version = version;
  writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
}

const versionFile = 'packages/shared/src/version.ts';
const source = readFileSync(versionFile, 'utf8');
const updated = source
  .replace(/export const APP_VERSION = '[^']+';/, `export const APP_VERSION = '${version}';`)
  .replace(/major: \d+,\n\s+minor: \d+,\n\s+patch: \d+,/, `major: ${major},\n  minor: ${minor},\n  patch: ${patch},`);
if (!updated.includes(`export const APP_VERSION = '${version}';`)) throw new Error('Could not update packages/shared/src/version.ts');
writeFileSync(versionFile, updated);

const lockFile = 'package-lock.json';
const lock = JSON.parse(readFileSync(lockFile, 'utf8'));
lock.version = version;
if (lock.packages?.['']) lock.packages[''].version = version;
for (const workspace of ['apps/api', 'apps/web', 'packages/shared']) {
  if (lock.packages?.[workspace]) lock.packages[workspace].version = version;
}
writeFileSync(lockFile, `${JSON.stringify(lock, null, 2)}\n`);

console.log(`Synced all workspace versions and APP_VERSION to ${version}`);
