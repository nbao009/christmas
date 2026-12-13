import * as THREE from 'three';

const PLUSH_SNOW_COUNT = 280;
const MAX_PUFFS = 220;

const SNOW_VERTEX = `
  attribute float aSize;
  attribute float aAlpha;
  varying float vAlpha;

  void main() {
    vAlpha = aAlpha;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize;
  }
`;

const SNOW_FRAGMENT = `
  precision highp float;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv) * 2.0;
    if (d > 1.0) discard;

    // Plush soft-blurred radial falloff for 7px-14px flakes
    float soft = exp(-d * d * 2.15) * smoothstep(1.0, 0.06, d);
    gl_FragColor = vec4(0.95, 0.985, 1.0, soft * vAlpha);
  }
`;

interface SnowPuff {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  maxLife: number;
}

interface Cottage3DDef {
  xNorm: number;
  scaleMult: number;
  facing: 1 | -1; // 1 = angled right, -1 = angled left
  frontCol: string;
  sideCol: string;
  roofLit: string;
  roofShade: string;
  treeOffsetNorm: number;
}

interface StackedBoxDef {
  dx: number;
  dy: number;
  w: number;
  h: number;
  skew: number;
  frontCol: string;
  sideCol: string;
  topCol: string;
  ribbonCol: string;
}

const COTTAGES_3D: readonly Cottage3DDef[] = [
  {
    xNorm: 0.088,
    scaleMult: 1.05,
    facing: 1,
    frontCol: '#8b4c2f',
    sideCol: '#592e1b',
    roofLit: '#b91c1c',
    roofShade: '#7f1d1d',
    treeOffsetNorm: -0.048,
  },
  {
    xNorm: 0.175,
    scaleMult: 0.82,
    facing: 1,
    frontCol: '#9a6b48',
    sideCol: '#69452b',
    roofLit: '#047857',
    roofShade: '#064e3b',
    treeOffsetNorm: 0.036,
  },
  {
    xNorm: 0.905,
    scaleMult: 1.02,
    facing: -1,
    frontCol: '#8b4c2f',
    sideCol: '#592e1b',
    roofLit: '#b91c1c',
    roofShade: '#7f1d1d',
    treeOffsetNorm: 0.048,
  },
];

// Stacked 3D gift piles positioned at outer-left, inner-left, inner-right, outer-right
const GIFT_PILES: ReadonlyArray<{ xNorm: number; boxes: readonly StackedBoxDef[] }> = [
  {
    xNorm: 0.024,
    boxes: [
      {
        dx: 0,
        dy: 0,
        w: 18,
        h: 15,
        skew: 0.35,
        frontCol: '#dc2626',
        sideCol: '#991b1b',
        topCol: '#ef4444',
        ribbonCol: '#fbbf24',
      },
      {
        dx: 1,
        dy: 16,
        w: 12,
        h: 10,
        skew: -0.25,
        frontCol: '#059669',
        sideCol: '#065f46',
        topCol: '#10b981',
        ribbonCol: '#fef08a',
      },
    ],
  },
  {
    xNorm: 0.255,
    boxes: [
      {
        dx: -4,
        dy: 0,
        w: 25,
        h: 19,
        skew: 0.3,
        frontCol: '#059669',
        sideCol: '#065f46',
        topCol: '#10b981',
        ribbonCol: '#fbbf24',
      },
      {
        dx: 14,
        dy: 0,
        w: 16,
        h: 14,
        skew: -0.3,
        frontCol: '#2563eb',
        sideCol: '#1e40af',
        topCol: '#3b82f6',
        ribbonCol: '#fbbf24',
      },
      {
        dx: -1,
        dy: 20,
        w: 17,
        h: 13,
        skew: -0.22,
        frontCol: '#dc2626',
        sideCol: '#991b1b',
        topCol: '#ef4444',
        ribbonCol: '#fef08a',
      },
      {
        dx: 1,
        dy: 34,
        w: 11,
        h: 9,
        skew: 0.35,
        frontCol: '#d97706',
        sideCol: '#92400e',
        topCol: '#f59e0b',
        ribbonCol: '#dc2626',
      },
    ],
  },
  {
    xNorm: 0.775,
    boxes: [
      {
        dx: 3,
        dy: 0,
        w: 25,
        h: 19,
        skew: -0.3,
        frontCol: '#dc2626',
        sideCol: '#991b1b',
        topCol: '#ef4444',
        ribbonCol: '#fbbf24',
      },
      {
        dx: -15,
        dy: 0,
        w: 16,
        h: 14,
        skew: 0.32,
        frontCol: '#059669',
        sideCol: '#065f46',
        topCol: '#10b981',
        ribbonCol: '#fbbf24',
      },
      {
        dx: 1,
        dy: 20,
        w: 17,
        h: 13,
        skew: 0.22,
        frontCol: '#2563eb',
        sideCol: '#1e40af',
        topCol: '#3b82f6',
        ribbonCol: '#fef08a',
      },
      {
        dx: 0,
        dy: 34,
        w: 11,
        h: 9,
        skew: -0.35,
        frontCol: '#059669',
        sideCol: '#065f46',
        topCol: '#10b981',
        ribbonCol: '#fbbf24',
      },
    ],
  },
  {
    xNorm: 0.972,
    boxes: [
      {
        dx: 0,
        dy: 0,
        w: 18,
        h: 15,
        skew: -0.35,
        frontCol: '#059669',
        sideCol: '#065f46',
        topCol: '#10b981',
        ribbonCol: '#fbbf24',
      },
      {
        dx: -1,
        dy: 16,
        w: 12,
        h: 10,
        skew: 0.25,
        frontCol: '#dc2626',
        sideCol: '#991b1b',
        topCol: '#ef4444',
        ribbonCol: '#fef08a',
      },
    ],
  },
];

export class SnowAccumulationPass {
  private readonly snowScene: THREE.Scene;
  private readonly snowCam: THREE.OrthographicCamera;
  private readonly snowGeo: THREE.BufferGeometry;
  private readonly snowMat: THREE.ShaderMaterial;
  private readonly snowPoints: THREE.Points;

  private readonly stripScene: THREE.Scene;
  private readonly stripCam: THREE.OrthographicCamera;
  private readonly stripMat: THREE.MeshBasicMaterial;
  private readonly stripMesh: THREE.Mesh;
  private readonly stripCanvas: HTMLCanvasElement;
  private stripTex: THREE.CanvasTexture;

  private readonly flakePos = new Float32Array(PLUSH_SNOW_COUNT * 3);
  private readonly flakeBaseSizes = new Float32Array(PLUSH_SNOW_COUNT);
  private readonly flakeSizes = new Float32Array(PLUSH_SNOW_COUNT);
  private readonly flakeAlphas = new Float32Array(PLUSH_SNOW_COUNT);
  private readonly flakeSpeeds = new Float32Array(PLUSH_SNOW_COUNT);
  private readonly flakePhases = new Float32Array(PLUSH_SNOW_COUNT);
  private readonly flakeSways = new Float32Array(PLUSH_SNOW_COUNT);

  private readonly posAttr: THREE.BufferAttribute;
  private readonly sizeAttr: THREE.BufferAttribute;

  private snowHeights: Float32Array;
  private snowHeightsNext: Float32Array;
  private roofSnow = 0.14;

  private readonly puffs: SnowPuff[] = Array.from({ length: MAX_PUFFS }, () => ({
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    r: 3.5,
    life: 0,
    maxLife: 1,
  }));
  private puffCursor = 0;

  private canvasW: number;
  private canvasH: number;
  private dpr: number;
  private stripH = 215;
  private lastSwipeEmitMs = 0;

  constructor(canvasW: number, canvasH: number, dpr: number) {
    this.canvasW = Math.max(2, Math.round(Number.isFinite(canvasW) ? canvasW : 1280));
    this.canvasH = Math.max(2, Math.round(Number.isFinite(canvasH) ? canvasH : 720));
    this.dpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;

    this.snowScene = new THREE.Scene();
    // Top-down physical pixel coordinates: y=0 at top, y=canvasH at bottom
    this.snowCam = new THREE.OrthographicCamera(0, this.canvasW, 0, this.canvasH, -1, 1);

    for (let i = 0; i < PLUSH_SNOW_COUNT; i++) {
      this.flakePos[i * 3] = Math.random() * this.canvasW;
      this.flakePos[i * 3 + 1] = Math.random() * this.canvasH;
      this.flakePos[i * 3 + 2] = 0;

      // Depth-varied 7px - 14px base flakes scaled by dpr (physical pixels)
      const depth = Math.random();
      const baseSz = 7.0 + depth * 7.0;
      this.flakeBaseSizes[i] = baseSz;
      this.flakeSizes[i] = baseSz * this.dpr;
      this.flakeAlphas[i] = 0.46 + depth * 0.42;
      this.flakeSpeeds[i] = 48 + depth * 58;
      this.flakePhases[i] = Math.random() * Math.PI * 2;
      this.flakeSways[i] = 16 + Math.random() * 22;
    }

    this.snowGeo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.flakePos, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.sizeAttr = new THREE.BufferAttribute(this.flakeSizes, 1);
    this.sizeAttr.setUsage(THREE.DynamicDrawUsage);
    this.snowGeo.setAttribute('position', this.posAttr);
    this.snowGeo.setAttribute('aSize', this.sizeAttr);
    this.snowGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.flakeAlphas, 1));

    this.snowMat = new THREE.ShaderMaterial({
      vertexShader: SNOW_VERTEX,
      fragmentShader: SNOW_FRAGMENT,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.snowPoints = new THREE.Points(this.snowGeo, this.snowMat);
    this.snowPoints.frustumCulled = false;
    this.snowScene.add(this.snowPoints);

    this.stripCanvas = document.createElement('canvas');
    this.stripH = this.computeStripHeight(this.canvasH, this.dpr);
    this.stripCanvas.width = this.canvasW;
    this.stripCanvas.height = this.stripH;

    this.stripTex = this.createStripTexture();
    this.stripScene = new THREE.Scene();
    this.stripCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.stripMat = new THREE.MeshBasicMaterial({
      map: this.stripTex,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.stripMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 1), this.stripMat);
    this.stripMesh.frustumCulled = false;
    this.stripScene.add(this.stripMesh);

    this.snowHeights = new Float32Array(this.canvasW);
    this.snowHeightsNext = new Float32Array(this.canvasW);
    this.seedInitialHeights(this.canvasW, this.canvasH, this.dpr);

    this.updateStripPlacement();
  }

  private createStripTexture(): THREE.CanvasTexture {
    const tex = new THREE.CanvasTexture(this.stripCanvas);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  private computeStripHeight(canvasH: number, dpr: number): number {
    const target = Math.min(Math.max(185 * dpr, canvasH * 0.28), canvasH * 0.34);
    return Math.max(2, Math.round(target));
  }

  private maxHeightAtNorm(t: number, canvasH = this.canvasH): number {
    // Proportional maximum cap: ~9.5% of canvas.height at center, ~12% at outer corners
    const centerDist = Math.abs(t - 0.5) * 2;
    return canvasH * (0.095 + centerDist * centerDist * 0.025);
  }

  private seedInitialHeights(canvasW: number, canvasH: number, dpr: number): void {
    const denom = Math.max(1, canvasW - 1);
    for (let c = 0; c < canvasW; c++) {
      const t = c / denom;
      const cap = this.maxHeightAtNorm(t, canvasH);
      const val = (Math.sin(t * Math.PI * 3) * 3.0 + 12.0) * dpr;
      this.snowHeights[c] = Math.max(4 * dpr, Math.min(cap, val));
    }
  }

  private updateStripPlacement(): void {
    const ratio = this.stripH / Math.max(1, this.canvasH);
    this.stripMesh.scale.set(1, 2 * ratio, 1);
    this.stripMesh.position.set(0, -1 + ratio, 0);
  }

  resize(canvasW: number, canvasH: number, dpr: number): void {
    const newW = Math.max(2, Math.round(Number.isFinite(canvasW) ? canvasW : this.canvasW));
    const newH = Math.max(2, Math.round(Number.isFinite(canvasH) ? canvasH : this.canvasH));
    const newDpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;

    const prevW = this.canvasW;
    const prevH = this.canvasH;
    const newStripH = this.computeStripHeight(newH, newDpr);

    // Resize & linearly interpolate snowbank heightmap to match exact canvas.width
    if (newW !== this.snowHeights.length || newH !== prevH) {
      const oldArr = this.snowHeights;
      const oldLen = oldArr.length;
      const hScale = prevH > 0 ? newH / prevH : 1;

      if (oldLen > 0) {
        const nextArr = new Float32Array(newW);
        const oldDenom = Math.max(1, oldLen - 1);
        const newDenom = Math.max(1, newW - 1);
        for (let x = 0; x < newW; x++) {
          const t = x / newDenom;
          const srcIdx = t * oldDenom;
          const i0 = Math.min(oldLen - 1, Math.floor(srcIdx));
          const i1 = Math.min(oldLen - 1, i0 + 1);
          const f = srcIdx - i0;
          const sampled = oldArr[i0] * (1 - f) + oldArr[i1] * f;
          const scaled = (Number.isFinite(sampled) ? sampled : 12 * newDpr) * hScale;
          const cap = this.maxHeightAtNorm(t, newH);
          nextArr[x] = Math.max(4 * newDpr, Math.min(cap, scaled));
        }
        this.snowHeights = nextArr;
        this.snowHeightsNext = new Float32Array(newW);
      } else {
        this.snowHeights = new Float32Array(newW);
        this.snowHeightsNext = new Float32Array(newW);
        this.seedInitialHeights(newW, newH, newDpr);
      }
    }

    // Rescale snowflake positions proportionally & scale flake radii by dpr
    const scaleX = prevW > 0 ? newW / prevW : 1;
    const scaleY = prevH > 0 ? newH / prevH : 1;
    for (let i = 0; i < PLUSH_SNOW_COUNT; i++) {
      const i3 = i * 3;
      const nx = this.flakePos[i3] * scaleX;
      const ny = this.flakePos[i3 + 1] * scaleY;
      this.flakePos[i3] = Number.isFinite(nx)
        ? Math.max(0, Math.min(newW, nx))
        : Math.random() * newW;
      this.flakePos[i3 + 1] = Number.isFinite(ny)
        ? Math.max(-48 * newDpr, Math.min(newH, ny))
        : Math.random() * newH;
      this.flakeSizes[i] = this.flakeBaseSizes[i] * newDpr;
    }
    this.posAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;

    this.canvasW = newW;
    this.canvasH = newH;
    this.dpr = newDpr;
    this.stripH = newStripH;

    this.snowCam.right = this.canvasW;
    this.snowCam.top = 0;
    this.snowCam.bottom = this.canvasH;
    this.snowCam.updateProjectionMatrix();

    if (this.stripCanvas.width !== this.canvasW || this.stripCanvas.height !== this.stripH) {
      this.stripCanvas.width = this.canvasW;
      this.stripCanvas.height = this.stripH;
      // Recreate CanvasTexture cleanly after dimension change so WebGL reallocates full resolution
      this.stripTex.dispose();
      this.stripTex = this.createStripTexture();
      this.stripMat.map = this.stripTex;
      this.stripMat.needsUpdate = true;
    }

    this.updateStripPlacement();
  }

  private getHeightAtPx(xPx: number): number {
    const len = this.snowHeights.length;
    if (len === 0) return 0;
    const clampedX = Math.max(0, Math.min(len - 1, Number.isFinite(xPx) ? xPx : 0));
    const i0 = Math.floor(clampedX);
    const i1 = Math.min(len - 1, i0 + 1);
    const f = clampedX - i0;
    return this.snowHeights[i0] * (1 - f) + this.snowHeights[i1] * f;
  }

  private depositSnowAtPx(xPx: number, amountPx: number): void {
    const len = this.snowHeights.length;
    if (len === 0) return;
    const centerCol = Math.max(0, Math.min(len - 1, Math.round(xPx)));
    const spread = Math.max(3, Math.round(4 * this.dpr));
    const sigmaSq = Math.max(1, spread * spread * 0.45);
    const denom = Math.max(1, len - 1);
    for (let d = -spread; d <= spread; d++) {
      const col = centerCol + d;
      if (col < 0 || col >= len) continue;
      const w = Math.exp(-(d * d) / sigmaSq);
      const cap = this.maxHeightAtNorm(col / denom);
      this.snowHeights[col] = Math.min(cap, this.snowHeights[col] + amountPx * w);
    }
  }

  private spawnPuff(x: number, yFromBottom: number, vx: number, vyUp: number): void {
    const p = this.puffs[this.puffCursor];
    this.puffCursor = (this.puffCursor + 1) % MAX_PUFFS;
    p.active = true;
    p.x = x;
    p.y = yFromBottom;
    p.vx = vx;
    p.vy = vyUp;
    p.r = (3.0 + Math.random() * 4.2) * this.dpr;
    p.life = 0;
    p.maxLife = 0.6 + Math.random() * 0.5;
  }

  applyHandSnowSwipe(
    keypointsSx: Float32Array,
    keypointsSy: Float32Array,
    keypointsVx: Float32Array,
    keypointsVy: Float32Array,
    count: number,
    nowMs: number
  ): void {
    if (count <= 0) return;

    const canEmit = nowMs - this.lastSwipeEmitMs > 30;
    let emitted = false;
    const len = this.snowHeights.length;
    const minDepth = 8 * this.dpr;
    const scoopCols = Math.max(3, Math.round(4 * this.dpr));
    const speedThreshold = 100 * this.dpr;

    for (let k = 0; k < count; k++) {
      const sx = keypointsSx[k];
      const sy = keypointsSy[k];
      const vx = keypointsVx[k];
      const vy = keypointsVy[k];
      const spd = Math.hypot(vx, vy);

      const bankH = this.getHeightAtPx(sx);
      const distFromBottom = this.canvasH - sy;

      if (distFromBottom <= bankH + 38 * this.dpr && distFromBottom >= -14 * this.dpr && spd > speedThreshold) {
        const col = Math.max(0, Math.min(len - 1, Math.round(sx)));
        for (let d = -scoopCols; d <= scoopCols; d++) {
          const ci = col + d;
          if (ci >= 0 && ci < len) {
            this.snowHeights[ci] = Math.max(minDepth, this.snowHeights[ci] - 1.15 * this.dpr);
          }
        }

        if (canEmit) {
          emitted = true;
          for (let p = 0; p < 4; p++) {
            this.spawnPuff(
              sx + (Math.random() - 0.5) * 28 * this.dpr,
              Math.max(6 * this.dpr, bankH * (0.55 + Math.random() * 0.45)),
              vx * 0.38 + (Math.random() - 0.5) * 160 * this.dpr,
              (110 + Math.random() * 165) * this.dpr + Math.min(130 * this.dpr, spd * 0.18)
            );
          }
        }
      }
    }

    if (emitted) {
      this.lastSwipeEmitMs = nowMs;
    }
  }

  update(tSec: number, dt: number): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    const len = this.snowHeights.length;

    for (let i = 0; i < PLUSH_SNOW_COUNT; i++) {
      const i3 = i * 3;
      let x =
        this.flakePos[i3] +
        Math.sin(tSec * 1.15 + this.flakePhases[i]) * this.flakeSways[i] * this.dpr * safeDt;
      let y = this.flakePos[i3 + 1] + this.flakeSpeeds[i] * this.dpr * safeDt;

      if (x < 0) x += this.canvasW;
      if (x >= this.canvasW) x -= this.canvasW;

      const bankH = this.getHeightAtPx(x);
      const groundY = this.canvasH - bankH;
      if (y >= groundY) {
        this.depositSnowAtPx(x, 1.95 * this.dpr);
        this.roofSnow = Math.min(1.0, this.roofSnow + 0.0038);
        y = -Math.random() * 36 * this.dpr;
        x = Math.random() * this.canvasW;
      }

      this.flakePos[i3] = x;
      this.flakePos[i3 + 1] = y;
    }
    this.posAttr.needsUpdate = true;

    const denom = Math.max(1, len - 1);
    for (let c = 0; c < len; c++) {
      const prev = this.snowHeights[Math.max(0, c - 1)];
      const cur = this.snowHeights[c];
      const next = this.snowHeights[Math.min(len - 1, c + 1)];
      const cap = this.maxHeightAtNorm(c / denom);
      this.snowHeightsNext[c] = Math.min(cap, cur * 0.88 + (prev + next) * 0.06);
    }
    this.snowHeights.set(this.snowHeightsNext);

    for (let i = 0; i < MAX_PUFFS; i++) {
      const p = this.puffs[i];
      if (!p.active) continue;
      p.life += safeDt;
      if (p.life >= p.maxLife || p.y < 0) {
        p.active = false;
        continue;
      }
      p.vy -= 340 * this.dpr * safeDt;
      p.x += p.vx * safeDt;
      p.y += p.vy * safeDt;
    }

    this.drawBottomDiorama(tSec);
  }

  private drawBottomDiorama(tSec: number): void {
    const ctx = this.stripCanvas.getContext('2d');
    if (!ctx) return;
    const cw = this.canvasW;
    const ch = this.stripH;
    const len = this.snowHeights.length;
    if (len === 0) return;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, cw, ch);

    const scale = Math.max(0.75, Math.min(1.18, (cw / this.dpr) / 1100)) * this.dpr;
    const curveStep = Math.max(1, Math.floor(cw / 256));
    const denom = Math.max(1, len - 1);

    // A. Back snow mound ridge behind cottages/gifts (strictly bounded within max cap)
    ctx.beginPath();
    ctx.moveTo(0, ch);
    for (let c = 0; c < len; c += curveStep) {
      const t = c / denom;
      const cap = this.maxHeightAtNorm(t);
      const y = ch - Math.min(cap, this.snowHeights[c] * 1.03);
      ctx.lineTo(c, y);
    }
    ctx.lineTo(cw, ch - Math.min(this.maxHeightAtNorm(1), this.snowHeights[len - 1] * 1.03));
    ctx.lineTo(cw, ch);
    ctx.closePath();
    ctx.fillStyle = 'rgba(203, 232, 252, 0.45)';
    ctx.fill();

    // B. 3D Angled Winter Cottages & Tiny Pine Trees
    for (let idx = 0; idx < COTTAGES_3D.length; idx++) {
      const house = COTTAGES_3D[idx];
      const hx = house.xNorm * cw;
      const baseBank = this.getHeightAtPx(hx) * 0.56;
      const hy = ch - baseBank - 6 * scale;
      const hs = scale * house.scaleMult;

      // Tiny 3D layered pine tree beside cottage
      const tx = (house.xNorm + house.treeOffsetNorm) * cw;
      const treeBank = this.getHeightAtPx(tx) * 0.54;
      this.drawMiniPineTree(ctx, tx, ch - treeBank - 4 * scale, hs);

      this.drawCottage3D(ctx, hx, hy, house, hs, tSec + idx * 1.4);
    }

    // C. Clustered & Stacked 3D Gift Piles
    for (const pile of GIFT_PILES) {
      const px = pile.xNorm * cw;
      const baseBank = this.getHeightAtPx(px) * 0.52;
      const baseY = ch - baseBank - 4 * scale;
      for (const box of pile.boxes) {
        this.drawGiftBox3D(
          ctx,
          px + box.dx * scale,
          baseY - box.dy * scale,
          box,
          scale
        );
      }
    }

    // D. Rolling Foreground Accumulated Snowbank
    ctx.beginPath();
    ctx.moveTo(0, ch);
    let prevX = 0;
    let prevY = ch - this.snowHeights[0];
    ctx.lineTo(prevX, prevY);
    for (let c = curveStep; c < len; c += curveStep) {
      const y = ch - this.snowHeights[c];
      ctx.quadraticCurveTo(prevX, prevY, (prevX + c) * 0.5, (prevY + y) * 0.5);
      prevX = c;
      prevY = y;
    }
    ctx.lineTo(cw, ch - this.snowHeights[len - 1]);
    ctx.lineTo(cw, ch);
    ctx.closePath();

    const gradTopY = Math.max(0, ch - this.maxHeightAtNorm(0) * 1.05);
    const grad = ctx.createLinearGradient(0, gradTopY, 0, ch);
    grad.addColorStop(0.0, 'rgba(250, 253, 255, 0.97)');
    grad.addColorStop(0.45, 'rgba(224, 242, 254, 0.97)');
    grad.addColorStop(1.0, 'rgba(186, 230, 253, 0.99)');
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.lineWidth = 2.2 * this.dpr;
    ctx.beginPath();
    for (let c = 0; c < len; c += curveStep) {
      const y = ch - this.snowHeights[c] + this.dpr;
      if (c === 0) ctx.moveTo(c, y);
      else ctx.lineTo(c, y);
    }
    ctx.lineTo(cw, ch - this.snowHeights[len - 1] + this.dpr);
    ctx.stroke();

    // Subtle crest sparkles
    for (let s = 0; s < 22; s++) {
      const sx = ((s + 0.5) / 22) * cw;
      const col = Math.min(len - 1, Math.round(sx));
      const sy = ch - this.snowHeights[col] + (5 + (s % 4) * 5) * this.dpr;
      const tw = 0.25 + 0.65 * Math.max(0, Math.sin(tSec * 2.6 + s * 1.9));
      ctx.fillStyle = `rgba(255, 255, 255, ${tw.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, 1.6 * this.dpr, 0, Math.PI * 2);
      ctx.fill();
    }

    // E. Hand-Swipe Snow Puffs
    for (let i = 0; i < MAX_PUFFS; i++) {
      const p = this.puffs[i];
      if (!p.active) continue;
      const a = Math.max(0, 1 - p.life / p.maxLife) * 0.92;
      ctx.fillStyle = `rgba(240, 249, 255, ${a.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(p.x, ch - p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }

    this.stripTex.needsUpdate = true;
  }

  private drawMiniPineTree(
    ctx: CanvasRenderingContext2D,
    cx: number,
    baseY: number,
    scale: number
  ): void {
    // Trunk
    ctx.fillStyle = '#5c301c';
    ctx.fillRect(cx - 2.5 * scale, baseY - 8 * scale, 5 * scale, 8 * scale);

    const tiers = [
      { y0: baseY - 6 * scale, w: 22 * scale, h: 17 * scale, col: '#064e3b' },
      { y0: baseY - 16 * scale, w: 17 * scale, h: 15 * scale, col: '#065f46' },
      { y0: baseY - 25 * scale, w: 12 * scale, h: 13 * scale, col: '#047857' },
    ];
    for (const t of tiers) {
      ctx.fillStyle = t.col;
      ctx.beginPath();
      ctx.moveTo(cx - t.w * 0.5, t.y0);
      ctx.lineTo(cx, t.y0 - t.h);
      ctx.lineTo(cx + t.w * 0.5, t.y0);
      ctx.closePath();
      ctx.fill();

      // Dynamic snow dusting on branch tips
      if (this.roofSnow > 0.12) {
        const snowReach = 0.28 + this.roofSnow * 0.42;
        ctx.fillStyle = '#f0f9ff';
        ctx.beginPath();
        ctx.moveTo(cx - t.w * 0.5 * snowReach, t.y0 - t.h * (1 - snowReach));
        ctx.lineTo(cx, t.y0 - t.h);
        ctx.lineTo(cx + t.w * 0.5 * snowReach, t.y0 - t.h * (1 - snowReach));
        ctx.quadraticCurveTo(
          cx,
          t.y0 - t.h * (1 - snowReach) + 3 * scale,
          cx - t.w * 0.5 * snowReach,
          t.y0 - t.h * (1 - snowReach)
        );
        ctx.fill();
      }
    }
  }

  private drawPerspectiveQuad(
    ax: number,
    ay: number,
    bx: number,
    by: number,
    hBottom: number,
    hTop: number
  ): [number, number, number, number, number, number, number, number] {
    return [
      ax,
      ay - hBottom,
      bx,
      by - hBottom,
      bx,
      by - hTop,
      ax,
      ay - hTop,
    ];
  }

  private drawPerspectiveWindow(
    ctx: CanvasRenderingContext2D,
    wallAx: number,
    wallAy: number,
    wallBx: number,
    wallBy: number,
    u0: number,
    u1: number,
    v0: number,
    v1: number,
    wallH: number,
    scale: number
  ): void {
    const x0 = wallAx + (wallBx - wallAx) * u0;
    const y0 = wallAy + (wallBy - wallAy) * u0;
    const x1 = wallAx + (wallBx - wallAx) * u1;
    const y1 = wallAy + (wallBy - wallAy) * u1;
    const h0 = wallH * v0;
    const h1 = wallH * v1;

    const [p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y] = this.drawPerspectiveQuad(
      x0,
      y0,
      x1,
      y1,
      h0,
      h1
    );

    const cx = (p0x + p2x) * 0.5;
    const cy = (p0y + p2y) * 0.5;
    const span = Math.max(Math.abs(p1x - p0x), Math.abs(p3y - p0y));

    // Warm golden glow halo
    const glow = ctx.createRadialGradient(cx, cy, 1, cx, cy, span * 2.3);
    glow.addColorStop(0, 'rgba(253, 224, 71, 0.62)');
    glow.addColorStop(1, 'rgba(253, 224, 71, 0.0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, span * 2.3, 0, Math.PI * 2);
    ctx.fill();

    // Perspective-sheared glowing window pane
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.moveTo(p0x, p0y);
    ctx.lineTo(p1x, p1y);
    ctx.lineTo(p2x, p2y);
    ctx.lineTo(p3x, p3y);
    ctx.closePath();
    ctx.fill();

    // Crisp dark-brown frame + cross mullions aligned with wall perspective
    ctx.strokeStyle = '#5c2d16';
    ctx.lineWidth = Math.max(1.1, 1.3 * scale);
    ctx.stroke();

    const midBotX = (p0x + p1x) * 0.5;
    const midBotY = (p0y + p1y) * 0.5;
    const midTopX = (p3x + p2x) * 0.5;
    const midTopY = (p3y + p2y) * 0.5;
    const midLeftX = (p0x + p3x) * 0.5;
    const midLeftY = (p0y + p3y) * 0.5;
    const midRightX = (p1x + p2x) * 0.5;
    const midRightY = (p1y + p2y) * 0.5;

    ctx.lineWidth = Math.max(0.9, 1.0 * scale);
    ctx.beginPath();
    ctx.moveTo(midBotX, midBotY);
    ctx.lineTo(midTopX, midTopY);
    ctx.moveTo(midLeftX, midLeftY);
    ctx.lineTo(midRightX, midRightY);
    ctx.stroke();

    // Subtle warm window sill following wall diagonal slope
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = Math.max(1.4, 1.8 * scale);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p0x - (p1x - p0x) * 0.08, p0y - (p1y - p0y) * 0.08 + 0.8 * scale);
    ctx.lineTo(p1x + (p1x - p0x) * 0.08, p1y + (p1y - p0y) * 0.08 + 0.8 * scale);
    ctx.stroke();
  }

  private drawPerspectiveDoor(
    ctx: CanvasRenderingContext2D,
    wallAx: number,
    wallAy: number,
    wallBx: number,
    wallBy: number,
    u0: number,
    u1: number,
    doorH: number,
    scale: number
  ): void {
    const x0 = wallAx + (wallBx - wallAx) * u0;
    const y0 = wallAy + (wallBy - wallAy) * u0;
    const x1 = wallAx + (wallBx - wallAx) * u1;
    const y1 = wallAy + (wallBy - wallAy) * u1;

    ctx.fillStyle = '#451a03';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x1, y1 - doorH);
    ctx.lineTo(x0, y0 - doorH);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = Math.max(1.0, 1.2 * scale);
    ctx.stroke();

    // Brass doorknob
    const knobX = x0 + (x1 - x0) * 0.74;
    const knobY = y0 + (y1 - y0) * 0.74 - doorH * 0.45;
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.arc(knobX, knobY, Math.max(1.0, 1.2 * scale), 0, Math.PI * 2);
    ctx.fill();
  }

  private drawCottage3D(
    ctx: CanvasRenderingContext2D,
    cx: number,
    baseY: number,
    def: Cottage3DDef,
    scale: number,
    phase: number
  ): void {
    const dir = def.facing; // +1 = front wall left, side wall right; -1 = mirrored
    const fw = 34 * scale;
    const sw = 30 * scale;
    const h = 34 * scale;
    const roofH = 22 * scale;
    const frontLift = -3.8 * scale; // subtle 3/4 isometric perspective slope on front gable wall
    const sideLift = -8.5 * scale; // receding side wall perspective slope

    const fInX = cx - dir * 2 * scale;
    const fInY = baseY;
    const fOutX = fInX - dir * fw;
    const fOutY = baseY + frontLift;
    const bOutX = fInX + dir * sw;
    const bOutY = baseY + sideLift;

    const fMidX = (fOutX + fInX) * 0.5;
    const fMidBaseY = (fOutY + fInY) * 0.5;
    const peakY = fMidBaseY - h - roofH;
    const backPeakX = fMidX + dir * sw;
    const backPeakY = peakY + sideLift;

    // 1. Warm light spill onto the snow below windows
    const spill = ctx.createRadialGradient(
      cx,
      baseY + 2 * scale,
      2,
      cx,
      baseY + 2 * scale,
      36 * scale
    );
    spill.addColorStop(0, 'rgba(253, 224, 71, 0.25)');
    spill.addColorStop(1, 'rgba(253, 224, 71, 0.0)');
    ctx.fillStyle = spill;
    ctx.beginPath();
    ctx.ellipse(cx, baseY + 2 * scale, 36 * scale, 10 * scale, 0, 0, Math.PI * 2);
    ctx.fill();

    // 2. Front Gable Wall (true 3/4 perspective pentagon)
    ctx.fillStyle = def.frontCol;
    ctx.beginPath();
    ctx.moveTo(fOutX, fOutY);
    ctx.lineTo(fOutX, fOutY - h);
    ctx.lineTo(fMidX, peakY);
    ctx.lineTo(fInX, fInY - h);
    ctx.lineTo(fInX, fInY);
    ctx.closePath();
    ctx.fill();

    // 3. Angled Receding Side Wall (shaded parallelogram)
    ctx.fillStyle = def.sideCol;
    ctx.beginPath();
    ctx.moveTo(fInX, fInY);
    ctx.lineTo(fInX, fInY - h);
    ctx.lineTo(bOutX, bOutY - h);
    ctx.lineTo(bOutX, bOutY);
    ctx.closePath();
    ctx.fill();

    // Perspective-aligned Door & Front Attic Window along front gable wall
    this.drawPerspectiveDoor(ctx, fOutX, fOutY, fInX, fInY, 0.36, 0.64, 15 * scale, scale);
    this.drawPerspectiveWindow(
      ctx,
      fOutX,
      fOutY,
      fInX,
      fInY,
      0.38,
      0.62,
      0.92,
      1.16,
      h,
      scale
    );

    // Perspective-aligned Side Windows following exact side wall slope
    this.drawPerspectiveWindow(
      ctx,
      fInX,
      fInY,
      bOutX,
      bOutY,
      0.16,
      0.44,
      0.34,
      0.64,
      h,
      scale
    );
    this.drawPerspectiveWindow(
      ctx,
      fInX,
      fInY,
      bOutX,
      bOutY,
      0.56,
      0.84,
      0.34,
      0.64,
      h,
      scale
    );

    // 4. 3D Stone Chimney on receding roof slope
    const chimX = fMidX + dir * (sw * 0.55) - 4 * scale;
    const chimBaseY = peakY + sideLift * 0.55 + 4 * scale;
    const chimTopY = chimBaseY - 14 * scale;
    const chimW = 8 * scale;
    ctx.fillStyle = '#64748b';
    ctx.fillRect(chimX, chimTopY, chimW * 0.6, chimBaseY - chimTopY);
    ctx.fillStyle = '#475569';
    ctx.fillRect(chimX + chimW * 0.6, chimTopY - 1.5 * scale, chimW * 0.4, chimBaseY - chimTopY);

    // Gentle rising chimney smoke wisps
    for (let k = 0; k < 3; k++) {
      const st = (phase * 0.35 + k * 0.33) % 1;
      const sx = chimX + chimW * 0.5 + Math.sin(st * 5 + k) * 4 * scale;
      const sy = chimTopY - 4 - st * 18 * scale;
      const sr = (2.8 + st * 4.2) * scale;
      ctx.fillStyle = `rgba(226, 232, 240, ${((1 - st) * 0.28).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }

    // 5. 3D Pitched Roof Slope + front overhang gable trim
    const eaveOver = 4 * scale;
    const fOutEaveX = fOutX - dir * eaveOver;
    const fOutEaveY = fOutY - h + 2.5 * scale;
    const fInEaveX = fInX + dir * eaveOver;
    const fInEaveY = fInY - h + 2.5 * scale;
    const bOutEaveX = bOutX + dir * eaveOver;
    const bOutEaveY = bOutY - h + 2.5 * scale;

    ctx.fillStyle = def.roofLit;
    ctx.beginPath();
    ctx.moveTo(fMidX, peakY);
    ctx.lineTo(backPeakX, backPeakY);
    ctx.lineTo(bOutEaveX, bOutEaveY);
    ctx.lineTo(fInEaveX, fInEaveY);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = def.roofShade;
    ctx.lineWidth = 3.2 * scale;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(fOutEaveX, fOutEaveY);
    ctx.lineTo(fMidX, peakY);
    ctx.lineTo(fInEaveX, fInEaveY);
    ctx.stroke();

    // 6. Dynamic 3D Snow Cap strictly capped at 6px-8px thickness
    const snowThick = Math.min(8.0 * this.dpr, (2.0 + this.roofSnow * 5.8) * scale);
    const snowAlpha = 0.42 + this.roofSnow * 0.56;
    if (this.roofSnow > 0.05) {
      ctx.fillStyle = `rgba(240, 249, 255, ${snowAlpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.moveTo(fMidX, peakY - snowThick * 0.45);
      ctx.lineTo(backPeakX, backPeakY - snowThick * 0.45);
      ctx.lineTo(bOutEaveX, bOutEaveY - 1 * scale);
      ctx.lineTo(fInEaveX, fInEaveY - 1 * scale);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = snowThick;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(fOutEaveX, fOutEaveY - snowThick * 0.2);
      ctx.lineTo(fMidX, peakY - snowThick * 0.35);
      ctx.lineTo(fInEaveX, fInEaveY - snowThick * 0.2);
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.roundRect(
        chimX - 1.5 * scale,
        chimTopY - snowThick * 0.48,
        chimW + 3 * scale,
        Math.min(6.0 * this.dpr, snowThick * 0.65),
        3 * scale
      );
      ctx.fill();
    }
  }

  private drawGiftBox3D(
    ctx: CanvasRenderingContext2D,
    cx: number,
    baseY: number,
    box: StackedBoxDef,
    scale: number
  ): void {
    const w = box.w * scale;
    const h = box.h * scale;
    const d = w * 0.65;
    const skewX = box.skew * d;
    const liftY = -w * 0.32;

    // 3/4 isometric corners (front-bottom corner at cx, baseY)
    const fx = cx;
    const fy = baseY;
    const lx = fx - w * 0.55;
    const ly = fy + liftY * 0.5;
    const rx = fx + w * 0.55 + skewX * 0.25;
    const ry = fy + liftY * 0.65;
    const bx = fx + skewX * 0.25;
    const by = fy + liftY * 1.15;

    // Left visible face
    ctx.fillStyle = box.frontCol;
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(fx, fy);
    ctx.lineTo(fx, fy - h);
    ctx.lineTo(lx, ly - h);
    ctx.closePath();
    ctx.fill();

    // Right shaded face
    ctx.fillStyle = box.sideCol;
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(rx, ry);
    ctx.lineTo(rx, ry - h);
    ctx.lineTo(fx, fy - h);
    ctx.closePath();
    ctx.fill();

    // Top diamond face
    ctx.fillStyle = box.topCol;
    ctx.beginPath();
    ctx.moveTo(lx, ly - h);
    ctx.lineTo(fx, fy - h);
    ctx.lineTo(rx, ry - h);
    ctx.lineTo(bx, by - h);
    ctx.closePath();
    ctx.fill();

    // Ribbons across all 3 visible 3D faces
    ctx.strokeStyle = box.ribbonCol;
    ctx.lineWidth = Math.max(2, w * 0.12);
    // Ribbon 1: left-center over top
    const lMidX = (lx + fx) * 0.5;
    const lMidY = (ly + fy) * 0.5;
    const bRightMidX = (bx + rx) * 0.5;
    const bRightMidY = (by + ry) * 0.5;
    ctx.beginPath();
    ctx.moveTo(lMidX, lMidY);
    ctx.lineTo(lMidX, lMidY - h);
    ctx.lineTo(bRightMidX, bRightMidY - h);
    ctx.stroke();

    // Ribbon 2: right-center over top
    const rMidX = (fx + rx) * 0.5;
    const rMidY = (fy + ry) * 0.5;
    const bLeftMidX = (lx + bx) * 0.5;
    const bLeftMidY = (ly + by) * 0.5;
    ctx.beginPath();
    ctx.moveTo(rMidX, rMidY);
    ctx.lineTo(rMidX, rMidY - h);
    ctx.lineTo(bLeftMidX, bLeftMidY - h);
    ctx.stroke();

    // Dynamic 3D snow cushion on top face of gift box (strictly capped at 6px-7.5px)
    if (this.roofSnow > 0.08) {
      const snowLift = Math.min(7.0 * this.dpr, (1.5 + this.roofSnow * 5.0) * scale);
      ctx.fillStyle = `rgba(240, 249, 255, ${(0.45 + this.roofSnow * 0.52).toFixed(2)})`;
      ctx.beginPath();
      ctx.moveTo(lx, ly - h - snowLift * 0.25);
      ctx.lineTo(fx, fy - h - snowLift * 0.35);
      ctx.lineTo(rx, ry - h - snowLift * 0.25);
      ctx.lineTo(bx, by - h - snowLift * 0.55);
      ctx.closePath();
      ctx.fill();
    }

    // 3D Ribbon Bow perched on top center
    const topCx = (lx + rx) * 0.5;
    const topCy = (ly + ry) * 0.5 - h - (this.roofSnow * 2.5) * scale;
    ctx.fillStyle = box.ribbonCol;
    ctx.beginPath();
    ctx.ellipse(topCx - w * 0.12, topCy - 1.5 * scale, w * 0.13, w * 0.07, -0.35, 0, Math.PI * 2);
    ctx.ellipse(topCx + w * 0.12, topCy - 1.5 * scale, w * 0.13, w * 0.07, 0.35, 0, Math.PI * 2);
    ctx.fill();
  }

  render(renderer: THREE.WebGLRenderer): void {
    renderer.render(this.snowScene, this.snowCam);
    renderer.render(this.stripScene, this.stripCam);
  }

  dispose(): void {
    this.snowGeo.dispose();
    this.snowMat.dispose();
    this.stripMesh.geometry.dispose();
    (this.stripMesh.material as THREE.Material).dispose();
    this.stripTex.dispose();
  }
}
