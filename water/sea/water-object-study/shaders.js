import {field} from './scene-field.js';
import {CAMERA_GLSL} from './camera.js';
export const vertex='varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position,1.);}';
export const fragment=`precision highp float;varying vec2 vUv;uniform bool showWater;${field}
void main(){
 ${CAMERA_GLSL}
 float waterT=(level-origin.y)/ray.y;
 vec3 waterPoint=origin+ray*waterT;
 for(int i=0;i<3;i++){float h=sea(waterPoint.xz).x;waterT=(level+h-origin.y)/ray.y;waterPoint=origin+ray*waterT;}
 float dryT=trace(origin,ray,waterT+.01);
 vec3 color;
 if(!showWater||dryT<waterT-.002){float t=showWater?dryT:trace(origin,ray,5.);color=t<=5.?shade(origin+ray*t,false,-ray):sky(ray);}
 else{
  vec3 n=seaNormal(waterPoint.xz);
  vec3 refracted=refract(ray,diagnostic==5?vec3(0.,1.,0.):n,1./1.333);
  float distance=trace(waterPoint,refracted,2.);
  vec3 hit=waterPoint+refracted*distance;
  vec3 trans=transmission(distance);
  vec3 bottom=(distance<=2.?shade(hit,true,-refracted):vec3(0.))*trans+sky(vec3(0,1,0))*(1.-trans)*.025;
  vec3 reflected=reflect(ray,n),env=sky(reflected);
  // A reflected ray can meet exposed terrain as well as the sky.
  float r=trace(waterPoint+n*.002,reflected,1.);if(r<1.)env=shade(waterPoint+n*.002+reflected*r,false,-reflected);
  float fresnel=.0204+.9796*pow(1.-max(dot(-ray,n),0.),5.);
  // Resolve a finite solar disc rather than a broad painted specular lobe.
  float sourceCos=dot(reflected,lightDirection),radiusCos=cos(.00465);
  float footprint=max(fwidth(sourceCos),.000002);
  float disc=smoothstep(radiusCos-footprint,radiusCos+footprint,sourceCos)*min(1.,(1.-radiusCos)/footprint);
  if(r>=1.)env+=sunIrradiance*disc/(6.2831853*(1.-radiusCos));
  color=diagnostic==4?bottom:mix(bottom,env,fresnel);
 }
 color=max(color,vec3(0.))*.65;
 color=clamp((color*(2.51*color+.03))/(color*(2.43*color+.59)+.14),0.,1.);
 gl_FragColor=vec4(pow(color,vec3(1./2.2)),1.);
}`;
export const causticVertex=`varying vec2 source,destination;varying float wet;${field}
void main(){
 vec2 p=(uv-.5)*SPAN;
 vec3 s=sea(p),origin=vec3(p.x,level+s.x,p.y);
 vec3 dir=refract(-lightDirection,seaNormal(p),1./1.333);
 float distance=trace(origin,dir,2.);
 vec3 hit=origin+dir*min(distance,2.);
 source=p;destination=hit.xz;
 wet=distance<=2.?smoothstep(.001,.025,mapScene(origin).x):0.;
 gl_Position=vec4(hit.xz/(SPAN*.5),0.,1.);
}`;
export const causticFragment=`precision highp float;varying vec2 source,destination;varying float wet;
void main(){vec2 a=dFdx(source),b=dFdy(source),c=dFdx(destination),d=dFdy(destination);float before=abs(a.x*b.y-a.y*b.x),after=abs(c.x*d.y-c.y*d.x);float intensity=min(before/max(after,.0000001),4.);gl_FragColor=vec4(vec3(intensity*wet),1.);}`;

export const surfaceFragment=`precision highp float;varying vec2 vUv;${field}
void main(){gl_FragColor=vec4(calculateSea((vUv-.5)*SPAN),1.);}`;
