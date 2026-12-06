// A sheltered coast has a prevailing ripple direction. Two slow swells carry
// a restrained, directional capillary-gravity spectrum; this avoids the former
// isotropic, rounded blobs. The independent GPU touch solver is unchanged.
let seed=1729;
const random=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296;};
export const windComponents=Array.from({length:12},(_,i)=>{
  const swell=i<2;
  const k=swell?7+i*3.2:30*Math.pow(4.2,(i-2+.3+.5*random())/10);
  const angle=swell?.25+i*1.1:1.05+(random()-.5)*1.35;
  return {kx:k*Math.cos(angle),kz:k*Math.sin(angle),amplitude:swell?.0009:.0016*Math.pow(30/k,1.95),omega:.20*Math.sqrt(9.81*k*Math.tanh(k*.25)),phase:random()*Math.PI*2};
});
const f=n=>n.toFixed(9);
export const WIND_GLSL=`vec3 windAt(vec2 p){float h=0.;vec2 g=vec2(0.);float phase;vec2 k;
${windComponents.map(w=>`k=vec2(${f(w.kx)},${f(w.kz)});phase=dot(p,k)-seconds*${f(w.omega)}+${f(w.phase)};h+=${f(w.amplitude)}*sin(phase);g+=${f(w.amplitude)}*k*cos(phase);`).join('\n')}
return vec3(h,g);}`;
