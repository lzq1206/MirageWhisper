import {atmosphere} from './solar-rays.mjs';
import {sampleSky,findContact} from './solar-scope.mjs';

// Fixed logarithmic scale of the model's integrated green excess (degree²).
// The same strength keeps the same colour across dates and cities.
export function flashStrength(peak){
  if(!(peak?.detached || peak?.floating) || !(peak.gap>=2) || !(peak.power>1e-10)) return 0;
  return Math.max(1,Math.min(100,Math.round(100*(Math.log10(peak.power)+10)/6)));
}

export const eyeLevels=[2,10,30,100];

export function mapFlash(day,mode,city,eye=2){
  const event=day[mode];
  const nodes=atmosphere(event.sample,eye);
  if(!nodes) return null;
  // Above horizontal the ray mapping is monotone. A separated feature
  // needs a fold below it, or a horizontal duct. If a fold is present
  // search the complete downward branch and include the upper limb.
  const lower=-Math.ceil(400*Math.sqrt(eye/2));
  const rows=sampleSky(nodes,eye,lower,80,true);
  let previous=-Infinity,folded=!rows.at(-1).rays[1];
  for(const {rays} of rows){
    if(!rays[1]) continue;
    if(rays[1].alt<previous){folded=true;break;}
    previous=rays[1].alt;
  }
  if(!folded) return 0;
  const at=Date.parse(day.day+'T'+event.time+':00+08:00');
  const field=rows.find(r=>r.h===0)?.rays[1]?rows:sampleSky(nodes,eye);
  const peak=findContact(field,at,city);
  return flashStrength(peak);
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
