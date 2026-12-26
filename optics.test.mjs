import test from 'node:test';
import assert from 'node:assert/strict';
import {detect,twilight,solar,fromEC,forecastDay} from './optics.mjs';

const city = {lat:40,lon:116};
const day = '2026-06-21';
const points = ts => ts.map((t,i)=>({t,z:2+i*100}));

test('rising layers merge, stop at the maximum and never span missing data',()=>{
  const layers = detect(points([10,11,12,5,null,8,9]));
  assert.deepEqual(layers.map(l=>[l.baseM,l.topM,l.jump]),[[2,202,2],[502,602,1]]);
  assert.deepEqual(detect(points([10,10.1,4])),[]);
  assert.equal(detect(points([10,11,12,0]))[0].strengthCPerKm,10);
});
test('twilight reports the largest low inversion rise and distinguishes missing samples',()=>{
  function read(ts) {
    const p = points(ts);
    return twilight({points:p,layers:detect(p)});
  }
  assert.equal(read([1,2,0,3,2,1,0,8]).jump,3);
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
    const p = points([10,h===0?12:9,8,7,6,5,4,9]);
    return {h,points:p,layers:detect(p)};
  });
  assert.equal(forecastDay(day,city,hours).daytime.score,0);
});
