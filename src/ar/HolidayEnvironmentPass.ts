import * as THREE from 'three';

const ENV_VERTEX = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/**
 * Minimal, clean background atmospheric pass:
 * A few soft, blurry golden fairy-light bokeh circles gently pulsing in the background.
 */
const BG_BOKEH_FRAGMENT = `
  precision highp float;
  uniform float uTime;
  uniform vec2 uViewSize;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  void main() {
    float aspect = uViewSize.x / max(1.0, uViewSize.y);
    vec2 p = vec2(vUv.x * aspect, vUv.y);

    vec3 accum = vec3(0.0);
    float alphaAccum = 0.0;

    // 9 soft out-of-focus warm golden bokeh circles
    for (int i = 0; i < 9; i++) {
      float fi = float(i);
      float seedA = hash(vec2(fi, 1.3));
      float seedB = hash(vec2(fi, 7.9));
      float seedC = hash(vec2(fi, 13.7));

      float angle = fi * 0.698 + uTime * (0.012 + seedA * 0.015);
      float ringR = 0.36 + seedB * 0.38;
      vec2 center = vec2(
        0.5 * aspect + cos(angle) * ringR * aspect * 0.85,
        0.5 + sin(angle * 1.12) * ringR * 0.72
      );
      center.y += sin(uTime * 0.3 + fi) * 0.025;

      float radius = 0.048 + seedC * 0.062;
      float d = length(p - center);
      float bokeh = smoothstep(radius, radius * 0.25, d);
      float pulse = 0.45 + 0.55 * sin(uTime * (0.9 + seedA * 0.8) + fi * 2.3);
      float weight = bokeh * bokeh * pulse;

      vec3 warmCol = mix(vec3(1.0, 0.82, 0.38), vec3(1.0, 0.66, 0.28), seedB);
      accum += warmCol * weight * 0.14;
      alphaAccum += weight * 0.12;
    }

    gl_FragColor = vec4(accum, clamp(alphaAccum, 0.0, 0.32));
  }
`;

/**
 * Minimal, clean foreground atmospheric pass:
 * Fine, subtle ambient snow particles drifting slowly across the full-bleed frame.
 */
const FG_SNOW_FRAGMENT = `
  precision highp float;
  uniform float uTime;
  uniform vec2 uViewSize;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453);
  }

  void main() {
    float aspect = uViewSize.x / max(1.0, uViewSize.y);
    float alpha = 0.0;

    for (int j = 0; j < 16; j++) {
      float fj = float(j);
      float sx = hash(vec2(fj, 3.1));
      float sy = hash(vec2(fj, 9.7));
      float spd = 0.024 + hash(vec2(fj, 5.5)) * 0.022;

      float px = fract(sx + sin(uTime * 0.38 + fj) * 0.028);
      float py = fract(sy - uTime * spd);
      vec2 dVec = vec2((vUv.x - px) * aspect, vUv.y - py);
      float d = length(dVec);
      float r = 0.0028 + hash(vec2(fj, 11.2)) * 0.0024;
      float flake = smoothstep(r, r * 0.3, d) * 0.34;
      alpha = max(alpha, flake);
    }

    if (alpha < 0.01) discard;
    gl_FragColor = vec4(0.91, 0.96, 1.0, alpha);
  }
`;

export class HolidayEnvironmentPass {
  private readonly bgScene: THREE.Scene;
  private readonly fgScene: THREE.Scene;
  private readonly camera: THREE.OrthographicCamera;

  private readonly bgMat: THREE.ShaderMaterial;
  private readonly bgMesh: THREE.Mesh;

  private readonly fgMat: THREE.ShaderMaterial;
  private readonly fgMesh: THREE.Mesh;

  constructor(viewW: number, viewH: number) {
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.bgScene = new THREE.Scene();
    this.bgMat = new THREE.ShaderMaterial({
      vertexShader: ENV_VERTEX,
      fragmentShader: BG_BOKEH_FRAGMENT,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uViewSize: { value: new THREE.Vector2(viewW, viewH) },
      },
    });
    this.bgMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.bgMat);
    this.bgMesh.frustumCulled = false;
    this.bgScene.add(this.bgMesh);

    this.fgScene = new THREE.Scene();
    this.fgMat = new THREE.ShaderMaterial({
      vertexShader: ENV_VERTEX,
      fragmentShader: FG_SNOW_FRAGMENT,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: {
        uTime: { value: 0 },
        uViewSize: { value: new THREE.Vector2(viewW, viewH) },
      },
    });
    this.fgMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.fgMat);
    this.fgMesh.frustumCulled = false;
    this.fgScene.add(this.fgMesh);
  }

  resize(viewW: number, viewH: number): void {
    this.bgMat.uniforms.uViewSize.value.set(viewW, viewH);
    this.fgMat.uniforms.uViewSize.value.set(viewW, viewH);
  }

  update(tSec: number): void {
    this.bgMat.uniforms.uTime.value = tSec;
    this.fgMat.uniforms.uTime.value = tSec;
  }

  renderBackground(renderer: THREE.WebGLRenderer): void {
    renderer.render(this.bgScene, this.camera);
  }

  renderForeground(renderer: THREE.WebGLRenderer): void {
    renderer.render(this.fgScene, this.camera);
  }

  dispose(): void {
    this.bgMesh.geometry.dispose();
    this.bgMat.dispose();
    this.fgMesh.geometry.dispose();
    this.fgMat.dispose();
  }
}
