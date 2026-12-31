# Tactica 3D — Open Clutch XI scripted match

This repository is a small build wrapper around [Open Clutch XI](https://github.com/chrisguindon/open-clutch-xi), pinned to upstream commit `9760ac92ff9298946f8520c92ea006dfa530d2e9`.

It does **not** replace or redraw the game graphics. The browser game continues to use Open Clutch XI's existing Three.js renderer, stadium, pitch, crowd, player models, kits, camera, animations and match simulation. The added **Watch AI match** menu action starts a full 11v11 match with both teams controlled by the existing `MatchOptions.aiOnly` simulation path.

## What changed

- Adds **Watch AI match** to the main menu.
- Starts a normal 11v11 match using the selected teams and difficulty, with no human-controlled player.
- Adds a visible **VIEW** selector during AI matches. Select **Broadcast**, **Dynamic**, or **Tactical** at any time; keyboard/controller camera cycling remains available too.
- AI matches do not force intro, goal-celebration, or replay camera shots over the viewer's chosen view.
- Keeps the normal live-match HUD, pause/resume, stadium, crowd and full-time flow.
- Does not add spectator matches to the local personal-record history.
- Retains the supplied motion/rendering improvements for player proportions, mass-weighted collisions, kit materials and player/shadow presentation.

The additional `soccer.glb` animation pack from the uploaded motion archive is not included in this public build because its source and redistribution licence are not declared in the repository's asset inventory. The game uses the documented Open Clutch XI animation assets and fallback animation path.

## Build

Requirements: Node.js 22.16 or later, Git, and internet access during the build.

```bash
node scripts/build.mjs
```

The script clones the pinned upstream source, applies `patches/openclutch-scripted.patch.gz.b64`, installs the upstream lockfile dependencies, runs the upstream production build, and copies the static site to `dist/`.

For local development, clone the upstream project and apply the patch using the same script, then use the upstream `npm run dev` command. The production app is static: it needs no API server, database, worker or account.

## Hosting

Render static-site settings:

- Build command: `node scripts/build.mjs`
- Publish directory: `dist`
- Branch: `game/openclutch-scripted`

The site source and upstream licence/notice files are included here. The built app's About screen links back to this repository for the patched source.

## Licence

Open Clutch XI and the changes here are made available under the [Eclipse Public License 2.0](LICENSE). See [NOTICE.md](NOTICE.md) and the upstream [asset inventory](https://github.com/chrisguindon/open-clutch-xi/blob/9760ac92ff9298946f8520c92ea006dfa530d2e9/docs/governance/third-party-assets.md) for component and asset details.
