import test from 'node:test';
import assert from 'node:assert/strict';
import {sampleSky,findContact,framing,raysAt,chord,horizonAltitude} from './solar-scope.mjs';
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

test('Kekedala 100 m sunset has an isolated green arc with no red image below',()=>{
  const heights=[2,128,785,2313,3508,4882,6492.33,8449.32];
  const points=[-11.5,-9.3,-5.8,-5.6,-11.6,-20.1,-33.1,-49].map((t,i)=>({z:heights[i],t}));
  const profile={points,pressures:[939.7545610241398,925,850,700,600,500,400,300],
    humidity:[73,73,27,6,11,44,72,100],elevation:741};
  const sky=sampleSky(atmosphere(profile,100),100);
  const ms=Date.parse('2026-12-27T19:06:00+08:00');
  const location={lat:43.6832,lon:80.63579};
  const peak=findContact(sky,ms,location);
  assert.equal(peak.detached,false);
  const sun=sunPosition(ms+peak.seconds*1000,location);
  assert.ok(sky.some(r=>chord(r.rays[1],sun)>0));
  assert.ok(!sky.some(r=>chord(r.rays[0],sun)>0));
});

test('a trapped band inside the sky is not a second ground horizon',()=>{
  const blocked=[null,null,null],open=[{alt:0},null,null];
  const field=[blocked,open,blocked,open].map((rays,i)=>({h:(i-2)/100,rays}));
  assert.equal(horizonAltitude(field),-.01);
  const view=framing(field,{alt:0,radius:.27},false);
  assert.equal(view.visible,true);
  assert.equal(view.span,0);
});

test('Danzhou 100 m resolves the last tangent red rays, then fades completely',()=>{
  const z=[2,12,679,1389,3020,4304,5775,7506.62,9623.74];
  const points=[19.9,20.4,15.1,9.1,14.6,7.2,-2.3,-13.7,-29.5].map((t,i)=>({z:z[i],t}));
  const sky=sampleSky(atmosphere({points,pressures:[1001.266518906206,1000,925,850,700,600,500,400,300],
    humidity:[59,55,66,86,18,14,9,12,24],elevation:144},100),100);
  const ms=Date.parse('2026-12-28T18:12:00+08:00');
  const location={lat:19.521,lon:109.581};
  const sun=t=>sunPosition(ms+1000*t,location);
  const peak=findContact(sky,ms,location);
  assert.equal(peak.seconds,114.2);
  assert.equal(peak.detached,false);
  assert.ok(sky.some(r=>chord(r.rays[0],sun(114))>0));
  assert.ok(!sky.some(r=>chord(r.rays[0],sun(114.2))>0));
  for(const t of [120,180,300]){
    const position=sun(t);
    assert.ok(!sky.some(r=>r.rays.some(ray=>chord(ray,position)>0)));
  }
});
