import {xyz} from './data/cie-1931.mjs';
import {rayTable} from './solar-rays.mjs';
import {skyAngles,extinctionAt,findContact,chord} from './solar-scope.mjs';

export const bands=[
  {nm:550,limit:580,name:'绿光',tint:[.09,1,.23]},
  {nm:450,limit:490,name:'蓝光',tint:[.07,.26,1]},
  {nm:410,limit:435,name:'紫光',tint:[.43,.08,1]}
];
const offset=nm=>(nm-380)/5;
export const spectrum=xyz.map((_,i)=>380+5*i);
// Planck radiance at 5772 K per unit wavelength, normalized to unit Y.
// Integrate XYZ before gamut clipping. Individual spectral RGB weights
// can be negative and must not be clamped.
const solar=spectrum.map(nm=>1/(nm**5*Math.expm1(1.438776877e7/(nm*5772)))*
  (nm===380 || nm===780 ? .5 : 1));
const Y=solar.reduce((sum,p,i)=>sum+p*xyz[i][1],0);
export const rgb=xyz.map(([x,y,z],i)=>[
  3.2406*x-1.5372*y-.4986*z,
  -.9689*x+1.8758*y+.0415*z,
  .0557*x-.204*y+1.057*z
].map(c=>c*solar[i]/Y));

// Ångström law. The optical depth is a user-selected scenario, not EC data.
export const defaultAOD=.035;
const angstrom=spectrum.map(nm=>(nm/550)**-1.3);

export function traceSpectrum(nodes,eye,ms,city,aod=defaultAOD){
  const anchors=bands.flatMap(b=>[b.nm,b.limit]);
  const angles=skyAngles(nodes,eye,-2880,12800,anchors);
  const heights=Float64Array.from(angles);
  const width=spectrum.length;
  const alt=new Float64Array(width*angles.length).fill(NaN);
  const molecular=new Float32Array(alt.length);
  const aerosol=new Float32Array(alt.length);
  for(const [i,nm] of spectrum.entries()){
    const trace=rayTable(nodes,eye,nm,true,true),k=extinctionAt(nm);
    for(let j=0;j<angles.length;j++){
      const ray=trace(angles[j]);
      if(!ray) continue;
      alt[j*width+i]=ray.alt;
      molecular[j*width+i]=Math.exp(-k*ray.column);
      aerosol[j*width+i]=ray.aerosolMass*angstrom[i];
    }
  }
  const table={heights,alt,molecular,aerosol,flux:new Float32Array(alt.length)};
  applyAerosol(table,ms,city,aod);
  return table;
}

export function applyAerosol(table,ms,city,aod){
  const {heights,alt,flux,molecular,aerosol}=table;
  const width=spectrum.length;
  for(let i=0;i<flux.length;i++)flux[i]=molecular[i]*Math.exp(-aod*aerosol[i]);
  const angles=Array.from(heights);
  // Only a spectral contact, not a test of human perception. Exclude
  // every sampled longer wavelength from the upper cap, including red.
  const contacts=bands.map(({nm,limit})=>{
    const rows=angles.map((h,j)=>{
      const p=j*width;
      let longer=Infinity;
      for(let i=offset(limit);i<width;i++) if(alt[p+i]<longer)longer=alt[p+i];
      const k=p+offset(nm);
      return {h,rays:[isFinite(longer)?{alt:longer}:null,
        isFinite(alt[k])?{alt:alt[k],flux:flux[k]}:null,null]};
    });
    return findContact(rows,ms,city,0);
  });
  table.contacts=contacts;
}

// Frame the selected wavelength even after the 550 nm image disappears.
export function extent(table,sun,nm){
  const {heights,alt,flux}=table;
  let low=Infinity,high=-Infinity,half=0,transmission=0;
  for(let i=0,p=offset(nm);i<heights.length;i++,p+=spectrum.length){
    if(!(Math.abs(alt[p]-sun.alt)<sun.radius)) continue;
    const w=chord({alt:alt[p]},sun);
    if(!w)continue;
    low=Math.min(low,heights[i]);
    high=heights[i];
    half=Math.max(half,w);
    transmission=Math.max(transmission,flux[p]);
  }
  return half?{low,high,half,transmission}:null;
}

// Integrate one half of the symmetric solar disc in linear light.
// Accumulate in floats so extremely faint violet rays survive until display.
export function spectralLine(table,h,sun,scale,line,band){
  const {heights,alt,flux}=table;
  line.fill(0);
  let l=0,r=heights.length-1;
  if(h<heights[l] || h>heights[r])return 0;
  while(r-l>1){
    const mid=(l+r)>>1;
    if(heights[mid]<=h)l=mid;else r=mid;
  }
  const f=(h-heights[l])/(heights[r]-heights[l]);
  let size=0;
  const start=band?offset(band.nm):0,end=band?start+1:spectrum.length;
  for(let i=start;i<end;i++){
    const a=l*spectrum.length+i,b=a+spectrum.length;
    const both=isFinite(alt[a]) && isFinite(alt[b]);
    const v=both?alt[a]+f*(alt[b]-alt[a]):alt[f<.5?a:b];
    if(!(Math.abs(v-sun.alt)<sun.radius))continue;
    const half=chord({alt:v},sun)*scale;
    if(!half)continue;
    const n=Math.min(line.length/3,Math.ceil(half));
    const light=both?flux[a]+f*(flux[b]-flux[a]):flux[f<.5?a:b];
    const color=band?band.tint:rgb[i];
    const limb=.6*Math.sqrt(Math.max(0,1-((v-sun.alt)/sun.radius)**2));
    const inv=1/(half*half);
    size=Math.max(size,n);
    for(let x=0;x<n;x++){
      const dx=x+.5;
      const value=light*(.4+limb*Math.sqrt(Math.max(0,1-dx*dx*inv)))*Math.min(1,half-x);
      line[3*x]+=value*color[0];
      line[3*x+1]+=value*color[1];
      line[3*x+2]+=value*color[2];
    }
  }
  return size;
}
