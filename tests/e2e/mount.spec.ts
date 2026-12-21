import { expect, test, type Page } from '@playwright/test';
import type { Game } from '../../src/core/Game';
import { LOOK_RADIANS_PER_COUNT } from '../../src/gameplay/PlayerLook';
import {
  WEAPON_MOUNTED_POSE,
  WEAPON_VIEW_MODEL_POSE,
  type WeaponStance,
} from '../../src/gameplay/WeaponSystem';

declare global {
  interface Window {
    clay: Game;
  }
}

const tapAction = (page: Page, binding: string) =>
  page.evaluate((binding) => {
    const state = window.clay.input.state;
    state.press(binding);
    state.release(binding);
  }, binding);

const lookOnce = (page: Page, counts: number) =>
  page.evaluate(async (counts) => {
    const state = window.clay.input.state;
    state.addLook(counts, 0);
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
    );
    return window.clay.engine.rig.yaw;
  }, counts);

async function bootWeapon(page: Page): Promise<void> {
  await page.goto('/?preview=weapon');
  await page.waitForFunction(() => window.clay?.weapon?.isLoaded === true, undefined, {
    timeout: 60_000,
  });
}

const waitStance = (page: Page, stance: WeaponStance) =>
  page.waitForFunction(
    (stance) => {
      const weapon = window.clay.weapon;
      const targetBlend = stance === 'mounted' ? 1 : 0;
      return (
        weapon.stance === stance &&
        !weapon.animator?.isOneShotActive &&
        Math.abs(weapon.mountBlendAmount - targetBlend) < 0.001
      );
    },
    stance,
    { timeout: 30_000 },
  );

test('right mouse cycles unmounted, hip and mounted positions with blended aim', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await bootWeapon(page);

  // Default ready position is the hip pose (US-3.1 idle view).
  const hip = await page.evaluate(() => {
    const game = window.clay;
    const rig = game.engine.rig;
    const controls = game.engine.settings.current.controls;
    const pose = game.weapon.viewModel!.position;
    return {
      stance: game.weapon.stance,
      baseFov: game.engine.settings.current.graphics.fov,
      fov: rig.playerCamera.fov,
      cameraOffsetX: rig.playerCamera.position.x,
      mountBlend: rig.mountBlend,
      poseX: pose.x,
      poseY: pose.y,
      poseZ: pose.z,
      mouseSensitivity: controls.mouseSensitivity,
      mountedSensitivity: controls.mountedSensitivity,
    };
  });
  expect(hip.stance).toBe('hip');
  expect(hip.mountBlend).toBe(0);
  expect(hip.fov).toBeCloseTo(hip.baseFov, 1);
  expect(hip.poseX).toBeCloseTo(WEAPON_VIEW_MODEL_POSE.position[0], 3);
  expect(hip.poseY).toBeCloseTo(WEAPON_VIEW_MODEL_POSE.position[1], 3);
  expect(hip.poseZ).toBeCloseTo(WEAPON_VIEW_MODEL_POSE.position[2], 3);

  const beforeHipLook = await page.evaluate(() => window.clay.engine.rig.yaw);
  const afterHipLook = await lookOnce(page, 100);
  expect(afterHipLook - beforeHipLook).toBeCloseTo(
    -100 * LOOK_RADIANS_PER_COUNT * hip.mouseSensitivity,
    4,
  );

  // Hip -> mounted: whole model moves together to the bead-aligned pose, FOV narrows.
  await tapAction(page, 'Mouse:2');
  await waitStance(page, 'mounted');
  const mounted = await page.evaluate(() => {
    const game = window.clay;
    const rig = game.engine.rig;
    const controls = game.engine.settings.current.controls;
    const pose = game.weapon.viewModel!.position;
    return {
      isMounted: game.weapon.isMounted,
      baseFov: game.engine.settings.current.graphics.fov,
      fov: rig.playerCamera.fov,
      cameraOffsetX: rig.playerCamera.position.x,
      mountBlend: rig.mountBlend,
      poseX: pose.x,
      poseY: pose.y,
      poseZ: pose.z,
      mouseSensitivity: controls.mouseSensitivity,
      mountedSensitivity: controls.mountedSensitivity,
    };
  });
  expect(mounted.isMounted).toBe(true);
  expect(mounted.mountBlend).toBeCloseTo(1, 2);
  expect(mounted.fov).toBeLessThan(mounted.baseFov - 1);
  expect(mounted.cameraOffsetX).toBeGreaterThan(0);
  expect(mounted.poseX).toBeCloseTo(WEAPON_MOUNTED_POSE.position[0], 3);
  expect(mounted.poseY).toBeCloseTo(WEAPON_MOUNTED_POSE.position[1], 3);
  expect(mounted.poseZ).toBeCloseTo(WEAPON_MOUNTED_POSE.position[2], 3);

  const beforeMountedLook = await page.evaluate(() => window.clay.engine.rig.yaw);
  const afterMountedLook = await lookOnce(page, 100);
  expect(afterMountedLook - beforeMountedLook).toBeCloseTo(
    -100 * LOOK_RADIANS_PER_COUNT * mounted.mountedSensitivity,
    4,
  );

  // Mounted -> unmounted: gun lowers out of view, camera returns to hip FOV/framing.
  await tapAction(page, 'Mouse:2');
  await waitStance(page, 'unmounted');
  const unmounted = await page.evaluate(() => {
    const game = window.clay;
    const rig = game.engine.rig;
    const pose = game.weapon.viewModel!.position;
    return {
      stance: game.weapon.stance,
      isMounted: game.weapon.isMounted,
      animation: game.weapon.currentAnimation,
      fov: rig.playerCamera.fov,
      baseFov: game.engine.settings.current.graphics.fov,
      cameraOffsetX: rig.playerCamera.position.x,
      poseX: pose.x,
      poseY: pose.y,
      poseZ: pose.z,
    };
  });
  expect(unmounted.stance).toBe('unmounted');
  expect(unmounted.isMounted).toBe(false);
  expect(unmounted.animation).toBe('unmount');
  expect(unmounted.fov).toBeCloseTo(unmounted.baseFov, 1);
  expect(unmounted.cameraOffsetX).toBeCloseTo(0);
  expect(unmounted.poseX).toBeCloseTo(WEAPON_VIEW_MODEL_POSE.position[0], 3);

  // Unmounted -> hip: the gun lifts back to the ready/hip pose, still no zoom.
  await tapAction(page, 'Mouse:2');
  await waitStance(page, 'hip');
  expect(
    await page.evaluate(() => ({
      stance: window.clay.weapon.stance,
      animation: window.clay.weapon.currentAnimation,
      blend: window.clay.engine.rig.mountBlend,
      fov: window.clay.engine.rig.playerCamera.fov,
      baseFov: window.clay.engine.settings.current.graphics.fov,
      poseX: window.clay.weapon.viewModel!.position.x,
    })),
  ).toMatchObject({
    stance: 'hip',
    animation: 'idle',
    blend: 0,
    poseX: WEAPON_VIEW_MODEL_POSE.position[0],
  });
  const hipAgain = await page.evaluate(() => ({
    fov: window.clay.engine.rig.playerCamera.fov,
    baseFov: window.clay.engine.settings.current.graphics.fov,
  }));
  expect(hipAgain.fov).toBeCloseTo(hipAgain.baseFov, 1);

  // Cycle wraps from hip back to mounted.
  await tapAction(page, 'Mouse:2');
  await waitStance(page, 'mounted');
  expect(await page.evaluate(() => window.clay.weapon.stance)).toBe('mounted');
  expect(errors).toEqual([]);
});

test('low-gun start blocks mounting until Pull is called', async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('seeded-low-gun')) {
      localStorage.setItem(
        'clay.settings',
        JSON.stringify({ version: 1, settings: { gameplay: { lowGunStart: true } } }),
      );
      sessionStorage.setItem('seeded-low-gun', '1');
    }
  });
  await bootWeapon(page);
  await waitStance(page, 'unmounted');

  const initial = await page.evaluate(() => ({
    stance: window.clay.weapon.stance,
    mounted: window.clay.weapon.isMounted,
    pullReady: window.clay.weapon.pullReady,
    fov: window.clay.engine.rig.playerCamera.fov,
    baseFov: window.clay.engine.settings.current.graphics.fov,
  }));
  expect(initial.stance).toBe('unmounted');
  expect(initial.mounted).toBe(false);
  expect(initial.pullReady).toBe(false);
  expect(initial.fov).toBeCloseTo(initial.baseFov, 1);

  // Unmounted -> hip is allowed before Pull, then mounting from hip is blocked.
  await tapAction(page, 'Mouse:2');
  await waitStance(page, 'hip');
  expect(await page.evaluate(() => window.clay.weapon.stance)).toBe('hip');

  await tapAction(page, 'Mouse:2');
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => window.clay.weapon.stance)).toBe('hip');

  // Call Pull, then mounting from hip succeeds.
  await tapAction(page, 'Key:Space');
  await page.waitForFunction(() => window.clay.weapon.pullReady === true, undefined, {
    timeout: 10_000,
  });
  await tapAction(page, 'Mouse:2');
  await waitStance(page, 'mounted');
  expect(await page.evaluate(() => window.clay.weapon.isMounted)).toBe(true);

  // Mounted -> unmounted clears Pull; unmounted -> hip -> mounted is blocked again.
  await tapAction(page, 'Mouse:2');
  await waitStance(page, 'unmounted');
  expect(await page.evaluate(() => window.clay.weapon.pullReady)).toBe(false);
  await tapAction(page, 'Mouse:2');
  await waitStance(page, 'hip');
  await tapAction(page, 'Mouse:2');
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => window.clay.weapon.stance)).toBe('hip');

  await tapAction(page, 'Key:Space');
  await page.waitForFunction(() => window.clay.weapon.pullReady === true, undefined, {
    timeout: 10_000,
  });
  await tapAction(page, 'Mouse:2');
  await waitStance(page, 'mounted');
});
