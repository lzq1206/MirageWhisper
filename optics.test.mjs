import test from 'node:test';
import assert from 'node:assert/strict';
import {lowLayers,weight,detect,twilight,solar,fromEC,forecastDay} from './optics.mjs';

const city = {lat:40,lon:116};
const day = '2026-06-21';
const points = ts => ts.map((t,i)=>({t,z:2+i*100}));

test('rising layers merge, stop at the maximum and never span missing data',()=>{
  const layers = detect(points([10,11,12,5,null,8,9]));
  assert.deepEqual(layers.map(l=>[l.baseM,l.topM,l.jump]),[[2,202,2],[502,602,1]]);
  assert.deepEqual(detect(points([10,10.1,4])),[]);
  assert.equal(detect(points([10,11,12,0]))[0].strengthCPerKm,10);
});
test('twilight reports the largest inversion at any height rise and distinguishes missing samples',()=>{
  function read(ts) {
    const p = points(ts);
    return twilight({points:p,layers:detect(p)});
  }
  assert.equal(read([1,2,0,3,2,1,0,8]).jump,8);
  assert.equal(read([5,3,2]).jump,0);
  assert.equal(read([5,null]).jump,null);
});
test('Beijing solstice bearings and China standard time',()=>{
  const {sunrise,sunset} = solar(day,city);
  assert.equal(sunrise.az,58);
  assert.equal(sunset.az,302);
  assert.match(sunrise.time,/^04:4/);
  assert.match(sunset.time,/^19:4/);
});
test('below-ground isobars are excluded and missing hours remain unscored',()=>{
  const data = {elevation:450,daily:{time:[day],sunrise:[],sunset:[]},hourly:{
    time:[day+'T00:00'],temperature_2m:[10],temperature_1000hPa:[22],
    geopotential_height_1000hPa:[100],temperature_925hPa:[12],geopotential_height_925hPa:[750]}};
  const [row] = fromEC(city,data).daily;
  assert.deepEqual(row.hours[0].points,[{z:2,t:10},{z:300,t:12}]);
  assert.equal(row.daytime.score,null);
  assert.equal(row.sunrise.jump,null);
});
test('night and elevated inversions do not inflate daylight signal',()=>{
  const hours = Array.from({length:24},(_,h)=>{
    const p = [{z:2,t:10},{z:102,t:h===0?12:9},{z:1900,t:4},{z:2200,t:9}];
    return {h,points:p,layers:detect(p)};
  });
  assert.equal(forecastDay(day,city,hours).daytime.score,0);
});
test('twilight accepts elevated profiles with no low samples',()=>{
  const p = [{z:1800,t:3},{z:3000,t:7}];
  assert.equal(twilight({points:p,layers:detect(p)}).jump,4);
  assert.equal(lowLayers(p).length,0);
});
test('daylight uses adjacent intervals and discounts coarse sampling',()=>{
  const p = [{z:2,t:0},{z:102,t:2},{z:702,t:4},{z:1400,t:9}];
  const layers = lowLayers(p);
  assert.deepEqual(layers.map(l=>l.thicknessM),[100,600,698]);
  assert.ok(weight(layers[0])>weight(layers[1]));
  assert.equal(twilight({points:p,layers:detect(p)}).jump,9);
});
test('colder sea favors a low inversion only, never changes twilight',()=>{
  function run(sea,jump=2) {
    const p = points([12,12+jump]);
    const hours = Array.from({length:24},(_,h)=>({h,points:p,layers:detect(p),sea}));
    return forecastDay(day,city,hours);
  }
  assert.ok(run(9).daytime.score>run(null).daytime.score);
  assert.ok(run(15).daytime.score<run(null).daytime.score);
  assert.equal(run(9).sunset.jump,run(15).sunset.jump);
  assert.equal(run(5,-2).daytime.score,0);
});
test('twilight includes layers up to 10 km and excludes higher layers',()=>{
  const points = [{z:2,t:5},{z:8200,t:-30},{z:9500,t:-28},{z:10500,t:-20}];
  assert.equal(twilight({points,layers:detect(points)}).jump,2);
});
test('daytime includes intervals up to 2 km and excludes higher layers',()=>{
  const points = [{z:2,t:5},{z:1300,t:4},{z:1900,t:6},{z:2300,t:10}];
  assert.deepEqual(lowLayers(points).map(l=>[l.baseM,l.topM]),[[1300,1900]]);
});
