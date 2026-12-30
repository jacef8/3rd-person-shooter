// People: realistic rigged, skinned characters (Mixamo: three SWAT officers and three civilians)
// driven by three sets of clips: Quaternius's (an upright idle, walk, jog and sprint, a pistol at the
// ready, aimed, fired and reloaded, crouching), Mixamo's upright side-steps and crouch-walks, and a
// rifle set (8-way walk, run and crouch-walk, aiming and holding idles). Every Mixamo character shares
// one skeleton, so the clips are loaded once and drive anyone. See client/models/people/CREDITS.md,
// tools/build_people.mjs, tools/build_ual.mjs and tools/build_mixamo.mjs.
//
// What plays, in three layers that each take a clip of their own: the legs (and hips) for the way the
// person is really moving (walk, jog or sprint ahead, the same played backwards going back, a side-step
// walk or jog for straight sideways, the hips turned toward the diagonals; crouched, a crouch-walk and
// crouched side-steps), all kept in step on one stride phase;
// the arms for what's in the hands (a rifle held or aimed, a pistol at the ready, aimed, fired or
// reloaded, or swinging free with the stride); and the spine shared between the two. Done here in code
// on top: looking up and down (the spine follows the aim), sitting in a ride (the hips drop and the
// legs bend to keep the feet planted, by IK), both hands on a rifle (arm IK to the grip and the
// handguard) and a pistol put in the hand that holds it.
import * as THREE from 'three';
import { fieldPack } from './fieldpack.js';
import { GLTFLoader } from '/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from '/addons/utils/SkeletonUtils.js';

export const OUTFITS = ['swat1', 'swat2', 'swat3', 'james', 'liza', 'remy'];
const loader = new GLTFLoader();
const files = new Map();
const load = (name) => { if (!files.has(name)) files.set(name, loader.loadAsync(`/models/people/${name}.glb`)); return files.get(name); };

let CLIPS = null;
const clipsReady = load('anims').then((g) => { CLIPS = {}; for (const c of g.animations) CLIPS[c.name] = c; });
/** Start fetching the clips and the usual outfits early. */
export function preloadPeople(list = ['swat1']) { for (const n of list) load(n).catch(() => {}); return clipsReady; }

const DIRS = ['f', 'fl', 'l', 'bl', 'b', 'br', 'r', 'fr'];   // counter-clockwise from ahead, 45° apart
// Metres covered in one cycle of each gait's clip: the clip plays as fast as the person moves. (The
// upright ones take a longer stride the faster you go, as a runner does, so the legs don't spin.)
const STRIDE = { walk: () => 2.0, run: () => 2.8, cwalk: () => 2.0, u_walk: (s) => 1.5 + 0.1 * s, u_jog: (s) => 1.5 + 0.25 * s, u_sprint: (s) => 2.6 + 0.2 * s, u_cwalk: () => 1.6,
  m_swalk: () => 1.75, m_sjog: (s) => 2.4 + 0.1 * s, m_cwalk: (s) => 1.38 + 0.12 * s, m_csneak: (s) => 1.25 + 0.12 * s };
const strideOf = (n) => STRIDE[n] || STRIDE[n.replace(/_[lrfb]{1,2}$/, '')] || (() => 2);
const LOCO = /^(walk_|run_|cwalk_|u_walk|u_jog|u_sprint|u_cwalk|m_swalk|m_sjog|m_cwalk|m_csneak)/;   // clips kept on the stride phase
const AHEAD = /^(u_walk|u_jog|u_sprint|u_cwalk|m_cwalk)$/;   // clips going straight ahead: played backwards to go back, the hips turned for the diagonals
// The crouch-walk stands taller than the crouched side-steps: its hips go down this far (m), the knees
// bending to keep the feet where they were, so every way you go crouched is at one height.
const HIP_DROP = { m_cwalk: 0.09 };
// Which layer a bone's track belongs to: the legs (with the hips), the spine, or the arms (shoulders to
// fingertips, the neck and the head).
const layerOf = (track) => { const b = track.name.split('.')[0].replace(/^mixamorig:?/, '');
  return /^(Hips|(Left|Right)(UpLeg|Leg|Foot|ToeBase|Toe_End))$/.test(b) ? 'leg' : /^Spine\d?$/.test(b) ? 'spine' : 'arm'; };
const LAYERS = ['leg', 'spine', 'arm'];
let PARTS = null;   // clip name -> { leg, spine, arm } clips (built once, shared by everyone)
// The upright clips have fists even while strolling. Reuse the rig's relaxed
// finger rotations from its idle, once per shared clip, never on weapon tracks.
function openHands(clip) {
  if (!CLIPS.idle || !/^(u_idle|u_walk|u_jog|u_sprint|u_cidle|u_cwalk|m_swalk_[lr]|m_sjog_[lr])$/.test(clip.name)) return clip.tracks;
  const tracks = clip.tracks.slice();
  for (const rest of CLIPS.idle.tracks) {
    if (!/Hand(Thumb|Index|Middle|Ring|Pinky)\d+\.quaternion$/.test(rest.name)) continue;
    const i = tracks.findIndex(t => t.name === rest.name);
    const pose = new THREE.Quaternion().fromArray(rest.values);
    // A little curl remains when running.
    if (i >= 0) pose.slerp(new THREE.Quaternion().fromArray(tracks[i].values), /jog|sprint/.test(clip.name) ? 0.34 : 0.13);
    tracks[i < 0 ? tracks.length : i] = new THREE.QuaternionKeyframeTrack(rest.name, [0], pose.toArray());
  }
  return tracks;
}
function parts(name) {
  if (!PARTS) PARTS = {};
  if (!PARTS[name] && CLIPS[name]) { const c = CLIPS[name], tracks = openHands(c); PARTS[name] = Object.fromEntries(LAYERS.map((l) => [l, new THREE.AnimationClip(`${name}:${l}`, c.duration, tracks.filter((t) => layerOf(t) === l))])); }
  return PARTS[name];
}
// The old bone names the rest of the game uses (slung guns hang off "Chest", the holster off "UpperLegR").
const ALIAS = { Root: 'Hips', Body: 'Hips', Abdomen: 'Spine', Chest: 'Spine2', Neck: 'Neck', Head: 'Head',
  UpperLegL: 'LeftUpLeg', UpperLegR: 'RightUpLeg', LowerLegL: 'LeftLeg', LowerLegR: 'RightLeg', FootL: 'LeftFoot', FootR: 'RightFoot',
  UpperArmL: 'LeftArm', UpperArmR: 'RightArm', LowerArmL: 'LeftForeArm', LowerArmR: 'RightForeArm', WristL: 'LeftHand', WristR: 'RightHand' };

/**
 * Put a person in `holder` (a Group whose +Z is forward, feet at y = 0). `opts`: { onReady(rig),
 * onFail() }. Resolves to the rig.
 */
export function attachPerson(holder, outfit, opts = {}) {
  return Promise.all([load(outfit), clipsReady]).then(([gltf]) => {
    if (holder.userData.disposed) return null;
    const model = cloneSkinned(gltf.scene);
    model.traverse((o) => {
      if (!o.isMesh) return;
      const m = o.material.clone();
      // Let the normal maps catch directional light without a glossy fabric sheen.
      m.metalness = 0;
      m.roughness = /hair|head/i.test(m.name) ? 0.63 : 0.84;
      o.receiveShadow = true;
      // A little lift (from the texture itself), so dark gear isn't a silhouette with the sun behind it.
      if (m.map) { m.emissiveMap = m.map; m.emissive.setScalar(0.075); }
      // (Where the clothes are meshes of their own, the body mesh is all skin - face, arms, hands - and
      // is never dyed: the skin test let pale hands through, and Liza's came out the colour of her shirt.)
      if (opts.dye != null && m.map && !/hair|lash|head/i.test(m.name) && !/^Ch\d+_Body\d*$/.test(o.name)) dyeClothes(m, opts.dye);
      o.material = m;
      o.castShadow = true;
      o.frustumCulled = true;
    });
    holder.add(model);
    const rig = setupRig(holder, model);
    rig.npc = !!opts.npc;
    rig.pack = opts.pack ? fieldPack(outfit) : null;
    if (rig.pack) {
      const y = { james: 1.33, remy: 1.3, liza: 1.275 }[outfit];
      hangFrom(rig, 'Chest', holder, [0, y, -0.16]).add(rig.pack);
    }
    rig.restBlend = 0;
    rig.stance = 0;
    rig.lean = rig.bank = rig.gaze = 0;
    opts.onReady?.(rig);
    return rig;
  }).catch((e) => { console.warn('person', outfit, e); opts.onFail?.(); return null; });
}

/**
 * Clothes in a colour of your choosing (the wardrobe): every texel that isn't skin takes the colour,
 * keeping the texture's light and shade (folds, straps, pockets). Skin is told apart by its hue: warm,
 * red over green over blue, not grey and not too strong. Hair and faces are other materials, left be.
 */
function dyeClothes(m, hex) {
  const dye = { value: new THREE.Color(hex) };
  m.emissiveMap = null;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uDye = dye;
    sh.fragmentShader = 'uniform vec3 uDye;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec3 c = diffuseColor.rgb, g = sqrt(c);   // (judged near how it looks on screen)
          float mx = max(g.r, max(g.g, g.b)), mn = min(g.r, min(g.g, g.b));
          float sat = (mx - mn) / max(mx, 1e-4);
          float warm = step(g.b, g.g) * step(g.g, g.r) * smoothstep(0.14, 0.24, sat) * (1.0 - smoothstep(0.82, 0.92, sat)) * smoothstep(0.12, 0.22, mx);
          float l = dot(g, vec3(0.2126, 0.7152, 0.0722));
          vec3 dyed = uDye * (0.3 + 1.2 * l);
          diffuseColor.rgb = mix(dyed, c, warm);
        }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance = diffuseColor.rgb * 0.075;');
  };
  m.customProgramCacheKey = () => 'dye';
}

// Scratch objects (no garbage in the frame loop).
const V = () => new THREE.Vector3();
const _tilt = new THREE.Quaternion(), _ankle = V(), _knee = V(), _sole = new THREE.Quaternion();
const _a = V(), _b = V(), _c = V(), _t = V(), _d = V(), _p = V(), _x = V(), _up = V().set(0, 1, 0), _q = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4();

function setupRig(holder, model) {
  const B = {};
  model.traverse((o) => { if (o.isBone) B[o.name.replace(/^mixamorig:?/, '')] = o; });
  for (const [old, now] of Object.entries(ALIAS)) if (B[now]) B[old] = B[now];
  // The bones this file moves by hand (their rest pose; see animatePerson).
  const rest = [];
  for (const n of ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot', 'LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm', 'LeftHand', 'RightHand'])
    if (B[n]) rest.push([B[n], B[n].position.clone(), B[n].quaternion.clone()]);
  const mixer = new THREE.AnimationMixer(model);
  // One action per clip and layer, made when first wanted, playing only while it has weight.
  const acts = {};
  const actOf = (name, layer) => {
    const key = `${name}:${layer}`;
    if (!acts[key]) { const pc = parts(name); if (!pc) return null; const a = mixer.clipAction(pc[layer]); a.timeScale = 0; acts[key] = a; }
    return acts[key];
  };
  const full = (name, on) => { for (const l of LAYERS) { const a = actOf(name, l); if (!a) continue; if (on) { a.play(); a.setEffectiveWeight(1); } else { a.setEffectiveWeight(0); a.stop(); } } };
  // Size: 1.78 m standing, the soles at y = 0.
  full('aim', true);
  mixer.update(0);
  holder.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model, true);
  const h = box.max.y - box.min.y;
  if (h > 0.5 && h < 5) model.scale.multiplyScalar(1.78 / h);
  holder.updateMatrixWorld(true);
  const box2 = new THREE.Box3().setFromObject(model, true);
  model.position.y -= box2.min.y - holder.getWorldPosition(_a).y;
  holder.updateMatrixWorld(true);
  // Leg and arm chains, and where the foot / hand sits in its lower bone (for the IK).
  const tip = (lower, end) => lower.worldToLocal(end.getWorldPosition(V()));
  const legs = ['Left', 'Right'].map((s) => ({ up: B[`${s}UpLeg`], lo: B[`${s}Leg`], foot: B[`${s}Foot`], tip: tip(B[`${s}Leg`], B[`${s}Foot`]) }));
  const arms = ['Right', 'Left'].map((s) => ({ up: B[`${s}Arm`], lo: B[`${s}ForeArm`], wrist: B[`${s}Hand`], tip: B[`${s}Hand`].position.clone() }));
  // How each hand sits on a rifle pointing straight ahead (from the aiming clip), relative to the body.
  const rootQ = holder.getWorldQuaternion(new THREE.Quaternion()).invert();
  const hands = arms.map((a) => rootQ.clone().multiply(a.wrist.getWorldQuaternion(new THREE.Quaternion())));
  full('aim', false);
  // How a pistol sits in the right hand: from the pistol-aiming clip, where it points straight ahead.
  // (the gun's turn relative to the hand, and the middle of the palm in the hand's own space)
  let pistolGrip = null;
  if (CLIPS.u_paim) {
    full('u_paim', true);
    for (const [bone, p, q] of rest) { bone.position.copy(p); bone.quaternion.copy(q); }
    mixer.update(0); holder.updateMatrixWorld(true);
    const hand = B.RightHand, mid = B.RightHandMiddle1 || hand, idx = B.RightHandIndex1 || hand;
    const q = hand.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(holder.getWorldQuaternion(new THREE.Quaternion()));
    const palm = hand.getWorldPosition(V()).lerp(mid.getWorldPosition(V()), 0.6).lerp(idx.getWorldPosition(V()), 0.2);
    pistolGrip = { q, at: hand.worldToLocal(palm) };
    full('u_paim', false);
  }
  for (const m of model.children) m.traverse((o) => { if (o.isSkinnedMesh) { o.computeBoundingSphere(); o.boundingSphere.radius *= 1.8; } });
  for (const [bone, p, q] of rest) { bone.position.copy(p); bone.quaternion.copy(q); }
  // The pose the clips gave last frame, before the hands and feet were moved by hand (see animatePerson).
  const pre = rest.map(([bone, p, q]) => [bone, p.clone(), q.clone()]);
  return { model, mixer, B, acts, actOf, legs, arms, pre, hands, pistolGrip, t: Math.random() * 10, phase: 0, ck: 0, sk: 0, ak: 0, w: { leg: {}, spine: {}, arm: {} }, skip: 0, cur: 'u_idle', gait: 'idle' };
}

/** Hang `obj` from a bone so it keeps the place it has now in the holder (anchors for slung guns). */
export function hangFrom(rig, boneName, holder, charPos) {
  const bone = rig.B[boneName];
  const anchor = new THREE.Object3D();
  holder.updateMatrixWorld(true);
  _m.copy(bone.matrixWorld).invert().multiply(holder.matrixWorld).multiply(new THREE.Matrix4().makeTranslation(charPos[0], charPos[1], charPos[2]));
  _m.decompose(anchor.position, anchor.quaternion, anchor.scale);
  bone.add(anchor);
  return anchor;
}

/** Turn a bone so that, in the world, it rotates by quaternion q (about its own origin). */
function turnWorld(bone, q) {
  bone.parent.getWorldQuaternion(_pq);
  _q2.copy(_pq).invert().multiply(q).multiply(_pq);
  bone.quaternion.premultiply(_q2);
  bone.updateMatrixWorld(true);
}
/** Two-bone IK: bend upper `a` and lower `b` so b's tip (`tipLocal`, in b's space) reaches `target`, the joint bending toward `pole`. */
function ik2(a, b, tipLocal, target, pole) {
  a.getWorldPosition(_a); b.getWorldPosition(_b); _c.copy(tipLocal); b.localToWorld(_c);
  const la = _a.distanceTo(_b), lb = _b.distanceTo(_c);
  _d.subVectors(target, _a);
  const dist = Math.max(Math.abs(la - lb) + 1e-4, Math.min(la + lb - 1e-4, _d.length()));
  _d.normalize();
  _p.subVectors(pole, _a); _p.addScaledVector(_d, -_p.dot(_d));
  if (_p.lengthSq() < 1e-8) return;
  _p.normalize();
  const cosA = Math.max(-1, Math.min(1, (la * la + dist * dist - lb * lb) / (2 * la * dist)));
  _t.copy(_a).addScaledVector(_d, la * cosA).addScaledVector(_p, la * Math.sqrt(1 - cosA * cosA));   // where the knee/elbow should go
  _x.subVectors(_b, _a).normalize(); _q.setFromUnitVectors(_x, _t.sub(_a).normalize()); turnWorld(a, _q);
  b.getWorldPosition(_b); _c.copy(tipLocal); b.localToWorld(_c);
  _t.copy(_a).addScaledVector(_d, dist);
  _x.subVectors(_c, _b).normalize(); _q.setFromUnitVectors(_x, _t.sub(_b).normalize()); turnWorld(b, _q);
}
/** Move the hips (and so everything above them) down by `drop` in the world. */
function dropHips(hips, drop) {
  hips.getWorldPosition(_a);
  _b.copy(_a); _b.y -= drop;
  hips.parent.worldToLocal(_b); hips.parent.worldToLocal(_a);
  hips.position.add(_b.sub(_a));
  hips.updateMatrixWorld(true);
}
/** Set a bone's world rotation. */
function setWorldQuat(bone, q) {
  bone.parent.getWorldQuaternion(_pq);
  bone.quaternion.copy(_pq.invert().multiply(q));
  bone.updateMatrixWorld(true);
}
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * One frame for one person. `st`: { speed, fwd, side (m/s, along the facing and to its left),
 * crouch, seated, armed, pistol (the gun in the hands is a pistol), aiming, shot (seconds since the
 * last shot, if lately), reload (0…1 through a reload, or below 0), pitch, detail (0 far … 1 near) }.
 * Returns whether the fine work (IK) is on.
 */
export function animatePerson(holder, rig, st, dt) {
  const { B } = rig;
  if (rig.pack) rig.pack.visible = !st.seated && st.distance < 30;
  // Far away: animate less often.
  rig.skip += dt;
  if (st.detail < 0.35 && rig.skip < 0.05) return st.detail >= 0.2;
  dt = rig.skip; rig.skip = 0;
  rig.t += dt;
  const ease = Math.min(1, dt * 10);
  rig.ck += ((st.crouch ? 1 : 0) - rig.ck) * ease;
  rig.sk += ((st.seated ? 1 : 0) - rig.sk) * Math.min(1, dt * 14);
  rig.ak += ((st.armed ? 1 : 0) - rig.ak) * ease;
  const s = st.seated ? 0 : st.speed;
  const moving = s > (rig.gait !== 'idle' ? 0.25 : 0.45);   // a little hysteresis on starting and stopping
  // Which of the eight directions (a little hysteresis so it doesn't flicker on the lines between).
  const ang = Math.atan2(st.side, st.fwd), D = Math.PI / 4;
  if (moving) {
    let k = ((Math.round(ang / D) % 8) + 8) % 8;
    const prev = rig.dir ?? k, off = Math.atan2(Math.sin(ang - prev * D), Math.cos(ang - prev * D));
    if (Math.abs(off) < D / 2 + 0.14) k = prev;
    rig.dir = k;
  }
  const d = DIRS[rig.dir ?? 0];
  const crouch = st.crouch && !st.seated;
  const weapon = !st.armed ? null : st.pistol ? 'pistol' : 'rifle';
  // ---- The legs: walk, jog or sprint by speed (one switch point each, with room either side, so a
  // run starting or easing off changes clip once); ahead and on the diagonals ahead the upright clips
  // with the hips turned toward the way you're going, going back the same played backwards, straight
  // sideways a side-step; crouched, the crouching set.
  const pace = s < (rig.pace >= 1 ? 2.6 : 3.1) ? 0 : s < (rig.pace >= 2 ? 5.0 : 5.6) ? 1 : 2;
  const side = d === 'l' || d === 'r';
  let legs, rev = false, hipT = 0;
  if (crouch) {
    if (!moving) legs = weapon ? 'crouch' : 'u_cidle';   // with a gun, down on one knee
    else if (side) legs = `m_csneak_${d}`;
    else { rev = d[0] === 'b'; legs = 'm_cwalk'; }
    if (!CLIPS[legs]) { legs = moving ? `cwalk_${d}` : 'crouch'; rev = false; }   // (an older clip file)
  } else if (!moving) legs = 'u_idle';
  else if (side) { legs = pace === 0 ? `m_swalk_${d}` : `m_sjog_${d}`; if (!CLIPS[legs]) legs = pace === 0 ? `walk_${d}` : `run_${d}`; }
  else { rev = d[0] === 'b'; legs = pace === 0 ? 'u_walk' : pace === 2 && !rev ? 'u_sprint' : 'u_jog'; }
  if (moving) {
    if (AHEAD.test(legs)) { const a = rev ? Math.atan2(Math.sin(ang - Math.PI), Math.cos(ang - Math.PI)) : ang; hipT = Math.max(-0.85, Math.min(0.85, a)); }
    else hipT = Math.max(-0.5, Math.min(0.5, Math.atan2(Math.sin(ang - rig.dir * D), Math.cos(ang - rig.dir * D))));
  }
  rig.pace = pace; rig.cur = legs;
  rig.gait = !moving ? 'idle' : crouch ? 'cwalk' : legs === 'u_sprint' ? 'sprint' : pace === 0 ? 'walk' : 'run';
  rig.hy = (rig.hy || 0) + (hipT - (rig.hy || 0)) * Math.min(1, dt * 8);
  // One stride phase for every locomotion clip, so changing direction or speed keeps the feet in step.
  if (moving) rig.phase = (rig.phase + dt * s / strideOf(legs)(s)) % 1;
  // ---- The arms: what's in the hands. A rifle: held (moving, the rifle set's own carry for the way
  // you're going) or at the shoulder; a pistol: at the ready, aimed, just fired or being reloaded;
  // nothing: swinging free with the stride.
  const tf = moving ? (pace === 0 ? 'walk' : 'run') + `_${d}` : null;   // the rifle set's clip for this way and pace
  let arms, armT = null;
  if (weapon === 'rifle') arms = st.aiming ? 'aim' : crouch ? (moving ? `cwalk_${d}` : 'crouch') : moving ? tf : 'hold';
  else if (weapon === 'pistol') {
    if (st.reload >= 0 && CLIPS.u_preload) { arms = 'u_preload'; armT = st.reload * CLIPS.u_preload.duration; }
    else if (st.shot != null && CLIPS.u_pshoot && st.shot < CLIPS.u_pshoot.duration) { arms = 'u_pshoot'; armT = st.shot; }
    else arms = st.aiming ? 'u_paim' : 'u_pidle';
  } else arms = crouch ? (moving ? 'u_cwalk' : 'u_cidle') : !moving ? 'u_idle' : /^(u_|m_s)/.test(legs) ? legs : pace === 0 ? 'u_walk' : 'u_jog';
  // ---- The spine: with the hands standing still; on the move, part with the legs (a runner leans);
  // crouched, with the legs.
  const spine = crouch ? (weapon && moving ? { [legs]: 0.5, [arms]: 0.5 } : { [legs]: 1 }) : !moving || !weapon ? { [arms]: 1 } : weapon === 'rifle' && !st.aiming ? { [arms]: 1 } : { [arms]: 0.65, [legs]: 0.35 };
  const want = { leg: { [legs]: 1 }, spine, arm: { [arms]: 1 } };
  // The bones this file moves by hand go back to where the clips had them last frame before the clips
  // play. (A bone left as the hand-work had it would have that piled on again; and the mixer only writes
  // a bone whose clip value has changed since last frame, so going back to the rest pose instead would
  // leave a held pose, the pistol aimed, say, at rest.)
  for (const [bone, p, q] of rig.pre) { bone.position.copy(p); bone.quaternion.copy(q); }
  const timeOf = (n, a) => {
    const dur = a.getClip().duration;
    if (n === arms && armT != null) return Math.min(dur - 1e-3, armT);
    if (LOCO.test(n)) return (rev && AHEAD.test(n) ? 1 - rig.phase : rig.phase) * dur;
    return rig.t % dur;
  };
  for (const layer of LAYERS) {
    const w = rig.w[layer], target = want[layer], fade = Math.min(1, dt * (layer === 'arm' && weapon === 'pistol' ? 16 : 9));
    for (const n of Object.keys(target)) if (!(n in w)) w[n] = 0;
    for (const n of Object.keys(w)) {
      const wn = w[n] += ((target[n] || 0) - w[n]) * fade;
      const a = rig.actOf(n, layer);
      if (!a) { delete w[n]; continue; }
      if (wn < 0.002 && !target[n]) { a.setEffectiveWeight(0); a.stop(); delete w[n]; continue; }
      if (!a.isRunning()) a.play();
      a.setEffectiveWeight(wn);
      a.time = timeOf(n, a);
    }
  }
  rig.mixer.update(0);
  for (const [bone, p, q] of rig.pre) { p.copy(bone.position); q.copy(bone.quaternion); }
  holder.updateMatrixWorld(true);
  if (st.detail < 0.2) return false;   // a long way off: the clips are enough

  // Hips toward the way you're going: the whole lower body (feet included) turns, the chest turns back.
  if (Math.abs(rig.hy) > 0.003) {
    _q.setFromAxisAngle(_up, rig.hy); turnWorld(B.Hips, _q);
    _q.setFromAxisAngle(_up, -rig.hy * 0.9); turnWorld(B.Spine, _q);
  }
  const right = _x.set(-1, 0, 0).transformDirection(holder.matrixWorld).clone();
  const fwd = V().set(0, 0, 1).transformDirection(holder.matrixWorld);
  // The ready pose plants the feet almost 60 cm apart. Bring them in for a
  // relaxed stance, keeping the soles level. Only solve close by, and leave
  // the original clip in charge during interactions, rides and combat.
  const free = !weapon && !crouch && !st.seated && !st.busy;
  const close = 1 - smooth(9, 17, st.distance ?? 0);
  rig.stance += ((free && !moving ? close : 0) - rig.stance) * (1 - Math.exp(-dt * (moving ? 18 : 9)));
  if (rig.stance > 0.01 && free && st.detail >= 0.35) {
    for (const leg of rig.legs) {
      const sign = leg === rig.legs[0] ? 1 : -1;
      leg.foot.getWorldQuaternion(_sole);
      leg.foot.getWorldPosition(_ankle);
      _ankle.addScaledVector(right, sign * 0.06 * rig.stance).addScaledVector(fwd, -sign * 0.12 * rig.stance);
      leg.lo.getWorldPosition(_knee).addScaledVector(fwd, 1.2);
      ik2(leg.up, leg.lo, leg.tip, _ankle, _knee);
      setWorldQuat(leg.foot, _sole);
    }
  }
  // Crouching: every clip at one height (see HIP_DROP), the feet kept where the clip put them.
  let lower = 0;
  for (const n in rig.w.leg) if (HIP_DROP[n]) lower += HIP_DROP[n] * rig.w.leg[n];
  if (lower > 0.004 && rig.sk < 0.01) {
    const feet = rig.legs.map((lg) => [lg.foot.getWorldPosition(V()), lg.foot.getWorldQuaternion(new THREE.Quaternion())]);
    dropHips(B.Hips, lower);
    const ahead = V().copy(fwd).applyAxisAngle(_up, rig.hy);
    rig.legs.forEach((lg, i) => {
      ik2(lg.up, lg.lo, lg.tip, feet[i][0], lg.lo.getWorldPosition(V()).addScaledVector(ahead, 1.2));
      setWorldQuat(lg.foot, feet[i][1]);
    });
  }
  // Sitting in a ride: the hips drop, the feet go forward, the legs bend to suit.
  if (rig.sk > 0.01) {
    const drop = 0.42 * rig.sk;
    dropHips(B.Hips, drop);
    for (const lg of rig.legs) {
      const foot = lg.foot.getWorldPosition(V()).addScaledVector(fwd, 0.42 * rig.sk); foot.y += 0.05 * rig.sk + drop;
      const knee = lg.lo.getWorldPosition(V()).addScaledVector(fwd, 1.6); knee.y += 0.6;
      ik2(lg.up, lg.lo, lg.tip, foot, knee);
    }
  }
  // Shift weight into a run or a change of direction without rotating the
  // root (the server's facing), gun aim or camera.
  const yaw = holder.rotation.y;
  const turn = Math.sin(yaw - (rig.lastYaw ?? yaw)) / Math.max(dt, 0.01);
  rig.lastYaw = yaw;
  const sprint = smooth(2.4, 6, s);
  const tilt = !st.busy && !st.aiming && !crouch && !st.seated ? sprint : 0;
  const settle = 1 - Math.exp(-dt * 9);
  rig.lean += (tilt * Math.max(-0.04, Math.min(0.09, st.fwd * 0.015)) - rig.lean) * settle;
  rig.bank += (tilt * Math.max(-0.115, Math.min(0.115, turn * 0.042 + st.side * 0.014)) - rig.bank) * settle;
  if (!st.aiming && !st.busy && st.detail >= 0.35 && Math.abs(rig.lean) + Math.abs(rig.bank) > 0.003) {
    _q.setFromAxisAngle(fwd, -rig.bank).multiply(_tilt.setFromAxisAngle(right, -rig.lean));
    turnWorld(B.Spine, _q);
  }
  // Work from the restored clip pose every frame. Ease breathing and glances
  // away before aiming so the sight line and weapon IK remain stable.
  const relaxed = !st.busy && !moving && !st.aiming && !st.seated && !(st.reload >= 0) && st.shot == null;
  rig.restBlend += ((relaxed ? 1 : 0) - rig.restBlend) * Math.min(1, dt * 5);
  if (rig.restBlend > 0.01 && !st.busy && !st.aiming && st.detail >= 0.35) {
    const t = rig.t, breath = Math.sin(t * 1.64 + 0.24 * Math.sin(t * 0.7));
    turnWorld(B.Spine2, _q.setFromAxisAngle(right, breath * rig.restBlend * 0.013));
    // Relax the wide stance of the unarmed idle. Keep both arms clear of
    // weapon grips and blend out before a walk or crouch.
    if (!weapon && !crouch) {
      const k = rig.restBlend * (1 - rig.ak) * (1 - rig.ck);
      const sway = Math.sin(t * 0.91) * 0.036;
      turnWorld(B.LeftArm, _q.setFromAxisAngle(fwd, (-0.09 + sway) * k));
      turnWorld(B.RightArm, _q.setFromAxisAngle(fwd, (0.09 + sway) * k));
    }
    if (rig.npc && B.Neck) {
      const glance = Math.sin(t * 0.79) * Math.max(0, Math.sin(t * 1.43));
      const focus = st.attention ?? glance * (weapon ? 0.19 : 0.32);
      rig.gaze += (focus - rig.gaze) * (1 - Math.exp(-dt * 5));
      turnWorld(B.Neck, _q.setFromAxisAngle(_up, rig.gaze * rig.restBlend));
    }
  }
  // The spine follows the aim.
  const pitch = Math.max(-1.1, Math.min(1.1, st.pitch || 0)) * rig.ak;
  if (Math.abs(pitch) > 0.002) for (const [bone, share] of [[B.Spine, 0.25], [B.Spine1, 0.3], [B.Spine2, 0.3], [B.Neck, 0.15]]) { _q.setFromAxisAngle(right, pitch * share); turnWorld(bone, _q); }   // (about the right-hand side: + tips the chest up)
  return true;
}

/** Where the chest is, in the holder's own space (the gun hangs off it). */
export function chestAt(holder, rig, out) {
  rig.B.Spine2.getWorldPosition(out);
  return holder.worldToLocal(out);
}

/** Both hands onto the held gun: right on the grip, left on the handguard (or on `leftTo`, say the
 *  magazine during a reload). The clips already close the fingers round a rifle. */
export function handsOnGun(holder, rig, gun, leftTo = null) {
  if (!gun || rig.ak < 0.5 || !gun.userData.grip) return;
  gun.updateWorldMatrix(true, false);
  const right = V().set(-1, 0, 0).transformDirection(holder.matrixWorld), fwd = V().set(0, 0, 1).transformDirection(holder.matrixWorld);
  const gq = gun.getWorldQuaternion(new THREE.Quaternion());
  const back = V().set(0, 0, -1).transformDirection(gun.matrixWorld), gdown = V().set(0, -1, 0).transformDirection(gun.matrixWorld);
  const grip = gun.localToWorld(gun.userData.grip.clone()).addScaledVector(back, 0.05).addScaledVector(gdown, 0.03);
  // A pistol: the left hand wraps round the right on the grip (there's no handguard to hold).
  const pistol = gun.userData.archetype === 'sidearm';
  const fore = leftTo ? leftTo.clone() : pistol ? grip.clone().addScaledVector(right, -0.045).addScaledVector(gdown, 0.015).addScaledVector(back, -0.01)
    : gun.localToWorld((gun.userData.fore || gun.userData.grip).clone()).addScaledVector(gdown, 0.04);
  const down = V().set(0, -1, 0);
  const [R, L] = rig.arms;
  // (Elbows: down and out. With a pistol held low in front they go well out to the sides: tucked in,
  // a slim person's arms sank into her body and she read as having none.)
  const out = pistol ? 1.1 : 0.6;
  ik2(R.up, R.lo, R.tip, grip, grip.clone().addScaledVector(right, out).addScaledVector(down, 0.8).addScaledVector(fwd, pistol ? -0.1 : -0.3));
  setWorldQuat(R.wrist, gq.clone().multiply(rig.hands[0]));
  ik2(L.up, L.lo, L.tip, fore, fore.clone().addScaledVector(right, -(out + 0.1)).addScaledVector(down, 0.9));
  setWorldQuat(L.wrist, gq.clone().multiply(rig.hands[1]));
}
/**
 * A pistol in the right hand, where the clip has put the hand (at the ready, aimed, fired, reloaded):
 * the gun's `joint` is moved so the grip sits in the palm, pointing the way the hand points.
 */
export function gunInHand(rig, joint, gun) {
  const pg = rig.pistolGrip;
  if (!pg || !gun?.userData.grip) return false;
  const hand = rig.B.RightHand;
  hand.updateWorldMatrix(true, false);
  const q = hand.getWorldQuaternion(new THREE.Quaternion()).multiply(pg.q);   // how the gun should be turned
  const palm = hand.localToWorld(pg.at.clone());
  joint.updateWorldMatrix(true, true);
  const inJoint = joint.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(gun.getWorldQuaternion(new THREE.Quaternion()));
  setWorldQuat(joint, q.multiply(inJoint.invert()));
  joint.updateWorldMatrix(false, true);
  const jp = joint.getWorldPosition(V()).add(palm.sub(gun.localToWorld(gun.userData.grip.clone())));
  joint.position.copy(joint.parent.worldToLocal(jp));
  joint.updateWorldMatrix(false, true);
  return true;
}

/** Taking a hit: the chest knocked back and twisted to one side (`k` 0…1…0 over the flinch). */
export function flinch(holder, rig, k, side = 1) {
  if (k <= 0.001) return;
  const { B } = rig;
  const right = V().set(-1, 0, 0).transformDirection(holder.matrixWorld);
  _q.setFromAxisAngle(right, -0.22 * k); turnWorld(B.Spine1, _q);
  _q.setFromAxisAngle(_up, 0.18 * k * side); turnWorld(B.Spine2, _q);
  _q.setFromAxisAngle(right, -0.12 * k); turnWorld(B.Neck, _q);
}

/** Hands on a steering wheel, handlebars or reins: right hand to `R`, left to `L` (world points),
 *  elbows bent down and out. */
export function handsOnBars(holder, rig, R, L) {
  holder.updateMatrixWorld(true);
  const right = V().set(-1, 0, 0).transformDirection(holder.matrixWorld), down = V().set(0, -1, 0), back = V().set(0, 0, -1).transformDirection(holder.matrixWorld);
  const [AR, AL] = rig.arms;
  ik2(AR.up, AR.lo, AR.tip, R, R.clone().addScaledVector(right, 0.7).addScaledVector(down, 0.8).addScaledVector(back, 0.4));
  ik2(AL.up, AL.lo, AL.tip, L, L.clone().addScaledVector(right, -0.7).addScaledVector(down, 0.8).addScaledVector(back, 0.4));
}

/**
 * Doing something with your hands instead of holding the gun: kneeling at a locker, driving in a claim
 * flag, a flare held up, working a tablet, reviving someone, hammering, fishing. `pose` (actions.js):
 * { kneel, lean, R(t, p), L(t, p) } where R and L give each hand's target in the holder's own space
 * (+Z ahead, +X to the left, metres above the soles), t is seconds into it and p how far along (0 … 1).
 * Call after animatePerson (with crouch set for a kneeling pose). Returns the two hands' world points.
 */
export function poseAction(holder, rig, pose, t, p) {
  const { B } = rig;
  holder.updateMatrixWorld(true);
  const right = V().set(-1, 0, 0).transformDirection(holder.matrixWorld), fwd = V().set(0, 0, 1).transformDirection(holder.matrixWorld);
  const down = V().set(0, -1, 0);
  const at = (x, y, z) => holder.localToWorld(V().set(x, y, z));
  if (pose.kneel) {
    // Down on the right knee: the hips lower, the right shin flat behind, the left foot planted ahead.
    const hips = B.Hips;
    hips.getWorldPosition(_a);
    const want = holder.localToWorld(V().set(0, 0.62, 0.02));
    _b.copy(_a); _b.y = Math.min(_a.y, want.y);
    hips.parent.worldToLocal(_b); hips.parent.worldToLocal(_a);
    hips.position.add(_b.sub(_a));
    hips.updateMatrixWorld(true);
    const [L, R] = rig.legs;
    ik2(R.up, R.lo, R.tip, at(-0.11, 0.1, -0.42), at(-0.12, 0.05, 1.5));     // right knee on the ground
    ik2(L.up, L.lo, L.tip, at(0.13, 0.08, 0.32), at(0.14, 1.2, 1.6));        // left knee up
  }
  const squat = typeof pose.squat === 'function' ? pose.squat(t, p) : pose.squat;
  if (squat) {   // knees bent: the hips come down a little
    const hips = B.Hips;
    hips.getWorldPosition(_a); _b.copy(_a); _b.y -= squat;
    hips.parent.worldToLocal(_b); hips.parent.worldToLocal(_a);
    hips.position.add(_b.sub(_a));
    hips.updateMatrixWorld(true);
  }
  if (squat && !pose.feet && !pose.kneel) {   // crouching down: feet stay planted, the knees bend forward
    const [L, R] = rig.legs, rf = at(-0.12, 0.07, 0.06), lf = at(0.12, 0.07, 0.02);
    ik2(R.up, R.lo, R.tip, rf, rf.clone().addScaledVector(fwd, 1.2).addScaledVector(down, -0.6));
    ik2(L.up, L.lo, L.tip, lf, lf.clone().addScaledVector(fwd, 1.2).addScaledVector(down, -0.6));
  }
  if (pose.feet) {   // feet on their own spots (a ladder's rungs), knees out ahead (or where the pose says)
    const [L, R] = rig.legs, rf = at(...pose.RF(t, p)), lf = at(...pose.LF(t, p));
    ik2(R.up, R.lo, R.tip, rf, pose.RK ? at(...pose.RK(t, p)) : rf.clone().addScaledVector(fwd, 1.2).addScaledVector(down, -0.6));
    ik2(L.up, L.lo, L.tip, lf, pose.LK ? at(...pose.LK(t, p)) : lf.clone().addScaledVector(fwd, 1.2).addScaledVector(down, -0.6));
  }
  if (pose.lean) for (const [bone, share] of [[B.Spine, 0.35], [B.Spine1, 0.35], [B.Spine2, 0.3]]) { _q.setFromAxisAngle(right, -pose.lean * share); turnWorld(bone, _q); }
  if (pose.look) { _q.setFromAxisAngle(right, -pose.look); turnWorld(B.Neck, _q); }
  if (pose.twist) {   // the body turned at the waist (a swing), the head turned back to keep looking ahead
    const tw = pose.twist(t, p), upv = V().set(0, 1, 0);
    for (const [bone, share] of [[B.Spine, 0.3], [B.Spine1, 0.35], [B.Spine2, 0.35]]) { _q.setFromAxisAngle(upv, tw * share); turnWorld(bone, _q); }
    _q.setFromAxisAngle(upv, -tw * 0.6); turnWorld(B.Neck, _q);
  }
  if (pose.headYaw) { _q.setFromAxisAngle(V().set(0, 1, 0), pose.headYaw * 0.35); turnWorld(B.Spine2, _q); _q.setFromAxisAngle(V().set(0, 1, 0), pose.headYaw * 0.65); turnWorld(B.Neck, _q); }
  const [AR, AL] = rig.arms;
  const r = pose.R(t, p), l = pose.L(t, p);
  const rw = at(...r), lw = at(...l);
  ik2(AR.up, AR.lo, AR.tip, rw, pose.RE ? at(...pose.RE(t, p)) : rw.clone().addScaledVector(right, 0.7).addScaledVector(down, pose.elbowUp ? -0.6 : 0.8).addScaledVector(fwd, -0.3));
  ik2(AL.up, AL.lo, AL.tip, lw, pose.LE ? at(...pose.LE(t, p)) : lw.clone().addScaledVector(right, -0.7).addScaledVector(down, pose.elbowUp ? -0.2 : 0.8).addScaledVector(fwd, -0.3));
  return [AR.wrist.getWorldPosition(V()), AL.wrist.getWorldPosition(V())];
}
