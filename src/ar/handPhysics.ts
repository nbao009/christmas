import type { Landmark3D } from './types';

const MAX_HANDS = 2;
const KEYPOINTS_PER_HAND = 21;

export class HandSwipeField {
  private readonly pos = new Float32Array(MAX_HANDS * KEYPOINTS_PER_HAND * 3);
  private readonly prevPos = new Float32Array(MAX_HANDS * KEYPOINTS_PER_HAND * 3);
  private readonly vel = new Float32Array(MAX_HANDS * KEYPOINTS_PER_HAND * 3);

  private readonly active = new Uint8Array(MAX_HANDS);
  private readonly lastSeenMs = new Float64Array(MAX_HANDS);
  private readonly minX = new Float32Array(MAX_HANDS);
  private readonly maxX = new Float32Array(MAX_HANDS);
  private readonly minY = new Float32Array(MAX_HANDS);
  private readonly maxY = new Float32Array(MAX_HANDS);

  private readonly tmpWorld = { x: 0, y: 0, z: 0 };

  update(
    hands: Landmark3D[][] | undefined,
    dt: number,
    nowMs: number,
    landmarkToWorld: (lm: Landmark3D, out: { x: number; y: number; z: number }) => void
  ): void {
    const velLerp = 1 - Math.exp(-16 * Math.min(dt, 0.05));
    const safeDt = Math.max(0.008, Math.min(dt, 0.05));
    const maxSpd = 7.5;

    for (let h = 0; h < MAX_HANDS; h++) {
      const hand = hands?.[h];
      if (!hand || hand.length < KEYPOINTS_PER_HAND) {
        this.active[h] = 0;
        continue;
      }

      const wasRecent = nowMs - this.lastSeenMs[h] < 180;
      this.active[h] = 1;
      this.lastSeenMs[h] = nowMs;

      let loX = Infinity;
      let hiX = -Infinity;
      let loY = Infinity;
      let hiY = -Infinity;

      const base = h * KEYPOINTS_PER_HAND;
      for (let k = 0; k < KEYPOINTS_PER_HAND; k++) {
        landmarkToWorld(hand[k], this.tmpWorld);
        const idx3 = (base + k) * 3;
        const wx = this.tmpWorld.x;
        const wy = this.tmpWorld.y;
        const wz = this.tmpWorld.z;

        if (wx < loX) loX = wx;
        if (wx > hiX) hiX = wx;
        if (wy < loY) loY = wy;
        if (wy > hiY) hiY = wy;

        if (wasRecent) {
          const rawVx = Math.max(
            -maxSpd,
            Math.min(maxSpd, (wx - this.prevPos[idx3]) / safeDt)
          );
          const rawVy = Math.max(
            -maxSpd,
            Math.min(maxSpd, (wy - this.prevPos[idx3 + 1]) / safeDt)
          );
          const rawVz = Math.max(
            -maxSpd,
            Math.min(maxSpd, (wz - this.prevPos[idx3 + 2]) / safeDt)
          );

          this.vel[idx3] += (rawVx - this.vel[idx3]) * velLerp;
          this.vel[idx3 + 1] += (rawVy - this.vel[idx3 + 1]) * velLerp;
          this.vel[idx3 + 2] += (rawVz - this.vel[idx3 + 2]) * velLerp;
        } else {
          this.vel[idx3] = 0;
          this.vel[idx3 + 1] = 0;
          this.vel[idx3 + 2] = 0;
        }

        this.pos[idx3] = wx;
        this.pos[idx3 + 1] = wy;
        this.pos[idx3 + 2] = wz;
        this.prevPos[idx3] = wx;
        this.prevPos[idx3 + 1] = wy;
        this.prevPos[idx3 + 2] = wz;
      }

      this.minX[h] = loX;
      this.maxX[h] = hiX;
      this.minY[h] = loY;
      this.maxY[h] = hiY;
    }
  }

  applyRepulsion(
    positions: Float32Array,
    velocities: Float32Array,
    particleCount: number,
    radius: number,
    dt: number
  ): void {
    const rSq = radius * radius;
    const impulseScale = Math.min(1, dt * 14);

    for (let h = 0; h < MAX_HANDS; h++) {
      if (!this.active[h]) continue;

      const x0 = this.minX[h] - radius;
      const x1 = this.maxX[h] + radius;
      const y0 = this.minY[h] - radius;
      const y1 = this.maxY[h] + radius;
      const base = h * KEYPOINTS_PER_HAND;

      for (let i = 0; i < particleCount; i++) {
        const i3 = i * 3;
        const px = positions[i3];
        const py = positions[i3 + 1];

        if (px < x0 || px > x1 || py < y0 || py > y1) continue;

        let bestDistSq = rSq;
        let bestIdx3 = -1;

        for (let k = 0; k < KEYPOINTS_PER_HAND; k++) {
          const k3 = (base + k) * 3;
          const dx = px - this.pos[k3];
          const dy = py - this.pos[k3 + 1];
          const dSq = dx * dx + dy * dy;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestIdx3 = k3;
          }
        }

        if (bestIdx3 < 0) continue;

        const dist = Math.sqrt(bestDistSq);
        const falloff = 1 - dist / radius;
        const strength = falloff * falloff;

        const kx = this.pos[bestIdx3];
        const ky = this.pos[bestIdx3 + 1];
        const kvx = this.vel[bestIdx3];
        const kvy = this.vel[bestIdx3 + 1];
        const kvz = this.vel[bestIdx3 + 2];

        const handSpd = Math.hypot(kvx, kvy);
        const invDist = dist > 1e-4 ? 1 / dist : 0;
        const nx = dist > 1e-4 ? (px - kx) * invDist : Math.cos(i * 1.7);
        const ny = dist > 1e-4 ? (py - ky) * invDist : Math.sin(i * 1.7);

        const radialPush = (1.5 + handSpd * 0.45) * strength * impulseScale;
        const swirl = (0.55 + handSpd * 0.25) * strength * impulseScale;
        const swirlDir = (i & 1) === 0 ? 1 : -1;

        velocities[i3] +=
          nx * radialPush +
          -ny * swirl * swirlDir +
          kvx * 0.55 * strength * impulseScale;
        velocities[i3 + 1] +=
          ny * radialPush +
          nx * swirl * swirlDir +
          kvy * 0.55 * strength * impulseScale;
        velocities[i3 + 2] +=
          ((i % 5) - 2) * 0.12 * strength * impulseScale +
          kvz * 0.35 * strength * impulseScale;
      }
    }
  }

  collectScreenKeypoints(
    worldW: number,
    worldH: number,
    viewW: number,
    viewH: number,
    outSx: Float32Array,
    outSy: Float32Array,
    outVx: Float32Array,
    outVy: Float32Array
  ): number {
    let count = 0;
    const scaleX = viewW / worldW;
    const scaleY = viewH / worldH;

    for (let h = 0; h < MAX_HANDS; h++) {
      if (!this.active[h]) continue;
      const base = h * KEYPOINTS_PER_HAND;
      for (let k = 0; k < KEYPOINTS_PER_HAND; k++) {
        const idx3 = (base + k) * 3;
        outSx[count] = (this.pos[idx3] / worldW + 0.5) * viewW;
        outSy[count] = (0.5 - this.pos[idx3 + 1] / worldH) * viewH;
        outVx[count] = this.vel[idx3] * scaleX;
        outVy[count] = -this.vel[idx3 + 1] * scaleY;
        count++;
      }
    }
    return count;
  }

  clear(): void {
    this.active.fill(0);
    this.lastSeenMs.fill(0);
  }
}
