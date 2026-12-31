import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = process.argv[2];
if (!SOURCE) throw new Error('Usage: node scripts/upgrade-graphics.mjs <upstream-source>');
const read = (path) => readFileSync(join(SOURCE, path), 'utf8');
const write = (path, value) => writeFileSync(join(SOURCE, path), value);
function replaceOnce(path, before, after, label) {
  const value = read(path);
  if (!value.includes(before)) throw new Error('Could not apply graphics upgrade (' + label + '): source marker not found in ' + path);
  write(path, value.replace(before, after));
}
function replaceRegex(path, regex, after, label) {
  const value = read(path);
  if (!regex.test(value)) throw new Error('Could not apply graphics upgrade (' + label + '): source pattern not found in ' + path);
  write(path, value.replace(regex, after));
}

// The importer is kept in this repository (rather than hidden inside the build script) so it can be reviewed.
cpSync(join(ROOT, 'scripts', 'animationImport.ts'), join(SOURCE, 'src', 'render', 'characters', 'animationImport.ts'));

// 1. Expose the original asset pipeline's gait analysis so imported locomotion clips retain foot-phase sync.
replaceRegex(
  'src/render/characters/assets.ts',
  /(^|\n)function analyseGait\(/,
  '$1export function analyseGait(',
  'export gait analysis',
);

// 2. Give skin and cloth deliberately different light response and high-frequency surface detail.
replaceOnce(
  'src/render/characters/kitMaterial.ts',
  '  mat.map = skinMap;\n  mat.color.copy(skinTint);\n  mat.metalness = 0;',
  '  mat.map = skinMap;\n  mat.color.copy(skinTint);\n  mat.metalness = 0;\n  // The body texture is skin only; garment colour comes from the generated kit shader below.\n  // A softer skin highlight is distinct from the broader, duller response of knitted fabric.\n  mat.roughness = 0.54;',
  'separate skin response',
);
replaceRegex(
  'src/render/characters/kitMaterial.ts',
  /if\s*\(kitR\s*>\s*0\.5\)\s*roughnessFactor\s*=\s*[^;]+;/,
  [
    'if (kitR == 0.0) {',
    '  roughnessFactor = 0.48 + (kHash(floor(vBind.xy * 170.0)) - 0.5) * 0.035;',
    '} else if (kitR == 1.0) {',
    '  float weave = sin(vBind.x * 1250.0) * sin(vBind.y * 980.0);',
    '  roughnessFactor = clamp(0.82 + weave * 0.025, 0.76, 0.89);',
    '} else if (kitR == 2.0) {',
    '  roughnessFactor = 0.9;',
    '} else if (kitR == 3.0) {',
    '  roughnessFactor = 0.84;',
    '} else if (kitR == 4.0) {',
    '  roughnessFactor = 0.36;',
    '} else if (kitR == 5.0) {',
    '  roughnessFactor = 0.58;',
    '}',
  ].join(String.fromCharCode(10)),
  'cloth/skin roughness separation',
);
replaceRegex(
  'src/render/characters/kitMaterial.ts',
  /mat.customProgramCacheKey = .*;/,
  "mat.customProgramCacheKey = () => 'footballer-kit-tactica-pbr-v3';",
  'kit material shader cache',
);

// 3. Keep the scanned turf PBR surface, add its colour variation, then put thousands of lit grass clumps on top.
replaceOnce(
  'src/render/stadium.ts',
  '  private crowdUniforms = { uTime: { value: 0 }, uExcite: { value: 0 }, uWave: { value: 0 } };',
  '  private crowdUniforms = { uTime: { value: 0 }, uExcite: { value: 0 }, uWave: { value: 0 } };\n  private grassTime = { value: 0 };',
  'grass time uniform',
);
replaceOnce(
  'src/render/stadium.ts',
  '    this.group.add(mesh);\n    this.track(geo);\n    this.track(mat);\n\n    // Track / apron around the grass.',
  '    this.group.add(mesh);\n    this.track(geo);\n    this.track(mat);\n    this.buildGrassClumps(p);\n\n    // Track / apron around the grass.',
  'add real grass layer',
);
replaceOnce(
  'src/render/stadium.ts',
  '  private buildLines(): void {',
  [
    '  /** A lightweight instanced layer of individual grass tufts; the scanned turf remains underneath. */',
    '  private buildGrassClumps(p: PitchConfig): void {',
    '    const count = Math.max(6000, Math.round(this.opts.crowdCount * 1.55));',
    '    const geometry = this.track(grassClumpGeometry());',
    '    const material = this.track(new THREE.MeshStandardMaterial({',
    '      color: 0xffffff,',
    '      vertexColors: true,',
    '      roughness: 0.88,',
    '      metalness: 0,',
    '      side: THREE.DoubleSide,',
    '    }));',
    '    const clock = this.grassTime;',
    '    material.onBeforeCompile = (shader) => {',
    '      shader.uniforms.uGrassTime = clock;',
    '      const nl = String.fromCharCode(10);',
    "      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>' + nl + 'uniform float uGrassTime;');",
    "      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>' + nl +",
    "        '#ifdef USE_INSTANCING' + nl +",
    "        'float phase = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.59;' + nl +",
    "        'float flex = clamp(position.y / 0.085, 0.0, 1.0);' + nl +",
    "        'float gust = sin(uGrassTime * 1.65 + phase) + 0.32 * sin(uGrassTime * 2.7 + phase * 1.7);' + nl +",
    "        'transformed.x += gust * 0.009 * flex;' + nl +",
    "        'transformed.z += cos(uGrassTime * 1.2 + phase) * 0.006 * flex;' + nl +",
    "        '#endif');",
    '    };',
    "    material.customProgramCacheKey = () => 'lit-grass-clumps-v1';",
    '    const mesh = new THREE.InstancedMesh(geometry, material, count);',
    '    const dummy = new THREE.Object3D();',
    '    const rng = new Rng(503);',
    '    const colour = new THREE.Color();',
    '    const palette = [0x397a2e, 0x438733, 0x4d9138, 0x579b40, 0x659b45, 0x36742d];',
    '    const halfL = p.length * 0.5 - 0.35;',
    '    const halfW = p.width * 0.5 - 0.35;',
    '    for (let i = 0; i < count; i++) {',
    '      const scale = 0.72 + rng.next() * 0.62;',
    '      dummy.position.set((rng.next() * 2 - 1) * halfL, 0.012, (rng.next() * 2 - 1) * halfW);',
    '      dummy.rotation.set(0, rng.next() * Math.PI * 2, 0);',
    '      dummy.scale.set(scale, scale * (0.82 + rng.next() * 0.3), scale);',
    '      dummy.updateMatrix();',
    '      mesh.setMatrixAt(i, dummy.matrix);',
    '      colour.setHex(palette[Math.floor(rng.next() * palette.length)]);',
    '      colour.multiplyScalar(0.93 + rng.next() * 0.14);',
    '      mesh.setColorAt(i, colour);',
    '    }',
    '    mesh.instanceMatrix.needsUpdate = true;',
    '    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;',
    '    mesh.frustumCulled = false;',
    '    mesh.castShadow = false;',
    '    mesh.receiveShadow = false;',
    '    this.group.add(mesh);',
    '  }',
    '',
    '  private buildLines(): void {',
  ].join('\n'),
  'instanced grass layer',
);
replaceOnce(
  'src/render/stadium.ts',
  '  update(dt: number, time: number, excitement: number, wave: number): void {\n    this.updateNets(dt);',
  '  update(dt: number, time: number, excitement: number, wave: number): void {\n    this.grassTime.value = time;\n    this.updateNets(dt);',
  'animate grass layer',
);
replaceOnce(
  'src/render/stadium.ts',
  '/** Sky dome with a gradient shader (night, dusk or day) and stars at night. */',
  [
    '/** Crossed, tapered blades. Instances share one small mesh so grass density costs very few draw calls. */',
    'function grassClumpGeometry(): THREE.BufferGeometry {',
    '  const positions: number[] = [];',
    '  const indices: number[] = [];',
    '  for (let blade = 0; blade < 4; blade++) {',
    '    const angle = (blade * Math.PI) / 4;',
    '    const half = 0.009;',
    '    const height = 0.055 + (blade % 2) * 0.018;',
    '    const lean = 0.012 + (blade % 3) * 0.004;',
    '    const px = -Math.sin(angle) * half;',
    '    const pz = Math.cos(angle) * half;',
    '    const tx = Math.cos(angle) * lean;',
    '    const tz = Math.sin(angle) * lean;',
    '    const base = positions.length / 3;',
    '    positions.push(-px, 0, -pz, px, 0, pz, tx - px * 0.16, height, tz - pz * 0.16, tx + px * 0.16, height, tz + pz * 0.16);',
    '    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);',
    '  }',
    '  const geometry = new THREE.BufferGeometry();',
    '  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));',
    '  const bladeColours = new Float32Array(positions.length);',
    '  bladeColours.fill(1);',
    '  geometry.setAttribute("color", new THREE.Float32BufferAttribute(bladeColours, 3));',
    '  geometry.setIndex(indices);',
    '  geometry.computeVertexNormals();',
    '  return geometry;',
    '}',
    '',
    '/** Sky dome with a gradient shader (night, dusk or day) and stars at night. */',
  ].join('\n'),
  'grass clump geometry',
);
replaceOnce(
  'src/render/stadium.ts',
  '          float t1 = dot(texture2D(uTurf, tuv).rgb, vec3(0.299, 0.587, 0.114));\n          float t2 = dot(texture2D(uTurf, ruv).rgb, vec3(0.299, 0.587, 0.114));\n          float turf = mix(t1, t2, 0.35);',
  '          vec3 turf1 = texture2D(uTurf, tuv).rgb;\n          vec3 turf2 = texture2D(uTurf, ruv).rgb;\n          vec3 turfRGB = mix(turf1, turf2, 0.35);\n          float turf = dot(turfRGB, vec3(0.299, 0.587, 0.114));',
  'use scanned turf albedo colour',
);
replaceOnce(
  'src/render/stadium.ts',
  '          vec3 grass = diffuseColor.rgb * (1.0 + detail + macro) * (1.0 + (stripe + cross) * inside);',
  '          vec3 turfTint = mix(vec3(1.0), turfRGB * 1.85, uHasTurf);\n          vec3 grass = diffuseColor.rgb * turfTint * (1.0 + detail + macro) * (1.0 + (stripe + cross) * inside);',
  'apply scanned grass colour',
);

// 4. More ambient depth in the normal High preset; adaptive quality can still step down on weaker phones.
replaceOnce(
  'src/render/renderer.ts',
  '  high: { pixelRatio: 1.5, shadows: true, shadowSize: 2048, post: true, bloom: true, ao: false, msaa: 4, crowd: 16000, fills: 3, haze: true },',
  '  high: { pixelRatio: 1.45, shadows: true, shadowSize: 2048, post: true, bloom: true, ao: true, msaa: 4, crowd: 16000, fills: 3, haze: true },',
  'high preset ambient occlusion',
);
replaceOnce(
  'src/render/renderer.ts',
  '        this.gtao.blendIntensity = 0.8;',
  '        this.gtao.blendIntensity = this.preset.crowd >= 24000 ? 0.62 : 0.55;',
  'AO balance',
);

// 5. Keep detailed bodies and full-rate animation visible farther away in broadcast views.
replaceOnce(
  'src/render/characters/footballer.ts',
  'const LOD_DIST = [16, 46];',
  'const LOD_DIST = [22, 60];',
  'character detail LOD distance',
);
replaceOnce(
  'src/render/characters/footballer.ts',
  'const ANIM_SKIP_DIST = 75;',
  'const ANIM_SKIP_DIST = 110;',
  'animation update distance',
);
replaceOnce(
  'src/render/characters/footballer.ts',
  "  | 'LayToIdle';",
  "  | 'LayToIdle'\n  | 'Imported_Pass'\n  | 'Imported_Kick'\n  | 'Imported_Header'\n  | 'Imported_Tackle'\n  | 'Imported_Dribble'\n  | 'Imported_Skill'\n  | 'Imported_GkCatch'\n  | 'Imported_GkScoop'\n  | 'Imported_GkDive';",
  'imported action types',
);
replaceOnce(
  'src/render/characters/footballer.ts',
  '      case Anim.Slide: {',
  [
    '      case Anim.Kick:',
    '      case Anim.Pass: {',
    "        const key: ClipName = s.anim === Anim.Kick ? 'Imported_Kick' : 'Imported_Pass';",
    '        const action = this.actions.get(key);',
    '        if (action) {',
    '          const total = s.anim === Anim.Kick ? KICK_TIMING.shotTotal : KICK_TIMING.passTotal;',
    '          action.time = clamp(t / Math.max(0.01, total), 0, 1) * action.getClip().duration * 0.98;',
    '          this.setTarget(key, 0.92);',
    '          this.applyLoco(loco, 0.08);',
    '        } else this.applyLoco(loco, 1);',
    '        break;',
    '      }',
    '      case Anim.Slide: {',
  ].join(String.fromCharCode(10)),
  'imported pass and shot clips',
);
replaceOnce(
  'src/render/characters/footballer.ts',
  [
    '      case Anim.Header:',
    '      case Anim.Dive: {',
    '        rate = 20;',
    '        if (s.y > 0.03 || t < 0.25) {',
    "          const a = this.actions.get('Jump_Loop')!;",
    '          a.time = (this.time * 0.8) % a.getClip().duration;',
    "          this.setTarget('Jump_Loop', 1);",
    '        } else {',
    '          this.applyLoco(loco, 1);',
    '        }',
    '        break;',
    '      }',
    '      default: {',
  ].join(String.fromCharCode(10)),
  [
    '      case Anim.Hold: {',
    "        const action = s.isGK ? this.actions.get('Imported_GkCatch') : undefined;",
    '        if (action) {',
    '          action.time = clamp(t / 0.62, 0, 1) * action.getClip().duration * 0.98;',
    "          this.setTarget('Imported_GkCatch', 0.92);",
    '          this.applyLoco(loco, 0.08);',
    '        } else this.applyLoco(loco, 1);',
    '        break;',
    '      }',
    '      case Anim.Tackle: {',
    "        const action = this.actions.get('Imported_Tackle');",
    '        if (action) {',
    '          action.time = clamp(t / 0.5, 0, 1) * action.getClip().duration * 0.98;',
    "          this.setTarget('Imported_Tackle', 0.88);",
    '          this.applyLoco(loco, 0.12);',
    '        } else this.applyLoco(loco, 1);',
    '        break;',
    '      }',
    '      case Anim.Skill: {',
    "        const action = this.actions.get('Imported_Skill');",
    '        if (action) {',
    '          action.time = clamp(t / 0.48, 0, 1) * action.getClip().duration * 0.98;',
    "          this.setTarget('Imported_Skill', 0.75);",
    '          this.applyLoco(loco, 0.25);',
    '        } else this.applyLoco(loco, 1);',
    '        break;',
    '      }',
    '      case Anim.Header: {',
    "        const action = this.actions.get('Imported_Header');",
    '        if (action) {',
    '          action.time = clamp(t / 0.42, 0, 1) * action.getClip().duration * 0.98;',
    "          this.setTarget('Imported_Header', 0.92);",
    '          this.applyLoco(loco, 0.08);',
    '        } else if (s.y > 0.03 || t < 0.25) {',
    "          const jump = this.actions.get('Jump_Loop')!;",
    '          jump.time = (this.time * 0.8) % jump.getClip().duration;',
    "          this.setTarget('Jump_Loop', 1);",
    '        } else this.applyLoco(loco, 1);',
    '        break;',
    '      }',
    '      case Anim.Dive: {',
    "        const scoop = s.isGK && s.y < 0.38 ? this.actions.get('Imported_GkScoop') : undefined;",
    "        const dive = s.isGK ? scoop ?? this.actions.get('Imported_GkDive') : undefined;",
    '        if (dive) {',
    '          dive.time = clamp(t / 0.72, 0, 1) * dive.getClip().duration * 0.98;',
    "          this.setTarget(scoop ? 'Imported_GkScoop' : 'Imported_GkDive', 0.92);",
    '          this.applyLoco(loco, 0.08);',
    '        } else if (s.y > 0.03 || t < 0.25) {',
    "          const jump = this.actions.get('Jump_Loop')!;",
    '          jump.time = (this.time * 0.8) % jump.getClip().duration;',
    "          this.setTarget('Jump_Loop', 1);",
    '        } else this.applyLoco(loco, 1);',
    '        break;',
    '      }',
    '      default: {',
    '        this.applyLoco(loco, 1);',
    '        // Moods: celebrating on the spot / dejected.',
  ].join(String.fromCharCode(10)),
  'imported tackle, skill, header and keeper dive clips',
);
replaceOnce(
  'src/render/characters/footballer.ts',
  '      this.setTarget(names[i], w[i] * scale);\n    }\n  }\n\n  private lastPose',
  "      this.setTarget(names[i], w[i] * scale);\n    }\n    const dribble = this.actions.get('Imported_Dribble');\n    if (dribble && s && s.hasBall && s.anim === Anim.Locomotion && s.speed > 0.7) {\n      dribble.time = (ph / (Math.PI * 2)) * dribble.getClip().duration;\n      this.setTarget('Imported_Dribble', 0.24);\n    }\n  }\n\n  private lastPose",
  'dribble clip overlay',
);

// 6. Publish the browser-side animation importer, add a menu entry, and apply saved clips on next load.
replaceOnce(
  'src/ui/ui.ts',
  '  abandonCup(): void;\n}',
  '  abandonCup(): void;\n  /** Open the device file picker and import a local football animation ZIP. */\n  importAnimationPack(): void;\n}',
  'animation import host contract',
);
replaceOnce(
  'src/ui/ui.ts',
  '        <div class="menu-row">\n          <button class="btn" data-action="howto">How to play</button>\n          <button class="btn" data-action="settings">Settings</button>\n          <button class="btn" data-action="about">About</button>\n        </div>\n      </nav>',
  '        <div class="menu-row">\n          <button class="btn" data-action="howto">How to play</button>\n          <button class="btn" data-action="settings">Settings</button>\n          <button class="btn" data-action="about">About</button>\n        </div>\n        <div class="menu-row">\n          <button class="btn" data-action="importAnimations">Import player animation ZIP</button>\n        </div>\n      </nav>',
  'animation import menu action',
);
replaceOnce(
  'src/ui/ui.ts',
  "      case 'about':\n        this.showAbout();\n        break;",
  "      case 'about':\n        this.showAbout();\n        break;\n      case 'importAnimations':\n        this.host.importAnimationPack();\n        break;",
  'animation import menu handler',
);
replaceOnce(
  'src/game/game.ts',
  "import { CharacterAssets, loadCharacterAssets } from '../render/characters/assets';",
  "import { CharacterAssets, loadCharacterAssets } from '../render/characters/assets';\nimport { importAnimationPackFromZip, installAnimationClips, loadSavedAnimationClips, saveAnimationClips } from '../render/characters/animationImport';",
  'animation import module',
);
replaceOnce(
  'src/game/game.ts',
  '      try {\n        this.surface = await loadSurfaceTextures();',
  '      if (this.characters) {\n        try {\n          const savedAnimations = await loadSavedAnimationClips();\n          if (savedAnimations.size) installAnimationClips(this.characters, savedAnimations);\n        } catch (err) {\n          console.warn("Saved player animations could not be loaded; using the built-in clips.", err);\n        }\n      }\n      try {\n        this.surface = await loadSurfaceTextures();',
  'restore saved animation pack',
);
replaceOnce(
  'src/game/game.ts',
  '  startTutorial(): void {',
  [
    '  /** Import a local ZIP from the device; the retargeted clips stay in this browser only. */',
    '  importAnimationPack(): void {',
    '    if (!this.characters) {',
    "      this.ui.toast('Player models are still loading. Please try again in a moment.', 4);",
    '      return;',
    '    }',
    '    const input = document.createElement("input");',
    '    input.type = "file";',
    '    input.accept = ".zip,application/zip";',
    '    input.style.position = "fixed";',
    '    input.style.left = "-10000px";',
    '    document.body.appendChild(input);',
    '    input.addEventListener("change", () => {',
    '      const file = input.files?.[0];',
    '      input.remove();',
    '      if (!file) return;',
    '      void (async () => {',
    "        this.ui.toast('Opening football animation pack…', 5);",
    '        try {',
    '          const imported = await importAnimationPackFromZip(file, this.characters!, (done, total, label) => {',
    "            this.ui.toast('Retargeting ' + done + '/' + total + ': ' + label.replace(/_/g, ' ') + '…', 5);",
    '          });',
    '          installAnimationClips(this.characters!, imported);',
    '          let saved = true;',
    '          try { await saveAnimationClips(imported); } catch (storageError) { saved = false; console.warn("Imported clips could not be saved in this browser.", storageError); }',
    "          this.ui.toast('Imported ' + imported.size + ' football animations. ' + (saved ? 'Saved on this device.' : 'Available until this page is closed.'), 6);",
    '        } catch (error) {',
    '          console.error("Animation ZIP import failed:", error);',
    "          this.ui.toast(error instanceof Error ? error.message : 'Could not import that animation ZIP.', 7);",
    '        }',
    '      })();',
    '    }, { once: true });',
    '    input.click();',
    '  }',
    '',
    '  startTutorial(): void {',
  ].join('\n'),
  'game-side animation import',
);


replaceOnce(
  'src/render/characters/footballer.ts',
  [
    '      case Anim.Kick:',
    '      case Anim.Pass: {',
    '        const shot = s.anim === Anim.Kick;',
  ].join(String.fromCharCode(10)),
  [
    '      case Anim.Kick:',
    '      case Anim.Pass: {',
    "        if (this.actions.has(s.anim === Anim.Kick ? 'Imported_Kick' : 'Imported_Pass')) break;",
    '        const shot = s.anim === Anim.Kick;',
  ].join(String.fromCharCode(10)),
  'avoid double kick/pass pose',
);
replaceOnce(
  'src/render/characters/footballer.ts',
  [
    '      case Anim.Tackle: {',
    '        const u = smoothstep(0, 0.12, t)',
  ].join(String.fromCharCode(10)),
  [
    '      case Anim.Tackle: {',
    "        if (this.actions.has('Imported_Tackle')) break;",
    '        const u = smoothstep(0, 0.12, t)',
  ].join(String.fromCharCode(10)),
  'avoid double tackle pose',
);
replaceOnce(
  'src/render/characters/footballer.ts',
  [
    '      case Anim.Header: {',
    '        const c = 0.12;',
  ].join(String.fromCharCode(10)),
  [
    '      case Anim.Header: {',
    "        if (this.actions.has('Imported_Header')) break;",
    '        const c = 0.12;',
  ].join(String.fromCharCode(10)),
  'avoid double header pose',
);
replaceOnce(
  'src/render/characters/footballer.ts',
  [
    '      case Anim.Skill: {',
    '        const u = clamp(t / 0.3, 0, 1);',
  ].join(String.fromCharCode(10)),
  [
    '      case Anim.Skill: {',
    "        if (this.actions.has('Imported_Skill')) break;",
    '        const u = clamp(t / 0.3, 0, 1);',
  ].join(String.fromCharCode(10)),
  'avoid double skill pose',
);


// 7. Ground the ball visually and give it a controlled football-like PBR highlight.
replaceOnce('src/render/matchView.ts','  private ball: THREE.Mesh;','  private ball: THREE.Mesh;\n  private ballShadow: THREE.Mesh;\n  private ballShadowMaterial: THREE.MeshBasicMaterial;','ball shadow fields');
replaceOnce('src/render/matchView.ts','new THREE.SphereGeometry(BALL.radius * 1.2, 32, 20),','new THREE.SphereGeometry(BALL.radius * 1.08, 48, 32),','ball geometry refinement');
replaceOnce('src/render/matchView.ts','new THREE.MeshPhysicalMaterial({ map: bt, roughness: 0.45, metalness: 0.0, clearcoat: 0.8, clearcoatRoughness: 0.18 }),','new THREE.MeshPhysicalMaterial({ map: bt, roughness: 0.32, metalness: 0.0, clearcoat: 0.48, clearcoatRoughness: 0.28, envMapIntensity: 0.9, specularIntensity: 0.55 }),','football PBR material');
replaceOnce('src/render/matchView.ts','    this.ball.castShadow = preset.shadows;\n    this.root.add(this.ball);','    this.ball.castShadow = preset.shadows;\n    this.root.add(this.ball);\n    this.ballShadowMaterial = new THREE.MeshBasicMaterial({ color: 0x07100a, transparent: true, opacity: 0.42, depthWrite: false, toneMapped: false });\n    this.ballShadow = new THREE.Mesh(new THREE.CircleGeometry(1, 32), this.ballShadowMaterial);\n    this.ballShadow.rotation.x = -Math.PI / 2;\n    this.ballShadow.position.y = 0.019;\n    this.ballShadow.renderOrder = 2;\n    this.root.add(this.ballShadow);','dedicated ball contact shadow');
replaceOnce('src/render/matchView.ts','    this.ball.position.copy(this.ballPos);','    this.ball.position.copy(this.ballPos);\n    const ballHeight = Math.max(0, this.ballPos.y - BALL.radius);\n    const shadowScale = 0.17 + Math.min(0.2, ballHeight * 0.13);\n    this.ballShadow.position.set(this.ballPos.x, 0.019, this.ballPos.z);\n    this.ballShadow.scale.set(shadowScale * (1 + ballHeight * 0.45), shadowScale * (1 + ballHeight * 0.45), 1);\n    this.ballShadowMaterial.opacity = Math.max(0.12, 0.46 - ballHeight * 0.19);','update ball contact shadow');

// 8. Natural grass is diffuse and very rough, not glossy.
replaceOnce('src/render/stadium.ts','      mat.normalMap = surf.normal;\n      mat.normalScale.set(0.7, 0.7);\n      mat.roughnessMap = surf.rough;\n      mat.roughness = 1;','      mat.normalMap = surf.normal;\n      mat.normalScale.set(0.42, 0.42);\n      // Grass is a diffuse dielectric surface; avoid a wet sheen from the scanned roughness map.\n      mat.roughnessMap = null;\n      mat.roughness = 0.97;\n      mat.envMapIntensity = 0.08;','matte natural pitch response');
replaceOnce('src/render/stadium.ts','const mat = new THREE.MeshStandardMaterial({ color: 0x4f9a3c, roughness: 0.88, metalness: 0 });','const mat = new THREE.MeshStandardMaterial({ color: 0x477f32, roughness: 0.97, metalness: 0, envMapIntensity: 0.08 });','pitch base colour and roughness');
replaceOnce('src/render/stadium.ts','vec3 turfTint = mix(vec3(1.0), turfRGB * 1.85, uHasTurf);','vec3 turfTint = mix(vec3(1.0), turfRGB * 1.18, uHasTurf);','reduce overbright turf albedo');

// 9. Separate the first cushioning/receive touch from repeated dribbling.
replaceOnce('src/render/characters/footballer.ts',"  | 'Imported_Dribble'\n  | 'Imported_Skill'","  | 'Imported_Dribble'\n  | 'Imported_Receive'\n  | 'Imported_Skill'",'receive clip type');
replaceRegex('src/render/characters/footballer.ts',/    \/\/ Dribble touch:[\s\S]*?\n    }/,'    // Receiving/control is a one-off cushioning action; repeated touches use the separate dribble loop.\n    if (s.touchAge >= 0 && s.touchAge < 0.30 && s.hasBall && s.anim === Anim.Locomotion) {\n      const receive = this.actions.get("Imported_Receive");\n      if (receive) {\n        receive.time = clamp(s.touchAge / 0.30, 0, 1) * receive.getClip().duration * 0.96;\n        this.setTarget("Imported_Receive", 0.78);\n      } else {\n        const bump = Math.sin(Math.PI * clamp(s.touchAge / 0.30, 0, 1));\n        const side = s.touchFoot > 0 ? "l" : "r";\n        this.rot("thigh_" + side, X, -0.28 * bump);\n        this.rot("calf_" + side, X, -0.34 * bump);\n      }\n    }','separate receive and touch animation');
replaceOnce('src/render/characters/footballer.ts',"    if (dribble && s && s.hasBall && s.anim === Anim.Locomotion && s.speed > 0.7) {","    if (dribble && s && s.hasBall && s.anim === Anim.Locomotion && s.speed > 0.7 && s.touchAge >= 0.30) {",'dribble loop after receive');

// 10. Bring the ball into a tighter playing radius.
replaceOnce('src/sim/world.ts','    const lead = tight ? 0.4 + p.speed * 0.05 : 0.55 + p.speed * 0.12;','    const lead = tight ? 0.29 + p.speed * 0.045 : 0.39 + p.speed * 0.075;','closer dribble control distance');
replaceOnce('src/sim/world.ts','      const sp = sprinting ? base * 1.4 + 1.0 : tight ? Math.max(base * 1.02 + 0.25, 0.7) : Math.max(base * 1.12 + 0.35, 0.9);','      const sp = sprinting ? base * 1.22 + 0.55 : tight ? Math.max(base * 0.88 + 0.18, 0.55) : Math.max(base * 0.98 + 0.22, 0.65);','softer and shorter dribble touch speed');


console.log('Applied the Tactica realism and local animation-import upgrades.');
