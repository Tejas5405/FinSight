import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const TWO_YEARS_MS = 2 * 365.25 * 24 * 60 * 60 * 1000;
const missing = [];
const stale = [];

function npmPackageName(name) {
  return name;
}

function pypiPackageName(spec) {
  return spec.split('==')[0].split('[')[0].trim();
}

function npmRegistryPath(name) {
  return name
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
}

async function checkNpm(name) {
  const response = await fetch(`https://registry.npmjs.org/${npmRegistryPath(name)}`);
  if (response.status === 404) {
    missing.push(`npm:${name}`);
    return;
  }
  if (!response.ok) {
    throw new Error(`npm registry lookup failed for ${name}: HTTP ${response.status}`);
  }
  const body = await response.json();
  const latest = body['dist-tags']?.latest;
  const published = latest ? body.time?.[latest] : null;
  if (published && Date.now() - Date.parse(published) > TWO_YEARS_MS) {
    stale.push(`npm:${name} last published ${published}`);
  }
}

async function checkPypi(name) {
  const response = await fetch(`https://pypi.org/pypi/${encodeURIComponent(name)}/json`);
  if (response.status === 404) {
    missing.push(`pypi:${name}`);
    return;
  }
  if (!response.ok) {
    throw new Error(`PyPI lookup failed for ${name}: HTTP ${response.status}`);
  }
  const body = await response.json();
  const version = body.info?.version;
  const files = version ? body.releases?.[version] ?? [] : [];
  const uploaded = files.map((file) => file.upload_time_iso_8601 || file.upload_time).filter(Boolean).sort().at(-1);
  if (uploaded && Date.now() - Date.parse(uploaded) > TWO_YEARS_MS) {
    stale.push(`pypi:${name} last published ${uploaded}`);
  }
}

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const npmNames = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})];
const pyNames = readFileSync(join(root, 'backend/requirements.txt'), 'utf8')
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line && !line.startsWith('#'))
  .map(pypiPackageName);

for (const name of npmNames) {
  await checkNpm(npmPackageName(name));
}
for (const name of pyNames) {
  await checkPypi(name);
}

if (stale.length) {
  console.log('Packages with no release in 2+ years:');
  for (const item of stale) console.log(` - ${item}`);
}
if (missing.length) {
  console.error('Packages that do not resolve on the public registry:');
  for (const item of missing) console.error(` - ${item}`);
  process.exit(1);
}
console.log(`Resolved ${npmNames.length} npm packages and ${pyNames.length} PyPI packages.`);
