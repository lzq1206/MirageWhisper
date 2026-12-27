import test from 'node:test';
import assert from 'node:assert/strict';
import {flashStrength,markerColor,mapFlash} from './map-flash.mjs';
import {findContact} from './solar-scope.mjs';

test('ordinary rim and lone arc cannot colour an inversion green',()=>{
  for(const peak of [null,{power:1,detached:false},{detached:true,power:1,gap:1.9}]){
    assert.equal(flashStrength(peak),0);
    assert.equal(markerColor(100,flashStrength(peak)),'rgb(168,17,25)');
  }
  assert.equal(markerColor(0,0),'rgb(255,225,72)');
  assert.equal(markerColor(null,100),'#94a3b8');
  assert.equal(mapFlash({sunset:{sample:{points:[]}}},'sunset',{}),null);
});

test('a separated upper image wins even over a brighter lone arc',()=>{
  const ray=(alt,flux=.02)=>({alt,flux});
  const rows=Array.from({length:48},(_,i)=>({
    h:i/8000,
    rays:i<16?[ray(-.91),ray(-.93,1),null]:
      i<32?[null,null,null]:[ray(-.57),ray(-.58),null]
  }));
  const at=Date.parse('2026-12-27T16:58:00+08:00');
  const peak=findContact(rows,at,{lat:31.2,lon:121.47});
  assert.ok(peak.detached && peak.gap>=2);
  const weak=flashStrength(peak),strong=flashStrength({...peak,power:peak.power*10});
  assert.ok(weak>0 && strong>weak);
  const channels=s=>markerColor(90,s).match(/\d+/g).map(Number);
  const [r,g,b]=channels(weak);
  assert.ok(g>r && g>b && channels(strong)[1]<g);
});

test('EC Jiamusi sunset profile maps a separated image despite a sub-30 m inversion',()=>{
  const z=[2,9,590,1212,2610,3700,4968,6457.51,8319.61];
  const points=[-17.4,-16.7,-20.3,-23.3,-30.7,-33,-39.2,-50,-55.5].map((t,i)=>({z:z[i],t}));
  const sample={points,pressures:[1000.8325781268686,1000,925,850,700,600,500,400,300],
    humidity:[77,91,92,96,100,100,100,90,44],elevation:82};
  const day={day:'2026-12-27',sunset:{time:'15:36',sample}};
  assert.equal(mapFlash(day,'sunset',{lat:46.8,lon:130.318}),65);
});
