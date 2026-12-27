import test from 'node:test';
import assert from 'node:assert/strict';
import {horizon,marineLayers,traceCoast,vacuumHeight} from './coast-rays.mjs';
import {earth} from './solar-rays.mjs';
const vacuum=[{top:2000,gradient:0}];
test('finite-distance vacuum ray matches spherical geometry at both targets',()=>{
  for(const a of [-.0005,0,.002,.006]){
    const result=traceCoast(vacuum,5,a,10000,50000);
    assert.ok(Math.abs(result.boat-vacuumHeight(5,a,10000))<1e-4);
    assert.ok(Math.abs(result.city-vacuumHeight(5,a,50000))<1e-4);
  }
});
test('Earth hides the entire 120 m skyline at all available eye heights',()=>{
  for(const eye of [2,5,10,30,100]){
    const dip=horizon(eye)/earth;
    const range=horizon(eye)+horizon(120)+1000;
    assert.ok(traceCoast(vacuum,eye,-dip+1e-7,10000,range).city>120);
    const blocked=traceCoast(vacuum,eye,-dip-1e-7,10000,range);
    assert.equal(blocked.city,null);
    assert.ok(blocked.sea<range);
  }
});
test('Jiaxing 12/28 near-sea profile can raise rooftops without a low inversion',()=>{
  const layers=marineLayers({points:[{z:2,t:6.7},{z:226,t:5.4},{z:859,t:2.1},{z:1539,t:1.2}],
    pressures:[1027.849,1000,925,850],humidity:[54,32,17,18]});
  const a=-.00108;
  const range=horizon(5)+horizon(120)+2000;
  const ray=traceCoast(layers,5,a,10000,range);
  assert.ok(ray.city>0 && ray.city<120);
  assert.ok(Math.abs(ray.city-traceCoast(layers,5,a,10000,range,10).city)<.01);
  assert.equal(marineLayers({points:[{z:2,t:10}]}),null);
});
