import {
  BoxGeometry,
  Color,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  SphereGeometry,
  SRGBColorSpace,
} from 'three';
import { setupLighting } from '@environment/previewVenue';
import type { TestScene } from './types';

/** X-Rite ColorChecker Classic, standard sRGB values (rows of 6, dark skin first). */
export const COLOR_CHECKER_SRGB: readonly [number, number, number][] = [
  [115, 82, 68],
  [194, 150, 130],
  [98, 122, 157],
  [87, 108, 67],
  [133, 128, 177],
  [103, 189, 170],
  [214, 126, 44],
  [80, 91, 166],
  [193, 90, 99],
  [94, 60, 108],
  [157, 188, 64],
  [224, 163, 46],
  [56, 61, 150],
  [70, 148, 73],
  [175, 54, 60],
  [231, 199, 31],
  [187, 86, 149],
  [8, 133, 161],
  [243, 243, 242],
  [200, 200, 200],
  [160, 160, 160],
  [122, 122, 121],
  [85, 85, 85],
  [52, 52, 52],
];

/** Where the flat 18% gray card sits; tests read its pixel to check the exposure. */
export const GRAY_CARD_POSITION = { x: -1.3, y: 0.9, z: -4 } as const;

const albedo = (linear: number) =>
  new MeshStandardMaterial({ color: new Color(linear, linear, linear), roughness: 0.95 });

/**
 * Material calibration scene (T-2.1.6): validates the PBR pipeline under the real sky
 * lighting (US-2.1). Contains:
 *  - an 18% gray card lying flat (exposure is metered so it renders as middle gray), plus
 *    upright 18% gray, 90% white and 4% black cards
 *  - spheres: diffuse 18% gray, chrome (metal, roughness 0), brushed metal, glossy plastic
 *  - a ColorChecker (24 patches) for checking hue/saturation of the tone mapping
 *  - a neutral 18% ground so shadows and bounce light are easy to judge
 * Open in the dev server with `/?scene=calibration`.
 */
export const calibrationScene: TestScene = {
  name: 'calibration',
  description: 'Gray cards, chrome/diffuse spheres and a ColorChecker under the sky lighting',
  async setup(engine) {
    const { scene, rig } = engine;

    const ground = new Mesh(new PlaneGeometry(60, 60), albedo(0.18));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    const add = (mesh: Mesh, x: number, y: number, z: number) => {
      mesh.position.set(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
      return mesh;
    };

    // Flat gray card on a post (metering reference) and upright reference cards
    const g = GRAY_CARD_POSITION;
    add(new Mesh(new BoxGeometry(0.6, 0.02, 0.6), albedo(0.18)), g.x, g.y, g.z);
    add(
      new Mesh(new BoxGeometry(0.05, g.y - 0.01, 0.05), albedo(0.18)),
      g.x,
      (g.y - 0.01) / 2,
      g.z,
    );
    add(new Mesh(new BoxGeometry(0.5, 0.7, 0.02), albedo(0.18)), -2.4, 0.6, -4.5);
    add(new Mesh(new BoxGeometry(0.5, 0.7, 0.02), albedo(0.9)), -3.0, 0.6, -4.5);
    add(new Mesh(new BoxGeometry(0.5, 0.7, 0.02), albedo(0.04)), -3.6, 0.6, -4.5);

    // Spheres
    const sphere = new SphereGeometry(0.35, 64, 32);
    add(new Mesh(sphere, albedo(0.18)), 0, 0.35, -4.2);
    add(
      new Mesh(sphere, new MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0 })),
      0.9,
      0.35,
      -4.2,
    );
    add(
      new Mesh(
        sphere,
        new MeshStandardMaterial({ color: 0xd4af37, metalness: 1, roughness: 0.35 }),
      ),
      1.8,
      0.35,
      -4.2,
    );
    add(
      new Mesh(
        sphere,
        new MeshStandardMaterial({ color: 0xb01010, metalness: 0, roughness: 0.15 }),
      ),
      2.7,
      0.35,
      -4.2,
    );

    // ColorChecker, 6 × 4 patches on an upright board
    const board = add(new Mesh(new BoxGeometry(1.86, 1.26, 0.03), albedo(0.03)), 0.6, 1.25, -5.2);
    board.rotation.x = -0.15;
    const patch = new BoxGeometry(0.27, 0.27, 0.02);
    COLOR_CHECKER_SRGB.forEach(([r, gg, b], i) => {
      const material = new MeshStandardMaterial({
        color: new Color().setRGB(r / 255, gg / 255, b / 255, SRGBColorSpace),
        roughness: 0.9,
      });
      const m = new Mesh(patch, material);
      m.position.set(-0.75 + (i % 6) * 0.3, 0.45 - Math.floor(i / 6) * 0.3, 0.02);
      m.castShadow = m.receiveShadow = true;
      board.add(m);
    });

    await setupLighting(engine);
    rig.setPosition(0, 0, 0);
    rig.setYawPitch(0, -0.18);
  },
};
