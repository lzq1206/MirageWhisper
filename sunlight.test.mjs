import test from 'node:test';
import assert from 'node:assert/strict';
import {diffuseLight,skyLight,shoulder} from './sunlight.mjs';

test('glare needs incoming light and spreads symmetrically',()=>{
  const grid=new Float32Array(41*41);
  diffuseLight(grid,41,.6);
  assert.ok(grid.every(x=>x===0));
  const center=20*41+20;
  grid[center]=1;
  diffuseLight(grid,41,.6);
  assert.ok(grid[center]>grid[center+1] && grid[center+1]>0);
  assert.equal(grid[center+1],grid[center-1]);
  assert.ok(Math.abs(grid.reduce((a,b)=>a+b)-1)<.01);
});

test('exposure preserves bright limb contrast and the sky darkens after sunset',()=>{
  assert.ok(shoulder(10)<shoulder(20) && shoulder(20)<1);
  assert.equal(shoulder(0),0);
  assert.ok(skyLight(0,-.05,-1)[0]<skyLight(0,-.05,0)[0]);
});
