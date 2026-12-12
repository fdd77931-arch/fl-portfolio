import {tideHeight,MEAN_TIDE_DEPTH} from '../tide.js';
// Keep the established observation phase. At this close, four-metre scale,
// the photographed water-height excursion is twenty centimetres, not 64 cm.
export const TIDAL_SCALE=.3125;
export const SURFACE_MEAN=-.04;
export const SURFACE_MIN=-.14;
export const SURFACE_MAX=.06;
export const surfaceLevelAt=hours=>SURFACE_MEAN+(tideHeight(hours)-MEAN_TIDE_DEPTH)*TIDAL_SCALE;
export const historyHeight=height=>(height-SURFACE_MEAN)/TIDAL_SCALE+MEAN_TIDE_DEPTH;
