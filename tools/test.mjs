// Bundles the headless bot matches and runs them.
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

mkdirSync('.tmp', { recursive: true });
await build({ entryPoints: ['tests/sim.ts'], bundle: true, platform: 'node', format: 'esm', outfile: '.tmp/sim.mjs', logLevel: 'error' });
const r = spawnSync('node', ['.tmp/sim.mjs', ...process.argv.slice(2)], { stdio: 'inherit' });
process.exit(r.status ?? 1);
