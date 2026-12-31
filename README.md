# Tactica 3D — Open Clutch XI scripted match

This repository is a build wrapper around [Open Clutch XI](https://github.com/chrisguindon/open-clutch-xi), pinned to upstream commit `9760ac92ff9298946f8520c92ea006dfa530d2e9`.

It keeps Open Clutch XI's original Three.js renderer, stadium, pitch, crowd, player body models, camera and match simulation. Tactica adds a scripted AI-versus-AI match entry plus rendering and animation upgrades without replacing the existing graphics pipeline.

## Graphics upgrades

- **Separate skin and kit response:** skin and jersey regions use different roughness values and lighting response; the existing jersey weave detail is retained.
- **Grass and pitch:** the scanned turf surface remains underneath an instanced layer of individual, lit 3D grass clumps. The blades receive stadium lighting and have a subtle wind response. Turf colour and mowing-stripe detail remain in the original pitch shader.
- **Scene depth:** ambient occlusion is enabled in the High graphics preset, alongside the existing shadows, tone mapping and stadium haze.
- **Player presentation:** player detail and animation remain active farther from the camera, so players retain more definition in wider broadcast views.

The underlying player body meshes remain the original Open Clutch XI / Quaternius models. This update improves their material response, visible detail distance and animation clips; it does not replace them with a different model set.

## Use the supplied Football animation ZIP

The game includes a local animation importer for the supplied Mixamo-based football animation archive. It retargets usable FBX clips onto the game's existing player skeleton and saves the converted clips in this browser's IndexedDB.

On a phone or computer:

1. Open the game and return to its main menu.
2. Choose **Import player animation ZIP**.
3. Select the supplied `Football animation.zip` file from your device.
4. Keep the page open while it unpacks and retargets the clips. Progress appears in the game.
5. When the success message appears, start a match. The imported locomotion, passing, shooting, dribbling, tackling, heading, goalkeeper and other mapped actions can then be used by the existing animation system.

The ZIP is read locally in the browser; it is not uploaded to Render and is not downloaded by every player. The imported clips are stored on the device/browser that performed the import and are automatically reloaded there on future visits. Other devices need to import the ZIP separately. The importer supports ZIPs up to 120 MB and requires a recent browser with `DecompressionStream`.

If the ZIP is deleted from the device after importing, the saved converted clips remain in that browser's local storage.

## Scripted AI match and camera

- Adds **Watch AI match** to the main menu.
- Starts a normal 11v11 match with both teams controlled by the existing AI.
- Adds a **VIEW** selector for Broadcast, Dynamic and Tactical camera presets.
- Keeps the chosen spectator view under the viewer's control during AI matches.

## Build

Requirements: Node.js 22.16 or later, Git, and internet access during the build.

```bash
node scripts/build.mjs
```

The script clones the pinned upstream source, applies the spectator-mode patch and Tactica rendering/animation upgrades, installs the upstream lockfile dependencies, runs the upstream production build, and copies the static site to `dist/`.

## Hosting

Render static-site settings:

- Build command: `node scripts/build.mjs`
- Publish directory: `dist`
- Branch: `game/openclutch-scripted`

The production app is static: it needs no API server, database, worker or account.

## Licence

Open Clutch XI and the changes here are made available under the [Eclipse Public License 2.0](LICENSE). See [NOTICE.md](NOTICE.md) and the upstream [asset inventory](https://github.com/chrisguindon/open-clutch-xi/blob/9760ac92ff9298946f8520c92ea006dfa530d2e9/docs/governance/third-party-assets.md) for component and asset details.
