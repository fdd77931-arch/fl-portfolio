// Mean-interface Snell projection. The CPU form is used for geometric
// verification; the GPU form maps real submerged vertices before rasterization.
export function apparentPosition(point,camera,level){
 const depth=Math.max(level-point[1],0);
 if(depth<=0)return [...point];
 const airHeight=Math.max(camera[1]-level,.05);
 const delta=[point[0]-camera[0],point[2]-camera[2]],range=Math.hypot(...delta);
 let lo=0,hi=range;
 for(let i=0;i<16;i++){
  const a=(lo+hi)*.5,b=range-a;
  const residual=a/Math.hypot(a,airHeight)-1.333*b/Math.hypot(b,depth);
  if(residual>0)hi=a;else lo=a;
 }
 const airRange=(lo+hi)*.5,virtualDepth=depth/1.333;
 const factor=airRange/Math.max(range,.00001)*(airHeight+virtualDepth)/airHeight;
 return [camera[0]+delta[0]*factor,level-virtualDepth,camera[2]+delta[1]*factor];
}

export const APPARENT_PROJECTION_GLSL=`
vec3 coastApparentPosition(vec3 p){
 float depth=max(level-p.y,0.);
 if(depth<=0.||waterEnabled<.5)return p;
 float airHeight=max(cameraPosition.y-level,.05);
 vec2 delta=p.xz-cameraPosition.xz;
 float range=length(delta),lo=0.,hi=range;
 for(int i=0;i<16;i++){
  float a=(lo+hi)*.5,b=range-a;
  float residual=a/sqrt(a*a+airHeight*airHeight)-1.333*b/sqrt(b*b+depth*depth);
  if(residual>0.)hi=a;else lo=a;
 }
 float airRange=(lo+hi)*.5,virtualDepth=depth/1.333;
 vec2 q=cameraPosition.xz+delta*(airRange/max(range,.00001));
 vec2 virtualXZ=cameraPosition.xz+(q-cameraPosition.xz)*(airHeight+virtualDepth)/airHeight;
 return vec3(virtualXZ.x,level-virtualDepth,virtualXZ.y);
}
`;
