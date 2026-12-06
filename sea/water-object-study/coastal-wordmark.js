import * as THREE from 'three';
import {WORDMARK_ART} from './wordmark-data.js';
import {SVGLoader} from '../node_modules/three/examples/jsm/loaders/SVGLoader.js';

export {WORDMARK_ART};

export function coastalWordmarkBounds(aspect){
 const t=THREE.MathUtils.clamp((4/3-aspect)/(4/3-390/844),0,1),layout=t*t*(3-2*t);
 const desktop=[-1.34,.33,.73,.68],portrait=[-.88,.05,.24,.24];
 return desktop.map((value,i)=>THREE.MathUtils.lerp(value,portrait[i],layout));
}

// A thin pearly inlay in the shared bed, in metres. The water renderer refracts
// its actual world position; no separate overlay, height or emitted light.
export function createCoastalWordmark(){
 const canvas=document.createElement('canvas');
 const density=3;canvas.width=WORDMARK_ART.width*density;canvas.height=Math.ceil(WORDMARK_ART.height*density);
 const ctx=canvas.getContext('2d');
 ctx.fillStyle='black';ctx.fillRect(0,0,canvas.width,canvas.height);
 ctx.scale(density,density);ctx.fillStyle='white';
 for(const path of WORDMARK_ART.paths)ctx.fill(new Path2D(path));
 const texture=new THREE.CanvasTexture(canvas);texture.flipY=false;
 texture.minFilter=THREE.LinearMipmapLinearFilter;texture.magFilter=THREE.LinearFilter;
 texture.name='Nitor Maris · Cormorant Garamond Italic 450 vector coverage';
 return {texture,bounds:new THREE.Vector4(...coastalWordmarkBounds(16/9))};
}

export function applyCoastalWordmark(shader,wordmark){
 Object.assign(shader.uniforms,{wordmarkMap:{value:wordmark.texture},wordmarkBounds:{value:wordmark.bounds}});
 shader.fragmentShader=`uniform sampler2D wordmarkMap;uniform vec4 wordmarkBounds;
 float pearlLetter(vec2 world){
  world.y-=.018*(world.x+.40);
  vec2 uv=(world-wordmarkBounds.xy)/(wordmarkBounds.zw-wordmarkBounds.xy);
  return uv.x>0.&&uv.x<1.&&uv.y>0.&&uv.y<1.?texture2D(wordmarkMap,uv).r:0.;
 }\n`+shader.fragmentShader;
 shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
  float letterCoverage=pearlLetter(coastPosition.xz);
  // Keep the rolled edge about one display pixel wide, with a bounded world
  // width. A fixed sub-pixel bevel disappears on the desktop wordmark.
  float pearlStep=clamp(max(fwidth(coastPosition.x),fwidth(coastPosition.z))*1.5,.0024,.0055);
  vec2 pearlGradient=vec2(
   pearlLetter(coastPosition.xz+vec2(pearlStep,0.))-pearlLetter(coastPosition.xz-vec2(pearlStep,0.)),
   pearlLetter(coastPosition.xz+vec2(0.,pearlStep))-pearlLetter(coastPosition.xz-vec2(0.,pearlStep)));
  // A second, broader sample gives narrow strokes a continuous concave
  // bevel, instead of a uniformly coloured interior with a hairline edge.
  float bevelStep=pearlStep*2.4;
  vec2 broadBevel=vec2(
   pearlLetter(coastPosition.xz+vec2(bevelStep,0.))-pearlLetter(coastPosition.xz-vec2(bevelStep,0.)),
   pearlLetter(coastPosition.xz+vec2(0.,bevelStep))-pearlLetter(coastPosition.xz-vec2(0.,bevelStep)));
  float pearlEdge=letterCoverage*smoothstep(.06,.70,length(pearlGradient));
  float pearlRim=max(0.,length(pearlGradient)-letterCoverage*.60);
  diffuseColor.rgb*=1.-pearlRim*.12;
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.58,.47,.25),letterCoverage*.90);
 `);
 shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
  float pearlFilm=max(immersed,wet*wet);
  roughnessFactor=mix(roughnessFactor,mix(.43,.31,pearlFilm),letterCoverage);
 `);
 shader.fragmentShader=shader.fragmentShader.replace('#include <metalnessmap_fragment>',`#include <metalnessmap_fragment>
  metalnessFactor=mix(metalnessFactor,.08,letterCoverage);
 `);
 shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
  normal=normalize(mix(normal,nonPerturbedNormal,letterCoverage*.94));
  vec2 shapedBevel=pearlGradient*.25+broadBevel*.75;
  vec3 pearlBevel=mat3(viewMatrix)*vec3(shapedBevel.x,0.,shapedBevel.y);
  normal=normalize(normal+pearlBevel*.65*letterCoverage);
 `);
 shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
  // A restrained nacre approximation: the inlay reflects the same PMREM sky
  // as the fish and bed. Its narrow rolled edge has a second dielectric lobe;
  // this is not an emitting outline or a separate light source.
  reflectedLight.indirectSpecular*=1.+letterCoverage*(.28+.14*wet);
  #ifdef USE_ENVMAP
   if(pearlEdge>.001){
    vec3 pearlEdgeNormal=normalize(nonPerturbedNormal+pearlBevel*.32);
    vec3 pearlEdgeRadiance=getIBLRadiance(geometryViewDir,pearlEdgeNormal,.15);
    vec3 pearlEdgeBRDF=EnvironmentBRDF(pearlEdgeNormal,geometryViewDir,vec3(.075),1.,.15);
    reflectedLight.indirectSpecular+=pearlEdgeRadiance*pearlEdgeBRDF*(pearlEdge*.72);
   }
  #endif
 `);
}


// The bevel is physical geometry. Reprojection bends every letter onto the
// same continuous shore, preserving real occlusion, wetting and refraction.
export function createReliefWordmark(heightAt, material, depthMaterial) {
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WORDMARK_ART.width} ${WORDMARK_ART.height}">${WORDMARK_ART.paths.map(d=>`<path d="${d}"/>`).join('')}</svg>`;
 const parsed=new SVGLoader().parse(svg);
 const shapes=parsed.paths.flatMap(path=>path.toShapes());
 const geometry=new THREE.ExtrudeGeometry(shapes,{depth:1.6,bevelEnabled:true,bevelSegments:2,steps:1,bevelSize:.55,bevelThickness:.55,curveSegments:10});
 const original=new Float32Array(geometry.attributes.position.array);
 // SVG Y points down; mapping it to world Z reverses handedness. Reverse
 // each triangle so the upper pearl face keeps its outward, upward normal.
 for(let i=0;i<original.length;i+=9)for(let c=0;c<3;c++){
  const temp=original[i+3+c];original[i+3+c]=original[i+6+c];original[i+6+c]=temp;
 }
 const mesh=new THREE.Mesh(geometry,material);
 mesh.name='Nitor Maris · sculpted nacre in the sand';
 mesh.castShadow=true;mesh.receiveShadow=true;mesh.customDepthMaterial=depthMaterial;
 function recompose(aspect){
  const [x0,z0,x1,z1]=coastalWordmarkBounds(aspect),positions=geometry.attributes.position;
  const scale=(x1-x0)/WORDMARK_ART.width;
  for(let i=0;i<positions.count;i++){
   const x=x0+original[i*3]*scale;
   const z=z0+original[i*3+1]/WORDMARK_ART.height*(z1-z0)+.018*(x+.40);
   const relief=(original[i*3+2]-.35)*scale;
   positions.setXYZ(i,x,heightAt(x,z)+relief,z);
  }
  positions.needsUpdate=true;geometry.computeVertexNormals();geometry.computeBoundingSphere();
 }
 recompose(16/9);
 return {mesh,recompose};
}
