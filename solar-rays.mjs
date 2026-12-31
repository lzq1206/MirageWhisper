// Angles in degrees at the API boundary. Time is UTC milliseconds.
const D = Math.PI / 180;
export const earth = 6371000;
const sin = a => Math.sin(a*D), cos = a => Math.cos(a*D);

// NOAA / Meeus apparent solar longitude, equation of time and distance.
// Topocentric elevation includes solar parallax but no atmospheric correction.
export function sunPosition(ms, {lat,lon}) {
  const T = (ms/86400000 - 10957.5)/36525;
  const L = (280.46646+T*(36000.76983+.0003032*T))%360;
  const M = 357.52911+T*(35999.05029-.0001537*T);
  const e = .016708634-T*(.000042037+.0000001267*T);
  const C = sin(M)*(1.914602-T*(.004817+.000014*T))+
    sin(2*M)*(.019993-.000101*T)+sin(3*M)*.000289;
  const omega = 125.04-1934.136*T;
  const eps = 23+(26+(21.448-T*(46.815+T*(.00059-.001813*T)))/60)/60+.00256*cos(omega);
  const dec = Math.asin(sin(eps)*sin(L+C-.00569-.00478*sin(omega)))/D;
  const y = Math.tan(eps*D/2)**2;
  const eq = 4/D*(y*sin(2*L)-2*e*sin(M)+4*e*y*sin(M)*cos(2*L)-
    .5*y*y*sin(4*L)-1.25*e*e*sin(2*M));
  const H = (ms%86400000)/240000+lon+eq/4-180;
  const R = 1.000001018*(1-e*e)/(1+e*cos(M+C));
  const h = Math.asin(sin(lat)*sin(dec)+cos(lat)*cos(dec)*cos(H))/D;
  return {alt:h-8.794/3600/R*cos(h),radius:.26656/R};
}

// Ciddor (1996) dry-air and water-vapour dispersion, ideal partial densities.
// T in °C, pressure in hPa, wavelength in nm. Saturation over water (Buck).
export function air(t,p,rh=0) {
  const k=t+273.15;
  const vapour=Math.min(p,6.1121*Math.exp((18.678-t/234.5)*t/(257.14+t))*rh/100);
  const dry=(p-vapour)*100/(287.05*k), wet=vapour*100/(461.5*k);
  return {dry,wet,rho:dry+wet};
}

export function index({dry,wet},nm) {
  const s=(1000/nm)**2;
  const a=5792105/(238.0185-s)+167917/(57.362-s);
  const b=1.022*(295.235+2.6422*s-.03238*s*s+.004028*s**3);
  return 1+1e-8*(a*dry/1.225+b*wet/.00985938);
}

// Keep all measured pressure levels. Interpolate log pressure, temperature
// and RH separately. Include the eye exactly at a shell boundary.
export function atmosphere(sample,eye) {
  const elevation=sample.elevation??0;
  const points=sample.points.map((pt,i)=>({...pt,p:sample.pressures?.[i],rh:sample.humidity?.[i]}));
  if (points.length<2 || points.some(a=>!Number.isFinite(a.t) || !(a.p>0))) return null;
  const nodes=[];
  const add=(z,t,p,rh)=>nodes.push({z,r:earth+elevation+z,...air(t,p,rh??0)});
  const first=points[0];
  add(0,first.t,first.p*Math.exp(2*9.80665/(287.05*(first.t+273.15))),first.rh);
  add(first.z,first.t,first.p,first.rh);
  for(let i=1;i<points.length;i++){
    const a=points[i-1], b=points[i];
    const steps=Math.ceil((b.z-a.z)/(a.z<2000?35:175));
    for(let j=1;j<=steps;j++){
      const z=j===steps?b.z:a.z+(b.z-a.z)*j/steps;
      function insert(height){
        const f=(height-a.z)/(b.z-a.z);
        add(height,a.t+(b.t-a.t)*f,a.p*(b.p/a.p)**f,(a.rh??0)*(1-f)+(b.rh??0)*f);
      }
      if(nodes.at(-1).z<eye && eye<z) insert(eye);
      insert(z);
    }
  }
  // Hydrostatic continuation using standard-atmosphere lapse rates.
  let {z,t,p}=points.at(-1);
  if(z<eye || z<3500) return null;
  while(z+elevation<90000){
    const h=z+elevation;
    const lapse=h<11000?-6.5:h<20000?0:h<32000?1:h<47000?2.8:h<51000?0:h<71000?-2.8:h<85000?-2:0;
    const dz=h<20000?250:750;
    const next=t+lapse*dz/1000;
    p*=Math.exp(-9.80665*dz/(287.05*(273.15+(t+next)/2)));
    z+=dz;
    t=next;
    add(z,t,p,0);
  }
  return nodes;
}

// Bouguer invariant b=n r cos(apparent altitude). Piecewise linear q=n r.
// Integrate dφ=b dr/(r sqrt(q²-b²)), with u=sqrt(q-b) to remove
// the turning-point singularity. Downward rays traverse the lower arc twice.
export function rayTable(nodes,eye,nm,cacheUpper=false,aerosols=false) {
  const k=nodes.findIndex(a=>a.z===eye);
  if(k<0) throw Error('Missing eye level');
  const q=nodes.map(a=>a.r*index(a,nm));
  // Exponential boundary layer normalized to unit vertical optical depth.
  // z is height above local ground. Only spectral views need this integral.
  const haze=aerosols?nodes.map(a=>Math.exp(-a.z/1200)/1200):null;
  // The path above the observer is shared by upward and turned rays.
  // During batch forecasts interpolate only that smooth part. Never
  // interpolate across a duct or the lower turning point.
  const cache=[];
  const smooth=cacheUpper && q.slice(k+1).every(x=>x>q[k]+.5);
  function trace(angle,exact=false){
    const b=q[k]*cos(angle);
    let phi=0, column=0, aerosolMass=0;
    function arc(i,j,factor,turn=false){
      const a=nodes[i], c=nodes[j];
      const u=Math.sqrt(Math.max(0,q[i]-b)), v=turn?0:Math.sqrt(Math.max(0,q[j]-b));
      const fraction=turn?(q[i]-b)/(q[i]-q[j]):1;
      const dr=Math.abs(c.r-a.r)*fraction;
      if(dr===0) return;
      if(u+v===0){phi=Infinity;return;}
      // Two-point Gauss integration after the change of variable.
      for(const f of [.211324865405187,.788675134594813]){
        const w=u+(v-u)*f;
        const x=fraction*f*(u+w)/(u+v);
        const r=a.r+(c.r-a.r)*x;
        const ds=factor*dr/((u+v)*Math.sqrt(2*b+w*w));
        phi+=ds*b/r;
        if(haze)aerosolMass+=ds*(b+w*w)*(haze[i]+(haze[j]-haze[i])*x);
        column+=ds*(b+w*w)*(a.rho+(c.rho-a.rho)*x);
      }
    }
    if(angle<0){
      let i=k;
      while(i>0 && q[i-1]>b){arc(i,i-1,2); i--;}
      if(i===0) return null;
      arc(i,i-1,2,true);
    }
    if(smooth && !exact && Math.abs(angle)<=1.61){
      const u=Math.abs(angle)*250;
      const j=Math.max(0,Math.floor(u)-1),t=u-j;
      for(let i=j;i<=j+3;i++) cache[i]??=trace(i/250,true);
      const interp=key=>cache[j][key]*(1-t)*(2-t)*(3-t)/6+
        cache[j+1][key]*t*(2-t)*(3-t)/2+
        cache[j+2][key]*t*(t-1)*(3-t)/2+
        cache[j+3][key]*t*(t-1)*(t-2)/6;
      return {alt:interp('alt')-phi/D,column:interp('column')+column,
        aerosolMass:haze?interp('aerosolMass')+aerosolMass:0};
    }
    for(let i=k+1;i<nodes.length;i++){
      if(q[i]<=b) return null;
      arc(i-1,i,1);
    }
    if(!Number.isFinite(phi)) return null;
    return {alt:(Math.acos(b/q.at(-1))-phi)/D,column,aerosolMass};
  };
  return angle=>trace(angle);
}
