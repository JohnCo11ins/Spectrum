/**
 * Graphics quality tiers (TDD 7): Low for integrated GPUs at 1080p 60 fps,
 * High for the recommended spec at 1440p 120 fps, Epic above that. Chosen in
 * Settings (saved), or with ?quality=low|medium|high|epic.
 */
export type QualityTier = 'low' | 'medium' | 'high' | 'epic';
export const QUALITY_TIERS: readonly QualityTier[] = ['low', 'medium', 'high', 'epic'];

export interface QualitySettings {
  tier: QualityTier;
  /** Cap on devicePixelRatio. */
  pixelRatio: number;
  antialias: boolean;
  shadows: boolean;
  shadowMapSize: number;
  /** Colour grade pass (saturation, contrast, vignette). */
  grade: boolean;
  bloom: boolean;
  /** Decorative scatter density 0..1. */
  scatter: number;
  /** Far plane / view distance in metres. */
  viewDistance: number;
}

export const QUALITY: Record<QualityTier, QualitySettings> = {
  low: {
    tier: 'low',
    pixelRatio: 1,
    antialias: false,
    shadows: false,
    shadowMapSize: 1024,
    grade: false,
    bloom: false,
    scatter: 0.4,
    viewDistance: 3000,
  },
  medium: {
    tier: 'medium',
    pixelRatio: 1,
    antialias: true,
    shadows: true,
    shadowMapSize: 1024,
    grade: true,
    bloom: false,
    scatter: 0.7,
    viewDistance: 4500,
  },
  high: {
    tier: 'high',
    pixelRatio: 1.5,
    antialias: true,
    shadows: true,
    shadowMapSize: 2048,
    grade: true,
    bloom: true,
    scatter: 1,
    viewDistance: 6000,
  },
  epic: {
    tier: 'epic',
    pixelRatio: 2,
    antialias: true,
    shadows: true,
    shadowMapSize: 4096,
    grade: true,
    bloom: true,
    scatter: 1,
    viewDistance: 6000,
  },
};

const KEY = 'spectrum.quality';

/** Tier from the URL, then saved settings, then a guess from the hardware. */
export function chooseQuality(params: URLSearchParams): QualitySettings {
  const q = params.get('quality') as QualityTier | null;
  if (q && QUALITY[q]) return QUALITY[q];
  try {
    const saved = localStorage.getItem(KEY) as QualityTier | null;
    if (saved && QUALITY[saved]) return QUALITY[saved];
  } catch {
    /* storage blocked */
  }
  // First run: a phone-class or low-core device starts on Low, others on High.
  const cores = navigator.hardwareConcurrency ?? 4;
  return QUALITY[cores <= 4 ? 'medium' : 'high'];
}

export function saveQuality(tier: QualityTier): void {
  try {
    localStorage.setItem(KEY, tier);
  } catch {
    /* storage blocked */
  }
}
