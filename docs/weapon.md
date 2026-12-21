# First-person shotgun spec (US-3.1)

## Asset

Built by `tools/blender/scripts/build_weapon_asset.py` (reproducible in Blender 5.3),
exported to `assets-src/weapons/weapon_shotgun_ou/weapon_shotgun_ou.glb`, optimized with
`npm run assets:optimize` to `public/assets/weapons/weapon_shotgun_ou/weapon_shotgun_ou.glb`.

| Property  | Value                                                                                                        |
| --------- | ------------------------------------------------------------------------------------------------------------ |
| Mesh      | `weapon_shotgun_ou_LOD0` (skinned, 4,244 triangles)                                                          |
| Materials | `M_gun_steel`, `M_gun_engraved`, `M_gun_walnut`, `M_glove`, `M_gun_bore`, `M_gun_bead`                       |
| Textures  | 512 px procedural BaseColor/Normal/ORM: blued steel, scroll-engraved receiver, walnut, pebbled leather glove |
| Rig       | `weapon_shotgun_ou_Rig`: bones `root`, `gun`, `barrels`, `lever`, `hand_r`, `hand_l`                         |
| Clips     | `idle` (loop), `mount`, `unmount`, `fire`, `open`, `eject`, `load`, `close`                                  |

Pivot is at the grip/trigger area; muzzle points Blender −Y (glTF +Z); the view model is
rotated 180° in weapon-camera space so it points down range. Right gloved hand grips the
stock wrist, left gloved hand + forearm support the fore-end (weighted to the break-action
barrels/fore-end).

## Runtime

- **Weapon pass (T-3.1.4):** `Engine.renderFrame()` draws the world with `activeCamera`, clears
  depth only, then renders with `CameraRig.weaponCamera` (55° FOV, near 0.01, only
  `RenderLayer.Weapon`) with the scene background hidden so the color buffer is kept. Sun/CSM
  lights enable `RenderLayer.Weapon`; the weapon mesh never casts/receives world shadows.
- **View model (T-3.1.1–T-3.1.4):** `WeaponSystem.load()` loads the GLB, clones the skinned
  scene, sets every object to the Weapon layer, disables fog and attaches it under a sway
  pivot on `weaponCamera`. Base pose is `(0.18, -0.12, -0.28)` in camera space, yaw π.
- **Animation state machine (T-3.1.6):** `WeaponAnimator` wraps one `AnimationMixer`:
  `playLoop('idle')`, `playOnce('fire' | 'mount' | 'unmount' | 'open' | 'eject' | 'load' |
'close', { next })`, cross-fades, `onFinished`, and hold (`next: null`) for open/unmounted
  states. `WeaponSystem` binds `fire` (left click while pointer locked) and cycles the gun
  through unmounted, hip and mounted on right-mouse presses. It tracks two loaded shells; after the second shot the
  `fire` clip completes and `open -> eject -> load -> close` plays automatically before
  returning to `idle` with two shells. Pressing `R` while mounted also starts the reload
  sequence. Debug monitors show `shells`/`reloading`; debug buttons and `playOnce()` preview
  clips for tests.
- **Procedural motion (T-3.1.5):** `computeWeaponSway()` adds breathing roll, movement bob
  (from smoothed player velocity + bob phase), mouse-look lag and damping while mounted to
  the sway pivot. Debug **Weapon** folder shows loaded state, current clip, clips, sway X/Y,
  move speed, and scale controls.

## Spent shell casings (T-1.6.2)

When the reload sequence starts its `eject` clip, `WeaponSystem` emits `weapon:eject` with
the number of spent shells. `SpentShellSystem` (`game.spentShells`) spawns them from the
receiver with deterministic right/up/back velocity and spin, simulates gravity, drag,
tumbling, terrain bounces and settling on the terrain height at 120 Hz, and draws them in
the world (red hull + brass base, shadowed). Casings come from an `ObjectPool` capped at 24
(prewarmed 8; oldest resting casing recycled when full) and have a 30 s lifetime with a
1.5 s scale-out fade before pooling. Debug **Shells** shows active/resting/free/spawned
counts and has an eject-test button. Hulls are rendered at **2× real-world scale**
(`SHELL_VISUAL_SCALE = 2`) for readability; the resting height scales with them.

## Mount & aim (US-3.2)

- **Three gun positions:** right mouse (`mount` action) cycles `hip → mounted → unmounted → hip`.
  The game starts in the hip pose (or unmounted with low-gun start). Unmounted holds the lowered
  `unmount` clip; going back to hip plays the `mount` clip back to `idle`. Hip and mounted poses
  both keep the `idle` loop running.
- **Whole-model mounted blend:** `mountBlend` blends the entire view-model root — barrel,
  receiver, stock and hands move together — from the hip pose `(0.18, -0.12, -0.28)` to the
  shouldered bead-aligned pose `(0, -0.105, -0.35)` with a `-0.04` rad pitch. `CameraRig`
  follows the same blend with a subtle eye offset toward the rib and a FOV narrowing by
  `MOUNT_FOV_SCALE` (0.85; 70° → 59.5°).
- **Sensitivity:** `PlayerLook` uses `controls.mountedSensitivity` only while
  `WeaponSystem.stance === 'mounted'`; hip and unmounted use `controls.mouseSensitivity`.
- **Low-gun start:** with `gameplay.lowGunStart` enabled, the shotgun loads unmounted/lowered
  with `pullReady=false`. Right-click cycles to hip, but entering mounted from hip is ignored
  until `pull` (`Space`) is pressed. Unmounting clears the pull flag for the next target.

## Verification

- `src/gameplay/WeaponAnimator.test.ts` — state machine, loop/one-shot/finished/hold behavior,
  sway determinism/damping.
- `src/gameplay/WeaponAsset.test.ts` — GLB contains all 8 clips, skin and expected joints.
- `tests/e2e/weapon.spec.ts` — loads in the e2e build, meshes on Weapon layer only, separate
  weapon camera FOV, fire clip plays and returns to idle, no console errors.
