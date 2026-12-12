// One gently sculpted submerged basin, in metres. The CPU safety field and
// GPU refraction/caustics use the same expression and the same vertical datum.
import {WIND_GLSL} from './wind.js';
import {capillaryGLSL} from './coastal-optics.js';
// A continuous fine-sand foreshore enters from the left. A few centimetres
// of tidal rise move its thin waterline; the land itself never moves.
// The cross-shore grade is gentle and monotone, with no raised bank or trough.
export const MAX_BED_GRADE=.55;
export function floorHeight(x,z){
 const d=.70*x-.62*z+1.12-.20*Math.sin(z*2.+.5),offshore=Math.max(0,d)/.35;
 // Preserve the gentle exposed sand; the submerged shelf drops smoothly
 // into the sea so the low-tide shallows cannot occupy most of the frame.
 return -.14-.09*d-.06*(Math.sqrt(d*d+.16)+d-.4)-.10*(1-Math.exp(-offshore*offshore));
}
export const FLOOR_GLSL=`float floorHeight(vec2 p){
 float d=.70*p.x-.62*p.y+1.12-.20*sin(p.y*2.+.5),offshore=max(0.,d)/.35;
 return -.14-.09*d-.06*(sqrt(d*d+.16)+d-.4)-.10*(1.-exp(-offshore*offshore));
}`;
export function wetSegment(from,to,level){
 if(!from||!to)return false;
 const length=Math.hypot(to[0]-from[0],to[1]-from[1])*4;
 const steps=Math.max(1,Math.ceil(length/.008));
 for(let i=0;i<=steps;i++){
  const t=i/steps,u=from[0]+(to[0]-from[0])*t,v=from[1]+(to[1]-from[1])*t;
  if(u<=.01||u>=.99||v<=.01||v>=.99||level-floorHeight((u-.5)*4,(v-.5)*4)<=.008)return false;
 }
 return true;
}
export function flowDirection(x,z){
 const dx=(floorHeight(x+.01,z)-floorHeight(x-.01,z))/.02;
 const dz=(floorHeight(x,z+.01)-floorHeight(x,z-.01))/.02;
 const length=Math.hypot(dx,dz)||1;
 return [dx/length,dz/length];
}
const field=`
uniform sampler2D stateMap,surfaceMap;
uniform float seconds,level;
uniform vec3 lightDirection;
uniform int diagnostic;
const float SPAN=4.;
${FLOOR_GLSL}
vec3 sea(vec2 p){return texture2D(surfaceMap,p/SPAN+.5).rgb;}
float traceFloor(vec3 origin,vec3 ray){
 float t=.001;
 for(int i=0;i<32;i++){
  vec3 p=origin+ray*t;
  float gap=p.y-floorHeight(p.xz);
  if(gap<.0003)return t;
  t+=max(.0002,gap*.85/max(-ray.y,.35));
  if(t>3.)break;
 }
 return t;
}
${WIND_GLSL}
`;
// Retain the existing GPU touch field and capillary model. Background wind
// contributes to that SAME normal map, so its reflection and caustics agree.
export const fishSurfaceFragment=`precision highp float;varying vec2 vUv;
${field}
${capillaryGLSL}
// Centimetre-scale swash survives at the mean shoreline. Its height and
// analytical slope enter the same field used by the mesh, optics and wet sand.
// The two wave trains have unequal periods and an along-shore phase drift,
// so separate parts of the beach advance and drain at different times.
vec2 shoreRamp(float a,float b,float x){
 float t=clamp((x-a)/(b-a),0.,1.);
 return vec2(t*t*(3.-2.*t),6.*t*(1.-t)/(b-a));
}
vec3 shoreSwash(vec2 p,float depth,vec2 depthGradient){
 vec2 tangent=vec2(.69,.72);float along=dot(p,tangent);
 float drift=along*3.1-seconds*.13,detail=along*7.2+seconds*.11;
 float phase=depth*65.+seconds*.94+.48*sin(drift)+.20*sin(detail);
 vec2 phaseGradient=65.*depthGradient+tangent*(1.488*cos(drift)+1.44*cos(detail));
 float group=along*2.7+seconds*.21,amplitude=.0085*(.78+.22*sin(group));
 vec2 amplitudeGradient=tangent*(.0085*.22*2.7*cos(group));
 float crest=sin(phase)+.22*sin(2.*phase+.4);
 float crestSlope=cos(phase)+.44*cos(2.*phase+.4);
 float crossPhase=along*4.7+.3;
 float second=depth*103.+seconds*1.31+sin(crossPhase);
 vec2 secondGradient=103.*depthGradient+tangent*(4.7*cos(crossPhase));
 float height=amplitude*crest+.0025*sin(second);
 vec2 gradient=amplitudeGradient*crest+amplitude*crestSlope*phaseGradient+.0025*cos(second)*secondGradient;
 vec2 land=shoreRamp(-.055,-.025,depth),sea=shoreRamp(.055,.19,depth);
 float envelope=land.x*(1.-sea.x),envelopeSlope=land.y*(1.-sea.x)-land.x*sea.y;
 return vec3(height*envelope,gradient*envelope+height*envelopeSlope*depthGradient);
}
void main(){
 vec2 p=(vUv-.5)*SPAN;
 vec3 s=texture2D(stateMap,vUv).rgb;
 vec3 ambient=capillaryAt(p)*.18;
 if(diagnostic!=3){
  ambient+=windAt(p);
  // Low, shore-parallel wavelets approach the beach. These enter the same
  // height/normal field as reflections, caustics and the existing touch waves.
  float phase=(.70*p.x-.62*p.y+1.12-.20*sin(p.y*2.+.5))*10.+seconds*1.05;
  float d=level-floorHeight(p),band=1.-smoothstep(.10,.28,d);
  float dh=.0016*sin(phase)*band;
  float e=.002;
  vec2 db=vec2(
   (1.-smoothstep(.10,.28,level-floorHeight(p+vec2(e,0.))))-(1.-smoothstep(.10,.28,level-floorHeight(p-vec2(e,0.)))),
   (1.-smoothstep(.10,.28,level-floorHeight(p+vec2(0.,e))))-(1.-smoothstep(.10,.28,level-floorHeight(p-vec2(0.,e)))))/(2.*e);
  ambient+=vec3(dh,.0016*cos(phase)*band*vec2(7.,-6.2-4.*cos(p.y*2.+.5))+.0016*sin(phase)*db);
 }
 float depth=level-floorHeight(p),mask=smoothstep(.008,.065,depth);
 // Product derivative keeps the displayed height and its optical normal in
 // agreement as wind dies away at the same dry boundary as the GPU solver.
 float e=.002;
 vec2 plusDepth=vec2(level-floorHeight(p+vec2(e,0.)),level-floorHeight(p+vec2(0.,e)));
 vec2 minusDepth=vec2(level-floorHeight(p-vec2(e,0.)),level-floorHeight(p-vec2(0.,e)));
 vec2 dm=(smoothstep(vec2(.008),vec2(.065),plusDepth)-smoothstep(vec2(.008),vec2(.065),minusDepth))/(2.*e);
 s+=vec3(ambient.x*mask,ambient.yz*mask+ambient.x*dm);
 s*=smoothstep(.004,.012,depth);
 // Do not taper this field to zero at mean depth zero: that pinned the
 // visible edge to a static contour even while the deeper water was moving.
 if(diagnostic!=3)s+=shoreSwash(p,depth,(plusDepth-minusDepth)/(2.*e));
 gl_FragColor=vec4(s,1.);
}`;
export const fishCausticVertex=`varying vec2 source,destination;varying float wet;
${field}
void main(){
 vec2 p=(uv-.5)*SPAN;float d=SPAN/(240.*4.);
 vec3 s=sea(p),origin=vec3(p.x,level+s.x,p.y);
 vec2 slope=(sea(p+vec2(-d,-d)).yz+sea(p+vec2(d,-d)).yz+sea(p+vec2(-d,d)).yz+sea(p+vec2(d,d)).yz)*.25;
 vec3 dir=refract(-lightDirection,normalize(vec3(-slope.x,1.,-slope.y)),1./1.333);
 float distance=traceFloor(origin,dir);
 vec3 hit=origin+dir*distance;
 source=p;destination=hit.xz;wet=distance<3.?smoothstep(.008,.035,level-floorHeight(p)):0.;
 gl_Position=vec4(hit.xz/(SPAN*.5),0.,1.);
}`;
