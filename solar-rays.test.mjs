import test from 'node:test';
import assert from 'node:assert/strict';
import {sunPosition,earth,air,index,atmosphere,rayTable} from './solar-rays.mjs';

function profile(warming=0){
  const heights=[2,102,1200,5000,10000];
  return atmosphere({
    points:heights.map(z=>({z,t:15-.0065*z+(z===102?warming:0)})),
    pressures:heights.map(z=>1013.25*(1-z/44330)**5.255)
  },2);
}

test('NREL SPA appendix example, geometric topocentric elevation',()=>{
  const sun=sunPosition(Date.parse('2003-10-17T19:30:30Z'),{lat:39.742476,lon:-105.1786});
  assert.ok(Math.abs(sun.alt-39.872046)<.01);
  assert.ok(Math.abs(sun.radius-.2675)<.0001);
});

test('vacuum preserves direction, including a descending ray above the limb',()=>{
  const trace=rayTable(profile().map(a=>({...a,dry:0,wet:0,rho:0})),2,550);
  const dip=Math.acos(earth/(earth+2))*180/Math.PI;
  for(const h of [-dip*.99,0,.1,1,30]){
    assert.ok(Math.abs(trace(h).alt-h)<1e-6);
    assert.equal(trace(h).column,0);
  }
  assert.equal(trace(-dip*1.01),null);
});

test('ideal air density and visible dispersion',()=>{
  const dry=air(15,1013.25);
  assert.ok(Math.abs(dry.rho-1.225)<.001);
  assert.ok(air(15,1013.25,90).rho<dry.rho);
  assert.ok(Math.abs(index(dry,550)-1.00027784)<1e-7);
  const [blue,green,red]=[450,550,650].map(nm=>-rayTable(profile(),2,nm)(0).alt*60);
  assert.ok(blue>green && green>red && green>31 && green<36);
});

test('inversion enhances bending and a sufficiently strong duct blocks the ray',()=>{
  assert.ok(rayTable(profile(4),2,550)(0).alt<rayTable(profile(),2,550)(0).alt);
  assert.equal(rayTable(profile(15),2,550)(0),null);
  assert.ok(rayTable(profile(15),2,550)(1));
  assert.equal(atmosphere({points:[{z:2,t:15},{z:5000,t:-20}]},2),null);
});

test('Jiamusi lower image turns above ground and reverses vertical order',()=>{
  const z=[2,9,590,1212,2610,3700,4968,6457.51,8319.61];
  const points=[-17.4,-16.7,-20.3,-23.3,-30.7,-33,-39.2,-50,-55.5].map((t,i)=>({z:z[i],t}));
  const nodes=atmosphere({points,pressures:[1000.8325781268686,1000,925,850,700,600,500,400,300],
    humidity:[77,91,92,96,100,100,100,90,44],elevation:82},2);
  const ray=rayTable(nodes,2,650);
  const q=nodes.map(n=>n.r*index(n,650));
  const b=q[1]*Math.cos(.008*Math.PI/180);
  const turn=2*(b-q[0])/(q[1]-q[0]);
  assert.ok(turn>1.9 && turn<2);
  assert.ok(ray(-.009).alt>ray(-.008).alt);
  assert.ok(ray(.009).alt>ray(.008).alt);
  assert.equal(ray(-.04),null);
});
