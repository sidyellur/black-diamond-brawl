import * as T from 'three';
import type { Tier } from './Quality';
import { SUN_DISC } from './Light';

const vertexShader = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';

// Four bilinear taps cover every source texel once. Weighting by brightness
// stops a single glinting crystal from flickering in the glow.
const bright = `
  uniform sampler2D source;
  uniform vec2 texel;
  varying vec2 vUv;
  void main() {
    vec3 sum = vec3(0.);
    float total = 0.;
    for (int i = 0; i < 4; i++) {
      vec2 o = vec2(i < 2 ? -1. : 1.,(i & 1) == 0 ? -1. : 1.);
      vec3 c = min(texture2D(source,vUv+o*texel).rgb,vec3(24.));
      float peak = max(c.r,max(c.g,c.b));
      // Sunlit snow stays below the knee. Only the sun, glints and
      // the hottest reflections pass.
      c *= smoothstep(1.7,4.2,peak);
      float w = 1./(1.+peak);
      sum += c*w;
      total += w;
    }
    gl_FragColor = vec4(sum/total,1.);
  }`;

const down = `
  uniform sampler2D source;
  uniform vec2 texel;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(source,vUv).rgb*4.;
    c += texture2D(source,vUv+texel).rgb+texture2D(source,vUv-texel).rgb;
    c += texture2D(source,vUv+vec2(texel.x,-texel.y)).rgb+texture2D(source,vUv+vec2(-texel.x,texel.y)).rgb;
    gl_FragColor = vec4(c*.125,1.);
  }`;

// Tent filter over the wide level, laid over the tight one.
const tent = `
  vec3 tent(sampler2D map, vec2 uv, vec2 texel) {
    vec3 c = texture2D(map,uv+vec2(texel.x,0.)*1.5).rgb+texture2D(map,uv-vec2(texel.x,0.)*1.5).rgb;
    c += texture2D(map,uv+vec2(0.,texel.y)*1.5).rgb+texture2D(map,uv-vec2(0.,texel.y)*1.5).rgb;
    c += 2.*(texture2D(map,uv+texel*.75).rgb+texture2D(map,uv-texel*.75).rgb);
    c += 2.*(texture2D(map,uv+vec2(texel.x,-texel.y)*.75).rgb+texture2D(map,uv+vec2(-texel.x,texel.y)*.75).rgb);
    return c/12.;
  }`;
const gather = `
  uniform sampler2D source, wide;
  uniform vec2 texel;
  varying vec2 vUv;
  ${tent}
  void main() { gl_FragColor = vec4(texture2D(source,vUv).rgb*.55+tent(wide,vUv,texel)*.45,1.); }`;

const lensVertex = `
  uniform sampler2D glow;
  uniform vec3 sun;
  varying vec2 vUv;
  varying float flare;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy,0.,1.);
    // The blurred highlights already know whether a tree covers the sun.
    float seen = dot(texture2D(glow,sun.xy).rgb,vec3(.333));
    vec2 edge = smoothstep(vec2(.5),vec2(.47),abs(sun.xy-.5));
    flare = sun.z*edge.x*edge.y*smoothstep(.6,5.,seen);
  }`;
const lens = `
  uniform sampler2D source, glow;
  uniform vec2 texel, shape;
  uniform vec3 sun;
  uniform float strength, rush;
  varying vec2 vUv;
  varying float flare;
  ${tent}
  void main() {
    vec2 fromCentre = vUv-.5;
    float rim = dot(fromCentre,fromCentre)*2.;
    vec3 c = texture2D(source,vUv).rgb;
    #ifdef EDGE_BLUR
      // Only the outer frame streaks. The line ahead stays sharp.
      float smear = rush*smoothstep(.45,1.,rim);
      if (smear > .001) {
        vec2 stride = fromCentre*smear*.0075;
        for (int i = 1; i < 5; i++) c += texture2D(source,vUv-stride*float(i)).rgb;
        c *= .2;
      }
    #endif
    c += tent(glow,vUv,texel)*.2*strength;
    if (flare > .001) {
      vec2 p = (vUv-sun.xy)*shape;
      float r = length(p);
      // Diffraction at the iris blades, then two faint coated-glass ghosts.
      float angle = atan(p.y,p.x);
      float blades = pow(abs(cos(angle*3.+.35)),46.)+.5*pow(abs(cos(angle*3.+1.25)),70.);
      vec3 veil = vec3(1.,.92,.78)*(blades*.6*exp(-r*11.)*smoothstep(.0,.03,r)+.12*exp(-r*3.2));
      vec2 axis = (.5-sun.xy)*shape;
      float a = length(p-axis*1.45), b = length(p-axis*2.15);
      veil += vec3(.55,.8,1.)*.012*smoothstep(.052,.046,a);
      veil += vec3(1.,.72,.5)*.012*smoothstep(.095,.085,b)*smoothstep(.03,.1,b);
      c += veil*flare*strength;
    }
    c *= 1.-.15*strength*rim*rim;
    gl_FragColor = vec4(c,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    // Break up banding in the smooth sky and haze.
    gl_FragColor.rgb += (fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.;
  }`;

/** Draws the scene into a half-float target, then prints it through a lens:
 * glow from real highlights, flare, vignette and the shared film curve. */
export class PostFx {
  /** Fades every lens effect out, leaving exactly the direct image. */
  strength = 1;
  private readonly scene: T.WebGLRenderTarget;
  private readonly glow: T.WebGLRenderTarget[];
  private readonly passes: T.ShaderMaterial[];
  private readonly print: T.ShaderMaterial;
  private readonly quad: T.Mesh;
  private readonly flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly projected = new T.Vector3();
  private readonly ahead = new T.Vector3();

  /** Null when the device can't blend into and resolve half-float targets. */
  static create(renderer: T.WebGLRenderer, tier: Tier, reduced: boolean): PostFx | null {
    if (tier === 'low') return null;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) return null;
    const samples = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) as Int32Array | null;
    if (!samples || !Array.from(samples).some((n) => n >= 4)) return null;
    return new PostFx(tier, reduced);
  }

  private constructor(tier: Tier, private readonly reduced: boolean) {
    this.scene = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, samples: 4, resolveDepthBuffer: false });
    const small = () => new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, depthBuffer: false });
    this.glow = [small(), small(), small(), small()];
    const pass = (fragmentShader: string, source: T.WebGLRenderTarget, extra: Record<string, T.IUniform> = {}, vertex = vertexShader) =>
      new T.ShaderMaterial({
        vertexShader: vertex,
        fragmentShader,
        uniforms: { source: { value: source.texture }, texel: { value: new T.Vector2() }, ...extra },
        blending: T.NoBlending,
        depthTest: false,
        depthWrite: false
      });
    const [quarter, eighth, sixteenth, sum] = this.glow;
    this.passes = [
      pass(bright, this.scene),
      pass(down, quarter),
      pass(down, eighth),
      pass(gather, eighth, { wide: { value: sixteenth.texture } })
    ];
    this.print = pass(
      lens,
      this.scene,
      {
        glow: { value: sum.texture },
        shape: { value: new T.Vector2(1, 1) },
        sun: { value: new T.Vector3() },
        strength: { value: 1 },
        rush: { value: 0 }
      },
      lensVertex
    );
    if (tier === 'high' && !reduced) this.print.defines.EDGE_BLUR = '';
    // One oversized triangle avoids the seam of a two-triangle quad.
    const triangle = new T.BufferGeometry();
    triangle.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    triangle.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.quad = new T.Mesh(triangle, this.print);
    this.quad.frustumCulled = false;
  }

  resize(width: number, height: number) {
    this.scene.setSize(width, height);
    const [quarter, eighth, sixteenth, sum] = this.glow;
    [quarter, eighth, sixteenth].forEach((target, i) => {
      target.setSize(Math.max(1, width >> (i + 2)), Math.max(1, height >> (i + 2)));
    });
    sum.setSize(eighth.width, eighth.height);
    const texel = (material: T.ShaderMaterial, of: T.WebGLRenderTarget) =>
      (material.uniforms.texel.value as T.Vector2).set(1 / of.width, 1 / of.height);
    texel(this.passes[0], this.scene);
    texel(this.passes[1], quarter);
    texel(this.passes[2], eighth);
    texel(this.passes[3], sixteenth);
    texel(this.print, sum);
    (this.print.uniforms.shape.value as T.Vector2).set(width / height, 1);
  }

  render(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.PerspectiveCamera, speed: number) {
    const u = this.print.uniforms;
    const facing = camera.getWorldDirection(this.ahead).dot(SUN_DISC);
    this.projected.copy(SUN_DISC).multiplyScalar(500).add(camera.position).project(camera);
    (u.sun.value as T.Vector3).set(this.projected.x * 0.5 + 0.5, this.projected.y * 0.5 + 0.5, facing > 0 ? 1 : 0);
    u.strength.value = this.strength;
    u.rush.value = this.reduced ? 0 : Math.min(1, Math.max(0, (speed - 15) / 14)) * this.strength;
    renderer.setRenderTarget(this.scene);
    renderer.render(scene, camera);
    for (let i = 0; i < this.passes.length; i++) this.blit(renderer, this.passes[i], this.glow[i]);
    this.blit(renderer, this.print, null);
  }

  private blit(renderer: T.WebGLRenderer, material: T.ShaderMaterial, target: T.WebGLRenderTarget | null) {
    this.quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(this.quad, this.flat);
  }

  dispose() {
    this.scene.dispose();
    for (const target of this.glow) target.dispose();
    for (const material of this.passes) material.dispose();
    this.print.dispose();
    this.quad.geometry.dispose();
  }
}
