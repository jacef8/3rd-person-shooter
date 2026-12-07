// The world's clock. Day and night come from the real time, so everyone sees the same sky without the
// server sending it, and the server (which needs to know when it is dark: how far a lookout can see)
// works it out the same way. A day lasts two hours: an hour and a half of daylight (dusk and dawn
// included) and half an hour of night.
export const DAY_MS = 120 * 60 * 1000;
export const DAYLIGHT = 0.75;   // share of the real-time cycle the sun is up

/** Time of day 0..1 (0 = midnight, 0.25 = sunrise, 0.5 = noon, 0.75 = sunset). */
export function timeOfDay(now = Date.now()) {
  // Real time through the cycle: the first three-quarters is 6 AM to 6 PM, the rest the night.
  const r = ((now % DAY_MS) + DAY_MS) % DAY_MS / DAY_MS;
  return r < DAYLIGHT ? 0.25 + (r / DAYLIGHT) * 0.5 : (0.75 + ((r - DAYLIGHT) / (1 - DAYLIGHT)) * 0.5) % 1;
}

/** How dark it is at a time of day: 0 in daylight, 1 at night, in between through dusk and dawn. */
export function darkness(t) {
  const up = Math.sin((t - 0.25) * 2 * Math.PI);   // the sun's height: 1 at noon, 0 on the horizon, -1 at midnight
  return up >= 0.1 ? 0 : up <= -0.1 ? 1 : (0.1 - up) / 0.2;
}
