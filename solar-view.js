import {atmosphere,rayTable,sunPosition} from './solar-rays.mjs';

const get=id=>document.getElementById(id);
const canvas=get('solarDisc'), slider=get('solarSeconds'), play=get('solarPlay');
const colors=[650,550,450];
const D=Math.PI/180;
let scene, frame, field, sky, frameData, geometry;
const clock=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour12:false,hour:'2-digit',minute:'2-digit',second:'2-digit'});

export function stopSolar(){
  cancelAnimationFrame(frame);
  frame=null;
  play.textContent='播放 ×20';
}

export function showSolar(day,mode,city,demo){
  stopSolar();
  scene=null;
  if(mode==='daytime') return;
  const event=day[mode];
  const sample=event.sample;
  const ms=Date.parse(day.day+'T'+event.time+':00+08:00');
  // For demo data only, derive standard pressures at the synthetic levels.
  const data=demo?{...sample,pressures:sample.points.map(p=>1013.25*(1-p.z/44330)**5.255)}:sample;
  scene={ms,data,city,layer:event.layer,rising:mode==='sunrise',demo};
  canvas.hidden=false;
  slider.value=scene.rising?90:-90;
  rebuild();
}

function rebuild(){
  if(!scene || !canvas.clientWidth) return;
  const {data,layer,demo}=scene;
  const eye=Number(get('eyeHeight').value);
  const nodes=atmosphere(data,eye);
  get('sunControls').hidden=canvas.hidden=!nodes;
  get('sunReadout').hidden=!nodes;
  if(!nodes){
    get('airData').textContent='气压或温度剖面不完整，无法模拟日面。';
    field=null;
    get('sunTime').textContent='';
    return;
  }
  const density=z=>nodes.find(a=>a.z===z).rho.toFixed(4);
  get('airData').textContent=(demo?'模拟气压 · ':'')+String(data.h).padStart(2,'0')+':00 剖面 · '+
    (layer?`逆温层底 → 层顶密度　${density(layer.baseM)} → ${density(layer.topM)} kg/m³`:
    `2 m 空气密度　${density(2)} kg/m³`)+
    (data.humidity?.every(Number.isFinite)?'':' · 缺湿度层按干空气估算');
  const ratio=2;
  const W=canvas.width=Math.round(canvas.clientWidth*ratio);
  const H=canvas.height=Math.round(canvas.clientHeight*ratio);
  const compare=get('vacuum').checked;
  const scale=H/(compare?2.7:1.95), zero=H*(compare ? .55 : .76);
  geometry={W,H,scale,zero};
  const rays=colors.map(nm=>rayTable(nodes,eye,nm));
  const ctx=canvas.getContext('2d');
  const gradient=ctx.createLinearGradient(0,0,0,H);
  gradient.addColorStop(0,'#17324a');
  gradient.addColorStop(.48,'#844d50');
  gradient.addColorStop(.78,'#cd6842');
  gradient.addColorStop(1,'#e57b47');
  ctx.fillStyle=gradient;
  ctx.fillRect(0,0,W,H);
  const rows=[];
  for(let y=0;y<H;y++){
    const alt=(zero-y-.5)/scale;
    const channels=rays.map((trace,i)=>{
      const result=trace(alt);
      if(!result) return null;
      // Rayleigh extinction (Hansen–Travis optical depth approximation, scaled by slant mass).
      const w=colors[i]/1000;
      const tau=.008569*w**-4*(1+.0113*w**-2+.00013*w**-4);
      return {alt:result.alt,transmission:Math.exp(-tau*result.column/10332)};
    });
    if(!channels[1]){
      ctx.fillStyle='#102939';
      ctx.fillRect(0,y,W,1);
    }
    rows.push(channels);
  }
  field=rows;
  sky=ctx.getImageData(0,0,W,H);
  frameData=ctx.createImageData(W,H);
  paint();
}

function paint(){
  if(!scene || !field) return;
  const {W,H,scale,zero}=geometry;
  const time=scene.ms+1000*Number(slider.value);
  const {alt,radius}=sunPosition(time,scene.city);
  const ctx=canvas.getContext('2d');
  // Equal angular scales. For each apparent scanline, the inverse ray
  // gives the true altitude; intersect its small circle with the solar cap.
  frameData.data.set(sky.data);
  const pixels=frameData.data;
  let top=H,bottom=-1;
  for(let y=0;y<H;y++){
    field[y].forEach((ray,i)=>{
      if(!ray) return;
      const v=(ray.alt-alt)/radius;
      if(Math.abs(v)>=1) return;
      if(i===1){top=Math.min(top,y);bottom=y;}
      const half=Math.acos(Math.min(1,(Math.cos(radius*D)-Math.sin(alt*D)*Math.sin(ray.alt*D))/
        (Math.cos(alt*D)*Math.cos(ray.alt*D))))*scale/D;
      const start=Math.max(0,Math.floor(W/2-half)),end=Math.min(W,Math.ceil(W/2+half));
      const flux=ray.transmission*55;
      for(let x=start;x<end;x++){
        const dx=Math.abs(x+.5-W/2);
        const mu=Math.sqrt(Math.max(0,(1-v*v)*(1-(dx/half)**2)));
        const brightness=flux*(.4+.6*mu)*Math.min(1,Math.max(0,half+.5-dx));
        const p=4*(y*W+x)+i;
        pixels[p]=255-(255-pixels[p])/(1+brightness);
      }
    });
  }
  ctx.putImageData(frameData,0,0);
  if(get('vacuum').checked){
    ctx.strokeStyle='#ffffffcc';
    ctx.lineWidth=1.4;
    ctx.setLineDash([5,5]);
    ctx.beginPath();
    ctx.arc(W/2,zero-alt*scale,radius*scale,0,2*Math.PI);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // Angular ruler, ten arcminutes in the same projection as the Sun.
  const base=H-36, end=base-scale/6;
  ctx.strokeStyle='#ffffffbb';
  ctx.lineWidth=2;
  ctx.beginPath();
  ctx.moveTo(26,base);ctx.lineTo(38,base);
  ctx.moveTo(32,base);ctx.lineTo(32,end);
  ctx.moveTo(26,end);ctx.lineTo(38,end);
  ctx.stroke();
  ctx.font='24px monospace';
  ctx.fillStyle='white';
  ctx.fillText('10′',46,(base+end)/2+8);
  get('sunTime').textContent=clock.format(time);
  get('sunReadout').textContent='太阳中心几何高度 '+alt.toFixed(3)+'°　'+
    (bottom<0?'日面不可见':'可见垂直跨度 '+((bottom-top+1)*60/scale).toFixed(1)+'′（550 nm）');
}

play.onclick=()=>{
  if(frame) return stopSolar();
  if(+slider.value>=300) slider.value=-300;
  const start=performance.now(), offset=+slider.value;
  play.textContent='暂停';
  function tick(now){
    slider.value=Math.min(300,offset+(now-start)/50);
    paint();
    if(+slider.value>=300) stopSolar();
    else frame=requestAnimationFrame(tick);
  }
  frame=requestAnimationFrame(tick);
};
slider.oninput=()=>{stopSolar();paint();};
get('sunReset').onclick=()=>{stopSolar();slider.value=0;paint();};
get('eyeHeight').onchange=rebuild;
get('vacuum').onchange=rebuild;
new ResizeObserver(()=>{if(scene && !canvas.hidden) rebuild();}).observe(canvas);
