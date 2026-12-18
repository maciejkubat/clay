# Cross-Browser Smoke Test (T-12.6.4)

Two layers:

1. **Automated** (every push, in CI): `npx playwright test --project=smoke-chrome` runs the smoke tests against the production build in Chrome. Locally, `npm run test:smoke` runs the same tests in Chrome, Edge, Firefox, WebKit, Android emulation (Pixel 7, Chrome) and iOS emulation (iPhone 15, WebKit). It checks that the game boots to the menu with WebGL 2 and no console errors, that no debug UI ships, and that the unsupported-browser page appears without WebGL 2.
2. **Manual on real browsers and devices** (before each milestone release): covers what emulation can't. That means real Safari, real iOS/Android GPUs, touch, audio unlock and performance.

## Manual pass

Use the Cloudflare Pages preview URL from the PR comment (or production for a release). Record results below.

### Matrix

| Browser | Platform / device                  | Minimum version |
| ------- | ---------------------------------- | --------------- |
| Chrome  | Windows 11, macOS                  | latest          |
| Edge    | Windows 11                         | latest          |
| Firefox | Windows 11, macOS                  | latest          |
| Safari  | macOS (Apple Silicon)              | latest          |
| Safari  | iPhone (iOS, at least A15 chip)    | iOS latest      |
| Chrome  | Android (mid-range, e.g. Pixel 7a) | latest          |

### Steps (per browser)

1. Open the URL in a fresh/private window. The game canvas appears (sky color) with no error page.
2. Open the developer console (or remote inspector for mobile). There are no errors or failed requests.
3. Resize the window, or rotate the device. The canvas fills the viewport without stretching or blank bars.
4. Switch to another tab for about 10 s and come back. No freeze or jump (the loop resets timing).
5. Network tab: `/static/*.js` is served with `content-encoding: br` and `cache-control: ... immutable`. Reloading serves it from cache.
6. Optional: disable hardware acceleration (desktop) and reload. Either the game runs (software WebGL) or the "Your browser can't run Clay Shooting 3D" page appears. Never a blank page.

Gameplay checks (input, audio, performance targets) get added here as the features land: US-9.x controls, US-7.x audio, US-10.2 frame rate.

### Results

| Date | Build / URL | Browser | Device / OS | Result | Notes | Tester |
| ---- | ----------- | ------- | ----------- | ------ | ----- | ------ |
|      |             |         |             |        |       |        |
