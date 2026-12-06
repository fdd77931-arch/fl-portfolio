const smooth=(a,b,value)=>{const t=Math.max(0,Math.min(1,(value-a)/(b-a)));return t*t*(3-2*t);};
const mix=(a,b,t)=>a.map((value,index)=>value+(b[index]-value)*t);
export const noonElevation=65*Math.PI/180;

// The palette follows solar altitude, not scroll progress. The same atmosphere
// is therefore recovered on reverse scroll and on the following morning.
// Values are linear radiance colours; the brighter cloud bank is part of this
// sky, so the water, pearl lettering and fish all receive the same light.
export function fishSkyPalette(solar){
 const height=solar.direction[1];
 const morning=1-smooth(-.35,.35,solar.direction[0]);
 const warmth=Math.max(1-smooth(.10,.44,height),morning*.65*(1-smooth(.45,.85,height)))*smooth(-.24,-.07,height);
 const afterglow=1-smooth(-.04,.18,height);
 const twilight=afterglow*warmth;
 return {
  warmth,afterglow,morning,
  zenith:mix([.075,.225,.42],mix([.16,.20,.39],[.24,.25,.43],morning),twilight),
  horizon:mix([.30,.53,.62],mix([.42,.38,.49],[.49,.44,.57],morning),twilight),
  cloudColor:mix([1,.78,.50],mix([1,.42,.50],[1,.61,.68],morning),afterglow),
  cloudEdge:mix([1,.91,.72],[.76,.64,.86],afterglow),
  // A narrow directional source can appear luminous in reflection without
  // washing the entire seabed in orange diffuse light.
  cloudRadiance:32.0+35*warmth,
  // Resolved illumination from the broad luminous cloud bank after the solar
  // disc has set. It is a soft atmospheric source, never a second visible sun.
  atmosphericStrength:.38*smooth(-.30,-.10,height)*(1-smooth(.04,.24,height)),
  atmosphericColor:mix([1,.89,.69],mix([1,.56,.64],[.76,.74,1],morning),afterglow),
 };
}

// Adapt to the existing shared sky-energy budget, with a readable silver-blue
// night and bounded twilight exposure. This changes display adaptation only;
// it does not multiply a second sun into the water or flatten scene colour.
export function fishSceneExposure(daylight,sunHeight){
 const horizontal=Math.min(1,Math.max(0,sunHeight)/Math.sin(noonElevation));
 const dayExposure=1.32/(.205+.795*horizontal);
 return 1/(daylight/dayExposure+(1-daylight)/32);
}

export function coastalSkySettings(solar){
 const daylight=solar.ambientDaylight;
 const horizontal=Math.min(1,Math.max(0,solar.direction[1])/Math.sin(noonElevation));
 const dayBlend=smooth(.015,.22,daylight);
 // A horizontal sky-energy budget, distinct from the day/night colour blend.
 // Scattered skylight takes over near the horizon, before night adaptation.
 // This keeps civil twilight readable without bringing daytime fill back.
 // At 17:30 this changes direct/fill from .105 to about .6, without boosting sun.
 // This is a calibrated concept-coast approximation, not atmospheric photometry.
 const twilight=.05+.07*(1-smooth(0,.12,solar.direction[1]));
 const environmentIntensity=.020+.70*daylight*(twilight+(1-twilight)*horizontal);
 return {environmentIntensity,dayBlend,hdrBlend:smooth(.10,.38,solar.elevation),cloudContrast:.10+.08*dayBlend};
}

// Integral of L*cos(theta)/PI for an up-facing receiver. Input rows run +Y to -Y.
// Account for the same horizon-preserving latitude warp used by the sky shader.
export function skyDiffuseLuminance(data,width,height,sourceElevation,targetElevation){
 const source=sourceElevation/(Math.PI/2),target=targetElevation/(Math.PI/2);
 const k=target*(1-source)/(source*(1-target));
 const warp=s=>k*s/(1+(k-1)*s)*Math.PI/2;
 let irradiance=0;
 for(let y=0;y<height/2;y++){
  const upper=warp(1-2*y/height),lower=warp(1-2*(y+1)/height);
  const weight=(Math.sin(upper)**2-Math.sin(lower)**2)/width;
  for(let x=0;x<width;x++){
   const i=(y*width+x)*4;
   irradiance+=(.2126*data[i]+.7152*data[i+1]+.0722*data[i+2])*weight;
  }
 }
 return irradiance;
}
