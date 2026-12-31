// Display-referred telescope model. The analytic sky and glare affect
// presentation only, never the spectral contact or transmission measurements.
export function skyLight(h,horizon,sunAlt){
  const twilight=Math.min(1,Math.max(0,(sunAlt+1.16)/1.25));
  if(h<horizon)return [.006,.007,.009];
  const low=Math.exp(-Math.max(0,h-horizon)*1.65);
  const warmth=.25+.75*twilight;
  return [
    (.055+.25*low)*warmth,
    (.041+.039*low)*warmth,
    (.052-.030*low)*warmth
  ];
}

// Small-angle forward scatter, approximated by a Gaussian on a coarse
// irradiance grid. Only illuminated samples feed the halo. No extra solar
// image is inferred from the geometric position of the Sun.
export function diffuseLight(grid,n,fov){
  const sigma=.055*n/fov;
  const radius=Math.min(n-1,Math.ceil(3*sigma));
  const kernel=Float64Array.from({length:radius+1},(_,i)=>
    Math.exp(-.5*(i/sigma)**2)/(Math.sqrt(2*Math.PI)*sigma));
  const temp=new Float32Array(grid.length);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    let light=0;
    for(let i=Math.max(0,x-radius);i<=Math.min(n-1,x+radius);i++)
      light+=grid[y*n+i]*kernel[Math.abs(i-x)];
    temp[y*n+x]=light;
  }
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    let light=0;
    for(let i=Math.max(0,y-radius);i<=Math.min(n-1,y+radius);i++)
      light+=temp[i*n+x]*kernel[Math.abs(i-y)];
    grid[y*n+x]=light;
  }
  return grid;
}

// Compress highlights gradually toward white, retaining the brightness
// gradient and limb darkening. Values are linear sRGB before display encoding.
export function shoulder(value){
  return value/(1+value);
}
