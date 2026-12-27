import {marineLayers,detachedImage} from './coast-rays.mjs';
// Open-Meteo timestamps are local wall times in Asia/Shanghai.
export const levels = [1000,925,850,700,600,500,400,300];
const unit = x => Math.max(0,Math.min(1,x));
const rad = Math.PI/180;
const pad = x => String(x).padStart(2,'0');

// NOAA fractional-year approximation. Noon declination and a flat horizon.
export function solar(day,{lat,lon}) {
  const year = Number(day.slice(0,4));
  const start = Date.UTC(year,0,1);
  const g = 2*Math.PI*(Date.parse(day)-start)/(Date.UTC(year+1,0,1)-start);
  const {sin,cos,acos,tan} = Math;
  const eq = 229.18*(.000075+.001868*cos(g)-.032077*sin(g)-.014615*cos(2*g)-.040849*sin(2*g));
  const dec = .006918-.399912*cos(g)+.070257*sin(g)-.006758*cos(2*g)+.000907*sin(2*g)-.002697*cos(3*g)+.00148*sin(3*g);
  const z = 90.833*rad, phi = lat*rad;
  const angle = acos(cos(z)/(cos(phi)*cos(dec))-tan(phi)*tan(dec))/rad;
  const bearing = acos((sin(dec)-sin(phi)*cos(z))/(cos(phi)*sin(z)))/rad;
  const noon = 720+480-4*lon-eq;
  const time = m => pad(Math.floor(Math.round(m)/60))+':'+pad(Math.round(m)%60);
  return {sunrise:{time:time(noon-4*angle),az:Math.round(bearing)},
          sunset:{time:time(noon+4*angle),az:Math.round(360-bearing)}};
}

// Only positive temperature gradients belong to an inversion.
// Missing samples break runs. Thresholds are display filters, not duct criteria.
export function detect(points) {
  const layers = [];
  for (let i=0; i<points.length-1; i++) {
    const base = points[i];
    while (i+1<points.length && Number.isFinite(points[i].t) &&
      Number.isFinite(points[i+1].t) && points[i+1].t>points[i].t) i++;
    const top = points[i];
    const jump = top.t-base.t, thicknessM = top.z-base.z;
    if (jump>=.5 && thicknessM>=30) layers.push({
      baseM:base.z,topM:top.z,peakM:top.z,thicknessM,jump,
      strengthCPerKm:1000*jump/thicknessM
    });
  }
  return layers;
}

// Keep the actual temperature rise, without a probability conversion.
export function twilight(sample) {
  const layer = detect(sample.points.filter(p=>p.z<=10000)).sort((a,b)=>b.jump-a.jump)[0];
  const within = sample.points.filter(p=>p.z<=10000);
  const covered = within.some((p,i)=>Number.isFinite(p.t) && Number.isFinite(within[i+1]?.t));
  return {layer,jump:layer?.jump ?? (covered ? 0 : null)};
}

// A coarse pressure interval cannot resolve a thin inversion.
export function lowLayers(points) {
  const layers = [];
  for (let i=1;i<points.length;i++) {
    if (points[i].z>2000) break;
    layers.push(...detect([points[i-1],points[i]]));
  }
  return layers;
}

export const weight = layer => unit(layer.jump/4)*(1-layer.baseM/2000)*unit(300/layer.thicknessM);

export function seaFactor({sea,points}) {
  const air = points[0]?.t;
  if (!Number.isFinite(sea) || !Number.isFinite(air)) return 1;
  return 1+Math.max(-.2,Math.min(.2,(air-sea)*.05));
}

export function forecastDay(day,city,hours,times={}) {
  const sun = solar(day,city);
  function event(key) {
    const time = times[key]?.slice(11,16) || sun[key].time;
    const [h,m] = time.split(':').map(Number);
    const minute = h*60+m;
    const sample = hours[Math.min(23,Math.round(minute/60))];
    return {time,minute,az:sun[key].az,sample,...twilight(sample)};
  }
  const sunrise = event('sunrise'), sunset = event('sunset');
  const daylight = hours.filter(x=>x.h*60>=sunrise.minute && x.h*60<=sunset.minute);
  const valid = daylight.filter(x=>x.points.some((p,i)=>p.z<2000 && x.points[i+1]?.z<=2000 &&
    Number.isFinite(p.t) && Number.isFinite(x.points[i+1].t)));
  const candidates = valid.flatMap(x=>lowLayers(x.points).map(layer=>({
    layer,h:x.h,weight:unit(weight(layer)*seaFactor(x))
  })));
  const hits = valid.filter(x=>candidates.some(c=>c.h===x.h));
  const best = candidates.sort((a,b)=>b.weight-a.weight)[0];
  const persistence = hits.length/(valid.length||1);
  const score = valid.length<daylight.length*.75 || !valid.length ? null :
    Math.round(100*(.6*(best?.weight||0)+.4*persistence));
  return {day,hours,sunrise,sunset,daytime:{start:sunrise.time,end:sunset.time,score,best,hits,persistence,valid:valid.length,total:daylight.length}};
}

export function fromEC(city,data,marine,native) {
  const {daily,hourly,elevation} = data;
  if (!Number.isFinite(elevation) || !daily.time.length) throw Error('缺少预报数据');
  const sea = new Map(marine?.time.map((t,i)=>[t,marine.sea_surface_temperature[i]]));
  const rows = daily.time.map((day,d)=>{
    const hours = Array.from({length:24},(_,h)=>{
      const time = day+'T'+pad(h)+':00';
      const ml=native?.[time];
      if(ml && Number.isFinite(ml.elevation) && Array.isArray(ml.levels) &&
        ml.levels.length<=138 && ml.levels[0]?.[0]===2 && ml.levels.at(-1)?.[0]>=10000 &&
        ml.levels.every((r,j)=>Array.isArray(r) && r.length===4 && r.every(Number.isFinite) &&
          r[2]>0 && (!j || (r[0]>ml.levels[j-1][0] && r[2]<ml.levels[j-1][2])))){
        const points=ml.levels.map(([z,t])=>({z,t}));
        return {h,points,pressures:ml.levels.map(r=>r[2]),humidity:ml.levels.map(r=>r[3]),
          elevation:ml.elevation,layers:detect(points),sea:sea.get(time),native:true};
      }
      const i = hourly.time.indexOf(time);
      const get = name => hourly[name]?.[i] ?? null;
      const points = [{z:2,t:get('temperature_2m')}];
      const surface=get('surface_pressure');
      const pressures=[surface && surface*Math.exp(-2*9.80665/(287.05*(points[0].t+273.15)))];
      const humidity=[get('relative_humidity_2m')];
      for (const p of levels) {
        const height = get('geopotential_height_'+p+'hPa');
        if (Number.isFinite(height) && height-elevation>points.at(-1).z && (!surface || p<surface)) {
          points.push({z:height-elevation,t:get('temperature_'+p+'hPa')});
          pressures.push(p);
          humidity.push(get('relative_humidity_'+p+'hPa'));
        }
      }
      return {h,points,pressures,humidity,elevation,layers:detect(points),sea:sea.get(time)};
    });
    return forecastDay(day,city,hours,{sunrise:daily.sunrise[d],sunset:daily.sunset[d]});
  });
  return {city,daily:rows};
}

// Convert the meteorological screening result into a sea-lift forecast.
// Only run finite-distance tracing at offshore sites with daytime inversions.
export function coastalDay(day){
  const raw=day.daytime;
  const hits=[];
  let best;
  let valid=raw.valid;
  for(const sample of raw.hits){
    const layers=marineLayers(sample);
    if(!layers){valid--;continue;}
    const lift=detachedImage(layers);
    if(!lift) continue;
    hits.push(sample);
    const layer=lowLayers(sample.points).sort((a,b)=>weight(b)-weight(a))[0];
    const strength=unit(weight(layer)*seaFactor(sample));
    if(!best || strength>best.weight) best={h:sample.h,layer,weight:strength,lift};
  }
  const persistence=hits.length/(valid||1);
  const score=!valid || valid<raw.total*.75 ? null :
    Math.round(100*(.6*(best?.weight||0)+.4*persistence));
  return {...day,daytime:{...raw,valid,score,persistence,best,hits,screened:true,inversions:raw.hits.length}};
}
