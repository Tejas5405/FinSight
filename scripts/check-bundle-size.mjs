#!/usr/bin/env node
/**
 * Fails if any production JS chunk exceeds the limit.
 * Pre-split baseline was ~1.24 MB for a single index chunk.
 */
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ASSETS_DIR = join(process.cwd(), 'dist', 'assets');
const MAX_BYTES = 250_000;
// Recharts is a single vendor library above 250 KB raw; keep it isolated and capped separately.
const VENDOR_EXCEPTIONS = [{ match: /charts-vendor/, maxBytes: 500_000 }];

let files;
try {
  files = readdirSync(ASSETS_DIR).filter((name) => name.endsWith('.js'));
} catch (error) {
  console.error(`Missing ${ASSETS_DIR}. Run \`npm run build\` first.`);
  process.exit(1);
}

if (files.length === 0) {
  console.error('No JS assets found under dist/assets.');
  process.exit(1);
}

const sizes = files
  .map((name) => {
    const bytes = statSync(join(ASSETS_DIR, name)).size;
    return { name, bytes };
  })
  .sort((a, b) => b.bytes - a.bytes);

const largest = sizes[0];
for (const entry of sizes) {
  const kb = (entry.bytes / 1024).toFixed(1);
  console.log(`${kb} KB\t${entry.name}`);
}

const offenders = sizes.filter((entry) => {
  const exception = VENDOR_EXCEPTIONS.find((item) => item.match.test(entry.name));
  const limit = exception ? exception.maxBytes : MAX_BYTES;
  return entry.bytes > limit;
});

if (offenders.length > 0) {
  for (const entry of offenders) {
    const exception = VENDOR_EXCEPTIONS.find((item) => item.match.test(entry.name));
    const limit = exception ? exception.maxBytes : MAX_BYTES;
    console.error(
      `Chunk ${entry.name} is ${entry.bytes} bytes; limit is ${limit} bytes.`,
    );
  }
  process.exit(1);
}

console.log(
  `OK: app chunks are under ${(MAX_BYTES / 1024).toFixed(0)} KB (charts vendor capped separately). Largest overall: ${largest.name} ${(largest.bytes / 1024).toFixed(1)} KB.`,
);
