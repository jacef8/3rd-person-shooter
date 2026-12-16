// Particle effects drawn with Effekseer (client/fx/effekseer.*, MIT): bullet hits in dirt and on hard
// things, a hit on somebody, smoke off a muzzle, and the heart of an explosion. The effects themselves
// (client/fx/*.efk) are built from code by tools/fx/Program.cs with the editor's own exporter.
//
// The runtime (about 0.5 MB gzipped) is fetched once the world is up, so it never holds up the start;
// until it's ready (or if the browser can't run it) play() answers false and the caller draws its
// own older effect instead. Effects are drawn into the same buffer as the scene, right after it, so
// walls and people in front hide them, and the finish (tone mapping, bloom) applies to them too.
const FX = ['impact_dirt', 'impact_hard', 'impact_body', 'muzzle_smoke', 'explosion'];
let ctx = null, effects = {}, ready = false, starting = false, last = 0, live = 0, drawn = 0;

/** Fetch the runtime and the effects (once). `gl` is the game's WebGL context. */
export function startFx(gl) {
  if (starting || /[?&]nofx\b/.test(location.search)) return;
  starting = true;
  const s = document.createElement('script');
  s.src = '/fx/effekseer.min.js';
  s.onload = () => {
    const E = globalThis.effekseer;
    if (!E) return;
    E.initRuntime('/fx/effekseer.wasm', () => {
      try {
        ctx = E.createContext();
        ctx.init(gl, { instanceMaxCount: 2000, squareMaxCount: 6000 });   // (answers nothing; a context that failed has no native side)
        if (!ctx.nativeptr) { ctx = null; return; }
        let left = FX.length;
        for (const n of FX) {
          effects[n] = ctx.loadEffect(`/fx/${n}.efk`, 1, () => { if (--left === 0) ready = true; }, () => { delete effects[n]; if (--left === 0) ready = true; });
        }
      } catch (e) { ctx = null; console.warn('[fx] off:', e?.message || e); }
    }, () => console.warn('[fx] runtime failed to load'));
  };
  document.head.appendChild(s);
}

/**
 * Play an effect at (x, y, z). `up` ([x, y, z]) turns its "up" to face that way (a hit on a wall
 * sprays back toward the shooter); `scale` sizes it. False when it can't be played (not loaded yet).
 */
export function playFx(name, x, y, z, { up = null, scale = 1 } = {}) {
  if (!ready || !effects[name] || live > 1500) return false;   // (live: particles on screen; a busy firefight stops adding more)
  const h = ctx.play(effects[name], x, y, z);
  if (!h) return false;
  if (up) {
    // Its +y along `up` (a hit on a wall sprays back out of it), the other two axes square to that.
    let [ux, uy, uz] = up; const l = Math.hypot(ux, uy, uz) || 1; ux /= l; uy /= l; uz /= l;
    let ax = 1, ay = 0, az = 0;
    if (Math.abs(ux) > 0.9) { ax = 0; az = 1; }
    let xx = ay * uz - az * uy, xy = az * ux - ax * uz, xz = ax * uy - ay * ux; const xl = Math.hypot(xx, xy, xz); xx /= xl; xy /= xl; xz /= xl;
    const zx = xy * uz - xz * uy, zy = xz * ux - xx * uz, zz = xx * uy - xy * ux, k = scale;
    h.setMatrix(new Float32Array([xx * k, xy * k, xz * k, 0, ux * k, uy * k, uz * k, 0, zx * k, zy * k, zz * k, 0, x, y, z, 1]));
  } else if (scale !== 1) h.setScale(scale, scale, scale);
  return true;
}

export const fxReady = () => ready;
/** For the perf report and tests: effect instances alive, frames drawn. */
export const fxStats = () => ({ ready, live, drawn });

/** Draw this frame's effects into whatever the scene was just drawn into. Call right after renderer.render(scene, camera). */
export function drawFx(renderer, camera) {
  if (!ctx) return;
  const now = performance.now(), frames = last ? Math.min(6, (now - last) * 0.06) : 1;
  last = now;
  ctx.update(frames);
  live = 2000 - Number(ctx.getRestInstancesCount());
  if (live <= 0) return;   // (nothing playing: no drawing, and three.js's state is left alone)
  ctx.setProjectionMatrix(camera.projectionMatrix.elements);
  ctx.setCameraMatrix(camera.matrixWorldInverse.elements);
  ctx.draw();
  drawn++;
  renderer.resetState();
}
