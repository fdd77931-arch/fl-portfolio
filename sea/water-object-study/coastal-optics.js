import {field} from './scene-field.js';

// The former independent X/Z wiggles are now derivatives of four small
// capillary waves. Height, refraction, focusing and reflection share this map.
export const capillaryModes=[
 {kx:146,kz:63,amplitude:.000044,phase:.4},
 {kx:208,kz:-97,amplitude:.000030,phase:2.1},
 {kx:99,kz:171,amplitude:.000032,phase:4.5},
 {kx:-157,kz:213,amplitude:.000023,phase:1.3},
].map(w=>{const k=Math.hypot(w.kx,w.kz);return {...w,omega:Math.sqrt((9.81*k+.000074*k**3)*Math.tanh(k*.25))};});

export function capillaryAt(x,z,seconds){
 const result=[0,0,0];
 for(const w of capillaryModes){const phase=x*w.kx+z*w.kz-seconds*w.omega+w.phase,slope=w.amplitude*Math.cos(phase);result[0]+=w.amplitude*Math.sin(phase);result[1]+=slope*w.kx;result[2]+=slope*w.kz;}
 return result;
}
const f=n=>n.toFixed(9);
export const capillaryGLSL=`vec3 capillaryAt(vec2 p){vec3 s=vec3(0.);float phase;vec2 k;
${capillaryModes.map(w=>`k=vec2(${f(w.kx)},${f(w.kz)});phase=dot(p,k)-seconds*${f(w.omega)}+${f(w.phase)};s+=${f(w.amplitude)}*vec3(sin(phase),k*cos(phase));`).join('\n')}
return s;}`;

export const coastalSurfaceFragment=`precision highp float;varying vec2 vUv;${field}
${capillaryGLSL}
void main(){
 vec2 p=(vUv-.5)*SPAN;vec3 s=calculateSea(p),micro=capillaryAt(p);
 float mask=shoreMask(p);const float d=.001;
 vec2 gradient=vec2(shoreMask(p+vec2(d,0))-shoreMask(p-vec2(d,0)),shoreMask(p+vec2(0,d))-shoreMask(p-vec2(0,d)))/(2.*d);
 s+=vec3(micro.x*mask,micro.yz*mask+micro.x*gradient);
 gl_FragColor=vec4(s,1.);
}`;

// The coastal solver already stores metres and metre/metre slopes. Both water
// optics and bottom focusing consume this same map; no legacy height gain.
export const physicalCoastalSurfaceFragment=`precision highp float;varying vec2 vUv;${field}
${capillaryGLSL}
void main(){
 vec2 p=(vUv-.5)*SPAN;
 vec3 s=texture2D(stateMap,vUv).rgb+capillaryAt(p)*.35;
 // Keep a quiet moving surface between gestures. Background wave slopes must
 // not continuously enter the highlight lobe that makes touch legible.
 if(diagnostic!=3)s+=windAt(p)*.22;
 float mask=shoreMask(p);const float d=.001;
 vec2 gradient=vec2(shoreMask(p+vec2(d,0))-shoreMask(p-vec2(d,0)),shoreMask(p+vec2(0,d))-shoreMask(p-vec2(0,d)))/(2.*d);
 gl_FragColor=vec4(s.x*mask,s.yz*mask+s.x*gradient,1.);
}`;

// A photon triangle covers a 4/240 m source cell. Average the shared slope over
// that footprint instead of aliasing tiny capillaries into large moving caustics.
// This is a 2x2 box quadrature, not an exact band-limited fluid reconstruction.
export const physicalCoastalCausticVertex=`varying vec2 source,destination;varying float wet;${field}
void main(){
 vec2 p=(uv-.5)*SPAN;float d=SPAN/(240.*4.);
 vec3 s=sea(p),origin=vec3(p.x,level+s.x,p.y);
 vec2 slope=(sea(p+vec2(-d,-d)).yz+sea(p+vec2(d,-d)).yz+sea(p+vec2(-d,d)).yz+sea(p+vec2(d,d)).yz)*.25;
 vec3 dir=refract(-lightDirection,normalize(vec3(-slope.x,1.,-slope.y)),1./1.333);
 float distance=trace(origin,dir,2.);
 vec3 hit=origin+dir*min(distance,2.);
 source=p;destination=hit.xz;
 wet=distance<=2.?smoothstep(.001,.025,mapScene(origin).x):0.;
 gl_Position=vec4(hit.xz/(SPAN*.5),0.,1.);
}`;
