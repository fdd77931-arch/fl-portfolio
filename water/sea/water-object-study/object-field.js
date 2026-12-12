// A scan-derived, single-valued surface. Nodes span the bounds; rows run minZ → maxZ.
// No colour image is used as geometry. The CPU wave mask and GPU rays share this data.
export function createObjectField(height, mask, metadata) {
 const n=metadata.resolution,[x0,z0,x1,z1]=metadata.bounds,tileCells=8,tileSize=Math.ceil((n-1)/tileCells);
 const maxTiles=new Float32Array(tileSize*tileSize).fill(-1);
 for(let tz=0;tz<tileSize;tz++)for(let tx=0;tx<tileSize;tx++){
  let top=-1;
  for(let z=tz*tileCells;z<=Math.min((tz+1)*tileCells,n-1);z++)for(let x=tx*tileCells;x<=Math.min((tx+1)*tileCells,n-1);x++)if(mask[z*n+x])top=Math.max(top,height[z*n+x]);
  maxTiles[tz*tileSize+tx]=top;
 }
 function heightAt(x,z){
  const u=(x-x0)/(x1-x0)*(n-1),v=(z-z0)/(z1-z0)*(n-1);
  if(u<0||v<0||u>n-1||v>n-1)return -1;
  const ix=Math.min(Math.floor(u),n-2),iz=Math.min(Math.floor(v),n-2),i=iz*n+ix,a=u-ix,b=v-iz;
  if(!mask[i]||!mask[i+1]||!mask[i+n]||!mask[i+n+1])return -1;
  return (height[i]*(1-a)+height[i+1]*a)*(1-b)+(height[i+n]*(1-a)+height[i+n+1]*a)*b;
 }
 return {heightAt,maxTiles,tileSize,cellSize:[(x1-x0)/(n-1),(z1-z0)/(n-1)],height,mask,metadata};
}

export const OBJECT_GLSL=`
uniform sampler2D objectHeightMap,objectAppearance,objectNormalMask,objectMaxMap;
uniform vec4 objectBounds;
uniform vec2 objectYBounds;
uniform float objectResolution,objectTileSize;
vec2 objectUV(vec2 p){return ((p-objectBounds.xy)/(objectBounds.zw-objectBounds.xy)*(objectResolution-1.)+.5)/objectResolution;}
vec4 objectCell(vec2 cell){
 vec2 uv=(cell+.5)/objectResolution,e=vec2(1./objectResolution,0.);
 return vec4(texture2D(objectHeightMap,uv).r,texture2D(objectHeightMap,uv+e).r,texture2D(objectHeightMap,uv+e.yx).r,texture2D(objectHeightMap,uv+e+e.yx).r);
}
bool objectCellValid(vec2 cell){
 vec2 uv=(cell+.5)/objectResolution,e=vec2(1./objectResolution,0.);
 return min(min(texture2D(objectNormalMask,uv).a,texture2D(objectNormalMask,uv+e).a),min(texture2D(objectNormalMask,uv+e.yx).a,texture2D(objectNormalMask,uv+e+e.yx).a))>.99;
}
float objectHeight(vec2 p){
 vec2 grid=(p-objectBounds.xy)/(objectBounds.zw-objectBounds.xy)*(objectResolution-1.);
 if(any(lessThan(grid,vec2(0.)))||any(greaterThan(grid,vec2(objectResolution-1.))))return -1.;
 vec2 cell=min(floor(grid),vec2(objectResolution-2.));
 if(!objectCellValid(cell))return -1.;
 vec2 f=grid-cell;vec4 h=objectCell(cell);
 return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y);
}
// Trace the actual bilinear surface, not an unsafe vertical-distance SDF.
// Max-height blocks skip only intervals whose entire ray segment is above the block.
float traceObject(vec3 origin,vec3 ray,float farLimit){
 vec3 lo=vec3(objectBounds.x,objectYBounds.x,objectBounds.y),hi=vec3(objectBounds.z,objectYBounds.y,objectBounds.w);
 vec3 enter,leave;
 for(int axis=0;axis<3;axis++){
  if(abs(ray[axis])<1e-8){if(origin[axis]<lo[axis]||origin[axis]>hi[axis])return farLimit+1.;enter[axis]=-1e10;leave[axis]=1e10;}
  else{float a=(lo[axis]-origin[axis])/ray[axis],b=(hi[axis]-origin[axis])/ray[axis];enter[axis]=min(a,b);leave[axis]=max(a,b);}
 }
 float t=max(.0001,max(enter.x,max(enter.y,enter.z))),end=min(farLimit,min(leave.x,min(leave.y,leave.z)));
 if(t>end)return farLimit+1.;
 vec2 size=(objectBounds.zw-objectBounds.xy)/(objectResolution-1.);
 vec2 velocity=ray.xz/size;
 for(int j=0;j<1152;j++){
  if(t>end)return farLimit+1.;
  vec3 p=origin+ray*(t+.0000002);
  vec2 grid=(p.xz-objectBounds.xy)/size;
  vec2 cell=clamp(floor(grid),vec2(0.),vec2(objectResolution-2.));
  vec2 tile=floor(cell/8.);
  vec2 edge=mix(tile*8.,min((tile+1.)*8.,vec2(objectResolution-1.)),step(vec2(0.),velocity));
  vec2 delta=vec2(abs(velocity.x)<1e-8?1e9:(edge.x-grid.x)/velocity.x,abs(velocity.y)<1e-8?1e9:(edge.y-grid.y)/velocity.y);
  float blockEnd=min(end,t+max(0.,min(delta.x,delta.y)));
  float top=texture2D(objectMaxMap,(tile+.5)/objectTileSize).r;
  if(min(p.y,origin.y+ray.y*blockEnd)>top+.000001){t=blockEnd+.0000005;continue;}
  edge=cell+step(vec2(0.),velocity);
  delta=vec2(abs(velocity.x)<1e-8?1e9:(edge.x-grid.x)/velocity.x,abs(velocity.y)<1e-8?1e9:(edge.y-grid.y)/velocity.y);
  float span=max(0.,min(end-t,min(delta.x,delta.y)));
  if(objectCellValid(cell)){
   vec4 h=objectCell(cell);vec2 uv=grid-cell;
   float b=h.y-h.x,c=h.z-h.x,d=h.x-h.y-h.z+h.w;
   float A=-d*velocity.x*velocity.y;
   float B=ray.y-b*velocity.x-c*velocity.y-d*(uv.x*velocity.y+uv.y*velocity.x);
   float C=p.y-h.x-b*uv.x-c*uv.y-d*uv.x*uv.y;
   if(C<=.000001)return t;
   float root=1e9;
   if(abs(A)<1e-7){if(abs(B)>1e-9)root=-C/B;}
   else{
    float disc=B*B-4.*A*C;
    if(disc>=0.){float q=-.5*(B+(B<0.?-1.:1.)*sqrt(disc));float r0=q/A,r1=abs(q)>1e-12?C/q:1e9;root=min(r0>=0.?r0:1e9,r1>=0.?r1:1e9);}
   }
   if(root>=0.&&root<=span+.0000005)return t+root;
  }
  t+=span+.0000005;
 }
 return farLimit+1.;
}
`;
