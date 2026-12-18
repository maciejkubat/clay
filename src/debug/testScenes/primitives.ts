import {
  BoxGeometry,
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  SphereGeometry,
  TorusKnotGeometry,
  Vector3,
} from 'three';
import type { TestScene } from './types';

/**
 * Rendering smoke scene for visual regression: PBR primitives with a roughness/metalness
 * range, seeded random props and every debug-draw shape. Lights are local to this scene until
 * the real lighting setup exists (US-2.1); expect baseline updates when rendering changes.
 */
export const primitivesScene: TestScene = {
  name: 'primitives',
  description: 'PBR primitives, seeded props and debug-draw shapes',
  setup(engine) {
    const { scene, rig, rng, debugDraw } = engine;
    scene.background = new Color(0x87a9c9);
    scene.add(new HemisphereLight(0xbfd6ff, 0x5a4a32, 1.2));
    const sun = new DirectionalLight(0xffffff, 2.5);
    sun.position.set(5, 10, 4);
    scene.add(sun);

    const ground = new Mesh(
      new PlaneGeometry(40, 40),
      new MeshStandardMaterial({ color: 0x55603f, roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);

    // Roughness (left to right) x metalness (back row metal)
    for (let i = 0; i < 5; i++) {
      for (let metal = 0; metal < 2; metal++) {
        const sphere = new Mesh(
          new SphereGeometry(0.4, 48, 24),
          new MeshStandardMaterial({ color: 0xd08040, roughness: i / 4, metalness: metal }),
        );
        sphere.position.set(-2 + i, 0.4, -4 - metal * 1.2);
        scene.add(sphere);
      }
    }

    const knot = new Mesh(
      new TorusKnotGeometry(0.5, 0.15, 128, 16),
      new MeshStandardMaterial({ color: 0x3060c0, roughness: 0.35 }),
    );
    knot.position.set(3.5, 1.2, -5);
    scene.add(knot);

    // Seeded scatter: changes if the seed or RNG sequence changes
    const boxMaterial = new MeshStandardMaterial({ color: 0x8a6a4a, roughness: 0.8 });
    for (let i = 0; i < 12; i++) {
      const size = rng.range(0.15, 0.45);
      const box = new Mesh(new BoxGeometry(size, size, size), boxMaterial);
      box.position.set(rng.range(-6, 6), size / 2, rng.range(-9, -2.5));
      box.rotation.y = rng.range(0, Math.PI);
      scene.add(box);
    }

    // Debug draw: long duration so the lines survive repeated renderFrame() calls
    const keep = { duration: 1e9 };
    debugDraw.arrow(new Vector3(-3.2, 0.3, -3.5), new Vector3(1, 0.2, -0.3), 1.5, {
      ...keep,
      color: 0x00aaff,
    });
    debugDraw.sphere(new Vector3(-3.5, 1.5, -6), 0.5, { ...keep, color: 0xff4040 });
    debugDraw.box(new Vector3(2.5, 0, -3.5), new Vector3(3.3, 0.8, -2.7), {
      ...keep,
      color: 0xffff00,
    });
    debugDraw.cone(new Vector3(0, 1.6, -1), new Vector3(0, 0.05, -1), 0.06, 8, {
      ...keep,
      color: 0xff00ff,
      xray: true,
    });
    debugDraw.path(
      Array.from(
        { length: 20 },
        (_, i) => new Vector3(-5 + i * 0.5, 0.5 + Math.sin(i / 3) * 1.5 + i * 0.1, -7),
      ),
      { ...keep, color: 0xffffff },
    );

    rig.setPosition(0, 0, 0);
    rig.setYawPitch(0, -0.12);
  },
};
