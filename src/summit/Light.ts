import * as T from 'three';

// The single source of truth for light in Summit. Every material, particle
// and decal is lit by this sun and this sky, so nothing looks pasted in.
// Colours are linear unless they are hex, which three converts from sRGB.

/** From the rider towards the sun. The disc in the sky sits lower on the
 * same side. This one stands high enough to light the riders' backs. */
export const SUN_OFFSET = new T.Vector3(-27.5, 27.4, -32.5);
export const SUN_DIRECTION = SUN_OFFSET.clone().normalize();
export const SUN_COLOR = new T.Color(0xffedd0);
export const SUN_INTENSITY = 3.45;
export const SKY_COLOR = new T.Color(0xb9d4ff);
/** Light bounced back up from sunlit snow. */
export const BOUNCE_COLOR = new T.Color(0xa9bfdc);
export const AMBIENT_INTENSITY = 1.05;
/** Snow in shade is lit only by the sky. Decals and particles use this too. */
export const SNOW_SHADOW = new T.Color(0x7f9fc9);
export const FOG_COLOR = new T.Color(0xcddeec);
export const FOG_NEAR = 62;
export const FOG_FAR = 226;
export const EXPOSURE = 0.92;

/** The visible sun in the panorama, at 31 degrees west and 5.2 degrees up. */
export const SUN_DISC = new T.Vector3(-0.5129, 0.0906, -0.8536).normalize();

/** The scene radiance that the film curve turns into this display colour.
 * Haze and sky are chosen by eye but have to mix with lit surfaces. */
export function sceneLinear(display: T.ColorRepresentation): T.Color {
  const c = new T.Color(display);
  const film = new T.Matrix3().set(0.643038, 0.311187, 0.045775, 0.059269, 0.931436, 0.009295, 0.005962, 0.063929, 0.930118);
  const scene = new T.Matrix3().set(1.764741, -0.675778, -0.088963, -0.147028, 1.160252, -0.013224, -0.036337, -0.162436, 1.198773);
  c.applyMatrix3(film);
  const curve = (y: number) => {
    const a = 1 - 0.983729 * y, b = 0.0245786 - 0.432951 * y, k = 0.000090537 + 0.238081 * y;
    return (Math.sqrt(b * b + 4 * a * k) - b) / (2 * a);
  };
  return c.setRGB(curve(c.r), curve(c.g), curve(c.b)).applyMatrix3(scene).multiplyScalar(0.6 / EXPOSURE);
}

/** Uniforms for hand-written shaders. Share these objects, don't clone them. */
export const lightUniforms = {
  sunDirection: { value: SUN_DIRECTION },
  sunColor: { value: SUN_COLOR },
  skyColor: { value: SKY_COLOR },
  snowShadow: { value: SNOW_SHADOW },
  windTime: { value: 0 }
};

/** Image-based light: a clear sky with a sun, above a bright snowfield. It
 * gives fabric, goggles, ice and metal something real to reflect. */
export function skyEnvironment(renderer: T.WebGLRenderer): T.Texture {
  const scene = new T.Scene();
  const dome = new T.Mesh(
    new T.SphereGeometry(10, 48, 24),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      toneMapped: false,
      uniforms: { sun: { value: SUN_DIRECTION } },
      vertexShader: 'varying vec3 dir; void main(){ dir=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `
        varying vec3 dir; uniform vec3 sun;
        void main(){
          vec3 d=normalize(dir);
          vec3 sky=mix(vec3(.72,.83,.95),vec3(.16,.34,.68),pow(max(d.y,0.),.55));
          vec3 snow=mix(vec3(.74,.82,.93),vec3(.56,.66,.8),clamp(-d.y*1.6,0.,1.));
          vec3 c=mix(snow,sky,smoothstep(-.03,.05,d.y));
          float s=max(dot(d,sun),0.);
          c+=vec3(1.,.86,.66)*(pow(s,700.)*28.+pow(s,18.)*.55);
          gl_FragColor=vec4(c,1.);
        }`
    })
  );
  scene.add(dome);
  const generator = new T.PMREMGenerator(renderer);
  const texture = generator.fromScene(scene, 0.01).texture;
  generator.dispose();
  dome.geometry.dispose();
  dome.material.dispose();
  return texture;
}
