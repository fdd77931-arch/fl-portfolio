import {getCoastChannels,sampleTerrain} from './terrain.js';
import {clamp,smooth} from './tide.js';

// Authored conceptual speed in registered UV per local second. Magnitude is
// conditioned on the tide derivative, never inferred from water level.
export const MAX_CURRENT_SPEED=.004;
export const TIDE_RATE_SCALE=.15;
export const currentStrength=world=>clamp((Number.isFinite(world?.tideRate)?world.tideRate:0)/TIDE_RATE_SCALE,-1,1);

function nearestSegment(x,y,points){
  let best=Infinity,dx=0,dy=0;
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],vx=b[0]-a[0],vy=b[1]-a[1];
    const f=clamp(((x-a[0])*vx+(y-a[1])*vy)/(vx*vx+vy*vy));
    const d=Math.hypot(x-a[0]-f*vx,y-a[1]-f*vy);
    if(d<best){best=d;dx=vx/1585;dy=-vy/992;}
  }
  const length=Math.hypot(dx,dy)||1;return {distance:best,direction:[dx/length,dy/length]};
}

export function createCurrentField(terrain,width=128){
  if(!Number.isInteger(width)||width<8)throw new RangeError('Current grid width must be an integer >= 8');
  const height=Math.max(8,Math.round(width*terrain.height/terrain.width)),data=new Float32Array(width*height*4),channels=getCoastChannels();
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const u=x/(width-1),v=y/(height-1),bed=sampleTerrain(terrain,u,v),i=(y*width+x)*4;
    if(bed.floodThreshold>.60||bed.bedHeight>.592)continue;
    let fx=0,fy=0,total=0;
    for(const channel of channels){
      const {distance,direction}=nearestSegment(u*1585,(1-v)*992,channel.points);
      const weight=channel.depth*Math.exp(-((distance/channel.width)**2));
      fx+=direction[0]*weight;fy+=direction[1]*weight;total+=weight;
    }
    const length=Math.hypot(fx,fy)||1,influence=smooth(.012,.12,total);
    data[i]=fx/length*influence;data[i+1]=fy/length*influence;data[i+2]=influence;data[i+3]=1;
  }
  return {width,height,data,terrain,channels};
}

export function sampleCurrent(field,u,v,world){
  if(!Number.isFinite(world?.tideLevel))return [0,0];
  if(!Number.isFinite(u)||!Number.isFinite(v)||u<0||u>1||v<0||v>1)return [0,0];
  const bed=sampleTerrain(field.terrain,u,v),depth=world.tideLevel-bed.bedHeight;
  if(world.tideLevel<bed.floodThreshold||depth<=.008)return [0,0];
  const x=u*(field.width-1),y=v*(field.height-1),x0=Math.floor(x),y0=Math.floor(y),x1=Math.min(x0+1,field.width-1),y1=Math.min(y0+1,field.height-1),a=x-x0,b=y-y0;
  const component=c=>{
    const row=(yy)=>field.data[(yy*field.width+x0)*4+c]*(1-a)+field.data[(yy*field.width+x1)*4+c]*a;
    return row(y0)*(1-b)+row(y1)*b;
  };
  const strength=currentStrength(world);if(strength===0)return [0,0];
  const speed=MAX_CURRENT_SPEED*strength*smooth(.008,.16,depth);
  return [component(0)*speed,component(1)*speed];
}
