import {
  Color,
  DirectionalLight,
  type Material,
  type Object3D,
  type PerspectiveCamera,
  Vector3,
  type WebGLProgramParametersWithUniforms,
  type WebGLRenderer,
} from 'three';
import { CSM } from 'three/addons/csm/CSM.js';
import { RenderLayer } from '../RenderLayer';

export type ShadowQuality = 'off' | 'low' | 'medium' | 'high';

interface QualityPreset {
  mapSize: number;
  /** Shadow distance in metres. */
  maxFar: number;
  /**
   * Cascade ends as fractions of maxFar (last = 1). Tuned for a shooter: the first cascade
   * covers the stand and gun at ~1-2 cm per texel. (CSM's "practical" split put the first
   * break at ~56 m, i.e. 8 cm texels, which lost small shadows.)
   */
  splits: readonly number[];
  /** PCF blur radius in texels. */
  radius: number;
}

/** Shadow presets (US-10.1 will expose them as part of the quality presets). */
export const SHADOW_QUALITY: Record<Exclude<ShadowQuality, 'off'>, QualityPreset> = {
  low: { mapSize: 1024, maxFar: 150, splits: [0.12, 1], radius: 1 },
  medium: { mapSize: 2048, maxFar: 300, splits: [0.05, 0.25, 1], radius: 1.5 },
  high: { mapSize: 2048, maxFar: 450, splits: [0.03, 0.1, 0.3, 1], radius: 1.5 },
};

/** Distance from the light to the far end of the casters it must include (metres). */
const LIGHT_MARGIN = 250;

type CompileHook = (shader: WebGLProgramParametersWithUniforms, renderer: WebGLRenderer) => void;

interface MaterialState {
  hook: CompileHook | undefined;
  defines: Record<string, unknown> | undefined;
}

/**
 * The sun as a DirectionalLight with cascaded shadow maps (T-2.1.4, T-2.1.5), built on
 * three.js's CSM add-on.
 *
 * CSM must patch every lit material: its cascade lights are full-strength DirectionalLights
 * and only patched materials pick one cascade per pixel (unpatched ones would be lit N times).
 * CSM's own `setupMaterial` replaces `onBeforeCompile` and `dispose` deletes it, which would
 * break materials with their own shader hooks (the terrain), so this wrapper chains the hooks
 * and restores the originals on dispose.
 */
export class CascadedSun {
  readonly direction = new Vector3(-1, -1, -1).normalize();
  readonly color = new Color(1, 1, 1);
  private _intensity = 3;
  private _quality: ShadowQuality = 'high';
  /** Depth bias in metres (converted per cascade, since bias is in normalized depth). */
  private depthBiasMeters = 0.02;
  /** Normal-offset bias in shadow-map texels (converted per cascade). */
  private normalBiasTexels = 1.2;
  private csm: CSM | undefined;
  /** Unshadowed sun used when shadows are off. */
  private plainLight: DirectionalLight | undefined;
  private camera: PerspectiveCamera;
  private readonly parent: Object3D;
  private readonly materials = new Map<Material, MaterialState>();

  constructor(parent: Object3D, camera: PerspectiveCamera, quality: ShadowQuality = 'high') {
    this.parent = parent;
    this.camera = camera;
    this._quality = quality;
    this.build();
  }

  get quality(): ShadowQuality {
    return this._quality;
  }

  get intensity(): number {
    return this._intensity;
  }

  /** Changing quality rebuilds the cascades; patched materials are re-patched. */
  setQuality(quality: ShadowQuality): void {
    if (quality === this._quality) return;
    this._quality = quality;
    this.build();
  }

  /** Direction the light travels (from the sun towards the ground). */
  setDirection(towardsGround: Vector3): void {
    this.direction.copy(towardsGround).normalize();
    if (this.csm) this.csm.lightDirection.copy(this.direction);
    this.placePlainLight();
  }

  setIntensity(intensity: number): void {
    this._intensity = intensity;
    this.applyLightParams();
  }

  setColor(color: Color): void {
    this.color.copy(color);
    this.applyLightParams();
  }

  /**
   * Shadow biases (T-2.1.5), in units that mean the same in every cascade: depth bias in
   * metres and normal-offset bias in shadow-map texels. Too small: acne; too large: shadows
   * detach from their casters (peter-panning).
   */
  setBias(depthMeters: number, normalTexels: number): void {
    this.depthBiasMeters = depthMeters;
    this.normalBiasTexels = normalTexels;
    this.tuneBias();
  }

  getBias(): { depthMeters: number; normalTexels: number } {
    return { depthMeters: this.depthBiasMeters, normalTexels: this.normalBiasTexels };
  }

  /** The camera the cascades are fitted to (switches with the rig's active camera). */
  setCamera(camera: PerspectiveCamera): void {
    if (camera === this.camera) return;
    this.camera = camera;
    if (this.csm) {
      this.csm.camera = camera;
      this.csm.updateFrustums();
    }
  }

  /** Call after the camera's projection changes (FOV, aspect). */
  updateFrustums(): void {
    this.csm?.updateFrustums();
    this.tuneBias();
  }

  /** Patches a material for cascade selection (idempotent). Call for every lit material. */
  setupMaterial(material: Material): void {
    if (this.materials.has(material)) return;
    this.materials.set(material, {
      hook: material.onBeforeCompile.bind(material),
      defines: material.defines ? { ...material.defines } : undefined,
    });
    this.patch(material);
  }

  hasMaterial(material: Material): boolean {
    return this.materials.has(material);
  }

  /** Call once per frame, after cameras have moved. */
  update(): void {
    this.csm?.update();
  }

  /** The DirectionalLights of the cascades (for debugging). */
  get lights(): readonly DirectionalLight[] {
    return this.csm?.lights ?? (this.plainLight ? [this.plainLight] : []);
  }

  dispose(): void {
    this.destroyCsm();
    for (const [material, state] of this.materials) this.restore(material, state);
    this.materials.clear();
  }

  private build(): void {
    this.destroyCsm();
    if (this._quality !== 'off') {
      const preset = SHADOW_QUALITY[this._quality];
      this.csm = new CSM({
        camera: this.camera,
        parent: this.parent,
        cascades: preset.splits.length,
        maxFar: preset.maxFar,
        mode: 'custom',
        customSplitsCallback: (
          _cascades: number,
          _near: number,
          _far: number,
          breaks: number[],
        ) => {
          breaks.push(...preset.splits);
        },
        shadowMapSize: preset.mapSize,
        lightDirection: this.direction.clone(),
        lightIntensity: this._intensity,
        lightNear: 1,
        // Enough depth for the margin plus the largest cascade, and no more (bias precision)
        lightFar: LIGHT_MARGIN + preset.maxFar * 2.5,
        lightMargin: LIGHT_MARGIN, // include terrain behind the view that casts into it
      });
      this.csm.fade = true;
    } else {
      this.plainLight = new DirectionalLight();
      this.plainLight.name = 'Sun';
      this.parent.add(this.plainLight, this.plainLight.target);
      this.placePlainLight();
    }
    this.applyLightParams();
    // The weapon pass renders with the Weapon layer camera; lights must be visible there too.
    for (const light of this.lights) light.layers.enable(RenderLayer.Weapon);
    // Re-patch: the cascade count (a shader define) may have changed
    for (const [material, state] of this.materials) {
      this.restore(material, state);
      this.patch(material);
    }
  }

  private placePlainLight(): void {
    if (!this.plainLight) return;
    this.plainLight.position.copy(this.direction).multiplyScalar(-1000);
    this.plainLight.target.position.set(0, 0, 0);
  }

  private applyLightParams(): void {
    if (this.plainLight) {
      this.plainLight.intensity = this._intensity;
      this.plainLight.color.copy(this.color);
    }
    if (!this.csm) return;
    const preset = SHADOW_QUALITY[this._quality as Exclude<ShadowQuality, 'off'>];
    for (const light of this.csm.lights) {
      light.intensity = this._intensity;
      light.color.copy(this.color);
      light.shadow.radius = preset.radius;
    }
    this.tuneBias();
  }

  /** Converts the bias settings into each cascade's depth range and texel size. */
  private tuneBias(): void {
    if (!this.csm) return;
    for (const light of this.csm.lights) {
      const cam = light.shadow.camera;
      light.shadow.bias = -this.depthBiasMeters / Math.max(1, cam.far - cam.near);
      const texel = (cam.right - cam.left) / light.shadow.mapSize.width;
      light.shadow.normalBias = texel * this.normalBiasTexels;
    }
  }

  private patch(material: Material): void {
    const original = this.materials.get(material)?.hook;
    if (!this.csm) {
      // No shadows: a plain light, no patching needed beyond the original hook
      material.needsUpdate = true;
      return;
    }
    this.csm.setupMaterial(material);
    const csmHook = material.onBeforeCompile.bind(material);
    material.onBeforeCompile = (shader, renderer) => {
      original?.(shader, renderer);
      csmHook(shader, renderer);
    };
    material.needsUpdate = true;
  }

  private restore(material: Material, state: MaterialState): void {
    material.onBeforeCompile = state.hook ?? (() => undefined);
    material.defines = state.defines ? { ...state.defines } : {};
    material.needsUpdate = true;
  }

  private destroyCsm(): void {
    if (this.plainLight) {
      this.plainLight.removeFromParent();
      this.plainLight.target.removeFromParent();
      this.plainLight = undefined;
    }
    if (!this.csm) return;
    for (const light of this.csm.lights) {
      light.shadow.map?.dispose();
      light.parent?.remove(light.target, light);
    }
    // Don't call csm.dispose(): it deletes onBeforeCompile on patched materials
    this.csm.lights.length = 0;
    this.csm = undefined;
  }
}
