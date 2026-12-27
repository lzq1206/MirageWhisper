import {air,index,earth} from './solar-rays.mjs';

// Distances are arcs along mean sea level. The tangent point at the
// horizon is exact for a spherical Earth in vacuum.
export const horizon=z=>earth*Math.acos(earth/(earth+z));
export const vacuumHeight=(eye,angle,x)=>
  (earth+eye)*Math.cos(angle)/Math.cos(angle+x/earth)-earth;

// Log-index gradients in the marine boundary layer. Sea skin temperature
// is not a measurement of air temperature at the interface.
export function marineLayers(sample){
  const layers=[];
  let prev;
  for(let i=0;i<sample.points.length;i++){
    const {z,t}=sample.points[i],p=sample.pressures?.[i];
    if(z>2000) break;
    if(!Number.isFinite(t) || !(p>0)) return null;
    const n=index(air(t,p,sample.humidity?.[i]??0),550);
    if(prev){
      if(z<=prev.z) return null;
      layers.push({top:z,gradient:Math.log(n/prev.n)/(z-prev.z)});
    }
    prev={z,n};
  }
  return layers.length?layers:null;
}

// Finite-distance spherical ray integration with x=Rφ. Differentiating
// n r cos(a)=constant gives da/dx=(1+r d(log n)/dz)/R. A midpoint step
// crosses horizontal turning points without changing branches by hand.
export function traceCoast(layers,eye,angle,ship,city,step=50){
  let z=eye,a=angle,x=0,i=0,boat=null;
  const highest=layers.at(-1).top;
  for(const target of [ship,city]){
    while(x<target){
      if(z>highest) return {boat,city:null,sea:null,missing:true};
      const dx=Math.min(step,target-x);
      const mid=z+.5*dx*(1+z/earth)*Math.tan(a);
      while(i>0 && mid<layers[i-1].top) i--;
      while(i+1<layers.length && mid>=layers[i].top) i++;
      const da=dx*(1/earth+(1+mid/earth)*layers[i].gradient);
      const next=z+dx*(1+mid/earth)*Math.tan(a+.5*da);
      // Test the minimum inside a step as well as the end points.
      const dip=a<0 && a+da>0 ? z+dx*Math.tan(a)*(-a/da)*.5 : next;
      if(Math.min(next,dip)<=0){
        return {boat,city:null,sea:x+dx*Math.min(1,z/(z-Math.min(next,dip)))};
      }
      z=next;
      a+=da;
      x+=dx;
    }
    if(target===ship) boat=z;
  }
  return {boat,city:z,sea:null};
}

// A clear angular interval must separate a resolved image from the sea
// or a lower image. Thresholds are display choices in arcseconds.
export const minGap=10;
export const arcsec=Math.PI/648000;
export const standardCoast={eye:5,boat:55000,extra:4000};
export const heights={boat:72,city:180};
export const cityRange=(eye,extra,boat)=>Math.max(boat+5000,horizon(eye)+horizon(heights.city)+extra);

function scan(layers,eye,boat,city,stride,step){
  const targets=[{key:'boat',height:heights.boat},{key:'city',height:heights.city}];
  let best=null;
  // Ascend from below the sea limb. A ray which reaches sea *behind* a
  // vessel is still a water background, never an air gap.
  for(let s=-2160;s<=2160;s+=stride){
    const ray=traceCoast(layers,eye,s*arcsec,boat,city,step);
    for(const t of targets){
      const z=ray[t.key];
      const image=z!=null && z>=0 && z<t.height;
      if(image){
        if(t.start==null){
          t.start=s;
          t.gap=t.clear||0;
        }
        if(t.gap>=minGap && s-t.start>=4 && (!best || t.gap>best.gap)){
          best={target:t.key,gap:t.gap,bottom:t.start};
        }
        t.clear=0;
      }else{
        t.start=null;
        if(ray.sea!=null){t.water=true;t.clear=0;}
        else if(t.water && !ray.missing && ray.boat>=heights.boat && ray.city>=heights.city) t.clear+=stride;
        else t.clear=0;
      }
    }
  }
  return best;
}

export function detachedImage(layers,{eye,boat,extra}=standardCoast){
  if(!layers) return null;
  // Ordered, diverging rays cannot form a second image above a clear gap.
  if(!layers.some((l,i)=>i && l.gradient<layers[i-1].gradient)) return null;
  const city=cityRange(eye,extra,boat);
  // With upward curvature throughout, a ray crossing above both
  // targets cannot return. Lower rays stay in the same uniform layer.
  if(layers[0].top>heights.city && layers.every(l=>l.gradient>=-1/(earth+2000))) return null;
  const candidate=scan(layers,eye,boat,city,2,50);
  if(!candidate) return null;
  const fine=scan(layers,eye,boat,city,1,25);
  return fine && candidate.target===fine.target && Math.abs(candidate.bottom-fine.bottom)<=4 ? fine : null;
}
