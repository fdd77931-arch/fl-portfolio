// Shared perspective ray construction for the image and pointer-water intersection.
export function screenToWater(u,v,aspect,level=0){
  const x=(u-.5)*aspect*1.8,y=(.5-v)*1.8;
  const t=(level-2.8)/(-2.8+y*.3387);
  return [x*t,1.008+(-1.008-y*.9409)*t];
}
export const CAMERA_GLSL=`
 vec2 p=(vUv-.5)*vec2(aspect,1.)*1.8;
 vec3 origin=vec3(0.,2.8,1.008);
 vec3 ray=normalize(vec3(p.x,-2.8+p.y*.3387,-1.008-p.y*.9409));
`;
