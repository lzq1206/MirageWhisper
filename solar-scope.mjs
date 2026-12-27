import {rayTable,sunPosition} from './solar-rays.mjs';

const D=Math.PI/180;
export const wavelengths=[650,550,450];

// One grid shared by the detector and the renderer, independent of screen size.
// Finer than one arcsecond around the depressed horizon (eye <= 100 m).
export function sampleSky(nodes,eye,lower=-2880,upper=12800){
  const traces=wavelengths.map(nm=>rayTable(nodes,eye,nm));
  const extinction=wavelengths.map(nm=>{
    const w=nm/1000;
    return .008569*w**-4*(1+.0113*w**-2+.00013*w**-4)/10332;
  });
  const rows=[];
  for(let i=lower;i<=upper;i+=i<800?1:4){
    const h=i/8000;
    const rays=traces.map((trace,c)=>{
      const ray=trace(h);
      return ray && {alt:ray.alt,flux:Math.exp(-extinction[c]*ray.column)};
    });
    rows.push({h,rays});
  }
  return rows;
}

// Angular half-width of a small circle cut through the solar cap.
export function chord(ray,sun){
  if(!ray || Math.abs(ray.alt-sun.alt)>=sun.radius) return 0;
  const a=sun.alt*D,b=ray.alt*D;
  return Math.acos(Math.min(1,(Math.cos(sun.radius*D)-Math.sin(a)*Math.sin(b))/
    (Math.cos(a)*Math.cos(b))))/D;
}

// Search for the first/last isolated green cap, not the ordinary coloured
// rim on a bright disc. Integrate transmitted green chord area over altitude.
// For a given row mean limb darkening uses mean sqrt(1-x²) = pi/4.
export function findContact(rows,ms,city){
  // Running minima from the top locate the highest image even when a
  // folded ray mapping places a detached green image above a red disc.
  const envelope=[];
  let low=Infinity;
  for(let i=rows.length-1;i>=0;i--){
    const [red,green]=rows[i].rays;
    const alt=Math.min(red?.alt??Infinity,green?.alt??Infinity);
    if(alt<low){
      low=alt;
      envelope.push({i,alt});
    }
  }
  let peak=null, separated=null;
  for(let tick=-3000;tick<=3000;tick++){
    const sun=sunPosition(ms+tick*100,city);
    const upper=sun.alt+sun.radius;
    let lo=0,hi=envelope.length;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(envelope[mid].alt<upper) hi=mid;
      else lo=mid+1;
    }
    if(lo===envelope.length) continue;
    let power=0,count=0,last=null;
    for(let i=envelope[lo].i;i>=0;i--){
      const {h,rays}=rows[i];
      if(chord(rays[0],sun)){count=0;break;}
      const half=chord(rays[1],sun);
      if(!half){
        if(last!==null && last-h>=2/3600) break;
        continue;
      }
      last=h;
      const width=h<.1?1/8000:1/2000;
      const flux=(ray,w)=>w*(ray?.flux??0)*(.4+.6*Math.PI/4*w/sun.radius);
      power+=width*(flux(rays[1],half)-flux(rays[2],chord(rays[2],sun)));
      count++;
    }
    if(count<2 || power<=1e-10) continue;
    // A lone final arc is not a detached image. Require simultaneous red
    // light below the dark interval, never just a gap in the upper limb.
    let lower=null;
    for(let i=envelope[lo].i-1;i>=0;i--){
      if(rows[i].h>=last) continue;
      if(chord(rows[i].rays[0],sun)){lower=rows[i].h;break;}
    }
    const gap=lower===null?0:(last-lower)*3600;
    if(gap>=2){
      if(power>(separated?.power??0)) separated={seconds:tick/10,power,detached:true,gap,lower,upper:last};
    }else if(power>(peak?.power??0)){
      peak={seconds:tick/10,power,detached:false};
    }
  }
  return separated??peak;
}

export function framing(rows,sun,compare){
  let top=-Infinity,bottom=Infinity,half=0;
  for(const {h,rays} of rows){
    const width=chord(rays[1],sun);
    if(width){
      top=Math.max(top,h);
      bottom=Math.min(bottom,h);
      half=Math.max(half,width);
    }
  }
  const span=half?top-bottom:0;
  if(!half) top=bottom=0;
  if(compare){
    top=Math.max(top,sun.alt+sun.radius);
    bottom=Math.min(bottom,sun.alt-sun.radius);
    half=Math.max(half,sun.radius);
  }
  const fov=Math.max(half? .075 : .6,2*half,top-bottom)*1.09;
  return {center:(top+bottom)/2,fov,span};
}

export function raysAt(rows,h){
  const i=h<.1 ? (h+.36)*8000 : 3680+(h-.1)*2000;
  const a=rows[Math.floor(i)],b=rows[Math.floor(i)+1];
  if(!a || !b) return [null,null,null];
  const t=i-Math.floor(i);
  return a.rays.map((r,k)=>{
    const s=b.rays[k];
    if(!r || !s) return t<.5?r:s;
    return {alt:r.alt+t*(s.alt-r.alt),flux:r.flux+t*(s.flux-r.flux)};
  });
}
