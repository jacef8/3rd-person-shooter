// What a trader's own shop is fitted out with: Lamar's Pawn is a pawn shop, and what stands in it says so.
// A display case (handguns, watches, rings and knives on felt under glass, the till at one end), a wall
// of long guns behind the keeper, and pawned goods on the shelves: televisions, speakers, tool boxes,
// guitars. All drawn as small boxes into a chunk's furniture buffer; nothing here is solid (what you
// bump into is the map's own counter, rack and furniture, shared/world.js). Runs on the chunk worker
// too, so no THREE and no page.
//
// Every piece is drawn in its own frame through `P(u, v, y0, h, w, d, colour)`: a box `w` along by `d`
// deep and `h` high, its middle `u` along and `v` across from the middle of the piece, its foot `y0`
// above the floor.

const WHITE = [0.9, 0.9, 0.88], DARK = [0.1, 0.1, 0.11], CHROME = [0.7, 0.71, 0.73], GOLD = [0.8, 0.62, 0.22], SILVER = [0.74, 0.75, 0.78];
const CASE_WOOD = [0.46, 0.31, 0.18], CASE_TOP = [0.2, 0.2, 0.21], TILL = [0.7, 0.68, 0.62];
const BLUED = [0.09, 0.09, 0.1], STAINLESS = [0.58, 0.59, 0.61], WALNUT = [0.36, 0.22, 0.12], BIRCH = [0.56, 0.41, 0.25], POLYMER = [0.13, 0.13, 0.14], BRASS = [0.68, 0.53, 0.24];
const bit = (s, k, n) => (s >>> (k % 27)) % n;

/** A handgun lying on its side: the slide along `u`, the grip toward the keeper. */
function pistol(P, u, v, y, s) {
  const steel = bit(s, 2, 3) ? BLUED : STAINLESS, back = bit(s, 5, 2) ? 1 : -1;
  P(u, v, y, 0.03, 0.19, 0.036, steel);
  P(u - back * 0.062, v + 0.056, y, 0.028, 0.05, 0.09, bit(s, 7, 3) ? [0.12, 0.1, 0.09] : [0.3, 0.18, 0.1]);
  P(u + back * 0.05, v - 0.045, y, 0.004, 0.034, 0.022, WHITE);   // its price
}
/** What lies in one bay of a display case: `w` along by `d` across of felt, its middle at `u`. */
function caseStock(P, u, w, d, y, s) {
  const kind = bit(s, 0, 5), PAD = [0.05, 0.05, 0.06];
  if (kind <= 1) {   // handguns, two rows
    const n = Math.max(1, Math.floor(w / 0.27));
    for (const row of [-1, 1]) for (let i = 0; i < n; i++) pistol(P, u - w / 2 + (i + 0.5) * w / n, row * d * 0.24 - 0.02, y, s + i * 13 + row * 5);
  } else if (kind === 2) {   // watches, on a pad
    P(u, 0, y, 0.012, w - 0.04, d * 0.8, PAD);
    const n = Math.max(2, Math.floor(w / 0.11));
    for (const row of [-1, 1]) for (let i = 0; i < n; i++) {
      const x = u - w / 2 + (i + 0.5) * w / n, v = row * d * 0.2, gold = bit(s, i + (row > 0 ? 9 : 3), 2);
      P(x, v, y + 0.012, 0.007, 0.022, 0.13, gold ? [0.3, 0.18, 0.1] : DARK);
      P(x, v, y + 0.016, 0.014, 0.042, 0.042, gold ? GOLD : SILVER);
    }
  } else if (kind === 3) {   // rings and chains
    for (const row of [-1, 1]) {
      const v = row * d * 0.22;
      P(u, v, y, 0.02, w - 0.06, d * 0.3, PAD);
      if (row < 0) { const n = Math.max(3, Math.floor(w / 0.075)); for (let i = 0; i < n; i++) P(u - w / 2 + 0.03 + (i + 0.5) * (w - 0.06) / n, v, y + 0.02, 0.016, 0.02, 0.02, bit(s, i + 4, 3) ? GOLD : SILVER); }
      else for (let i = 0; i < 4; i++) P(u, v - 0.06 + i * 0.04, y + 0.02, 0.006, w * (0.5 + i * 0.1), 0.01, i % 2 ? SILVER : GOLD);
    }
  } else {   // knives
    const n = Math.max(2, Math.floor(w / 0.2));
    for (const row of [-1, 1]) for (let i = 0; i < n; i++) {
      const x = u - w / 2 + (i + 0.5) * w / n, v = row * d * 0.22;
      P(x, v + 0.055, y, 0.008, 0.024, 0.12, SILVER);
      P(x, v - 0.05, y, 0.016, 0.028, 0.09, bit(s, i + 11, 2) ? [0.3, 0.18, 0.1] : DARK);
    }
  }
}
/**
 * A shop's display case, `L` long, `D` deep and `H` high: a wooden cabinet, a bed of felt on it, and a
 * bright frame for the glass over that (the glass itself is left to the eye). The side at -D/2 is the
 * customer's. `till`: the end of it at +L/2 is solid, with the register on it.
 */
export function displayCase(P, L, D, H, s, till = true) {
  const base = Math.min(0.56, H * 0.56), bed = base + 0.03, e = 0.016, felt = bit(s, 3, 2) ? [0.3, 0.06, 0.08] : [0.07, 0.1, 0.22];
  P(0, 0, 0, 0.09, L - 0.08, D - 0.08, DARK);
  P(0, 0, 0.09, base - 0.09, L, D, CASE_WOOD);
  const panels = Math.max(2, Math.round(L / 0.85));
  for (let i = 0; i < panels; i++) P(-L / 2 + (i + 0.5) * L / panels, -D / 2 - 0.004, 0.16, base - 0.23, L / panels - 0.1, 0.012, CASE_WOOD.map((c) => c * 1.4));
  const tw = till ? Math.min(0.75, L * 0.26) : 0, cl = L - tw, cu = -tw / 2;
  if (till) {
    const tu = L / 2 - tw / 2;
    P(tu, 0, base, H - base - 0.04, tw, D, CASE_WOOD);
    P(tu, 0, H - 0.04, 0.04, tw + 0.03, D + 0.05, CASE_TOP);
    const rd = Math.min(0.38, D - 0.1);
    P(tu, 0.02, H, 0.11, 0.4, rd, TILL);                                       // the register: its drawer,
    P(tu, 0.02, H + 0.02, 0.05, 0.3, rd + 0.004, [0.3, 0.3, 0.32]);            // (the front of it, both ways)
    P(tu, 0.06, H + 0.11, 0.05, 0.34, 0.2, [0.3, 0.3, 0.32]);                  // its keys,
    P(tu, 0.2, H + 0.11, 0.2, 0.3, 0.03, TILL);                                // and its screen, which the keeper reads
    P(tu, 0.217, H + 0.14, 0.14, 0.24, 0.006, [0.24, 0.46, 0.4]);
    P(tu, -0.02, H + 0.16, 0.07, 0.2, 0.02, TILL); P(tu, -0.032, H + 0.175, 0.04, 0.16, 0.004, [0.24, 0.46, 0.4]);   // (and the price, turned to the customer)
  }
  P(cu, 0, base, 0.03, cl, D, CASE_TOP);
  P(cu, 0, bed, 0.012, cl - 0.07, D - 0.07, felt);
  const bays = Math.max(1, Math.round(cl / 0.82)), bw = cl / bays, at = (i) => cu - cl / 2 + i * bw + (i === 0 ? e : i === bays ? -e : 0);
  for (let i = 0; i <= bays; i++) {
    for (const k of [-1, 1]) P(at(i), k * (D / 2 - e), bed, H - bed, 2 * e, 2 * e, CHROME);
    P(at(i), 0, H - 2 * e, 2 * e, 2 * e, D - 4 * e, CHROME);
  }
  for (const k of [-1, 1]) P(cu, k * (D / 2 - e), H - 2 * e, 2 * e, cl, 2 * e, CHROME);
  for (let i = 0; i < bays; i++) caseStock(P, cu - cl / 2 + (i + 0.5) * bw, bw - 0.14, D - 0.16, bed + 0.012, (s ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0);
}

/** A long gun on a rack, its middle `u` along and its bore `y` up, out from the panel on the side `side` (±1). */
function longGun(P, u, y, side, s) {
  const kind = bit(s, 1, 4), v = side * 0.07, t = 0.036, wood = kind === 2 ? POLYMER : bit(s, 6, 2) ? WALNUT : BIRCH, dir = side;   // (muzzles to the right as you face it)
  const len = [1.14, 1.2, 0.9, 1.0][kind], x0 = u - dir * len / 2, X = (a) => x0 + dir * a;   // X(a): `a` metres along from the butt
  const B = (a, w, y0, h, c, th = t) => P(X(a + w / 2), v, y + y0, h, w, th, c);
  if (kind === 0) {          // a bolt rifle and its scope
    B(0, 0.34, -0.085, 0.085, wood); B(0.34, 0.2, -0.04, 0.07, BLUED); B(0.54, 0.3, -0.045, 0.04, wood); B(0.54, len - 0.54, -0.012, 0.024, BLUED, 0.024);
    B(0.3, 0.28, 0.045, 0.04, DARK, 0.04);
  } else if (kind === 1) {   // a pump shotgun
    B(0, 0.34, -0.085, 0.085, wood); B(0.34, 0.2, -0.045, 0.075, BLUED); B(0.54, len - 0.54, -0.006, 0.026, BLUED, 0.026); B(0.54, len - 0.66, -0.04, 0.026, BLUED, 0.026);
    B(0.66, 0.2, -0.052, 0.05, wood, 0.044);
  } else if (kind === 2) {   // a carbine: black, a magazine under it
    B(0, 0.22, -0.07, 0.075, POLYMER); B(0.22, 0.24, -0.045, 0.085, BLUED); B(0.46, 0.28, -0.03, 0.055, POLYMER, 0.046); B(0.74, len - 0.74, -0.012, 0.024, BLUED, 0.024);
    B(0.31, 0.05, -0.17, 0.125, DARK, 0.026); B(0.26, 0.14, 0.04, 0.035, DARK, 0.03);
  } else {                   // a lever gun
    B(0, 0.32, -0.08, 0.08, wood); B(0.32, 0.18, -0.04, 0.07, bit(s, 9, 2) ? BRASS : BLUED); B(0.5, 0.24, -0.045, 0.04, wood); B(0.5, len - 0.5, -0.008, 0.024, BLUED, 0.024); B(0.5, len - 0.6, -0.036, 0.022, BLUED, 0.022);
  }
  for (const a of [0.28, len - 0.3]) P(X(a), side * 0.055, y - 0.1, 0.02, 0.024, 0.07, CHROME);   // the pegs it rests on
  P(X(0.42), side * 0.092, y - 0.15, 0.05, 0.034, 0.004, WHITE);                                // its tag
}
/**
 * A wall of long guns, `L` long and `H` high, standing on a plinth `D` deep: a slatted panel with rifles
 * and shotguns across both faces of it, five high.
 */
export function gunWall(P, L, D, H, s) {
  const PANEL = [0.6, 0.55, 0.46], POST = [0.2, 0.2, 0.22];
  P(0, 0, 0, 0.26, L, Math.max(D, 0.3), CASE_WOOD);
  P(0, 0, 0.26, 0.03, L + 0.04, Math.max(D, 0.3) + 0.04, CASE_TOP);
  P(0, 0, 0.29, H - 0.33, L - 0.1, 0.05, PANEL);
  for (const k of [-1, 1]) P(k * (L / 2 - 0.035), 0, 0.29, H - 0.29, 0.07, 0.12, POST);
  P(0, 0, H - 0.05, 0.05, L, 0.14, POST);
  const rows = Math.max(2, Math.floor((H - 0.55) / 0.28)), per = Math.max(1, Math.floor((L - 0.3) / 1.4));
  for (const side of [-1, 1]) for (let i = 0; i < rows; i++) {
    const y = 0.56 + i * 0.28;
    P(0, side * 0.028, y - 0.115, 0.012, L - 0.16, 0.008, PANEL.map((c) => c * 0.72));   // a slat's shadow line
    for (let j = 0; j < per; j++) longGun(P, -L / 2 + 0.15 + (j + 0.5) * (L - 0.3) / per, y, side, (s ^ Math.imul(i * 7 + j * 3 + (side > 0 ? 11 : 1), 0x85ebca6b)) >>> 0);
  }
}

/** What a pawn shop keeps in one bay of a shelf: `w` along and `d` deep, `hh` of room over the board at `y`, facing `face` (±1). */
function pawned(P, u, v, y, w, d, hh, face, s) {
  const kind = bit(s, 2, 8), fv = v + face * (d / 2 - 0.02);
  switch (kind) {
    case 0: case 1: {   // a television
      const tw = Math.min(w - 0.08, 0.66), th = Math.min(hh - 0.06, tw * 0.58);
      P(u, v, y, 0.025, tw * 0.4, Math.min(d - 0.06, 0.16), DARK);
      P(u, v, y + 0.025, th, tw, 0.04, [0.07, 0.07, 0.08]);
      P(u, v + face * 0.022, y + 0.045, th - 0.04, tw - 0.04, 0.004, [0.03, 0.05, 0.08]);
      break;
    }
    case 2: {   // a pair of speakers
      const sh = Math.min(hh - 0.04, 0.32);
      for (const k of [-1, 1]) { P(u + k * w * 0.22, v, y, sh, 0.2, Math.min(d - 0.06, 0.2), [0.09, 0.09, 0.1]); P(u + k * w * 0.22, fv - face * 0.035, y + 0.03, sh - 0.06, 0.15, 0.006, [0.28, 0.28, 0.3]); }
      break;
    }
    case 3: {   // tool boxes
      P(u - w * 0.14, v, y, Math.min(hh - 0.06, 0.2), w * 0.5, Math.min(d - 0.08, 0.22), [0.62, 0.12, 0.1]);
      P(u - w * 0.14, v, y + Math.min(hh - 0.06, 0.2), 0.03, w * 0.26, 0.03, DARK);
      P(u + w * 0.26, v, y, Math.min(hh - 0.1, 0.15), w * 0.3, Math.min(d - 0.1, 0.18), [0.82, 0.66, 0.12]);
      break;
    }
    case 4: {   // power tools in their cases, stacked
      const cols = [[0.84, 0.68, 0.1], [0.1, 0.42, 0.45], [0.62, 0.12, 0.1], [0.16, 0.3, 0.6]], n = Math.min(3, Math.floor((hh - 0.02) / 0.1));
      for (let i = 0; i < n; i++) P(u + (bit(s, 5 + i, 3) - 1) * 0.03, v, y + i * 0.1, 0.095, Math.min(w - 0.12, 0.4), Math.min(d - 0.08, 0.3), cols[bit(s, 9 + i * 2, 4)]);
      break;
    }
    case 5: {   // a microwave
      const mh = Math.min(hh - 0.04, 0.27), mw = Math.min(w - 0.1, 0.46);
      P(u, v, y, mh, mw, Math.min(d - 0.06, 0.34), [0.66, 0.67, 0.68]);
      P(u - mw * 0.12, fv - face * 0.005, y + 0.04, mh - 0.08, mw * 0.6, 0.006, [0.06, 0.07, 0.08]);
      break;
    }
    case 6: {   // an amplifier
      const ah = Math.min(hh - 0.04, 0.34), aw = Math.min(w - 0.1, 0.5);
      P(u, v, y, ah, aw, Math.min(d - 0.06, 0.24), [0.08, 0.08, 0.09]);
      P(u, fv - face * 0.035, y + 0.03, ah - 0.11, aw - 0.06, 0.006, [0.55, 0.47, 0.34]);
      P(u, fv - face * 0.035, y + ah - 0.06, 0.035, aw - 0.06, 0.006, CHROME);
      break;
    }
    default: {   // players and game boxes, in a stack
      const n = Math.min(3, Math.floor((hh - 0.02) / 0.075));
      for (let i = 0; i < n; i++) P(u + (bit(s, 3 + i, 3) - 1) * 0.025, v, y + i * 0.075, 0.068, Math.min(w - 0.14, 0.36) - i * 0.03, Math.min(d - 0.08, 0.28), bit(s, 7 + i, 3) ? [0.09, 0.09, 0.1] : [0.8, 0.8, 0.78]);
    }
  }
}
/** A stand of guitars: three of them upright in a rack `L` wide, facing +D. */
function guitars(P, L, D, H, s) {
  const FINISH = [[0.62, 0.33, 0.1], [0.56, 0.1, 0.1], [0.08, 0.08, 0.09], [0.76, 0.6, 0.36], [0.12, 0.24, 0.48]], NECK = [0.5, 0.36, 0.2];
  P(0, 0, 0, 0.1, L, D, [0.1, 0.1, 0.11]);
  for (const k of [-1, 1]) P(k * (L / 2 - 0.03), -D / 2 + 0.06, 0.1, Math.min(H, 0.95) - 0.1, 0.04, 0.04, CHROME);
  P(0, -D / 2 + 0.06, Math.min(H, 0.95) - 0.04, 0.04, L, 0.04, CHROME);
  const n = Math.max(1, Math.floor(L / 0.3));
  for (let i = 0; i < n; i++) {
    const u = -L / 2 + (i + 0.5) * L / n, v = -D / 2 + 0.16, c = FINISH[bit(s, i * 3 + 2, FINISH.length)], bh = 0.4, top = Math.min(H, 1.3);
    P(u, v, 0.12, bh * 0.6, 0.27, 0.07, c);                                   // the body: its wide half
    P(u, v, 0.12 + bh * 0.6, bh * 0.4, 0.2, 0.07, c);                         // and its waist
    P(u + 0.04, v + 0.037, 0.2, 0.2, 0.1, 0.004, bit(s, i + 12, 2) ? WHITE : DARK);   // the guard under its strings
    P(u, v, 0.12 + bh, top - 0.12 - bh - 0.13, 0.05, 0.035, NECK);             // neck
    P(u, v, top - 0.13, 0.13, 0.07, 0.03, bit(s, i + 15, 2) ? c : NECK);       // head
  }
}
/**
 * A piece of the pawn shop's furniture, drawn as what a pawn shop keeps (`b`: the map's furniture box;
 * `L`, `D`, `H`: its size; `s`: its own number). False for a piece that is drawn as any shop's is.
 */
export function pawnFurniture(P, b, L, D, H, s) {
  const METAL = [0.55, 0.57, 0.6];
  switch (b.furn) {
    case 'shelf':
    case 'aisle': {
      const rows = 4, both = b.furn === 'aisle';
      for (const k of [-1, 1]) P(k * (L / 2 - 0.03), 0, 0, H, 0.06, D, METAL);
      P(0, both ? 0 : -D / 2 + 0.02, 0, H, L, 0.03, METAL);
      for (let i = 0; i < rows; i++) {
        const yy = 0.08 + i * (H - 0.12) / rows, hh = (H - 0.12) / rows - 0.03;
        P(0, 0, yy, 0.03, L, D, METAL);
        for (const face of both ? [-1, 1] : [1]) {
          const n = Math.max(1, Math.round((L - 0.16) / 0.78)), w = (L - 0.16) / n;
          for (let j = 0; j < n; j++) {
            const k = (s ^ Math.imul(i * 5 + j * 3 + (face < 0 ? 17 : 1), 0xc2b2ae35)) >>> 0;
            if (bit(k, 20, 7) === 0) continue;   // (a gap here and there: somebody bought it)
            pawned(P, -L / 2 + 0.08 + w * (j + 0.5), both ? face * D / 4 : 0.02, yy + 0.03, w, both ? D / 2 - 0.04 : D - 0.06, hh, face, k);
          }
        }
      }
      return true;
    }
    case 'cabinet': guitars(P, L, D, H, s); return true;
    case 'counter': displayCase((u, v, y0, h, w, d, c) => P(-u, -v, y0, h, w, d, c), L, D, H, s, false); return true;   // (its back to the wall: the room is the customer's side)
    default: return false;
  }
}
