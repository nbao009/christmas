import * as THREE from 'three';
import type { FaceAnchor } from './types';

const BG_VERTEX_SHADER = `
  varying vec2 vScreenUv;
  void main() {
    vScreenUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/**
 * Renders the mirrored object-fit:cover webcam texture with a 60 FPS Korean/TikTok-style beauty pass:
 * 1. Refined V-line jawline & lower-cheek slimming (~7%) + subtle eye enlarging (~3.5%)
 * 2. 8-tap edge-preserving bilateral skin smoothing + smart skin-tone mask
 * 3. Natural rosy-fair midtone lift (+10%) & low-radius soft-focus dewy halation
 * 4. Soft feathered peach-pink cheek blush + warm holiday grading & vignette
 */
const BG_FRAGMENT_SHADER = `
  precision highp float;

  uniform sampler2D uVideoTex;
  uniform vec2 uVideoSize;
  uniform vec2 uViewSize;
  uniform float uCameraActive;
  uniform float uCrispMode;

  uniform float uFaceDetected;
  uniform vec2 uFaceCenter;
  uniform vec2 uJawLeft;
  uniform vec2 uJawRight;
  uniform vec2 uCheekLeft;
  uniform vec2 uCheekRight;
  uniform vec2 uEyeLeft;
  uniform vec2 uEyeRight;
  uniform vec2 uAppleLeft;
  uniform vec2 uAppleRight;
  uniform vec2 uChin;
  uniform vec2 uFaceRadii;

  varying vec2 vScreenUv;

  vec2 screenToVideoUv(vec2 screenUv) {
    float viewAspect = uViewSize.x / max(1.0, uViewSize.y);
    float videoAspect = uVideoSize.x / max(1.0, uVideoSize.y);

    vec2 uv = screenUv;
    if (viewAspect > videoAspect) {
      float scale = videoAspect / viewAspect;
      uv.y = (uv.y - 0.5) * scale + 0.5;
    } else {
      float scale = viewAspect / videoAspect;
      uv.x = (uv.x - 0.5) * scale + 0.5;
    }
    uv.x = 1.0 - uv.x;
    return uv;
  }

  vec2 liquifyPull(vec2 p, vec2 anchor, vec2 target, float radius, float strength) {
    vec2 diff = p - anchor;
    float dist = length(diff);
    if (dist >= radius || radius <= 0.0001) return p;

    float norm = 1.0 - dist / radius;
    float falloff = norm * norm * (3.0 - 2.0 * norm);
    vec2 dir = normalize(target - anchor);
    return p - dir * (radius * strength * falloff);
  }

  vec2 eyeEnlarge(vec2 p, vec2 eyeCenter, float radius, float strength) {
    vec2 diff = p - eyeCenter;
    float dist = length(diff);
    if (dist >= radius || radius <= 0.0001) return p;

    float norm = 1.0 - dist / radius;
    float falloff = norm * norm;
    return p - diff * (strength * falloff);
  }

  // Soft-light blend helper for natural cheek blush
  vec3 softLight(vec3 base, vec3 blend) {
    return mix(
      2.0 * base * blend + base * base * (1.0 - 2.0 * blend),
      sqrt(max(base, vec3(0.0))) * (2.0 * blend - 1.0) + 2.0 * base * (1.0 - blend),
      step(0.5, blend)
    );
  }

  // Smart skin-tone probability mask (protects hair, clothes, & background)
  float computeSkinMask(vec3 rgb) {
    float cb = -0.1687 * rgb.r - 0.3313 * rgb.g + 0.5000 * rgb.b + 0.5;
    float cr =  0.5000 * rgb.r - 0.4187 * rgb.g - 0.0813 * rgb.b + 0.5;
    float mCr = smoothstep(0.495, 0.535, cr) * (1.0 - smoothstep(0.655, 0.71, cr));
    float mCb = smoothstep(0.355, 0.395, cb) * (1.0 - smoothstep(0.505, 0.55, cb));
    return mCr * mCb;
  }

  void main() {
    if (uCameraActive < 0.5) {
      float grad = clamp(1.0 - length(vScreenUv - vec2(0.5, 0.65)) * 1.1, 0.0, 1.0);
      vec3 nightCol = mix(vec3(0.02, 0.03, 0.08), vec3(0.067, 0.098, 0.21), grad);
      gl_FragColor = vec4(nightCol, 1.0);
      return;
    }

    float aspect = uViewSize.x / max(1.0, uViewSize.y);
    vec2 p = vec2(vScreenUv.x * aspect, vScreenUv.y);

    float eyeRadius = 0.04;
    vec2 eyeLIso = vec2(0.0);
    vec2 eyeRIso = vec2(0.0);
    float faceW = 0.16;

    if (uFaceDetected > 0.5 && uCrispMode < 0.5) {
      faceW = max(0.08, uFaceRadii.x * aspect);
      vec2 centerIso = vec2(uFaceCenter.x * aspect, uFaceCenter.y);
      vec2 jawLIso = vec2(uJawLeft.x * aspect, uJawLeft.y);
      vec2 jawRIso = vec2(uJawRight.x * aspect, uJawRight.y);
      vec2 cheekLIso = vec2(uCheekLeft.x * aspect, uCheekLeft.y);
      vec2 cheekRIso = vec2(uCheekRight.x * aspect, uCheekRight.y);
      vec2 chinIso = vec2(uChin.x * aspect, uChin.y);
      eyeLIso = vec2(uEyeLeft.x * aspect, uEyeLeft.y);
      eyeRIso = vec2(uEyeRight.x * aspect, uEyeRight.y);

      // Refined V-line jawline & lower-cheek slimming (~6-7%)
      p = liquifyPull(p, jawLIso, centerIso, faceW * 0.44, 0.068);
      p = liquifyPull(p, jawRIso, centerIso, faceW * 0.44, 0.068);
      p = liquifyPull(p, cheekLIso, centerIso, faceW * 0.38, 0.052);
      p = liquifyPull(p, cheekRIso, centerIso, faceW * 0.38, 0.052);
      p = liquifyPull(p, chinIso, centerIso, faceW * 0.30, 0.036);

      // Subtle ~3.5% eye enlarging around both eyes
      eyeRadius = faceW * 0.145;
      p = eyeEnlarge(p, eyeLIso, eyeRadius, 0.035);
      p = eyeEnlarge(p, eyeRIso, eyeRadius, 0.035);
    }

    vec2 warpedScreenUv = vec2(p.x / aspect, p.y);
    vec2 videoUv = clamp(screenToVideoUv(warpedScreenUv), 0.001, 0.999);
    vec3 col = texture2D(uVideoTex, videoUv).rgb;

    if (uFaceDetected > 0.5 && uCrispMode < 0.5) {
      vec2 delta = (warpedScreenUv - uFaceCenter) / max(vec2(0.05), uFaceRadii);
      float ovalDist = length(delta);
      float faceMask = smoothstep(0.98, 0.42, ovalDist);

      if (faceMask > 0.01) {
        // Protect crispness inside eyes/brows
        float dEyeL = length(p - eyeLIso) / max(0.01, eyeRadius * 0.96);
        float dEyeR = length(p - eyeRIso) / max(0.01, eyeRadius * 0.96);
        float eyeProtect = max(smoothstep(1.0, 0.35, dEyeL), smoothstep(1.0, 0.35, dEyeR));

        float skinProb = computeSkinMask(col);

        // Tight 1.0-1.35px bilateral skin kernel: zero multi-pixel smear
        vec2 texel1 = 0.75 / max(vec2(1.0), uVideoSize);
        vec2 texel2 = 1.35 / max(vec2(1.0), uVideoSize);

        vec3 n1 = texture2D(uVideoTex, clamp(videoUv + vec2(texel1.x, texel1.y), 0.001, 0.999)).rgb;
        vec3 n2 = texture2D(uVideoTex, clamp(videoUv + vec2(-texel1.x, texel1.y), 0.001, 0.999)).rgb;
        vec3 n3 = texture2D(uVideoTex, clamp(videoUv + vec2(texel1.x, -texel1.y), 0.001, 0.999)).rgb;
        vec3 n4 = texture2D(uVideoTex, clamp(videoUv + vec2(-texel1.x, -texel1.y), 0.001, 0.999)).rgb;

        vec3 f1 = texture2D(uVideoTex, clamp(videoUv + vec2(texel2.x, 0.0), 0.001, 0.999)).rgb;
        vec3 f2 = texture2D(uVideoTex, clamp(videoUv - vec2(texel2.x, 0.0), 0.001, 0.999)).rgb;
        vec3 f3 = texture2D(uVideoTex, clamp(videoUv + vec2(0.0, texel2.y), 0.001, 0.999)).rgb;
        vec3 f4 = texture2D(uVideoTex, clamp(videoUv - vec2(0.0, texel2.y), 0.001, 0.999)).rgb;

        // Preserve high-frequency hair, brow, lash, lip, and contour details
        float edgeL1 = length(n1 - n4) + length(n2 - n3);
        float detailKeep = exp(-edgeL1 * 28.0);
        float skinOnly = smoothstep(0.18, 0.75, skinProb);
        float smoothZone = faceMask * skinOnly * (1.0 - eyeProtect * 0.94) * detailKeep;

        float w1 = exp(-dot(n1 - col, n1 - col) * 165.0);
        float w2 = exp(-dot(n2 - col, n2 - col) * 165.0);
        float w3 = exp(-dot(n3 - col, n3 - col) * 165.0);
        float w4 = exp(-dot(n4 - col, n4 - col) * 165.0);
        float w5 = exp(-dot(f1 - col, f1 - col) * 185.0) * 0.55;
        float w6 = exp(-dot(f2 - col, f2 - col) * 185.0) * 0.55;
        float w7 = exp(-dot(f3 - col, f3 - col) * 185.0) * 0.55;
        float w8 = exp(-dot(f4 - col, f4 - col) * 185.0) * 0.55;

        float wSum = 1.0 + w1 + w2 + w3 + w4 + w5 + w6 + w7 + w8;
        vec3 bilateral = (col + n1 * w1 + n2 * w2 + n3 * w3 + n4 * w4 + f1 * w5 + f2 * w6 + f3 * w7 + f4 * w8) / wSum;

        col = mix(col, bilateral, smoothZone * 0.36);

        // Radiant rosy-fair midtone lift + pixel-crisp dewy highlight polish (no neighbor blur)
        float toneMask = faceMask * (0.2 + 0.8 * skinProb);
        vec3 fairLift = pow(max(col, vec3(0.0)), vec3(0.90)) * vec3(1.022, 0.996, 1.005);
        col = mix(col, clamp(fairLift, 0.0, 1.0), toneMask * 0.52);

        float luma = dot(col, vec3(0.299, 0.587, 0.114));
        float hiMask = smoothstep(0.45, 0.92, luma) * toneMask;
        col = clamp(col + vec3(0.015, 0.011, 0.013) * hiMask, 0.0, 1.0);

        // Subtle eye brightening / clarity lift
        if (eyeProtect > 0.05) {
          vec3 brightEye = clamp(col * 1.07 + vec3(0.014), 0.0, 1.0);
          col = mix(col, brightEye, eyeProtect * 0.42);
        }

        // Ultra-soft feathered peach-pink cheek blush (~0.14 opacity) on cheek apples
        vec2 appleLIso = vec2(uAppleLeft.x * aspect, uAppleLeft.y);
        vec2 appleRIso = vec2(uAppleRight.x * aspect, uAppleRight.y);
        vec2 blushRad = vec2(faceW * 0.21, faceW * 0.155);

        vec2 dBL = (p - appleLIso) / blushRad;
        vec2 dBR = (p - appleRIso) / blushRad;
        float rBL = dot(dBL, dBL);
        float rBR = dot(dBR, dBR);
        float blushMask = (exp(-rBL * 2.5) * smoothstep(1.2, 0.0, rBL) +
                           exp(-rBR * 2.5) * smoothstep(1.2, 0.0, rBR)) * (0.4 + 0.6 * skinProb);

        vec3 peachBlush = vec3(0.98, 0.54, 0.52);
        vec3 blushed = mix(col * peachBlush * 1.15, softLight(col, peachBlush), 0.68);
        col = mix(col, clamp(blushed, 0.0, 1.0), clamp(blushMask, 0.0, 1.0) * 0.14);
      }
    }

    // Crisp 1px axial luminance unsharp-mask across video so hair, eyes, and contours stay HD
    vec2 sharpStep = 1.0 / max(vec2(1.0), uVideoSize);
    vec3 sL = texture2D(uVideoTex, clamp(videoUv - vec2(sharpStep.x, 0.0), 0.001, 0.999)).rgb;
    vec3 sR = texture2D(uVideoTex, clamp(videoUv + vec2(sharpStep.x, 0.0), 0.001, 0.999)).rgb;
    vec3 sU = texture2D(uVideoTex, clamp(videoUv + vec2(0.0, sharpStep.y), 0.001, 0.999)).rgb;
    vec3 sD = texture2D(uVideoTex, clamp(videoUv - vec2(0.0, sharpStep.y), 0.001, 0.999)).rgb;
    vec3 rawCenter = texture2D(uVideoTex, videoUv).rgb;
    vec3 crossAvg = (sL + sR + sU + sD) * 0.25;
    float sharpStrength = mix(0.18, 0.24, step(0.5, uCrispMode));
    float sharpDelta = clamp(dot(rawCenter - crossAvg, vec3(0.299, 0.587, 0.114)), -0.075, 0.075);
    col = clamp(col + vec3(sharpDelta * sharpStrength), 0.0, 1.0);

    // Warm golden-amber cinematic holiday color grade + soft festive radial vignette
    vec3 warmShadows = col * vec3(1.02, 0.98, 0.91);
    vec3 warmHighlights = mix(
      col,
      col * vec3(1.05, 1.01, 0.92) + vec3(0.016, 0.010, 0.0),
      smoothstep(0.35, 0.95, dot(col, vec3(0.3, 0.59, 0.11)))
    );
    col = mix(warmShadows, warmHighlights, 0.62);

    vec2 vigUv = vScreenUv - vec2(0.5);
    float vigDist = length(vec2(vigUv.x * 1.05, vigUv.y));
    float vig = smoothstep(0.40, 0.94, vigDist);
    col = mix(col, col * vec3(0.46, 0.34, 0.28), vig * 0.45);

    gl_FragColor = vec4(col, 1.0);
  }
`;

function applyLinearTextureParams(
  renderer: THREE.WebGLRenderer,
  tex: THREE.Texture
): void {
  renderer.initTexture(tex);
  const gl = renderer.getContext();
  const props = renderer.properties.get(tex) as { __webglTexture?: WebGLTexture };
  if (props?.__webglTexture) {
    gl.bindTexture(gl.TEXTURE_2D, props.__webglTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }
}

export class VideoBeautyPass {
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.OrthographicCamera;
  private readonly material: THREE.ShaderMaterial;
  private readonly mesh: THREE.Mesh;
  private readonly placeholderTex: THREE.DataTexture;
  private videoTex: THREE.VideoTexture | null = null;

  constructor(_video: HTMLVideoElement) {
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.placeholderTex = new THREE.DataTexture(
      new Uint8Array([0, 0, 0, 255]),
      1,
      1,
      THREE.RGBAFormat
    );
    this.placeholderTex.minFilter = THREE.LinearFilter;
    this.placeholderTex.magFilter = THREE.LinearFilter;
    this.placeholderTex.generateMipmaps = false;
    this.placeholderTex.needsUpdate = true;

    this.material = new THREE.ShaderMaterial({
      vertexShader: BG_VERTEX_SHADER,
      fragmentShader: BG_FRAGMENT_SHADER,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uVideoTex: { value: this.placeholderTex },
        uVideoSize: { value: new THREE.Vector2(1920, 1080) },
        uViewSize: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
        uCameraActive: { value: 0 },
        uCrispMode: { value: 0 },
        uFaceDetected: { value: 0 },
        uFaceCenter: { value: new THREE.Vector2(0.5, 0.5) },
        uJawLeft: { value: new THREE.Vector2(0.42, 0.58) },
        uJawRight: { value: new THREE.Vector2(0.58, 0.58) },
        uCheekLeft: { value: new THREE.Vector2(0.41, 0.52) },
        uCheekRight: { value: new THREE.Vector2(0.59, 0.52) },
        uEyeLeft: { value: new THREE.Vector2(0.44, 0.54) },
        uEyeRight: { value: new THREE.Vector2(0.56, 0.54) },
        uAppleLeft: { value: new THREE.Vector2(0.43, 0.47) },
        uAppleRight: { value: new THREE.Vector2(0.57, 0.47) },
        uChin: { value: new THREE.Vector2(0.5, 0.65) },
        uFaceRadii: { value: new THREE.Vector2(0.14, 0.22) },
      },
    });

    const geo = new THREE.PlaneGeometry(2, 2);
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }

  onVideoMetadataReady(video: HTMLVideoElement, renderer: THREE.WebGLRenderer): void {
    if (video.videoWidth <= 0 || video.videoHeight <= 0) return;

    this.videoTex?.dispose();
    const tex = new THREE.VideoTexture(video);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;

    this.videoTex = tex;
    this.material.uniforms.uVideoTex.value = tex;
    this.material.uniforms.uVideoSize.value.set(video.videoWidth, video.videoHeight);
    applyLinearTextureParams(renderer, tex);
  }

  setCrispMode(crisp: boolean): void {
    this.material.uniforms.uCrispMode.value = crisp ? 1 : 0;
  }

  update(
    video: HTMLVideoElement,
    viewW: number,
    viewH: number,
    cameraActive: boolean,
    face: FaceAnchor
  ): void {
    const u = this.material.uniforms;
    u.uViewSize.value.set(viewW, viewH);
    const hasVideoFrame =
      cameraActive &&
      this.videoTex !== null &&
      video.readyState >= 2 &&
      video.videoWidth > 0 &&
      video.videoHeight > 0;
    u.uCameraActive.value = hasVideoFrame ? 1 : 0;

    if (video.videoWidth > 0 && video.videoHeight > 0) {
      u.uVideoSize.value.set(video.videoWidth, video.videoHeight);
    }

    if (face.detected) {
      u.uFaceDetected.value = 1;
      u.uFaceCenter.value.set(face.uvCenterX, face.uvCenterY);
      u.uJawLeft.value.set(face.uvJawLeftX, face.uvJawLeftY);
      u.uJawRight.value.set(face.uvJawRightX, face.uvJawRightY);
      u.uCheekLeft.value.set(face.uvCheekLeftX, face.uvCheekLeftY);
      u.uCheekRight.value.set(face.uvCheekRightX, face.uvCheekRightY);
      u.uEyeLeft.value.set(face.uvEyeLeftX, face.uvEyeLeftY);
      u.uEyeRight.value.set(face.uvEyeRightX, face.uvEyeRightY);
      u.uAppleLeft.value.set(face.uvAppleLeftX, face.uvAppleLeftY);
      u.uAppleRight.value.set(face.uvAppleRightX, face.uvAppleRightY);
      u.uChin.value.set(face.uvChinX, face.uvChinY);
      u.uFaceRadii.value.set(face.uvFaceWidth * 0.6, face.uvFaceHeight * 0.62);
    } else {
      u.uFaceDetected.value = 0;
    }
  }

  render(renderer: THREE.WebGLRenderer): void {
    renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.videoTex?.dispose();
    this.placeholderTex.dispose();
  }
}
