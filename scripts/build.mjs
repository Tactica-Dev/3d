/**
 * Build the pinned Open Clutch XI source with Tactica's spectator-match patch.
 * The upstream game remains responsible for its simulation and all 3D rendering.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { gunzipSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WORK = join(ROOT, '.build');
const SOURCE = join(WORK, 'open-clutch-xi');
const SOURCE_URL = 'https://github.com/chrisguindon/open-clutch-xi.git';
const SOURCE_COMMIT = '9760ac92ff9298946f8520c92ea006dfa530d2e9';
const PATCH_B64 = join(ROOT, 'patches', 'openclutch-scripted.patch.gz.b64');

function run(command, args, cwd = ROOT) {
  execFileSync(command, args, { cwd, stdio: 'inherit', env: process.env });
}

rmSync(WORK, { recursive: true, force: true });
mkdirSync(WORK, { recursive: true });

console.log('Fetching the pinned Open Clutch XI source…');
run('git', ['clone', '--filter=blob:none', '--no-checkout', SOURCE_URL, SOURCE]);
run('git', ['fetch', '--depth=1', 'origin', SOURCE_COMMIT], SOURCE);
run('git', ['checkout', '--detach', 'FETCH_HEAD'], SOURCE);

console.log('Applying the spectator-mode and motion/rendering patch…');
const encodedPatch = readFileSync(PATCH_B64, 'utf8').trim();
const patch = gunzipSync(Buffer.from(encodedPatch, 'base64'));
const patchPath = join(WORK, 'openclutch-scripted.patch');
writeFileSync(patchPath, patch);
run('git', ['apply', '--check', patchPath], SOURCE);
run('git', ['apply', patchPath], SOURCE);

console.log('Installing the pinned dependencies and building the browser game…');
run('npm', ['ci', '--no-audit', '--no-fund'], SOURCE);
run('npm', ['run', 'build'], SOURCE);

const sourceDist = join(SOURCE, 'dist');
const publishDist = join(ROOT, 'dist');
if (!existsSync(join(sourceDist, 'index.html'))) {
  throw new Error('The upstream build did not produce dist/index.html.');
}
rmSync(publishDist, { recursive: true, force: true });
cpSync(sourceDist, publishDist, { recursive: true });

console.log('Static game ready in dist/. No server, database or background worker is required.');
