import {traceSpectrum} from './spectrum.mjs';
self.onmessage=({data:{nodes,eye,ms,city,aod}})=>{
  const result=traceSpectrum(nodes,eye,ms,city,aod);
  self.postMessage(result,[result.heights.buffer,result.alt.buffer,result.flux.buffer,result.molecular.buffer,result.aerosol.buffer]);
};
