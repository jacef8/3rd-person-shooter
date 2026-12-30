// The slowdown guard: eases graphics when frames stay slow, and puts them back when they recover.
// Spawn, shader compile and the first chunk stream hitch for a few frames; those must not strip
// quality when the median frame time is already smooth.

export const EASE_WARMUP_MS = 8000;
export const EASE_WARMUP_MAX_MS = 22000;
export const EASE_WINDOW_MS = 3000;
export const EASE_SLOW_WINDOWS = 2;
export const EASE_RECOVER_WINDOWS = 4;

export function windowStats(frames) {
  const f = [...frames].sort((a, b) => a - b);
  const mid = f[f.length >> 1] || 0;
  const p90 = f[Math.floor(f.length * 0.9)] || 0;
  const hitches = f.filter((x) => x > 40).length;
  return { mid, p90, hitches, n: f.length };
}

/** Median already smooth (~50 fps): isolated chunk/shader spikes do not count as slow. */
export function windowIsSlow({ mid, p90 }) {
  if (mid < 20) return false;
  if (mid >= 22) return true;
  return p90 >= 40;
}

export function windowIsSmooth({ mid, p90 }) {
  return mid > 0 && mid < 18.5 && p90 < 28;
}

export function resetEase(perf, now) {
  Object.assign(perf, {
    cap: 2, scaleStep: 0, grassCut: false, noShadows: false, eased: false,
    since: now, frames: [], at: now, slowWindows: 0, goodWindows: 0,
  });
}

/**
 * After a 3 s window of frames: 'ease' if the last few windows were consistently slow, 'recover' if
 * graphics were eased and the last few windows were consistently smooth, otherwise null.
 */
export function considerWindow(perf, stats, target = 60) {
  // Express frame times relative to the 60 Hz thresholds, preserving the hitch filter.
  if (target === 30) stats = { mid: stats.mid / 2, p90: stats.p90 / 2 };
  if (windowIsSlow(stats)) {
    perf.slowWindows = (perf.slowWindows || 0) + 1;
    perf.goodWindows = 0;
    if (perf.slowWindows >= EASE_SLOW_WINDOWS) { perf.slowWindows = 0; return 'ease'; }
    return null;
  }
  perf.slowWindows = 0;
  if (perf.eased && windowIsSmooth(stats)) {
    perf.goodWindows = (perf.goodWindows || 0) + 1;
    if (perf.goodWindows >= EASE_RECOVER_WINDOWS) { perf.goodWindows = 0; return 'recover'; }
    return null;
  }
  perf.goodWindows = 0;
  return null;
}

/** Still in the post-spawn / first-chunk warmup: don't judge yet. */
export function inWarmup(perf, now, busy) {
  if (perf.warmed) return now - perf.since < 3000;
  if (now - perf.since < EASE_WARMUP_MS) return true;
  if (busy > 0 && now - perf.since < EASE_WARMUP_MAX_MS) return true;
  perf.warmed = true;
  return false;
}

// Scale the budgeted image, even on a 1x display. The DOM HUD stays native.
export function worldRatio(dpr, preset, budget, area, step) {
  const base = Math.max(0.6, Math.min(dpr, preset, Math.sqrt(budget / Math.max(1, area))));
  return Math.max(0.6, base * [1, 0.88, 0.76, 0.65][step]);
}

// Break consecutive windows on backgrounding or menu transitions, keeping current quality.
export function interruptSampling(perf, now) {
  perf.frames.length = 0;
  perf.slowWindows = perf.goodWindows = 0;
  perf.at = perf.since = now;
}
