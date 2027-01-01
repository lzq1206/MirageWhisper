import test from 'node:test';
import assert from 'node:assert/strict';
import {readAerosol,aerosolAt,fetchAerosol} from './aerosol.mjs';

const day='2027-01-01';
const data={utc_offset_seconds:28800,hourly:{
  time:['06:00','07:00','16:00','17:00','18:00','19:00','20:00'].map(t=>day+'T'+t),
  aerosol_optical_depth:[0,.15,.24,.36,null,-1,.31]
}};
const forecast=readAerosol(data);

test('CAMS queries the selected land coordinates in Beijing time',async()=>{
  const result=await fetchAerosol({lat:31.23,lon:121.47},async url=>{
    const {hostname,searchParams:p}=new URL(url);
    assert.equal(hostname,'air-quality-api.open-meteo.com');
    assert.equal(p.get('latitude'),'31.23');
    assert.equal(p.get('longitude'),'121.47');
    assert.equal(p.get('domains'),'cams_global');
    assert.equal(p.get('timezone'),'Asia/Shanghai');
    assert.equal(p.get('hourly'),'aerosol_optical_depth');
    return {ok:true,json:async()=>data};
  });
  assert.deepEqual(result,forecast);
});

test('zero is valid, and sunrise and sunset interpolate separate hourly pairs',()=>{
  assert.deepEqual(aerosolAt(forecast,day,'06:00'),{value:0,interpolated:false});
  assert.equal(aerosolAt(forecast,day,'06:40').value,.15*(2/3));
  assert.equal(aerosolAt(forecast,day,'16:30').value,.30);
  assert.equal(aerosolAt(forecast,day,'17:00').value,.36);
});

test('no bridging holes, negative values, wrong time zones or extrapolation',()=>{
  for(const t of ['17:30','18:00','19:00','19:30'])assert.equal(aerosolAt(forecast,day,t).reason,'该时次缺测');
  assert.equal(aerosolAt(forecast,'2027-01-02','06:30').reason,'超出预报时段');
  assert.equal(readAerosol({...data,utc_offset_seconds:0}),null);
  assert.equal(readAerosol({utc_offset_seconds:28800,hourly:{time:[],aerosol_optical_depth:[1]}}),null);
});

test('upstream failures leave weather usable with explicit fallback',async()=>{
  for(const request of [async()=>{throw Error('offline')},async()=>({ok:false})]){
    assert.equal(aerosolAt(await fetchAerosol({lat:1,lon:2},request),day,'06:00').reason,'预报不可用');
  }
});
