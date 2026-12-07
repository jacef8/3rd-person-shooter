// A room's own light, kept inside the room.
//
// Under a roof the sky can't light a room, so the room has a light of its own: the day's (or the
// moon's) bounced round it off walls and floor (client/main.js). That light used to be put on the one
// sky light, which shines on everything, so from indoors the land outside the doorway was lit by the
// room too: at midnight, a lawn as bright as day. Here it has a boundary: the walls of the building the
// camera is in, and its roof. Inside them a point gets the room's light; outside, the sky's.
//
// The walls and the light reach every lit material through the slot three.js keeps for a light probe
// (27 numbers each such material is handed every frame). The game has no light probes, so the slot is
// free: nothing recompiles when you walk indoors, and no material has to be hooked up one by one.
//
//   [0] the room's centre and the top of its light, measured from the camera: x, z, y
//   [1] its angle (cosine, sine), and how much of its light is on (0 outdoors .. 1 indoors)
//   [2] [3] [4] [7] three rectangles of floor in the room's own frame: x0 z0 x1 z1 each, twelve numbers in a row
//   [5] the room's light from above   [6] and from below
import * as THREE from 'three';

const SPILL = 0.5;   // metres past the walls (out of a doorway) the room's light fades over
const HEAD = 0.3;    // how far above the top of the walls it reaches before fading the same way
const FAR = 1e6;     // an unused rectangle: nowhere

const PARS = `
#if NUM_HEMI_LIGHTS > 0
// The sky's fill light on a point, or the room's where the point is in the room the camera is in
// (client/roomlight.js: the light probe slot carries the room).
float dzOutside( vec2 p, vec4 r ) { return max( max( r.x - p.x, p.x - r.z ), max( r.y - p.y, p.y - r.w ) ); }
vec3 dzSkyOrRoom( vec3 sky, vec3 viewPos, vec3 normal ) {
	#if defined( USE_LIGHT_PROBES )
	if ( lightProbe[ 1 ].z > 0.0 ) {
		vec3 rel = viewPos * mat3( viewMatrix );
		vec2 d = rel.xz - lightProbe[ 0 ].xy;
		vec2 p = vec2( d.x * lightProbe[ 1 ].x + d.y * lightProbe[ 1 ].y, d.y * lightProbe[ 1 ].x - d.x * lightProbe[ 1 ].y );
		float outside = min( min( dzOutside( p, vec4( lightProbe[ 2 ], lightProbe[ 3 ].x ) ), dzOutside( p, vec4( lightProbe[ 3 ].yz, lightProbe[ 4 ].xy ) ) ), dzOutside( p, vec4( lightProbe[ 4 ].z, lightProbe[ 7 ] ) ) );
		float k = ( 1.0 - smoothstep( 0.0, ${SPILL.toFixed(2)}, outside ) ) * ( 1.0 - smoothstep( 0.0, ${SPILL.toFixed(2)}, rel.y - lightProbe[ 0 ].z ) ) * lightProbe[ 1 ].z;
		vec3 room = mix( lightProbe[ 6 ], lightProbe[ 5 ], 0.5 * dot( normal, hemisphereLights[ 0 ].direction ) + 0.5 );
		return mix( sky, room, k );
	}
	#endif
	return sky;
}
#endif
`;
const PROBE_LINE = 'irradiance += getLightProbeIrradiance( lightProbe, geometryNormal );';
const SKY_LINE = 'irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );';
const ROOM_LINE = 'irradiance += dzSkyOrRoom( getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal ), geometryPosition, geometryNormal );';

/**
 * Teach every lit material the room's light (before any of them is compiled), and make the light that
 * carries it: add it to the scene once and leave it there. Null if three.js's lighting code is no longer
 * what this expects: then nothing is changed, and rooms go without a light of their own.
 */
export function installRoomLight(chunks = THREE.ShaderChunk) {
  const patched = chunks.lights_fragment_begin.replace(PROBE_LINE, '').replace(SKY_LINE, ROOM_LINE);
  if (!patched.includes('dzSkyOrRoom') || patched.includes('getLightProbeIrradiance')) return null;
  if (!chunks.lights_pars_begin.includes('dzSkyOrRoom')) chunks.lights_pars_begin += PARS;
  chunks.lights_fragment_begin = patched;
  return new THREE.LightProbe();
}

/**
 * A building as the shader wants it. `b`: a real building (turned, in pieces: cx, cz, ang, rects) or a
 * plain box (minX..maxZ); either with `top`, the top of its walls. `rise`: how far a pitched roof with
 * no ceiling under it goes on above them. More than three pieces: the box round them all.
 */
export function roomShape(b, rise = 0) {
  let cx, cz, ca = 1, sa = 0, rects;
  if (b.rects) {
    cx = b.cx; cz = b.cz; ca = Math.cos(b.ang); sa = Math.sin(b.ang);
    rects = b.rects.length <= 3 ? b.rects : [b.rects.reduce((a, r) => [Math.min(a[0], r[0]), Math.min(a[1], r[1]), Math.max(a[2], r[2]), Math.max(a[3], r[3])])];
  } else {
    cx = (b.minX + b.maxX) / 2; cz = (b.minZ + b.maxZ) / 2;
    rects = [[b.minX - cx, b.minZ - cz, b.maxX - cx, b.maxZ - cz]];
  }
  const flat = new Array(12).fill(FAR);
  rects.forEach((r, i) => { for (let j = 0; j < 4; j++) flat[i * 4 + j] = r[j]; });
  return { cx, cz, ca, sa, flat, top: b.top + rise + HEAD };
}

/**
 * Each frame: the room the camera is in (roomShape; null for none), where the camera is, how much of the
 * room's light is on (0..1), and the light itself from above and from below (colours, strength included).
 */
export function setRoom(probe, room, cam, k, sky, ground) {
  const c = probe.sh.coefficients;
  if (!room || !(k > 0)) { c[1].z = 0; return; }
  c[0].set(room.cx - cam.x, room.cz - cam.z, room.top - cam.y);
  c[1].set(room.ca, room.sa, Math.min(1, k));
  const r = room.flat;
  c[2].set(r[0], r[1], r[2]); c[3].set(r[3], r[4], r[5]); c[4].set(r[6], r[7], r[8]); c[7].set(r[9], r[10], r[11]);
  c[5].set(sky.r, sky.g, sky.b); c[6].set(ground.r, ground.g, ground.b);
}

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** How much of the room's light a point gets, 0..1: the shader's own sum (for tests). The point is measured from the camera. */
export function roomShare(probe, x, y, z) {
  const c = probe.sh.coefficients;
  if (!(c[1].z > 0)) return 0;
  const dx = x - c[0].x, dz = z - c[0].y, px = dx * c[1].x + dz * c[1].y, pz = dz * c[1].x - dx * c[1].y;
  const f = [c[2].x, c[2].y, c[2].z, c[3].x, c[3].y, c[3].z, c[4].x, c[4].y, c[4].z, c[7].x, c[7].y, c[7].z];
  let outside = Infinity;
  for (let i = 0; i < 12; i += 4) outside = Math.min(outside, Math.max(f[i] - px, px - f[i + 2], f[i + 1] - pz, pz - f[i + 3]));
  return (1 - smooth(0, SPILL, outside)) * (1 - smooth(0, SPILL, y - c[0].z)) * c[1].z;
}
