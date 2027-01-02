import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const nodeBin = process.execPath;
const npmBin = join(dirname(nodeBin), process.platform === 'win32' ? 'npm.cmd' : 'npm');
const gitBin = '/usr/bin/git';

const root = process.cwd();
const backend = join(root, 'backend');
const python =
  process.env.PYTHON ||
  (process.env.CI ? 'python' : join(backend, '.venv', 'bin', 'python'));
const tmp = mkdtempSync(join(tmpdir(), 'finsight-openapi-'));
const specPath = join(tmp, 'openapi.json');

const spec = execFileSync(
  python,
  ['-c', 'import json; from main import create_app; print(json.dumps(create_app().openapi()))'],
  {
    cwd: backend,
    env: {
      ...process.env,
      APP_ENV: 'development',
      AI_PROVIDER: 'none',
      JWT_SECRET: 'dev-only-insecure-secret-replace-before-production-32chars',
    },
    encoding: 'utf8',
  }
);
writeFileSync(specPath, spec);

// openapi-typescript@7 needs the TypeScript 5 compiler API; the app itself uses TypeScript 7.
execFileSync(npmBin, ['init', '-y'], { cwd: tmp, stdio: 'ignore' });
execFileSync(
  npmBin,
  ['install', '--no-fund', '--no-audit', '--ignore-scripts', 'typescript@5.9.3', 'openapi-typescript@7.13.0'],
  { cwd: tmp, stdio: 'inherit' }
);
execFileSync(
  join(tmp, 'node_modules', '.bin', 'openapi-typescript'),
  [specPath, '-o', join(root, 'src/api/openapi.types.ts')],
  { cwd: tmp, stdio: 'inherit' }
);

execFileSync(gitBin, ['diff', '--exit-code', '--', 'src/api/openapi.types.ts'], {
  cwd: root,
  stdio: 'inherit',
});
console.log('OpenAPI types match the backend schema.');
