// The slowdown guard (client/easer.js): spawn hitches must not ease graphics, sustained slow
// frames must, and a recovered frame rate (or a manual graphics pick) can restore quality.
import test from 'node:test';
import assert from 'node:assert/strict';
import { interruptSampling, worldRatio, windowStats, windowIsSlow, windowIsSmooth, considerWindow, inWarmup, resetEase } from '../client/easer.js';

const fill = (ms, n = 90) => Array.from({ length: n }, () => ms);

test('a smooth median with a couple of spawn hitches is not a slow window', () => {
  const frames = fill(17, 88).concat([120, 450, 700]);
  const s = windowStats(frames);
  assert.ok(s.mid < 20, `median ${s.mid}`);
  assert.ok(s.hitches >= 3);
  assert.equal(windowIsSlow(s), false);
  assert.equal(windowIsSmooth(s), true);
});

test('a consistently slow median is a slow window', () => {
  const s = windowStats(fill(28, 90));
  assert.equal(windowIsSlow(s), true);
  assert.equal(windowIsSmooth(s), false);
});

test('easing waits for two consecutive slow windows, not one hitchy one', () => {
  const perf = { eased: false, slowWindows: 0, goodWindows: 0 };
  const hitchy = windowStats(fill(17, 88).concat([200, 400]));
  assert.equal(considerWindow(perf, hitchy), null);
  const slow = windowStats(fill(30, 90));
  assert.equal(considerWindow(perf, slow), null, 'first slow window is not enough');
  assert.equal(considerWindow(perf, slow), 'ease');
});

test('recovery needs several smooth windows after easing', () => {
  const perf = { eased: true, slowWindows: 0, goodWindows: 0 };
  const smooth = windowStats(fill(16.7, 90));
  for (let i = 0; i < 3; i++) assert.equal(considerWindow(perf, smooth), null);
  assert.equal(considerWindow(perf, smooth), 'recover');
});

test('warmup holds off judging until the grace time and the first chunks', () => {
  const perf = { since: 1000, warmed: false };
  assert.equal(inWarmup(perf, 1000 + 5000, 0), true, 'still inside the 8 s grace');
  assert.equal(inWarmup(perf, 1000 + 9000, 4), true, 'chunks still coming in');
  assert.equal(inWarmup(perf, 1000 + 9000, 0), false, 'grace over and chunks in');
  assert.equal(perf.warmed, true);
});

test('a manual graphics pick clears the eased flags', () => {
  const perf = { cap: 0, scaleStep: 1, grassCut: true, noShadows: true, eased: true, frames: [20], at: 1, since: 1, slowWindows: 2, goodWindows: 1 };
  resetEase(perf, 5000);
  assert.equal(perf.eased, false);
  assert.equal(perf.cap, 2);
  assert.equal(perf.scaleStep, 0);
  assert.equal(perf.grassCut, false);
  assert.equal(perf.noShadows, false);
});

test('world resolution eases below 1x and scales from the device pixel budget', () => {
  const ratios = (dpr, budget) => [0, 1, 2, 3].map(step => worldRatio(dpr, 3, budget, 2e6, step));
  assert.deepEqual(ratios(1, 3e6), [1, 0.88, 0.76, 0.65]);
  assert.deepEqual(ratios(3, 2e6), ratios(1, 3e6));
  assert.deepEqual(ratios(2, 0.5e6), [0.6, 0.6, 0.6, 0.6]);
  assert.equal(worldRatio(3, 1.5, 8e6, 1e6, 0), 1.5);
});

test('a steady 30 fps holds detail on phones but eases for a 60 fps target', () => {
  const phone = {}, desktop = {};
  const stats = windowStats(fill(1000 / 30));
  for (let i = 0; i < 6; i++) assert.equal(considerWindow(phone, stats, 30), null);
  assert.equal(considerWindow(desktop, stats, 60), null);
  assert.equal(considerWindow(desktop, stats, 60), 'ease');
  const slow = windowStats(fill(50));
  assert.equal(considerWindow(phone, slow, 30), null);
  assert.equal(considerWindow(phone, slow, 30), 'ease');
  phone.eased = true;
  for (let i = 0; i < 3; i++) assert.equal(considerWindow(phone, stats, 30), null);
  assert.equal(considerWindow(phone, stats, 30), 'recover');
});

test('switching apps breaks a slowdown streak without losing current graphics', () => {
  const perf = { frames: [50], scaleStep: 2, eased: true };
  const slow = windowStats(fill(50));
  considerWindow(perf, slow, 30);
  interruptSampling(perf, 10000);
  assert.equal(perf.scaleStep, 2);
  assert.equal(perf.frames.length, 0);
  assert.equal(perf.at, 10000);
  assert.equal(considerWindow(perf, slow, 30), null);
});
