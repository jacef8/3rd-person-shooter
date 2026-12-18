// Adds Mixamo's upright side-steps and crouching set to client/models/people/anims.glb, retargeted onto
// our rig: a side-step walk and jog each way with nothing in the hands, a crouched walk and a crouched
// side-step each way. The clips already in anims.glb stay. Re-running replaces the
// clips it added before (their names start "m_").
//
// Source: github.com/kirbycope/godot-3d-player-controller-addon (MIT), Mixamo clips in
// addons/3d_player_controller/assets/mixamo/animations/source. See client/models/people/CREDITS.md.
// Usage: node tools/build_mixamo.mjs <that folder>
//
// Retargeting, as in build_people.mjs: for every frame, how far each bone has turned in the world from
// the clip rig's T-pose (each file's skeleton rests in one) is applied to our rig's T-pose and turned
// back into a local rotation; the hips' movement is scaled to our rig's leg length, and any drift over
// the loop is taken out so the clips play in place.
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { resample, prune } from '@gltf-transform/functions';
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';

const srcDir = process.argv[2];
if (!srcDir) { console.error('usage: node tools/build_mixamo.mjs <folder of Mixamo .fbx>'); process.exit(1); }
const peopleDir = new URL('../client/models/people/', import.meta.url).pathname;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

// Game name -> source file.
const CLIPS = {
  m_swalk_l: 'Left Strafe Walk', m_swalk_r: 'Right Strafe Walking', m_sjog_l: 'Left Strafe', m_sjog_r: 'Right Strafe',
  m_cwalk: 'Crouched Walking', m_csneak_l: 'Crouched Sneaking Left', m_csneak_r: 'Crouched Sneaking Right',
};
const bare = (n) => n.replace(/^mixamorig\d*:?/, '');
const fbx = new FBXLoader();
THREE.TextureLoader.prototype.load = () => new THREE.Texture();
const readFbx = (file) => { const raw = fs.readFileSync(file); return fbx.parse(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), ''); };
const lowest = (bones, side) => Math.min(...['Foot', 'ToeBase'].map((b) => bones[`${side}${b}`].getWorldPosition(new THREE.Vector3()).y));

// Our rig, at rest (a T-pose), from one of the people.
const tdoc = await io.read(path.join(peopleDir, 'swat1.glb'));
const tgt = {}, tRoot = new THREE.Object3D();
const build = (n, parent) => {
  const o = new THREE.Object3D();
  o.position.fromArray(n.getTranslation()); o.quaternion.fromArray(n.getRotation()); o.scale.fromArray(n.getScale());
  o.name = n.getName(); parent.add(o);
  if (o.name.startsWith('mixamorig')) tgt[bare(o.name)] = o;
  for (const c of n.listChildren()) build(c, o);
};
for (const n of tdoc.getRoot().listScenes()[0].listChildren()) build(n, tRoot);
tRoot.updateMatrixWorld(true);
const order = [];   // parents before children
tRoot.traverse((o) => { if (tgt[bare(o.name)] === o) order.push(bare(o.name)); });
const WtT = {}; for (const b of order) WtT[b] = tgt[b].getWorldQuaternion(new THREE.Quaternion());
const PtT = tgt.Hips.getWorldPosition(new THREE.Vector3());
const hipsParentInv = tgt.Hips.parent.matrixWorld.clone().invert();
const parentBone = (b) => { const p = tgt[b].parent; return p && tgt[bare(p.name)] === p ? bare(p.name) : null; };
const groundT = lowest(tgt, 'Left');

// Write into anims.glb, replacing earlier m_ clips.
const out = await io.read(path.join(peopleDir, 'anims.glb'));
const root = out.getRoot(), buf = root.listBuffers()[0];
for (const a of root.listAnimations()) if (a.getName().startsWith('m_')) { for (const c of a.listChannels()) c.dispose(); for (const s of a.listSamplers()) s.dispose(); a.dispose(); }   // (prune drops their keyframes)
const nodeOf = {}; for (const n of root.listNodes()) nodeOf[bare(n.getName())] = n;
const FPS = 30;
const _w = new THREE.Quaternion(), _d = new THREE.Quaternion(), _p = new THREE.Vector3();
for (const [name, file] of Object.entries(CLIPS)) {
  const obj = readFbx(path.join(srcDir, `${file}.fbx`)), clip = obj.animations[0];
  const bones = {}; obj.traverse((o) => { if (o.isBone) bones[bare(o.name)] = o; });
  // The file's skeleton at rest: its T-pose.
  obj.updateMatrixWorld(true);
  const WsT = {}; for (const b of order) if (bones[b]) WsT[b] = bones[b].getWorldQuaternion(new THREE.Quaternion());
  const PsT = bones.Hips.getWorldPosition(new THREE.Vector3());
  const hipK = (PtT.y - groundT) / (PsT.y - lowest(bones, 'Left'));
  const mixer = new THREE.AnimationMixer(obj); mixer.clipAction(clip).play();
  const dur = clip.duration, n = Math.max(2, Math.round(dur * FPS) + 1), times = new Float32Array(n);
  const rot = {}; for (const b of order) if (WsT[b] && nodeOf[b]) rot[b] = new Float32Array(n * 4);
  const hips = [];
  for (let i = 0; i < n; i++) {
    const t = Math.min(dur, i / FPS); times[i] = t;
    mixer.setTime(Math.min(t, dur - 1e-4)); obj.updateMatrixWorld(true);   // (the clip loops: its very end would wrap to the start)
    const Wt = {};
    for (const b of order) {
      if (!WsT[b]) continue;
      bones[b].getWorldQuaternion(_w);
      _d.copy(_w).multiply(WsT[b].clone().invert());    // how far it's turned from the T-pose…
      Wt[b] = _d.clone().multiply(WtT[b]);             // …applied to ours
      if (!rot[b]) continue;
      const pb = parentBone(b);
      const pq = pb ? (Wt[pb] || WtT[pb]) : tgt[b].parent.getWorldQuaternion(new THREE.Quaternion());
      pq.clone().invert().multiply(Wt[b]).toArray(rot[b], i * 4);
    }
    hips.push(bones.Hips.getWorldPosition(new THREE.Vector3()).sub(PsT).multiplyScalar(hipK));
  }
  // Play in place: take out any steady drift across the loop.
  const drift = hips[n - 1].clone().sub(hips[0]); drift.y = 0;
  const pos = new Float32Array(n * 3);
  hips.forEach((h, i) => _p.copy(h).addScaledVector(drift, -i / (n - 1)).add(PtT).applyMatrix4(hipsParentInv).toArray(pos, i * 3));
  const a = out.createAnimation(name);
  const input = out.createAccessor().setType('SCALAR').setArray(times).setBuffer(buf);
  const chan = (node, pathName, arr, type) => {
    const s = out.createAnimationSampler().setInput(input).setOutput(out.createAccessor().setType(type).setArray(arr).setBuffer(buf)).setInterpolation('LINEAR');
    a.addSampler(s).addChannel(out.createAnimationChannel().setTargetNode(node).setTargetPath(pathName).setSampler(s));
  };
  for (const [b, arr] of Object.entries(rot)) chan(nodeOf[b], 'rotation', arr, 'VEC4');
  chan(nodeOf.Hips, 'translation', pos, 'VEC3');
  console.log(name.padEnd(11), file.padEnd(24), dur.toFixed(2), 's  drift', drift.length().toFixed(3), ' hips scale', hipK.toFixed(4));
}
await out.transform(resample({ tolerance: 1e-4 }), prune({ keepLeaves: true }));
await io.write(path.join(peopleDir, 'anims.glb'), out);
console.log('anims.glb', root.listAnimations().length, 'clips,', (fs.statSync(path.join(peopleDir, 'anims.glb')).size / 1e6).toFixed(2), 'MB');
