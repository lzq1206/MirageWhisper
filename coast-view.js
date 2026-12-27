import {horizon,marineLayers,traceCoast} from './coast-rays.mjs';
import {earth} from './solar-rays.mjs';

const get=id=>document.getElementById(id);
const canvas=get('coastScope');

let profile,synthetic,frame;

// Orthographic target silhouettes in metres, local origin at the waterline.
function target(width,height,paint){
  const img=document.createElement('canvas');
  const unit=width>500?2:6;
  img.width=width*unit;
  img.height=height*unit;
  const c=img.getContext('2d');
  c.translate(0,img.height);
  c.scale(unit,-unit);
  const rect=(x,y,w,h,color)=>{c.fillStyle=color;c.fillRect(x,y,w,h);};
  const path=(pts,color,stroke=0)=>{
    c.beginPath();
    for(const [x,y] of pts)c.lineTo(x,y);
    if(stroke){c.strokeStyle=color;c.lineWidth=stroke;c.stroke();}
    else{c.fillStyle=color;c.fill();}
  };
  paint(rect,path);
  return {img,width,height,unit};
}
const ship=target(180,38,(rect,path)=>{
  const dark='#172f3c',rail='#394952';
  path([[5,0],[0,11],[119,11],[152,13],[180,16],[167,0]],dark);
  rect(5,0,162,3,'#893f31');
  for(let j=0;j<4;j++)for(let i=0;i<9;i++){
    if(j===3 && (i===2||i===7||i===8)) continue;
    rect(41+i*12.3,11+2.65*j,12,2.56,['#93513b','#425767','#ab763f','#832f25','#2f5760'][(i*7+j*3)%5]);
  }
  rect(9,11,23,15,'#d5cebb');
  rect(8,25,27,3,rail);
  rect(12,18,18,1,rail);
  for(let i=0;i<8;i++)rect(10+i*3,25.7,1.9,1.5,dark);
  rect(15,28,1,10,dark);rect(11,34,9,.7,rail);
  rect(6,13,5,10,dark);rect(6,20,5,1.6,'#be562d');
  rect(165,14,.7,11,rail);
  path([[152,13],[165,24],[174,15]],rail,.28);
  rect(161,20,8,.5,rail);
});
const skyline=target(1080,120,(rect,path)=>{
  let seed=856;
  const random=()=>((seed=seed*16807%2147483647)/2147483647);
  for(let x=0;x<1080;x+=12+random()*11){
    const h=14+random()**2*60;
    rect(x,0,12+random()*18,h,'#82959c');
  }
  for(const [x,w,h] of [[96,31,77],[235,37,98],[286,21,75],[446,45,110],[505,25,81],[706,27,95],[760,38,84],[902,23,69]]){
    rect(x,0,w,h,'#536e7b');
    rect(x+w*.7,0,w*.3,h,'#405c69');
    rect(x+w*.16,h,w*.65,4,'#526d79');
    rect(x+w*.42,h,2,10,'#405c69');
  }
  path([[587,0],[600,93],[612,111],[625,0]],'#415e6f');
  for(let x=0;x<1080;x+=18+random()*9){
    const h=10+random()*35;
    rect(x,0,22,h,'#496574');rect(x+6,h,8,3,'#3f5664');
  }
  rect(0,0,1080,6,'#344f60');
});

function render(){
  if(!profile || !canvas.clientWidth) return;
  const eye=+get('coastEye').value;
  const boat=+get('shipRange').value*1000;
  const limit=horizon(eye)+horizon(skyline.height);
  const city=limit+1000*Number(get('shoreExtra').value);
  const vacuum=get('coastVacuum').checked;
  const layers=vacuum?[{top:2000,gradient:0}]:marineLayers(profile);
  get('coastClock').textContent=String(profile.h).padStart(2,'0')+':00';
  get('shipKm').textContent=boat/1000+' km';
  get('cityKm').textContent=(city/1000).toFixed(1)+' km';
  const W=canvas.width=Math.min(2048,Math.round(canvas.clientWidth*2));
  const H=canvas.height=Math.round(canvas.clientHeight*2);
  const ctx=canvas.getContext('2d');
  if(!layers){
    get('coastRead').textContent='近海气压或气温剖面不完整，无法追迹。';
    return;
  }
  const focus=get('coastFocus').value;
  const width=focus==='city'?380/city:focus==='boat'?ship.width/boat:ship.width/boat+skyline.width/city;
  const scale=Math.min(W/(width*1.18),H/(focus==='boat'?50/boat:.0001));
  const center=focus==='boat'?(ship.height*.45-eye)/boat-boat/(2*earth):
    -Math.acos(earth/(earth+eye))+(focus==='city' ? .00025 : .00065);
  const shipWidth=ship.width*scale/boat;
  const cityWidth=skyline.width*scale/city;
  const sky=ctx.createLinearGradient(0,0,0,H*.62);
  sky.addColorStop(0,'#6495b2');sky.addColorStop(.68,'#ccdbdf');sky.addColorStop(1,'#f6dfbe');
  ctx.fillStyle=sky;ctx.fillRect(0,0,W,H);
  const sea=ctx.createLinearGradient(0,H*.43,0,H);
  sea.addColorStop(0,'#748f99');sea.addColorStop(.22,'#477686');sea.addColorStop(1,'#173d55');
  const lines=[];
  let seed=412;
  const rand=()=>((seed=seed*16807%2147483647)/2147483647);
  for(let y=0;y<H;y++){
    const a=center+(H/2-y-.5)/scale;
    const ray=traceCoast(layers,eye,a,boat,city);
    lines.push(ray);
    if(ray.sea!=null){
      ctx.fillStyle=sea;ctx.fillRect(0,y,W,1);
      const near=Math.min(1,1800/ray.sea);
      ctx.fillStyle=rand()>.46?'#ffffff17':'#0b2a4124';
      for(let j=0;j<24;j++) ctx.fillRect(rand()*W,y,(2+rand()*52)*near,1+near);
    }
  }
  function project(obj,key,left,width){
    let lowest=Infinity,inverted=0,seen=0;
    for(let y=0;y<H;y++){
      const z=lines[y][key];
      if(z==null || z<0 || z>=obj.height) continue;
      const next=lines[y+1]?.[key];
      if(next!=null && next>z) inverted++;
      lowest=Math.min(z,lowest);
      seen++;
      const sy=Math.min(obj.img.height-1,Math.floor((obj.height-z)*obj.unit));
      ctx.drawImage(obj.img,0,sy,obj.img.width,1,left,y,width,1);
    }
    return !seen?'不可见':(lowest<1?'水线可见':'约 '+lowest.toFixed(1)+' m 以上可见')+(inverted>=2?' · 有倒像':'');
  }
  const distant=focus==='boat'?'': '远城 '+project(skyline,'city',focus==='city'?(W-cityWidth)/2:W*.945-cityWidth,cityWidth);
  const vessel=focus==='city'?'':'货船 '+project(ship,'boat',focus==='boat'?(W-shipWidth)/2:W*.055,shipWidth);
  get('coastRead').textContent=(vacuum?'无折射':synthetic?'演示剖面':'近海折射')+'　'+[vessel,distant].filter(Boolean).join('　·　');
  get('coastLimit').textContent='120 m 楼顶的无折射可见极限 '+(limit/1000).toFixed(1)+' km · 远城在极限外 '+get('shoreExtra').value+' km';
}
function schedule(){cancelAnimationFrame(frame);frame=requestAnimationFrame(render);}
export function showCoast(sample,demo){
  synthetic=demo;
  profile=demo?{...sample,pressures:sample.points.map(p=>1013.25*(1-p.z/44330)**5.255)}:sample;
  get('coastHour').value=sample.h;
  schedule();
}
for(const id of ['coastFocus','coastEye','shipRange','shoreExtra','coastVacuum']) get(id).oninput=schedule;
new ResizeObserver(schedule).observe(canvas);
