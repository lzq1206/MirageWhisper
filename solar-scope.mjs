import {rayTable,sunPosition,index} from './solar-rays.mjs';

const D=Math.PI/180;
export const wavelengths=[650,550,450];

// One grid shared by the detector and the renderer, independent of screen size.
// Finer than one arcsecond around the depressed horizon (eye <= 100 m).
export function extinctionAt(nm){
  const w=nm/1000;
  return .008569*w**-4*(1+.0113*w**-2+.00013*w**-4)/10332;
}

export function sampleSky(nodes,eye,lower=-2880,upper=12800,batch=false){
  const traces=wavelengths.map(nm=>rayTable(nodes,eye,nm,batch));
  const extinction=wavelengths.map(extinctionAt);
  const rows=[];
  for(const h of skyAngles(nodes,eye,lower,upper,wavelengths)){
    const rays=traces.map((trace,c)=>{
      const ray=trace(h);
      return ray && {alt:ray.alt,flux:Math.exp(-extinction[c]*ray.column)};
    });
    rows.push({h,rays});
  }
  return rows;
}

export function skyAngles(nodes,eye,lower,upper,bands){
  const angles=new Set();
  for(let i=lower;i<=upper;i+=i<800?1:4) angles.add(i/8000);
  // A descending ray tangent to a shell boundary can be the final ray
  // reaching the Sun. Resolve the cusp itself, not only its grid neighbours.
  const observer=nodes.find(n=>n.z===eye);
  for(const node of nodes){
    if(node.z===0 || node.z>=eye) continue;
    for(const nm of bands){
      const ratio=node.r*index(node,nm)/(observer.r*index(observer,nm));
      if(ratio>=1) continue;
      const tangent=-Math.acos(ratio)/D;
      for(let j=-16;j<=16;j++){
        const h=tangent+j/128000;
        if(h>=lower/8000 && h<=upper/8000) angles.add(h);
      }
    }
  }
  return [...angles].sort((a,b)=>a-b);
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
export function findContact(rows,ms,city,minPower=1e-10){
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
  let peak=null, separated=null, floating=null;
  const horizon=rows.find(row=>row.rays[1])?.h;
  // Interpolate the smooth solar trajectory at 0.1 s using 5 s anchors.
  // The contact search retains the same time resolution as the slider.
  let start,end;

  for(let tick=-3000;tick<=3000;tick++){
    if(tick%50===0){
      start=end??sunPosition(ms+tick*100,city);
      end=sunPosition(ms+(tick+50)*100,city);
    }
    const f=((tick+3000)%50)/50;
    const sun={alt:start.alt+f*(end.alt-start.alt),radius:start.radius+f*(end.radius-start.radius)};
    const upper=sun.alt+sun.radius;
    if(upper<=low || sun.alt-sun.radius>envelope[0].alt) continue;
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
      const width=((rows[i+1]?.h??h)-(rows[i-1]?.h??h))/2;
      const flux=(ray,w)=>w*(ray?.flux??0)*(.4+.6*Math.PI/4*w/sun.radius);
      power+=width*(flux(rays[1],half)-flux(rays[2],chord(rays[2],sun)));
      count++;
    }
    if(count<2 || power<=minPower) continue;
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
    }else if(lower===null && (last-horizon)*3600>=2){
      if(power>(floating?.power??0)) floating={seconds:tick/10,power,detached:false,
        floating:true,gap:(last-horizon)*3600,upper:last,lower:horizon};
    }else if(power>(peak?.power??0)){
      peak={seconds:tick/10,power,detached:false,upper:last};
    }
  }
  return separated??floating??peak;
}

// A trapped ray may sit between two escaping branches. The gap blocks
// direct solar radiance, but cannot be used as a second ground horizon.
export function horizonAltitude(rows){
  return rows.find(row=>row.rays.some(Boolean))?.h??-Infinity;
}

export function framing(rows,sun,compare){
  let top=-Infinity,bottom=Infinity,half=0,greenTop=-Infinity,greenBottom=Infinity;
  for(const {h,rays} of rows){
    const green=chord(rays[1],sun);
    if(green){
      greenTop=h;
      greenBottom=Math.min(greenBottom,h);
    }
    const width=Math.max(green,chord(rays[0],sun));
    if(width){
      top=Math.max(top,h);
      bottom=Math.min(bottom,h);
      half=Math.max(half,width);
    }
  }
  const span=Math.max(0,greenTop-greenBottom);
  if(!half) top=bottom=0;
  if(compare){
    top=Math.max(top,sun.alt+sun.radius);
    bottom=Math.min(bottom,sun.alt-sun.radius);
    half=Math.max(half,sun.radius);
  }
  const fov=Math.max(half? .075 : .6,2*half,top-bottom)*1.09;
  return {center:(top+bottom)/2,fov,span,visible:half>0};
}

export function raysAt(rows,h){
  let lo=0,hi=rows.length-1;
  if(h<rows[lo].h || h>rows[hi].h) return [null,null,null];
  while(hi-lo>1){
    const mid=(lo+hi)>>1;
    if(rows[mid].h<=h) lo=mid;
    else hi=mid;
  }
  const a=rows[lo],b=rows[hi];
  const t=(h-a.h)/(b.h-a.h);
  return a.rays.map((r,k)=>{
    const s=b.rays[k];
    if(!r || !s) return t<.5?r:s;
    return {alt:r.alt+t*(s.alt-r.alt),flux:r.flux+t*(s.flux-r.flux)};
  });
}
