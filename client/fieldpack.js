// A small canvas daypack for street outfits. Geometry shared by colourway,
// one mesh per wearer so cloaking still controls the material independently.
import * as THREE from 'three';
import { newBuf, pushBox, pushPadded, pushBeam } from './geo.js';

const packs = new Map();
const canvas = { james: 0x82654a, liza: 0x435964, remy: 0x5c603f };
function pattern(outfit) {
  const buf = newBuf(), rgb = hex => new THREE.Color(hex).toArray();
  const cloth = rgb(canvas[outfit]), pouch = cloth.map(v => v * 1.3);
  const rubber = rgb(0x242422), tape = rgb(0x403d35), metal = rgb(0x928f7e), tag = rgb(0xc3965a);
  const piece = (x, y, z, w, h, d, c, r = 0) => {
    const f = { cx: x, cz: z, y0: y - h / 2, ca: 1, sa: 0, ang: 0 };
    if (r) pushPadded(buf, f, w, h, d, c, r, true);
    else pushBox(buf, { ...f, h, hw: w / 2, hd: d / 2 }, c, 0);
  };
  piece(0, 0, 0, 0.32, 0.41, 0.15, cloth, 0.065);
  piece(0, -0.179, 0, 0.325, 0.066, 0.154, rubber, 0.04);
  piece(0, -0.065, -0.083, 0.256, 0.174, 0.08, pouch, 0.036);
  piece(0, -0.014, -0.124, 0.21, 0.009, 0.005, rubber);
  piece(-0.084, -0.03, -0.13, 0.009, 0.037, 0.006, metal);
  piece(0, 0.124, -0.077, 0.073, 0.037, 0.005, tag);
  piece(0, 0.125, -0.08, 0.056, 0.016, 0.003, tape);
  piece(0, 0.225, 0, 0.1, 0.014, 0.022, tape);
  for (const side of [-1, 1]) {
    piece(side * 0.044, 0.205, 0, 0.014, 0.045, 0.022, tape);
    piece(side * 0.104, 0.11, -0.074, 0.026, 0.154, 0.012, tape);
    piece(side * 0.104, 0.073, -0.085, 0.041, 0.041, 0.016, rubber);
    piece(side * 0.104, 0.073, -0.094, 0.023, 0.015, 0.005, metal);
    piece(side * 0.161, -0.086, 0, 0.052, 0.14, 0.105, cloth, 0.022);
    const heavy = outfit === 'james', slim = outfit === 'liza';
    const front = heavy ? 0.306 : slim ? 0.317 : 0.268;
    const strap = [[0.09, 0.15, 0.05], [0.112, 0.276, 0.106], [0.12, 0.296, 0.178],
      [0.125, 0.221, heavy ? 0.273 : 0.24], [0.127, 0.123, front],
      [0.151, 0.032, front - (slim ? 0.025 : 0.008)], [heavy ? 0.18 : 0.155, -0.073, 0.17], [0.14, -0.126, 0.03]];
    const p = ([x,y,z]) => [side * x, y, z];
    for (let i = 1; i < strap.length; i++)
      pushBeam(buf, p(strap[i - 1]), p(strap[i]), i < 6 ? 0.048 : 0.028, 0.015, tape);
  }
  const g = new THREE.BufferGeometry();
  for (const [attr, values] of [['position', buf.pos], ['normal', buf.nor], ['color', buf.col]])
    g.setAttribute(attr, new THREE.Float32BufferAttribute(values, 3));
  g.setIndex(buf.idx);
  return g;
}

export function fieldPack(outfit) {
  if (!Object.hasOwn(canvas, outfit)) return null;
  if (!packs.has(outfit)) packs.set(outfit, pattern(outfit));
  const mesh = new THREE.Mesh(packs.get(outfit), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.87 }));
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
