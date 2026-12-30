// Day and night, and the weather. Everyone sees the same: both come from the clock, not from the
// server. A day lasts two hours: an hour and a half of daylight (sunrise to sunset, dusk and dawn
// included) and half an hour of night. The weather is mostly clear and sunny; now and then (about one
// stretch in nine) a short spell of cloud, rain or a thunderstorm blows through for four minutes and
// clears again, fading in and out over a minute.
//
//   clear (most of the time) · cloudy · rain · thunderstorm (rain, lightning, thunder)
import * as THREE from 'three';
import { DAY_MS, timeOfDay } from '../shared/clock.js';

export { DAY_MS };
const WEATHER_MS = 4 * 60 * 1000, BLEND_MS = 60 * 1000, SPELL_CHANCE = 0.12;
const WEATHERS = {
  //        share  clouds dens  sun   sky   rain fog     label        (share: among the spells)
  clear:  [0.00, 0.22, 0.30, 1.00, 1.00, 0, 0.0, '☀ Clear'],
  cloudy: [0.50, 0.72, 0.60, 0.50, 0.75, 0, 0.0, '☁ Cloudy'],
  rain:   [0.35, 0.99, 0.80, 0.20, 0.58, 1, 0, '🌧 Rain'],     // (solid overcast: at 0.92 a hole of bright blue sky opened over the rain; sun 0.32 still threw sharp shadows)
  storm:  [0.15, 1.00, 0.95, 0.14, 0.45, 2, 0, '⛈ Thunderstorm'],
};
const NAMES = Object.keys(WEATHERS);
/**
 * The look of the light, in one place. Midday sun against a blue sky: the sun is strong and a little
 * warm, the shade is lit only by the blue of the sky and what bounces up off the ground, so shadows
 * are clearly darker and cooler than the light (that difference is most of what makes a scene read as
 * outdoors). Far-off things fade a little toward the sky (haze), which is what gives the land depth.
 */
export const LOOK = {
  sun: 3.0, moon: 1.35,                    // sunlight at midday; a full moon's light at night
  sunHigh: 0xfff0d8, sunLow: 0xff9a48,     // the sun's colour high in the sky, and low on the horizon
  skyFill: 0.75,                           // light from the sky itself, by day
  skyTop: 0xb0caf0, bounce: 0x574d3c,      // its colour from above (blue: about twice as much blue as red, as open shade really is), and from below (off the ground)
  env: 0.2,                                // the sky's reflection on things (water, metal, paint)
  glass: 0.055,                            // and in window glass, which is a mirror to it (client/worldview.js setGlassSky). Little of it: the sky low down is many times white, and at 0.15 a shop front was a row of pale panels
  exposure: 0.9, exposureNight: 1.3,       // how bright the picture is developed (eyes adjust at night)
  indoors: 0.3,                            // and how much brighter again under a roof (client/main.js)
  roomLamp: -0.25, roomLampDay: 0.5,       // a room with its lamps on: how much more (or less) of the room's fill it gets by night, and by day
  roomLampTint: 0.55,                      // and how far its light is the lamps' warm colour by day (by night, all of it)
  room: 0.7, roomFill: 3,                  // a room's own light: how far from the sky's blue toward white, and how many times the sky fill's strength
  haze: 1 / 5200,                          // how fast the distance fades into the sky, per metre, on a clear day
  hazeDay: 0xb4cde6,                       // the haze's colour by day
  // The evening: the last hour or so before sunset, on a clear day (it eases in from about 4 PM, and
  // cloud and rain take it away). Low gold sun, shade filled with warm light off the haze, not black.
  eve: {
    sun: 0xffb26c, sunGain: 1.25,          // the sun's colour, and how much stronger than plain daylight
    fill: 0xc8bec6, bounce: 0x86745c, fillGain: 2.6,   // light in the shade: from the sky, off the ground, and how much more of it
    haze: 0xd9b08c, hazeGain: 4.2,         // the haze's colour, and how much thicker than by day
    horizon: 0xf2b27c, zenith: 0x6f86ad, sky: 0.72,   // the sky low down and overhead, and how far it goes to those colours
    exposure: 1.06,
  },
  skyGain: 0.5, skyKnee: 0.75, skySat: 1.2,   // the sky dome: brightness, how much its glare is held back, richness
};
const hashU = (n) => { let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b) >>> 0; h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
/** Whether a spell of bad weather would start in this window (before the no-two-in-a-row rule). */
const spellAt = (w) => hashU(w) < SPELL_CHANCE;
function weatherAt(w) {
  // Clear unless a spell starts here, and never two spells back to back: it always clears after one.
  if (!spellAt(w) || spellAt(w - 1)) return 'clear';
  let u = hashU(w * 7919 + 13), acc = 0;
  for (const n of NAMES) { acc += WEATHERS[n][0]; if (u < acc) return n; }
  return 'cloudy';
}
/** Time of day 0..1 (0 = midnight, 0.25 = sunrise, 0.5 = noon, 0.75 = sunset) and the weather now. */
export function worldClock(now = Date.now()) {
  const o = globalThis.__dzClock;   // (tests: { t, weather })
  if (o) return { t: o.t, weather: o.weather, prev: o.weather, blend: 1 };
  const t = timeOfDay(now);   // (shared/clock.js: the server reads the same clock)
  const w = Math.floor(now / WEATHER_MS), into = now - w * WEATHER_MS;
  const cur = weatherAt(w), next = weatherAt(w + 1), left = WEATHER_MS - into;
  // Fade in at the start of a window; a spell fades back out in its last minute.
  if (cur !== 'clear' && next === 'clear' && left < BLEND_MS) return { t, weather: 'clear', prev: cur, blend: 1 - left / BLEND_MS };
  return { t, weather: cur, prev: weatherAt(w - 1), blend: Math.min(1, into / BLEND_MS) };
}
export function clockLabel(c) {
  const mins = Math.floor(c.t * 24 * 60), h = Math.floor(mins / 60), m = mins % 60, h12 = ((h + 11) % 12) + 1;
  return `${h12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'} · ${WEATHERS[c.weather][7]}`;
}

/** How much of the evening's gold light there is, 0..1: the sun's height, the time of day, and how clear the sky is (1 clear, 0 rain). */
export function eveningLight(t, el, clear) {
  if (t < 0.5) return 0;   // (afternoons and evenings only: it is 0 at noon and at midnight, so there's no jump)
  return smooth(-0.1, 0.02, el) * (1 - smooth(0.22, 0.5, el)) * Math.max(0, Math.min(1, clear));
}
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const C = (h) => new THREE.Color(h);
const NIGHT_SKY = C(0x6478a8), NIGHT_GROUND = C(0x262a36), MOON = C(0xaec2ec);
const HORIZON_DAY = C(0xbfd3e3), HORIZON_DUSK = C(0xd9a27a), HORIZON_NIGHT = C(0x0d1424), HORIZON_GREY = C(0x9aa3ab);

/**
 * Drive the lights, sky, fog, rain and the towns' lamps from the clock. `opts`: { scene, far, sky,
 * sun, hemi, renderer, camera, towns, thunder(x, y, z) }.
 */
export function createEnvironment(o) {
  const { scene, far, sky, sun, hemi, renderer, camera } = o;
  // Haze is always on (so materials never recompile mid-game): a light fade toward the sky with
  // distance, the same in the near world and the far one (see the fog chunk in client/main.js).
  scene.fog = new THREE.FogExp2(HORIZON_DAY.getHex(), LOOK.haze);
  const farFog = far.fog, farLights = far.userData.lights;
  const u = sky?.material.uniforms;
  // Stars, far out, for clear nights.
  const starGeo = new THREE.BufferGeometry(), sp = [];
  for (let i = 0; i < 1600; i++) {
    const a = Math.random() * Math.PI * 2, y = Math.random() ** 0.6;
    const r = Math.sqrt(1 - y * y);
    sp.push(Math.cos(a) * r * 50000, y * 50000 + 800, Math.sin(a) * r * 50000);
  }
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  const starMat = new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false });
  const stars = new THREE.Points(starGeo, starMat);
  stars.renderOrder = -9; stars.frustumCulled = false;
  far.add(stars);
  // A moon disc.
  const moon = new THREE.Mesh(new THREE.CircleGeometry(900, 32), new THREE.MeshBasicMaterial({ color: 0xe9eef8, fog: false, transparent: true, opacity: 0 }));
  moon.renderOrder = -8; far.add(moon);
  // Rain: streaks in a box that follows the camera.
  const N = 1800, rainPos = new Float32Array(N * 6);
  for (let i = 0; i < rainPos.length; i += 6) {
    // Both ends share the same seed so they wrap together.
    rainPos[i] = rainPos[i + 3] = Math.random() * 60 - 30;
    rainPos[i + 1] = rainPos[i + 4] = Math.random() * 30;
    rainPos[i + 2] = rainPos[i + 5] = Math.random() * 60 - 30;
  }
  const weather = { value: new THREE.Vector2() };
  const rainGeo = new THREE.BufferGeometry(); rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = new THREE.LineBasicMaterial({ color: 0xaab8c8, transparent: true, opacity: 0, depthWrite: false });
  rainMat.onBeforeCompile = (shader) => {
    shader.uniforms.uRainMotion = weather;
    shader.vertexShader = 'uniform vec2 uRainMotion;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed.y = 15.0 - mod(position.y + uRainMotion.x, 30.0);
      transformed += float(gl_VertexID & 1) * vec3(uRainMotion.y, 0.7, uRainMotion.y * 0.5);`);
  };
  const rain = new THREE.LineSegments(rainGeo, rainMat);
  rain.frustumCulled = false; scene.add(rain);
  let fall = 0, flash = 0, nextBolt = performance.now() + 8000, thunderAt = 0, thunderPos = null;
  const dir = new THREE.Vector3(), moonDir = new THREE.Vector3(), horizon = new THREE.Color(), tmp = new THREE.Color(), hazeCol = new THREE.Color();
  const mix = (k, i) => { const a = WEATHERS[k.prev][i], b = WEATHERS[k.weather][i]; return a + (b - a) * k.blend; };
  const state = { clock: worldClock(), night: 0, sunDir: dir, clouds: 0, fog: 0, horizon };   // (horizon: the sky's colour down at the skyline, as it is now)

  return {
    state,
    /** Once a frame. `target` is where the light should centre (the player), dt in seconds. */
    update(target, dt) {
      const now = Date.now(), pnow = performance.now(), c = state.clock = worldClock(now);
      // The sun: up in the east (+x) at 0.25, high in the south (+z) at noon, down in the west at 0.75.
      const th = (c.t - 0.25) * Math.PI * 2;
      dir.set(Math.cos(th), Math.sin(th), Math.sin(th) * 0.42 + 0.18).normalize();
      moonDir.copy(dir).negate(); moonDir.y = Math.abs(moonDir.y) * 0.8 + 0.25; moonDir.normalize();
      const el = dir.y, day = smooth(-0.1, 0.16, el), dusk = smooth(-0.12, 0.02, el) * (1 - smooth(0.05, 0.3, el));
      const clouds = mix(c, 1), dens = mix(c, 2), sunK = mix(c, 3), skyK = mix(c, 4), rainK = Math.min(1, mix(c, 5)), storm = Math.max(0, mix(c, 5) - 1), fog = mix(c, 6);
      const eve = state.evening = eveningLight(c.t, el, (skyK - 0.6) / 0.4), E = LOOK.eve;
      state.night = 1 - day;
      state.clouds = clouds; state.fog = fog; state.rain = rainK; state.storm = storm;
      // Sunlight by day, moonlight by night (the shadows follow whichever is up).
      const up = el > -0.04 ? dir : moonDir;
      sun.position.set(target.x + up.x * 90, target.y + up.y * 90, target.z + up.z * 90);
      sun.target.position.copy(target);
      sun.color.set(LOOK.sunLow).lerp(tmp.set(LOOK.sunHigh), smooth(0.02, 0.35, el)).lerp(tmp.set(E.sun), eve * day).lerp(MOON, 1 - day);
      sun.intensity = (LOOK.sun * day * sunK * (1 + (E.sunGain - 1) * eve)) + (LOOK.moon * (1 - day) * (0.5 + 0.5 * sunK));   // moonlight: a full moon's, enough to see and shoot by
      // The sky's own light: blue by day (greyer under cloud, and as the sun goes down), dim blue at night.
      hemi.color.copy(NIGHT_SKY).lerp(tmp.set(LOOK.skyTop), day).lerp(HORIZON_GREY, (1 - skyK) * 0.6 * day).lerp(tmp.set(E.fill), eve * day);
      hemi.groundColor.copy(NIGHT_GROUND).lerp(tmp.set(LOOK.bounce), day).lerp(tmp.set(E.bounce), eve * day);
      hemi.intensity = (LOOK.skyFill * day * (0.8 + 0.2 * skyK) * (1 + (E.fillGain - 1) * eve) + 1.25 * (1 - day)) + flash * 2.5;
      // The far landscape is lit the same way (it has its own lights: it's a separate scene).
      if (farLights) {
        farLights.sun.position.copy(up).multiplyScalar(100); farLights.sun.color.copy(sun.color); farLights.sun.intensity = sun.intensity;
        farLights.hemi.color.copy(hemi.color); farLights.hemi.groundColor.copy(hemi.groundColor); farLights.hemi.intensity = hemi.intensity * 1.2;
      }
      // Sky: the scattering model follows the sun; clouds by the weather; a horizon colour to match.
      if (u) {
        u.sunPosition.value.copy(dir);
        // (The shader thins its cover by up to 0.11 in patches, so a full overcast needs more than 1:
        // rain sends it to 1.3, where no patch opens a hole of blue over the rain.)
        u.cloudCoverage.value = clouds + rainK * 0.3; u.cloudDensity.value = dens + rainK * 0.6;
        u.turbidity.value = 3.2 + (1 - skyK) * 8; u.rayleigh.value = 1.35 * (0.4 + 0.6 * skyK);
        if (u.uEve) { u.uEve.value = eve * E.sky * day; u.uEveLow.value.set(E.horizon); u.uEveHigh.value.set(E.zenith); }
        if (u.time) u.time.value = pnow / 1000;
        u.uSkyLook?.value.set(LOOK.skyGain, LOOK.skyKnee, LOOK.skySat * (1 - rainK * 0.85));   // (rain greys the sky: any thin place in the cloud shows grey, not blue)
      }
      horizon.copy(HORIZON_NIGHT).lerp(HORIZON_DUSK, dusk * skyK).lerp(HORIZON_DAY, day * (1 - dusk)).lerp(tmp.copy(HORIZON_GREY).multiplyScalar(0.3 + 0.7 * day), (1 - skyK) * 0.7);
      renderer.setClearColor(horizon);
      // Haze: the distance fades a little toward the sky, the way humid Florida air does; more under
      // cloud, and a veil in rain. Never a wall: on a clear day a mile off is still three-quarters there.
      const hz = LOOK.haze * (1 + (1 - skyK) * 2.2 + rainK * 1.2 + storm) * (1 + (E.hazeGain - 1) * eve * day);
      hazeCol.copy(HORIZON_NIGHT).lerp(HORIZON_DUSK, dusk * skyK).lerp(tmp.set(LOOK.hazeDay), day * (1 - dusk)).lerp(tmp.copy(HORIZON_GREY).multiplyScalar(0.3 + 0.7 * day), (1 - skyK) * 0.7).lerp(tmp.set(E.haze), eve * day);
      scene.fog.color.copy(hazeCol); scene.fog.density = hz;
      // What the water shows of the sky: the haze's colour out at the horizon, a deeper blue overhead.
      const ws = sky.userData.water;
      if (ws) { ws.horizon.value.copy(hazeCol); ws.zenith.value.copy(hazeCol).multiply(tmp.setRGB(0.42, 0.6, 0.95)); }
      if (farFog) { farFog.color.copy(hazeCol); farFog.density = hz; }
      starMat.opacity = Math.max(0, (1 - day) - clouds * 0.9) * (1 - smooth(-0.16, -0.04, el)) * (fog > 0.008 ? 0 : 1);   // (only once the sun is well down: not while the sunset still glows)
      stars.position.set(camera.position.x, 0, camera.position.z);
      moon.position.set(camera.position.x + moonDir.x * 45000, moonDir.y * 45000, camera.position.z + moonDir.z * 45000); moon.lookAt(camera.position);
      moon.material.opacity = Math.max(0, (1 - day) * (1 - clouds * 0.8)) * (fog > 0.008 ? 0 : 1);
      renderer.toneMappingExposure = LOOK.exposure + (LOOK.exposureNight - LOOK.exposure) * (1 - day);
      renderer.toneMappingExposure *= 1 + (E.exposure - 1) * eve * day;   // eyes adjusted to the dark
      // Rain streaks around the camera.
      rainMat.opacity = rainK * (0.35 + 0.25 * day);
      rain.visible = rainK > 0.02;
      if (rain.visible) {
        fall = (fall + dt * (storm > 0 ? 26 : 19)) % 30;
        rain.position.copy(camera.position);
        weather.value.set(fall, 0.08 + storm * 0.12);
        rainGeo.setDrawRange(0, 2 * Math.floor(N * (0.5 + 0.5 * rainK) * (1 + storm * 0.5) / 1.5));
      }
      // Lightning: a flash across the sky, then thunder a few seconds later.
      flash = Math.max(0, flash - dt * 7);
      if (storm > 0.3 && pnow > nextBolt) {
        flash = 1; nextBolt = pnow + 6000 + Math.random() * 14000;
        const a = Math.random() * Math.PI * 2, d = 400 + Math.random() * 1800;
        thunderPos = { x: target.x + Math.cos(a) * d, y: target.y + 300, z: target.z + Math.sin(a) * d };
        thunderAt = pnow + d / 343 * 1000;
      }
      if (thunderPos && pnow > thunderAt) { o.thunder?.(thunderPos.x, thunderPos.y, thunderPos.z); thunderPos = null; }
      o.towns?.setGlow(Math.max(1 - day, (1 - skyK) * 0.5), 1 - day);
    },
  };
}
