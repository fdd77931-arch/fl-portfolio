import * as THREE from 'three';
import {floorHeight} from './scene-field.js';
import {APPARENT_PROJECTION_GLSL as apparentProjection} from './fish-refraction.js';
import {applyCoastalWordmark} from './coastal-wordmark.js';

// Flat mean-interface Snell mapping for shadows. In virtual air space a bent
// underwater ray becomes straight; both receivers and shadow casters use it.
// Fine wave focusing is supplied separately by the photon caustic pass.
const shadowWarp=`uniform float level,waterEnabled;uniform vec3 underwaterSun;
vec3 coastShadowPoint(vec3 p){
 vec3 l=normalize(underwaterSun),b=-refract(-l,vec3(0.,1.,0.),1./1.333);
 float depth=max(level-p.y,0.)*waterEnabled;
 p.xz+=(b.xz/max(b.y,.3)-l.xz/max(l.y,.065))*depth;
 return p;
}`;

// A quiet mineral basin: its physical relief comes from the common height
// field. The licensed mineral scan contributes restrained colour and normal
// variation; there is no jewellery contact AO or baked fish shadow.
// `object` remains an optional compatibility argument for the scene adapter.
export async function createBed(uniforms, object=null,{heightAt=floorHeight,wordmark=null}={}){
 const geometry=new THREE.PlaneGeometry(8,8,192,192);geometry.rotateX(-Math.PI/2);
 const positions=geometry.attributes.position;
 for(let i=0;i<positions.count;i++)positions.setY(i,heightAt(positions.getX(i),positions.getZ(i)));
 geometry.computeVertexNormals();
 const loaded=await Promise.allSettled(['sand-color','sand-normal'].map(name=>new THREE.TextureLoader().loadAsync(new URL(`./assets/pbr/${name}.jpg`,import.meta.url).href)));
 const failed=loaded.find(r=>r.status==='rejected');
 if(failed){geometry.dispose();for(const result of loaded)if(result.status==='fulfilled')result.value.dispose();throw failed.reason;}
 const textures=loaded.map(r=>r.value);
 for(const texture of textures){texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.repeat.set(9,9);texture.anisotropy=8;}
 textures[0].colorSpace=THREE.SRGBColorSpace;
 const material=new THREE.MeshStandardMaterial({map:textures[0],normalMap:textures[1],normalScale:new THREE.Vector2(.075,.075),roughness:.94,metalness:0});
 material.color.setRGB(1.02,.98,.86);
 material.userData.coastBed=true;
 enhanceMaterial(material,uniforms,null,wordmark);
 const mesh=new THREE.Mesh(geometry,material);mesh.receiveShadow=true;mesh.castShadow=true;mesh.customDepthMaterial=createCoastalDepth(uniforms);mesh.name='Continuous fine-sand foreshore';return mesh;
}

export function createCoastalDepth(uniforms){
 const depth=new THREE.MeshDepthMaterial({depthPacking:THREE.BasicDepthPacking});
 depth.onBeforeCompile=shader=>{
  Object.assign(shader.uniforms,uniforms);
  shader.vertexShader=shadowWarp+'\n'+shader.vertexShader;
  shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>',`vec4 mvPosition=viewMatrix*vec4(coastShadowPoint((modelMatrix*vec4(transformed,1.)).xyz),1.);gl_Position=projectionMatrix*mvPosition;`);
 };
 depth.customProgramCacheKey=()=> 'coastal-refracted-shadow-v1';return depth;
}

// Project submerged vertices through the mean interface before rasterization.
// This keeps thin moving silhouettes contiguous. Snell's boundary point is
// solved along the camera/object horizontal line; waves then perturb this
// already-refracted capture, rather than iterating between fish and bed depth.

const mineralVariation=`
float mineralHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float mineralNoise(vec2 p){
 vec2 cell=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(mineralHash(cell),mineralHash(cell+vec2(1.,0.)),f.x),
 mix(mineralHash(cell+vec2(0.,1.)),mineralHash(cell+vec2(1.,1.)),f.x),f.y);
}
float mineralCloud(vec2 p){
 // Two broad scales, with no high-frequency octaves or periodic tiling.
 return .72*mineralNoise(p*.68+vec2(2.3,8.1))+.28*mineralNoise(p*1.91+vec2(17.2,3.7));
}
`;

export function enhanceMaterial(material,uniforms,contactMap=null,wordmark=null){
 const isBed=material.userData.coastBed===true;
 material.onBeforeCompile=shader=>{
  Object.assign(shader.uniforms,uniforms);
  shader.vertexShader='varying vec3 coastPosition;\n'+shadowWarp+'\n'+apparentProjection+'\n'+shader.vertexShader;
  shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>',`vec4 mvPosition=viewMatrix*vec4(coastApparentPosition((modelMatrix*vec4(transformed,1.)).xyz),1.);gl_Position=projectionMatrix*mvPosition;`);
  shader.vertexShader=shader.vertexShader.replace('#include <worldpos_vertex>','#include <worldpos_vertex>\ncoastPosition=(modelMatrix*vec4(transformed,1.)).xyz;');
  shader.vertexShader=shader.vertexShader.replace('#include <shadowmap_vertex>',THREE.ShaderChunk.shadowmap_vertex.replace('shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias, 0 );','shadowWorldPosition = vec4(coastShadowPoint(worldPosition.xyz + shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias), 1.);'));
  shader.fragmentShader=`varying vec3 coastPosition;uniform sampler2D causticMap,surfaceMap,wetMap;uniform float level,waterEnabled;uniform vec3 underwaterSun;\n`+(isBed?mineralVariation:'')+shader.fragmentShader;
  if(isBed)shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`#ifdef USE_MAP
 vec4 sampledDiffuseColor=texture2D(map,vMapUv);
 // Preserve the photographed albedo and grain. Replacing it with a nearly
 // constant grey luminance was making the entire bed look like frosted glass.
 diffuseColor.rgb*=sampledDiffuseColor.rgb*1.85;
#endif`);
  shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
   vec2 coastUV=coastPosition.xz/4.+.5;
   float waterY=level+texture2D(surfaceMap,coastUV).r;
   float immersed=smoothstep(-.001,.018,waterY-coastPosition.y)*waterEnabled;
   float capillaryWet=.82*exp(-max(coastPosition.y-waterY,0.)/.026);
   float wet=max(immersed,max(capillaryWet,texture2D(wetMap,coastUV).r)*waterEnabled);
   vec3 coastUnderLight=-refract(-normalize(underwaterSun),vec3(0.,1.,0.),1./1.333);
   float airCos=max(underwaterSun.y,0.),waterCos=coastUnderLight.y;
   float rs=(airCos-1.333*waterCos)/(airCos+1.333*waterCos);
   float rp=(1.333*airCos-waterCos)/(1.333*airCos+waterCos);
   float interfaceTransmission=1.-.5*(rs*rs+rp*rp);
   diffuseColor.rgb*=mix(1.,.76,wet);
   ${isBed?'diffuseColor.rgb*=mix(vec3(1.04,1.01,.96),vec3(1.),immersed);diffuseColor.rgb*=.93+.10*mineralCloud(coastPosition.xz);':''}
  `);
  shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor*=mix(1.,.70,wet);');
  const coastalLights=THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );',`getDirectionalLightInfo( directionalLight, directLight );
   directLight.direction=normalize(mix(directLight.direction,mat3(viewMatrix)*coastUnderLight,immersed));
   directLight.color*=mix(1.,airCos/max(waterCos,.3)*interfaceTransmission,immersed);
  `).replaceAll('directionalLightShadow.shadowRadius',`max(directionalLightShadow.shadowRadius,${isBed?'4.5':'2.0'})`)
   .replaceAll('directionalLightShadow.shadowIntensity','(directionalLightShadow.shadowIntensity*mix(1.,.46,immersed))');
  shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_begin>',coastalLights);
  shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
   float opticalDepth=max(waterY-coastPosition.y,0.);
   vec3 downTransmission=exp(-vec3(2.3,.70,.16)*opticalDepth/max(coastUnderLight.y,.3));
   // A broad atmospheric light opening, evaluated in world space at the
   // refracted beam's entry point. This authored cloud-shadow approximation
   // gives the far water cool shade and the near basin a clear side light.
   // Fish, pearl and sand all receive the same opening; no screen overlay.
   vec2 lightEntry=coastPosition.xz+coastUnderLight.xz*opticalDepth/max(coastUnderLight.y,.3);
   float openingAxis=lightEntry.y+lightEntry.x*.40;
   float openSky=smoothstep(-.85,.72,openingAxis);
   float cloudShade=1.-.40*exp(-pow((lightEntry.x+.72)/.52,2.)-pow((lightEntry.y+.75)/.70,2.));
   float directWindow=mix(.20,1.12,openSky)*cloudShade;
   // Average the photon field over a few centimetres of bed. Fine bright
   // lattice is suppressed while broad focused pools remain responsive to
   // exactly the same water-surface slopes and sun as the reflections.
   vec2 spread=vec2(.004,0.);
   float gathering=texture2D(causticMap,coastUV).r*.28;
   gathering+=(texture2D(causticMap,coastUV+spread.xy).r+texture2D(causticMap,coastUV-spread.xy).r
    +texture2D(causticMap,coastUV+spread.yx).r+texture2D(causticMap,coastUV-spread.yx).r)*.12;
   gathering+=(texture2D(causticMap,coastUV+vec2(.003,.003)).r+texture2D(causticMap,coastUV-vec2(.003,.003)).r
    +texture2D(causticMap,coastUV+vec2(.003,-.003)).r+texture2D(causticMap,coastUV+vec2(-.003,.003)).r)*.06;
   // Photon sources cover a finite water patch. Blend to average irradiance
   // where the incoming ray leaves that patch, avoiding a false dark seam.
   vec2 entry=coastPosition.xz+coastUnderLight.xz*opticalDepth/max(coastUnderLight.y,.3);
   float sourceCoverage=smoothstep(.03,.40,2.-max(abs(entry.x),abs(entry.y)));
   float causticWindow=smoothstep(.035,.12,opticalDepth)*(1.-smoothstep(.30,.65,opticalDepth));
   float focus=mix(1.,clamp(gathering,.84,1.68),.50*sourceCoverage*causticWindow*immersed);
   reflectedLight.directDiffuse*=mix(vec3(1.),downTransmission,immersed)*directWindow*focus;
   reflectedLight.directSpecular*=mix(vec3(1.),downTransmission,immersed)*directWindow;
   // Diffuse skylight has no narrow beam to focus into a caustic lattice.
   reflectedLight.indirectDiffuse*=mix(vec3(1.),exp(-vec3(2.3,.70,.16)*opticalDepth*1.2),immersed)*mix(.36,1.,openSky);
  `);
  if(wordmark)applyCoastalWordmark(shader,wordmark);
 };
 material.customProgramCacheKey=()=>`coastal-living-water-${isBed?'mineral-bed':'object'}${wordmark?'-wordmark':''}-v1`;
}
