import * as THREE from 'three';
import {
  FaceLandmarker,
  FilesetResolver,
  HandLandmarker,
} from '@mediapipe/tasks-vision';
import { TargetFaceVerifier } from './faceRecognition';
import {
  detectPinchOnHands,
  GestureDebouncer,
  pickBestHandGesture,
} from './gestures';
import { HandSwipeField } from './handPhysics';
import { HolidayEnvironmentPass } from './HolidayEnvironmentPass';
import {
  generateChristmasTreeShape,
  generateGiftBoxShape,
  generateLoveTextShape,
  generateParticleBubbleShape,
  generateRudolphShape,
  generateSantaFaceShape,
  generateSleighShape,
  generateSnowmanShape,
  META_ANTLER,
  META_AURA,
  META_GIFT_LID,
  META_GIFT_SPARK,
  META_LEG_BL,
  META_LEG_BR,
  META_LEG_FL,
  META_LEG_FR,
  META_NOSE,
  META_REINDEER_BODY,
  META_REINDEER_HEAD,
  META_REINS,
  META_SLEIGH,
  META_TRAIL,
  PARTICLE_COUNT,
} from './shapes';
import { SnowAccumulationPass } from './SnowAccumulationPass';
import { FestiveAudio } from './sound';
import type {
  FaceAnchor,
  FormedShape,
  FsmState,
  GestureType,
  HandAnchor,
  Landmark3D,
  ShapeTemplate,
} from './types';
import { VideoBeautyPass } from './VideoBeautyPass';

const VERTEX_SHADER = `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aPhase;

  uniform float uPixelRatio;
  uniform float uTime;
  uniform float uBaseSize;

  varying vec3 vColor;
  varying float vTwinkle;

  void main() {
    vColor = aColor;
    vTwinkle = 0.92 + 0.08 * sin(uTime * 3.4 + aPhase);

    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    float dist = max(1.4, -mvPosition.z);
    gl_PointSize = clamp(
      aSize * uBaseSize * uPixelRatio * (5.0 / dist),
      2.8 * uPixelRatio,
      5.4 * uPixelRatio
    );
  }
`;

const FRAGMENT_SHADER = `
  uniform sampler2D uSpriteTex;
  uniform float uOpacity;

  varying vec3 vColor;
  varying float vTwinkle;

  void main() {
    vec4 sprite = texture2D(uSpriteTex, gl_PointCoord);
    if (sprite.a < 0.02) discard;

    float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
    float coreMask = smoothstep(0.92, 0.62, d);
    vec3 rimCol = vColor * 0.45;
    vec3 finalCol = mix(rimCol, vColor, coreMask);
    float finalAlpha = sprite.a * uOpacity * vTwinkle;

    if (finalAlpha < 0.01) discard;
    gl_FragColor = vec4(finalCol, finalAlpha);
  }
`;

function createCoreHaloSpriteTexture(): THREE.CanvasTexture {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const half = size * 0.5;
    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.95)');
    grad.addColorStop(0.7, 'rgba(255, 255, 255, 0.95)');
    grad.addColorStop(0.86, 'rgba(255, 255, 255, 0.38)');
    grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function expLerpFactor(speed: number, dt: number): number {
  return 1 - Math.exp(-speed * Math.min(dt, 0.05));
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export class ParticleAREngine {
  private readonly video: HTMLVideoElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly audio: FestiveAudio;

  private renderer: THREE.WebGLRenderer;
  private beautyPass: VideoBeautyPass;
  private envPass: HolidayEnvironmentPass;
  private snowPass: SnowAccumulationPass;
  private swipeField = new HandSwipeField();
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private points: THREE.Points;
  private material: THREE.ShaderMaterial;
  private spriteTexture: THREE.CanvasTexture;
  private geometry: THREE.BufferGeometry;

  private posAttr: THREE.BufferAttribute;
  private colAttr: THREE.BufferAttribute;
  private sizeAttr: THREE.BufferAttribute;

  private positions: Float32Array;
  private colors: Float32Array;
  private sizes: Float32Array;
  private velocities: Float32Array;
  private phases: Float32Array;

  private snowSpeeds: Float32Array;
  private snowColors: Float32Array;
  private snowSizes: Float32Array;
  private trailAges: Float32Array;
  private trailLifetimes: Float32Array;

  private readonly tmpKpSx = new Float32Array(42);
  private readonly tmpKpSy = new Float32Array(42);
  private readonly tmpKpVx = new Float32Array(42);
  private readonly tmpKpVy = new Float32Array(42);

  // High-density 3D shape templates
  private bubbleTpl: ShapeTemplate;
  private treeTpl: ShapeTemplate;
  private giftTpl: ShapeTemplate;
  private rudolphTpl: ShapeTemplate;
  private santaTpl: ShapeTemplate;
  private snowmanTpl: ShapeTemplate;
  private sleighTpl: ShapeTemplate;
  private loveTextTpl: ShapeTemplate;

  // MediaPipe tasks + hidden target face recognizer
  private handLandmarker: HandLandmarker | null = null;
  private faceLandmarker: FaceLandmarker | null = null;
  private faceVerifier = new TargetFaceVerifier();
  private targetFaceMatched = false;
  private modelsReady = false;
  private cameraActive = false;

  // Strict Finite State Machine: IDLE -> BUBBLE -> FORMED -> FALLING -> IDLE
  private debouncer = new GestureDebouncer();
  private fsmState: FsmState = 'IDLE';
  private formedShape: FormedShape = 'TREE';
  private lastBubbleActivityMs = 0;
  private okTimerSec = 0;
  private giftPopped = false;
  private sleighElapsed = 0;
  private fallingStartMs = 0;

  // Floating object world position & pinch-to-grab state
  private objectPos = new THREE.Vector3(0, 0, 0.14);
  private objectScale = 0.85;
  private isGrabbing = false;
  private grabOffset = new THREE.Vector3();
  private lastPinchSeenMs = 0;

  private faceAnchor: FaceAnchor = {
    detected: false,
    centerX: 0,
    centerY: 0.1,
    centerZ: 0,
    noseX: 0,
    noseY: 0.05,
    noseZ: 0.1,
    foreheadX: 0,
    foreheadY: 0.55,
    foreheadZ: 0,
    uvCenterX: 0.5,
    uvCenterY: 0.5,
    uvJawLeftX: 0.42,
    uvJawLeftY: 0.42,
    uvJawRightX: 0.58,
    uvJawRightY: 0.42,
    uvCheekLeftX: 0.41,
    uvCheekLeftY: 0.48,
    uvCheekRightX: 0.59,
    uvCheekRightY: 0.48,
    uvEyeLeftX: 0.44,
    uvEyeLeftY: 0.54,
    uvEyeRightX: 0.56,
    uvEyeRightY: 0.54,
    uvAppleLeftX: 0.43,
    uvAppleLeftY: 0.47,
    uvAppleRightX: 0.57,
    uvAppleRightY: 0.47,
    uvChinX: 0.5,
    uvChinY: 0.35,
    uvFaceWidth: 0.22,
    uvFaceHeight: 0.32,
    scale: 1.15,
    roll: 0,
    yaw: 0,
    pitch: 0,
  };

  private handAnchor: HandAnchor = {
    detected: false,
    worldX: 0,
    worldY: -0.1,
    worldZ: 0.14,
    palmX: 0,
    palmY: 0.05,
    palmZ: 0.14,
    scale: 0.85,
  };

  private viewW = window.innerWidth;
  private viewH = window.innerHeight;
  private dpr = Math.min(window.devicePixelRatio || 1, 2);
  private worldW = 7.3;
  private worldH = 4.14;
  private readonly camZ = 5;

  private rafId: number | null = null;
  private lastFrameMs = 0;
  private lastVideoTime = -1;
  private disposed = false;
  private pendingPhotoResolvers: Array<(blob: Blob | null) => void> = [];

  private readonly tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly tmpMat = new THREE.Matrix4();

  constructor(
    video: HTMLVideoElement,
    canvas: HTMLCanvasElement,
    audio: FestiveAudio
  ) {
    this.video = video;
    this.canvas = canvas;
    this.audio = audio;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: false,
      antialias: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    this.renderer.autoClear = false;
    this.renderer.setPixelRatio(1);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 100);
    this.camera.position.set(0, 0, this.camZ);

    this.updateViewportMetrics();

    this.beautyPass = new VideoBeautyPass(video);
    this.envPass = new HolidayEnvironmentPass(this.viewW, this.viewH);
    this.snowPass = new SnowAccumulationPass(
      this.canvas.width,
      this.canvas.height,
      this.dpr
    );

    this.positions = new Float32Array(PARTICLE_COUNT * 3);
    this.colors = new Float32Array(PARTICLE_COUNT * 3);
    this.sizes = new Float32Array(PARTICLE_COUNT);
    this.velocities = new Float32Array(PARTICLE_COUNT * 3);
    this.phases = new Float32Array(PARTICLE_COUNT);

    this.snowSpeeds = new Float32Array(PARTICLE_COUNT);
    this.snowColors = new Float32Array(PARTICLE_COUNT * 3);
    this.snowSizes = new Float32Array(PARTICLE_COUNT);
    this.trailAges = new Float32Array(PARTICLE_COUNT);
    this.trailLifetimes = new Float32Array(PARTICLE_COUNT);

    this.initAmbientParticles();

    this.bubbleTpl = generateParticleBubbleShape();
    this.treeTpl = generateChristmasTreeShape();
    this.giftTpl = generateGiftBoxShape();
    this.rudolphTpl = generateRudolphShape();
    this.santaTpl = generateSantaFaceShape();
    this.snowmanTpl = generateSnowmanShape();
    this.sleighTpl = generateSleighShape();
    this.loveTextTpl = generateLoveTextShape();

    this.geometry = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.positions, 3);
    this.colAttr = new THREE.BufferAttribute(this.colors, 3);
    this.sizeAttr = new THREE.BufferAttribute(this.sizes, 1);

    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.colAttr.setUsage(THREE.DynamicDrawUsage);
    this.sizeAttr.setUsage(THREE.DynamicDrawUsage);

    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('aColor', this.colAttr);
    this.geometry.setAttribute('aSize', this.sizeAttr);
    this.geometry.setAttribute(
      'aPhase',
      new THREE.BufferAttribute(this.phases, 1)
    );

    this.spriteTexture = createCoreHaloSpriteTexture();

    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      uniforms: {
        uSpriteTex: { value: this.spriteTexture },
        uPixelRatio: { value: this.dpr },
        uTime: { value: 0 },
        uBaseSize: { value: 4.0 },
        uOpacity: { value: 1.0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.scene.add(this.points);

    window.addEventListener('resize', this.handleResize);
  }

  private initAmbientParticles(): void {
    const palette: Array<[number, number, number]> = [
      [0.878, 0.949, 0.996],
      [0.729, 0.902, 0.992],
      [0.984, 0.749, 0.141],
      [0.063, 0.725, 0.506],
      [0.863, 0.149, 0.149],
    ];

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const i3 = i * 3;
      this.positions[i3] = (Math.random() - 0.5) * this.worldW * 1.15;
      this.positions[i3 + 1] = (Math.random() - 0.5) * this.worldH * 1.2;
      this.positions[i3 + 2] = (Math.random() - 0.5) * 1.4;

      this.phases[i] = Math.random() * Math.PI * 2;
      this.snowSpeeds[i] = 0.2 + Math.random() * 0.28;
      this.trailLifetimes[i] = 0.55 + Math.random() * 0.95;
      this.trailAges[i] = Math.random() * this.trailLifetimes[i];

      const r = Math.random();
      const col =
        r < 0.54
          ? palette[0]
          : r < 0.78
            ? palette[1]
            : r < 0.88
              ? palette[2]
              : r < 0.94
                ? palette[3]
                : palette[4];

      this.snowColors[i3] = col[0];
      this.snowColors[i3 + 1] = col[1];
      this.snowColors[i3 + 2] = col[2];
      this.colors[i3] = col[0];
      this.colors[i3 + 1] = col[1];
      this.colors[i3 + 2] = col[2];

      const sz = 0.84 + Math.random() * 0.24;
      this.snowSizes[i] = sz;
      this.sizes[i] = sz;
    }
  }

  private handleResize = (): void => {
    this.updateViewportMetrics();
    this.envPass.resize(this.viewW, this.viewH);
    this.snowPass.resize(this.canvas.width, this.canvas.height, this.dpr);
  };

  private updateViewportMetrics(): void {
    this.viewW = Math.max(1, window.innerWidth);
    this.viewH = Math.max(1, window.innerHeight);

    const aspect = this.viewW / this.viewH;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();

    this.worldH = 2 * Math.tan(THREE.MathUtils.degToRad(45) * 0.5) * this.camZ;
    this.worldW = this.worldH * aspect;

    const rawDpr = Math.min(window.devicePixelRatio || 1, 2);
    let renderScale = rawDpr;
    const vw = this.video.videoWidth;
    const vh = this.video.videoHeight;
    if (vw > 0 && vh > 0) {
      const sameOrientation = (this.viewW >= this.viewH) === (vw >= vh);
      const neededForNative = sameOrientation
        ? Math.max(vw / this.viewW, vh / this.viewH)
        : Math.min(vw / this.viewW, vh / this.viewH);
      const maxSafeScale = Math.sqrt((2560 * 1440) / (this.viewW * this.viewH));
      renderScale = Math.max(
        rawDpr,
        Math.min(neededForNative, Math.max(rawDpr, maxSafeScale))
      );
    }

    this.dpr = renderScale;
    const targetW = Math.max(2, Math.round(this.viewW * this.dpr) & ~1);
    const targetH = Math.max(2, Math.round(this.viewH * this.dpr) & ~1);
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(targetW, targetH, false);
    if (this.material) {
      this.material.uniforms.uPixelRatio.value = this.dpr;
    }
  }

  private landmarkToScreenPixels(
    lm: Landmark3D,
    out: { sx: number; sy: number }
  ): void {
    const vw = this.video.videoWidth || 1280;
    const vh = this.video.videoHeight || 720;
    const cw = this.viewW;
    const ch = this.viewH;

    const coverScale = Math.max(cw / vw, ch / vh);
    const rw = vw * coverScale;
    const rh = vh * coverScale;
    const ox = (cw - rw) * 0.5;
    const oy = (ch - rh) * 0.5;

    const mx = 1 - lm.x;
    out.sx = ox + mx * rw;
    out.sy = oy + lm.y * rh;
  }

  private landmarkToScreenUv(
    lm: Landmark3D,
    out: { x: number; y: number }
  ): void {
    const tmp = { sx: 0, sy: 0 };
    this.landmarkToScreenPixels(lm, tmp);
    out.x = tmp.sx / this.viewW;
    out.y = 1 - tmp.sy / this.viewH;
  }

  private landmarkToWorld(
    lm: Landmark3D,
    out: { x: number; y: number; z: number }
  ): void {
    const tmp = { sx: 0, sy: 0 };
    this.landmarkToScreenPixels(lm, tmp);

    const ndcX = (tmp.sx / this.viewW) * 2 - 1;
    const ndcY = 1 - (tmp.sy / this.viewH) * 2;

    out.x = ndcX * (this.worldW * 0.5);
    out.y = ndcY * (this.worldH * 0.5);
    out.z = -lm.z * this.worldH * 0.55 + 0.14;
  }

  async initModels(): Promise<void> {
    if (this.modelsReady || this.disposed) return;

    const cdnWasm =
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm';
    const localWasm = `${import.meta.env.BASE_URL}wasm`;

    const cdnHandModel =
      'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
    const localHandModel = `${import.meta.env.BASE_URL}models/hand_landmarker.task`;

    const cdnFaceModel =
      'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
    const localFaceModel = `${import.meta.env.BASE_URL}models/face_landmarker.task`;

    const loadSuite = async (
      wasmRoot: string,
      handPath: string,
      facePath: string
    ) => {
      const vision = await FilesetResolver.forVisionTasks(wasmRoot);

      const createHand = async (delegate: 'GPU' | 'CPU') =>
        HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: handPath,
            delegate,
          },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.52,
          minHandPresenceConfidence: 0.52,
          minTrackingConfidence: 0.52,
        });

      const createFace = async (delegate: 'GPU' | 'CPU') =>
        FaceLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: facePath,
            delegate,
          },
          runningMode: 'VIDEO',
          numFaces: 1,
          minFaceDetectionConfidence: 0.5,
          minFacePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });

      return Promise.all([
        createHand('GPU').catch(() => createHand('CPU')),
        createFace('GPU').catch(() => createFace('CPU')),
      ]);
    };

    try {
      let hand: HandLandmarker;
      let face: FaceLandmarker;

      try {
        [hand, face] = await loadSuite(cdnWasm, cdnHandModel, cdnFaceModel);
      } catch {
        [hand, face] = await loadSuite(localWasm, localHandModel, localFaceModel);
      }

      if (this.disposed) {
        hand.close();
        face.close();
        return;
      }
      this.handLandmarker = hand;
      this.faceLandmarker = face;
      this.modelsReady = true;
      void this.faceVerifier.init();
    } catch (err) {
      console.error('Failed to initialize MediaPipe models:', err);
    }
  }

  onVideoMetadataReady(): void {
    if (this.disposed) return;
    this.updateViewportMetrics();
    this.envPass.resize(this.viewW, this.viewH);
    this.snowPass.resize(this.canvas.width, this.canvas.height, this.dpr);
    this.beautyPass.onVideoMetadataReady(this.video, this.renderer);
  }

  setCrispMode(crisp: boolean): void {
    this.beautyPass.setCrispMode(crisp);
  }

  setCameraActive(active: boolean): void {
    this.cameraActive = active;
    if (!active) {
      this.faceAnchor.detected = false;
      this.handAnchor.detected = false;
      this.targetFaceMatched = false;
      this.faceVerifier.reset();
      this.swipeField.clear();
    }
  }

  getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  capturePhotoBlob(): Promise<Blob | null> {
    if (this.disposed) return Promise.resolve(null);
    return new Promise((resolve) => {
      this.pendingPhotoResolvers.push(resolve);
    });
  }

  start(): void {
    if (this.rafId !== null || this.disposed) return;
    this.lastFrameMs = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  resetTracking(): void {
    this.debouncer.reset();
    this.isGrabbing = false;
    this.targetFaceMatched = false;
    this.faceVerifier.reset();
    this.swipeField.clear();
    this.lastVideoTime = -1;
  }

  private loop = (nowMs: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;
    const tSec = nowMs * 0.001;
    this.material.uniforms.uTime.value = tSec;

    this.processVideoFrame(nowMs, dt);
    this.updateParticles(nowMs, tSec, dt);

    this.beautyPass.update(
      this.video,
      this.viewW,
      this.viewH,
      this.cameraActive,
      this.faceAnchor
    );
    this.envPass.update(tSec);
    this.snowPass.update(tSec, dt);

    // Composited WebGL render (captured cleanly by Photo & Video)
    this.renderer.clear();
    this.beautyPass.render(this.renderer);
    this.envPass.renderBackground(this.renderer);
    this.renderer.clearDepth();
    this.renderer.render(this.scene, this.camera);
    this.envPass.renderForeground(this.renderer);
    this.snowPass.render(this.renderer);

    if (this.pendingPhotoResolvers.length > 0) {
      const resolvers = this.pendingPhotoResolvers.splice(0);
      this.canvas.toBlob((blob) => {
        resolvers.forEach((resolve) => resolve(blob));
      }, 'image/png');
    }
  };

  private processVideoFrame(nowMs: number, dt: number): void {
    if (
      !this.cameraActive ||
      !this.modelsReady ||
      !this.handLandmarker ||
      !this.faceLandmarker ||
      this.video.readyState < 2 ||
      this.video.videoWidth === 0
    ) {
      return;
    }

    const videoTime = this.video.currentTime;
    if (videoTime === this.lastVideoTime) return;
    this.lastVideoTime = videoTime;

    let handResult: ReturnType<HandLandmarker['detectForVideo']>;
    let faceResult: ReturnType<FaceLandmarker['detectForVideo']>;
    try {
      handResult = this.handLandmarker.detectForVideo(this.video, nowMs);
      faceResult = this.faceLandmarker.detectForVideo(this.video, nowMs);
    } catch {
      return;
    }

    const primaryFace = faceResult.faceLandmarks?.[0];
    this.updateFaceAnchor(primaryFace, dt);
    this.targetFaceMatched = this.faceVerifier.update(
      this.video,
      primaryFace,
      nowMs
    );
    this.swipeField.update(
      handResult.landmarks,
      dt,
      nowMs,
      (lm, out) => this.landmarkToWorld(lm, out)
    );

    const kpCount = this.swipeField.collectScreenKeypoints(
      this.worldW,
      this.worldH,
      this.canvas.width,
      this.canvas.height,
      this.tmpKpSx,
      this.tmpKpSy,
      this.tmpKpVx,
      this.tmpKpVy
    );
    this.snowPass.applyHandSnowSwipe(
      this.tmpKpSx,
      this.tmpKpSy,
      this.tmpKpVx,
      this.tmpKpVy,
      kpCount,
      nowMs
    );

    const { gesture: rawGesture, handIndex } = pickBestHandGesture(
      handResult.landmarks,
      handResult.handednesses
    );

    const activeHand =
      handIndex >= 0 ? handResult.landmarks?.[handIndex] : handResult.landmarks?.[0];

    if (activeHand) {
      this.updateHandAnchor(activeHand, dt);
    } else {
      this.handAnchor.detected = false;
    }

    // State 2 (FORMED): Pinch-to-Grab & Move for floating objects
    const canGrabObject =
      this.fsmState === 'FORMED' &&
      (this.formedShape === 'TREE' ||
        this.formedShape === 'GIFT_BOX' ||
        this.formedShape === 'SNOWMAN');

    if (canGrabObject) {
      const pinch = detectPinchOnHands(handResult.landmarks, 0.05);
      if (pinch.pinching && pinch.landmark) {
        const pw = { x: 0, y: 0, z: 0 };
        this.landmarkToWorld(pinch.landmark, pw);
        const grabAlpha = expLerpFactor(16, dt);

        if (!this.isGrabbing) {
          const distToObj = Math.hypot(
            pw.x - this.objectPos.x,
            pw.y - this.objectPos.y
          );
          if (distToObj < this.objectScale * 1.45) {
            this.isGrabbing = true;
            this.lastPinchSeenMs = nowMs;
            this.grabOffset.set(
              this.objectPos.x - pw.x,
              this.objectPos.y - pw.y,
              0
            );
          }
        } else {
          this.lastPinchSeenMs = nowMs;
          this.objectPos.x = THREE.MathUtils.lerp(
            this.objectPos.x,
            pw.x + this.grabOffset.x,
            grabAlpha
          );
          this.objectPos.y = THREE.MathUtils.lerp(
            this.objectPos.y,
            pw.y + this.grabOffset.y,
            grabAlpha
          );
        }
      } else if (this.isGrabbing && nowMs - this.lastPinchSeenMs > 140) {
        this.isGrabbing = false;
      }
    } else {
      this.isGrabbing = false;
    }

    // Strict Finite State Machine gating before gesture debouncing
    // Open_Palm is universally accepted across ALL states (IDLE, FORMED, FALLING) to recall into BUBBLE
    let gatedGesture: GestureType = 'NONE';
    if (this.fsmState === 'IDLE') {
      gatedGesture = rawGesture === 'OPEN_PALM_UP' ? 'OPEN_PALM_UP' : 'NONE';
    } else if (this.fsmState === 'BUBBLE') {
      gatedGesture = rawGesture;
      if (rawGesture !== 'NONE') {
        this.lastBubbleActivityMs = nowMs;
      } else if (nowMs - this.lastBubbleActivityMs > 2000) {
        this.enterFalling(nowMs);
        this.debouncer.reset();
        return;
      }
    } else if (this.fsmState === 'FORMED') {
      if (!this.isGrabbing && (rawGesture === 'OPEN_PALM_UP' || rawGesture === 'PALM_DOWN')) {
        gatedGesture = rawGesture;
      }
    } else if (this.fsmState === 'FALLING') {
      gatedGesture = rawGesture === 'OPEN_PALM_UP' ? 'OPEN_PALM_UP' : 'NONE';
    }

    const { triggeredGesture } = this.debouncer.update(gatedGesture, nowMs);
    if (triggeredGesture) {
      this.handleFsmTransition(triggeredGesture, nowMs);
    }
  }

  private getBubbleRadius(): number {
    // ~155px radius on screen (between 140px-170px), slightly larger than the open hand
    const pxRadius = (155 / Math.max(1, this.viewH)) * this.worldH;
    return Math.max(pxRadius, this.handAnchor.scale * 0.92);
  }

  private enterBubble(nowMs: number): void {
    this.fsmState = 'BUBBLE';
    this.lastBubbleActivityMs = nowMs;
    this.isGrabbing = false;
    this.velocities.fill(0);
    if (this.handAnchor.detected) {
      this.objectPos.set(this.handAnchor.palmX, this.handAnchor.palmY, 0.14);
    }
    this.objectScale = this.getBubbleRadius();
    this.audio.playGather();
    this.debouncer.reset();
  }

  private handleFsmTransition(gesture: GestureType, nowMs: number): void {
    // Universal Open_Palm recall from ANY state (IDLE, FORMED, FALLING)
    if (gesture === 'OPEN_PALM_UP' && this.fsmState !== 'BUBBLE') {
      this.enterBubble(nowMs);
      return;
    }

    if (this.fsmState === 'BUBBLE') {
      if (gesture === 'PALM_DOWN') {
        this.enterFalling(nowMs);
        this.audio.playScatter();
        this.debouncer.reset();
        return;
      }

      if (gesture === 'THUMBS_UP') {
        this.fsmState = 'FORMED';
        this.formedShape = 'TREE';
        this.isGrabbing = false;
        if (this.handAnchor.detected) {
          this.objectPos.set(this.handAnchor.worldX, this.handAnchor.worldY, 0.14);
          this.objectScale = this.handAnchor.scale * 1.05;
        }
        this.audio.playChimeForGesture(gesture);
        this.debouncer.reset();
        return;
      }

      if (gesture === 'POINTING_UP') {
        this.fsmState = 'FORMED';
        this.formedShape = 'SNOWMAN';
        this.isGrabbing = false;
        if (this.handAnchor.detected) {
          this.objectPos.set(this.handAnchor.worldX, this.handAnchor.worldY, 0.14);
          this.objectScale = this.handAnchor.scale;
        }
        this.audio.playChimeForGesture(gesture);
        this.debouncer.reset();
        return;
      }

      if (gesture === 'OK_SIGN') {
        this.fsmState = 'FORMED';
        this.formedShape = 'GIFT_BOX';
        this.isGrabbing = false;
        this.okTimerSec = 0;
        this.giftPopped = false;
        this.objectPos.set(
          this.handAnchor.detected ? this.handAnchor.worldX * 0.35 : 0,
          -0.04,
          0.24
        );
        this.objectScale = Math.min(this.worldW, this.worldH) * 0.25;
        this.audio.playChimeForGesture(gesture);
        this.debouncer.reset();
        return;
      }

      if (gesture === 'ROCK_HORNS') {
        this.fsmState = 'FORMED';
        this.formedShape = 'SANTA_FACE';
        this.isGrabbing = false;
        this.audio.playChimeForGesture(gesture);
        this.debouncer.reset();
        return;
      }

      if (gesture === 'VICTORY') {
        this.fsmState = 'FORMED';
        this.formedShape = 'SLEIGH';
        this.isGrabbing = false;
        this.sleighElapsed = 0;
        this.audio.playChimeForGesture(gesture);
        this.debouncer.reset();
      }
      return;
    }

    if (this.fsmState === 'FORMED' && gesture === 'PALM_DOWN') {
      this.enterFalling(nowMs);
      this.audio.playScatter();
      this.debouncer.reset();
    }
  }

  private enterFalling(nowMs: number): void {
    this.fsmState = 'FALLING';
    this.isGrabbing = false;
    this.fallingStartMs = nowMs;

    const cx = this.objectPos.x;
    const cy = this.objectPos.y;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const i3 = i * 3;
      const dx = this.positions[i3] - cx;
      const dy = this.positions[i3 + 1] - cy;
      const ang = Math.atan2(dy, dx) + (Math.random() - 0.5) * 1.1;
      const scatter = 0.45 + Math.random() * 1.35;

      this.velocities[i3] = Math.cos(ang) * scatter;
      this.velocities[i3 + 1] = -0.35 - Math.random() * 0.95;
      this.velocities[i3 + 2] = (Math.random() - 0.5) * 0.9;
    }
  }

  private updateFaceAnchor(
    landmarks: Landmark3D[] | undefined,
    dt: number
  ): void {
    if (!landmarks || landmarks.length < 455) {
      this.faceAnchor.detected = false;
      return;
    }

    const pForehead = { x: 0, y: 0, z: 0 };
    const pChin = { x: 0, y: 0, z: 0 };
    const pNose = { x: 0, y: 0, z: 0 };
    const pLeftCheek = { x: 0, y: 0, z: 0 };
    const pRightCheek = { x: 0, y: 0, z: 0 };
    const pEyeA = { x: 0, y: 0, z: 0 };
    const pEyeB = { x: 0, y: 0, z: 0 };

    this.landmarkToWorld(landmarks[10], pForehead);
    this.landmarkToWorld(landmarks[152], pChin);
    this.landmarkToWorld(landmarks[1], pNose);
    this.landmarkToWorld(landmarks[234], pLeftCheek);
    this.landmarkToWorld(landmarks[454], pRightCheek);
    this.landmarkToWorld(landmarks[33], pEyeA);
    this.landmarkToWorld(landmarks[263], pEyeB);

    const uvCenter = { x: 0, y: 0 };
    const uvJawA = { x: 0, y: 0 };
    const uvJawB = { x: 0, y: 0 };
    const uvCheekA = { x: 0, y: 0 };
    const uvCheekB = { x: 0, y: 0 };
    const uvChin = { x: 0, y: 0 };
    const uvForehead = { x: 0, y: 0 };
    const uvEyeA1 = { x: 0, y: 0 };
    const uvEyeA2 = { x: 0, y: 0 };
    const uvEyeB1 = { x: 0, y: 0 };
    const uvEyeB2 = { x: 0, y: 0 };
    const uvAppleA1 = { x: 0, y: 0 };
    const uvAppleA2 = { x: 0, y: 0 };
    const uvAppleB1 = { x: 0, y: 0 };
    const uvAppleB2 = { x: 0, y: 0 };

    this.landmarkToScreenUv(landmarks[168], uvCenter);
    this.landmarkToScreenUv(landmarks[172], uvJawA);
    this.landmarkToScreenUv(landmarks[397], uvJawB);
    this.landmarkToScreenUv(landmarks[123], uvCheekA);
    this.landmarkToScreenUv(landmarks[352], uvCheekB);
    this.landmarkToScreenUv(landmarks[152], uvChin);
    this.landmarkToScreenUv(landmarks[10], uvForehead);
    this.landmarkToScreenUv(landmarks[33], uvEyeA1);
    this.landmarkToScreenUv(landmarks[133], uvEyeA2);
    this.landmarkToScreenUv(landmarks[362], uvEyeB1);
    this.landmarkToScreenUv(landmarks[263], uvEyeB2);
    this.landmarkToScreenUv(landmarks[50], uvAppleA1);
    this.landmarkToScreenUv(landmarks[118], uvAppleA2);
    this.landmarkToScreenUv(landmarks[280], uvAppleB1);
    this.landmarkToScreenUv(landmarks[347], uvAppleB2);

    const uvEyeA = {
      x: (uvEyeA1.x + uvEyeA2.x) * 0.5,
      y: (uvEyeA1.y + uvEyeA2.y) * 0.5,
    };
    const uvEyeB = {
      x: (uvEyeB1.x + uvEyeB2.x) * 0.5,
      y: (uvEyeB1.y + uvEyeB2.y) * 0.5,
    };
    const uvAppleA = {
      x: (uvAppleA1.x + uvAppleA2.x) * 0.5,
      y: (uvAppleA1.y + uvAppleA2.y) * 0.5,
    };
    const uvAppleB = {
      x: (uvAppleB1.x + uvAppleB2.x) * 0.5,
      y: (uvAppleB1.y + uvAppleB2.y) * 0.5,
    };

    const uvJawL = uvJawA.x < uvJawB.x ? uvJawA : uvJawB;
    const uvJawR = uvJawA.x < uvJawB.x ? uvJawB : uvJawA;
    const uvCheekL = uvCheekA.x < uvCheekB.x ? uvCheekA : uvCheekB;
    const uvCheekR = uvCheekA.x < uvCheekB.x ? uvCheekB : uvCheekA;
    const uvEyeL = uvEyeA.x < uvEyeB.x ? uvEyeA : uvEyeB;
    const uvEyeR = uvEyeA.x < uvEyeB.x ? uvEyeB : uvEyeA;
    const uvAppleL = uvAppleA.x < uvAppleB.x ? uvAppleA : uvAppleB;
    const uvAppleR = uvAppleA.x < uvAppleB.x ? uvAppleB : uvAppleA;

    const uvW = Math.max(0.06, Math.abs(uvCheekR.x - uvCheekL.x) * 1.12);
    const uvH = Math.max(0.08, Math.abs(uvForehead.y - uvChin.y));

    const eyeLeft = pEyeA.x < pEyeB.x ? pEyeA : pEyeB;
    const eyeRight = pEyeA.x < pEyeB.x ? pEyeB : pEyeA;

    const targetRoll = Math.atan2(
      eyeRight.y - eyeLeft.y,
      eyeRight.x - eyeLeft.x
    );

    const faceWidth = Math.max(
      0.35,
      Math.hypot(pRightCheek.x - pLeftCheek.x, pRightCheek.y - pLeftCheek.y)
    );

    const eyeSpan = Math.max(0.15, eyeRight.x - eyeLeft.x);
    const noseRatioX = (pNose.x - eyeLeft.x) / eyeSpan - 0.5;
    const targetYaw = THREE.MathUtils.clamp(noseRatioX * 1.4, -0.6, 0.6);

    const eyeMidY = (eyeLeft.y + eyeRight.y) * 0.5;
    const faceHeight = Math.max(0.35, Math.abs(pForehead.y - pChin.y));
    const noseDrop = (eyeMidY - pNose.y) / faceHeight;
    const targetPitch = THREE.MathUtils.clamp((noseDrop - 0.16) * 1.8, -0.4, 0.4);

    const cx = (pForehead.x + pChin.x) * 0.35 + pNose.x * 0.3;
    const cy = (pForehead.y + pChin.y) * 0.5;
    const cz = (pForehead.z + pChin.z) * 0.5;

    const posAlpha = this.faceAnchor.detected ? expLerpFactor(14, dt) : 1;
    const rotAlpha = this.faceAnchor.detected ? expLerpFactor(11, dt) : 1;

    this.faceAnchor.detected = true;
    this.faceAnchor.centerX = THREE.MathUtils.lerp(this.faceAnchor.centerX, cx, posAlpha);
    this.faceAnchor.centerY = THREE.MathUtils.lerp(this.faceAnchor.centerY, cy, posAlpha);
    this.faceAnchor.centerZ = THREE.MathUtils.lerp(this.faceAnchor.centerZ, cz, posAlpha);

    this.faceAnchor.noseX = THREE.MathUtils.lerp(this.faceAnchor.noseX, pNose.x, posAlpha);
    this.faceAnchor.noseY = THREE.MathUtils.lerp(this.faceAnchor.noseY, pNose.y, posAlpha);
    this.faceAnchor.noseZ = THREE.MathUtils.lerp(this.faceAnchor.noseZ, pNose.z, posAlpha);

    this.faceAnchor.foreheadX = THREE.MathUtils.lerp(this.faceAnchor.foreheadX, pForehead.x, posAlpha);
    this.faceAnchor.foreheadY = THREE.MathUtils.lerp(this.faceAnchor.foreheadY, pForehead.y, posAlpha);
    this.faceAnchor.foreheadZ = THREE.MathUtils.lerp(this.faceAnchor.foreheadZ, pForehead.z, posAlpha);

    this.faceAnchor.uvCenterX = THREE.MathUtils.lerp(this.faceAnchor.uvCenterX, (uvCenter.x + uvChin.x) * 0.5, posAlpha);
    this.faceAnchor.uvCenterY = THREE.MathUtils.lerp(this.faceAnchor.uvCenterY, (uvForehead.y + uvChin.y) * 0.5, posAlpha);
    this.faceAnchor.uvJawLeftX = THREE.MathUtils.lerp(this.faceAnchor.uvJawLeftX, uvJawL.x, posAlpha);
    this.faceAnchor.uvJawLeftY = THREE.MathUtils.lerp(this.faceAnchor.uvJawLeftY, uvJawL.y, posAlpha);
    this.faceAnchor.uvJawRightX = THREE.MathUtils.lerp(this.faceAnchor.uvJawRightX, uvJawR.x, posAlpha);
    this.faceAnchor.uvJawRightY = THREE.MathUtils.lerp(this.faceAnchor.uvJawRightY, uvJawR.y, posAlpha);
    this.faceAnchor.uvCheekLeftX = THREE.MathUtils.lerp(this.faceAnchor.uvCheekLeftX, uvCheekL.x, posAlpha);
    this.faceAnchor.uvCheekLeftY = THREE.MathUtils.lerp(this.faceAnchor.uvCheekLeftY, uvCheekL.y, posAlpha);
    this.faceAnchor.uvCheekRightX = THREE.MathUtils.lerp(this.faceAnchor.uvCheekRightX, uvCheekR.x, posAlpha);
    this.faceAnchor.uvCheekRightY = THREE.MathUtils.lerp(this.faceAnchor.uvCheekRightY, uvCheekR.y, posAlpha);
    this.faceAnchor.uvEyeLeftX = THREE.MathUtils.lerp(this.faceAnchor.uvEyeLeftX, uvEyeL.x, posAlpha);
    this.faceAnchor.uvEyeLeftY = THREE.MathUtils.lerp(this.faceAnchor.uvEyeLeftY, uvEyeL.y, posAlpha);
    this.faceAnchor.uvEyeRightX = THREE.MathUtils.lerp(this.faceAnchor.uvEyeRightX, uvEyeR.x, posAlpha);
    this.faceAnchor.uvEyeRightY = THREE.MathUtils.lerp(this.faceAnchor.uvEyeRightY, uvEyeR.y, posAlpha);
    this.faceAnchor.uvAppleLeftX = THREE.MathUtils.lerp(this.faceAnchor.uvAppleLeftX, uvAppleL.x, posAlpha);
    this.faceAnchor.uvAppleLeftY = THREE.MathUtils.lerp(this.faceAnchor.uvAppleLeftY, uvAppleL.y, posAlpha);
    this.faceAnchor.uvAppleRightX = THREE.MathUtils.lerp(this.faceAnchor.uvAppleRightX, uvAppleR.x, posAlpha);
    this.faceAnchor.uvAppleRightY = THREE.MathUtils.lerp(this.faceAnchor.uvAppleRightY, uvAppleR.y, posAlpha);
    this.faceAnchor.uvChinX = THREE.MathUtils.lerp(this.faceAnchor.uvChinX, uvChin.x, posAlpha);
    this.faceAnchor.uvChinY = THREE.MathUtils.lerp(this.faceAnchor.uvChinY, uvChin.y, posAlpha);
    this.faceAnchor.uvFaceWidth = THREE.MathUtils.lerp(this.faceAnchor.uvFaceWidth, uvW, posAlpha);
    this.faceAnchor.uvFaceHeight = THREE.MathUtils.lerp(this.faceAnchor.uvFaceHeight, uvH, posAlpha);

    this.faceAnchor.scale = THREE.MathUtils.lerp(this.faceAnchor.scale, faceWidth, posAlpha);
    this.faceAnchor.roll = lerpAngle(this.faceAnchor.roll, targetRoll, rotAlpha);
    this.faceAnchor.yaw = lerpAngle(this.faceAnchor.yaw, targetYaw, rotAlpha);
    this.faceAnchor.pitch = lerpAngle(this.faceAnchor.pitch, targetPitch, rotAlpha);
  }

  private updateHandAnchor(landmarks: Landmark3D[], dt: number): void {
    const pWrist = { x: 0, y: 0, z: 0 };
    const pMidMCP = { x: 0, y: 0, z: 0 };
    const pThumbIP = { x: 0, y: 0, z: 0 };
    const pIndexMCP = { x: 0, y: 0, z: 0 };

    this.landmarkToWorld(landmarks[0], pWrist);
    this.landmarkToWorld(landmarks[9], pMidMCP);
    this.landmarkToWorld(landmarks[3], pThumbIP);
    this.landmarkToWorld(landmarks[5], pIndexMCP);

    const handWorldSize = Math.hypot(
      pMidMCP.x - pWrist.x,
      pMidMCP.y - pWrist.y
    );
    const targetScale = THREE.MathUtils.clamp(handWorldSize * 1.95, 0.45, 1.35);

    const anchorX = (pIndexMCP.x + pThumbIP.x) * 0.5;
    const anchorY = Math.max(pIndexMCP.y, pThumbIP.y) + targetScale * 0.44;
    const anchorZ = 0.14;

    // Center palmX/palmY directly inside the open hand so the hollow Particle Bubble surrounds it
    const palmX = pWrist.x * 0.36 + pMidMCP.x * 0.64;
    const palmY = pWrist.y * 0.36 + pMidMCP.y * 0.64;
    const palmZ = 0.14;

    const alpha = this.handAnchor.detected ? expLerpFactor(14, dt) : 1;
    this.handAnchor.detected = true;
    this.handAnchor.worldX = THREE.MathUtils.lerp(this.handAnchor.worldX, anchorX, alpha);
    this.handAnchor.worldY = THREE.MathUtils.lerp(this.handAnchor.worldY, anchorY, alpha);
    this.handAnchor.worldZ = THREE.MathUtils.lerp(this.handAnchor.worldZ, anchorZ, alpha);
    this.handAnchor.palmX = THREE.MathUtils.lerp(this.handAnchor.palmX, palmX, alpha);
    this.handAnchor.palmY = THREE.MathUtils.lerp(this.handAnchor.palmY, palmY, alpha);
    this.handAnchor.palmZ = THREE.MathUtils.lerp(this.handAnchor.palmZ, palmZ, alpha);
    this.handAnchor.scale = THREE.MathUtils.lerp(this.handAnchor.scale, targetScale, alpha);
  }

  private updateParticles(nowMs: number, tSec: number, dt: number): void {
    // Only follow hand in BUBBLE state (FORMED objects remain locked unless pinched!)
    if (this.fsmState === 'BUBBLE' && this.handAnchor.detected) {
      const followAlpha = expLerpFactor(12, dt);
      this.objectPos.x = THREE.MathUtils.lerp(
        this.objectPos.x,
        this.handAnchor.palmX,
        followAlpha
      );
      this.objectPos.y = THREE.MathUtils.lerp(
        this.objectPos.y,
        this.handAnchor.palmY,
        followAlpha
      );
      this.objectPos.z = THREE.MathUtils.lerp(
        this.objectPos.z,
        this.handAnchor.palmZ,
        followAlpha
      );
      this.objectScale = THREE.MathUtils.lerp(
        this.objectScale,
        this.getBubbleRadius(),
        followAlpha
      );
    }

    if (this.fsmState === 'BUBBLE') {
      this.animateParticleBubble(tSec, dt);
    } else if (this.fsmState === 'FORMED') {
      switch (this.formedShape) {
        case 'TREE':
          this.animateTemplateFloating(this.treeTpl, tSec, dt, 0.35, false);
          break;
        case 'SNOWMAN':
          this.animateTemplateFloating(this.snowmanTpl, tSec, dt, 0.3, false);
          break;
        case 'GIFT_BOX':
          this.animateGiftBox(tSec, dt);
          break;
        case 'RUDOLPH':
          this.animateRudolphFace(tSec, dt);
          break;
        case 'SANTA_FACE':
          this.animateSantaFace(tSec, dt);
          break;
        case 'SLEIGH':
          this.animateFlyingSleigh(tSec, dt);
          break;
      }
    } else if (this.fsmState === 'FALLING') {
      this.animateGravityFalling(nowMs, tSec, dt);
    } else if (this.targetFaceMatched && this.faceAnchor.detected) {
      this.animateLoveTextFace(tSec, dt);
    } else {
      this.animateAmbientSnow(tSec, dt);
    }

    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
  }

  private animateAmbientSnow(tSec: number, dt: number): void {
    const colLerp = expLerpFactor(3.8, dt);
    const halfW = this.worldW * 0.58;
    const halfH = this.worldH * 0.6;
    const repRadius = (105 / Math.max(1, this.viewH)) * this.worldH;
    const damp = Math.exp(-3.2 * dt);

    this.swipeField.applyRepulsion(
      this.positions,
      this.velocities,
      PARTICLE_COUNT,
      repRadius,
      dt
    );

    this.material.uniforms.uOpacity.value = THREE.MathUtils.lerp(
      this.material.uniforms.uOpacity.value,
      0.95,
      colLerp
    );

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const i3 = i * 3;
      const ph = this.phases[i];

      this.positions[i3] +=
        (Math.sin(tSec * 0.85 + ph) * 0.13 + this.velocities[i3]) * dt;
      this.positions[i3 + 1] +=
        (-this.snowSpeeds[i] + this.velocities[i3 + 1]) * dt;
      this.positions[i3 + 2] +=
        (Math.cos(tSec * 0.65 + ph) * 0.04 + this.velocities[i3 + 2]) * dt;

      this.velocities[i3] *= damp;
      this.velocities[i3 + 1] *= damp;
      this.velocities[i3 + 2] *= damp;

      if (this.positions[i3 + 1] < -halfH) {
        this.positions[i3 + 1] = halfH;
        this.positions[i3] = (Math.random() - 0.5) * this.worldW * 1.12;
        this.velocities[i3] = 0;
        this.velocities[i3 + 1] = 0;
        this.velocities[i3 + 2] = 0;
      } else if (this.positions[i3 + 1] > halfH * 1.25) {
        this.positions[i3 + 1] = -halfH;
      }

      if (this.positions[i3] > halfW) this.positions[i3] = -halfW;
      if (this.positions[i3] < -halfW) this.positions[i3] = halfW;

      this.colors[i3] += (this.snowColors[i3] - this.colors[i3]) * colLerp;
      this.colors[i3 + 1] +=
        (this.snowColors[i3 + 1] - this.colors[i3 + 1]) * colLerp;
      this.colors[i3 + 2] +=
        (this.snowColors[i3 + 2] - this.colors[i3 + 2]) * colLerp;
      this.sizes[i] += (this.snowSizes[i] - this.sizes[i]) * colLerp;
    }
  }

  private animateGravityFalling(nowMs: number, tSec: number, dt: number): void {
    const elapsed = (nowMs - this.fallingStartMs) / 1000;
    const gravity = 3.2;
    const repRadius = (105 / Math.max(1, this.viewH)) * this.worldH;

    this.swipeField.applyRepulsion(
      this.positions,
      this.velocities,
      PARTICLE_COUNT,
      repRadius,
      dt
    );

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const i3 = i * 3;
      const ph = this.phases[i];

      this.velocities[i3 + 1] -= gravity * dt;
      this.velocities[i3] += Math.sin(tSec * 5.2 + ph) * 0.8 * dt;
      this.velocities[i3 + 2] += Math.cos(tSec * 4.0 + ph) * 0.32 * dt;

      this.positions[i3] += this.velocities[i3] * dt;
      this.positions[i3 + 1] += this.velocities[i3 + 1] * dt;
      this.positions[i3 + 2] += this.velocities[i3 + 2] * dt;

      this.sizes[i] = Math.max(0.55, this.sizes[i] * (1 - dt * 0.2));
    }

    this.material.uniforms.uOpacity.value = THREE.MathUtils.clamp(
      1.0 * (1 - elapsed / 3.1),
      0.14,
      1.0
    );

    if (elapsed >= 3.0) {
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const i3 = i * 3;
        this.velocities[i3] = 0;
        this.velocities[i3 + 1] = 0;
        this.velocities[i3 + 2] = 0;
        if (this.positions[i3 + 1] < -this.worldH * 0.58) {
          this.positions[i3] = (Math.random() - 0.5) * this.worldW * 1.12;
          this.positions[i3 + 1] = this.worldH * (0.55 + Math.random() * 0.55);
          this.positions[i3 + 2] = (Math.random() - 0.5) * 1.4;
        }
      }
      this.fsmState = 'IDLE';
      this.debouncer.reset();
    }
  }

  private animateParticleBubble(tSec: number, dt: number): void {
    const posLerp = expLerpFactor(10.5, dt);
    const colLerp = expLerpFactor(9.0, dt);
    // Slightly translucent shell so the hand remains clearly visible inside the hollow bubble
    this.material.uniforms.uOpacity.value = THREE.MathUtils.lerp(
      this.material.uniforms.uOpacity.value,
      0.74,
      colLerp
    );

    const ax = this.objectPos.x;
    const ay = this.objectPos.y;
    const az = this.objectPos.z;
    const radius = this.objectScale;

    this.tmpEuler.set(Math.sin(tSec * 0.55) * 0.16, tSec * 0.45, 0, 'YXZ');
    this.tmpMat.makeRotationFromEuler(this.tmpEuler);
    const m = this.tmpMat.elements;

    const tplPos = this.bubbleTpl.positions;
    const tplCol = this.bubbleTpl.colors;
    const tplSz = this.bubbleTpl.sizes;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const i3 = i * 3;
      const ux = tplPos[i3];
      const uy = tplPos[i3 + 1];
      const uz = tplPos[i3 + 2];

      // Subtle organic soap-bubble breathing wave along the hollow outer shell
      const wave =
        1.0 +
        0.052 * Math.sin(tSec * 2.2 + ux * 3.8 + uy * 2.9) +
        0.03 * Math.cos(tSec * 1.6 + uz * 4.1);
      const r = radius * wave;

      const lx = ux * r;
      const ly = uy * r;
      const lz = uz * r;

      const tx = ax + m[0] * lx + m[4] * ly + m[8] * lz;
      const ty = ay + m[1] * lx + m[5] * ly + m[9] * lz;
      const tz = az + m[2] * lx + m[6] * ly + m[10] * lz;

      this.positions[i3] += (tx - this.positions[i3]) * posLerp;
      this.positions[i3 + 1] += (ty - this.positions[i3 + 1]) * posLerp;
      this.positions[i3 + 2] += (tz - this.positions[i3 + 2]) * posLerp;

      this.colors[i3] += (tplCol[i3] - this.colors[i3]) * colLerp;
      this.colors[i3 + 1] += (tplCol[i3 + 1] - this.colors[i3 + 1]) * colLerp;
      this.colors[i3 + 2] += (tplCol[i3 + 2] - this.colors[i3 + 2]) * colLerp;
      this.sizes[i] += (tplSz[i] - this.sizes[i]) * colLerp;
    }
  }

  private animateTemplateFloating(
    tpl: ShapeTemplate,
    tSec: number,
    dt: number,
    spinSpeed: number,
    continuousSpin: boolean
  ): void {
    const posLerp = expLerpFactor(this.isGrabbing ? 16 : 9.5, dt);
    const colLerp = expLerpFactor(9.0, dt);
    this.material.uniforms.uOpacity.value = THREE.MathUtils.lerp(
      this.material.uniforms.uOpacity.value,
      1.0,
      colLerp
    );

    const ax = this.objectPos.x;
    const ay = this.objectPos.y + Math.sin(tSec * 2.4) * 0.025;
    const az = this.objectPos.z;
    const scale = this.objectScale;

    const rotY = continuousSpin
      ? tSec * spinSpeed
      : Math.sin(tSec * 1.15) * spinSpeed;
    const cosY = Math.cos(rotY);
    const sinY = Math.sin(rotY);

    const tplPos = tpl.positions;
    const tplCol = tpl.colors;
    const tplSz = tpl.sizes;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const i3 = i * 3;
      const lx = tplPos[i3] * scale;
      const ly = tplPos[i3 + 1] * scale;
      const lz = tplPos[i3 + 2] * scale;

      const tx = ax + (lx * cosY + lz * sinY);
      const ty = ay + ly;
      const tz = az + (-lx * sinY + lz * cosY);

      this.positions[i3] += (tx - this.positions[i3]) * posLerp;
      this.positions[i3 + 1] += (ty - this.positions[i3 + 1]) * posLerp;
      this.positions[i3 + 2] += (tz - this.positions[i3 + 2]) * posLerp;

      this.colors[i3] += (tplCol[i3] - this.colors[i3]) * colLerp;
      this.colors[i3 + 1] += (tplCol[i3 + 1] - this.colors[i3 + 1]) * colLerp;
      this.colors[i3 + 2] += (tplCol[i3 + 2] - this.colors[i3 + 2]) * colLerp;
      this.sizes[i] += (tplSz[i] - this.sizes[i]) * colLerp;
    }
  }

  private animateGiftBox(tSec: number, dt: number): void {
    if (!this.isGrabbing) {
      this.okTimerSec += dt;
    }

    const t = this.okTimerSec;
    if (t >= 2.2) {
      this.formedShape = 'RUDOLPH';
      this.animateRudolphFace(tSec, dt);
      return;
    }

    const posLerp = expLerpFactor(this.isGrabbing ? 16 : 12.5, dt);
    const colLerp = expLerpFactor(10.0, dt);
    this.material.uniforms.uOpacity.value = THREE.MathUtils.lerp(
      this.material.uniforms.uOpacity.value,
      1.0,
      colLerp
    );

    if (t >= 0.85 && !this.giftPopped) {
      this.giftPopped = true;
      this.audio.playPopBurst();
    }

    const boxScale = this.objectScale;
    const wobble =
      t < 0.6 && t > 0.35 ? Math.sin((t - 0.35) * 26) * 0.04 : 0;

    // Box orientation: slow turn in phase 1, hold angled cleanly toward camera while hinging open
    const boxYaw = t < 0.6 ? t * 0.75 : 0.45 + (t - 0.6) * 0.12;
    this.tmpEuler.set(0.24 + wobble, boxYaw, 0, 'YXZ');
    this.tmpMat.makeRotationFromEuler(this.tmpEuler);
    const bm = this.tmpMat.elements;

    // Lid hinge rotation (0.6s -> 1.5s): 0 deg -> 115 deg backward around top-back edge
    const hingeU = THREE.MathUtils.clamp((t - 0.6) / 0.9, 0, 1);
    const hingeEase = 1 - Math.pow(1 - hingeU, 3);
    const hingeAngle = -hingeEase * THREE.MathUtils.degToRad(115);
    const cosH = Math.cos(hingeAngle);
    const sinH = Math.sin(hingeAngle);
    const hingeY = 0.24;
    const hingeZ = -0.455;

    // Face anchor transform for Stage 3 (1.3s -> 2.2s) ascent into Reindeer Antlers + Red Nose
    this.tmpEuler.set(
      this.faceAnchor.pitch,
      this.faceAnchor.yaw,
      this.faceAnchor.roll,
      'YXZ'
    );
    this.tmpMat.makeRotationFromEuler(this.tmpEuler);
    const fm = this.tmpMat.elements;

    const faceSc = this.faceAnchor.scale * 1.04;
    const fcx = this.faceAnchor.centerX;
    const fcy = this.faceAnchor.centerY;
    const fcz = this.faceAnchor.centerZ;
    const nx = this.faceAnchor.noseX;
    const ny = this.faceAnchor.noseY;
    const nz = this.faceAnchor.noseZ + 0.08;

    const gPos = this.giftTpl.positions;
    const gCol = this.giftTpl.colors;
    const gSz = this.giftTpl.sizes;
    const gMeta = this.giftTpl.meta;

    const rPos = this.rudolphTpl.positions;
    const rCol = this.rudolphTpl.colors;
    const rSz = this.rudolphTpl.sizes;
    const rMeta = this.rudolphTpl.meta;

    const boxBeamOriginX = this.objectPos.x;
    const boxBeamOriginY = this.objectPos.y + 0.14 * boxScale;
    const boxBeamOriginZ = this.objectPos.z;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const i3 = i * 3;
      const gm = gMeta[i];

      // Compute open-box local coordinate (with slow hinged lid)
      let lx = gPos[i3];
      let ly = gPos[i3 + 1];
      let lz = gPos[i3 + 2];

      if (gm === META_GIFT_LID) {
        const dy = ly - hingeY;
        const dz = lz - hingeZ;
        ly = hingeY + (dy * cosH - dz * sinH);
        lz = hingeZ + (dy * sinH + dz * cosH);
      } else if (gm === META_GIFT_SPARK) {
        const sparkLift = t > 0.7 ? (t - 0.7) * 0.45 : 0;
        ly += Math.sin(tSec * 3.8 + this.phases[i]) * 0.04 + sparkLift;
      }

      const sx = lx * boxScale;
      const sy = ly * boxScale;
      const sz = lz * boxScale;

      const boxX = this.objectPos.x + bm[0] * sx + bm[4] * sy + bm[8] * sz;
      const boxY = this.objectPos.y + bm[1] * sx + bm[5] * sy + bm[9] * sz;
      const boxZ = this.objectPos.z + bm[2] * sx + bm[6] * sy + bm[10] * sz;

      // Compute face-target coordinate on Reindeer Antlers + Red Nose
      let faceX = 0;
      let faceY = 0;
      let faceZ = 0;
      if (rMeta[i] === META_NOSE) {
        const ns = faceSc * 0.84;
        faceX = nx + rPos[i3] * ns;
        faceY = ny + rPos[i3 + 1] * ns;
        faceZ = nz + rPos[i3 + 2] * ns;
      } else {
        const fx = rPos[i3] * faceSc;
        const fy = rPos[i3 + 1] * faceSc;
        const fz = rPos[i3 + 2] * faceSc;
        faceX = fcx + fm[0] * fx + fm[4] * fy + fm[8] * fz;
        faceY = fcy + fm[1] * fx + fm[5] * fy + fm[9] * fz;
        faceZ = fcz + fm[2] * fx + fm[6] * fy + fm[10] * fz;
      }

      // Staggered Golden Light Beam & Particle Ascent (1.3s -> 2.2s)
      const isEarlyBeam = gm === META_GIFT_SPARK || rMeta[i] === META_NOSE;
      const startT = isEarlyBeam
        ? 1.28 + ((i % 40) / 40) * 0.22
        : 1.46 + (i / PARTICLE_COUNT) * 0.34;
      const rawAscent = THREE.MathUtils.clamp((t - startT) / 0.48, 0, 1);

      let tx = boxX;
      let ty = boxY;
      let tz = boxZ;
      let tr = gCol[i3];
      let tg = gCol[i3 + 1];
      let tb = gCol[i3 + 2];
      let ts = gSz[i];

      if (rawAscent > 0) {
        const p = rawAscent * rawAscent * (3 - 2 * rawAscent);
        const origX = isEarlyBeam ? boxBeamOriginX : boxX;
        const origY = isEarlyBeam ? boxBeamOriginY : boxY;
        const origZ = isEarlyBeam ? boxBeamOriginZ : boxZ;

        // Rising golden spiral beam arc between open box & face
        const beamEnv = Math.sin(p * Math.PI);
        const spiralAng = p * 5.2 + this.phases[i];
        const spiralRad = beamEnv * 0.22;

        tx =
          THREE.MathUtils.lerp(origX, faceX, p) +
          Math.cos(spiralAng) * spiralRad;
        ty =
          THREE.MathUtils.lerp(origY, faceY, p) +
          beamEnv * 0.12;
        tz =
          THREE.MathUtils.lerp(origZ, faceZ, p) +
          Math.sin(spiralAng) * spiralRad * 0.6;

        // Warm golden beam glow mid-flight, settling into final antler/nose colors
        const goldMix = beamEnv * 0.85;
        const baseR = THREE.MathUtils.lerp(gCol[i3], rCol[i3], p);
        const baseG = THREE.MathUtils.lerp(gCol[i3 + 1], rCol[i3 + 1], p);
        const baseB = THREE.MathUtils.lerp(gCol[i3 + 2], rCol[i3 + 2], p);
        tr = THREE.MathUtils.lerp(baseR, 0.99, goldMix);
        tg = THREE.MathUtils.lerp(baseG, 0.82, goldMix);
        tb = THREE.MathUtils.lerp(baseB, 0.26, goldMix);
        ts = THREE.MathUtils.lerp(gSz[i], rSz[i], p) + beamEnv * 0.16;
      }

      this.positions[i3] += (tx - this.positions[i3]) * posLerp;
      this.positions[i3 + 1] += (ty - this.positions[i3 + 1]) * posLerp;
      this.positions[i3 + 2] += (tz - this.positions[i3 + 2]) * posLerp;

      this.colors[i3] += (tr - this.colors[i3]) * colLerp;
      this.colors[i3 + 1] += (tg - this.colors[i3 + 1]) * colLerp;
      this.colors[i3 + 2] += (tb - this.colors[i3 + 2]) * colLerp;
      this.sizes[i] += (ts - this.sizes[i]) * colLerp;
    }
  }

  private animateRudolphFace(tSec: number, dt: number): void {
    const posLerp = expLerpFactor(12.0, dt);
    const colLerp = expLerpFactor(9.0, dt);
    this.material.uniforms.uOpacity.value = THREE.MathUtils.lerp(
      this.material.uniforms.uOpacity.value,
      1.0,
      colLerp
    );

    const sc = this.faceAnchor.scale * 1.04;
    const cx = this.faceAnchor.centerX;
    const cy = this.faceAnchor.centerY;
    const cz = this.faceAnchor.centerZ;

    this.tmpEuler.set(
      this.faceAnchor.pitch,
      this.faceAnchor.yaw,
      this.faceAnchor.roll,
      'YXZ'
    );
    this.tmpMat.makeRotationFromEuler(this.tmpEuler);
    const m = this.tmpMat.elements;

    const tplPos = this.rudolphTpl.positions;
    const tplCol = this.rudolphTpl.colors;
    const tplSz = this.rudolphTpl.sizes;
    const tplMeta = this.rudolphTpl.meta;

    const nosePulse = 1 + Math.sin(tSec * 6.0) * 0.08;
    const nx = this.faceAnchor.noseX;
    const ny = this.faceAnchor.noseY;
    const nz = this.faceAnchor.noseZ + 0.08;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const i3 = i * 3;
      const meta = tplMeta[i];
      let tx = 0;
      let ty = 0;
      let tz = 0;

      if (meta === META_NOSE) {
        const ns = sc * 0.84 * nosePulse;
        tx = nx + tplPos[i3] * ns;
        ty = ny + tplPos[i3 + 1] * ns;
        tz = nz + tplPos[i3 + 2] * ns;
      } else {
        const lx = tplPos[i3] * sc;
        let ly = tplPos[i3 + 1] * sc;
        const lz = tplPos[i3 + 2] * sc;
        if (meta !== META_ANTLER) {
          ly += Math.sin(tSec * 2.6 + this.phases[i]) * 0.035;
        }
        tx = cx + m[0] * lx + m[4] * ly + m[8] * lz;
        ty = cy + m[1] * lx + m[5] * ly + m[9] * lz;
        tz = cz + m[2] * lx + m[6] * ly + m[10] * lz;
      }

      this.positions[i3] += (tx - this.positions[i3]) * posLerp;
      this.positions[i3 + 1] += (ty - this.positions[i3 + 1]) * posLerp;
      this.positions[i3 + 2] += (tz - this.positions[i3 + 2]) * posLerp;

      this.colors[i3] += (tplCol[i3] - this.colors[i3]) * colLerp;
      this.colors[i3 + 1] += (tplCol[i3 + 1] - this.colors[i3 + 1]) * colLerp;
      this.colors[i3 + 2] += (tplCol[i3 + 2] - this.colors[i3 + 2]) * colLerp;
      this.sizes[i] += (tplSz[i] - this.sizes[i]) * colLerp;
    }
  }

  private animateSantaFace(tSec: number, dt: number): void {
    const posLerp = expLerpFactor(12.0, dt);
    const colLerp = expLerpFactor(9.0, dt);
    this.material.uniforms.uOpacity.value = THREE.MathUtils.lerp(
      this.material.uniforms.uOpacity.value,
      1.0,
      colLerp
    );

    const sc = this.faceAnchor.scale * 1.05;
    const cx = this.faceAnchor.centerX;
    const cy = this.faceAnchor.centerY;
    const cz = this.faceAnchor.centerZ;

    this.tmpEuler.set(
      this.faceAnchor.pitch,
      this.faceAnchor.yaw,
      this.faceAnchor.roll,
      'YXZ'
    );
    this.tmpMat.makeRotationFromEuler(this.tmpEuler);
    const m = this.tmpMat.elements;

    const tplPos = this.santaTpl.positions;
    const tplCol = this.santaTpl.colors;
    const tplSz = this.santaTpl.sizes;
    const tplMeta = this.santaTpl.meta;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const i3 = i * 3;
      const lx = tplPos[i3] * sc;
      let ly = tplPos[i3 + 1] * sc;
      const lz = tplPos[i3 + 2] * sc;

      if (tplMeta[i] !== 0) {
        ly += Math.sin(tSec * 2.2 + this.phases[i]) * 0.035;
      }

      const tx = cx + m[0] * lx + m[4] * ly + m[8] * lz;
      const ty = cy + m[1] * lx + m[5] * ly + m[9] * lz;
      const tz = cz + m[2] * lx + m[6] * ly + m[10] * lz;

      this.positions[i3] += (tx - this.positions[i3]) * posLerp;
      this.positions[i3 + 1] += (ty - this.positions[i3 + 1]) * posLerp;
      this.positions[i3 + 2] += (tz - this.positions[i3 + 2]) * posLerp;

      this.colors[i3] += (tplCol[i3] - this.colors[i3]) * colLerp;
      this.colors[i3 + 1] += (tplCol[i3 + 1] - this.colors[i3 + 1]) * colLerp;
      this.colors[i3 + 2] += (tplCol[i3 + 2] - this.colors[i3 + 2]) * colLerp;
      this.sizes[i] += (tplSz[i] - this.sizes[i]) * colLerp;
    }
  }

  private animateLoveTextFace(tSec: number, dt: number): void {
    const posLerp = expLerpFactor(9.5, dt);
    const colLerp = expLerpFactor(8.5, dt);
    this.material.uniforms.uOpacity.value = THREE.MathUtils.lerp(
      this.material.uniforms.uOpacity.value,
      1.0,
      colLerp
    );

    const sc = THREE.MathUtils.clamp(this.faceAnchor.scale * 0.92, 0.55, 1.35);
    const cx = this.faceAnchor.foreheadX;
    const cy =
      Math.min(this.worldH * 0.36, this.faceAnchor.foreheadY + sc * 0.52) +
      Math.sin(tSec * 2.2) * 0.025;
    const cz = this.faceAnchor.foreheadZ + 0.1;

    this.tmpEuler.set(
      THREE.MathUtils.clamp(this.faceAnchor.pitch * 0.35, -0.18, 0.18),
      THREE.MathUtils.clamp(this.faceAnchor.yaw * 0.35, -0.22, 0.22),
      THREE.MathUtils.clamp(this.faceAnchor.roll * 0.55, -0.25, 0.25),
      'YXZ'
    );
    this.tmpMat.makeRotationFromEuler(this.tmpEuler);
    const m = this.tmpMat.elements;

    const tplPos = this.loveTextTpl.positions;
    const tplCol = this.loveTextTpl.colors;
    const tplSz = this.loveTextTpl.sizes;
    const tplMeta = this.loveTextTpl.meta;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const i3 = i * 3;
      const lx = tplPos[i3] * sc;
      let ly = tplPos[i3 + 1] * sc;
      const lz = tplPos[i3 + 2] * sc;

      if (tplMeta[i] === META_AURA) {
        ly += Math.sin(tSec * 2.8 + this.phases[i]) * 0.045;
      }

      const tx = cx + m[0] * lx + m[4] * ly + m[8] * lz;
      const ty = cy + m[1] * lx + m[5] * ly + m[9] * lz;
      const tz = cz + m[2] * lx + m[6] * ly + m[10] * lz;

      this.positions[i3] += (tx - this.positions[i3]) * posLerp;
      this.positions[i3 + 1] += (ty - this.positions[i3 + 1]) * posLerp;
      this.positions[i3 + 2] += (tz - this.positions[i3 + 2]) * posLerp;

      this.colors[i3] += (tplCol[i3] - this.colors[i3]) * colLerp;
      this.colors[i3 + 1] += (tplCol[i3 + 1] - this.colors[i3 + 1]) * colLerp;
      this.colors[i3 + 2] += (tplCol[i3 + 2] - this.colors[i3 + 2]) * colLerp;
      this.sizes[i] += (tplSz[i] - this.sizes[i]) * colLerp;
    }
  }

  private animateFlyingSleigh(tSec: number, dt: number): void {
    this.sleighElapsed += dt;
    const posLerp = expLerpFactor(16.0, dt);
    const colLerp = expLerpFactor(9.5, dt);
    this.material.uniforms.uOpacity.value = THREE.MathUtils.lerp(
      this.material.uniforms.uOpacity.value,
      1.0,
      colLerp
    );

    const arcBaseY = this.faceAnchor.detected
      ? Math.min(
          this.worldH * 0.35,
          this.faceAnchor.foreheadY + this.faceAnchor.scale * 0.62
        )
      : this.worldH * 0.22;
    const arcBaseX = this.faceAnchor.detected ? this.faceAnchor.centerX * 0.35 : 0;

    const evalArc = (theta: number): [number, number, number] => [
      arcBaseX + Math.sin(theta) * (this.worldW * 0.34),
      arcBaseY + Math.sin(theta * 2) * 0.14 + Math.cos(theta) * 0.12,
      Math.cos(theta) * 0.55 + 0.22,
    ];

    const theta = this.sleighElapsed * 1.1;
    const [sx, sy, sz] = evalArc(theta);
    const [nx, ny, nz] = evalArc(theta + 0.03);

    const dx = nx - sx;
    const dy = ny - sy;
    const dz = nz - sz;

    const yaw = Math.atan2(-dz, dx);
    const pitch = Math.atan2(dy, Math.hypot(dx, dz));
    const bank = Math.sin(theta) * 0.22;

    this.tmpEuler.set(bank, yaw, pitch, 'YXZ');
    this.tmpMat.makeRotationFromEuler(this.tmpEuler);
    const m = this.tmpMat.elements;

    const sleighScale = Math.min(this.worldW, this.worldH) * 0.24;

    // Dual runner world tail anchors for continuous stardust emission
    const tailXLocal = -0.84 * sleighScale;
    const tailYLocal = -0.24 * sleighScale;
    const tailZOff = 0.16 * sleighScale;
    const tailLeftX = sx + m[0] * tailXLocal + m[4] * tailYLocal + m[8] * tailZOff;
    const tailLeftY = sy + m[1] * tailXLocal + m[5] * tailYLocal + m[9] * tailZOff;
    const tailLeftZ = sz + m[2] * tailXLocal + m[6] * tailYLocal + m[10] * tailZOff;
    const tailRightX = sx + m[0] * tailXLocal + m[4] * tailYLocal - m[8] * tailZOff;
    const tailRightY = sy + m[1] * tailXLocal + m[5] * tailYLocal - m[9] * tailZOff;
    const tailRightZ = sz + m[2] * tailXLocal + m[6] * tailYLocal - m[10] * tailZOff;

    // Articulated 4-Leg Galloping Kinematics
    const gallop = this.sleighElapsed * 9.5;
    const angFL = Math.sin(gallop) * 0.72;
    const angFR = Math.sin(gallop + 0.55) * 0.72;
    const angBL = Math.sin(gallop + Math.PI + 0.15) * 0.68;
    const angBR = Math.sin(gallop + Math.PI + 0.7) * 0.68;

    const cosFL = Math.cos(angFL);
    const sinFL = Math.sin(angFL);
    const cosFR = Math.cos(angFR);
    const sinFR = Math.sin(angFR);
    const cosBL = Math.cos(angBL);
    const sinBL = Math.sin(angBL);
    const cosBR = Math.cos(angBR);
    const sinBR = Math.sin(angBR);

    const bodyBobY = Math.sin(gallop * 2) * 0.018;
    const bodyPitch = Math.sin(gallop) * 0.065;
    const cosBP = Math.cos(bodyPitch);
    const sinBP = Math.sin(bodyPitch);

    const headBobAngle = Math.sin(gallop - 0.55) * 0.13;
    const cosHB = Math.cos(headBobAngle);
    const sinHB = Math.sin(headBobAngle);

    const tplPos = this.sleighTpl.positions;
    const tplCol = this.sleighTpl.colors;
    const tplSz = this.sleighTpl.sizes;
    const tplMeta = this.sleighTpl.meta;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const i3 = i * 3;
      const meta = tplMeta[i];

      if (meta === META_TRAIL) {
        this.trailAges[i] += dt;
        if (this.trailAges[i] >= this.trailLifetimes[i]) {
          this.trailAges[i] = 0;
          const useLeft = (i & 1) === 0;
          this.positions[i3] = (useLeft ? tailLeftX : tailRightX) + (Math.random() - 0.5) * 0.05;
          this.positions[i3 + 1] = (useLeft ? tailLeftY : tailRightY) + (Math.random() - 0.5) * 0.05;
          this.positions[i3 + 2] = (useLeft ? tailLeftZ : tailRightZ) + (Math.random() - 0.5) * 0.05;

          this.velocities[i3] = -dx * 2.5 + (Math.random() - 0.5) * 0.3;
          this.velocities[i3 + 1] = -0.15 + (Math.random() - 0.5) * 0.24;
          this.velocities[i3 + 2] = -dz * 2.5 + (Math.random() - 0.5) * 0.24;
        } else {
          this.positions[i3] += this.velocities[i3] * dt;
          this.positions[i3 + 1] +=
            (this.velocities[i3 + 1] + Math.sin(tSec * 4 + this.phases[i]) * 0.06) *
            dt;
          this.positions[i3 + 2] += this.velocities[i3 + 2] * dt;
          this.velocities[i3] *= 0.96;
          this.velocities[i3 + 2] *= 0.96;
        }

        const lifeRatio = 1 - this.trailAges[i] / this.trailLifetimes[i];
        this.colors[i3] += (tplCol[i3] - this.colors[i3]) * colLerp;
        this.colors[i3 + 1] += (tplCol[i3 + 1] - this.colors[i3 + 1]) * colLerp;
        this.colors[i3 + 2] += (tplCol[i3 + 2] - this.colors[i3 + 2]) * colLerp;
        this.sizes[i] = tplSz[i] * Math.max(0.25, lifeRatio);
        continue;
      }

      let lx = tplPos[i3];
      let ly = tplPos[i3 + 1];
      const lz = tplPos[i3 + 2];

      if (meta === META_REINDEER_BODY) {
        const dxB = lx - 0.52;
        const dyB = ly - 0.07;
        lx = 0.52 + dxB * cosBP - dyB * sinBP;
        ly = 0.07 + dxB * sinBP + dyB * cosBP + bodyBobY;
      } else if (meta === META_REINDEER_HEAD) {
        const dxH = lx - 0.64;
        const dyH = ly - 0.11;
        lx = 0.64 + dxH * cosHB - dyH * sinHB;
        ly = 0.11 + dxH * sinHB + dyH * cosHB + bodyBobY * 1.25;
      } else if (meta === META_REINS) {
        const flexT = THREE.MathUtils.clamp((lx + 0.22) / 0.78, 0, 1);
        ly += bodyBobY * flexT + Math.sin(gallop + flexT * 2.2) * 0.018 * flexT;
      } else if (meta === META_LEG_FL || meta === META_LEG_FR) {
        const c = meta === META_LEG_FL ? cosFL : cosFR;
        const s = meta === META_LEG_FL ? sinFL : sinFR;
        const dxL = lx - 0.64;
        const dyL = ly - 0.06;
        lx = 0.64 + dxL * c - dyL * s;
        ly = 0.06 + dxL * s + dyL * c + bodyBobY;
      } else if (meta === META_LEG_BL || meta === META_LEG_BR) {
        const c = meta === META_LEG_BL ? cosBL : cosBR;
        const s = meta === META_LEG_BL ? sinBL : sinBR;
        const dxL = lx - 0.39;
        const dyL = ly - 0.01;
        lx = 0.39 + dxL * c - dyL * s;
        ly = 0.01 + dxL * s + dyL * c + bodyBobY;
      } else if (meta !== META_SLEIGH) {
        // Fallback safety
        ly += 0;
      }

      const slx = lx * sleighScale;
      const sly = ly * sleighScale;
      const slz = lz * sleighScale;

      const tx = sx + m[0] * slx + m[4] * sly + m[8] * slz;
      const ty = sy + m[1] * slx + m[5] * sly + m[9] * slz;
      const tz = sz + m[2] * slx + m[6] * sly + m[10] * slz;

      this.positions[i3] += (tx - this.positions[i3]) * posLerp;
      this.positions[i3 + 1] += (ty - this.positions[i3 + 1]) * posLerp;
      this.positions[i3 + 2] += (tz - this.positions[i3 + 2]) * posLerp;

      this.colors[i3] += (tplCol[i3] - this.colors[i3]) * colLerp;
      this.colors[i3 + 1] += (tplCol[i3 + 1] - this.colors[i3 + 1]) * colLerp;
      this.colors[i3 + 2] += (tplCol[i3 + 2] - this.colors[i3 + 2]) * colLerp;
      this.sizes[i] += (tplSz[i] - this.sizes[i]) * colLerp;
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('resize', this.handleResize);
    this.handLandmarker?.close();
    this.faceLandmarker?.close();
    this.faceVerifier.dispose();
    this.beautyPass.dispose();
    this.envPass.dispose();
    this.snowPass.dispose();
    this.spriteTexture.dispose();
    this.geometry.dispose();
    this.material.dispose();
    this.renderer.dispose();
  }
}
