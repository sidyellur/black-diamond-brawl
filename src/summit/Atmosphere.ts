import * as T from 'three';
import { EXPOSURE, FOG_FAR, SUN_DISC, sceneLinear } from './Light';

// Air, cloud shadows, shadow filtering and the film curve for every built-in
// material. Three resolves its shader chunks when a program first compiles,
// so importing this module before the first frame is enough. A custom shader
// gets the same air from the standard fog and tonemapping includes.

const f = (n: number) => n.toFixed(5);
const vec = (v: { x: number; y: number; z: number }) => `vec3(${f(v.x)},${f(v.y)},${f(v.z)})`;
const tint = (hex: number) => {
  const c = sceneLinear(hex);
  return `vec3(${f(c.r)},${f(c.g)},${f(c.b)})`;
};

/** Seconds of wind. The plain object is shared, not cloned, by every material. */
const drift = { x: 0, y: 0, z: 0, w: 0 };
export const skyDrift = { value: drift };

/** The colour of a deep column of air. The sky dome uses it below the peaks,
 * so whatever fades out completely also vanishes into the panorama. */
export const HAZE = `
  #ifndef HAZE_TINT
  #define HAZE_TINT
  const vec3 SUN_DISC = ${vec(SUN_DISC)};
  vec3 hazeTint(vec3 dir) {
    float s = .5 + .5*dot(dir,SUN_DISC);
    vec3 air = mix(${tint(0xb4cbe3)},${tint(0xcfdeeb)},smoothstep(.25,.93,s));
    return mix(air,${tint(0xf6efe2)},.8*pow(s,34.));
  }
  #endif`;

/** 1 in the middle of a drifting cloud shadow, 0 in the sun. */
export const CLOUD_SHADE = `
  #ifndef CLOUD_SHADE
  #define CLOUD_SHADE
  uniform vec4 skyDrift;
  float cloudShade(vec3 p) {
    vec2 q = p.xz*.0098 + vec2(.05,.021)*skyDrift.x + vec2(2.6,.9);
    float n = sin(q.x+1.7*sin(q.y*.83+.6)) + sin(q.y*1.21+1.4*sin(q.x*.57)) + .3*sin(2.9*q.x+q.y*2.3);
    return smoothstep(.55,1.55,n);
  }
  #endif`;

const chunks = T.ShaderChunk as Record<string, string>;
function patch(name: string, from: string, to: string) {
  if (!chunks[name].includes(from)) throw Error('Three changed its ' + name + ' chunk');
  chunks[name] = chunks[name].replace(from, to);
}

chunks.fog_pars_vertex = `
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vHazeRay;
#endif`;
chunks.fog_vertex = `
#ifdef USE_FOG
  vFogDepth = -mvPosition.z;
  // From the eye, in world axes. Multiplying from the left transposes.
  vHazeRay = mvPosition.xyz*mat3(viewMatrix);
#endif`;
chunks.fog_pars_fragment = `
#ifdef USE_FOG
  uniform vec3 fogColor;
  uniform float fogNear;
  uniform float fogFar;
  varying float vFogDepth;
  varying vec3 vHazeRay;
  ${HAZE}
  ${CLOUD_SHADE}
  vec3 throughAir(vec3 color) {
    float reach = max(length(vHazeRay),.001);
    vec3 dir = vHazeRay/reach;
    #ifndef RE_Direct
      // Unlit cards and decals still darken with the snow around them.
      color *= mix(vec3(1.),vec3(.72,.79,.89),cloudShade(vHazeRay+cameraPosition));
    #endif
    // Air thickens towards the valley. This is the mean density along a ray
    // through an exponential atmosphere, measured from the eye.
    float fall = clamp(-vHazeRay.y*.024,-1.4,1.5);
    float column = abs(fall) < .02 ? 1. : (exp(fall)-1.)/fall;
    // Slow banks of mist lie in the lowest part.
    vec2 q = (vHazeRay.xz+cameraPosition.xz)*.021 + vec2(.06,.02)*skyDrift.x;
    column *= 1. + .5*smoothstep(.1,1.2,fall)*sin(q.x+sin(q.y*1.3))*sin(q.y*.8+.7);
    float ahead = .5 + .5*dot(dir,SUN_DISC);
    float depth = reach*reach*${f(1 / (262 * 262))}*column*(1.+.6*pow(ahead,20.));
    float clear = exp(-depth)*(1.-smoothstep(${f(FOG_FAR * 0.6)},${f(FOG_FAR + 2)},reach));
    return mix(hazeTint(dir),color,clear);
  }
#endif`;
// Air is part of the scene, so it goes on before the film curve. The guard
// covers custom shaders that only include one of the two.
const air = `
#if defined( USE_FOG ) && !defined( IN_AIR )
  #define IN_AIR
  gl_FragColor.rgb = throughAir(gl_FragColor.rgb);
#endif
`;
chunks.tonemapping_fragment = air + chunks.tonemapping_fragment;
chunks.fog_fragment = air;

// The same print stock for direct and post-processed frames, so switching
// between them never moves the exposure.
patch('tonemapping_pars_fragment', 'vec3 CustomToneMapping( vec3 color ) { return color; }', `
vec3 CustomToneMapping( vec3 color ) {
  color = ACESFilmicToneMapping(color);
  float light = dot(color,vec3(.2126,.7152,.0722));
  // Shade is lit by a blue sky, sunlit snow by a warm sun.
  color *= mix(vec3(.93,.985,1.075),vec3(1.012,1.002,.972),smoothstep(.02,.72,light));
  color = mix(vec3(dot(color,vec3(.2126,.7152,.0722))),color,1.06);
  // A gentle shoulder and toe around middle grey.
  vec3 curve = sqrt(max(color,vec3(0.)));
  curve = mix(curve,curve*curve*(3.-2.*curve),.14);
  return clamp(curve*curve,0.,1.);
}`);

chunks.lights_pars_begin += CLOUD_SHADE + '\n';
patch('lights_fragment_begin', '	DirectionalLight directionalLight;', `
	DirectionalLight directionalLight;
	float sunlight = 1.-.42*cloudShade(geometryPosition*mat3(viewMatrix)+cameraPosition);`);
patch('lights_fragment_begin', 'getDirectionalLightInfo( directionalLight, directLight );', `getDirectionalLightInfo( directionalLight, directLight );
		directLight.color *= sunlight;`);

/** Depth covered by the shadow camera, in metres. */
export const SHADOW_DEPTH = 140;
patch('shadowmap_pars_fragment', 'bool frustumTest = inFrustum && shadowCoord.z <= 1.0;', `bool frustumTest = inFrustum && shadowCoord.z <= 1.0;
		vec2 rim = abs(shadowCoord.xy*2.-1.);`);
patch('shadowmap_pars_fragment', 'return mix( 1.0, shadow, shadowIntensity );', `// Dissolve at the edge of the map instead of ending on a line.
		return mix( 1.0, shadow, shadowIntensity*(1.-smoothstep(.84,.99,max(rim.x,rim.y))) );`);
// Sharp where the caster touches the snow, wide where it is far above it.
const pcf = chunks.shadowmap_pars_fragment;
const start = pcf.indexOf('vec2 texelSize', pcf.indexOf('defined( SHADOWMAP_TYPE_PCF )'));
const end = pcf.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )');
if (start < 0 || end < start) throw Error('Three changed its shadow filter');
chunks.shadowmap_pars_fragment = pcf.slice(0, start) + `
			vec2 texel = 1./shadowMapSize;
			// Interleaved gradient noise turns the few taps into fine grain.
			float turn = 6.2832*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
			vec2 spin = vec2(cos(turn),sin(turn));
			float gap = 0., blockers = 0.;
			for (int i = 0; i < 8; i++) {
				float r = 6.5*sqrt((float(i)+.4)/8.);
				float a = 2.39996*float(i);
				vec2 o = vec2(cos(a),sin(a))*r;
				float depth = unpackRGBAToDepth(texture2D(shadowMap,shadowCoord.xy+vec2(o.x*spin.x-o.y*spin.y,o.x*spin.y+o.y*spin.x)*texel));
				float over = shadowCoord.z-depth;
				if (over > 0.) { gap += over; blockers += 1.; }
			}
			if (blockers > 0.) {
				float width = clamp(.9+gap/blockers*${f(SHADOW_DEPTH * 0.55)},.9,6.5);
				shadow = 0.;
				for (int i = 0; i < 12; i++) {
					float r = width*sqrt((float(i)+.5)/12.);
					float a = 2.39996*float(i);
					vec2 o = vec2(cos(a),sin(a))*r;
					shadow += texture2DCompare(shadowMap,shadowCoord.xy+vec2(o.x*spin.x-o.y*spin.y,o.x*spin.y+o.y*spin.x)*texel,shadowCoord.z);
				}
				shadow /= 12.;
			}

		` + pcf.slice(end);

const libraries = [T.UniformsLib.fog, T.UniformsLib.lights, ...Object.values(T.ShaderLib).map((shader) => shader.uniforms)];
for (const uniforms of libraries) (uniforms as Record<string, T.IUniform>).skyDrift = skyDrift;

/** Advances the clouds and mist. */
export function blow(seconds: number) {
  drift.x = seconds;
}

/** GLSL twin of sceneLinear, for artwork painted in display colours. */
export const UNFILM = `
  vec3 unfilm(vec3 c) {
    const mat3 film = mat3(.643038,.059269,.005962,.311187,.931436,.063929,.045775,.009295,.930118);
    const mat3 scene = mat3(1.764741,-.147028,-.036337,-.675778,1.160252,-.162436,-.088963,-.013224,1.198773);
    vec3 y = film*min(c,vec3(.93));
    vec3 a = 1.-.983729*y, b = .0245786-.432951*y, k = .000090537+.238081*y;
    return scene*((sqrt(b*b+4.*a*k)-b)/(2.*a))*${f(0.6 / EXPOSURE)};
  }`;
export const glsl = { tint };
