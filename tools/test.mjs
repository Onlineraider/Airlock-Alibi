// Bundles the headless bot matches and runs them.
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

mkdirSync('.tmp', { recursive: true });
function run(name, args) {
  const r = spawnSync('node', [`.tmp/${name}.mjs`, ...args], { stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
await build({ entryPoints: ['tests/roles.ts', 'tests/sim.ts'], bundle: true, platform: 'node', format: 'esm', outdir: '.tmp', outExtension: { '.js': '.mjs' }, logLevel: 'error' });
const args = process.argv.slice(2);
run('sim', args);
if (args.length < 2) run('roles', args);
