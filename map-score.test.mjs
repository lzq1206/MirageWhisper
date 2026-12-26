import test from 'node:test';
import assert from 'node:assert/strict';
import {layerIndex,mapDay} from './map-score.mjs';
const layer=(jump,thicknessM)=>({jump,thicknessM});
test('map index increases with temperature rise and thickness',()=>{
  assert.ok(layerIndex(layer(4,500)) > layerIndex(layer(2,500)));
  assert.ok(layerIndex(layer(2,1000)) > layerIndex(layer(2,500)));
  assert.equal(layerIndex(null),0);
  assert.equal(layerIndex(layer(5,2000)),100);
});
test('missing forecasts remain missing and green flash chooses strongest combination',()=>{
  const missing={sunrise:{jump:null},daytime:{score:null}};
  assert.equal(mapDay(missing,'sunrise'),null);
  assert.equal(mapDay(missing,'daytime'),null);
  const sample={points:[{z:2,t:5},{z:102,t:9},{z:200,t:4},{z:1700,t:7}]};
  const day={sunrise:{jump:4,sample}};
  assert.ok(mapDay(day,'sunrise')>layerIndex(layer(4,100)));
});
