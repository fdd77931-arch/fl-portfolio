const DEFAULT_BOUNDS={minX:-5,maxX:5,minZ:-3.5,maxZ:3.5};
const smoothstep=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
const SHORELINE=[[-3.5,4.8],[-3,4.6],[-2.5,4.15],[-2,3.35],[-1.5,2.42],[-1,1.62],[-.5,1.12],[0,.76],[.5,-.02],[1,-.35],[1.5,-.76],[2,-1.12],[2.5,-1.01],[3,-.82],[3.5,-.68]];
const CHANNEL=[[-3.5,4.7],[-3,4.35],[-2.5,3.55],[-2,2.72],[-1.5,1.88],[-1,1.05],[-.5,.37],[0,-.22],[.5,-.75],[1,-1.18],[1.5,-1.55],[2,-1.70],[2.5,-1.55],[3,-1.23],[3.5,-.98]];
export const COAST_LAYOUT=Object.freeze({
  upperTongue:{center:[2.45,-1.95],radii:[1.25,.56],angle:.20},
  rightTongue:{center:[1.25,-.55],radii:[.95,.34],angle:.18},
  lowerTongue:{center:[-.43,1.35],radii:[1.18,.48],angle:.36},
  upperBranch:[[.48,-.60],[.90,-.88],[1.75,-1.10],[2.95,-1.30]],
  lowerBranch:[[-.88,.58],[-.20,.48],[.56,.54],[1.42,.76]]
});
class MinHeap{
  items=[];
  push(node){let i=this.items.push(node)-1;while(i){const p=(i-1)>>1;if(this.items[p][0]<=node[0])break;this.items[i]=this.items[p];i=p;}this.items[i]=node;}
  pop(){if(!this.items.length)return null;const top=this.items[0],last=this.items.pop();if(this.items.length){let i=0;while(true){let c=i*2+1;if(c>=this.items.length)break;if(c+1<this.items.length&&this.items[c+1][0]<this.items[c][0])c++;if(this.items[c][0]>=last[0])break;this.items[i]=this.items[c];i=c;}this.items[i]=last;}return top;}
}

function profileValue(points,z){
  const h=points[1][0]-points[0][0];
  if(z<=points[0][0])return points[0][1]+(z-points[0][0])*(points[1][1]-points[0][1])/h;
  const last=points.length-1;
  if(z>=points[last][0])return points[last][1]+(z-points[last][0])*(points[last][1]-points[last-1][1])/h;
  let i=0;while(points[i+1][0]<z)i++;
  const [x0,y0]=points[i],[x1,y1]=points[i+1],t=(z-x0)/(x1-x0),d0=(y1-y0)/(x1-x0);
  const slope=(n)=>{
    if(n===0)return (points[1][1]-points[0][1])/(points[1][0]-points[0][0]);
    if(n===last)return (points[last][1]-points[last-1][1])/(points[last][0]-points[last-1][0]);
    const da=(points[n][1]-points[n-1][1])/(points[n][0]-points[n-1][0]);
    const db=(points[n+1][1]-points[n][1])/(points[n+1][0]-points[n][0]);
    if(da*db<=0)return 0;
    return 2*da*db/(da+db);
  };
  const m0=slope(i),m1=slope(i+1),t2=t*t,t3=t2*t;
  return (2*t3-3*t2+1)*y0+(t3-2*t2+t)*(x1-x0)*m0+(-2*t3+3*t2)*y1+(t3-t2)*(x1-x0)*m1;
}

function smoothUnion(a,b,k=.16){
  const h=Math.max(k-Math.abs(a-b),0)/k;
  return Math.max(a,b)+k*.25*h*h;
}

function roundedTongue(x,z,cx,cz,longRadius,shortRadius,angle){
  const dx=x-cx,dz=z-cz,c=Math.cos(angle),s=Math.sin(angle);
  const along=(dx*c+dz*s)/longRadius,across=(-dx*s+dz*c)/shortRadius;
  const superEllipse=Math.pow(Math.abs(along),2.)+Math.pow(Math.abs(across),2.);
  return smoothstep(1.16,.82,Math.sqrt(superEllipse));
}

function pathDistance(x,z,path){
  let best=Infinity;
  for(let i=0;i<path.length-1;i++){
    const [ax,az]=path[i],[bx,bz]=path[i+1],dx=bx-ax,dz=bz-az;
    const t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz)));
    best=Math.min(best,Math.hypot(x-(ax+t*dx),z-(az+t*dz)));
  }
  return best;
}

export function coastProfileAtZ(z){
  const channelCenter=profileValue(CHANNEL,z);
  return {shoreline:profileValue(SHORELINE,z),channelCenter};
}

function authoredBed(u,v){
  const x=u*(DEFAULT_BOUNDS.maxX-DEFAULT_BOUNDS.minX)+DEFAULT_BOUNDS.minX;
  const z=v*(DEFAULT_BOUNDS.maxZ-DEFAULT_BOUNDS.minZ)+DEFAULT_BOUNDS.minZ;
  const profile=coastProfileAtZ(z);
  const mainland=smoothstep(profile.shoreline-.48,profile.shoreline+.42,x);
  // These two low spits grow from the mainland edge. Keeping their land mask
  // joined avoids the detached “island” produced by the earlier draft while
  // leaving a narrow branch of water between them.
  const [upperX,upperZ]=COAST_LAYOUT.upperTongue.center;
  const [upperLong,upperShort]=COAST_LAYOUT.upperTongue.radii;
  const upperTongue=roundedTongue(x,z,upperX,upperZ,upperLong,upperShort,COAST_LAYOUT.upperTongue.angle);
  const [rightX,rightZ]=COAST_LAYOUT.rightTongue.center;
  const [rightLong,rightShort]=COAST_LAYOUT.rightTongue.radii;
  const rightTongue=roundedTongue(x,z,rightX,rightZ,rightLong,rightShort,COAST_LAYOUT.rightTongue.angle);
  const [lowerX,lowerZ]=COAST_LAYOUT.lowerTongue.center;
  const [lowerLong,lowerShort]=COAST_LAYOUT.lowerTongue.radii;
  const lowerTongue=roundedTongue(x,z,lowerX,lowerZ,lowerLong,lowerShort,COAST_LAYOUT.lowerTongue.angle);
  const land=smoothUnion(smoothUnion(mainland,upperTongue,.18),rightTongue,.16);
  const shapedLand=smoothUnion(land,lowerTongue,.18);
  const slope=.055*x+.014*z;
  const floor=.03+slope+.018*Math.sin(x*.92+z*.24)+.015*Math.cos(z*1.25);
  const foreshore=Math.exp(-.5*((x-profile.shoreline+.20)/.54)**2);
  const channelWidth=.40+.33*smoothstep(-2.5,2.2,z);
  const channel=Math.exp(-.5*((x-profile.channelCenter)/channelWidth)**2);
  const upperBranch=Math.exp(-.5*(pathDistance(x,z,COAST_LAYOUT.upperBranch)/.18)**2);
  const lowerBranch=Math.exp(-.5*(pathDistance(x,z,COAST_LAYOUT.lowerBranch)/.19)**2);
  const gentleTexture=.014*Math.sin((x-profile.shoreline)*1.8+Math.sin(z*.65)*.6)+.009*Math.cos(z*1.35+x*.22)+.004*Math.sin(x*3.2-z*1.4);
  return floor+.60*shapedLand+.045*foreshore-.24*channel-.54*upperBranch-.54*lowerBranch+gentleTexture;
}

/** Return minimum spill elevation from any sea cell to every grid cell. */
export function computeFloodThresholds({size,width=size,height=size,heights,seaIndices}){
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<2||height<2||heights.length!==width*height)throw new TypeError('Expected a rectangular height grid');
  const levels=new Float32Array(width*height);levels.fill(Infinity);
  const heap=new MinHeap();
  for(const index of seaIndices||[]){if(index>=0&&index<levels.length&&levels[index]!==-Infinity){levels[index]=heights[index];heap.push([levels[index],index]);}}
  if(!heap.items.length)throw new TypeError('At least one sea seed is required');
  const steps=[-width-1,-width,-width+1,-1,1,width-1,width,width+1];
  while(heap.items.length){
    const [cost,index]=heap.pop();if(cost!==levels[index])continue;
    const x=index%width,y=(index/width)|0;
    for(const delta of steps){
      const next=index+delta,nx=next%width,ny=(next/width)|0;
      if(next<0||next>=levels.length||Math.abs(nx-x)>1||Math.abs(ny-y)>1)continue;
      const candidate=Math.max(cost,heights[next]);
      if(candidate<levels[next]){levels[next]=candidate;heap.push([candidate,next]);}
    }
  }
  return levels;
}

export function createTerrain(size=256){
  if(!Number.isInteger(size)||size<16)throw new RangeError('Terrain size must be an integer >= 16');
  const bounds={...DEFAULT_BOUNDS},heights=new Float32Array(size*size),shorelineDistances=new Float32Array(size*size),seaIndices=[];
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const i=y*size+x,worldX=bounds.minX+x/(size-1)*(bounds.maxX-bounds.minX),worldZ=bounds.minZ+y/(size-1)*(bounds.maxZ-bounds.minZ);
    const profile=coastProfileAtZ(worldZ);
    heights[i]=authoredBed(x/(size-1),y/(size-1));shorelineDistances[i]=worldX-profile.shoreline;
    if(x===0)seaIndices.push(i);
  }
  return {size,width:size,height:size,bounds,heights,shorelineDistances,floodThresholds:computeFloodThresholds({size,heights,seaIndices})};
}

function closeMask(mask,width,height,radius=2){
  const dilated=new Uint8Array(mask.length),closed=new Uint8Array(mask.length);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    let hit=0;
    for(let dy=-radius;dy<=radius&&!hit;dy++)for(let dx=-radius;dx<=radius;dx++){
      const nx=x+dx,ny=y+dy;if(nx>=0&&nx<width&&ny>=0&&ny<height&&mask[ny*width+nx]){hit=1;break;}
    }
    dilated[y*width+x]=hit;
  }
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    let hit=1;
    for(let dy=-radius;dy<=radius&&hit;dy++)for(let dx=-radius;dx<=radius;dx++){
      const nx=x+dx,ny=y+dy;if(nx>=0&&nx<width&&ny>=0&&ny<height&&!dilated[ny*width+nx]){hit=0;break;}
    }
    closed[y*width+x]=hit;
  }
  return closed;
}

function keepBoundaryConnected(mask,width,height){
  const connected=new Uint8Array(mask.length),queue=new Uint32Array(mask.length);let head=0,tail=0;
  const add=i=>{if(mask[i]&&!connected[i]){connected[i]=1;queue[tail++]=i;}};
  for(let x=0;x<width;x++){add(x);add((height-1)*width+x);}
  for(let y=0;y<height;y++){add(y*width);add(y*width+width-1);}
  while(head<tail){
    const i=queue[head++],x=i%width,y=(i/width)|0;
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
      if(!dx&&!dy)continue;const nx=x+dx,ny=y+dy;
      if(nx>=0&&nx<width&&ny>=0&&ny<height)add(ny*width+nx);
    }
  }
  return connected;
}

function distanceToMaskValue(mask,width,height,target){
  const inf=1e5,dist=new Float32Array(mask.length);
  for(let i=0;i<mask.length;i++)dist[i]=mask[i]===target?0:inf;
  const diagonal=1.41421356;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=y*width+x;let d=dist[i];
    if(x>0)d=Math.min(d,dist[i-1]+1);
    if(y>0)d=Math.min(d,dist[i-width]+1);
    if(x>0&&y>0)d=Math.min(d,dist[i-width-1]+diagonal);
    if(x+1<width&&y>0)d=Math.min(d,dist[i-width+1]+diagonal);
    dist[i]=d;
  }
  for(let y=height-1;y>=0;y--)for(let x=width-1;x>=0;x--){
    const i=y*width+x;let d=dist[i];
    if(x+1<width)d=Math.min(d,dist[i+1]+1);
    if(y+1<height)d=Math.min(d,dist[i+width]+1);
    if(x+1<width&&y+1<height)d=Math.min(d,dist[i+width+1]+diagonal);
    if(x>0&&y+1<height)d=Math.min(d,dist[i+width-1]+diagonal);
    dist[i]=d;
  }
  return dist;
}

/**
 * Derive shoreline topology from a paired water-art guide, never from the
 * neutral sand image's baked shadows. The guide is sampled but not rendered.
 */
export function createTerrainFromImageData(imageData,options={}){
  const {width:sourceWidth,height:sourceHeight,data}=imageData||{};
  if(!Number.isInteger(sourceWidth)||!Number.isInteger(sourceHeight)||sourceWidth<2||sourceHeight<2||!data||data.length<sourceWidth*sourceHeight*4)
    throw new TypeError('Expected valid RGBA shoreline-guide image data');
  const gridWidth=options.gridWidth??384,gridHeight=options.gridHeight??Math.max(2,Math.round(gridWidth*sourceHeight/sourceWidth));
  if(!Number.isInteger(gridWidth)||!Number.isInteger(gridHeight)||gridWidth<2||gridHeight<2)throw new TypeError('Invalid coast grid dimensions');
  const raw=new Uint8Array(gridWidth*gridHeight),rawCoverage=new Uint8Array(gridWidth*gridHeight),lumaGrid=new Uint8Array(gridWidth*gridHeight);
  const sourceStepX=(sourceWidth-1)/(gridWidth-1),sourceStepY=(sourceHeight-1)/(gridHeight-1),sampleOffsets=[-.375,-.125,.125,.375];
  for(let gy=0;gy<gridHeight;gy++)for(let gx=0;gx<gridWidth;gx++){
    const sx=Math.min(sourceWidth-1,Math.round(gx/(gridWidth-1)*(sourceWidth-1)));
    const sy=sourceHeight-1-Math.min(sourceHeight-1,Math.round(gy/(gridHeight-1)*(sourceHeight-1)));
    const p=(sy*sourceWidth+sx)*4,r=data[p],g=data[p+1],b=data[p+2];
    let waterSamples=0;
    for(const oy of sampleOffsets)for(const ox of sampleOffsets){
      const px=Math.max(0,Math.min(sourceWidth-1,Math.round(gx/(gridWidth-1)*(sourceWidth-1)+ox*sourceStepX)));
      const py=Math.max(0,Math.min(sourceHeight-1,Math.round(sourceHeight-1-(gy/(gridHeight-1)*(sourceHeight-1)+oy*sourceStepY))));
      const q=(py*sourceWidth+px)*4,qr=data[q],qg=data[q+1],qb=data[q+2],chroma=Math.max(qr,qg,qb)-Math.min(qr,qg,qb);
      if(qg-qr>10&&qb-qr>5&&chroma>10)waterSamples++;
    }
    const i=gy*gridWidth+gx;rawCoverage[i]=waterSamples;raw[i]=Number(waterSamples>=8);
    lumaGrid[gy*gridWidth+gx]=Math.round(.2126*r+.7152*g+.0722*b);
  }
  const closeRadius=Math.max(1,Math.min(2,Math.floor(Math.min(gridWidth,gridHeight)/6)));
  const mask=keepBoundaryConnected(closeMask(raw,gridWidth,gridHeight,closeRadius),gridWidth,gridHeight);
  if(!mask.some(Boolean))throw new Error('The shoreline guide contains no connected water pixels');
  const outsideDistance=distanceToMaskValue(mask,gridWidth,gridHeight,1);
  const heights=new Float32Array(mask.length),shorelineDistances=new Float32Array(mask.length),shorelineCoverage=new Float32Array(mask.length),seaIndices=[];
  const waterHistogram=new Uint32Array(256);let waterPixels=0;
  for(let i=0;i<mask.length;i++)if(mask[i]){waterHistogram[lumaGrid[i]]++;waterPixels++;}
  const waterRank=new Float32Array(256);let waterCumulative=0;
  for(let i=0;i<256;i++){waterRank[i]=(waterCumulative+waterHistogram[i]*.5)/waterPixels;waterCumulative+=waterHistogram[i];}
  const smooth01=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);};
  const floodReach=Math.max(5,Math.min(gridWidth,gridHeight)*.04);
  for(let i=0;i<mask.length;i++){
    shorelineCoverage[i]=mask[i]?(rawCoverage[i]?rawCoverage[i]/16:1):0;
    if(mask[i]){
      const depthRank=waterRank[lumaGrid[i]];
      heights[i]=.02+Math.pow(depthRank,1.2)*.36;shorelineDistances[i]=-depthRank;seaIndices.push(i);
    }else{
      const d=outsideDistance[i];heights[i]=.32+.42*smooth01(d/floodReach);shorelineDistances[i]=d;
    }
  }
  // The coast image's smooth distance field is monotonic away from its sea
  // mask, so every exposed cell has a connected spill path at its own height.
  const floodThresholds=new Float32Array(heights);
  return {size:gridWidth,width:gridWidth,height:gridHeight,bounds:{minX:0,maxX:1,minZ:0,maxZ:1},heights,shorelineDistances,shorelineCoverage,floodThresholds,seaIndices,waterMask:mask};
}

export function sampleTerrain(terrain,x,z){
  const {bounds,heights,floodThresholds}=terrain,width=terrain.width||terrain.size,height=terrain.height||terrain.size;
  const u=Math.max(0,Math.min(1,(x-bounds.minX)/(bounds.maxX-bounds.minX)))*(width-1);
  const v=Math.max(0,Math.min(1,(z-bounds.minZ)/(bounds.maxZ-bounds.minZ)))*(height-1);
  const x0=Math.floor(u),y0=Math.floor(v),x1=Math.min(width-1,x0+1),y1=Math.min(height-1,y0+1),tx=u-x0,ty=v-y0;
  const interp=grid=>{
    const a=grid[y0*width+x0]*(1-tx)+grid[y0*width+x1]*tx;
    const b=grid[y1*width+x0]*(1-tx)+grid[y1*width+x1]*tx;
    return a*(1-ty)+b*ty;
  };
  return {bedHeight:interp(heights),floodThreshold:interp(floodThresholds)};
}

// Shoreline traced on coast-registered-dry.png (1585 × 992). Cubic paths use
// image pixels, y down. These three low banks are the single coast authority;
// source-water luminance and the old hero never determine terrain height.
export const COAST_BANK_PATHS=Object.freeze([
  [[746,-24],[778,58,809,151,966,181],[1115,213,1240,183,1252,114],[1264,55,1210,-9,1180,-24]],
  [[1608,100],[1535,113,1452,139,1410,178],[1376,207,1310,210,1260,226],[1145,259,1190,293,1320,300],[1420,307,1525,343,1608,345]],
  [[1610,362],[1470,373,1408,330,1287,334],[1157,328,1120,406,1062,490],[982,594,887,651,786,698],[724,728,676,762,692,801],[708,843,859,875,1006,878],[1155,885,1240,950,1315,1016],[1420,1030,1520,1030,1610,1016]]
]);

// Submerged channels affect bed height only; they never create a second dry
// shoreline. Coordinates are registered to the same 1585 × 992 sand artwork.
const TIDAL_CHANNELS=[
  {points:[[260,1080],[510,875],[735,670],[915,465],[1075,300]],width:73,depth:.35},
  {points:[[1075,300],[1010,235],[865,190],[760,95],[700,-40]],width:62,depth:.30},
  {points:[[1075,300],[1200,230],[1325,125],[1370,-40]],width:56,depth:.31},
  {points:[[1100,330],[1350,345],[1605,410]],width:43,depth:.24}
];

// Copies expose the existing bathymetric channel authority without allowing
// current-field construction to alter the frozen terrain design.
export function getCoastChannels(){return TIDAL_CHANNELS.map(c=>({...c,points:c.points.map(p=>[...p])}));}

export function createCoastTerrain(width=768){
  const height=Math.round(width*992/1585),mask=new Uint8Array(width*height);
  const polygons=COAST_BANK_PATHS.map(path=>{
    const points=[path[0]];let a=path[0];
    for(const segment of path.slice(1)){
      const [bx,by,cx,cy,dx,dy]=segment;
      for(let s=1;s<=32;s++){const t=s/32,q=1-t;points.push([q*q*q*a[0]+3*q*q*t*bx+3*q*t*t*cx+t*t*t*dx,q*q*q*a[1]+3*q*q*t*by+3*q*t*t*cy+t*t*t*dy]);}
      a=[dx,dy];
    }
    return points;
  });
  function inPolygon(x,y,points){let inside=false;for(let i=0,j=points.length-1;i<points.length;j=i++){
    const a=points[i],b=points[j];if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])inside=!inside;
  }return inside;}
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)mask[y*width+x]=Number(!polygons.some(p=>inPolygon(x/(width-1)*1585,(1-y/(height-1))*992,p)));
  const toWater=distanceToMaskValue(mask,width,height,1),toSand=distanceToMaskValue(mask,width,height,0);
  const heights=new Float32Array(mask.length),shorelineDistances=new Float32Array(mask.length),shorelineCoverage=new Float32Array(mask.length),seaIndices=[];
  for(let i=0;i<mask.length;i++){
    const d=(mask[i]?-toSand[i]:toWater[i])*1585/(width-1);
    shorelineDistances[i]=d;shorelineCoverage[i]=mask[i];
    if(d<0){
      const reach=-d;
      const x=(i%width)/(width-1)*1585,y=(1-Math.floor(i/width)/(height-1))*992,v=y/992;
      const shelf=.055+.24*Math.pow(1-v,1.5)+.04*Math.sin(v*2+x/1585*2);
      let channel=0;
      for(const branch of TIDAL_CHANNELS){
        const distance=pathDistance(x,y,branch.points);
        const cut=branch.depth*Math.exp(-Math.pow(distance/branch.width,2));
        channel=.40*(1-(1-channel/.40)*(1-cut/.40));
      }
      // A wide gently submerged shelf transmits sand. The continuous channel
      // stays deeper without turning the whole open sea into one deep basin.
      heights[i]=.32-shelf*(1-Math.exp(-reach/(85+100*v)))-channel*(1-Math.exp(-reach/15));
    }else heights[i]=.32+.45*(1-Math.exp(-d/56));
    if(mask[i]&&(i<width||i>=width*(height-1)||i%width===0||i%width===width-1))seaIndices.push(i);
  }
  const floodThresholds=computeFloodThresholds({width,height,heights,seaIndices});
  return {size:width,width,height,bounds:{minX:0,maxX:1,minZ:0,maxZ:1},heights,floodThresholds,shorelineDistances,shorelineCoverage,waterMask:mask,seaIndices,registration:'coast-registered-dry-1585x992'};
}

export function worldToUv(terrain,x,z){
  const b=terrain.bounds;
  return [Math.max(0,Math.min(1,(x-b.minX)/(b.maxX-b.minX))),Math.max(0,Math.min(1,(z-b.minZ)/(b.maxZ-b.minZ)))];
}
