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

// DOM typings allow HTMLElement.hidden to be boolean or the special
// "until-found" value. Treat either as the current hidden state, then write a
// strict boolean back to the element. This keeps the spectator menu handler
// compatible with the current TypeScript DOM library.
const uiPath = join(SOURCE, 'src', 'ui', 'ui.ts');
let uiSource = readFileSync(uiPath, 'utf8');
const cameraMenuMethod = 'private setCameraMenuOpen(open: boolean): void {';
if (uiSource.includes(cameraMenuMethod)) {
  uiSource = uiSource.replace(
    cameraMenuMethod,
    'private setCameraMenuOpen(open: boolean | string): void { const isOpen = Boolean(open);'
  );
  uiSource = uiSource.replace(
    'this.hudRefs.cameraMenu.hidden = !open;',
    'this.hudRefs.cameraMenu.hidden = !isOpen;'
  );
  uiSource = uiSource.replace(
    "?.setAttribute('aria-expanded', String(open));",
    "?.setAttribute('aria-expanded', String(isOpen));"
  );
  writeFileSync(uiPath, uiSource);
} else if (!uiSource.includes('private setCameraMenuOpen(open: boolean | string): void {')) {
  throw new Error('The spectator camera menu handler was not found; refusing to publish an unverified camera patch.');
}

console.log('Applying the Tactica realism and animation-import upgrades…');
run('node', [join(ROOT, 'scripts', 'upgrade-graphics.mjs'), SOURCE]);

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
