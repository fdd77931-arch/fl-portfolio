import {clamp,smooth,worldAtHours,tideBranches,seekTide,WINDOW_HOURS,MEAN_TIDE_DEPTH} from '../tide.js';

import {surfaceLevelAt,TIDAL_SCALE} from './tidal-scale.js';
export {WINDOW_HOURS};
const TAU=Math.PI*2,LATITUDE=25*Math.PI/180,TIME_EPSILON=1e-7;
const physicalHours=value=>Math.max(0,Number.isFinite(value)?value:0);

// Absolute hours start at concept day 0, 12:00. The page selects its own
// observation interval; this physical sampler must not clamp to the first day.
// Solar geometry is an equinox at 25° latitude. +X west, +Y up, +Z north.
// Radiance/intensity calibration belongs to the renderer, not this pure state.
export function coastalStateAt(elapsedHours=0){
 const hours=physicalHours(elapsedHours),progress=clamp(hours/WINDOW_HOURS),world=worldAtHours(hours,progress);
 const angle=hours/24*TAU,direction=[Math.sin(angle),Math.cos(LATITUDE)*Math.cos(angle),-Math.sin(LATITUDE)*Math.cos(angle)];
 const moonDirection=direction.map(value=>-value);
 return {
  elapsedHours:hours,progress,clockHour:(12+hours)%24,dayOffset:Math.floor((12+hours)/24),
  // Conceptual tide remains available as metadata; the rendered close shore uses its own consistent metric scale.
  tideLevel:world.tideLevel,tideOffset:surfaceLevelAt(hours),tideRate:world.tideRate*TIDAL_SCALE,
  solar:{
   direction,elevation:Math.asin(direction[1]),intensity:world.sunStrength,color:world.sunColor,
   ambientDaylight:world.ambientDaylight,horizonGlow:world.horizonGlow,skyColor:world.skyColor,
   // A fixed conceptual full moon, not a site/date ephemeris or lunar forecast.
   moonDirection,moonVisibility:smooth(0,.18,moonDirection[1])*(1-world.ambientDaylight),moonColor:[.56,.64,.83]
  }
 };
}

// branchId is retained between left/right presses. A real scroll can clear it;
// previousHours identifies the entered side when that scroll lands on an extremum.
export function seekCoastalTide({elapsedHours=0,direction,branchId,previousHours,stepFraction=.04,startHours=0,endHours=WINDOW_HOURS}={}){
 const hours=clamp(physicalHours(elapsedHours),startHours,endHours),branches=tideBranches(startHours,endHours);
 let branch=branches.find(b=>b.id===branchId&&hours>=b.startHours-TIME_EPSILON&&hours<=b.endHours+TIME_EPSILON);
 if(Number.isFinite(previousHours)&&Math.abs(previousHours-hours)>TIME_EPSILON){
  const atTurn=branches.findIndex((b,i)=>i>0&&Math.abs(hours-b.startHours)<=TIME_EPSILON);
  if(atTurn>0)branch=branches[previousHours<hours?atTurn-1:atTurn];
 }
 const result=seekTide({elapsedHours:hours,direction,branchId:branch?.id,stepFraction,startHours,endHours});
 return {...result,progress:(result.elapsedHours-startHours)/(endHours-startHours)};
}
