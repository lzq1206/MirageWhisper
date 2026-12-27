import {atmosphere,sunPosition} from './solar-rays.mjs';

import {sampleSky,findContact,framing,raysAt,chord} from './solar-scope.mjs';

// Apply the same linear-light exposure and sRGB transfer to every channel.
const encode=Uint8ClampedArray.from({length:4097},(_,i)=>{
  const x=i/4096;
  return 255*(x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055);
});
const decode=Float64Array.from({length:256},(_,i)=>{
  const x=i/255;
  return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
});
const get=id=>document.getElementById(id);
const canvas=get('solarDisc'), slider=get('solarSeconds'), play=get('solarPlay');
const D=Math.PI/180;
let scene, frame, field, frameData;
const clock=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour12:false,hour:'2-digit',minute:'2-digit',second:'2-digit'});

export function stopSolar(){
  cancelAnimationFrame(frame);
  frame=null;
  play.textContent='播放 ×20';
  get('slow').textContent='慢放 ×0.25';
}

export function showSolar(day,mode,city,demo,report){
  stopSolar();
  scene=null;
  if(mode==='daytime') return;
  const event=day[mode];
  const sample=event.sample;
  const ms=Date.parse(day.day+'T'+event.time+':00+08:00');
  // For demo data only, derive standard pressures at the synthetic levels.
  const data=demo?{...sample,pressures:sample.points.map(p=>1013.25*(1-p.z/44330)**5.255)}:sample;
  scene={ms,data,city,report,layer:event.layer,rising:mode==='sunrise',demo};
  canvas.hidden=false;
  get('vacuum').checked=false;
  rebuild();
}

function rebuild(changed=false){
  if(!scene || !canvas.clientWidth) return;
  const {data,layer,demo}=scene;
  const eye=Number(get('eyeHeight').value);
  const nodes=atmosphere(data,eye);
  get('sunControls').hidden=canvas.hidden=!nodes;
  get('sunReadout').hidden=!nodes;
  if(!nodes){
    get('airData').textContent='气压或温度剖面不完整，无法模拟日面。';
    scene.report(undefined,eye,changed);
    field=null;
    get('scopeInfo').textContent='';
    get('sunTime').textContent='';
    return;
  }
  const density=z=>nodes.find(a=>a.z===z).rho.toFixed(4);
  get('airData').textContent=(demo?'模拟气压 · ':'')+String(data.h).padStart(2,'0')+':00 剖面 · '+
    (layer?`逆温层底 → 层顶密度　${density(layer.baseM)} → ${density(layer.topM)} kg/m³`:
    `2 m 空气密度　${density(2)} kg/m³`)+
    (data.humidity?.every(Number.isFinite)?'':' · 缺湿度层按干空气估算');
  stopSolar();
  field=sampleSky(nodes,eye);
  scene.peak=findContact(field,scene.ms,scene.city);
  scene.report(scene.peak,eye,changed);
  get('peak').disabled=get('slow').disabled=!scene.peak;
  get('contactInfo').textContent=scene.peak?
    '模拟绿光峰值　'+stamp(scene.peak.seconds)+(scene.peak.detached?' · 分离绿像':' · 色散残弧'):
    '此剖面未分辨出独立绿光，显示日面全景';
  seek(scene.peak?.seconds??wholeTime());
}

function stamp(seconds){
  return clock.format(scene.ms+Math.round(seconds*1000))+'.'+((Math.round(seconds*10)%10+10)%10);
}

function wholeTime(){
  return Math.max(-300,Math.min(300,(scene.peak?.seconds??0)+(scene.rising?1:-1)*260));
}

function seek(seconds){
  stopSolar();
  slider.value=seconds;
  paint();
}

function drawImage(image,sun,scale,zero){
  const {width:W,height:H,data:pixels}=image;
  const {alt,radius}=sun;
  for(let y=0;y<H;y++){
    const h=(zero-y-.5)/scale;
    const rays=raysAt(field,h);
    // Low exposure keeps the attenuated limb distinct from the sky.
    const haze=Math.exp(-Math.max(0,h)*1.8);
    const r=rays[1]?22+56*haze:6,g=rays[1]?29+11*haze:18,b=rays[1]?43-16*haze:25;
    for(let p=y*W*4;p<(y+1)*W*4;p+=4){
      pixels[p]=r; pixels[p+1]=g; pixels[p+2]=b; pixels[p+3]=255;
    }
    rays.forEach((ray,i)=>{
      const half=chord(ray,sun)*scale;
      if(!half) return;
      const v=(ray.alt-alt)/radius;
      const start=Math.max(0,Math.floor(W/2-half)),end=Math.min(W,Math.ceil(W/2+half));
      const flux=ray.flux*65;
      for(let x=start;x<end;x++){
        const dx=Math.abs(x+.5-W/2);
        const mu=Math.sqrt(Math.max(0,(1-v*v)*(1-(dx/half)**2)));
        const brightness=flux*(.4+.6*mu)*Math.min(1,Math.max(0,half+.5-dx));
        const p=4*(y*W+x)+i;
        pixels[p]=encode[Math.round(4096*(decode[pixels[p]]+brightness)/(1+brightness))];
      }
    });
  }
}

function paint(){
  if(!scene || !field || !canvas.clientWidth) return;
  const W=Math.min(1200,canvas.clientWidth*2), H=W;
  const ctx=canvas.getContext('2d');
  if(!frameData || canvas.width!==W){
    canvas.width=canvas.height=W;
    frameData=ctx.createImageData(W,H);
  }
  const sun=sunPosition(scene.ms+1000*Number(slider.value),scene.city);
  const {alt,radius}=sun;
  const compare=get('vacuum').checked;
  let {center,fov,span}=framing(field,sun,compare);
  // Hold the telescope at contact instead of snapping back to a wide view.
  if(!span && !compare && scene.peak){
    const contact=sunPosition(scene.ms+scene.peak.seconds*1000,scene.city);
    ({center,fov}=framing(field,contact,false));
  }
  const scale=W/fov,zero=H/2+center*scale;
  drawImage(frameData,sun,scale,zero);
  ctx.putImageData(frameData,0,0);
  const peak=scene.peak;
  if(!compare && peak?.detached && +slider.value===peak.seconds){
    // Reproject the central section at equal angular scales, without
    // stretching the original pixels or assigning artificial colours.
    const w=Math.round(W*.54),h=Math.round(H*.19);
    const detail=ctx.createImageData(w,h);
    const zoom=h*3600/Math.max(9,peak.gap*3.5);
    drawImage(detail,sun,zoom,h/2+(peak.upper+peak.lower)*zoom/2);
    const left=Math.round((W-w)/2),y=Math.round(H*.12);
    ctx.putImageData(detail,left,y);
    ctx.strokeStyle='#ffffff99';
    ctx.lineWidth=2;
    ctx.strokeRect(left,y,w,h);
    ctx.font='24px sans-serif';
    ctx.fillStyle='white';
    ctx.textAlign='center';
    ctx.fillText('中心局部 ×'+(zoom/scale).toFixed(1)+' · 间隔约 '+peak.gap.toFixed(1)+'″',W/2,y-16);
    ctx.textAlign='start';
  }
  if(compare){
    ctx.strokeStyle='#ffffffcc';
    ctx.lineWidth=1.4;
    ctx.setLineDash([5,5]);
    ctx.beginPath();
    ctx.arc(W/2,zero-alt*scale,radius*scale,0,2*Math.PI);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  const minutes=fov<.16?1:fov<.5?3:10;
  const base=H-36, end=base-scale*minutes/60;
  ctx.strokeStyle='#ffffffbb';
  ctx.lineWidth=2;
  ctx.beginPath();
  ctx.moveTo(26,base);ctx.lineTo(38,base);
  ctx.moveTo(32,base);ctx.lineTo(32,end);
  ctx.moveTo(26,end);ctx.lineTo(38,end);
  ctx.stroke();
  ctx.font='24px monospace';
  ctx.fillStyle='white';
  ctx.fillText(minutes+'′',46,(base+end)/2+8);
  get('sunTime').textContent=stamp(+slider.value);
  get('scopeInfo').textContent='视场 '+(fov*60).toFixed(2)+'′ · 自动跟踪　'+
    (scene.peak && +slider.value===scene.peak.seconds?'绿光定格':'');
  get('sunReadout').textContent='几何高度 '+alt.toFixed(3)+'°　'+
    (span?'可见高度 '+(span*60).toFixed(2)+'′（550 nm）':'550 nm 日面不可见');
}

function animate(button,offset,end,speed){
  if(frame) return stopSolar();
  const start=performance.now();
  button.textContent='暂停';
  function tick(now){
    const next=Math.min(end,offset+(now-start)*speed/1000);
    if(+slider.value!==Math.round(next*10)/10){
      slider.value=next;
      paint();
    }
    if(next>=end) stopSolar();
    else frame=requestAnimationFrame(tick);
  }
  frame=requestAnimationFrame(tick);
}
play.onclick=()=>animate(play,-300,300,20);
get('slow').onclick=()=>{
  const peak=scene.peak.seconds;
  animate(get('slow'),Math.max(-300,peak-3),Math.min(300,peak+3),.25);
};
slider.oninput=()=>seek(+slider.value);
get('sunReset').onclick=()=>seek(0);
get('peak').onclick=()=>{get('vacuum').checked=false;seek(scene.peak.seconds);};
get('whole').onclick=()=>{get('vacuum').checked=false;seek(wholeTime());};
get('eyeHeight').onchange=()=>rebuild(true);
get('vacuum').onchange=paint;
new ResizeObserver(paint).observe(canvas);
