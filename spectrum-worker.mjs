import {traceSpectrum} from './spectrum.mjs';
self.onmessage=({data:{nodes,eye,ms,city}})=>{
  const result=traceSpectrum(nodes,eye,ms,city);
  self.postMessage(result,[result.heights.buffer,result.alt.buffer,result.flux.buffer]);
};
