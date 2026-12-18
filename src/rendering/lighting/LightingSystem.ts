import {
  ACESFilmicToneMapping,
  AgXToneMapping,
  Fog,
  Mesh,
  NeutralToneMapping,
  type Material,
} from 'three';
import type { DebugFolder } from '@core/debug/DebugRegistry';
import type { Engine } from '@core/Engine';
import { SystemOrder, type System } from '@core/SystemRegistry';
import { CascadedSun } from './CascadedSun';
import { loadSkyEnvironment, type SkyEnvironment } from './skyEnvironment';

export const DEFAULT_SKY = 'sky/sky_kloofendal_partly_cloudy/sky_kloofendal_partly_cloudy_2k.hdr';

// Default first (set in Engine): Neutral keeps material colors; the others for comparison
const TONE_MAPPINGS = {
  'PBR Neutral': NeutralToneMapping,
  AgX: AgXToneMapping,
  'ACES Filmic': ACESFilmicToneMapping,
};

function isLitMaterial(material: Material): boolean {
  const m = material as Material & {
    isMeshStandardMaterial?: boolean;
    isMeshLambertMaterial?: boolean;
    isMeshPhongMaterial?: boolean;
  };
  return !!(m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial);
}

/**
 * Physically based lighting (US-2.1): an HDR sky as background and prefiltered environment
 * light, the sun as a cascaded-shadow DirectionalLight matched to the sky's sun (direction,
 * color and irradiance measured from the HDRI), and exposure metered for middle gray.
 *
 * Every lit material in the scene is patched for the shadow cascades automatically.
 */
export class LightingSystem implements System<Engine> {
  readonly name = 'lighting';
  readonly order = SystemOrder.Camera + 20; // after cameras and terrain LOD

  /** Tweaks on top of the measured values (debug panel). */
  readonly params = {
    sunIntensityScale: 1,
    environmentIntensity: 1,
    backgroundIntensity: 1,
    /** Override the measured sun position (degrees); NaN = use the sky's sun. */
    sunAzimuth: Number.NaN,
    sunElevation: Number.NaN,
  };

  private engine: Engine | undefined;
  private _sun: CascadedSun | undefined;
  private _sky: SkyEnvironment | undefined;
  private baseExposure = 1;
  private exposureCompensation = 0;
  private readonly unsubscribe: (() => void)[] = [];
  private debugFolder: DebugFolder | undefined;

  get sun(): CascadedSun | undefined {
    return this._sun;
  }

  get sky(): SkyEnvironment | undefined {
    return this._sky;
  }

  init(engine: Engine): void {
    this.engine = engine;
    const { settings, rig, events } = engine;
    this._sun = new CascadedSun(engine.scene, rig.activeCamera, settings.current.graphics.shadows);

    this.unsubscribe.push(
      settings.select(
        (s) => s.graphics.shadows,
        (quality) => this._sun?.setQuality(quality),
      ),
      settings.select(
        (s) => s.graphics.exposureCompensation,
        (ev) => {
          this.exposureCompensation = ev;
          this.applyExposure();
        },
        { immediate: true },
      ),
      settings.select(
        (s) => s.graphics.fov,
        () => this._sun?.updateFrustums(),
      ),
      events.on('engine:resize', () => this._sun?.updateFrustums()),
    );
    this.registerDebug(engine);
  }

  /** Loads an HDR sky and lights the scene with it. */
  async loadSky(url = DEFAULT_SKY): Promise<SkyEnvironment> {
    const engine = this.requireEngine();
    const sky = await loadSkyEnvironment(engine.renderer, engine.assets, url);
    this._sky?.dispose();
    this._sky = sky;

    engine.scene.background = sky.background;
    engine.scene.environment = sky.environment;
    this.baseExposure = sky.exposure;
    if (engine.scene.fog instanceof Fog) engine.scene.fog.color.copy(sky.analysis.horizonColor);
    this.applySun();
    this.applyIntensities();
    this.applyExposure();
    this.patchMaterials();
    return sky;
  }

  update(): void {
    if (!this.engine || !this._sun) return;
    this._sun.setCamera(this.engine.rig.activeCamera);
    this.patchMaterials();
    this._sun.update();
  }

  dispose(): void {
    this.unsubscribe.forEach((off) => off());
    this.debugFolder?.remove();
    this._sun?.dispose();
    this._sky?.dispose();
    if (this.engine) {
      this.engine.scene.environment = null;
    }
  }

  /** Applies measured (or overridden) sun direction, color and intensity. */
  applySun(): void {
    const sun = this._sun;
    const analysis = this._sky?.analysis;
    if (!sun || !analysis) return;
    const toSun = analysis.sunDirection.clone();
    const { sunAzimuth, sunElevation } = this.params;
    if (!Number.isNaN(sunAzimuth) || !Number.isNaN(sunElevation)) {
      const measuredAz = (Math.atan2(toSun.x, -toSun.z) * 180) / Math.PI;
      const az = ((Number.isNaN(sunAzimuth) ? measuredAz : sunAzimuth) * Math.PI) / 180;
      const el =
        ((Number.isNaN(sunElevation) ? analysis.sunElevation : sunElevation) * Math.PI) / 180;
      toSun.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    }
    sun.setDirection(toSun.negate());
    sun.setColor(analysis.sunColor);
    sun.setIntensity(analysis.sunIrradiance * this.params.sunIntensityScale);
  }

  /** Measured sun azimuth (degrees clockwise from north, -Z) and elevation. */
  measuredSunAngles(): { azimuth: number; elevation: number } | undefined {
    const a = this._sky?.analysis;
    if (!a) return undefined;
    return {
      azimuth: (Math.atan2(a.sunDirection.x, -a.sunDirection.z) * 180) / Math.PI,
      elevation: a.sunElevation,
    };
  }

  private applyIntensities(): void {
    if (!this.engine) return;
    this.engine.scene.environmentIntensity = this.params.environmentIntensity;
    this.engine.scene.backgroundIntensity = this.params.backgroundIntensity;
  }

  private applyExposure(): void {
    if (!this.engine) return;
    this.engine.renderer.toneMappingExposure = this.baseExposure * 2 ** this.exposureCompensation;
  }

  /** Patches new lit materials for the shadow cascades (cheap when nothing is new). */
  private patchMaterials(): void {
    const sun = this._sun;
    if (!sun || !this.engine) return;
    this.engine.scene.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials as Material[]) {
        if (isLitMaterial(material) && !sun.hasMaterial(material)) sun.setupMaterial(material);
      }
    });
  }

  private requireEngine(): Engine {
    if (!this.engine)
      throw new Error('LightingSystem is not initialized (add it to engine.systems)');
    return this.engine;
  }

  private registerDebug(engine: Engine): void {
    const sun = () => this._sun;
    const sky = () => this._sky;
    const params = this.params;
    const applySun = () => this.applySun();
    const applyIntensities = () => this.applyIntensities();
    const angles = () => this.measuredSunAngles();
    const view = {
      get toneMapping() {
        return engine.renderer.toneMapping;
      },
      set toneMapping(value: number) {
        engine.renderer.toneMapping = value as typeof engine.renderer.toneMapping;
      },
      get exposure() {
        return engine.renderer.toneMappingExposure;
      },
      get sunIntensity() {
        return sun()?.intensity ?? 0;
      },
      get sunElevation() {
        return sky()?.analysis.sunElevation ?? 0;
      },
      get depthBias() {
        return sun()?.getBias().depthMeters ?? 0;
      },
      set depthBias(value: number) {
        const b = sun()?.getBias();
        if (b) sun()?.setBias(value, b.normalTexels);
      },
      get normalBias() {
        return sun()?.getBias().normalTexels ?? 0;
      },
      set normalBias(value: number) {
        const b = sun()?.getBias();
        if (b) sun()?.setBias(b.depthMeters, value);
      },
    };
    const tweak = {
      get sunScale() {
        return params.sunIntensityScale;
      },
      set sunScale(value: number) {
        params.sunIntensityScale = value;
        applySun();
      },
      get environment() {
        return params.environmentIntensity;
      },
      set environment(value: number) {
        params.environmentIntensity = value;
        applyIntensities();
      },
      get background() {
        return params.backgroundIntensity;
      },
      set background(value: number) {
        params.backgroundIntensity = value;
        applyIntensities();
      },
      get azimuth() {
        return Number.isNaN(params.sunAzimuth) ? (angles()?.azimuth ?? 0) : params.sunAzimuth;
      },
      set azimuth(value: number) {
        params.sunAzimuth = value;
        applySun();
      },
      get elevation() {
        return Number.isNaN(params.sunElevation)
          ? (angles()?.elevation ?? 45)
          : params.sunElevation;
      },
      set elevation(value: number) {
        params.sunElevation = value;
        applySun();
      },
    };

    const folder = engine.debug.folder('Lighting');
    this.debugFolder = folder;
    folder
      .select(view, 'toneMapping', TONE_MAPPINGS, { label: 'tone mapping' })
      .monitor(view, 'exposure', { decimals: 3 })
      .monitor(view, 'sunIntensity', { label: 'sun irradiance', decimals: 2 })
      .monitor(view, 'sunElevation', { label: 'measured sun elevation (°)', decimals: 1 })
      .number(tweak, 'sunScale', { min: 0, max: 3, step: 0.05, label: 'sun × measured' })
      .number(tweak, 'environment', { min: 0, max: 3, step: 0.05, label: 'environment intensity' })
      .number(tweak, 'background', { min: 0, max: 3, step: 0.05, label: 'sky brightness' })
      .number(tweak, 'azimuth', { min: -180, max: 180, step: 1, label: 'sun azimuth (°)' })
      .number(tweak, 'elevation', { min: 1, max: 89, step: 0.5, label: 'sun elevation (°)' })
      .button('use measured sun', () => {
        params.sunAzimuth = Number.NaN;
        params.sunElevation = Number.NaN;
        applySun();
      });
    folder
      .folder('Shadows')
      .number(view, 'depthBias', { min: 0, max: 0.2, step: 0.005, label: 'depth bias (m)' })
      .number(view, 'normalBias', { min: 0, max: 4, step: 0.1, label: 'normal bias (texels)' });
  }
}
