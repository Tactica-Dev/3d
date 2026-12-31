/**
 * Optional local animation-pack importer. The uploaded archive is never sent to a server:
 * FBX clips are retargeted in the browser onto the game's existing Quaternius skeleton,
 * baked into the same lightweight pose sampler, and saved in IndexedDB.
 */
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { bakeAnimations } from './clipSampler';
import { analyseGait, type CharacterAssets } from './assets';

interface ZipEntry {
  name: string;
  bytes: Uint8Array;
}

interface ImportSpec {
  key: string;
  candidates: string[];
  nestedFirst?: boolean;
}

const SPECS: ImportSpec[] = [
  { key: 'Idle_Loop', candidates: ['Soccer Idle.fbx', 'offensive idle.fbx'] },
  { key: 'Walk_Loop', candidates: ['Jog Forward.fbx', 'jog forward.fbx'] },
  { key: 'Jog_Fwd_Loop', candidates: ['Jog Forward Diagonal.fbx', 'jog forward diagonal.fbx'] },
  { key: 'Sprint_Loop', candidates: ['Strike Forward Jog.fbx', 'strike forward jog.fbx', 'Strike Foward Jog.fbx'] },
  { key: 'Imported_Dribble', candidates: ['Dribble.fbx', 'stall soccerball.fbx'] },
  { key: 'Imported_Pass', candidates: ['Soccer Pass.fbx', 'soccer pass.fbx'] },
  { key: 'Imported_Kick', candidates: ['Soccer Penalty Kick.fbx', 'soccer penalty kick.fbx'] },
  { key: 'Imported_Header', candidates: ['Soccer Header.fbx', 'header soccerball.fbx'] },
  { key: 'Imported_Tackle', candidates: ['Soccer Tackle.fbx', 'soccer tackle.fbx'] },
  { key: 'Imported_Skill', candidates: ['Soccer Spin.fbx', 'scissor kick.fbx'] },
  { key: 'Hit_Knockback', candidates: ['Soccer Trip.fbx', 'soccer trip.fbx'] },
  { key: 'LayToIdle', candidates: ['Standing Up.fbx', 'standing up.fbx'] },
  { key: 'OverhandThrow', candidates: ['Throw In.fbx', 'throw in.fbx'] },
  { key: 'Crouch_Idle_Loop', candidates: ['goalkeeper idle.fbx'], nestedFirst: true },
  { key: 'Imported_GkScoop', candidates: ['goalkeeper scoop.fbx'], nestedFirst: true },
  { key: 'Imported_GkCatch', candidates: ['goalkeeper catch.fbx'], nestedFirst: true },
  { key: 'Imported_GkDive', candidates: ['goalkeeper diving save.fbx'], nestedFirst: true },
  { key: 'Imported_GkPlace', candidates: ['Goalkeeper Placing Ball.fbx', 'goalkeeper placing ball.fbx'] },
  { key: 'Imported_GkDropKick', candidates: ['Goalkeeper Drop Kick.fbx', 'goalkeeper drop kick.fbx'] },
  { key: 'Imported_Receive', candidates: ['Receive Soccerball.fbx', 'receive soccerball.fbx'] },
];

const TARGET_TO_MIXAMO: Record<string, string> = {
  pelvis: 'Hips',
  spine_01: 'Spine',
  spine_02: 'Spine1',
  spine_03: 'Spine2',
  neck_01: 'Neck',
  Head: 'Head',
  clavicle_l: 'LeftShoulder',
  upperarm_l: 'LeftArm',
  lowerarm_l: 'LeftForeArm',
  hand_l: 'LeftHand',
  thigh_l: 'LeftUpLeg',
  calf_l: 'LeftLeg',
  foot_l: 'LeftFoot',
  toe_l: 'LeftToeBase',
  clavicle_r: 'RightShoulder',
  upperarm_r: 'RightArm',
  lowerarm_r: 'RightForeArm',
  hand_r: 'RightHand',
  thigh_r: 'RightUpLeg',
  calf_r: 'RightLeg',
  foot_r: 'RightFoot',
  toe_r: 'RightToeBase',
};

function normaliseFileName(name: string): string {
  return name
    .replace(/\\/g, '/')
    .split('/')
    .pop()!
    .toLowerCase()
    .replace(/\s*\(\d+\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot open compressed ZIP files. Please use a recent version of Chrome, Edge or Safari.');
  }
  const stream = new Blob([toArrayBuffer(bytes)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Read ZIP central-directory records; data descriptors are safe because sizes come from the directory. */
async function unzip(bytes: Uint8Array): Promise<ZipEntry[]> {
  const buffer = toArrayBuffer(bytes);
  const view = new DataView(buffer);
  const min = Math.max(0, view.byteLength - 65_557);
  let eocd = -1;
  for (let i = view.byteLength - 22; i >= min; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('The selected file is not a valid ZIP archive.');
  const count = view.getUint16(eocd + 10, true);
  let cursor = view.getUint32(eocd + 16, true);
  const entries: ZipEntry[] = [];
  const decoder = new TextDecoder();

  for (let i = 0; i < count; i++) {
    if (view.getUint32(cursor, true) !== 0x02014b50) break;
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const name = decoder.decode(new Uint8Array(buffer, cursor + 46, nameLength));
    cursor += 46 + nameLength + extraLength + commentLength;

    if (!name || name.endsWith('/') || uncompressedSize === 0) continue;
    if (view.getUint32(localOffset, true) !== 0x04034b50) continue;
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataOffset = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = new Uint8Array(buffer, dataOffset, compressedSize);
    let data: Uint8Array;
    if (method === 0) data = compressed.slice();
    else if (method === 8) data = await inflateRaw(compressed);
    else continue;
    if (data.byteLength !== uncompressedSize) {
      throw new Error('A ZIP entry could not be decompressed correctly: ' + name);
    }
    entries.push({ name, bytes: data });
  }
  return entries;
}

function findEntry(root: ZipEntry[], nested: ZipEntry[], spec: ImportSpec): ZipEntry | undefined {
  const pools = spec.nestedFirst ? [nested, root] : [root, nested];
  for (const candidate of spec.candidates) {
    const wanted = normaliseFileName(candidate);
    for (const pool of pools) {
      const found = pool.find((entry) => normaliseFileName(entry.name) === wanted);
      if (found) return found;
    }
  }
  return undefined;
}

function sourceBoneFor(targetName: string, sourceBones: THREE.Bone[]): string | undefined {
  let wanted = TARGET_TO_MIXAMO[targetName];
  if (!wanted) {
    // Finger names differ only in their side/order convention between the two rigs.
    const finger = /^(thumb|index|middle|ring|pinky)_0?([1-4])_([lr])$/i.exec(targetName);
    if (finger) {
      const side = finger[3].toLowerCase() === 'l' ? 'Left' : 'Right';
      const type = finger[1][0].toUpperCase() + finger[1].slice(1);
      wanted = side + 'Hand' + type + finger[2];
    }
  }
  if (!wanted) return undefined;
  const normaliseBone = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^mixamorig/, '');
  const key = normaliseBone(wanted);
  return sourceBones.find((b) => normaliseBone(b.name) === key || normaliseBone(b.name).endsWith(key))?.name;
}

function firstSkinnedMesh(root: THREE.Object3D): THREE.SkinnedMesh | null {
  let found: THREE.SkinnedMesh | null = null;
  root.traverse((object) => {
    const mesh = object as THREE.SkinnedMesh;
    if (!found && mesh.isSkinnedMesh && mesh.skeleton?.bones?.length) found = mesh;
  });
  return found;
}

function targetBodyMesh(root: THREE.Object3D): THREE.SkinnedMesh | null {
  let found: THREE.SkinnedMesh | null = null;
  root.traverse((object) => {
    const mesh = object as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh || !mesh.skeleton?.bones?.length) return;
    if (!found || mesh.name === 'Body_LOD0') found = mesh;
  });
  return found;
}

function normaliseRetargetTracks(clip: THREE.AnimationClip): THREE.AnimationClip {
  for (const track of clip.tracks) {
    const match = /^\.bones\[([^\]]+)\]\.(quaternion|position)$/.exec(track.name);
    if (match) track.name = match[1] + '.' + match[2];
  }
  return clip;
}

function retargetFbxAnimation(
  loader: FBXLoader,
  entry: ZipEntry,
  key: string,
  targetMesh: THREE.SkinnedMesh,
): THREE.AnimationClip | null {
  const group = loader.parse(toArrayBuffer(entry.bytes), '') as THREE.Group & { animations: THREE.AnimationClip[] };
  const sourceMesh = firstSkinnedMesh(group);
  const sourceClip = group.animations?.[0];
  if (!sourceMesh || !sourceClip || !sourceClip.tracks.length) return null;

  const names: Record<string, string> = {};
  for (const bone of targetMesh.skeleton.bones) {
    const sourceName = sourceBoneFor(bone.name, sourceMesh.skeleton.bones);
    if (sourceName) names[bone.name] = sourceName;
  }
  if (Object.keys(names).length < 8) return null;

  const targetSize = new THREE.Box3().setFromObject(targetMesh).getSize(new THREE.Vector3()).y;
  const sourceSize = new THREE.Box3().setFromObject(sourceMesh).getSize(new THREE.Vector3()).y;
  const scale = targetSize > 0.01 && sourceSize > 0.01 ? targetSize / sourceSize : 1;
  const retargeted = SkeletonUtils.retargetClip(targetMesh, sourceMesh, sourceClip, {
    names,
    hip: names['pelvis'] ?? 'Hips',
    scale,
    fps: 30,
    useFirstFramePosition: false,
  });
  const clip = normaliseRetargetTracks(retargeted);
  if (clip.tracks.length < 8) return null;
  clip.name = key;
  return clip;
}

export async function importAnimationPackFromZip(
  file: File,
  assets: CharacterAssets,
  onProgress?: (completed: number, total: number, label: string) => void,
): Promise<Map<string, THREE.AnimationClip>> {
  if (file.size > 120 * 1024 * 1024) {
    throw new Error('The animation ZIP is larger than the 120 MB import limit.');
  }
  if (!file.name.toLowerCase().endsWith('.zip')) {
    throw new Error('Please select the Football animation ZIP file.');
  }
  const rootEntries = await unzip(new Uint8Array(await file.arrayBuffer()));
  const nestedZip = rootEntries.find((entry) => normaliseFileName(entry.name) === 'soccer game pack.zip');
  const nestedEntries = nestedZip ? await unzip(nestedZip.bytes) : [];
  const targetScene = SkeletonUtils.clone(assets.body.scene);
  const targetMesh = targetBodyMesh(targetScene);
  if (!targetMesh) throw new Error('The base player skeleton could not be found.');
  const loader = new FBXLoader();
  const imported = new Map<string, THREE.AnimationClip>();
  let completed = 0;

  for (const spec of SPECS) {
    const entry = findEntry(rootEntries, nestedEntries, spec);
    if (entry) {
      try {
        const clip = retargetFbxAnimation(loader, entry, spec.key, targetMesh);
        if (clip) imported.set(spec.key, clip);
      } catch (error) {
        console.warn('Skipped animation clip: ' + entry.name, error);
      }
    }
    completed++;
    onProgress?.(completed, SPECS.length, spec.key);
  }
  if (imported.size < 4) {
    throw new Error('Only ' + imported.size + ' usable clips were found. The selected file may not be the supplied Football animation ZIP.');
  }
  return imported;
}

interface StoredTrack {
  name: string;
  type: 'quaternion' | 'vector';
  times: Float32Array;
  values: Float32Array;
}
interface StoredClip {
  key: string;
  name: string;
  duration: number;
  tracks: StoredTrack[];
}
interface StoredPack {
  version: 1;
  importedAt: number;
  clips: StoredClip[];
}

function openAnimationDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('open-clutch-xi-animation-pack', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('packs')) db.createObjectStore('packs');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open animation storage.'));
  });
}

export async function saveAnimationClips(clips: Map<string, THREE.AnimationClip>): Promise<void> {
  const pack: StoredPack = {
    version: 1,
    importedAt: Date.now(),
    clips: [...clips].map(([key, clip]) => ({
      key,
      name: clip.name,
      duration: clip.duration,
      tracks: clip.tracks.map((track) => ({
        name: track.name,
        type: track.ValueTypeName === 'quaternion' ? 'quaternion' : 'vector',
        times: new Float32Array(track.times),
        values: new Float32Array(track.values),
      })),
    })),
  };
  const db = await openAnimationDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('packs', 'readwrite');
    tx.objectStore('packs').put(pack, 'active');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Could not save the imported animations.'));
    tx.onabort = () => reject(tx.error ?? new Error('Saving the imported animations was cancelled.'));
  });
  db.close();
}

export async function loadSavedAnimationClips(): Promise<Map<string, THREE.AnimationClip>> {
  if (typeof indexedDB === 'undefined') return new Map();
  const db = await openAnimationDb();
  const pack = await new Promise<StoredPack | undefined>((resolve, reject) => {
    const tx = db.transaction('packs', 'readonly');
    const request = tx.objectStore('packs').get('active');
    request.onsuccess = () => resolve(request.result as StoredPack | undefined);
    request.onerror = () => reject(request.error ?? new Error('Could not read saved animations.'));
  });
  db.close();
  const clips = new Map<string, THREE.AnimationClip>();
  if (!pack || pack.version !== 1) return clips;
  for (const item of pack.clips) {
    const tracks = item.tracks.map((track) =>
      track.type === 'quaternion'
        ? new THREE.QuaternionKeyframeTrack(track.name, track.times, track.values)
        : new THREE.VectorKeyframeTrack(track.name, track.times, track.values),
    );
    clips.set(item.key, new THREE.AnimationClip(item.name, item.duration, tracks));
  }
  return clips;
}

export function installAnimationClips(assets: CharacterAssets, imported: Map<string, THREE.AnimationClip>): void {
  for (const [key, clip] of imported) assets.clips.set(key, clip);
  assets.bank = bakeAnimations(assets.body.scene, assets.clips);
  assets.leftFootForward = analyseGait(assets.body, assets.clips);
}
