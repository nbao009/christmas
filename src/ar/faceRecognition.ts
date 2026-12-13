import { TARGET_FACE_DESCRIPTORS } from './targetFaceEmbedding';
import type { Landmark3D } from './types';

type FaceApiModule = typeof import('@vladmandic/face-api');

const CROP_SIZE = 224;

// Strict multi-anchor biometric bounds (full 68-landmark aligned ResNet-34 128-D):
// Must match closely on primary angle AND maintain strong consistency across references.
const ENTER_BEST_DIST = 0.43;
const ENTER_BEST_COS = 0.95;
const ENTER_SECOND_DIST = 0.54;
const ENTER_MEAN_DIST = 0.51;

const HOLD_BEST_DIST = 0.465;
const HOLD_BEST_COS = 0.942;
const HOLD_SECOND_DIST = 0.56;

const FACE_LOST_GRACE_MS = 260;

function compareDescriptors(
  a: Float32Array,
  b: Float32Array
): { dist: number; cos: number } {
  let distSq = 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const va = a[i];
    const vb = b[i];
    const d = va - vb;
    distSq += d * d;
    dot += va * vb;
    na += va * va;
    nb += vb * vb;
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return {
    dist: Math.sqrt(distSq),
    cos: denom > 1e-8 ? dot / denom : 0,
  };
}

/**
 * Silent background verifier matching live webcam faces against precomputed
 * 68-landmark aligned 128-D descriptors without exposing reference images or UI.
 */
export class TargetFaceVerifier {
  private faceapi: FaceApiModule | null = null;
  private ready = false;
  private loading = false;
  private disposed = false;
  private busy = false;

  private readonly cropCanvas: HTMLCanvasElement;
  private readonly cropCtx: CanvasRenderingContext2D | null;

  private lastCheckMs = 0;
  private lastFaceSeenMs = 0;
  private matched = false;
  private consecutiveHits = 0;
  private consecutiveMisses = 0;

  private hasPrevPose = false;
  private prevCx = 0;
  private prevCy = 0;
  private prevSize = 0;

  constructor() {
    this.cropCanvas = document.createElement('canvas');
    this.cropCanvas.width = CROP_SIZE;
    this.cropCanvas.height = CROP_SIZE;
    this.cropCtx = this.cropCanvas.getContext('2d');
    if (this.cropCtx) {
      this.cropCtx.imageSmoothingEnabled = true;
      this.cropCtx.imageSmoothingQuality = 'high';
    }
  }

  async init(): Promise<void> {
    if (this.ready || this.loading || this.disposed) return;
    this.loading = true;

    try {
      const faceapi = await import('@vladmandic/face-api');
      if (this.disposed) return;

      const tfRuntime = faceapi.tf as unknown as {
        setBackend: (backendName: string) => Promise<boolean>;
        ready: () => Promise<void>;
      };
      const webglOk = await tfRuntime.setBackend('webgl').catch(() => false);
      if (!webglOk) {
        await tfRuntime.setBackend('cpu');
      }
      await tfRuntime.ready();

      const localUri = `${import.meta.env.BASE_URL}models/face`;
      const cdnUri = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model';

      const loadNets = async (uri: string) => {
        await Promise.all([
          faceapi.nets.tinyFaceDetector.loadFromUri(uri),
          faceapi.nets.faceLandmark68Net.loadFromUri(uri),
          faceapi.nets.faceRecognitionNet.loadFromUri(uri),
        ]);
      };

      try {
        await loadNets(localUri);
      } catch {
        await loadNets(cdnUri);
      }

      if (this.disposed) return;
      this.faceapi = faceapi;
      this.ready = true;
    } catch (err) {
      console.error('Face verification init error:', err);
    } finally {
      this.loading = false;
    }
  }

  update(
    video: HTMLVideoElement,
    faceLandmarks: Landmark3D[] | undefined,
    nowMs: number
  ): boolean {
    if (!faceLandmarks || faceLandmarks.length < 455) {
      if (nowMs - this.lastFaceSeenMs > FACE_LOST_GRACE_MS) {
        this.reset();
      }
      return this.matched && nowMs - this.lastFaceSeenMs <= FACE_LOST_GRACE_MS;
    }

    this.lastFaceSeenMs = nowMs;

    let minX = 1;
    let maxX = 0;
    let minY = 1;
    let maxY = 0;
    for (let i = 0; i < faceLandmarks.length; i += 4) {
      const lm = faceLandmarks[i];
      if (lm.x < minX) minX = lm.x;
      if (lm.x > maxX) maxX = lm.x;
      if (lm.y < minY) minY = lm.y;
      if (lm.y > maxY) maxY = lm.y;
    }

    const cxNorm = (minX + maxX) * 0.5;
    const cyNorm = (minY + maxY) * 0.5;
    const sizeNorm = Math.max(0.05, maxX - minX, maxY - minY);

    // Immediately reset & force fresh verification if a different face swaps in
    if (this.hasPrevPose) {
      const shift = Math.hypot(cxNorm - this.prevCx, cyNorm - this.prevCy);
      const sizeDiff = Math.abs(sizeNorm - this.prevSize) / this.prevSize;
      if (shift > 0.14 || sizeDiff > 0.30) {
        this.reset();
        this.lastCheckMs = 0;
        this.lastFaceSeenMs = nowMs;
      }
    }
    this.hasPrevPose = true;
    this.prevCx = cxNorm;
    this.prevCy = cyNorm;
    this.prevSize = sizeNorm;

    if (!this.ready || !this.faceapi || this.busy || this.disposed) {
      return this.matched;
    }

    const checkInterval = this.matched ? 340 : 250;
    if (nowMs - this.lastCheckMs < checkInterval) {
      return this.matched;
    }
    this.lastCheckMs = nowMs;

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (vw <= 0 || vh <= 0 || !this.cropCtx) {
      return this.matched;
    }

    const fw = Math.max(0.05, (maxX - minX) * vw);
    const fh = Math.max(0.05, (maxY - minY) * vh);
    const side = Math.min(Math.max(fw, fh) * 1.75, Math.min(vw, vh));
    const cx = cxNorm * vw;
    const cy = cyNorm * vh;

    const sx = Math.max(0, Math.min(vw - side, cx - side * 0.5));
    const sy = Math.max(0, Math.min(vh - side, cy - side * 0.5));

    this.cropCtx.clearRect(0, 0, CROP_SIZE, CROP_SIZE);
    this.cropCtx.drawImage(video, sx, sy, side, side, 0, 0, CROP_SIZE, CROP_SIZE);

    this.busy = true;
    void this.runAsyncCheck(this.faceapi);

    return this.matched;
  }

  private async runAsyncCheck(faceapi: FaceApiModule): Promise<void> {
    try {
      const det = await faceapi
        .detectSingleFace(
          this.cropCanvas,
          new faceapi.TinyFaceDetectorOptions({
            inputSize: CROP_SIZE,
            scoreThreshold: 0.32,
          })
        )
        .withFaceLandmarks(false)
        .withFaceDescriptor();

      if (this.disposed) return;

      if (!det) {
        this.consecutiveHits = 0;
        if (this.matched) {
          this.consecutiveMisses++;
          if (this.consecutiveMisses >= 2) {
            this.matched = false;
            this.consecutiveMisses = 0;
          }
        }
        return;
      }

      const dists: number[] = [];
      let bestCos = -1;
      for (const ref of TARGET_FACE_DESCRIPTORS) {
        const { dist, cos } = compareDescriptors(det.descriptor, ref);
        dists.push(dist);
        if (cos > bestCos) bestCos = cos;
      }
      dists.sort((a, b) => a - b);

      const bestDist = dists[0] ?? Infinity;
      const secondBestDist = dists[1] ?? bestDist;
      const meanDist = dists.reduce((acc, v) => acc + v, 0) / Math.max(1, dists.length);

      const passesEnter =
        bestDist <= ENTER_BEST_DIST &&
        bestCos >= ENTER_BEST_COS &&
        secondBestDist <= ENTER_SECOND_DIST &&
        meanDist <= ENTER_MEAN_DIST;

      const passesHold =
        bestDist <= HOLD_BEST_DIST &&
        bestCos >= HOLD_BEST_COS &&
        secondBestDist <= HOLD_SECOND_DIST;

      if (!this.matched) {
        if (passesEnter) {
          this.consecutiveHits++;
          if (this.consecutiveHits >= 2) {
            this.matched = true;
            this.consecutiveHits = 0;
            this.consecutiveMisses = 0;
          }
        } else {
          this.consecutiveHits = 0;
        }
      } else if (passesHold) {
        this.consecutiveMisses = 0;
      } else {
        this.consecutiveMisses++;
        if (this.consecutiveMisses >= 2) {
          this.matched = false;
          this.consecutiveHits = 0;
          this.consecutiveMisses = 0;
        }
      }
    } catch {
      // Ignore transient frame errors
    } finally {
      this.busy = false;
    }
  }

  reset(): void {
    this.matched = false;
    this.consecutiveHits = 0;
    this.consecutiveMisses = 0;
    this.hasPrevPose = false;
    this.lastFaceSeenMs = 0;
  }

  dispose(): void {
    this.disposed = true;
    this.faceapi = null;
  }
}
