import * as T from 'three';
import { lightUniforms } from './Light';
import { ALPHA_REF } from './ForestTextures';

// The forest uses three's own lit materials, patched. Fog, shadows and tone
// mapping stay in step with the rest of the scene. What is added is the
// light inside a canopy: soft wrapped light on needles, sun shining through
// them from behind, and snow that is lit as snow.

/** `riderDepth` is the rider's distance down the course, for the dithered
 * hand-over between modelled trees and cards. */
export type ForestUniforms = { riderDepth: { value: number }; sway: { value: number } };

const still = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion:reduce)').matches;
export const forestUniforms: ForestUniforms = { riderDepth: { value: 0 }, sway: { value: still ? 0 : 1 } };

const swayPars = `
uniform float windTime;
uniform float treeSway;
#ifndef FOREST_CARD
attribute vec4 bake;
#endif
float treeHash( vec2 p ) { return fract( sin( dot( floor( p * 8.0 ), vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
`;
// The whole tree leans with the gust, and each limb nods on its own.
const sway = `
{
	vec3 root = instanceMatrix[ 3 ].xyz;
	float phase = root.x * 0.21 + root.z * 0.13;
	float gust = 0.55 + 0.45 * sin( windTime * 0.37 + phase * 0.4 );
	float lean = ( sin( windTime * 1.25 + phase ) + 0.35 * sin( windTime * 2.9 + phase * 2.3 ) ) * gust;
	float height = max( transformed.y, 0.0 );
	vec2 across = vec2( dot( instanceMatrix[ 0 ].xyz, vec3( 0.82, 0.0, 0.57 ) ), dot( instanceMatrix[ 2 ].xyz, vec3( 0.82, 0.0, 0.57 ) ) );
	across /= max( 0.001, dot( instanceMatrix[ 0 ].xyz, instanceMatrix[ 0 ].xyz ) );
	transformed.xz += across * ( lean * height * height * treeSway * 0.13 );
	#ifndef FOREST_CARD
	float limb = sin( windTime * 2.1 + phase + ( position.x - position.z ) * 38.0 + position.y * 11.0 );
	transformed.y += limb * gust * bake.w * treeSway * 0.0032;
	#endif
}
`;

const treeVertexPars = `
${swayPars}
attribute vec2 blend;
uniform float riderDepth;
varying vec2 vCrown;
varying vec4 vBake;
varying vec3 vTree;
varying vec3 vWorldBough;
#ifndef FOREST_CARD
attribute vec2 crown;
varying vec3 vAcross;
#endif
`;
const treeVertex = `
#include <begin_vertex>
#ifdef FOREST_CARD
vMapUv.x = ( vMapUv.x + blend.y ) / CARD_CELLS;
#endif
${sway}
{
	vec3 root = instanceMatrix[ 3 ].xyz;
	float seed = treeHash( root.xz );
	float ahead = abs( - root.z - riderDepth );
	vTree = vec3( seed, fract( seed * 17.31 ), 1.0 - smoothstep( blend.x - BLEND_RANGE, blend.x, ahead ) );
	vec2 xAxis = normalize( instanceMatrix[ 0 ].xz );
	vec2 zAxis = normalize( instanceMatrix[ 2 ].xz );
	#ifdef FOREST_CARD
	vBake = vec4( xAxis, zAxis );
	vCrown = vec2( 0.0 );
	vWorldBough = vec3( 0.0, 1.0, 0.0 );
	#else
	vBake = bake;
	vCrown = crown.x * xAxis + crown.y * zAxis;
	vWorldBough = normalize( vec3( normal.x * xAxis.x + normal.z * zAxis.x, normal.y, normal.x * xAxis.y + normal.z * zAxis.y ) );
	// Boughs run outwards, so their texture's sideways axis follows from that.
	vec2 outward = position.xz + vec2( 0.0001 );
	outward = normalize( outward.x * xAxis + outward.y * zAxis );
	vAcross = vec3( - outward.y, 0.0, outward.x );
	#endif
}
`;

const treeFragmentPars = `
uniform sampler2D detailMap;
uniform vec3 sunDirection;
varying vec2 vCrown;
varying vec4 vBake;
varying vec3 vTree;
varying vec3 vWorldBough;
#ifndef FOREST_CARD
varying vec3 vAcross;
#endif
float forestSnow;
float forestLight;
float forestThin;
vec3 forestCanopy;
`;

const treeSurface = `
// Trade places with the card one pixel at a time. Both sides use the same
// threshold, so between them they always cover the tree exactly once.
float threshold = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
#ifdef FOREST_CARD
	if ( threshold < vTree.z ) discard;
#else
	if ( threshold >= vTree.z ) discard;
#endif
#include <map_fragment>
vec4 detail = texture2D( detailMap, vMapUv );
#include <alphatest_fragment>
float snowLoad = ( vTree.x - 0.64 ) * 0.26;
#ifdef FOREST_CARD
	vec2 crownAt = detail.rg * 2.0 - 1.0;
	crownAt = crownAt.x * vBake.xy + crownAt.y * vBake.zw;
	// Filtering spreads the snow in a card, so take a little back.
	float hold = detail.b - 0.045;
	float ambient = detail.a;
	vec3 boughNormal = normalize( vec3( crownAt.x * 0.62, 0.8, crownAt.y * 0.62 ) );
#else
	vec2 crownAt = vCrown;
	float side = gl_FrontFacing ? 1.0 : 0.0;
	float hold = clamp( detail.b + vBake.z * 2.0 - 1.0, 0.0, 1.0 ) * side;
	float ambient = vBake.x * ( 0.4 + 0.6 * detail.a ) * ( 0.6 + 0.4 * side );
	diffuseColor.rgb *= 0.7 + 0.6 * vBake.y;
	vec3 boughNormal = normalize( vWorldBough );
	vec3 across = normalize( vAcross - boughNormal * dot( vAcross, boughNormal ) );
	vec3 along = cross( across, boughNormal );
	vec2 bump = detail.rg * 2.0 - 1.0;
	boughNormal = normalize( boughNormal * max( 0.25, 1.0 - 0.5 * dot( bump, bump ) ) + ( across * bump.x + along * bump.y ) * 0.85 );
#endif
// Widen the snow line with distance, or it would crawl.
float rim = max( 0.08, fwidth( hold ) * 0.8 );
forestSnow = smoothstep( 0.35 - rim, 0.35 + rim, hold + snowLoad );
diffuseColor.rgb *= mix( vec3( 1.5, 1.55, 1.75 ), vec3( 1.95, 1.7, 1.4 ), vTree.y );
// Rime and distance both take the colour out of winter needles.
diffuseColor.rgb = mix( diffuseColor.rgb, vec3( dot( diffuseColor.rgb, vec3( 0.3, 0.55, 0.15 ) ) ) * vec3( 0.95, 1.02, 1.08 ) + 0.006, 0.38 );
diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.86, 0.9, 0.95 ), forestSnow );
// How much canopy the sun has to cross before it reaches this point.
vec2 sunward = normalize( sunDirection.xz );
float inside = dot( crownAt, sunward );
float path = - inside + sqrt( max( 0.0, inside * inside + 1.0 - min( 1.0, dot( crownAt, crownAt ) ) ) );
forestThin = exp( - 1.6 * path );
forestLight = mix( 0.1, 1.0, forestThin ) * ( 0.45 + 0.55 * ambient );
forestCanopy = normalize( vec3( crownAt.x, 0.5, crownAt.y ) );
`;

const treeNormal = `
vec3 needleNormal = normalize( forestCanopy + boughNormal * 0.9 );
vec3 normal = normalize( ( viewMatrix * vec4( mix( needleNormal, boughNormal, forestSnow ), 0.0 ) ).xyz );
vec3 nonPerturbedNormal = normal;
`;

const treeLighting = `
#include <lights_lambert_pars_fragment>
void RE_Direct_Forest( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
	float facing = dot( geometryNormal, directLight.direction );
	float behind = pow( saturate( dot( - geometryViewDir, directLight.direction ) ), 3.0 );
	float needles = saturate( ( facing + 0.35 ) / 1.35 ) * 0.9;
	float snow = saturate( facing * 0.93 + 0.07 );
	vec3 sun = directLight.color * forestLight;
	reflectedLight.directDiffuse += sun * mix( needles, snow, forestSnow ) * BRDF_Lambert( material.diffuseColor );
	// Needles pass yellow-green light, snow passes a paler glow at its rim.
	vec3 through = mix( material.diffuseColor * vec3( 1.7, 1.45, 0.7 ), vec3( 0.42, 0.44, 0.46 ), forestSnow );
	reflectedLight.directDiffuse += sun * through * ( behind * forestThin * RECIPROCAL_PI );
}
#undef RE_Direct
#define RE_Direct RE_Direct_Forest
`;

// Sky and snow surround the tree. Snow also keeps some light that has
// scattered inside it, which is why its shade is blue and never black.
const treeAmbient = `
irradiance *= 1.0 + 0.4 * dot( mix( forestCanopy, boughNormal, 0.35 + 0.65 * forestSnow ), sunDirection );
float openness = mix( 0.2 + 0.8 * ambient, 0.45 + 0.55 * ambient, forestSnow );
irradiance = ( irradiance + mix( vec3( 0.5, 0.62, 0.8 ), vec3( 0.42, 0.68, 1.06 ), saturate( boughNormal.y * 0.5 + 0.5 ) ) ) * openness;
irradiance *= mix( 1.0, 0.78, forestSnow );
irradiance += vec3( 0.05, 0.11, 0.2 ) * forestSnow;
#include <lights_fragment_end>
`;

/** Metres over which a model dissolves into its card. */
export const BLEND = 6;
export type TreeMaps = { color: T.Texture; detail: T.Texture };

/** `cells` is the number of pictures in the card sheet, or zero for models. */
export function treeMaterial(maps: TreeMaps, cells: number, smoothEdges: boolean): T.MeshLambertMaterial {
  const card = cells > 0;
  const material = new T.MeshLambertMaterial({
    map: maps.color,
    alphaTest: ALPHA_REF,
    side: card ? T.FrontSide : T.DoubleSide,
    alphaToCoverage: smoothEdges
  });
  const defines: Record<string, string> = { BLEND_RANGE: BLEND.toFixed(1) };
  if (card) Object.assign(defines, { FOREST_CARD: '', CARD_CELLS: cells.toFixed(1) });
  Object.assign(material, { defines });
  material.customProgramCacheKey = () => (card ? 'forest-card' : 'forest-tree');
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      detailMap: { value: maps.detail },
      sunDirection: lightUniforms.sunDirection,
      windTime: lightUniforms.windTime,
      treeSway: forestUniforms.sway,
      riderDepth: forestUniforms.riderDepth
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + treeVertexPars)
      .replace('#include <begin_vertex>', treeVertex);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + treeFragmentPars)
      .replace('#include <map_fragment>', treeSurface)
      .replace('	#include <alphatest_fragment>\n	#include <alphahash_fragment>', '')
      .replace('#include <normal_fragment_begin>', treeNormal)
      .replace('#include <normal_fragment_maps>', '')
      .replace('#include <lights_lambert_pars_fragment>', treeLighting)
      .replace('#include <lights_fragment_end>', treeAmbient);
  };
  return material;
}

/** Shadows sway with the tree that casts them. */
export function treeShadowMaterial(): T.MeshDepthMaterial {
  const material = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking });
  material.customProgramCacheKey = () => 'forest-shadow';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { windTime: lightUniforms.windTime, treeSway: forestUniforms.sway });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + swayPars)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + sway);
  };
  return material;
}

const rockVertexPars = `
attribute vec4 bake;
attribute vec2 blend;
varying vec4 vBake;
varying vec2 vStoneUv;
varying float vStoneBare;
varying vec3 vStoneNormal;
varying float vStoneSeed;
`;
const rockVertex = `
#include <begin_vertex>
{
	float size = length( instanceMatrix[ 0 ].xyz );
	vStoneSeed = fract( sin( dot( floor( instanceMatrix[ 3 ].xz * 8.0 ), vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
	vBake = bake;
	// Skiers and wind keep the rocks on the piste bare, and easy to see.
	vStoneBare = blend.y;
	transformed.y -= bake.z * blend.y * 0.1;
	vStoneUv = uv * size * 0.36 + vec2( vStoneSeed, fract( vStoneSeed * 7.7 ) );
	vStoneNormal = normalize( mat3( instanceMatrix ) * normal );
}
`;
const rockFragmentPars = `
uniform sampler2D stoneMap;
varying vec4 vBake;
varying vec2 vStoneUv;
varying vec3 vStoneNormal;
varying float vStoneSeed;
varying float vStoneBare;
float stoneSnow;
vec2 stoneBump;
`;
const rockSurface = `
#include <map_fragment>
vec4 near = texture2D( stoneMap, vStoneUv );
vec4 far = texture2D( stoneMap, vStoneUv.yx * 0.23 + 0.31 );
float grain = near.b;
stoneBump = ( near.rg * 2.0 - 1.0 ) + ( far.rg * 2.0 - 1.0 ) * 0.7;
vec3 stone = mix( vec3( 0.03, 0.031, 0.036 ), vec3( 0.25, 0.235, 0.222 ), smoothstep( 0.12, 0.86, grain * ( 0.62 + 0.76 * far.b ) ) );
// Iron stains run warm, and lichen grows in pale and rusty patches.
stone *= mix( vec3( 1.0 ), vec3( 1.16, 0.98, 0.8 ), far.a * ( 0.35 + 0.65 * vStoneSeed ) );
float lichen = smoothstep( 0.55, 0.9, near.a * ( 0.55 + 0.75 * far.b ) ) * smoothstep( - 0.35, 0.5, vStoneNormal.y );
stone = mix( stone, mix( vec3( 0.17, 0.185, 0.125 ), vec3( 0.23, 0.12, 0.04 ), step( 0.72, vStoneSeed ) ), lichen * 0.55 );
// Wind packs a dusting into every ledge that is close to level.
float level = normalize( vStoneNormal ).y + ( grain - 0.5 ) * 0.5 + stoneBump.y * 0.22;
stoneSnow = max( vBake.z, smoothstep( 0.66, 0.84, level - 0.16 * vStoneBare ) );
stone *= 1.0 - 0.45 * vStoneBare;
diffuseColor.rgb = mix( stone, vec3( 0.86, 0.9, 0.95 ), stoneSnow );
`;
const rockNormal = `
vec3 normal = normalize( vNormal );
{
	vec3 upward = ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz;
	vec3 across = normalize( cross( upward, normal ) + vec3( 0.0001, 0.0, 0.0 ) );
	vec3 along = cross( normal, across );
	normal = normalize( normal + ( across * stoneBump.x + along * stoneBump.y ) * mix( 0.95, 0.12, stoneSnow ) );
}
vec3 nonPerturbedNormal = normal;
`;
const rockAmbient = `
#include <lights_fragment_end>
reflectedLight.indirectDiffuse *= vBake.x;
reflectedLight.indirectSpecular *= vBake.x;
reflectedLight.indirectDiffuse += vec3( 0.05, 0.085, 0.13 ) * stoneSnow;
`;

export function rockMaterial(stone: T.Texture): T.MeshStandardMaterial {
  const material = new T.MeshStandardMaterial({ roughness: 0.94 });
  material.customProgramCacheKey = () => 'forest-rock';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.stoneMap = { value: stone };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + rockVertexPars)
      .replace('#include <begin_vertex>', rockVertex);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + rockFragmentPars)
      .replace('#include <map_fragment>', rockSurface)
      .replace('#include <normal_fragment_begin>', rockNormal)
      .replace('#include <normal_fragment_maps>', '')
      .replace('#include <lights_fragment_end>', rockAmbient);
  };
  return material;
}
