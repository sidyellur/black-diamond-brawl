import * as T from 'three';

// The single source of truth for light in Summit. Every material, particle
// and decal is lit by this sun and this sky, so nothing looks pasted in.
// Colours are linear unless they are hex, which three converts from sRGB.

/** From the rider towards the sun, matching the glow in the panorama. */
export const SUN_OFFSET = new T.Vector3(-28, 34, -25);
export const SUN_DIRECTION = SUN_OFFSET.clone().normalize();
export const SUN_COLOR = new T.Color(0xffedd0);
export const SUN_INTENSITY = 3.1;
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
