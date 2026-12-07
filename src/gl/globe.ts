import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  Color,
  DataTexture,
  Group,
  LinearFilter,
  Mesh,
  Points,
  RedFormat,
  RepeatWrapping,
  ShaderMaterial,
  SphereGeometry,
  UnsignedByteType,
  Vector2,
  Vector3,
  Vector4,
} from 'three';
import { loadCoast, type CoastField } from './coast';
import { atmoFrag, atmoVert, sphereFrag, sphereVert, starsFrag, starsVert } from './shaders/globe';

export const PALETTE = {
  ink: new Color('#05060A'),
  bone: new Color('#EDE6D6'),
  now: new Color('#6FE7FF'),
  deep: new Color('#FFC46B'),
  /** fresh ink: a pale gold for the newest part of a path (item G; cyan is no longer used on the globe) */
  wet: new Color('#F7E3B5'),
};

export class Globe {
  readonly group = new Group();
  readonly stars: Points;
  private sphereMat: ShaderMaterial;
  /** 0 = far (whole globe), 1 = close-up (regional view): brings in the sharper Europe field and 5° lines */
  zoom = 0;
  private starsMat: ShaderMaterial;
  private atmoMat: ShaderMaterial;
  readonly pulses: Vector4[] = Array.from({ length: 8 }, () => new Vector4(0, 0, 1, 0));
  private pulseDecay: number[] = new Array(8).fill(0);
  private nextPulse = 0;
  private hasPatch = false;
  private sphere: Mesh;

  constructor(pixelRatio: number) {
    // the engraved sphere: sea, land tone, coastlines, water-lines, graticule and edge, all in one shader
    const blank = new DataTexture(new Uint8Array([255]), 1, 1, RedFormat, UnsignedByteType);
    blank.needsUpdate = true;
    this.sphereMat = new ShaderMaterial({
      vertexShader: sphereVert,
      fragmentShader: sphereFrag,
      uniforms: {
        uSea: { value: new Color('#090b11') },
        uInk: { value: PALETTE.bone.clone() },
        uGold: { value: PALETTE.deep.clone() },
        uPR: { value: pixelRatio },
        uLand: { value: 0 },
        uDetail: { value: 0 },
        uWorld: { value: blank },
        uWorldBox: { value: new Vector4(-180, 90, 360, 180) },
        uWorldDQ: { value: new Vector2(2, 48) },
        uPatch: { value: blank },
        uPatchBox: { value: new Vector4(0, 0, 1, 1) },
        uPatchDQ: { value: new Vector2(2, 48) },
        uPulses: { value: this.pulses },
      },
    });
    this.sphere = new Mesh(new SphereGeometry(1, 160, 96), this.sphereMat);
    this.sphere.renderOrder = 0;
    this.group.add(this.sphere);

    // no cyan glow any more: just a very faint warm halo just outside the ink edge
    this.atmoMat = new ShaderMaterial({
      vertexShader: atmoVert,
      fragmentShader: atmoFrag,
      uniforms: { uColor: { value: new Color('#ffcf8a') }, uStrength: { value: 0.07 } },
      side: BackSide,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.group.add(new Mesh(new SphereGeometry(1.06, 64, 48), this.atmoMat));

    // stars: sparse and dim, a few points of reference rather than a starfield
    const N = 260;
    const sp = new Float32Array(N * 3);
    const ss = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const u = Math.random() * 2 - 1;
      const t = Math.random() * Math.PI * 2;
      const r = 40 + Math.random() * 40;
      const q = Math.sqrt(1 - u * u);
      sp.set([Math.cos(t) * q * r, u * r, Math.sin(t) * q * r], i * 3);
      ss[i] = Math.random() * 0.75;
    }
    const sg = new BufferGeometry();
    sg.setAttribute('position', new BufferAttribute(sp, 3));
    sg.setAttribute('aSeed', new BufferAttribute(ss, 1));
    this.starsMat = new ShaderMaterial({
      vertexShader: starsVert,
      fragmentShader: starsFrag,
      uniforms: { uTime: { value: 0 }, uPixelRatio: { value: pixelRatio }, uColor: { value: PALETTE.bone.clone() } },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this.stars = new Points(sg, this.starsMat);
  }

  /** Loads the coast distance fields (coast.bin) into the sphere's textures. */
  async loadCoast(): Promise<void> {
    const c = await loadCoast();
    const tex = (f: CoastField, wrap: boolean) => {
      const t = new DataTexture(f.bytes, f.cols, f.rows, RedFormat, UnsignedByteType);
      t.magFilter = LinearFilter;
      t.minFilter = LinearFilter;
      t.wrapS = wrap ? RepeatWrapping : ClampToEdgeWrapping;
      t.wrapT = ClampToEdgeWrapping;
      t.generateMipmaps = false;
      t.needsUpdate = true;
      return t;
    };
    const u = this.sphereMat.uniforms;
    const box = (f: CoastField) => new Vector4(f.west, f.north, f.cols * f.cell, f.rows * f.cell);
    u.uWorld.value = tex(c.world, true);
    u.uWorldBox.value = box(c.world);
    u.uWorldDQ.value = new Vector2(c.world.D, c.world.Q);
    u.uPatch.value = tex(c.detail, false);
    u.uPatchBox.value = box(c.detail);
    u.uPatchDQ.value = new Vector2(c.detail.D, c.detail.Q);
    this.hasPatch = true;
  }

  /** Make the land under a point glow briefly (an arrival). */
  pulse(p: Vector3, strength = 1): void {
    // re-use a pulse already glowing at (nearly) the same place, so arrivals don't stack into a blob
    for (let k = 0; k < this.pulses.length; k++) {
      const q = this.pulses[k];
      if (this.pulseDecay[k] > 0 && Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) < 0.05) {
        this.pulseDecay[k] = q.w = Math.max(this.pulseDecay[k], strength);
        return;
      }
    }
    const i = this.nextPulse++ % this.pulses.length;
    this.pulses[i].set(p.x, p.y, p.z, strength);
    this.pulseDecay[i] = strength;
  }

  setPixelRatio(pr: number): void {
    this.sphereMat.uniforms.uPR.value = pr;
    this.starsMat.uniforms.uPixelRatio.value = pr;
  }

  update(time: number, dt: number, landOpacity: number): void {
    this.starsMat.uniforms.uTime.value = time;
    this.atmoMat.uniforms.uStrength.value = 0.12; // Phase 2 item 9: a faint warm atmosphere line
    const u = this.sphereMat.uniforms;
    u.uLand.value = landOpacity;
    u.uDetail.value = this.hasPatch ? this.zoom : 0;
    for (let i = 0; i < this.pulses.length; i++) {
      if (this.pulseDecay[i] <= 0) continue;
      this.pulseDecay[i] = Math.max(0, this.pulseDecay[i] - dt * 0.55);
      this.pulses[i].w = this.pulseDecay[i];
    }
  }
}
