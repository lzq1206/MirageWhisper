import test from 'node:test';
import assert from 'node:assert/strict';
import {sampleSky,findContact,framing,raysAt,chord} from './solar-scope.mjs';
import {atmosphere,sunPosition} from './solar-rays.mjs';

const city={lat:31.2,lon:121.47};
const z=[2,102,1200,5000,10000];
const nodes=atmosphere({
  points:z.map(z=>({z,t:15-.0065*z+(z===102?4:0)})),
  pressures:z.map(z=>1013.25*(1-z/44330)**5.255)
},2);
const rows=sampleSky(nodes,2);

for(const [phase,time] of [['rise','06:51'],['set','16:58']]){
  test(phase+' selects a green-only contact and keeps the full Sun in frame',()=>{
    const ms=Date.parse('2026-12-27T'+time+':00+08:00');
    const peak=findContact(rows,ms,city);
    assert.ok(peak && peak.power>0);
    const at=s=>sunPosition(ms+s*1000,city);
    const sun=at(peak.seconds);
    assert.ok(!rows.some(row=>chord(row.rays[0],sun)));
    const {span,fov,center}=framing(rows,sun,false);
    assert.ok(span>0 && fov<.2);
    assert.ok(chord(raysAt(rows,center)[1],sun)>0);
    const full=at(phase==='rise'?300:-300);
    const view=framing(rows,full,false);
    assert.ok(2*full.radius/view.fov>.9 && 2*full.radius<view.fov);
    const compare=framing(rows,sun,true);
    assert.ok(Math.abs(sun.alt-compare.center)+sun.radius<compare.fov/2);
  });
}

test('no separated green cap without differential refraction or near noon',()=>{
  const ms=Date.parse('2026-12-27T16:58:00+08:00');
  assert.equal(findContact(rows.map(({h,rays})=>({h,rays:Array(3).fill(rays[1])})),ms,city),null);
  assert.equal(findContact(rows,ms-5*3600000,city),null);
});

test('detached upper green image can win while the lower disc still emits red',()=>{
  const ms=Date.parse('2026-12-27T16:58:00+08:00');
  const ray=alt=>({alt,flux:.01});
  const folded=Array.from({length:40},(_,i)=>({
    h:i/8000,
    rays:i<10?[ray(-.9),ray(-.9),null]:
      i<20?[null,null,null]:[ray(-.57),ray(-.58),null]
  }));
  assert.equal(findContact(folded,ms,city)?.detached,true);
  assert.equal(findContact(folded.filter((_,i)=>i<10 || i>=20),ms,city),null);
});
