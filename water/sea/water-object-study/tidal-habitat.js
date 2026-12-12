import {createFishMotion} from './fish-motion.js';
import {floorHeight,MAX_BED_GRADE} from './fish-field.js';
import {SURFACE_MIN,SURFACE_MAX} from './tidal-scale.js';
export const REFUGE_FLOOR=-.90;
export const FISH_BED_CLEARANCE=.015,FISH_SURFACE_CLEARANCE=.012;
export const verticalFishRadius=radius=>radius*.4;
// Conservative bound includes the curved shore's cross-shore and alongshore grades.
export function highestBed(x,z,radius){return floorHeight(x,z)+MAX_BED_GRADE*radius;}
export function isTidalPositionSafe(position,radius,level){
 return position.y-verticalFishRadius(radius)>=highestBed(position.x,position.z,radius)+FISH_BED_CLEARANCE-1e-8
  &&position.y+verticalFishRadius(radius)<=level-FISH_SURFACE_CLEARANCE+1e-8;
}

// Positions are world coordinates throughout. Tides change current and each
// fish's next intention; they never rotate, shrink or translate the shoal as
// a group. The connected offshore water remains safe even for a paused seek.
export function createTidalFishMotion(options={}){
 let level=SURFACE_MIN,lastIntentLevel=level;
 const floodFraction=()=>Math.max(0,Math.min(1,(level-SURFACE_MIN)/(SURFACE_MAX-SURFACE_MIN)));
 const motion=createFishMotion({count:9,
  lengthAt:(id,random)=>id<2?.172+random()*.015:.115+random()*.035,
  schoolingAt:()=>1-floodFraction(),
  ...options,floorHeight,minimumSurface:SURFACE_MIN,
  verticalRadius:verticalFishRadius,bedClearance:FISH_BED_CLEARANCE,surfaceClearance:FISH_SURFACE_CLEARANCE,
  verticalMargin:.006,placementSpan:.018,floorBound:highestBed,terrainAvoidance:true,
  initialPositionAt:(id,attempt,random)=>{
   // Scattered entry positions across the visible water, independent of tide.
   // Rejection sampling still checks the full body against the real sand bed.
   const anchors=[[-.42,-.52],[.33,-.38],[1.05,-.68],[-.40,-.10],[.55,.62],[1.03,.37],[.08,.12],[-.10,-.80],[.72,-.05]];
   if(id<anchors.length&&attempt<24){const [x,z]=anchors[id];return {x:x+(random()-.5)*.16,z:z+(random()-.5)*.16};}
   return {x:-.55+random()*1.9,z:(random()-.5)*1.65};
  },
  verticalSpeed:.018,verticalAcceleration:.06,
  targetBiasAt:position=>{
   const flood=floodFraction(),gather=1-flood;
   // As the shore narrows, individual fish find the same offshore corridor.
   // Cohesion and alignment strengthen gradually; every route still passes
   // the full-body terrain checks and bounded steering before any movement.
   const centre={x:.62+.28*gather,z:-.14};
   return {x:.19*(1-2*flood)+(centre.x-position.x)*.38*gather,
    z:.045*Math.sin(flood*Math.PI)+(centre.z-position.z)*.32*gather,
    speed:.84+.20*flood};
  }
 });
 return {
  fish:motion.fish,
  update(dt,animate=true,nextLevel=level){
   if(Number.isFinite(nextLevel))level=Math.max(SURFACE_MIN,Math.min(SURFACE_MAX,nextLevel));
   if(animate&&Math.abs(level-lastIntentLevel)>.025){
    // Stagger new intentions; bounded steering still owns every millimetre.
    motion.fish.forEach(f=>{f.intentRemaining=Math.min(f.intentRemaining,.7+f.id*.13);});lastIntentLevel=level;
   }
   return motion.update(dt,animate);
  },
  snapshot:()=>({version:3,level,lastIntentLevel,swimming:motion.snapshot()}),
  restore(saved){
   if(saved?.version!==3||!Number.isFinite(saved.level)||!motion.restore(saved.swimming))return false;
   level=saved.level;lastIntentLevel=saved.lastIntentLevel??level;return true;
  },
  diagnostics(){
   const base=motion.diagnostics(),fish=motion.fish;
   return {...base,level,transport:'individual-world-space-swimming',
    allSubmerged:fish.every(f=>isTidalPositionSafe(f.position,f.radius,level)),
    minimumBedClearance:Math.min(...fish.map(f=>f.position.y-verticalFishRadius(f.radius)-highestBed(f.position.x,f.position.z,f.radius))),
    minimumSurfaceClearance:Math.min(...fish.map(f=>level-f.position.y-verticalFishRadius(f.radius))),
    states:base.states.map((state,i)=>({...state,radius:fish[i].radius}))};
  }
 };
}
