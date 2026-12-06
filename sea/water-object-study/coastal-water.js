import * as THREE from 'three';
import {FLOOR_GLSL} from './fish-field.js';
import {Reflector} from '../node_modules/three/examples/jsm/objects/Reflector.js';

const vertex=`varying vec3 worldPoint;uniform sampler2D surfaceMap;uniform float level;
#include <common>
#include <shadowmap_pars_vertex>
void main(){vec3 p=position;vec2 uv=p.xz/4.+.5;vec3 s=texture2D(surfaceMap,uv).rgb;p.y=level+s.r;worldPoint=p;vec4 worldPosition=vec4(p,1.),mvPosition=viewMatrix*worldPosition;vec3 transformedNormal=normalMatrix*normalize(vec3(-s.y,1.,-s.z));
#include <shadowmap_vertex>
gl_Position=projectionMatrix*mvPosition;}`;
const fragment=`
precision highp float;
varying vec3 worldPoint;
uniform sampler2D sceneColor,sceneDepth,reflectionColor,surfaceMap,touchMap,skyMap,reflectionDepth;
uniform mat4 inverseViewProjection,viewProjection,reflectionMatrix;
uniform float skyIntensity,displayExposure;
uniform int reflectionDiagnostic;
uniform vec2 resolution;uniform float level;uniform bool receiveShadow;
uniform vec3 sunDirection,sunColor,moonDirection,moonColor;
#include <common>
#include <packing>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${FLOOR_GLSL}
vec3 scenePosition(vec2 uv){float d=texture2D(sceneDepth,uv).r;vec4 w=inverseViewProjection*vec4(uv*2.-1.,d*2.-1.,1.);return w.xyz/w.w;}
vec2 project(vec3 p){vec4 q=viewProjection*vec4(p,1.);return q.xy/q.w*.5+.5;}
vec3 sourceGlint(vec3 n,vec3 v,vec3 direction,vec3 irradiance,float normalVariance,float exposure){
 // Lenn's bounded, soft lobe replaces the unresolved HDR solar disc. It is a
 // display treatment of this same reflection, not an additional glow layer.
 vec3 adapted=irradiance*exposure;
 float peak=max(max(adapted.r,adapted.g),adapted.b);
 if(peak<=.000001)return vec3(0.);
 vec3 halfRay=normalize(direction+v);
 float exponent=1./(1./900.+normalVariance);
 float lobe=pow(max(dot(n,halfRay),0.),exponent);
 float restingLobe=pow(max(halfRay.y,0.),exponent);
 // Resting water carries the sky. Only a tilted wave adds a bright ridge.
 float ridge=max(lobe-restingLobe,0.);
 return .14*(adapted/(1.+peak))*ridge/exposure;
}
vec3 reflectedEnvironment(vec3 r){
 // The plane's local axes are world (X,-Z,Y). Project the outgoing reflected
 // direction, rather than sliding the mirror texture by an arbitrary offset.
 vec4 q=reflectionMatrix*vec4(r.x,-r.z,r.y,0.);
 vec2 uv=q.xy/q.w;
 vec2 skyUV=vec2(atan(r.z,r.x)/(2.*PI)+.5,asin(clamp(r.y,-1.,1.))/PI+.5);
 vec3 sky=texture2D(skyMap,skyUV).rgb*skyIntensity;
 if(q.w<=0.||any(lessThan(uv,vec2(.002)))||any(greaterThan(uv,vec2(.998))))return sky;
 // Sample the unfiltered sky in its own coordinates. The planar pass remains
 // available for exposed near-bank geometry; this is not curved-surface SSR.
 if(texture2D(reflectionDepth,uv).r>.9999)return sky;
 return texture2D(reflectionColor,uv).rgb;
}
void main(){
 vec2 uv=gl_FragCoord.xy/resolution;vec3 bottom=scenePosition(uv);
 vec2 waterUV=worldPoint.xz/4.+.5;
 vec3 s=texture2D(surfaceMap,waterUV).rgb;
 vec3 n=normalize(vec3(-s.y,1.,-s.z)),v=normalize(cameraPosition-worldPoint);
 vec3 reflectedRay=reflect(-v,n),dx=dFdx(n),dy=dFdy(n);
 // Derivatives must be evaluated before any nonuniform shoreline discard.
 float normalVariance=(dot(dx,dx)+dot(dy,dy))/12.;
 // The final multisampled depth buffer owns shoreline coverage. A resolved
 // texture depth cannot discard a pixel shared with a thin fish silhouette.
 vec3 ray=refract(-v,n,1./1.333);
 vec3 flatRay=refract(-v,vec3(0.,1.,0.),1./1.333);
 // The opaque capture already contains mean-interface Snell refraction.
 // Apply only the differential wave angle. A continuous reference depth
 // avoids selecting fish/bed alternately at a small moving silhouette.
 float localDepth=worldPoint.y-floorHeight(worldPoint.xz);
 if(localDepth<=0.)discard;
 float sampleDepth=min(.70,localDepth);
 vec3 flatPoint=worldPoint+flatRay*sampleDepth/max(-flatRay.y,.2);
 vec3 bentPoint=worldPoint+ray*sampleDepth/max(-ray.y,.2);
 vec2 offset=project(bentPoint)-project(flatPoint);
 vec2 sampleUV=clamp(uv+offset,vec2(.001),vec2(.999));
 vec3 apparentHit=scenePosition(sampleUV);
 if(apparentHit.y>=worldPoint.y-.002){sampleUV=uv;apparentHit=bottom;}
 float depth=max(worldPoint.y-apparentHit.y,0.)*1.333;
 float distanceInWater=depth/max(-ray.y,.2);
 vec3 transmittance=exp(-vec3(4.6,.88,.27)*distanceInWater);
 vec3 transmission=texture2D(sceneColor,sampleUV).rgb*transmittance;
 // The small in-scatter has the same illumination as the direct lights.
 transmission+=(1.-transmittance)*vec3(.018,.13,.15)*(sunColor+moonColor)*.14;
 vec3 reflected=reflectedEnvironment(reflectedRay);
 float physicalFresnel=.0204+.9796*pow(1.-max(dot(n,v),0.),5.);
 // Only the propagated touch field changes the authored contrast; background
 // wind must not turn the whole surface into a permanent reflective coating.
 vec2 touchSlope=texture2D(touchMap,waterUV).gb;
 float touchResponse=.10*(1.-exp(-dot(touchSlope,touchSlope)/.0016));
 float f=min(physicalFresnel+.004+touchResponse,.36);
 // The last millimetres are an incomplete water film over rough wet sand.
 // Fade its coherent reflection by depth instead of drawing a bright contour.
 f*=mix(.28,1.,smoothstep(.002,.050,localDepth));
 float exposure=max(displayExposure,.0001);
 // The HDR sky lights the coast unchanged. Its water reflection uses a soft,
 // hue-preserving shoulder: a tilted ripple must not reveal a blown-out cloud
 // as a white folded patch. The bound is evaluated after display adaptation.
 float reflectedPeak=max(max(reflected.r,reflected.g),reflected.b)*exposure;
 reflected*=14.0/(14.0+reflectedPeak);
 // Use the same per-pixel viewing ray for the resolved solar glint and sky
 // reflection. A shared screen-wide view had painted an even satin sheen
 // across normals that would not reflect the source toward this observer.
 vec3 glint=getShadowMask()*(sourceGlint(n,v,sunDirection,sunColor,normalVariance,exposure)+sourceGlint(n,v,moonDirection,moonColor,normalVariance,exposure));
 if(reflectionDiagnostic==1||reflectionDiagnostic==3)glint=vec3(0.);
 if(reflectionDiagnostic==2||reflectionDiagnostic==3)reflected=vec3(0.);
 vec3 color=transmission*(1.-f)+reflected*f+glint;
 // Follow the displaced surface all the way onto the shore. Pixel coverage
 // and a thin wet film merge into the sand without a uniform white waterline.
 float filmCoverage=smoothstep(0.,max(.0055,fwidth(localDepth)*1.25),localDepth);
 color=mix(texture2D(sceneColor,uv).rgb,color,filmCoverage);
 
 gl_FragColor=vec4(color,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;

export function createCoastalWater(renderer,scene,camera,shared){
 const underwater=new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType,samples:2,depthTexture:new THREE.DepthTexture(1,1,THREE.UnsignedIntType)});
 const mirror=new Reflector(new THREE.PlaneGeometry(8,8),{textureWidth:512,textureHeight:512,multisample:0,clipBias:.0001});
 mirror.rotation.x=-Math.PI/2;
 mirror.getRenderTarget().depthTexture=new THREE.DepthTexture(512,512,THREE.UnsignedIntType);
 const uniforms={...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),...shared,
  sceneColor:{value:underwater.texture},sceneDepth:{value:underwater.depthTexture},
  reflectionColor:{value:mirror.getRenderTarget().texture},reflectionMatrix:{value:mirror.material.uniforms.textureMatrix.value},
  inverseViewProjection:{value:new THREE.Matrix4()},viewProjection:{value:new THREE.Matrix4()},resolution:{value:new THREE.Vector2(1,1)},
  sunDirection:{value:new THREE.Vector3()},sunColor:{value:new THREE.Vector3()},moonDirection:{value:new THREE.Vector3()},moonColor:{value:new THREE.Vector3()},
  skyMap:{value:null},skyIntensity:{value:1},displayExposure:{value:1},touchMap:{value:null},
  reflectionDepth:{value:mirror.getRenderTarget().depthTexture},reflectionDiagnostic:{value:0}};
 const geometry=new THREE.PlaneGeometry(4,4,256,256);geometry.rotateX(-Math.PI/2);
 const water=new THREE.Mesh(geometry,new THREE.ShaderMaterial({uniforms,vertexShader:vertex,fragmentShader:fragment,lights:true}));
 water.name='Living water interface';water.renderOrder=1;water.receiveShadow=true;scene.add(water);
 let disposed=false;
 return {water,uniforms,
  resize(w,h){underwater.setSize(w,h);uniforms.resolution.value.set(w,h);mirror.getRenderTarget().setSize(Math.min(768,w),Math.min(768,h));},
  render(interfaceVisible=true){
   uniforms.displayExposure.value=renderer.toneMappingExposure;
   camera.updateMatrixWorld();uniforms.viewProjection.value.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
   uniforms.inverseViewProjection.value.copy(uniforms.viewProjection.value).invert();
   const shadowAutoUpdate=renderer.shadowMap.autoUpdate;
   try{
    // Fish and bed share one opaque underwater colour/depth pass. No glass
    // receiver, BVH, fast material, photon map or glass resolve is executed.
    water.visible=false;
    renderer.setRenderTarget(underwater);renderer.render(scene,camera);renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate=false;
    mirror.position.y=shared.level.value;mirror.updateMatrixWorld();
    // The reflected camera lives below the interface: it must clip actual
    // bank geometry, never the underwater virtual-camera Snell projection.
    shared.waterEnabled.value=0;mirror.onBeforeRender(renderer,scene,camera);shared.waterEnabled.value=1;
    water.visible=interfaceVisible;renderer.render(scene,camera);
   }finally{
    shared.waterEnabled.value=1;water.visible=interfaceVisible;renderer.setRenderTarget(null);renderer.shadowMap.autoUpdate=shadowAutoUpdate;
   }
  },
  dispose(){if(disposed)return;disposed=true;scene.remove(water);underwater.dispose();mirror.dispose();mirror.geometry.dispose();geometry.dispose();water.material.dispose();}
 };
}
