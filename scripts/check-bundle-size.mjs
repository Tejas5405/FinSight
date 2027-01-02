#!/usr/bin/env node
/**
 * Fails if any production JS chunk exceeds the limit.
 * Pre-split baseline was ~1.24 MB for a single index chunk.
 */
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ASSETS_DIR = join(process.cwd(), 'dist', 'assets');
const MAX_BYTES = 700_000; // well below the previous ~1.24 MB monolith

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

if (largest.bytes > MAX_BYTES) {
  console.error(
    `Largest chunk ${largest.name} is ${largest.bytes} bytes; limit is ${MAX_BYTES} bytes.`,
  );
  process.exit(1);
}

console.log(
  `OK: largest chunk ${(largest.bytes / 1024).toFixed(1)} KB is under ${(MAX_BYTES / 1024).toFixed(0)} KB.`,
);
