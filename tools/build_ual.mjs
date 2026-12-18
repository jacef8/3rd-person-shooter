// Adds Quaternius's Universal Animation Library clips (CC0) to client/models/people/anims.glb,
// retargeted onto our Mixamo rig: a relaxed idle, walk, jog and sprint with nothing in the hands, and
// a pistol held at the ready, aimed, fired and reloaded, and crouching. The rifle clips already in
// anims.glb stay. Re-running replaces the clips it added before (their names start "u_").
//
// Source: github.com/j-ponzo/gltf-universal-animation-library (the free "Standard" pack as Quaternius
// ships it, glTF/AnimationLibrary_Godot_Standard.gltf). See client/models/people/CREDITS.md.
// Usage: node tools/build_ual.mjs <path to AnimationLibrary_Godot_Standard.gltf>
//
// Retargeting, as in build_people.mjs: for every frame, how far each bone has turned in the world from
// the source rig's T-pose is applied to our rig's T-pose and turned back into a local rotation; the
// hips' movement is scaled to our rig's leg length.
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { resample, prune } from '@gltf-transform/functions';
import * as THREE from 'three';

const src = process.argv[2];
if (!src) { console.error('usage: node tools/build_ual.mjs <AnimationLibrary_Godot_Standard.gltf>'); process.exit(1); }
const peopleDir = new URL('../client/models/people/', import.meta.url).pathname;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

// Game name -> source clip.
const CLIPS = {
  u_idle: 'Idle_Loop', u_walk: 'Walk_Loop', u_jog: 'Jog_Fwd_Loop', u_sprint: 'Sprint_Loop',
  u_pidle: 'Pistol_Idle_Loop', u_paim: 'Pistol_Aim_Neutral',
  u_pshoot: 'Pistol_Shoot', u_preload: 'Pistol_Reload', u_cidle: 'Crouch_Idle_Loop', u_cwalk: 'Crouch_Fwd_Loop',
};
// Our bone <- the source's.
const MAP = { Hips: 'DEF-hips', Spine: 'DEF-spine.001', Spine1: 'DEF-spine.002', Spine2: 'DEF-spine.003', Neck: 'DEF-neck', Head: 'DEF-head' };
for (const [s, o] of [['L', 'Left'], ['R', 'Right']]) {
  Object.assign(MAP, { [`${o}Shoulder`]: `DEF-shoulder.${s}`, [`${o}Arm`]: `DEF-upper_arm.${s}`, [`${o}ForeArm`]: `DEF-forearm.${s}`, [`${o}Hand`]: `DEF-hand.${s}`,
    [`${o}UpLeg`]: `DEF-thigh.${s}`, [`${o}Leg`]: `DEF-shin.${s}`, [`${o}Foot`]: `DEF-foot.${s}`, [`${o}ToeBase`]: `DEF-toe.${s}` });
  for (const [f, g] of [['Thumb', 'thumb'], ['Index', 'f_index'], ['Middle', 'f_middle'], ['Ring', 'f_ring'], ['Pinky', 'f_pinky']])
    for (let i = 1; i <= 3; i++) MAP[`${o}Hand${f}${i}`] = `DEF-${g}.0${i}.${s}`;
}

// A glTF node tree as three.js objects (rest pose), with a way to pose it from one of its animations.
function tree(doc, keep) {
  const objs = new Map(), root = new THREE.Object3D();
  const build = (n, parent) => {
    const o = new THREE.Object3D();
    o.position.fromArray(n.getTranslation()); o.quaternion.fromArray(n.getRotation()); o.scale.fromArray(n.getScale());
    o.userData.rest = [o.position.clone(), o.quaternion.clone(), o.scale.clone()];
    o.name = n.getName(); parent.add(o); objs.set(n, o);
    for (const c of n.listChildren()) build(c, o);
  };
  for (const n of doc.getRoot().listScenes()[0].listChildren()) build(n, root);
  root.updateMatrixWorld(true);
  const byName = {}; for (const [n, o] of objs) if (keep(n.getName())) byName[n.getName()] = o;
  return { root, objs, byName };
}
const sample = (s, t) => {
  const inp = s.getInput().getArray(), out = s.getOutput().getArray(), k = out.length / inp.length;
  let i = 0; while (i < inp.length - 2 && inp[i + 1] <= t) i++;
  const f = inp.length < 2 || s.getInterpolation() === 'STEP' ? 0 : Math.max(0, Math.min(1, (t - inp[i]) / (inp[i + 1] - inp[i] || 1)));
  const a = Array.from(out.slice(i * k, i * k + k)), b = Array.from(out.slice(Math.min(inp.length - 1, i + 1) * k, Math.min(inp.length - 1, i + 1) * k + k));
  if (k === 4) return new THREE.Quaternion().fromArray(a).slerp(new THREE.Quaternion().fromArray(b), f);
  return new THREE.Vector3().fromArray(a).lerp(new THREE.Vector3().fromArray(b), f);
};
function pose(t, anim, T) {
  for (const o of T.objs.values()) { const [p, q, s] = o.userData.rest; o.position.copy(p); o.quaternion.copy(q); o.scale.copy(s); }
  for (const ch of anim.listChannels()) {
    const o = T.objs.get(ch.getTargetNode()); if (!o) continue;
    const v = sample(ch.getSampler(), t), pth = ch.getTargetPath();
    if (pth === 'rotation') o.quaternion.copy(v); else if (pth === 'translation') o.position.copy(v); else if (pth === 'scale') o.scale.copy(v);
  }
  T.root.updateMatrixWorld(true);
}
const duration = (anim) => Math.max(...anim.listSamplers().map((s) => { const a = s.getInput().getArray(); return a[a.length - 1]; }));

// Our rig, at rest (a T-pose), from one of the people.
const tdoc = await io.read(path.join(peopleDir, 'swat1.glb'));
const bare = (n) => n.replace(/^mixamorig:?/, '');
const T = tree(tdoc, (n) => n.startsWith('mixamorig'));
const tgt = {}; for (const [n, o] of Object.entries(T.byName)) tgt[bare(n)] = o;
const order = [];   // parents before children
T.root.traverse((o) => { const b = bare(o.name); if (tgt[b] === o && MAP[b]) order.push(b); });
const WtT = {}; for (const b of order) WtT[b] = tgt[b].getWorldQuaternion(new THREE.Quaternion());
const PtT = tgt.Hips.getWorldPosition(new THREE.Vector3());
const hipsParentInv = tgt.Hips.parent.matrixWorld.clone().invert();
const parentBone = (b) => { let o = tgt[b].parent; while (o && !(tgt[bare(o.name)] === o && MAP[bare(o.name)])) o = o.parent; return o ? bare(o.name) : null; };
const restParentQ = (b) => tgt[b].parent.getWorldQuaternion(new THREE.Quaternion());

// The source rig in its T-pose.
const sdoc = await io.read(src);
const S = tree(sdoc, (n) => n.startsWith('DEF-'));
const anims = Object.fromEntries(sdoc.getRoot().listAnimations().map((a) => [a.getName(), a]));
pose(0, anims.A_TPose, S);
const WsT = {}; for (const b of order) WsT[b] = S.byName[MAP[b]].getWorldQuaternion(new THREE.Quaternion());
const PsT = S.byName[MAP.Hips].getWorldPosition(new THREE.Vector3());
const groundS = Math.min(S.byName['DEF-toe.L'].getWorldPosition(new THREE.Vector3()).y, S.byName['DEF-foot.L'].getWorldPosition(new THREE.Vector3()).y);
const groundT = Math.min(tgt.LeftToeBase.getWorldPosition(new THREE.Vector3()).y, tgt.LeftFoot.getWorldPosition(new THREE.Vector3()).y);
const hipK = (PtT.y - groundT) / (PsT.y - groundS);
// (a check that both rest poses really are T-poses: the upper arm should point straight out sideways)
const armDir = (o, c) => c.getWorldPosition(new THREE.Vector3()).sub(o.getWorldPosition(new THREE.Vector3())).normalize();
console.log('source arm', armDir(S.byName['DEF-upper_arm.L'], S.byName['DEF-forearm.L']).toArray().map((v) => v.toFixed(2)).join(','),
  ' ours', armDir(tgt.LeftArm, tgt.LeftForeArm).toArray().map((v) => v.toFixed(2)).join(','), ' hips scale', hipK.toFixed(4));

// Write into anims.glb, replacing earlier u_ clips.
const out = await io.read(path.join(peopleDir, 'anims.glb'));
const root = out.getRoot(), buf = root.listBuffers()[0];
for (const a of root.listAnimations()) if (a.getName().startsWith('u_')) { for (const s of a.listSamplers()) { s.getInput()?.dispose(); s.getOutput()?.dispose(); s.dispose(); } for (const c of a.listChannels()) c.dispose(); a.dispose(); }
const nodeOf = {}; for (const n of root.listNodes()) nodeOf[bare(n.getName())] = n;
const FPS = 30;
const _w = new THREE.Quaternion(), _d = new THREE.Quaternion(), _p = new THREE.Vector3();
for (const [name, from] of Object.entries(CLIPS)) {
  const anim = anims[from]; if (!anim) { console.warn('missing', from); continue; }
  const dur = duration(anim), n = Math.max(2, Math.round(dur * FPS) + 1), times = new Float32Array(n);
  const rot = {}; for (const b of order) if (nodeOf[b]) rot[b] = new Float32Array(n * 4);
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const t = Math.min(dur, i / FPS); times[i] = t;
    pose(t, anim, S);
    const Wt = {};
    for (const b of order) {
      S.byName[MAP[b]].getWorldQuaternion(_w);
      _d.copy(_w).multiply(WsT[b].clone().invert());    // how far it's turned from the T-pose…
      Wt[b] = _d.clone().multiply(WtT[b]);             // …applied to ours
      if (!rot[b]) continue;
      const pb = parentBone(b);
      const pq = pb ? Wt[pb] : restParentQ(b);
      pq.clone().invert().multiply(Wt[b]).toArray(rot[b], i * 4);
    }
    S.byName[MAP.Hips].getWorldPosition(_p);
    _p.sub(PsT).multiplyScalar(hipK).add(PtT).applyMatrix4(hipsParentInv).toArray(pos, i * 3);
  }
  const a = out.createAnimation(name);
  const input = out.createAccessor().setType('SCALAR').setArray(times).setBuffer(buf);
  const chan = (node, pathName, arr, type) => {
    const s = out.createAnimationSampler().setInput(input).setOutput(out.createAccessor().setType(type).setArray(arr).setBuffer(buf)).setInterpolation('LINEAR');
    a.addSampler(s).addChannel(out.createAnimationChannel().setTargetNode(node).setTargetPath(pathName).setSampler(s));
  };
  for (const [b, arr] of Object.entries(rot)) chan(nodeOf[b], 'rotation', arr, 'VEC4');
  chan(nodeOf.Hips, 'translation', pos, 'VEC3');
  console.log(name.padEnd(10), from.padEnd(20), dur.toFixed(2), 's');
}
await out.transform(resample({ tolerance: 1e-4 }), prune({ keepLeaves: true }));
await io.write(path.join(peopleDir, 'anims.glb'), out);
console.log('anims.glb', root.listAnimations().length, 'clips,', (fs.statSync(path.join(peopleDir, 'anims.glb')).size / 1e6).toFixed(2), 'MB');
