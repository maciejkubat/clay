import { expect, test } from '@playwright/test';
import type { Game } from '../../src/core/Game';
import { SHELL_REST_HEIGHT } from '../../src/gameplay/SpentShellSystem';

declare global {
  interface Window {
    clay: Game;
  }
}

/**
 * US-3.1 first-person shotgun view: Blender model + hands load on the Weapon render layer,
 * the weapon camera pass is separate, all rig clips exist and the animation state machine
 * transitions through fire back to idle.
 */
test('loads the first-person shotgun view model and animation state machine', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.goto('/?preview=weapon');
  await page.waitForFunction(() => window.clay?.weapon?.isLoaded === true, undefined, {
    timeout: 60_000,
  });

  const info = await page.evaluate(() => {
    const game = window.clay;
    const weapon = game.weapon;
    const renderer = game.engine.renderer;
    const player = game.engine.rig.playerCamera;
    const weaponCamera = game.engine.rig.weaponCamera;
    let weaponMeshes = 0;
    let visibleInWorld = 0;
    let visibleInWeapon = 0;
    weapon.viewModel?.traverse((object) => {
      const mesh = object as typeof object & { isMesh?: boolean; isSkinnedMesh?: boolean };
      if (!mesh.isMesh && !mesh.isSkinnedMesh) return;
      weaponMeshes++;
      if (player.layers.test(object.layers)) visibleInWorld++;
      if (weaponCamera.layers.test(object.layers)) visibleInWeapon++;
    });
    return {
      clips: weapon.clipNames,
      animation: weapon.currentAnimation,
      weaponMeshes,
      visibleInWorld,
      visibleInWeapon,
      weaponFov: weaponCamera.fov,
      hasPivot: !!weapon.swayPivot,
      rendererCalls: renderer.info.render.calls,
    };
  });

  expect(info.clips).toEqual(
    expect.arrayContaining(['idle', 'mount', 'unmount', 'fire', 'open', 'eject', 'load', 'close']),
  );
  expect(info.animation).toBe('idle');
  expect(info.weaponMeshes).toBeGreaterThan(0);
  expect(info.visibleInWorld).toBe(0);
  expect(info.visibleInWeapon).toBeGreaterThan(0);
  expect(info.weaponFov).toBe(55);
  expect(info.hasPivot).toBe(true);

  // Trigger a one-shot animation and confirm it returns to idle
  await page.evaluate(() => window.clay.weapon.playOnce('fire'));
  await page.waitForFunction(() => window.clay.weapon.currentAnimation === 'fire', undefined, {
    timeout: 30_000,
  });
  await page.waitForFunction(() => window.clay.weapon.currentAnimation === 'idle', undefined, {
    timeout: 30_000,
  });

  // Right mouse cycles the three positions: hip (initial) -> mounted -> unmounted -> hip.
  const tapMount = () =>
    page.evaluate(() => {
      const state = window.clay.input.state;
      state.press('Mouse:2');
      state.release('Mouse:2');
    });
  const settled = (stance: string, animation: string) =>
    page.waitForFunction(
      ({ stance, animation }) => {
        const weapon = window.clay.weapon;
        return (
          weapon.stance === stance &&
          weapon.currentAnimation === animation &&
          !weapon.animator?.isOneShotActive
        );
      },
      { stance, animation },
      { timeout: 30_000 },
    );

  expect(await page.evaluate(() => window.clay.weapon.stance)).toBe('hip');

  await tapMount();
  await settled('mounted', 'idle');
  expect(await page.evaluate(() => window.clay.weapon.isMounted)).toBe(true);

  await tapMount();
  await settled('unmounted', 'unmount');
  // Releasing the button must not change the held unmounted state
  await page.evaluate(() => window.clay.input.state.release('Mouse:2'));
  expect(await page.evaluate(() => window.clay.weapon.isMounted)).toBe(false);

  await tapMount();
  await settled('hip', 'idle');
  const gunOffset = await page.evaluate(() => {
    const gun = window.clay.weapon.viewModel?.getObjectByName('gun');
    return gun ? gun.position.length() : 0;
  });
  expect(gunOffset).toBeLessThan(0.02);

  // Two shots empty the over-and-under, then open -> eject -> load -> close runs and
  // refills both barrels.
  const tapFire = () =>
    page.evaluate(() => {
      const state = window.clay.input.state;
      state.press('Mouse:0');
      state.release('Mouse:0');
    });
  await tapFire();
  await page.waitForFunction(
    () => {
      const weapon = window.clay.weapon;
      return weapon.shells === 1 && weapon.currentAnimation === 'idle';
    },
    undefined,
    { timeout: 30_000 },
  );
  await tapFire();
  await page.waitForFunction(() => window.clay.weapon.shells === 0, undefined, {
    timeout: 30_000,
  });
  for (const clip of ['open', 'eject', 'load', 'close']) {
    await page.waitForFunction((name) => window.clay.weapon.currentAnimation === name, clip, {
      timeout: 60_000,
    });
  }
  await page.waitForFunction(
    () => {
      const weapon = window.clay.weapon;
      return weapon.shells === 2 && !weapon.isReloading && weapon.currentAnimation === 'idle';
    },
    undefined,
    { timeout: 60_000 },
  );

  // T-1.6.2: the two spent hulls are ejected from the open action, fall and settle near the
  // stand, staying active in the pooled shell system.
  await page.waitForFunction(() => window.clay.spentShells.restingCount >= 2, undefined, {
    timeout: 60_000,
  });
  const casings = await page.evaluate(() => {
    const terrain = window.clay.engine.systems.get('terrain') as
      { getHeightAt(x: number, z: number): number } | undefined;
    const out: { x: number; y: number; z: number; ground: number }[] = [];
    window.clay.spentShells.object?.traverse((object) => {
      if (object.name === 'SpentShell' && object.visible) {
        const p = object.position;
        out.push({
          x: p.x,
          y: p.y,
          z: p.z,
          ground: terrain ? terrain.getHeightAt(p.x, p.z) : 0,
        });
      }
    });
    return { active: window.clay.spentShells.activeCount, casings: out };
  });
  expect(casings.active).toBeGreaterThanOrEqual(2);
  expect(casings.casings.length).toBeGreaterThanOrEqual(2);
  for (const casing of casings.casings) {
    expect(casing.y - casing.ground).toBeCloseTo(SHELL_REST_HEIGHT, 2);
    expect(Math.hypot(casing.x, casing.z - 40)).toBeLessThan(10);
  }
  expect(errors).toEqual([]);
});
