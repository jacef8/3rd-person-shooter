// What a person looks like while doing something that takes a while: the pose (people.js poseAction)
// and the thing in their hands. Seen by everyone: your own actions from your own progress bar, other
// players' from the snapshot (`act`, `ap`).
//
//   pry      kneeling with a crowbar: lockers, crates, supply drops, base break-ins, disarming a mine
//   plant    driving a claim flag into the ground
//   flare    a burning flare held up overhead for the helicopter
//   tablet   working a hacking tablet: terminals, locks, data hacks, hotwiring
//   revive   kneeling over someone with a medkit
//   hammer   building, upgrading, rebuilding
//   chop     felling a tree or breaking rock: a two-handed axe, wound up over the right shoulder and swung in
//   cook     kneeling, stirring a pan
//   fish     a rod out over the water
// Hand targets are in the person's own space: +Z ahead, +X to their left, metres above the soles.
import * as THREE from 'three';
import { poseAction } from '/people.js';

/** Which pose each timed action uses (the server's hack kinds, plus the flare gesture). */
export const ACT_POSE = {
  breakbox: 'pry', crate: 'pry', drop: 'pry', hotcrate: 'pry', annexcrate: 'pry', raid: 'pry', disarm: 'pry',
  claim: 'plant', claimBuilding: 'plant',
  flare: 'flare', hotflare: 'flare',
  terminal: 'tablet', door: 'tablet', gatehack: 'tablet', datahack: 'tablet', hotwire: 'tablet',
  revive: 'revive',
  upgrade: 'hammer', rebuild: 'hammer', harvest: 'chop',
  cook: 'cook', fish: 'fish',
  eat: 'eat', heal: 'bandage',
  climb: 'climb', skate: 'skate', crawl: 'crawl',
  stash: 'stash',
  pickup: 'pickup', putdown: 'pickup', rummage: 'rummage', getup: 'getup', fallen: 'fallen',
};

const S = Math.sin, PI = Math.PI;
/** Where the axe is in its swing (0: wound up, 1: in the wood): a bite with a jolt, a steady lift back
 *  up, a moment at the top, then a swing that gets faster all the way in. About one chop a second. */
const CHOP_HZ = 0.95;
function chopS(t) {
  const a = (t * CHOP_HZ) % 1;
  if (a < 0.12) return 1 - 0.07 * Math.sin(PI * a / 0.12);
  if (a < 0.62) { const k = (a - 0.12) / 0.5; return 1 - k * k * (3 - 2 * k); }
  if (a < 0.7) return 0;
  const k = (a - 0.7) / 0.3; return k * k * k;
}
const POSES = {
  // Two hands on the bar, levering: a few short heaves, then a big one.
  pry: { kneel: true, lean: 0.45, look: 0.25,
    R: (t) => { const h = Math.max(0, S(t * 4.2)) ** 2; return [-0.12, 0.42 + 0.12 * h, 0.5 - 0.05 * h]; },
    L: (t) => { const h = Math.max(0, S(t * 4.2)) ** 2; return [0.06, 0.36 + 0.1 * h, 0.58 - 0.04 * h]; } },
  // Both hands high on the pole, pushing it down; it sinks as the claim goes in.
  plant: { lean: 0.25, look: 0.2,
    R: (t, p) => [-0.03, 1.12 - 0.36 * p - 0.03 * Math.abs(S(t * 5)), 0.42],
    L: (t, p) => [0.03, 0.9 - 0.36 * p - 0.03 * Math.abs(S(t * 5)), 0.42] },
  // Right arm straight up with the flare, waving it slowly side to side; left hand at the hip.
  flare: { elbowUp: true, look: -0.35,
    R: (t) => [-0.2 + 0.12 * S(t * 3), 2.15, 0.12],
    L: () => [0.24, 0.92, 0.05] },
  // Tablet held at the chest, thumbs tapping.
  tablet: { lean: 0.1, look: 0.45,
    R: (t) => [-0.1, 1.08 + 0.012 * Math.max(0, S(t * 11)), 0.32],
    L: (t) => [0.1, 1.08 + 0.012 * Math.max(0, S(t * 9 + 1)), 0.32] },
  // Kneeling, both hands pressing on the person in front: steady compressions.
  revive: { kneel: true, lean: 0.55, look: 0.35,
    R: (t) => { const c = Math.max(0, S(t * 9)); return [-0.04, 0.38 - 0.06 * c, 0.55]; },
    L: (t) => { const c = Math.max(0, S(t * 9)); return [0.04, 0.4 - 0.06 * c, 0.55]; } },
  // Hammer swings in the right hand; the left steadies the work.
  hammer: { lean: 0.3, look: 0.3,
    R: (t) => { const a = (t * 2.2) % 1, up = a < 0.65 ? a / 0.65 : 1 - (a - 0.65) / 0.35; return [-0.2, 1.08 + 0.36 * up, 0.46 - 0.12 * up]; },
    L: () => [0.1, 1.0, 0.52] },
  // Chopping: feet set apart, the axe wound up behind the right shoulder (the body turned with it),
  // then swung hard across into the trunk at waist height, a jolt as it bites, and back up again.
  chop: { feet: true, lean: 0.12, look: 0.12, twist: (t) => -0.75 + 1.0 * chopS(t),
    RF: () => [-0.2, 0.07, -0.14], LF: () => [0.19, 0.07, 0.2],
    R: (t) => { const s = chopS(t); return [-0.4 + 0.32 * s, 1.52 - 0.47 * s + 0.08 * S(PI * s), 0.02 + 0.4 * s + 0.12 * S(PI * s)]; },
    L: (t) => { const s = chopS(t); return [-0.24 + 0.08 * s, 1.3 - 0.3 * s, 0.14 + 0.14 * s + 0.08 * S(PI * s)]; },
    RE: (t) => { const s = chopS(t); return [-0.7, 1.2 - 0.35 * s, -0.2 + 0.2 * s]; },
    LE: () => [0.5, 0.8, -0.1] },
  // Kneeling at the fire, stirring.
  cook: { kneel: true, lean: 0.35, look: 0.3,
    R: (t) => [-0.08 + 0.07 * S(t * 3.5), 0.48, 0.5 + 0.07 * Math.cos(t * 3.5)],
    L: () => [0.14, 0.45, 0.5] },
  // A can in the right hand, up to the mouth and down again, about once a second; the left hand at the chest.
  eat: { look: -0.1,
    R: (t) => { const k = (1 - Math.cos(t * 5.4)) / 2; return [-0.1 + 0.08 * k, 1.05 + 0.42 * k, 0.32 - 0.16 * k]; },
    L: () => [0.12, 1.02, 0.3] },
  // The medkit open in the left hand; the right pulls a dressing out and wraps the forearm.
  bandage: { look: 0.45, lean: 0.1,
    R: (t) => [-0.02 + 0.07 * S(t * 4), 1.05 + 0.05 * S(t * 8), 0.3 + 0.04 * Math.cos(t * 4)],
    L: () => [0.14, 1.0, 0.32] },
  // Up a ladder: hand over hand, each foot stepping up a rung as the other hand reaches.
  // Crawling on your belly (prone, or downed and dragging yourself): in the body's own frame, lying
  // face down (y runs along the ground toward the head, +z into the ground). Hand over hand, each
  // reaching out past the head and pulling back to the shoulder, elbows out; the knee on the same
  // side draws up beside the body as that hand pulls.
  crawl: { feet: true, look: -0.9,
    R: (t) => { const c = S(t * 4.2); return [-0.24, 1.62 + 0.26 * c, 0.06 - 0.08 * Math.max(0, Math.cos(t * 4.2))]; },
    L: (t) => { const c = S(t * 4.2 + PI); return [0.24, 1.62 + 0.26 * c, 0.06 - 0.08 * Math.max(0, Math.cos(t * 4.2 + PI))]; },
    RE: (t) => [-0.62, 1.3 + 0.12 * S(t * 4.2), 0.3],
    LE: (t) => [0.62, 1.3 + 0.12 * S(t * 4.2 + PI), 0.3],
    RF: (t) => { const k = Math.max(0, -S(t * 4.2)); return [-0.14 - 0.16 * k, 0.04 + 0.3 * k, 0.06]; },
    LF: (t) => { const k = Math.max(0, -S(t * 4.2 + PI)); return [0.14 + 0.16 * k, 0.04 + 0.3 * k, 0.06]; },
    RK: (t) => [-0.75, 0.55 + 0.15 * Math.max(0, -S(t * 4.2)), 0],
    LK: (t) => [0.75, 0.55 + 0.15 * Math.max(0, -S(t * 4.2 + PI)), 0] },
  climb: { look: -0.25, feet: true,
    R: (t) => [-0.17, 1.62 + 0.22 * S(t * 5.5), 0.3],
    L: (t) => [0.17, 1.62 + 0.22 * S(t * 5.5 + PI), 0.3],
    RF: (t) => [-0.11, 0.12 + 0.3 * Math.max(0, S(t * 5.5 + PI)), 0.24],
    LF: (t) => [0.11, 0.12 + 0.3 * Math.max(0, S(t * 5.5)), 0.24] },
  // On a skateboard, side-on: knees bent, arms out for balance, looking where it's going (the nose is
  // on the rider's right). Pushing (p = 1): the back foot comes off and kicks along the ground.
  skate: { feet: true, squat: 0.16, headYaw: -1.15, lean: 0.12,
    R: (t) => [-0.48, 1.02 + 0.04 * S(t * 1.3), 0.1],
    L: (t) => [0.46, 0.98 + 0.04 * S(t * 1.3 + 1), -0.06],
    RF: () => [-0.24, 0.03, 0.02],
    LF: (t, p) => { if (!p) return [0.24, 0.03, -0.02]; const c = (t * 1.6) % 1; return c < 0.6 ? [-0.05 + c / 0.6 * 0.65, -0.1, 0.22] : [0.6 - (c - 0.6) / 0.4 * 0.65, 0.12, 0.18]; } },
  // Stashing the haul: kneeling at an open locker, hand over hand from your gear into it.
  stash: { kneel: true, lean: 0.4, look: 0.4,
    R: (t) => { const k = (1 - Math.cos(t * 3.4)) / 2; return [-0.16 + 0.1 * k, 0.95 - 0.5 * k, 0.28 + 0.4 * k]; },
    L: (t) => { const k = (1 - Math.cos(t * 3.4 + PI)) / 2; return [0.16 - 0.1 * k, 0.95 - 0.5 * k, 0.28 + 0.4 * k]; } },
  // Picking something up (or putting it down): a dip at the knees, a hand down to the ground and back
  // up to the chest, over the gesture (p 0 … 1).
  pickup: { squat: (t, p) => 0.42 * Math.sin(Math.min(1, p) * Math.PI), lean: 0.5, look: 0.5,
    R: (t, p) => { const k = Math.sin(Math.min(1, p) * Math.PI); return [-0.14, 1.0 - 0.85 * k, 0.28 + 0.25 * k]; },
    L: () => [0.16, 0.85, 0.22] },
  // Going through a bag, a body, a crate or your stash: down on a knee, both hands digging in.
  rummage: { kneel: true, lean: 0.5, look: 0.45,
    R: (t) => [-0.12 + 0.07 * S(t * 4.6), 0.34 + 0.09 * Math.max(0, S(t * 3.8)), 0.5 + 0.05 * S(t * 2.3)],
    L: (t) => [0.12 + 0.07 * S(t * 4.1 + 1), 0.34 + 0.09 * Math.max(0, S(t * 3.8 + 2)), 0.5 + 0.05 * S(t * 2.7 + 1)] },
  // Coming back in: up off one knee, hands pushing on the thighs.
  getup: { squat: (t, p) => 0.5 * (1 - Math.min(1, p)) ** 1.5, lean: 0.3, look: 0.1,
    R: (t, p) => [-0.18, 0.62 + 0.38 * Math.min(1, p), 0.22], L: (t, p) => [0.18, 0.62 + 0.38 * Math.min(1, p), 0.22] },
  // Killed: the knees go, the arms drop (the body then falls flat; main.js tips it over).
  fallen: { lean: 0.35, look: -0.2,   // (no squat: the body is tipped over, so 'down' would push it into the ground)
    R: () => [-0.32, 0.55, 0.08], L: () => [0.3, 0.6, 0.02] },
  // Rod out ahead, the tip twitching now and then.
  fish: { look: 0.05,
    R: (t) => [-0.08, 1.05 + 0.03 * Math.max(0, S(t * 1.7)) ** 8, 0.38],
    L: () => [0.04, 1.12, 0.52] },
};

// ---- props: one small set per person, shared geometry and materials.
const M = (o) => new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.2, ...o });
const MAT = {
  steel: M({ color: 0x3a3f45, metalness: 0.6, roughness: 0.4 }), red: M({ color: 0xc0262d }), white: M({ color: 0xf2f2f2 }),
  wood: M({ color: 0x7a5432, roughness: 0.8 }), olive: M({ color: 0x4f5a3a, metalness: 0.4 }), dark: M({ color: 0x1d2024 }),
  flag: M({ color: 0xff7a1a, side: THREE.DoubleSide, roughness: 0.9, metalness: 0 }),
  flareBody: M({ color: 0xb01818, emissive: 0x400000 }),
  flame: new THREE.MeshBasicMaterial({ color: 0xffd0b0 }),
  screen: new THREE.MeshBasicMaterial({ color: 0x4fd1c5 }),
  line: new THREE.LineBasicMaterial({ color: 0xdddddd, transparent: true, opacity: 0.6 }),
};
const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
const at = (o, x, y, z) => { o.position.set(x, y, z); return o; };
const rod = (r, len, m) => { const g = new THREE.CylinderGeometry(r, r, len, 8); g.translate(0, len / 2, 0); return new THREE.Mesh(g, m); };
const glowTex = (() => {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,240,220,1)'); gr.addColorStop(0.25, 'rgba(255,80,40,0.9)'); gr.addColorStop(1, 'rgba(255,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();

function makeProps() {
  const P = {};
  // Crowbar: a bar with a bent claw at the far end.
  // (origin at the hands: the bar runs back past them and forward into the locker's seam)
  P.crowbar = new THREE.Group();
  const bar = rod(0.017, 0.66, MAT.steel); bar.position.z = -0.4; bar.rotation.x = PI / 2; P.crowbar.add(bar);
  const claw = rod(0.017, 0.09, MAT.steel); claw.position.z = 0.26; claw.rotation.x = PI * 0.8; P.crowbar.add(claw);
  // The locker being pried open, its lid hinged at the back.
  P.locker = new THREE.Group();
  P.locker.add(at(box(0.46, 0.26, 0.32, MAT.olive), 0, 0.13, 0));
  P.lid = new THREE.Group(); P.lid.position.set(0, 0.26, -0.16);
  P.lid.add(at(box(0.47, 0.04, 0.33, MAT.olive), 0, 0.02, 0.165));
  P.locker.add(P.lid);
  // Claim flag: pole and an orange flag that ripples.
  P.flag = new THREE.Group();
  P.flag.add(rod(0.018, 1.7, MAT.wood));
  const cloth = new THREE.PlaneGeometry(0.55, 0.36, 8, 1); cloth.translate(0.29, 0, 0);
  P.cloth = new THREE.Mesh(cloth, MAT.flag); P.cloth.position.y = 1.5; P.flag.add(P.cloth);
  P.clothBase = cloth.attributes.position.array.slice();
  // Flare: a red stick, a white-hot tip and a flickering glow (no light: adding one recompiles every material).
  P.flare = new THREE.Group();
  P.flare.add(rod(0.016, 0.24, MAT.flareBody));
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 6), MAT.flame); tip.position.y = 0.25; P.flare.add(tip);
  if (glowTex) { P.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); P.glow.position.y = 0.27; P.flare.add(P.glow); }
  // Hacking tablet, screen up toward the face.
  P.tablet = new THREE.Group();
  P.tablet.add(box(0.24, 0.016, 0.16, MAT.dark));
  const scr = box(0.2, 0.004, 0.12, MAT.screen); scr.position.y = 0.01; P.tablet.add(scr);
  // Medkit beside the person being revived.
  P.medkit = new THREE.Group();
  P.medkit.add(at(box(0.32, 0.12, 0.22, MAT.red), 0, 0.06, 0));
  P.medkit.add(at(box(0.06, 0.005, 0.16, MAT.white), 0, 0.123, 0));
  P.medkit.add(at(box(0.16, 0.005, 0.06, MAT.white), 0, 0.123, 0));
  // Hammer: handle and head.
  P.hammer = new THREE.Group();
  P.hammer.add(rod(0.02, 0.42, MAT.wood));
  const head = box(0.16, 0.065, 0.065, MAT.steel); head.position.y = 0.4; P.hammer.add(head);
  // Axe: a long handle (along +Y from the end the left hand holds) and a head whose edge faces +X.
  P.axe = new THREE.Group();
  const helve = rod(0.017, 0.78, MAT.wood); helve.position.y = -0.06; P.axe.add(helve);
  const ahead = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.09, 0.03), MAT.steel); ahead.position.set(0.04, 0.66, 0); P.axe.add(ahead);
  const edge = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.13, 0.012), M({ color: 0xb9c0c7, metalness: 0.8, roughness: 0.3 })); edge.position.set(0.145, 0.66, 0); P.axe.add(edge);
  // Pan for cooking.
  P.pan = new THREE.Group();
  const pan = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.11, 0.05, 14), MAT.dark); pan.position.y = 0.04; P.pan.add(pan);
  const handle = box(0.03, 0.02, 0.2, MAT.dark); handle.position.set(0, 0.06, -0.2); P.pan.add(handle);
  // Fishing rod and line.
  P.rod = new THREE.Group();
  const pole = rod(0.009, 2.1, MAT.dark); pole.rotation.x = PI / 2 - 0.55; P.rod.add(pole);
  P.rodTip = new THREE.Object3D(); P.rodTip.position.set(0, 2.1 * Math.cos(PI / 2 - 0.55), 2.1 * Math.sin(PI / 2 - 0.55)); P.rod.add(P.rodTip);
  P.lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  P.line = new THREE.Line(P.lineGeo, MAT.line); P.line.frustumCulled = false;
  // A can of food, and a small first-aid kit for patching yourself up.
  P.can = new THREE.Group();
  P.can.add(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.11, 12), M({ color: 0xb8bcc0, metalness: 0.7, roughness: 0.35 })));
  P.can.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.0355, 0.0355, 0.06, 12), M({ color: 0xc23b22 })), 0, 0, 0));
  P.kit = new THREE.Group();
  P.kit.add(at(box(0.2, 0.08, 0.14, MAT.red), 0, 0, 0));
  P.kit.add(at(box(0.04, 0.004, 0.1, MAT.white), 0, 0.042, 0));
  P.kit.add(at(box(0.1, 0.004, 0.04, MAT.white), 0, 0.042, 0));
  for (const k of ['crowbar', 'locker', 'flag', 'flare', 'tablet', 'medkit', 'hammer', 'axe', 'pan', 'rod', 'line', 'can', 'kit']) { P[k].visible = false; P[k].traverse((o) => { if (o.isMesh) o.castShadow = true; }); }
  return P;
}
const PROPS_OF = { pry: ['crowbar'], plant: ['flag'], flare: ['flare'], tablet: ['tablet'], revive: ['medkit'], hammer: ['hammer'], chop: ['axe'], cook: ['pan'], fish: ['rod', 'line'], eat: ['can'], bandage: ['kit'], climb: [], skate: [], crawl: [], stash: ['locker'], pickup: [], rummage: [], getup: [], fallen: [] };

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _d = new THREE.Vector3(), _s = new THREE.Vector3(), _n = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _m = new THREE.Matrix4();
/** Put a prop at a hand, turned with the person (yaw) plus its own tilt. */
function inHand(holder, prop, hand, rx, ry = 0, rz = 0) {
  holder.worldToLocal(_v.copy(hand));
  prop.position.copy(_v);
  prop.rotation.set(rx, ry, rz);
}

/**
 * One frame of an action for one person (`g`, the character holder with its rig). `kind`: the server's
 * action kind, or null when idle. `p`: how far along (0 … 1). Returns true while posed (keep the gun away).
 */
export function updateAction(g, kind, p, dt, extra = {}) {
  const u = g.userData;
  const pose = kind && POSES[ACT_POSE[kind]];
  if (!u.props && pose) { u.props = makeProps(); for (const k of Object.keys(u.props)) if (u.props[k]?.isObject3D && k !== 'line' && !u.props[k].parent) g.add(u.props[k]); if (g.parent) g.parent.add(u.props.line); }
  const P = u.props;
  if (P) {
    const show = pose ? new Set(PROPS_OF[ACT_POSE[kind]]) : new Set();
    if (kind === 'breakbox') show.add('locker');
    for (const k of ['crowbar', 'locker', 'flag', 'flare', 'tablet', 'medkit', 'hammer', 'axe', 'pan', 'rod', 'line', 'can', 'kit']) P[k].visible = show.has(k);
    if (!pose) { u.actT = 0; u.actKind = null; return false; }
  }
  if (!pose || !u.rig) return false;
  if (u.actKind !== kind) { u.actKind = kind; u.actT = 0; }
  u.actT += dt;
  const t = u.actT;
  const [R, L] = poseAction(g, u.rig, pose, t, p);
  const name = ACT_POSE[kind];
  if (name === 'pry') {
    // The bar from between the hands, down and forward into the locker's seam.
    holder2(g, R, L, _w);
    P.crowbar.position.copy(_w);
    const heave = Math.max(0, S(t * 4.2)) ** 2;
    P.crowbar.rotation.set(1.0 - 0.3 * heave, 0, 0);
    P.locker.position.set(0, 0, 0.72);
    P.locker.rotation.set(0, 0, 0);
    P.lid.rotation.x = p > 0.9 ? -Math.min(1.9, (p - 0.9) * 20) : -0.04 * heave;
  } else if (name === 'plant') {
    P.flag.position.set(0, -0.38 * p, 0.42);
    const a = P.cloth.geometry.attributes.position, base = P.clothBase;
    for (let i = 0; i < a.count; i++) { const x = base[i * 3]; a.array[i * 3 + 2] = Math.sin(x * 9 - t * 6) * 0.04 * x * 2; }
    a.needsUpdate = true;
  } else if (name === 'flare') {
    inHand(g, P.flare, R, 0.15, 0, 0);
    const flick = 0.75 + 0.25 * S(t * 37) * S(t * 23);
    if (P.glow) { const s = 0.5 + 0.2 * flick; P.glow.scale.set(s, s, s); }
  } else if (name === 'tablet') {
    holder2(g, R, L, _w); _w.y += 0.02; _w.z += 0.02;
    P.tablet.position.copy(_w);
    P.tablet.rotation.set(-0.7, 0, 0);
  } else if (name === 'revive') {
    P.medkit.position.set(0.38, 0, 0.42);
    P.medkit.rotation.set(0, 0.4, 0);
  } else if (name === 'hammer') {
    const a = (t * 2.2) % 1, up = a < 0.65 ? a / 0.65 : 1 - (a - 0.65) / 0.35;
    inHand(g, P.hammer, R, 0.9 + 1.0 * up, 0, 0.25);
  } else if (name === 'chop') {
    // The handle runs from the left hand (near its end) up through the right; the edge leads the swing.
    const a = g.worldToLocal(_v.copy(L)), b = g.worldToLocal(_w.copy(R));
    const d = _d.copy(b).sub(a).normalize(), side = _s.crossVectors(_up, d);
    if (side.lengthSq() < 1e-4) side.set(1, 0, 0); side.normalize();
    const n = _n.crossVectors(side, d);
    _m.makeBasis(side, d, n);
    P.axe.quaternion.setFromRotationMatrix(_m);
    P.axe.position.copy(a).addScaledVector(d, -0.05);
  } else if (name === 'cook') {
    holder2(g, L, L, _w);
    P.pan.position.set(_w.x - 0.05, Math.max(0.02, _w.y - 0.12), _w.z + 0.05);
  } else if (name === 'stash') {
    P.locker.position.set(0, 0, 0.72);
    P.locker.rotation.set(0, 0, 0);
    P.lid.rotation.x = -1.7;   // open
  } else if (name === 'eat') {
    inHand(g, P.can, R, 0.3 + 0.9 * ((1 - Math.cos(t * 5.4)) / 2), 0, 0);   // tipped up as it reaches the mouth
  } else if (name === 'bandage') {
    inHand(g, P.kit, L, 0.5, 0, 0);
  } else if (name === 'fish') {
    holder2(g, R, L, _w);
    P.rod.position.copy(_w);
    P.rod.rotation.set(0, 0, 0);
    // The line hangs from the tip down to the water a little way out.
    g.updateMatrixWorld(true);
    P.rodTip.getWorldPosition(_v);
    const end = _w.set(_v.x, (extra.water ?? (g.position.y - 0.8)), _v.z);
    const arr = P.lineGeo.attributes.position.array;
    arr[0] = _v.x; arr[1] = _v.y; arr[2] = _v.z; arr[3] = end.x; arr[4] = end.y; arr[5] = end.z;
    P.lineGeo.attributes.position.needsUpdate = true;
  }
  return true;
}
/** The point midway between two hands, in the holder's space. */
function holder2(g, a, b, out) {
  out.copy(a).add(b).multiplyScalar(0.5);
  return g.worldToLocal(out);
}
/** Free a person's props (the line lives in the scene, not the holder). */
export function disposeActionProps(g) {
  const P = g.userData.props;
  if (P?.line?.parent) P.line.parent.remove(P.line);
}
