import type { ShapeTemplate } from './types';

export const PARTICLE_COUNT = 6500;

export const META_NORMAL = 0;
export const META_GIFT_BODY = 1;
export const META_GIFT_LID = 2;
export const META_GIFT_SPARK = 3;
export const META_NOSE = 4;
export const META_ANTLER = 5;
export const META_SLEIGH = 6;
export const META_TRAIL = 7;
export const META_AURA = 8;
export const META_REINDEER_BODY = 9;
export const META_REINDEER_HEAD = 10;
export const META_REINS = 11;
export const META_LEG_FL = 12;
export const META_LEG_FR = 13;
export const META_LEG_BL = 14;
export const META_LEG_BR = 15;

type RGB = readonly [number, number, number];

// High-contrast deepened palette for visibility over both dark & bright white walls
const ICE_WHITE: RGB = [0.941, 0.976, 1.0]; // #F0F9FF
const SNOW_ICE: RGB = [0.878, 0.949, 0.996]; // #E0F2FE
const SNOW_RIM: RGB = [0.729, 0.902, 0.992]; // #BAE6FD
const SNOW_SHADOW: RGB = [0.54, 0.78, 0.94]; // cool silver-blue shade

const EMERALD: RGB = [0.063, 0.725, 0.506]; // #10B981
const FOREST_GREEN: RGB = [0.02, 0.588, 0.412]; // #059669
const PINE_DEEP: RGB = [0.016, 0.471, 0.341]; // #047857

const GOLD_METALLIC: RGB = [0.984, 0.749, 0.141]; // #FBBF24
const GOLD_STAR: RGB = [0.961, 0.62, 0.043]; // #F59E0B

const CRIMSON_DEEP: RGB = [0.863, 0.149, 0.149]; // #DC2626
const CRIMSON_DARK: RGB = [0.725, 0.11, 0.11]; // #B91C1C
const ORNAMENT_RED: RGB = [0.937, 0.267, 0.267]; // #EF4444

const TRUNK_BROWN: RGB = [0.48, 0.25, 0.10];
const TRUNK_DARK: RGB = [0.34, 0.17, 0.07];
const CARROT: RGB = [0.976, 0.451, 0.086]; // #F97316
const COAL: RGB = [0.118, 0.161, 0.231]; // #1E293B
const HAT_DARK: RGB = [0.10, 0.18, 0.20];

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function allocTemplate(): ShapeTemplate {
  return {
    positions: new Float32Array(PARTICLE_COUNT * 3),
    colors: new Float32Array(PARTICLE_COUNT * 3),
    sizes: new Float32Array(PARTICLE_COUNT),
    meta: new Uint8Array(PARTICLE_COUNT),
  };
}

function setP(
  tpl: ShapeTemplate,
  idx: number,
  x: number,
  y: number,
  z: number,
  color: RGB,
  size: number,
  meta = META_NORMAL
): void {
  const i3 = idx * 3;
  tpl.positions[i3] = x;
  tpl.positions[i3 + 1] = y;
  tpl.positions[i3 + 2] = z;
  tpl.colors[i3] = color[0];
  tpl.colors[i3 + 1] = color[1];
  tpl.colors[i3 + 2] = color[2];
  tpl.sizes[idx] = size;
  tpl.meta[idx] = meta;
}

function shadeRGB(base: RGB, factor: number): [number, number, number] {
  return [
    Math.min(1, base[0] * factor),
    Math.min(1, base[1] * factor),
    Math.min(1, base[2] * factor),
  ];
}

function sampleSphereSurface(
  rand: () => number,
  cx: number,
  cy: number,
  cz: number,
  r: number,
  shellThickness = 0.03
): [number, number, number] {
  const u = rand() * 2 - 1;
  const theta = rand() * Math.PI * 2;
  const rad = r * (1 - shellThickness * rand());
  const sinPhi = Math.sqrt(Math.max(0, 1 - u * u));
  return [
    cx + rad * sinPhi * Math.cos(theta),
    cy + rad * u,
    cz + rad * sinPhi * Math.sin(theta),
  ];
}

function sampleSegmentTube(
  rand: () => number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  radiusA: number,
  radiusB: number
): [number, number, number] {
  const t = rand();
  const x = ax + (bx - ax) * t;
  const y = ay + (by - ay) * t;
  const z = az + (bz - az) * t;
  const r = (radiusA + (radiusB - radiusA) * t) * (0.65 + 0.35 * rand());
  const ang = rand() * Math.PI * 2;
  const ang2 = rand() * Math.PI - Math.PI / 2;
  return [
    x + r * Math.cos(ang) * Math.cos(ang2),
    y + r * Math.sin(ang2),
    z + r * Math.sin(ang) * Math.cos(ang2),
  ];
}

/**
 * Stage 1 (Open Palm Up) -> Large Hollow Translucent "Particle Bubble" surrounding the hand
 * Unit sphere shell (radius = 1.0) distributed evenly via Fibonacci lattice with zero inner core.
 */
export function generateParticleBubbleShape(): ShapeTemplate {
  const tpl = allocTemplate();
  const rand = createRng(55);
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const t = (i + 0.5) / PARTICLE_COUNT;
    const y = 1 - 2 * t;
    const radial = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = goldenAngle * i + (rand() - 0.5) * 0.08;

    // Strictly hollow outer shell (1.0 +/- 0.025)
    const r = 0.985 + rand() * 0.03;
    const x = Math.cos(theta) * radial * r;
    const z = Math.sin(theta) * radial * r;
    const py = y * r;

    // Iridescent soap-bubble palette on the surface shell
    const p = rand();
    const col: RGB =
      p < 0.45
        ? SNOW_ICE
        : p < 0.72
          ? SNOW_RIM
          : p < 0.84
            ? GOLD_METALLIC
            : p < 0.93
              ? EMERALD
              : CRIMSON_DEEP;

    const sz = 0.82 + rand() * 0.24;
    setP(tpl, i, x, py, z, col, sz);
  }

  return tpl;
}



/**
 * Stage 2A (Thumbs Up) -> High-Contrast Cohesive 3D Christmas Tree
 */
export function generateChristmasTreeShape(): ShapeTemplate {
  const tpl = allocTemplate();
  const rand = createRng(108);
  let i = 0;

  // 1. Tight Brown Trunk cylinder (520)
  for (let k = 0; k < 520 && i < PARTICLE_COUNT; k++, i++) {
    const ang = rand() * Math.PI * 2;
    const h = rand();
    const r = 0.088 * (0.92 + 0.08 * rand());
    const x = Math.cos(ang) * r;
    const y = -0.68 + h * 0.28;
    const z = Math.sin(ang) * r;
    const light = 0.84 + 0.16 * Math.sin(ang);
    setP(tpl, i, x, y, z, shadeRGB(z >= 0 ? TRUNK_BROWN : TRUNK_DARK, light), 0.96);
  }

  // 2. 4 Tight Conical Tiers with razor-sharp edge rims (4100)
  const tiers = [
    { y0: -0.44, y1: -0.06, r0: 0.52, r1: 0.22, count: 1320 },
    { y0: -0.14, y1: 0.22, r0: 0.42, r1: 0.16, count: 1120 },
    { y0: 0.14, y1: 0.46, r0: 0.31, r1: 0.10, count: 920 },
    { y0: 0.38, y1: 0.70, r0: 0.20, r1: 0.015, count: 740 },
  ];

  for (const tier of tiers) {
    for (let k = 0; k < tier.count && i < PARTICLE_COUNT; k++, i++) {
      const isRim = k < tier.count * 0.28;
      const t = isRim ? rand() * 0.04 : rand();
      const ang = rand() * Math.PI * 2;
      const rad = (tier.r0 + (tier.r1 - tier.r0) * t) * (0.97 + 0.03 * rand());
      const x = Math.cos(ang) * rad;
      const y = tier.y0 + (tier.y1 - tier.y0) * t;
      const z = Math.sin(ang) * rad;

      const frontLight = 0.78 + 0.22 * ((z / Math.max(0.05, rad)) * 0.5 + 0.5);
      const base = isRim ? EMERALD : z > 0 ? FOREST_GREEN : PINE_DEEP;
      setP(tpl, i, x, y, z, shadeRGB(base, frontLight), isRim ? 1.06 : 0.94);
    }
  }

  // 3. Crisp Gold Garland Spiral (600)
  for (let k = 0; k < 600 && i < PARTICLE_COUNT; k++, i++) {
    const t = k / 600;
    const ang = t * Math.PI * 7.5;
    const y = -0.38 + t * 1.02;
    const coneR = 0.495 * (1 - t * 0.92) + 0.02;
    const x = Math.cos(ang) * coneR + (rand() - 0.5) * 0.008;
    const z = Math.sin(ang) * coneR + (rand() - 0.5) * 0.008;
    setP(tpl, i, x, y, z, GOLD_METALLIC, 1.04);
  }

  // 4. Vivid Crimson & Gold Ornament Clusters (30 ornaments * 18 pts = 540)
  const ornamentCount = 30;
  for (let o = 0; o < ornamentCount; o++) {
    const t = 0.08 + (o / ornamentCount) * 0.82;
    const ang = o * 2.39996;
    const y = -0.38 + t * 1.02;
    const r = 0.485 * (1 - t * 0.9) + 0.022;
    const ox = Math.cos(ang) * r;
    const oz = Math.sin(ang) * r;
    const col = o % 2 === 0 ? ORNAMENT_RED : GOLD_STAR;
    for (let k = 0; k < 18 && i < PARTICLE_COUNT; k++, i++) {
      const [x, py, z] = sampleSphereSurface(rand, ox, y, oz, 0.028, 0.2);
      setP(tpl, i, x, py, z, col, 1.12);
    }
  }

  // 5. Bright Gold 5-Pointed Star (#F59E0B) at Top (480)
  const starY = 0.78;
  const outerR = 0.13;
  const innerR = 0.055;
  const pts: Array<[number, number]> = [];
  for (let p = 0; p < 10; p++) {
    const a = (p * Math.PI) / 5 + Math.PI / 2;
    const r = p % 2 === 0 ? outerR : innerR;
    pts.push([Math.cos(a) * r, starY + Math.sin(a) * r]);
  }
  for (let k = 0; k < 480 && i < PARTICLE_COUNT; k++, i++) {
    const seg = k % 10;
    const pA = pts[seg];
    const pB = pts[(seg + 1) % 10];
    const t = rand();
    const isFacet = k % 3 === 0;
    const x = isFacet ? pA[0] * t : pA[0] + (pB[0] - pA[0]) * t;
    const y = isFacet ? starY + (pA[1] - starY) * t : pA[1] + (pB[1] - pA[1]) * t;
    const z = (rand() - 0.5) * 0.018;
    setP(tpl, i, x, y, z, k % 4 === 0 ? GOLD_METALLIC : GOLD_STAR, 1.12);
  }

  // Subtle rim snow aura around tree (remaining)
  while (i < PARTICLE_COUNT) {
    const ang = rand() * Math.PI * 2;
    const r = 0.56 + rand() * 0.2;
    const y = -0.62 + rand() * 1.55;
    setP(
      tpl,
      i,
      Math.cos(ang) * r,
      y,
      Math.sin(ang) * r,
      rand() > 0.4 ? SNOW_RIM : GOLD_METALLIC,
      0.85,
      META_AURA
    );
    i++;
  }

  return tpl;
}



/**
 * Stage 2B Phase 1 (OK Sign) -> Deep Crimson & Metallic Gold 3D Gift Box
 */
export function generateGiftBoxShape(): ShapeTemplate {
  const tpl = allocTemplate();
  const rand = createRng(303);
  let i = 0;

  const halfW = 0.42;
  const botY = -0.44;
  const topY = 0.24;

  // Gift Box Body + dense cube edges (3650)
  for (let k = 0; k < 3650 && i < PARTICLE_COUNT; k++, i++) {
    const face = k % 7;
    let x = 0;
    let y = 0;
    let z = 0;
    let shade = 1.0;

    if (face === 0) {
      x = (rand() * 2 - 1) * halfW;
      y = botY + rand() * (topY - botY);
      z = halfW;
    } else if (face === 1) {
      x = (rand() * 2 - 1) * halfW;
      y = botY + rand() * (topY - botY);
      z = -halfW;
      shade = 0.78;
    } else if (face === 2) {
      x = halfW;
      y = botY + rand() * (topY - botY);
      z = (rand() * 2 - 1) * halfW;
      shade = 0.92;
    } else if (face === 3) {
      x = -halfW;
      y = botY + rand() * (topY - botY);
      z = (rand() * 2 - 1) * halfW;
      shade = 0.85;
    } else if (face === 4) {
      x = (rand() * 2 - 1) * halfW;
      y = botY;
      z = (rand() * 2 - 1) * halfW;
      shade = 0.75;
    } else {
      // Double-density crisp cube edges (faces 5 & 6)
      const edge = Math.floor(rand() * 12);
      const t = rand() * 2 - 1;
      if (edge < 4) {
        x = (edge % 2 === 0 ? 1 : -1) * halfW;
        z = (edge < 2 ? 1 : -1) * halfW;
        y = botY + (t * 0.5 + 0.5) * (topY - botY);
      } else if (edge < 8) {
        const e = edge - 4;
        x = t * halfW;
        y = e < 2 ? botY : topY;
        z = (e % 2 === 0 ? 1 : -1) * halfW;
      } else {
        const e = edge - 8;
        z = t * halfW;
        y = e < 2 ? botY : topY;
        x = (e % 2 === 0 ? 1 : -1) * halfW;
      }
      shade = 1.05;
    }

    const isRibbon = Math.abs(x) < 0.085 || Math.abs(z) < 0.085;
    const isEdge = face >= 5;
    const base = isRibbon || isEdge ? GOLD_METALLIC : CRIMSON_DEEP;
    setP(
      tpl,
      i,
      x,
      y,
      z,
      shadeRGB(base, shade),
      isRibbon || isEdge ? 1.08 : 0.94,
      META_GIFT_BODY
    );
  }

  // Gift Box Lid (1400)
  const lidW = 0.455;
  const lidBot = 0.24;
  const lidTop = 0.38;
  for (let k = 0; k < 1400 && i < PARTICLE_COUNT; k++, i++) {
    const face = k % 5;
    let x = 0;
    let y = 0;
    let z = 0;
    let shade = 1.0;

    if (face === 0) {
      x = (rand() * 2 - 1) * lidW;
      y = lidTop;
      z = (rand() * 2 - 1) * lidW;
    } else if (face === 1) {
      x = (rand() * 2 - 1) * lidW;
      y = lidBot + rand() * (lidTop - lidBot);
      z = lidW;
    } else if (face === 2) {
      x = (rand() * 2 - 1) * lidW;
      y = lidBot + rand() * (lidTop - lidBot);
      z = -lidW;
      shade = 0.78;
    } else if (face === 3) {
      x = lidW;
      y = lidBot + rand() * (lidTop - lidBot);
      z = (rand() * 2 - 1) * lidW;
      shade = 0.92;
    } else {
      x = -lidW;
      y = lidBot + rand() * (lidTop - lidBot);
      z = (rand() * 2 - 1) * lidW;
      shade = 0.85;
    }
    const isRibbon = Math.abs(x) < 0.085 || Math.abs(z) < 0.085;
    setP(
      tpl,
      i,
      x,
      y,
      z,
      shadeRGB(isRibbon ? GOLD_METALLIC : CRIMSON_DARK, shade),
      isRibbon ? 1.08 : 0.95,
      META_GIFT_LID
    );
  }

  // Sculpted 3D Metallic Gold Ribbon Bow (900)
  for (let k = 0; k < 900 && i < PARTICLE_COUNT; k++, i++) {
    const t = rand() * Math.PI * 2;
    const loopRot = k % 2 === 0 ? 0.38 : -0.38;
    const lx = Math.sin(t) * 0.24;
    const ly = 0.47 + Math.sin(t * 2) * 0.1 + Math.abs(Math.sin(t)) * 0.06;
    const lz = Math.cos(t) * 0.06;
    const rx = lx * Math.cos(loopRot) - lz * Math.sin(loopRot);
    const rz = lx * Math.sin(loopRot) + lz * Math.cos(loopRot);
    setP(
      tpl,
      i,
      rx + (rand() - 0.5) * 0.01,
      ly + (rand() - 0.5) * 0.01,
      rz + (rand() - 0.5) * 0.01,
      k % 3 === 0 ? GOLD_STAR : GOLD_METALLIC,
      1.08,
      META_GIFT_LID
    );
  }

  while (i < PARTICLE_COUNT) {
    const ang = rand() * Math.PI * 2;
    const r = 0.58 + rand() * 0.24;
    const y = -0.42 + rand() * 1.05;
    setP(
      tpl,
      i,
      Math.cos(ang) * r,
      y,
      Math.sin(ang) * r,
      rand() > 0.35 ? GOLD_METALLIC : SNOW_RIM,
      0.84,
      META_GIFT_SPARK
    );
    i++;
  }

  return tpl;
}



/**
 * Stage 2B Phase 2 (OK Sign after 1s) -> Reindeer Antlers + Crimson Nose
 */
export function generateRudolphShape(): ShapeTemplate {
  const tpl = allocTemplate();
  const rand = createRng(304);
  let i = 0;

  const addBranch = (
    count: number,
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    rA: number,
    rB: number
  ) => {
    for (let s = -1; s <= 1; s += 2) {
      for (let k = 0; k < count && i < PARTICLE_COUNT; k++, i++) {
        const [x, y, z] = sampleSegmentTube(
          rand,
          s * ax,
          ay,
          az,
          s * bx,
          by,
          bz,
          rA,
          rB
        );
        const col = rand() > 0.35 ? GOLD_METALLIC : GOLD_STAR;
        setP(tpl, i, x, y, z, col, 1.02 + rand() * 0.16, META_ANTLER);
      }
    }
  };

  addBranch(580, 0.22, 0.5, 0.04, 0.44, 0.84, -0.02, 0.045, 0.036);
  addBranch(530, 0.44, 0.84, -0.02, 0.62, 1.2, 0.03, 0.036, 0.026);
  addBranch(420, 0.62, 1.2, 0.03, 0.68, 1.46, 0.08, 0.026, 0.015);
  addBranch(270, 0.28, 0.6, 0.02, 0.22, 0.86, 0.24, 0.028, 0.014);
  addBranch(290, 0.43, 0.84, -0.02, 0.28, 1.15, 0.14, 0.028, 0.014);
  addBranch(250, 0.55, 1.08, 0.01, 0.42, 1.38, 0.12, 0.026, 0.013);

  // Dense Deep Crimson Rudolph Nose (950)
  for (let k = 0; k < 950 && i < PARTICLE_COUNT; k++, i++) {
    const [x, y, z] = sampleSphereSurface(rand, 0, 0, 0, 0.095, 0.18);
    setP(tpl, i, x, y, z, z > 0 ? ORNAMENT_RED : CRIMSON_DEEP, 1.08, META_NOSE);
  }

  while (i < PARTICLE_COUNT) {
    const side = i % 2 === 0 ? 1 : -1;
    const x = side * (0.16 + rand() * 0.65);
    const y = 0.48 + rand() * 1.05;
    const z = (rand() - 0.5) * 0.28;
    setP(
      tpl,
      i,
      x,
      y,
      z,
      rand() > 0.4 ? GOLD_METALLIC : SNOW_RIM,
      0.85,
      META_AURA
    );
    i++;
  }

  return tpl;
}



/**
 * Stage 2C (Rock/Horns) -> Deep Crimson Santa Hat + Ice-White Beard
 */
export function generateSantaFaceShape(): ShapeTemplate {
  const tpl = allocTemplate();
  const rand = createRng(202);
  let i = 0;

  // Ice-white hat trim band (1020)
  for (let k = 0; k < 1020 && i < PARTICLE_COUNT; k++, i++) {
    const ang = (rand() - 0.5) * Math.PI * 1.25;
    const bx = Math.sin(ang) * 0.54;
    const bz = Math.cos(ang) * 0.42 - 0.14;
    const by = 0.46 + Math.cos(ang) * 0.04 + (rand() - 0.5) * 0.12;
    const [x, y, z] = sampleSphereSurface(rand, bx, by, bz, 0.052, 0.25);
    setP(tpl, i, x, y, z, rand() > 0.35 ? SNOW_ICE : SNOW_RIM, 1.02);
  }

  // Deep Crimson Santa Hat cone (1700)
  for (let k = 0; k < 1700 && i < PARTICLE_COUNT; k++, i++) {
    const t = rand();
    const radius = (1 - t * 0.92) * 0.46;
    const ang = rand() * Math.PI * 2;
    const curveX = Math.pow(t, 1.65) * 0.58;
    const curveY = 0.5 + Math.sin(t * Math.PI * 0.62) * 0.78 - Math.pow(t, 3.0) * 0.18;
    const curveZ = -0.1 + Math.sin(t * 1.4) * 0.08;
    const shell = 0.92 + 0.08 * rand();
    const x = curveX + Math.cos(ang) * radius * shell;
    const y = curveY + (rand() - 0.5) * 0.03;
    const z = curveZ + Math.sin(ang) * radius * 0.78 * shell;
    setP(tpl, i, x, y, z, z > curveZ ? CRIMSON_DEEP : CRIMSON_DARK, 0.98);
  }

  // Ice-White Pom-Pom (400)
  for (let k = 0; k < 400 && i < PARTICLE_COUNT; k++, i++) {
    const [x, y, z] = sampleSphereSurface(rand, 0.6, 0.99, -0.02, 0.115, 0.22);
    setP(tpl, i, x, y, z, z > 0 ? SNOW_ICE : SNOW_RIM, 1.05);
  }

  // Curled Mustache (680)
  for (let k = 0; k < 680 && i < PARTICLE_COUNT; k++, i++) {
    const side = k % 2 === 0 ? 1 : -1;
    const t = rand();
    const cx = side * (0.02 + t * 0.28);
    const cy = -0.17 - Math.sin(t * Math.PI * 0.82) * 0.06 + Math.pow(t, 2.4) * 0.08;
    const cz = 0.25 - t * 0.07;
    const thickness = (1 - t * 0.55) * 0.048;
    const [x, y, z] = sampleSphereSurface(rand, cx, cy, cz, thickness, 0.28);
    setP(tpl, i, x, y, z, SNOW_ICE, 0.96);
  }

  // Contoured Volumetric Beard (2220)
  for (let k = 0; k < 2220 && i < PARTICLE_COUNT; k++, i++) {
    const u = rand() * 2 - 1;
    const absU = Math.abs(u);
    const v = rand();
    const jawX = u * 0.46;
    const jawY = -0.1 - (1 - absU * absU) * 0.44;
    const jawZ = 0.18 - absU * 0.18;

    const drop = v * (0.34 - absU * 0.16);
    const x = jawX * (1 - v * 0.16) + (rand() - 0.5) * 0.055;
    const y = jawY - drop + (rand() - 0.5) * 0.045;
    const z = jawZ + v * 0.08 + (rand() - 0.5) * 0.055;

    const shade = v > 0.65 ? SNOW_RIM : SNOW_ICE;
    if (Math.abs(x) < 0.14 && y > -0.32 && y < -0.18) {
      setP(tpl, i, x * 1.9, y - 0.16, z, shade, 0.96);
    } else {
      setP(tpl, i, x, y, z, shade, 0.96);
    }
  }

  while (i < PARTICLE_COUNT) {
    const ang = rand() * Math.PI * 2;
    const r = 0.65 + rand() * 0.36;
    const y = -0.58 + rand() * 1.65;
    setP(
      tpl,
      i,
      Math.cos(ang) * r,
      y,
      Math.sin(ang) * r * 0.45,
      rand() > 0.5 ? GOLD_METALLIC : SNOW_RIM,
      0.84,
      META_AURA
    );
    i++;
  }

  return tpl;
}



/**
 * Stage 2D (Pointing Up) -> High-Contrast 3D Snowman with Scarf & Top Hat
 */
export function generateSnowmanShape(): ShapeTemplate {
  const tpl = allocTemplate();
  const rand = createRng(101);
  let i = 0;

  // Tight Bottom sphere (1850) - cool-blue/silver rim shading for bright backgrounds
  for (let k = 0; k < 1850 && i < PARTICLE_COUNT; k++, i++) {
    const [x, y, z] = sampleSphereSurface(rand, 0, -0.44, 0, 0.38, 0.035);
    const col =
      z > 0.08 && y > -0.56
        ? ICE_WHITE
        : z > -0.08
          ? SNOW_ICE
          : Math.abs(x) > 0.25
            ? SNOW_RIM
            : SNOW_SHADOW;
    setP(tpl, i, x, y, z, col, 0.98);
  }

  // Tight Middle torso sphere (1350)
  for (let k = 0; k < 1350 && i < PARTICLE_COUNT; k++, i++) {
    const [x, y, z] = sampleSphereSurface(rand, 0, 0.05, 0, 0.28, 0.035);
    const col =
      z > 0.06 && y > -0.05
        ? ICE_WHITE
        : z > -0.06
          ? SNOW_ICE
          : Math.abs(x) > 0.18
            ? SNOW_RIM
            : SNOW_SHADOW;
    setP(tpl, i, x, y, z, col, 0.97);
  }

  // Tight Head sphere (1000)
  for (let k = 0; k < 1000 && i < PARTICLE_COUNT; k++, i++) {
    const [x, y, z] = sampleSphereSurface(rand, 0, 0.45, 0, 0.20, 0.035);
    const col = z > 0.04 ? ICE_WHITE : z > -0.05 ? SNOW_ICE : SNOW_RIM;
    setP(tpl, i, x, y, z, col, 0.96);
  }

  // Deep Crimson & Metallic Gold Scarf (660)
  for (let k = 0; k < 430 && i < PARTICLE_COUNT; k++, i++) {
    const ang = rand() * Math.PI * 2;
    const r = 0.21 + (rand() - 0.5) * 0.022;
    const y = 0.27 + (rand() - 0.5) * 0.045;
    setP(
      tpl,
      i,
      Math.cos(ang) * r,
      y,
      Math.sin(ang) * r,
      k % 6 === 0 ? GOLD_METALLIC : CRIMSON_DEEP,
      1.05
    );
  }
  for (let k = 0; k < 230 && i < PARTICLE_COUNT; k++, i++) {
    const t = rand();
    const side = k % 2 === 0 ? 1 : -0.55;
    const x = 0.11 * side + (rand() - 0.5) * 0.04 + t * 0.04 * side;
    const y = 0.25 - t * 0.26;
    const z = 0.21 + t * 0.04 + (rand() - 0.5) * 0.02;
    setP(tpl, i, x, y, z, t > 0.86 || k % 5 === 0 ? GOLD_METALLIC : CRIMSON_DEEP, 1.02);
  }

  // Crisp Top Hat (720)
  for (let k = 0; k < 300 && i < PARTICLE_COUNT; k++, i++) {
    const ang = rand() * Math.PI * 2;
    const r = 0.08 + Math.sqrt(rand()) * 0.21;
    setP(
      tpl,
      i,
      Math.cos(ang) * r,
      0.62 + (rand() - 0.5) * 0.015,
      Math.sin(ang) * r,
      HAT_DARK,
      1.02
    );
  }
  for (let k = 0; k < 420 && i < PARTICLE_COUNT; k++, i++) {
    const ang = rand() * Math.PI * 2;
    const h = rand();
    const r = 0.145 + (rand() - 0.5) * 0.01;
    const y = 0.63 + h * 0.27;
    const isBand = h < 0.22;
    setP(
      tpl,
      i,
      Math.cos(ang) * r,
      y,
      Math.sin(ang) * r,
      isBand ? CRIMSON_DEEP : HAT_DARK,
      1.02
    );
  }

  // Carrot Nose (130)
  for (let k = 0; k < 130 && i < PARTICLE_COUNT; k++, i++) {
    const t = rand();
    const rad = (1 - t) * 0.032;
    const ang = rand() * Math.PI * 2;
    setP(
      tpl,
      i,
      Math.cos(ang) * rad,
      0.45 + Math.sin(ang) * rad,
      0.19 + t * 0.16,
      CARROT,
      1.04
    );
  }

  // Coal Eyes, Smile & Buttons (210)
  for (let k = 0; k < 60 && i < PARTICLE_COUNT; k++, i++) {
    const eyeX = k < 30 ? -0.07 : 0.07;
    const [x, y, z] = sampleSphereSurface(rand, eyeX, 0.50, 0.185, 0.022, 0.25);
    setP(tpl, i, x, y, z, COAL, 1.12);
  }
  for (let m = 0; m < 5; m++) {
    const mx = (m - 2) * 0.032;
    const my = 0.39 + Math.abs(m - 2) * 0.008;
    for (let k = 0; k < 12 && i < PARTICLE_COUNT; k++, i++) {
      const [x, y, z] = sampleSphereSurface(rand, mx, my, 0.192, 0.011, 0.25);
      setP(tpl, i, x, y, z, COAL, 1.0);
    }
  }
  for (let b = 0; b < 3; b++) {
    const by = 0.14 - b * 0.095;
    const bz = Math.sqrt(Math.max(0, 0.28 * 0.28 - (by - 0.05) * (by - 0.05)));
    for (let k = 0; k < 30 && i < PARTICLE_COUNT; k++, i++) {
      const [x, y, z] = sampleSphereSurface(rand, 0, by, bz, 0.024, 0.25);
      setP(tpl, i, x, y, z, COAL, 1.12);
    }
  }

  // Cool ice-blue aura snow (remaining)
  while (i < PARTICLE_COUNT) {
    const ang = rand() * Math.PI * 2;
    const r = 0.48 + rand() * 0.28;
    const y = -0.65 + rand() * 1.55;
    setP(
      tpl,
      i,
      Math.cos(ang) * r,
      y,
      Math.sin(ang) * r,
      rand() > 0.45 ? SNOW_RIM : SNOW_ICE,
      0.84,
      META_AURA
    );
    i++;
  }

  return tpl;
}

/**
 * Stage 2E (Victory / Peace Sign) -> 3D Particle Reindeer pulling Santa Sleigh + Stardust Trail
 */
export function generateSleighShape(): ShapeTemplate {
  const tpl = allocTemplate();
  const rand = createRng(404);
  let i = 0;

  // Curved Metallic Gold Sleigh Runners (640)
  for (let k = 0; k < 640 && i < PARTICLE_COUNT; k++, i++) {
    const z = k % 2 === 0 ? 0.16 : -0.16;
    const t = rand();
    let x = -0.84 + t * 0.78;
    let y = -0.24;
    if (t > 0.78) {
      const ct = (t - 0.78) / 0.22;
      x = -0.22 + Math.sin(ct * Math.PI * 0.75) * 0.16;
      y = -0.24 + (1 - Math.cos(ct * Math.PI * 0.75)) * 0.2;
    }
    setP(
      tpl,
      i,
      x + (rand() - 0.5) * 0.014,
      y + (rand() - 0.5) * 0.014,
      z + (rand() - 0.5) * 0.014,
      GOLD_METALLIC,
      1.02,
      META_SLEIGH
    );
  }

  // Deep Crimson & Gold-Trim Sleigh Body (980)
  for (let k = 0; k < 980 && i < PARTICLE_COUNT; k++, i++) {
    const t = rand();
    const x = -0.8 + t * 0.64;
    const backSlope = t < 0.28 ? (0.28 - t) * 0.85 : 0;
    const side = rand() > 0.35 ? (rand() > 0.5 ? 1 : -1) : rand() * 2 - 1;
    const z = side * (0.17 + (rand() - 0.5) * 0.02);
    const y = -0.16 + rand() * (0.22 + backSlope);
    const isTrim = y > 0.04 + backSlope * 0.85 || k % 7 === 0;
    setP(
      tpl,
      i,
      x,
      y,
      z,
      isTrim ? GOLD_METALLIC : z > 0 ? CRIMSON_DEEP : CRIMSON_DARK,
      0.98,
      META_SLEIGH
    );
  }

  // Santa seated inside + Emerald/Gold Gift Sack (580)
  for (let k = 0; k < 380 && i < PARTICLE_COUNT; k++, i++) {
    const part = rand();
    let p: [number, number, number];
    let col: RGB = CRIMSON_DEEP;
    if (part < 0.5) {
      p = sampleSphereSurface(rand, -0.45, 0.08, 0, 0.13, 0.25);
      col = CRIMSON_DEEP;
    } else if (part < 0.78) {
      p = sampleSphereSurface(rand, -0.44, 0.24, 0, 0.075, 0.25);
      col = SNOW_ICE;
    } else {
      p = sampleSegmentTube(rand, -0.44, 0.29, 0, -0.53, 0.39, 0, 0.065, 0.015);
      col = rand() > 0.25 ? CRIMSON_DEEP : SNOW_ICE;
    }
    setP(tpl, i, p[0], p[1], p[2], col, 1.0, META_SLEIGH);
  }
  for (let k = 0; k < 200 && i < PARTICLE_COUNT; k++, i++) {
    const [x, y, z] = sampleSphereSurface(rand, -0.64, 0.07, 0, 0.13, 0.25);
    setP(
      tpl,
      i,
      x,
      y,
      z,
      rand() > 0.4 ? EMERALD : GOLD_METALLIC,
      0.98,
      META_SLEIGH
    );
  }

  // Golden Reins connecting sleigh to reindeer (240)
  for (let k = 0; k < 240 && i < PARTICLE_COUNT; k++, i++) {
    const z = k % 2 === 0 ? 0.08 : -0.08;
    const t = rand();
    const x = -0.22 + t * 0.78;
    const sag = Math.sin(t * Math.PI) * -0.06;
    const y = 0.06 + t * 0.1 + sag;
    setP(tpl, i, x, y, z, GOLD_METALLIC, 0.92, META_REINS);
  }

  // Detailed Articulated Reindeer (1610)
  const addReindeerPart = (
    count: number,
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    rA: number,
    rB: number,
    col: RGB,
    meta: number
  ) => {
    for (let k = 0; k < count && i < PARTICLE_COUNT; k++, i++) {
      const [x, y, z] = sampleSegmentTube(rand, ax, ay, az, bx, by, bz, rA, rB);
      setP(tpl, i, x, y, z, col, 0.98, meta);
    }
  };
  // Torso + fluffy tail
  addReindeerPart(410, 0.36, 0.04, 0, 0.68, 0.1, 0, 0.095, 0.085, TRUNK_BROWN, META_REINDEER_BODY);
  addReindeerPart(40, 0.34, 0.06, 0, 0.27, 0.12, 0, 0.032, 0.015, SNOW_ICE, META_REINDEER_BODY);
  // Neck, head, antlers, & glowing nose
  addReindeerPart(210, 0.64, 0.11, 0, 0.77, 0.25, 0, 0.065, 0.048, TRUNK_BROWN, META_REINDEER_HEAD);
  addReindeerPart(200, 0.76, 0.25, 0, 0.9, 0.23, 0, 0.055, 0.032, GOLD_STAR, META_REINDEER_HEAD);
  addReindeerPart(100, 0.77, 0.29, 0.03, 0.72, 0.46, 0.09, 0.022, 0.012, GOLD_METALLIC, META_REINDEER_HEAD);
  addReindeerPart(100, 0.77, 0.29, -0.03, 0.72, 0.46, -0.09, 0.022, 0.012, GOLD_METALLIC, META_REINDEER_HEAD);
  // 4 Articulated Legs hanging from shoulder (0.64, 0.06) & hip (0.39, 0.01) pivots
  addReindeerPart(110, 0.64, 0.06, 0.055, 0.64, -0.17, 0.06, 0.026, 0.015, TRUNK_BROWN, META_LEG_FL);
  addReindeerPart(110, 0.64, 0.06, -0.055, 0.64, -0.17, -0.06, 0.026, 0.015, TRUNK_BROWN, META_LEG_FR);
  addReindeerPart(110, 0.39, 0.01, 0.055, 0.38, -0.20, 0.06, 0.027, 0.015, TRUNK_BROWN, META_LEG_BL);
  addReindeerPart(110, 0.39, 0.01, -0.055, 0.38, -0.20, -0.06, 0.027, 0.015, TRUNK_BROWN, META_LEG_BR);

  // Glowing Crimson Rudolph Nose on Reindeer
  for (let k = 0; k < 110 && i < PARTICLE_COUNT; k++, i++) {
    const [x, y, z] = sampleSphereSurface(rand, 0.92, 0.23, 0, 0.04, 0.25);
    setP(tpl, i, x, y, z, ORNAMENT_RED, 1.15, META_REINDEER_HEAD);
  }

  // Remaining ~2450 particles: shimmering golden stardust trail
  while (i < PARTICLE_COUNT) {
    const t = rand();
    const col =
      t < 0.5 ? GOLD_METALLIC : t < 0.75 ? GOLD_STAR : t < 0.9 ? SNOW_ICE : ORNAMENT_RED;
    setP(
      tpl,
      i,
      -0.85 - rand() * 1.4,
      (rand() - 0.5) * 0.24,
      (rand() - 0.5) * 0.24,
      col,
      0.86 + rand() * 0.24,
      META_TRAIL
    );
    i++;
  }

  return tpl;
}

const LOVE_PINK: RGB = [1.0, 0.32, 0.54]; // #FF528A
const LOVE_ROSE: RGB = [1.0, 0.62, 0.76]; // #FF9EC2
const LOVE_PEARL: RGB = [1.0, 0.94, 0.97]; // #FFF0F7

/**
 * Hidden Easter Egg: "ANH YÊU EM" 3D particle banner + floating mini hearts
 * tracked gently above the recognized face's head.
 */
export function generateLoveTextShape(): ShapeTemplate {
  const tpl = allocTemplate();
  const rand = createRng(5201314);
  let i = 0;

  const glyphs: Array<{ x: number; y: number }> = [];

  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    const w = 720;
    const h = 190;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 84px "Arial Black", "Segoe UI", system-ui, sans-serif';
      ctx.fillText('ANH YÊU EM', w * 0.5, h * 0.52);

      const data = ctx.getImageData(0, 0, w, h).data;
      for (let py = 0; py < h; py += 2) {
        for (let px = 0; px < w; px += 2) {
          const alpha = data[(py * w + px) * 4 + 3];
          if (alpha > 110) {
            glyphs.push({
              x: ((px - w * 0.5) / h) * 0.68,
              y: -((py - h * 0.5) / h) * 0.68,
            });
          }
        }
      }
    }
  }

  // 1. Crisp Glowing "ANH YÊU EM" Letters (~5,100 particles)
  const textTarget = Math.min(5100, PARTICLE_COUNT - 800);
  if (glyphs.length > 0) {
    for (let k = 0; k < textTarget && i < PARTICLE_COUNT; k++, i++) {
      const pt = glyphs[Math.floor(rand() * glyphs.length)];
      const jx = (rand() - 0.5) * 0.008;
      const jy = (rand() - 0.5) * 0.008;
      const jz = (rand() - 0.5) * 0.065;
      const tGrad = (pt.x + 1.25) / 2.5;
      const cMix = rand();
      let col: RGB;
      if (cMix < 0.22) {
        col = LOVE_PEARL;
      } else if (cMix < 0.42) {
        col = GOLD_METALLIC;
      } else if (tGrad > 0.35 && tGrad < 0.68) {
        col = LOVE_PINK;
      } else {
        col = rand() > 0.45 ? LOVE_ROSE : ORNAMENT_RED;
      }
      setP(
        tpl,
        i,
        pt.x + jx,
        pt.y + jy,
        jz,
        col,
        0.92 + rand() * 0.24,
        META_NORMAL
      );
    }
  }

  // 2. Two Flanking Glowing 3D Particle Hearts (~650 particles)
  const heartCenters = [-1.42, 1.42];
  for (const hcx of heartCenters) {
    for (let k = 0; k < 325 && i < PARTICLE_COUNT; k++, i++) {
      const a = rand() * Math.PI * 2;
      const fill = 0.72 + rand() * 0.28;
      const hx = 16 * Math.pow(Math.sin(a), 3);
      const hy =
        13 * Math.cos(a) -
        5 * Math.cos(2 * a) -
        2 * Math.cos(3 * a) -
        Math.cos(4 * a);
      const x = hcx + (hx / 18) * 0.14 * fill;
      const y = (hy / 18) * 0.14 * fill + 0.01;
      const z = (rand() - 0.5) * 0.08;
      setP(
        tpl,
        i,
        x,
        y,
        z,
        rand() > 0.25 ? LOVE_PINK : GOLD_METALLIC,
        1.0 + rand() * 0.22,
        META_AURA
      );
    }
  }

  // 3. Remaining particles: Floating Golden & Rose Halo Stardust around banner
  while (i < PARTICLE_COUNT) {
    const t = rand();
    const col = t < 0.45 ? GOLD_METALLIC : t < 0.8 ? LOVE_ROSE : LOVE_PEARL;
    setP(
      tpl,
      i,
      (rand() - 0.5) * 3.1,
      (rand() - 0.5) * 0.62,
      (rand() - 0.5) * 0.28,
      col,
      0.82 + rand() * 0.26,
      META_AURA
    );
    i++;
  }

  return tpl;
}
