# Clay Shooting 3D: User Stories

**Project:** A photorealistic 3D clay pigeon shooting game that runs in the browser
**Tech stack:** three.js (WebGL2, with WebGPU where the browser supports it), JavaScript/TypeScript, Vite
**Document version:** 1.0, 2026-12-18

---

## Table of Contents

1. [Personas](#personas)
2. [Conventions](#conventions)
3. [Epic 1: Photorealistic Environment](#epic-1-photorealistic-environment)
4. [Epic 2: Lighting, Atmosphere & Weather](#epic-2-lighting-atmosphere--weather)
5. [Epic 3: Shotgun & Shooting Mechanics](#epic-3-shotgun--shooting-mechanics)
6. [Epic 4: Clay Targets & Physics](#epic-4-clay-targets--physics)
7. [Epic 5: Game Modes & Disciplines](#epic-5-game-modes--disciplines)
8. [Epic 6: Scoring, Progression & Stats](#epic-6-scoring-progression--stats)
9. [Epic 7: Audio](#epic-7-audio)
10. [Epic 8: UI / HUD & Menus](#epic-8-ui--hud--menus)
11. [Epic 9: Controls & Input](#epic-9-controls--input)
12. [Epic 10: Performance & Graphics Settings](#epic-10-performance--graphics-settings)
13. [Epic 11: Accessibility](#epic-11-accessibility)
14. [Epic 12: Technical Foundation & Tooling](#epic-12-technical-foundation--tooling)
15. [Release Plan](#release-plan)
16. [Definition of Done](#definition-of-done)

---

## Personas

| Persona                         | Description                                                      | Goals                                                                      |
| ------------------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------- |
| **Casual Player (Alex)**        | Plays short browser games now and then and has never shot clays. | Quick fun, a simple learning curve, good-looking visuals.                  |
| **Enthusiast (Sam)**            | Shoots real clays and knows the disciplines and terms.           | Realistic ballistics and lead, authentic rules and equipment.              |
| **Competitive Player (Jordan)** | Chases high scores and leaderboard rankings.                     | Consistent mechanics, detailed stats, fair scoring.                        |
| **Visual Explorer (Morgan)**    | Cares most about graphics and atmosphere.                        | Photorealistic scenery, weather, time of day, photo mode.                  |
| **Developer / Artist (Team)**   | Builds and maintains the game.                                   | Clean architecture, an asset pipeline, debug tools, performance profiling. |

---

## Conventions

- **ID format:** `US-<epic>.<number>`
- **Priority (MoSCoW):** **M** = Must, **S** = Should, **C** = Could, **W** = Won't (this release)
- **Estimate:** Story points (Fibonacci: 1, 2, 3, 5, 8, 13)
- **Acceptance criteria** follow the _Given / When / Then_ format where that helps.

---

## Epic 1: Photorealistic Environment

> Goal: a believable, highly detailed outdoor shooting ground that looks like real-world footage.

### US-1.1: Realistic terrain

**As a** player, **I want** to stand on natural, detailed terrain **so that** the shooting ground feels like a real place.

- **Priority:** M | **Estimate:** 8
- **Acceptance Criteria:**
  - Terrain is built from a heightmap of at least 1 km² with smooth LOD transitions (no visible popping within 200 m).
  - Terrain uses PBR splat-map texturing with at least 4 layers (grass, dirt, gravel, rock), each with albedo, normal, roughness and AO maps.
  - Texture tiling is hidden with detail textures, macro variation or stochastic sampling.
  - Slope and height decide the material blend automatically.

### US-1.2: Shooting stands and range structures

**As an** enthusiast, **I want** authentic shooting stations (trap house, skeet high/low houses, wooden stands, fencing) **so that** the range looks like a real clay ground.

- **Priority:** M | **Estimate:** 8
- **Acceptance Criteria:**
  - Each structure is a glTF/GLB model with PBR materials (KTX2/Basis textures, Draco or Meshopt geometry compression).
  - Structures show wear: weathered wood, rust, moss, dirt build-up and broken clay fragments on the ground.
  - Real-world scale is used (1 unit = 1 m), and skeet/trap layouts follow ISSF/NSSA dimensions.

### US-1.3: Dense vegetation

**As a** visual explorer, **I want** lush grass, bushes and trees that move in the wind **so that** the environment feels alive.

- **Priority:** M | **Estimate:** 13
- **Acceptance Criteria:**
  - Grass is drawn with GPU instancing (at least 100k blades near the player) and fades out with distance.
  - Trees use several LODs plus impostors/billboards in the far distance.
  - A vertex shader moves vegetation in time with the global wind direction and strength.
  - Foliage uses alpha-to-coverage or dithered transparency with subsurface/translucency approximation.

### US-1.4: Distant scenery and skyline

**As a** player, **I want** to see believable hills, forest lines and sky on the horizon **so that** the world feels large.

- **Priority:** M | **Estimate:** 5
- **Acceptance Criteria:**
  - A high-resolution HDRI or procedural sky (physically based atmospheric scattering) fills the background.
  - Distant mountains/forests use low-poly meshes or a backdrop with aerial perspective fog.
  - There is no visible world edge from any shooting station.

### US-1.5: Multiple shooting locations

**As a** player, **I want** to choose between different venues (for example an English countryside estate, an alpine valley, a desert range, a coastal cliff) **so that** I get visual variety.

- **Priority:** S | **Estimate:** 13 per venue
- **Acceptance Criteria:**
  - Each venue has its own terrain, vegetation set, HDRI/sky preset and ambient sound.
  - Venues load on demand with a loading screen and progress indicator.

### US-1.6: Ambient life and details

**As a** visual explorer, **I want** small details such as birds, insects, flags, spent shells and dust **so that** the scene feels authentic.

- **Priority:** C | **Estimate:** 5
- **Acceptance Criteria:**
  - Windsocks and flags show the current wind direction.
  - Spent shell casings fall and stay near the stand (capped and pooled).
  - Particle systems add dust motes, pollen or falling leaves depending on venue and season.

### US-1.7: Water and reflections

**As a** visual explorer, **I want** realistic water (pond, lake or sea) at certain venues **so that** the scenery is richer.

- **Priority:** C | **Estimate:** 8
- **Acceptance Criteria:**
  - Water uses planar or screen-space reflections, refraction, Fresnel and animated normal maps.
  - Clay fragments that land in water make a splash particle effect.

---

## Epic 2: Lighting, Atmosphere & Weather

> Goal: lighting that gets as close to photorealism as real-time WebGL allows.

### US-2.1: Physically based lighting

**As a** visual explorer, **I want** physically correct sunlight and ambient lighting **so that** materials look real.

- **Priority:** M | **Estimate:** 8
- **Acceptance Criteria:**
  - Rendering uses `MeshStandardMaterial`/`MeshPhysicalMaterial` with a linear workflow, ACES or AgX tone mapping and sRGB output.
  - Image-based lighting comes from a PMREM-processed HDRI environment map.
  - The directional sun light uses cascaded shadow maps (CSM) with soft shadows (PCF/PCSS) and no visible shadow acne or peter-panning.
  - Physically based light units are used (lux / candela).

### US-2.2: Post-processing pipeline

**As a** visual explorer, **I want** cinematic post-processing **so that** the image looks like a high-end camera.

- **Priority:** M | **Estimate:** 8
- **Acceptance Criteria:**
  - Effects: SSAO/GTAO, bloom, filmic tone mapping, color grading (LUT), anti-aliasing (SMAA/TAA), subtle vignette.
  - Optional effects: depth of field (when aiming down sights), motion blur, chromatic aberration, lens flare toward the sun.
  - Each effect can be switched on or off in the graphics settings.

### US-2.3: Time of day

**As a** player, **I want** to pick the time of day (dawn, midday, golden hour, dusk) **so that** I can shoot in different lighting conditions.

- **Priority:** S | **Estimate:** 5
- **Acceptance Criteria:**
  - Sun position, sky color, fog color and light intensity change to match the time.
  - At golden hour, low-angle light makes long shadows and sun glare that affects visibility.
  - Clay visibility against the sky changes with the lighting.

### US-2.4: Dynamic weather

**As an** enthusiast, **I want** weather conditions (clear, overcast, light rain, fog, wind) **so that** shooting is more challenging and varied.

- **Priority:** S | **Estimate:** 13
- **Acceptance Criteria:**
  - Volumetric or layered clouds render in the sky. Overcast weather softens shadows and lowers contrast.
  - Rain adds GPU particle rain, wet surface shading (darker albedo, lower roughness, puddles) and rain audio.
  - Fog reduces visibility through height/exponential fog.
  - Wind speed and direction change clay trajectories (see US-4.3).

### US-2.5: Volumetric atmosphere

**As a** visual explorer, **I want** god rays and atmospheric haze **so that** the scene has depth.

- **Priority:** C | **Estimate:** 5
- **Acceptance Criteria:**
  - Light shafts show through tree canopies when the sun is low.
  - Aerial perspective blends distant objects toward the sky color.

---

## Epic 3: Shotgun & Shooting Mechanics

> Goal: authentic shotgun handling that rewards real clay-shooting technique.

### US-3.1: First-person shotgun view

**As a** player, **I want** to see a detailed shotgun in first person **so that** I feel like I'm holding it.

- **Priority:** M | **Estimate:** 8
- **Acceptance Criteria:**
  - A high-detail over-and-under shotgun model with PBR materials (engraved steel receiver, oiled walnut stock, blued barrels).
  - The weapon is drawn in a separate pass/layer so it never clips into the environment.
  - Idle sway, breathing motion and mount/unmount animations are included.

### US-3.2: Mount and aim

**As a** player, **I want** to mount the gun to my shoulder and aim along the rib **so that** aiming feels authentic.

- **Priority:** M | **Estimate:** 5
- **Acceptance Criteria:**
  - Right mouse button / left trigger mounts the gun, and the camera aligns with the bead sight.
  - Mouse/stick sensitivity can be changed separately for hip and mounted states.
  - An optional low-gun start (the enthusiast setting) needs the player to mount after calling "Pull".

### US-3.3: Firing and shot pattern

**As an** enthusiast, **I want** realistic shot-pattern simulation **so that** hits depend on accuracy and choke.

- **Priority:** M | **Estimate:** 8
- **Acceptance Criteria:**
  - Each shot fires a cloud of pellets (for example about 350 pellets for a 28 g load of #7.5), modeled as a spreading cone or as individual raycasts.
  - Pattern spread depends on the choke (Cylinder, IC, Modified, IM, Full) and distance.
  - Shot travels at a finite speed (about 400 m/s), so the player has to lead the target.
  - A hit counts when at least N pellets (configurable, for example 3) intersect the clay's bounding volume.

### US-3.4: Two barrels and reloading

**As a** player, **I want** two shots per load and a reload action **so that** gameplay matches a real over-and-under.

- **Priority:** M | **Estimate:** 3
- **Acceptance Criteria:**
  - The player can fire 2 shots before reloading.
  - The reload animation opens the action, ejects shells, loads new ones and closes it.
  - The HUD shows which barrels are loaded.

### US-3.5: Recoil

**As a** player, **I want** the gun to recoil when fired **so that** each shot feels powerful.

- **Priority:** M | **Estimate:** 3
- **Acceptance Criteria:**
  - Camera kick and weapon animation play, with recovery over about 250 ms.
  - Muzzle flash and a light smoke puff appear at the muzzle.
  - Recoil strength can be reduced for accessibility (US-11.x).

### US-3.6: Gun customization

**As an** enthusiast, **I want** to choose the gun, choke and cartridge load **so that** I can tune my setup for each discipline.

- **Priority:** C | **Estimate:** 8
- **Acceptance Criteria:**
  - At least 3 guns (sporting O/U, trap gun, semi-auto) with different handling stats.
  - Choke and load choices affect the pattern (US-3.3).
  - The selected loadout is saved per discipline.

### US-3.7: Shot trail and hit feedback (training aid)

**As a** casual player, **I want** an optional visual of where my shot went compared with the clay **so that** I can learn to lead targets.

- **Priority:** S | **Estimate:** 5
- **Acceptance Criteria:**
  - Training mode shows a ghost shot-cloud and the clay's position at the moment of impact.
  - A text hint tells the player whether they were "behind", "ahead", "over" or "under".

---

## Epic 4: Clay Targets & Physics

> Goal: clay flight and breaks that look and behave like the real thing.

### US-4.1: Clay target models

**As a** player, **I want** clays that look like real ones (standard 110 mm orange/black dome) **so that** targets are authentic.

- **Priority:** M | **Estimate:** 3
- **Acceptance Criteria:**
  - Target types: Standard, Midi, Mini, Battue, Rabbit, Rocket. Each has the correct dimensions.
  - PBR materials with slight surface roughness. Colors include orange, black, white, pink and green.

### US-4.2: Realistic flight trajectory

**As an** enthusiast, **I want** clays to fly with realistic aerodynamics **so that** they rise, slow down, curl and drop naturally.

- **Priority:** M | **Estimate:** 8
- **Acceptance Criteria:**
  - Flight uses a physics model with initial velocity, gravity, drag, lift from spin and spin decay.
  - Trap launch speed is about 80–100 km/h, with a typical flight range of 65–75 m.
  - Battue targets edge on and then turn and drop. Rabbits roll and bounce along the ground.
  - The simulation runs at a fixed timestep (for example 120 Hz) and is deterministic for replays.

### US-4.3: Wind influence

**As an** enthusiast, **I want** wind to change clay trajectories **so that** every presentation is a little different.

- **Priority:** S | **Estimate:** 3
- **Acceptance Criteria:**
  - Wind vector (speed and direction) comes from the weather system (US-2.4).
  - Gusts change wind strength over time, within limits.

### US-4.4: Satisfying target breaks

**As a** player, **I want** clays to shatter realistically when hit **so that** hitting a target feels rewarding.

- **Priority:** M | **Estimate:** 8
- **Acceptance Criteria:**
  - Pre-fractured meshes (Voronoi) split into fragments that inherit momentum plus an impulse from the shot.
  - Break severity scales with the number of pellets that hit: a "chip" (small piece), a "break", or a "smoke ball" (dust cloud).
  - A dust/powder particle effect in the clay's color appears.
  - Fragments fall to the ground and stay a limited time (pooled, then they fade out).

### US-4.5: Trap machines

**As an** enthusiast, **I want** visible trap machines that throw clays **so that** I understand where targets come from.

- **Priority:** S | **Estimate:** 5
- **Acceptance Criteria:**
  - Trap machine models with a throwing-arm animation that matches each launch.
  - Configurable per machine: position, angle, elevation, speed, oscillation and target type.

### US-4.6: Pull and call system

**As a** player, **I want** to call "Pull!" to launch the target **so that** I control the timing like on a real range.

- **Priority:** M | **Estimate:** 3
- **Acceptance Criteria:**
  - A key or button press calls "Pull". Optional voice activation uses the Web Speech API / microphone level.
  - A configurable random release delay (0–0.5 s or more) mimics a human trapper or acoustic release.

---

## Epic 5: Game Modes & Disciplines

### US-5.1: Trap (Down-the-Line / Olympic Trap)

**As an** enthusiast, **I want** to play a trap round **so that** I can practice going-away targets.

- **Priority:** M | **Estimate:** 8
- **Acceptance Criteria:**
  - 5 stations and 25 targets per round. The player rotates stations after every 5 targets.
  - Target angles fit the discipline rules (DTL: up to 22° either side. Olympic: 15 traps with fixed schemes).
  - Two shots per target are allowed where the rules permit (scored as first barrel or second barrel).

### US-5.2: Skeet

**As an** enthusiast, **I want** to play skeet **so that** I can practice crossing targets.

- **Priority:** M | **Estimate:** 8
- **Acceptance Criteria:**
  - High house and low house, 8 stations in a semicircle, standard 25-target sequence including doubles.
  - Option rules for the first missed target are included.

### US-5.3: Sporting clays course

**As an** enthusiast, **I want** a sporting course with varied stands **so that** I face realistic hunting-style presentations.

- **Priority:** S | **Estimate:** 13
- **Acceptance Criteria:**
  - At least 10 stands across the venue, each with unique presentations (crossers, incomers, teal, rabbits, loopers, report pairs, simultaneous pairs).
  - The player moves between stands with a short walk/teleport transition.

### US-5.4: Free practice

**As a** casual player, **I want** a free practice mode with full control over target settings **so that** I can train specific shots.

- **Priority:** M | **Estimate:** 5
- **Acceptance Criteria:**
  - Target type, speed, angle, distance, frequency and pairs can all be configured.
  - Unlimited ammo with no scoring pressure. Optional slow motion.

### US-5.5: Tutorial

**As a** new player, **I want** a guided tutorial **so that** I learn the controls and basic lead technique.

- **Priority:** M | **Estimate:** 5
- **Acceptance Criteria:**
  - Step-by-step lessons: mounting, calling pull, a going-away target, a crossing target with lead, doubles.
  - Context prompts appear, and the player can skip and replay the tutorial.

### US-5.6: Challenge / arcade mode

**As a** casual player, **I want** timed challenges with combos **so that** I get quick, fun sessions.

- **Priority:** C | **Estimate:** 5
- **Acceptance Criteria:**
  - Waves of targets under a time limit, with combo multipliers and bonus targets.

### US-5.7: Local multiplayer (hot-seat)

**As a** player, **I want** to take turns with friends on the same device **so that** we can compete together.

- **Priority:** C | **Estimate:** 5
- **Acceptance Criteria:**
  - 2–6 players with names. Turns rotate according to the discipline rules, and a shared scorecard is shown.

### US-5.8: Online multiplayer

**As a** competitive player, **I want** to compete online in real time **so that** I can play against others.

- **Priority:** W | **Estimate:** 21+
- Deferred to a future release.

---

## Epic 6: Scoring, Progression & Stats

### US-6.1: Discipline-accurate scoring

**As a** competitive player, **I want** scoring that follows official rules **so that** results are comparable with real competitions.

- **Priority:** M | **Estimate:** 5
- **Acceptance Criteria:**
  - A scorecard tracks hit/miss per target, with first and second barrel kills marked where relevant.
  - The end-of-round summary shows a total out of 25 (or the course total).

### US-6.2: Personal statistics

**As a** competitive player, **I want** detailed statistics **so that** I can see my strengths and weaknesses.

- **Priority:** S | **Estimate:** 5
- **Acceptance Criteria:**
  - Stats: hit percentage per discipline, per station, per target type and per presentation angle. Average reaction time. Miss tendencies (behind/ahead).
  - Stored locally in IndexedDB/localStorage.

### US-6.3: Local high scores

**As a** player, **I want** a high score table **so that** I can try to beat my best.

- **Priority:** M | **Estimate:** 2
- **Acceptance Criteria:**
  - The top 10 scores per discipline and venue are saved with date and settings.

### US-6.4: Online leaderboards

**As a** competitive player, **I want** global leaderboards **so that** I can compare with other players.

- **Priority:** C | **Estimate:** 8
- **Acceptance Criteria:**
  - Scores are submitted to a backend API with basic anti-cheat (server-side validation of a replay seed).
  - Leaderboards filter by discipline, venue, week and all time.

### US-6.5: Achievements and unlocks

**As a** casual player, **I want** achievements and unlockable content **so that** I have long-term goals.

- **Priority:** C | **Estimate:** 5
- **Acceptance Criteria:**
  - Examples: "First 25 straight", "100 smoke balls", "Golden hour master".
  - Unlocks include venues, guns, clay colors and times of day.

### US-6.6: Replay system

**As a** player, **I want** to watch replays of my shots, including slow motion and free camera **so that** I can study my technique and enjoy the breaks.

- **Priority:** C | **Estimate:** 8
- **Acceptance Criteria:**
  - Deterministic replay comes from recorded inputs and a random seed.
  - Playback controls: play, pause, slow motion and a free orbit camera.

---

## Epic 7: Audio

### US-7.1: Realistic gunshot audio

**As a** player, **I want** powerful, realistic shotgun sounds **so that** each shot has impact.

- **Priority:** M | **Estimate:** 5
- **Acceptance Criteria:**
  - Multiple sampled shot variations are randomized to avoid repetition.
  - Echo/reverb from the environment matches the venue (open field, valley, forest), using a convolution reverb.
  - Separate sounds for mechanical actions: opening, ejecting, loading and closing the gun.

### US-7.2: Spatial audio

**As a** player, **I want** 3D positional sound for trap machines, clay breaks and the environment **so that** I can locate targets by ear.

- **Priority:** M | **Estimate:** 3
- **Acceptance Criteria:**
  - Uses Web Audio API `PannerNode` (HRTF) through three.js `PositionalAudio`.
  - Trap release "clunk" and clay whoosh are positional, with distance attenuation.

### US-7.3: Ambient soundscape

**As a** visual explorer, **I want** ambient sounds (birdsong, wind in trees, distant shots, rain) **so that** the world feels immersive.

- **Priority:** S | **Estimate:** 3
- **Acceptance Criteria:**
  - Layered ambient loops per venue that respond to weather and time of day.

### US-7.4: Audio settings

**As a** player, **I want** separate volume sliders **so that** I can balance the audio mix.

- **Priority:** M | **Estimate:** 1
- **Acceptance Criteria:**
  - Sliders: Master, Effects, Ambient, UI, Voice/Referee.
  - An option to simulate hearing protection (muffled gunshots).

---

## Epic 8: UI / HUD & Menus

### US-8.1: Main menu

**As a** player, **I want** a polished main menu with a live 3D background **so that** the game looks premium from the start.

- **Priority:** M | **Estimate:** 5
- **Acceptance Criteria:**
  - Menu items: Play, Practice, Tutorial, Settings, Stats, Credits.
  - Background shows a slow cinematic camera flythrough of the venue.

### US-8.2: Minimal, immersive HUD

**As a** player, **I want** a clean HUD that doesn't block the view **so that** immersion is kept.

- **Priority:** M | **Estimate:** 3
- **Acceptance Criteria:**
  - Shows loaded barrels, current station, target count, score and a wind indicator.
  - The HUD can be hidden completely (immersive mode). The crosshair is optional and off by default for realism.

### US-8.3: Round summary screen

**As a** player, **I want** a summary after each round **so that** I can review my performance.

- **Priority:** M | **Estimate:** 3
- **Acceptance Criteria:**
  - Shows the scorecard, hit percentage, a new high score badge, and Retry / Next / Menu buttons.

### US-8.4: Loading screen

**As a** player, **I want** an informative loading screen **so that** waiting doesn't feel long.

- **Priority:** M | **Estimate:** 2
- **Acceptance Criteria:**
  - Shows a progress bar driven by three.js `LoadingManager`, and shooting tips rotate.

### US-8.5: Photo mode

**As a** visual explorer, **I want** a photo mode **so that** I can capture and share beautiful shots.

- **Priority:** C | **Estimate:** 5
- **Acceptance Criteria:**
  - Pauses the game and gives a free camera, with controls for FOV, DOF, exposure, filters and time of day.
  - Exports a high-resolution PNG screenshot.

### US-8.6: Pause menu

**As a** player, **I want** to pause at any time **so that** I can take a break or change settings.

- **Priority:** M | **Estimate:** 1
- **Acceptance Criteria:**
  - Pressing Esc or Start pauses the game. Pointer lock is released and the simulation freezes.

---

## Epic 9: Controls & Input

### US-9.1: Mouse and keyboard

**As a** PC player, **I want** precise mouse aiming **so that** I can track targets smoothly.

- **Priority:** M | **Estimate:** 3
- **Acceptance Criteria:**
  - Uses the Pointer Lock API with raw input (`unadjustedMovement` where supported).
  - Sensitivity and invert-Y options are available, and keys can be rebound.

### US-9.2: Gamepad support

**As a** player, **I want** to use a gamepad **so that** I can play from the couch.

- **Priority:** S | **Estimate:** 3
- **Acceptance Criteria:**
  - Uses the Gamepad API with Xbox/PlayStation mappings.
  - Settings for configurable dead zones, response curves and optional aim assist (slowdown only).

### US-9.3: Touch controls (mobile/tablet)

**As a** mobile player, **I want** touch controls **so that** I can play on a tablet.

- **Priority:** C | **Estimate:** 5
- **Acceptance Criteria:**
  - Drag to aim, a tap button to fire, and optional gyroscope aiming.

### US-9.4: VR support (WebXR)

**As a** VR owner, **I want** to play in virtual reality with tracked controllers **so that** I get maximum immersion.

- **Priority:** W | **Estimate:** 21+
- Deferred. The architecture should not rule it out (camera rig abstraction).

---

## Epic 10: Performance & Graphics Settings

### US-10.1: Graphics quality presets

**As a** player, **I want** Low / Medium / High / Ultra presets **so that** the game runs well on my hardware.

- **Priority:** M | **Estimate:** 5
- **Acceptance Criteria:**
  - Presets control shadow resolution, vegetation density, draw distance, post-processing, texture resolution and pixel ratio.
  - A preset is detected automatically on first launch (GPU tier detection, for example `detect-gpu`).
  - Individual settings can be changed by hand.

### US-10.2: Target frame rate

**As a** player, **I want** smooth frame rates **so that** aiming feels responsive.

- **Priority:** M | **Estimate:** 8
- **Acceptance Criteria:**
  - **High preset:** 60 FPS at 1440p on a mid-range desktop GPU (for example RTX 3060).
  - **Low preset:** 60 FPS at 1080p on integrated graphics (for example Intel Iris Xe / Apple M1).
  - Input-to-photon latency stays under 50 ms on the reference hardware.
  - No frame hitches over 33 ms during target breaks (object pooling, no GC spikes).

### US-10.3: Dynamic resolution

**As a** player, **I want** resolution to adjust automatically under heavy load **so that** frame rate stays stable.

- **Priority:** S | **Estimate:** 3
- **Acceptance Criteria:**
  - Render scale moves between 50% and 100% based on frame-time history, with upscaling and sharpening.

### US-10.4: Fast loading and asset streaming

**As a** player, **I want** the game to start quickly **so that** I'm not waiting long.

- **Priority:** M | **Estimate:** 5
- **Acceptance Criteria:**
  - First interactive frame (main menu) in under 5 s on a 50 Mbps connection.
  - KTX2 textures, Draco/Meshopt meshes and lazy loading of venue-specific assets.
  - Assets are cached with a Service Worker for repeat visits.

### US-10.5: Rendering optimizations

**As a** developer, **I want** efficient rendering techniques **so that** high visual fidelity is affordable.

- **Priority:** M | **Estimate:** 8
- **Acceptance Criteria:**
  - Frustum culling, instancing (`InstancedMesh` / `BatchedMesh`), LOD, texture atlases, and shadow casters limited by distance.
  - Draw calls stay under 500 per frame and triangles under 3M on the High preset.
  - The WebGPU renderer is used when available, with a fallback to WebGL2.

---

## Epic 11: Accessibility

### US-11.1: Colorblind-friendly targets

**As a** colorblind player, **I want** to choose clay colors and contrast modes **so that** I can see targets clearly.

- **Priority:** S | **Estimate:** 2
- **Acceptance Criteria:**
  - A clay color picker and an optional high-contrast outline on targets.
  - Colorblind filter presets (protanopia, deuteranopia, tritanopia) for the UI.

### US-11.2: Reduced motion and recoil

**As a** player sensitive to motion, **I want** to reduce camera shake, recoil and motion blur **so that** I can play comfortably.

- **Priority:** S | **Estimate:** 2
- **Acceptance Criteria:**
  - Separate toggles/sliders for camera shake, recoil intensity, motion blur and head bob.

### US-11.3: Difficulty and assist options

**As a** casual player, **I want** assist options (slower clays, larger hitbox, lead indicator) **so that** I can enjoy the game whatever my skill level.

- **Priority:** S | **Estimate:** 3
- **Acceptance Criteria:**
  - Assists can be switched on one by one. Scores made with assists are tagged and kept off the leaderboard.

### US-11.4: Subtitles and visual sound cues

**As a** deaf or hard-of-hearing player, **I want** visual cues for audio events **so that** I don't miss important information.

- **Priority:** S | **Estimate:** 2
- **Acceptance Criteria:**
  - A visual indicator for target launch direction. Subtitles for referee calls ("Pull", "Lost", "Dead").

### US-11.5: Scalable UI

**As a** player with low vision, **I want** to scale UI text **so that** menus and HUD are readable.

- **Priority:** S | **Estimate:** 1
- **Acceptance Criteria:**
  - UI scale from 75% to 200%. Menus meet WCAG AA contrast.

---

## Epic 12: Technical Foundation & Tooling

### US-12.1: Project setup

**As a** developer, **I want** a modern build setup **so that** development is fast and maintainable.

- **Priority:** M | **Estimate:** 3
- **Acceptance Criteria:**
  - Vite, TypeScript, ESLint and Prettier, with three.js pinned to a specific version.
  - Folder structure: `src/core`, `src/rendering`, `src/environment`, `src/gameplay`, `src/physics`, `src/audio`, `src/ui`, `public/assets`.

### US-12.2: Game architecture

**As a** developer, **I want** a clear game-loop and state architecture **so that** features can be added safely.

- **Priority:** M | **Estimate:** 5
- **Acceptance Criteria:**
  - A fixed-timestep simulation separate from the variable-rate render loop, with interpolation.
  - A game state machine (Boot, Menu, Loading, Playing, Paused, Summary).
  - A component- or system-based structure (an ECS-lite pattern is fine), with an event bus for decoupled systems.

### US-12.3: Asset pipeline

**As an** artist, **I want** a documented asset pipeline **so that** I can add photorealistic assets consistently.

- **Priority:** M | **Estimate:** 5
- **Acceptance Criteria:**
  - Blender → glTF export guidelines (scale, naming, PBR channel packing ORM).
  - Automated compression script (`gltf-transform`: KTX2/UASTC/ETC1S, Meshopt/Draco, texture resizing).
  - Guidance on sourcing assets with clear licenses (for example Poly Haven, Quixel Megascans, ambientCG), with license tracking in `docs/assets-licenses.md`.

### US-12.4: Debug and profiling tools

**As a** developer, **I want** in-game debug tools **so that** I can tune visuals and performance.

- **Priority:** M | **Estimate:** 3
- **Acceptance Criteria:**
  - A `lil-gui` panel for lighting, post-processing, wind and trap parameters (dev builds only).
  - `stats.js` / `three-perf` overlay showing FPS, draw calls, triangles and memory.
  - Trajectory and shot-pattern debug visualization.

### US-12.5: Automated testing

**As a** developer, **I want** automated tests **so that** regressions are caught early.

- **Priority:** S | **Estimate:** 5
- **Acceptance Criteria:**
  - Unit tests (Vitest) for ballistics, clay physics, scoring rules and the state machine.
  - Visual regression snapshots of key scenes (Playwright) with fixed seeds.
  - Performance benchmark scene run in CI.

### US-12.6: Browser compatibility and deployment

**As a** player, **I want** the game to work in all modern browsers **so that** I can play wherever I am.

- **Priority:** M | **Estimate:** 3
- **Acceptance Criteria:**
  - Supported: latest Chrome, Edge, Firefox and Safari (desktop), plus Safari iOS / Chrome Android as best effort.
  - A friendly message is shown if WebGL2 is not available.
  - Deployed as a static site (for example GitHub Pages / Netlify / Cloudflare Pages) with CI/CD.

### US-12.7: Settings persistence

**As a** player, **I want** my settings and progress saved **so that** I don't have to set them up again.

- **Priority:** M | **Estimate:** 2
- **Acceptance Criteria:**
  - Settings, stats and unlocks are saved in localStorage/IndexedDB with schema versioning and migration.

---

## Release Plan

### MVP (Milestone 1): "First Shot"

A playable vertical slice at a single venue, with realistic visuals as the baseline.

- US-1.1, 1.2, 1.3, 1.4
- US-2.1, 2.2
- US-3.1, 3.2, 3.3, 3.4, 3.5
- US-4.1, 4.2, 4.4, 4.6
- US-5.1, 5.4, 5.5
- US-6.1, 6.3
- US-7.1, 7.2, 7.4
- US-8.1, 8.2, 8.3, 8.4, 8.6
- US-9.1
- US-10.1, 10.2, 10.4, 10.5
- US-12.1, 12.2, 12.3, 12.4, 12.6, 12.7

### Milestone 2: "Full Range"

- US-1.5 (2nd venue), 1.6
- US-2.3, 2.4
- US-3.7
- US-4.3, 4.5
- US-5.2, 5.3
- US-6.2
- US-7.3
- US-9.2
- US-10.3
- US-11.1 – 11.5
- US-12.5

### Milestone 3: "Polish & Community"

- US-1.5 (additional venues), 1.7
- US-2.5
- US-3.6
- US-5.6, 5.7
- US-6.4, 6.5, 6.6
- US-8.5
- US-9.3

### Future / Backlog

- US-5.8 Online multiplayer
- US-9.4 VR (WebXR)

---

## Definition of Done

A user story is **done** when:

1. All acceptance criteria are met and checked by a team member who did not implement it.
2. The code is reviewed, merged to `main`, and passes lint, type checks and automated tests.
3. Performance budgets (US-10.2) are still met on the reference hardware for both the Low and High presets.
4. It works in the latest Chrome, Firefox, Edge and Safari.
5. New assets are compressed with the pipeline (US-12.3), and their licenses are recorded.
6. Any relevant settings are exposed and saved.
7. Documentation (README / docs) is updated where needed.
