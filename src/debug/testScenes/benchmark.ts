import {
  Color,
  DirectionalLight,
  HemisphereLight,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  TorusGeometry,
  Vector3,
} from 'three';
import type { Engine } from '@core/Engine';
import type { System } from '@core/SystemRegistry';
import type { TestScene } from './types';

// Sized to run in seconds with software rendering (SwiftShader) in CI
const INSTANCES = 3000;
const MESHES = 300;
const MATERIALS = 12;

/**
 * Performance benchmark scene (T-12.5.7): a fixed, seeded workload that touches the main
 * engine paths: many draw calls, an instanced mesh with per-frame matrix updates, a system
 * running in fixed steps, and debug drawing. Keep it stable: changing it invalidates baselines.
 */
export const benchmarkScene: TestScene = {
  name: 'benchmark',
  description: `${MESHES} meshes / ${MATERIALS} materials, ${INSTANCES} animated instances`,
  async setup(engine) {
    const { scene, rig, rng } = engine;
    scene.background = new Color(0x87a9c9);
    scene.add(new HemisphereLight(0xbfd6ff, 0x5a4a32, 1.2));
    const sun = new DirectionalLight(0xffffff, 2.5);
    sun.position.set(5, 10, 4);
    scene.add(sun);

    const ground = new Mesh(
      new PlaneGeometry(200, 200),
      new MeshStandardMaterial({ color: 0x55603f }),
    );
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);

    const materials = Array.from(
      { length: MATERIALS },
      (_, i) =>
        new MeshStandardMaterial({
          color: new Color().setHSL(i / MATERIALS, 0.6, 0.5),
          roughness: 0.5,
        }),
    );
    const torus = new TorusGeometry(0.4, 0.12, 12, 24);
    const spinning: Mesh[] = [];
    for (let i = 0; i < MESHES; i++) {
      const mesh = new Mesh(torus, materials[i % MATERIALS]);
      mesh.position.set(rng.range(-25, 25), rng.range(0.5, 6), rng.range(-60, -5));
      scene.add(mesh);
      spinning.push(mesh);
    }

    const instanced = new InstancedMesh(
      new IcosahedronGeometry(0.15, 0),
      new MeshStandardMaterial({ color: 0xffaa55 }),
      INSTANCES,
    );
    const bases: Vector3[] = [];
    const matrix = new Matrix4();
    for (let i = 0; i < INSTANCES; i++) {
      const p = new Vector3(rng.range(-40, 40), rng.range(0.2, 10), rng.range(-80, -5));
      bases.push(p);
      instanced.setMatrixAt(i, matrix.makeTranslation(p.x, p.y, p.z));
    }
    instanced.frustumCulled = false;
    scene.add(instanced);

    // Animates everything in fixed steps, like gameplay systems will
    const dummy = new Object3D();
    const axis = new Vector3(0, 1, 0);
    const ringCenter = new Vector3(0, 0.05, -10);
    const spin = new Quaternion();
    let t = 0;
    const animation: System<Engine> = {
      name: 'benchmark-animation',
      fixedUpdate: (dt) => {
        t += dt;
        spin.setFromAxisAngle(axis, dt * 2);
        for (const mesh of spinning) mesh.quaternion.multiply(spin);
        for (let i = 0; i < INSTANCES; i++) {
          const base = bases[i]!;
          dummy.position.set(base.x, base.y + Math.sin(t * 2 + i) * 0.3, base.z);
          dummy.updateMatrix();
          instanced.setMatrixAt(i, dummy.matrix);
        }
        instanced.instanceMatrix.needsUpdate = true;
      },
      update: () => {
        engine.debugDraw.circle(ringCenter, axis, 3 + Math.sin(t), { color: 0xffff00 }, 64);
      },
    };
    await engine.systems.add(animation);

    rig.setPosition(0, 0, 0);
    rig.setYawPitch(0, -0.05);
  },
};
