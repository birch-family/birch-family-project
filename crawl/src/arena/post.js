// The glow and film look, from pinball/src/render/post.js.
// Lightweight HDR bloom + ACES tonemap + vignette/flash composite.
// Scene renders into a multisampled half-float target; a mip chain of separable blurs builds the
// glow; one final pass composites and converts to sRGB. Falls back to direct rendering on 'low'.

import * as THREE from '../../vendor/three.module.min.js';

const FS_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const BRIGHT_FRAG = /* glsl */ `
uniform sampler2D tDiffuse; uniform float uThreshold; uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tDiffuse, vUv + uTexel * vec2(-0.5, -0.5)).rgb
         + texture2D(tDiffuse, vUv + uTexel * vec2( 0.5, -0.5)).rgb
         + texture2D(tDiffuse, vUv + uTexel * vec2(-0.5,  0.5)).rgb
         + texture2D(tDiffuse, vUv + uTexel * vec2( 0.5,  0.5)).rgb;
  c *= 0.25;
  float l = max(c.r, max(c.g, c.b));
  float soft = clamp(l - uThreshold + 0.5, 0.0, 1.0);
  soft = soft * soft * 0.5;
  float w = max(soft, l - uThreshold) / max(l, 1e-4);
  // firefly clamp: a pinpoint highlight can't feed an outsized, flickering halo into the bloom
  gl_FragColor = vec4(min(c * w, vec3(6.0)), 1.0);
}`;

const BLUR_FRAG = /* glsl */ `
uniform sampler2D tDiffuse; uniform vec2 uDir;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tDiffuse, vUv).rgb * 0.2270270270;
  c += texture2D(tDiffuse, vUv + uDir * 1.3846153846).rgb * 0.3162162162;
  c += texture2D(tDiffuse, vUv - uDir * 1.3846153846).rgb * 0.3162162162;
  c += texture2D(tDiffuse, vUv + uDir * 3.2307692308).rgb * 0.0702702703;
  c += texture2D(tDiffuse, vUv - uDir * 3.2307692308).rgb * 0.0702702703;
  gl_FragColor = vec4(c, 1.0);
}`;

const COMPOSITE_FRAG = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tB0; uniform sampler2D tB1; uniform sampler2D tB2; uniform sampler2D tB3; uniform sampler2D tB4;
uniform float uLevels; uniform float uStrength; uniform float uExposure;
uniform float uFlash; uniform vec3 uFlashColor; uniform float uVignette; uniform float uAberration; uniform float uLetterbox;
uniform float uAspect;
varying vec2 vUv;
vec3 aces(vec3 x) {
  const float a = 2.51; const float b = 0.03; const float c = 2.43; const float d = 0.59; const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}
vec3 toSRGB(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}
void main() {
  vec2 d = vUv - 0.5;
  vec3 col;
  if (uAberration > 0.0005) {
    vec2 off = d * uAberration;
    col = vec3(texture2D(tScene, vUv + off).r, texture2D(tScene, vUv).g, texture2D(tScene, vUv - off).b);
  } else {
    col = texture2D(tScene, vUv).rgb;
  }
  vec3 bloom = texture2D(tB0, vUv).rgb * 0.55;
  if (uLevels > 1.5) bloom += texture2D(tB1, vUv).rgb * 0.75;
  if (uLevels > 2.5) bloom += texture2D(tB2, vUv).rgb * 0.9;
  if (uLevels > 3.5) bloom += texture2D(tB3, vUv).rgb * 1.0;
  if (uLevels > 4.5) bloom += texture2D(tB4, vUv).rgb * 1.1;
  col += bloom * uStrength;
  col *= uExposure;
  col = aces(col);
  col += uFlashColor * uFlash;
  float v = 1.0 - dot(d * vec2(uAspect * 0.55, 1.0), d * vec2(uAspect * 0.55, 1.0)) * uVignette;
  col *= clamp(v, 0.0, 1.0);
  col = toSRGB(clamp(col, 0.0, 1.0));
  float lb = uLetterbox * 0.11;
  if (vUv.y < lb || vUv.y > 1.0 - lb) col = vec3(0.0);
  gl_FragColor = vec4(col, 1.0);
}`;

export class PostFX {
  constructor(renderer, quality) {
    this.renderer = renderer;
    this.enabled = quality !== 'low';
    this.levels = quality === 'high' ? 5 : 4;
    this.scene = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.scene.add(this.quad);
    this.params = { strength: 0.9, threshold: 1.0, exposure: 1.0, flash: 0, flashColor: new THREE.Color(1, 1, 1), vignette: 0.9, aberration: 0, letterbox: 0 };

    const gl = renderer.getContext();
    const canHalf = renderer.capabilities.isWebGL2 && (renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float'));
    this.type = canHalf ? THREE.HalfFloatType : THREE.UnsignedByteType;
    if (!canHalf) this.params.threshold = 0.82;
    this.maxSamples = renderer.capabilities.isWebGL2 ? Math.min(4, gl.getParameter(gl.MAX_SAMPLES) || 0) : 0;
    this.samples = this.maxSamples;

    this.matBright = new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader: BRIGHT_FRAG, uniforms: { tDiffuse: { value: null }, uThreshold: { value: 1 }, uTexel: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false });
    this.matBlur = new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader: BLUR_FRAG, uniforms: { tDiffuse: { value: null }, uDir: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false });
    this.matComp = new THREE.ShaderMaterial({
      vertexShader: FS_VERT,
      fragmentShader: COMPOSITE_FRAG,
      uniforms: {
        tScene: { value: null }, tB0: { value: null }, tB1: { value: null }, tB2: { value: null }, tB3: { value: null }, tB4: { value: null },
        uLevels: { value: this.levels }, uStrength: { value: 1 }, uExposure: { value: 1 }, uFlash: { value: 0 }, uFlashColor: { value: new THREE.Color() },
        uVignette: { value: 0.9 }, uAberration: { value: 0 }, uLetterbox: { value: 0 }, uAspect: { value: 1 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.targets = null;
  }

  /** Change the cost/look trade-off live: glow on/off, glow mip levels, MSAA samples. */
  configure({ post = true, levels = 4, samples = 4 } = {}) {
    this.enabled = post;
    this.levels = levels;
    this.samples = Math.min(samples, this.maxSamples);
    this.matComp.uniforms.uLevels.value = levels;
    // targets are rebuilt by the setSize() call that follows
  }

  setSize(w, h) {
    this.w = w;
    this.h = h;
    this.dispose();
    if (!this.enabled) return;
    const opts = { type: this.type, depthBuffer: false };
    this.rtScene = new THREE.WebGLRenderTarget(w, h, { type: this.type, samples: this.samples, depthBuffer: true });
    this.mips = [];
    let mw = Math.max(2, Math.floor(w / 2)), mh = Math.max(2, Math.floor(h / 2));
    for (let i = 0; i < this.levels; i += 1) {
      this.mips.push({ a: new THREE.WebGLRenderTarget(mw, mh, opts), b: new THREE.WebGLRenderTarget(mw, mh, opts), w: mw, h: mh });
      mw = Math.max(2, Math.floor(mw / 2));
      mh = Math.max(2, Math.floor(mh / 2));
    }
    this.w = w;
    this.h = h;
  }

  dispose() {
    if (this.rtScene) this.rtScene.dispose();
    if (this.mips) for (const m of this.mips) { m.a.dispose(); m.b.dispose(); }
    this.rtScene = null;
    this.mips = null;
  }

  pass(mat, target) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.scene, this.cam);
  }

  render(scene, camera) {
    const r = this.renderer;
    if (!this.enabled || !this.rtScene) {
      r.setRenderTarget(null);
      r.render(scene, camera);
      return;
    }
    const p = this.params;
    r.setRenderTarget(this.rtScene);
    r.render(scene, camera);

    // bright pass into mip 0, then downsample + blur
    this.matBright.uniforms.tDiffuse.value = this.rtScene.texture;
    this.matBright.uniforms.uThreshold.value = p.threshold;
    this.matBright.uniforms.uTexel.value.set(1 / this.w, 1 / this.h);
    this.pass(this.matBright, this.mips[0].a);
    for (let i = 0; i < this.mips.length; i += 1) {
      const m = this.mips[i];
      if (i > 0) {
        this.matBlur.uniforms.tDiffuse.value = this.mips[i - 1].a.texture;
        this.matBlur.uniforms.uDir.value.set(0, 0);
        this.pass(this.matBlur, m.a);
      }
      this.matBlur.uniforms.tDiffuse.value = m.a.texture;
      this.matBlur.uniforms.uDir.value.set(1 / m.w, 0);
      this.pass(this.matBlur, m.b);
      this.matBlur.uniforms.tDiffuse.value = m.b.texture;
      this.matBlur.uniforms.uDir.value.set(0, 1 / m.h);
      this.pass(this.matBlur, m.a);
    }
    const u = this.matComp.uniforms;
    u.tScene.value = this.rtScene.texture;
    for (let i = 0; i < 5; i += 1) u[`tB${i}`].value = this.mips[Math.min(i, this.mips.length - 1)].a.texture;
    u.uStrength.value = p.strength;
    u.uExposure.value = p.exposure;
    u.uFlash.value = p.flash;
    u.uFlashColor.value.copy(p.flashColor);
    u.uVignette.value = p.vignette;
    u.uAberration.value = p.aberration;
    u.uLetterbox.value = p.letterbox;
    u.uAspect.value = this.w / this.h;
    this.pass(this.matComp, null);
  }
}
