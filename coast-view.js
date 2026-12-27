import {arcsec,horizon,heights,detachedImage,standardCoast,marineLayers,traceCoast} from './coast-rays.mjs';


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
const ship=target(400,heights.boat,(rect,path)=>{
  const dark='#243945',iron='#354a55',light='#74858a';
  path([[11,0],[4,7],[0,17],[309,17],[363,19],[375,23],[400,24],[391,14],[383,3],[389,2],[388,0]],dark);
  rect(12,0,371,2,'#513f3c');
  for(let x=13;x<363;x+=4)rect(x,15,.85,.5,light);
  const stacks=[5,7,7,7,0,8,8,7,7,8,8,8,7,7,8,8,0,0,7,7,7,6,6,5,4,3];
  for(const [i,count] of stacks.entries()){
    for(let j=0;j<count;j++){
      const x=9+i*13.7,y=17+j*2.85+(i>21?2:0);
      rect(x,y,13.4,2.8,['#414e56','#344953','#4e5051','#304450','#4a5560'][(i*17+j*7+i*j)%5]);
      rect(x,y+2.55,13.3,.25,light);
      for(let k=1;k<13;k++)rect(x+k,y,.18,2.5,dark);
    }
  }
  // Aft funnel, bridge wings, navigation mast and rigging.
  rect(64,17,12,26,iron);rect(62,40,15,4,dark);
  for(let x=64;x<77;x+=3)rect(x,44,1.7,3,dark);
  rect(229,17,24,32,light);
  for(let y=24;y<50;y+=3.5){
    rect(227,y,28,.75,iron);
    for(let x=231;x<251;x+=3)rect(x,y+1,1.5,1,iron);
  }
  path([[226,48],[258,48],[261,54],[224,54]],dark);
  rect(223,54,39,1.25,iron);
  for(let x=226;x<259;x+=2.6)rect(x,51,1.8,2,light);
  for(const [x,y] of [[242,72],[230,62],[253,61],[380,39]]){
    rect(x,x>360?21:55,1,y-(x>360?21:55),dark);
    rect(x-4,y-4,9,.7,iron);
  }
  path([[232,55],[242,68],[251,55]],dark,.5);
  path([[366,20],[380,36],[392,24]],dark,.45);
  for(const x of [105,174]){
    rect(x,36,2,9,iron);
    path([[x,44],[x+38,39],[x,41]],iron);
    path([[x,41],[x,49],[x+37,39]],dark,.45);
  }
});
const skyline=target(1120,heights.city,(rect,path)=>{
  let seed=856;
  const rand=()=>((seed=seed*16807%2147483647)/2147483647);
  for(let i=0;i<3;i++){
    const shade=['#92a4ae','#778d9a','#607987'][i];
    for(let x=0;x<1120;x+=10+rand()*23){
      const h=18+rand()**1.6*(95-i*23),w=11+rand()*26;
      rect(x,0,w,h,shade);rect(x+3,h,w*.45,rand()*6,shade);
      if(rand()>.7)rect(x+w*.7,h,1,10,shade);
    }
  }
  for(const [x,w,h] of [[52,25,99],[133,36,128],[191,40,147],[260,28,119],[378,35,135],[478,41,103],[575,38,132],[718,35,120],[773,38,152],[842,40,126],[1020,27,97]]){
    rect(x,0,w,h,'#506b7b');rect(x+w*.68,0,w*.32,h,'#415d70');
    for(let j=7;j<h-2;j+=4)rect(x+1,j,w-2,.9,'#708994');
    for(let j=4;j<w;j+=6)rect(x+j,0,1,h,'#476472');
    rect(x+4,h,w-10,4,'#536e7a');rect(x+8,h+4,2,9,'#435e6c');
  }
  path([[295,0],[303,146],[314,162],[331,139],[335,0]],'#455f70');
  path([[303,146],[314,162],[317,0],[295,0]],'#64808e');
  rect(313,156,1,24,'#476473');
  path([[643,0],[648,119],[663,157],[677,134],[687,0]],'#516b79');
  for(let x=649;x<674;x+=4)rect(x,0,1,119,'#69818d');
  for(const x of [27,887,947,1045]){
    const ink='#385463';
    path([[x-13,0],[x,49],[x+17,0]],ink,3);
    path([[x-34,34],[x+54,34],[x+54,37],[x-34,37]],ink);
    path([[x-33,37],[x,63],[x+50,37]],ink,1.2);
    rect(x-1,32,2,31,ink);rect(x+29,12,1,23,ink);
    rect(x+25,10,10,3,ink);
  }
  for(let x=0;x<1120;x+=12)rect(x,0,16,6+rand()*14,'#435f6e');
});

let example=false;
const exampleLayers=[{top:145,gradient:-3e-8},{top:195,gradient:-4e-7},
  {top:225,gradient:-8e-7},{top:2000,gradient:-3e-8}];
function render(){
  if(!profile || !canvas.clientWidth) return;
  const eye=+get('coastEye').value;
  const boat=+get('shipRange').value*1000;
  const limit=horizon(eye)+horizon(skyline.height);
  const range=get('cityRange');
  range.min=Math.max(boat/1000+5,Math.ceil(limit/1000)+1);
  const city=1000*Number(range.value);
  const vacuum=get('coastVacuum').checked;
  const layers=vacuum?[{top:2000,gradient:0}]:example?exampleLayers:marineLayers(profile);
  get('coastClock').textContent=example?'模拟示例':String(profile.h).padStart(2,'0')+':00';
  get('shipKm').textContent=boat/1000+' km';
  get('cityKm').textContent=(city/1000).toFixed(1)+' km';
  const W=canvas.width=Math.min(2048,Math.round(canvas.clientWidth*2));
  const H=canvas.height=Math.round(canvas.clientHeight*W/canvas.clientWidth);
  const ctx=canvas.getContext('2d');
  get('coastLimit').textContent='';
  if(!layers){
    get('coastRead').textContent='近海气压或气温剖面不完整，无法追迹。';
    return;
  }
  const lift=detachedImage(layers,{eye,boat,extra:city-limit});
  // Fixed angular sampling keeps reported heights independent of screen size.
  const targets={boat:{},city:{}};
  let limb=-.011,top=-.011,water=true;
  for(let i=-2160;i<=2160;i+=2){
    const a=i*arcsec;
    const r=traceCoast(layers,eye,a,boat,city,lift?25:50);
    if(r.sea==null)water=false;
    if(water)limb=a;
    for(const key of ['boat','city']){
      const t=targets[key],z=r[key];
      if(z==null || z>=heights[key]){t.prev=null;continue;}
      top=a;
      t.low=Math.min(t.low??Infinity,z);
      if(t.prev!=null && z<t.prev)t.inverted=true;
      t.prev=z;
    }
  }
  const span=Math.max(.0003,top-limb);
  const scale=Math.min(W*1.32*city/skyline.width,H*.76/span);
  const center=limb+Math.max(span*.5,H*.1/scale);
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
    const ray=traceCoast(layers,eye,a,boat,city,lift?25:50);
    lines.push(ray);
    if(ray.sea!=null){
      ctx.fillStyle=sea;ctx.fillRect(0,y,W,1);
      const near=Math.min(1,5500/ray.sea);
      ctx.fillStyle=rand()>.46?'#ffffff17':'#0b2a4124';
      for(let j=0;j<24;j++) ctx.fillRect(rand()*W,y,(2+rand()*52)*near,1+near);
    }
  }
  function project(obj,key,left,width){
    const {low,inverted}=targets[key];
    for(let y=0;y<H;y++){
      const z=lines[y][key];
      if(z==null || z<0 || z>=obj.height) continue;
      const sy=Math.min(obj.img.height-1,Math.floor((obj.height-z)*obj.unit));
      ctx.drawImage(obj.img,0,sy,obj.img.width,1,left,y,width,1);
    }
    return low==null?'不可见':(low<1?'水线可见':'最低可见约 '+Math.round(low)+' m')+(inverted?' · 有倒像':'');
  }
  // Paint far to near. Transparent pixels between masts preserve the skyline.
  const distant=project(skyline,'city',(W-cityWidth)/2,cityWidth);
  const vessel=project(ship,'boat',W*.47-shipWidth/2,shipWidth);
  const status=lift?(lift.target==='boat'?'货船':'远城')+'脱离海面 · 间隙 '+lift.gap+'″':'未检出脱海';
  get('coastRead').textContent=(vacuum?'无折射对照':example?'强逆温示例（非预报）':synthetic?'演示剖面':'近海折射')+'　'+status+
    '　｜　前景货船'+vessel+'　·　后方城市'+distant;
  get('coastLimit').textContent='180 m 楼顶的无折射可见极限 '+(limit/1000).toFixed(1)+' km · 城市在船后 '+(city-boat)/1000+' km';
}
function resetView(useExample){
  example=useExample;
  get('coastExample').setAttribute('aria-pressed',String(example));
  get('coastExample').textContent=example?'退出示例':'查看脱海示例';
  get('coastEye').value=standardCoast.eye;
  get('shipRange').value=example?75:standardCoast.boat/1000;
  get('cityRange').min=60;
  get('cityRange').value=example?80:60;
  get('coastVacuum').checked=false;
  schedule();
}
get('coastReset').onclick=()=>resetView(false);
get('coastExample').onclick=()=>resetView(!example);
function schedule(){cancelAnimationFrame(frame);frame=requestAnimationFrame(render);}
export function showCoast(sample,demo){
  if(example)resetView(false);
  synthetic=demo;
  profile=demo?{...sample,pressures:sample.points.map(p=>1013.25*(1-p.z/44330)**5.255)}:sample;
  get('coastHour').value=sample.h;
  schedule();
}
for(const id of ['coastEye','shipRange','cityRange','coastVacuum']) get(id).oninput=schedule;
new ResizeObserver(schedule).observe(canvas);
