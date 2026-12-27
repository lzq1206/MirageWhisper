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

import {cityRange,standardCoast,heights,detachedImage,arcsec} from './coast-rays.mjs';
import {coastalDay} from './optics.mjs';
import {mapDay} from './map-score.mjs';

test('the scene keeps both targets beyond 50 km, city behind the vessel and beyond the geometric horizon',()=>{
  const {eye,boat,extra}=standardCoast;
  assert.equal(cityRange(eye,extra,boat),60000);
  for(const h of [2,5,10,30,100]) for(const b of [51000,55000,80000]){
    const city=cityRange(h,extra,b);
    assert.ok(city>=b+5000);
    assert.ok(city>horizon(h)+horizon(heights.city));
  }
  assert.equal(detachedImage(vacuum),null);
});

test('an ordinary raised skyline and a weak inversion do not qualify as a detached image',()=>{
  const layers=[{top:2000,gradient:-3e-8}];
  const ray=traceCoast(layers,5,-.0011,55000,60000);
  assert.ok(ray.city>0 && ray.city<heights.city);
  assert.equal(detachedImage(layers),null);
  const sample={h:12,points:[{z:2,t:12},{z:102,t:14},{z:900,t:9}],pressures:[1013,1001,910]};
  const day={daytime:{valid:1,total:1,score:80,hits:[sample]}};
  assert.equal(mapDay(day,'daytime'),null);
  const screened=coastalDay(day);
  assert.equal(screened.daytime.inversions,1);
  assert.equal(screened.daytime.score,0);
  assert.equal(mapDay(screened,'daytime'),0);
});

test('example has a clear gap and a shared sightline through ship and skyline',()=>{
  const layers=[{top:145,gradient:-3e-8},{top:195,gradient:-4e-7},
    {top:225,gradient:-8e-7},{top:2000,gradient:-3e-8}];
  const lift=detachedImage(layers,{eye:5,boat:75000,extra:4000});
  assert.equal(lift.target,'city');
  assert.ok(lift.gap>=35);
  const gap=traceCoast(layers,5,(lift.bottom-20)*arcsec,75000,80000,25);
  assert.ok(gap.city>=heights.city && gap.boat>=heights.boat);
  const shared=traceCoast(layers,5,700*arcsec,75000,80000,25);
  assert.ok(shared.city>0 && shared.city<heights.city && shared.boat>0 && shared.boat<heights.boat);
});
