// CAMS Global via Open-Meteo. The API supplies hourly samples of the
// dimensionless 550 nm column optical depth, in Beijing local time.
const endpoint='https://air-quality-api.open-meteo.com/v1/air-quality';
const hour=3600000;
const localMs=iso=>Date.parse(iso+'+08:00');

export async function fetchAerosol({lat,lon},request=fetch){
  const params=new URLSearchParams({latitude:lat,longitude:lon,
    hourly:'aerosol_optical_depth',domains:'cams_global',
    timezone:'Asia/Shanghai',forecast_days:7});
  try{
    const response=await request(endpoint+'?'+params,{signal:AbortSignal.timeout(5000),cache:'no-store'});
    if(!response.ok)return null;
    return readAerosol(await response.json());
  }catch{return null;}
}

export function readAerosol(data){
  const {time,aerosol_optical_depth:values}=data?.hourly??{};
  if(data?.utc_offset_seconds!==28800 || !Array.isArray(time) ||
     !Array.isArray(values) || time.length!==values.length)return null;
  const samples=new Map();
  let last=-Infinity;
  for(let i=0;i<time.length;i++){
    const ms=localMs(time[i]);
    if(!Number.isFinite(ms) || ms%hour!==0 || !Number.isFinite(values[i]) || values[i]<0)continue;
    samples.set(ms,values[i]);
    last=Math.max(last,ms);
  }
  return samples.size?{samples,last}:null;
}

// No extrapolation across a missing hour or beyond the CAMS horizon.
export function aerosolAt(forecast,day,time){
  if(!forecast)return {reason:'预报不可用'};
  const ms=localMs(day+'T'+time);
  if(ms>forecast.last)return {reason:'超出预报时段'};
  const from=Math.floor(ms/hour)*hour,to=Math.ceil(ms/hour)*hour;
  const a=forecast.samples.get(from),b=forecast.samples.get(to);
  if(a==null || b==null)return {reason:'该时次缺测'};
  return {value:a+(b-a)*((ms-from)/hour),interpolated:from!==to};
}
