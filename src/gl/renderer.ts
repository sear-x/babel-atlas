import { HalfFloatType, LinearSRGBColorSpace, PerspectiveCamera, Scene, SRGBColorSpace, Vector2, WebGLRenderTarget, WebGLRenderer } from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { finalFrag, finalVert } from './shaders/globe';
import { PALETTE } from './globe';

export type Tier = 'high' | 'medium' | 'low';

export function detectTier(gl: WebGLRenderer): Tier {
  const q = new URLSearchParams(location.search).get('quality');
  if (q === 'high' || q === 'medium' || q === 'low') return q;
  const ctx = gl.getContext();
  const dbg = ctx.getExtension('WEBGL_debug_renderer_info');
  const name = dbg ? String(ctx.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
  if (/swiftshader|llvmpipe|software|basic render/i.test(name)) return 'low';
  const coarse = matchMedia('(pointer: coarse)').matches;
  const small = Math.min(screen.width, screen.height) < 600;
  const cores = navigator.hardwareConcurrency || 4;
  if (coarse && (small || cores <= 4)) return 'medium';
  return 'high';
}

export class Renderer {
  readonly gl: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(34, 1, 0.05, 200);
  tier: Tier;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private finalPass: ShaderPass | null = null;
  private size = new Vector2();
  pixelRatio = 1;
  /** shifts the globe on screen (fractions of the viewport), for layout */
  viewShift = new Vector2(0, 0);

  constructor(readonly canvas: HTMLCanvasElement) {
    this.gl = new WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.gl.outputColorSpace = SRGBColorSpace;
    this.gl.setClearColor(PALETTE.ink, 1);
    // as a scene background the colour is converted for whichever target is bound at draw time
    // (a bare clear colour is converted once, for the screen, and comes out too light inside post-processing)
    this.scene.background = PALETTE.ink.clone();
    this.tier = detectTier(this.gl);
    this.applyTier();
  }

  applyTier(): void {
    const dprCap = this.tier === 'high' ? 2 : this.tier === 'medium' ? 1.5 : 1;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, dprCap);
    this.gl.setPixelRatio(this.pixelRatio);
    this.composer?.dispose();
    this.composer = null;
    this.bloom = null;
    if (this.tier !== 'low') {
      // explicit linear buffers: otherwise colours get converted to sRGB twice (lifted, grey blacks)
      const rt = new WebGLRenderTarget(window.innerWidth, window.innerHeight, { type: HalfFloatType, colorSpace: LinearSRGBColorSpace });
      const composer = new EffectComposer(this.gl, rt);
      composer.addPass(new RenderPass(this.scene, this.camera));
      const res = new Vector2(window.innerWidth, window.innerHeight).multiplyScalar(this.tier === 'high' ? 0.5 : 0.35);
      // tight halo: only the brightest pixels (heads, the newest part of a tail) bloom, land dots never do
      this.bloom = new UnrealBloomPass(res, 0.45, 0.12, 0.98);
      composer.addPass(this.bloom);
      this.finalPass = new ShaderPass({
        uniforms: {
          tDiffuse: { value: null },
          uTime: { value: 0 },
          uGrain: { value: 0.028 },
          uVignette: { value: 0.15 },
          uResolution: { value: new Vector2(1, 1) },
        },
        vertexShader: finalVert,
        fragmentShader: finalFrag,
      });
      // colour conversion first, then grain/vignette in display space (so grain doesn't lift the blacks)
      composer.addPass(new OutputPass());
      composer.addPass(this.finalPass);
      this.composer = composer;
    }
    this.resize();
  }

  /** Step down one quality tier (called when frame rate stays low). */
  degrade(): boolean {
    if (this.tier === 'low') return false;
    this.tier = this.tier === 'high' ? 'medium' : 'low';
    this.applyTier();
    return true;
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.size.set(w, h);
    this.gl.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.updateViewOffset();
    if (this.composer) {
      this.composer.setPixelRatio(this.pixelRatio);
      this.composer.setSize(w, h);
      const scale = this.tier === 'high' ? 0.5 : 0.35;
      this.bloom?.setSize(w * scale, h * scale);
      this.finalPass!.uniforms.uResolution.value.set(w * this.pixelRatio, h * this.pixelRatio);
    }
  }

  updateViewOffset(): void {
    const { x: w, y: h } = this.size;
    if (this.viewShift.lengthSq() < 1e-6) this.camera.clearViewOffset();
    else this.camera.setViewOffset(w, h, -this.viewShift.x * w, -this.viewShift.y * h, w, h);
    this.camera.updateProjectionMatrix();
  }

  setBloom(strength: number): void {
    if (this.bloom) this.bloom.strength = strength;
  }

  render(time: number): void {
    if (this.composer) {
      this.finalPass!.uniforms.uTime.value = time;
      this.composer.render();
    } else this.gl.render(this.scene, this.camera);
  }
}
