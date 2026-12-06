export const clamp=(n,min=0,max=1)=>Math.min(max,Math.max(min,n));
export const smooth=(a,b,n)=>{
  const t=clamp((n-a)/(b-a));
  return t*t*(3-2*t);
};

export const WINDOW_HOURS=149/6;
const M2_HOURS=12.42;
const S2_HOURS=12;
const TAU=Math.PI*2;
const LATITUDE=25*Math.PI/180;
export const MEAN_TIDE_DEPTH=.95;
// The proposal's elapsed t begins at 16:00 (four hours after solar noon).
// Its first low tide is t=3. This phase is shared by depth, rate and seeking.
const TIDE_LOW_PHASE_HOURS=7;

// Conceptual semi-diurnal constituents. These are authored coefficients, not a
// prediction for a real shoreline or a local tide table.
export function tideHeight(elapsedHours){
  const t=Number.isFinite(elapsedHours)?elapsedHours:0;
  return MEAN_TIDE_DEPTH-.28*Math.cos(TAU*(t-TIDE_LOW_PHASE_HOURS)/M2_HOURS)-.04*Math.cos(TAU*(t-TIDE_LOW_PHASE_HOURS)/S2_HOURS);
}
export function tideRate(t){
  return .28*TAU/M2_HOURS*Math.sin(TAU*(t-TIDE_LOW_PHASE_HOURS)/M2_HOURS)+.04*TAU/S2_HOURS*Math.sin(TAU*(t-TIDE_LOW_PHASE_HOURS)/S2_HOURS);
}

const branchesCache=new Map();
export function tideBranches(startHours=0,endHours=WINDOW_HOURS){
  const key=`${startHours}:${endHours}`;
  if(branchesCache.has(key))return branchesCache.get(key).map(b=>({...b}));
  const turns=[startHours],step=.025;
  let x0=startHours,d0=tideRate(startHours);
  for(let x1=startHours+step;x1<endHours+step/2;x1+=step){
    x1=Math.min(x1,endHours);
    const d1=tideRate(x1);
    if(d0===0||d0*d1<0){
      let lo=x0,hi=x1,flo=tideRate(lo);
      for(let i=0;i<48;i++){
        const mid=(lo+hi)/2,fmid=tideRate(mid);
        if(flo*fmid<=0)hi=mid;else{lo=mid;flo=fmid;}
      }
      const root=(lo+hi)/2;
      if(root-turns.at(-1)>1e-5)turns.push(root);
    }
    if(x1===endHours)break;
    x0=x1;d0=d1;
  }
  if(endHours-turns.at(-1)>1e-5)turns.push(endHours);
  const branches=[];
  for(let i=0;i<turns.length-1;i++){
    const startHours=turns[i],endHours=turns[i+1];
    branches.push({id:i,startHours,endHours,startLevel:tideHeight(startHours),endLevel:tideHeight(endHours)});
  }
  branchesCache.set(key,branches);
  return branches.map(b=>({...b}));
}

function branchFor(t,branchId,branches){
  if(Number.isInteger(branchId)&&branches[branchId])return branches[branchId];
  for(let i=0;i<branches.length;i++){
    const b=branches[i];
    if(t>b.startHours+1e-7&&t<b.endHours-1e-7)return b;
    if(Math.abs(t-b.startHours)<=1e-7)return b;
  }
  return branches.at(-1);
}

export function seekTide({elapsedHours,direction,branchId,stepFraction=.04,startHours=0,endHours=WINDOW_HOURS}){
  const d=direction<0?-1:1;
  const t=clamp(Number.isFinite(elapsedHours)?elapsedHours:startHours,startHours,endHours);
  const branch=branchFor(t,branchId,tideBranches(startHours,endHours));
  const span=Math.abs(branch.endLevel-branch.startLevel);
  if(span<1e-10)return {elapsedHours:t,branchId:branch.id,atBoundary:true};
  const low=Math.min(branch.startLevel,branch.endLevel),high=Math.max(branch.startLevel,branch.endLevel);
  const current=tideHeight(t),goal=clamp(current+d*span*stepFraction,low,high);
  if(Math.abs(goal-current)<1e-10)return {elapsedHours:t,branchId:branch.id,atBoundary:true};
  let lo=branch.startHours,hi=branch.endHours;
  const increasing=branch.endLevel>branch.startLevel;
  for(let i=0;i<48;i++){
    const mid=(lo+hi)/2,value=tideHeight(mid);
    if((value<goal)===increasing)lo=mid;else hi=mid;
  }
  const result=(lo+hi)/2;
  return {elapsedHours:result,branchId:branch.id,atBoundary:Math.abs(result-branch.startHours)<1e-6||Math.abs(result-branch.endHours)<1e-6};
}

function normalize(v){const length=Math.hypot(...v)||1;return v.map(n=>n/length);}
function mixColor(a,b,t){return a.map((n,i)=>n+(b[i]-n)*t);}
export function worldAtHours(elapsedHours,progress=clamp(elapsedHours/WINDOW_HOURS)){
  const dayHour=((elapsedHours%24)+24)%24;
  const hourAngle=(dayHour/24)*TAU;
  const altitude=Math.asin(Math.cos(LATITUDE)*Math.cos(hourAngle));
  const sunDirection=normalize([Math.sin(hourAngle)*Math.cos(LATITUDE),Math.sin(altitude),Math.cos(hourAngle)*Math.cos(LATITUDE)]);
  const elevation=Math.sin(altitude);
  const daylight=smooth(0,.18,elevation);
  // Skylight remains after the direct solar disk has crossed the horizon.
  const ambientDaylight=smooth(-.24,.10,elevation);
  const horizonGlow=(1-smooth(.08,.48,Math.abs(elevation)))*smooth(-.20,-.04,elevation);
  const twilight=(1-smooth(-.24,-.015,Math.sin(altitude)))*.2;
  const sunColor=mixColor([1,.96,.86],[1,.64,.36],horizonGlow);
  const moonDirection=sunDirection.map(n=>-n);
  const moonStrength=(1-daylight)*(.06+.08*(1+Math.cos(TAU*elapsedHours/29.53))*.5);
  const skyColor=mixColor(mixColor([.045,.075,.14],[.55,.76,.82],ambientDaylight),[.62,.39,.29],horizonGlow*.38);
  return {
    progress,elapsedHours,tideLevel:tideHeight(elapsedHours),tideRate:tideRate(elapsedHours),
    sunDirection,sunStrength:daylight,sunColor,ambientDaylight,horizonGlow,
    moonDirection,moonStrength,moonColor:[.56,.64,.83],
    skyColor,exposure:.76+.24*daylight+twilight*.08,
    titleOpacity:1-smooth(0,.1,progress)
  };
}
export function worldAt(progress){
  const p=clamp(Number.isFinite(progress)?progress:0);
  return worldAtHours(p*WINDOW_HOURS,p);
}

export function wetnessAt({bedHeight,floodThreshold=bedHeight,elapsedHours}){
  const threshold=Math.max(bedHeight,floodThreshold);
  let wetness=0;
  // Fixed one-minute samples make reverse browsing reproduce identical sand.
  for(let minutesAgo=0;minutesAgo<=60;minutesAgo++){
    const t=elapsedHours-minutesAgo/60;
    if(tideHeight(t)>=threshold){
      const recency=1-smooth(0,60,minutesAgo);
      wetness=Math.max(wetness,recency);
      if(wetness===1)break;
    }
  }
  return clamp(wetness);
}

export function wetnessGridAt({heights,floodThresholds},elapsedHours,wetness=new Uint8Array(heights.length)){
  if(!heights||!floodThresholds||heights.length!==floodThresholds.length)throw new TypeError('Expected matching terrain height and flood-threshold grids');
  if(wetness.length!==heights.length)throw new TypeError('Expected a matching wetness output buffer');
  // Only new historical highs can be the earliest crossing of a threshold.
  // Their sorted levels make this exactly equivalent to scanning all 61
  // samples per cell, including reverse time, without repeated allocations.
  const levels=[],values=[];
  let maximum=-Infinity;
  for(let minutesAgo=0;minutesAgo<=60;minutesAgo++){
    const level=tideHeight(elapsedHours-minutesAgo/60);
    if(level>maximum){levels.push(level);values.push(Math.round((1-smooth(0,60,minutesAgo))*255));maximum=level;}
  }
  for(let i=0;i<heights.length;i++){
    const threshold=Math.max(heights[i],floodThresholds[i]);
    if(threshold<=levels[0]){wetness[i]=values[0];continue;}
    if(threshold>maximum){wetness[i]=0;continue;}
    let lo=1,hi=levels.length-1;
    while(lo<hi){const mid=(lo+hi)>>1;if(levels[mid]>=threshold)hi=mid;else lo=mid+1;}
    wetness[i]=values[lo];
  }
  return wetness;
}
