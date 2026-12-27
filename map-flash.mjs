import {atmosphere} from './solar-rays.mjs';
import {sampleSky,findContact} from './solar-scope.mjs';

// Fixed logarithmic scale of the model's integrated green excess (degree²).
// The same strength keeps the same colour across dates and cities.
export function flashStrength(peak){
  if(!peak?.detached || !(peak.gap>=2) || !(peak.power>1e-10)) return 0;
  return Math.max(1,Math.min(100,Math.round(100*(Math.log10(peak.power)+10)/6)));
}

// At 2 m, descending rays below -0.05° hit the surface. The upward branch
// is monotone by the spherical ray integral. Only a fold in the downward
// mapping can separate the upper image from a lower disc. Screen that
// branch at the viewer's full angular resolution before tracing the sky.
export function mapFlash(day,mode,city){
  const event=day[mode];
  const nodes=atmosphere(event.sample,2);
  if(!nodes) return null;
  const horizon=sampleSky(nodes,2,-400,0);
  let previous=-Infinity;
  let folded=!horizon.at(-1).rays[1];
  for(const {rays} of horizon){
    const green=rays[1];
    if(!green) continue;
    if(green.alt<previous){folded=true;break;}
    previous=green.alt;
  }
  // A trapped horizontal ray also requires full tracing: the red and
  // green escape angles can differ across a refractive duct.
  if(!folded) return 0;
  const at=Date.parse(day.day+'T'+event.time+':00+08:00');
  return flashStrength(findContact(sampleSky(nodes,2),at,city));
}

export function markerColor(index,green=0){
  if(!Number.isFinite(index)) return '#94a3b8';
  const t=Math.min(1,Math.max(0,(green>0?green:index)/100));
  const stops=green>0
    ? [[161,242,126],[102,219,93],[38,183,87],[0,132,66],[0,66,39]]
    : [[255,225,72],[255,179,30],[245,117,21],[221,63,24],[168,17,25]];
  const i=Math.min(3,Math.floor(t*4)),mix=t*4-i;
  return 'rgb('+stops[i].map((v,k)=>Math.round(v+(stops[i+1][k]-v)*mix)).join(',')+')';
}
