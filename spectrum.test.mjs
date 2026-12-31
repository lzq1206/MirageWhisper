import test from 'node:test';
import assert from 'node:assert/strict';
import {atmosphere,rayTable,sunPosition} from './solar-rays.mjs';
import {applyAerosol,bands,extent,rgb,spectrum,spectralLine,traceSpectrum} from './spectrum.mjs';
import {extinctionAt} from './solar-scope.mjs';
import {xyz} from './data/cie-1931.mjs';

const points=[2,102,1200,5000,10000].map(z=>({z,t:15-.0065*z+(z===102?4:0)}));
const nodes=atmosphere({points,pressures:points.map(({z})=>1013.25*(1-z/44330)**5.255)},2);
const city={lat:31.2,lon:121.47};
const ms=Date.parse('2026-12-27T16:58:00+08:00');

test('CIE 2 degree data cover all 81 samples, integrating to unit photopic luminance',()=>{
  assert.equal(spectrum.length,81);
  assert.equal(spectrum[80],780);
  assert.equal(xyz[spectrum.indexOf(555)][1],1);
  const y=rgb.reduce((sum,[r,g,b])=>sum+.2126*r+.7152*g+.0722*b,0);
  assert.ok(Math.abs(y-1)<.001);
  assert.ok(rgb.some(([r])=>r<0));
});

test('shorter wavelengths refract more and transmit less at the same angle',()=>{
  const traces=bands.map(({nm})=>{
    const ray=rayTable(nodes,2,nm)(.01);
    return {alt:ray.alt,T:Math.exp(-extinctionAt(nm)*ray.column)};
  });
  for(let i=1;i<traces.length;i++){
    assert.ok(traces[i].alt<traces[i-1].alt);
    assert.ok(traces[i].T<traces[i-1].T);
  }
});

test('upper-path interpolation agrees with exact ray integrals across the telescope field',()=>{
  for(const nm of [380,550,780]){
    const cached=rayTable(nodes,2,nm,true), exact=rayTable(nodes,2,nm);
    for(const h of [-.02,.0007,.4013,.8025,1.5991]){
      const a=cached(h),b=exact(h);
      assert.ok(Math.abs(a.alt-b.alt)*3600<.01);
      assert.ok(Math.abs(a.column/b.column-1)<1e-5);
    }
  }
});

test('sunset contacts retain very faint violet rays after blue and green disappear',()=>{
  const table=traceSpectrum(nodes,2,ms,city);
  const [green,blue,violet]=table.contacts;
  assert.ok(green.seconds<blue.seconds && blue.seconds<violet.seconds);
  const sun=sunPosition(ms+1000*violet.seconds,city);
  assert.equal(extent(table,sun,550),null);
  assert.equal(extent(table,sun,450),null);
  const arc=extent(table,sun,410);
  assert.ok(arc.transmission>0 && arc.transmission<.0001);
  const buf=new Float64Array(120);
  assert.ok(spectralLine(table,arc.low,sun,10000,buf,bands[2])>0);
  assert.ok(buf[2]>0 && buf[2]<.0001);
  assert.equal(spectralLine(table,arc.low,sun,10000,buf,bands[0]),0);
  assert.ok(buf.every(v=>v===0));
  assert.ok(spectralLine(table,arc.low,sun,10000,buf,null)>0);
  assert.ok(buf.every(Number.isFinite));
});

test('no spectral image can be produced through the ground',()=>{
  const table=traceSpectrum(nodes,2,ms-6*3600e3,city);
  assert.deepEqual(table.contacts,[null,null,null]);
  const buf=new Float64Array(30).fill(1);
  assert.equal(spectralLine(table,-.25,{alt:-.25,radius:.26},1000,buf,null),0);
  assert.ok(buf.every(v=>v===0));
});

test('aerosol path follows curved rays and decreases away from the horizon',()=>{
  const exact=rayTable(nodes,2,550,false,true);
  const cached=rayTable(nodes,2,550,true,true);
  assert.ok(Math.abs(exact(89).aerosolMass-1)<.005);
  assert.ok(exact(0).aerosolMass>exact(1).aerosolMass);
  for(const h of [-.02,.0007,.4013,1.1]){
    assert.ok(Math.abs(exact(h).aerosolMass/cached(h).aerosolMass-1)<1e-5);
    assert.equal(exact(h).alt,rayTable(nodes,2,550)(h).alt);
  }
});

test('aerosol presets redden the direct disc reversibly without moving its limbs',()=>{
  const table=traceSpectrum(nodes,2,ms,city,0);
  const sun=sunPosition(ms-165000,city);
  const green=extent(table,sun,550);
  const red=extent(table,sun,650);
  const blue=extent(table,sun,450);
  applyAerosol(table,ms,city,.035);
  const hazy=extent(table,sun,550);
  assert.equal(hazy.low,green.low);
  assert.equal(hazy.high,green.high);
  assert.ok(hazy.transmission<green.transmission);
  assert.ok(extent(table,sun,450).transmission/blue.transmission <
    extent(table,sun,650).transmission/red.transmission);
  applyAerosol(table,ms,city,0);
  assert.deepEqual(extent(table,sun,550),green);
});
