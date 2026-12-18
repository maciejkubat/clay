/**
 * Vegetation density budgets per graphics preset (T-1.3.10). Tuned so the High preset
 * draws at least 100k grass blades near the player, while Low keeps software renderers /
 * integrated GPUs responsive. `custom` falls back to High.
 */
export type QualityPreset = 'low' | 'medium' | 'high' | 'ultra';

export interface GrassBudget {
  blades: number;
  chunkRadius: number;
  fadeStart: number;
  fadeEnd: number;
}

export interface TreeBudget {
  nearTrees: number;
  farTrees: number;
  bushes: number;
}

export const GRASS_QUALITY: Record<QualityPreset, GrassBudget> = {
  low: { blades: 20_000, chunkRadius: 2, fadeStart: 14, fadeEnd: 21 },
  medium: { blades: 50_000, chunkRadius: 2, fadeStart: 20, fadeEnd: 27 },
  high: { blades: 100_000, chunkRadius: 2, fadeStart: 24, fadeEnd: 31 },
  ultra: { blades: 140_000, chunkRadius: 2, fadeStart: 28, fadeEnd: 35 },
};

export const TREE_QUALITY: Record<QualityPreset, TreeBudget> = {
  low: { nearTrees: 20, farTrees: 90, bushes: 16 },
  medium: { nearTrees: 45, farTrees: 160, bushes: 32 },
  high: { nearTrees: 70, farTrees: 260, bushes: 48 },
  ultra: { nearTrees: 90, farTrees: 380, bushes: 60 },
};

export function resolveQualityPreset(preset: string): QualityPreset {
  if (preset === 'low' || preset === 'medium' || preset === 'high' || preset === 'ultra') {
    return preset;
  }
  return 'high';
}
