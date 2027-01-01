import {diffuseLight,shoulder,skyLight} from './sunlight.mjs';
import {bands,extent,spectralLine,applyAerosol,defaultAOD} from './spectrum.mjs';
import {atmosphere,sunPosition} from './solar-rays.mjs';

import {sampleSky,findContact,framing,raysAt,chord,horizonAltitude} from './solar-scope.mjs';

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
const stops=['peak','bluePeak','violetPeak'].map(get);
let worker;
function cancelTrace(){
  worker?.terminate();
  worker=null;
}
let scene, frame, field, frameData, radiance;
const clock=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour12:false,hour:'2-digit',minute:'2-digit',second:'2-digit'});

export function stopSolar(){
  cancelAnimationFrame(frame);
  frame=null;
  play.textContent='播放 ×20';
  get('slow').textContent='慢放 ×0.25';
}

export function showSolar(day,mode,city,demo,report){
  stopSolar();
  cancelTrace();
  scene=null;
  if(mode==='daytime') return;
  const event=day[mode];
  const sample=event.sample;
  const ms=Date.parse(day.day+'T'+event.time+':00+08:00');
  // For demo data only, derive standard pressures at the synthetic levels.
  const data=demo?{...sample,pressures:sample.points.map(p=>1013.25*(1-p.z/44330)**5.255)}:sample;
  const forecast=demo?{reason:'演示剖面'}:event.aod??{reason:'预报不可用'};
  get('aod').value='auto';
  scene={ms,data,city,report,forecast,eventTime:day.day.slice(5)+' '+event.time,layer:event.layer,rising:mode==='sunrise',demo};
  canvas.hidden=false;
  get('vacuum').checked=false;
  rebuild();
}

function selectedAOD(){
  const {forecast,eventTime,demo}=scene;
  const auto=get('aod').value==='auto';
  const value=auto?(forecast.value??defaultAOD):Number(get('aod').value);
  const read=get('aodRead');
  const source=demo?'演示':forecast.value==null?'CAMS '+forecast.reason:
    'CAMS 全球'+(forecast.interpolated?'插值':'预报');
  const label=auto?(forecast.value==null?' · 清透假设':''):' · 手动对照';
  read.dataset.fallback=String(auto && forecast.value==null);
  read.textContent='AOD₅₅₀ '+value.toFixed(3)+label+' ｜ '+eventTime+' · '+source+
    (!auto && forecast.value!=null?' '+forecast.value.toFixed(3):'');
  return value;
}

function rebuild(changed=false){
  if(!scene || !canvas.clientWidth) return;
  cancelTrace();
  scene.table=null;
  scene.selected=0;
  scene.enhanced=false;
  scene.interacted=false;
  const {data,layer,demo}=scene;
  const aod=selectedAOD();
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
  scene.horizon=horizonAltitude(field);
  scene.peak=findContact(field,scene.ms,scene.city);
  scene.report(scene.peak,eye,changed);

  scene.contacts=[scene.peak,null,null];
  scene.status='三波段预览（未计气溶胶）· 正在追迹 81 个波长';
  syncControls();
  seek(scene.peak?.seconds??wholeTime());
  const failed=()=>{
    cancelTrace();
    scene.status='全光谱不可用 · 三波段预览未计气溶胶';
    syncControls();
    paint();
  };
  try{
    const task=worker=new Worker(new URL('./spectrum-worker.mjs',import.meta.url),{type:'module'});
    task.onerror=()=>{if(task===worker)failed();};
    task.onmessage=({data:table})=>{
      if(task!==worker)return;
      cancelTrace();
      scene.table=table;
      scene.contacts=table.contacts;
      scene.peak=table.contacts[0];
      scene.status='';
      syncControls();
      if(!scene.interacted)seek(scene.peak?.seconds??wholeTime());
      else paint();
    };
    task.postMessage({nodes,eye,aod,ms:scene.ms,city:{lat:scene.city.lat,lon:scene.city.lon}});
  }catch{failed();}
}

function syncControls(){
  stops.forEach((button,i)=>{
    const peak=scene.contacts[i];
    button.disabled=!peak && !scene.table;
    button.setAttribute('aria-pressed',String(scene.selected===i));
    button.querySelector('small').textContent=peak?stamp(peak.seconds):scene.table?'无候选':scene.status.includes('追迹')?'计算中':'—';
  });
  get('aod').disabled=!scene.table;
  get('sunEV').disabled=!scene.table;
  get('lightSettings').hidden=scene.enhanced;
  get('enhance').disabled=!scene.table;
  get('enhance').setAttribute('aria-pressed',String(scene.enhanced));
  get('natural').setAttribute('aria-pressed',String(!scene.enhanced));
  get('slow').disabled=!scene.peak;
}

function describeContact(){
  const p=scene.peak;
  if(scene.status)return scene.status;
  if(!p)return '未检出'+bands[scene.selected].name+'候选';
  if(+slider.value!==p.seconds){
    const delta=+slider.value-p.seconds;
    return bands[scene.selected].name+'定格'+(delta>0?'后 ':'前 ')+Math.abs(delta).toFixed(1)+' 秒';
  }
  return bands[scene.selected].name+'定格 · '+(p.detached?'与长波像相距约 '+p.gap.toFixed(1)+'″':
    p.floating?'光弧离地平线约 '+p.gap.toFixed(1)+'″':'日缘残弧');
}

function stamp(seconds){
  return clock.format(scene.ms+Math.round(seconds*1000))+'.'+((Math.round(seconds*10)%10+10)%10);
}

function wholeTime(){
  return Math.max(-300,Math.min(300,(scene.peak?.seconds??0)+(scene.rising?1:-1)*260));
}

function seek(seconds){
  stopSolar();
  scene.zoom=false;
  slider.value=seconds;
  paint();
}

function naturalImage(image,sun,scale,zero){
  const {width:W,height:H,data:pixels}=image;
  const half=W/2;
  const gain=1050*2**Number(get('sunEV').value);
  const stride=half*3;
  if(!radiance || radiance.length!==H*stride)radiance=new Float32Array(H*stride);
  const n=64,grid=new Float32Array(n*n);
  const floor=Math.floor;
  for(let y=0;y<H;y++){
    const h=(zero-y-.5)/scale;
    const line=radiance.subarray(y*stride,(y+1)*stride);
    const count=spectralLine(scene.table,h,sun,scale,line,null);
    const row=floor((y+.5)*n/H)*n;
    for(let x=0;x<count;x++){
      const k=3*x;
      const light=Math.max(0,.2126*line[k]+.7152*line[k+1]+.0722*line[k+2]);
      const j=floor((x+.5)*n/W);
      grid[row+n/2+j]+=light;
      grid[row+n/2-1-j]+=light;
    }
  }
  diffuseLight(grid,n,W/scale);
  const scatter=.085*gain*(n/W)**2;
  let brightest=0;
  const skyExposure=(gain/1050)**.55;
  for(let y=0;y<H;y++){
    const h=(zero-y-.5)/scale;
    const sky=skyLight(h,scene.horizon,sun.alt);
    const gy=Math.max(0,Math.min(n-1.001,(y+.5)*n/H-.5));
    const row=floor(gy)*n,dy=gy-floor(gy);
    for(let x=0;x<half;x++){
      const gx=Math.min(n-1.001,n/2+(x+.5)*n/W-.5);
      const i=row+floor(gx),dx=gx-floor(gx);
      const halo=h<scene.horizon?0:scatter*(
        (1-dy)*((1-dx)*grid[i]+dx*grid[i+1])+dy*((1-dx)*grid[i+n]+dx*grid[i+n+1]));
      const k=y*stride+x*3;
      const r=Math.max(0,radiance[k])*gain;
      const g=Math.max(0,radiance[k+1])*gain;
      const b=Math.max(0,radiance[k+2])*gain;
      const max=Math.max(r,g,b);
      if(max>brightest)brightest=max;
      const white=.014*max*max/(max+10);
      const p=4*(y*W+half+x),q=p-4*(2*x+1);
      pixels[p]=pixels[q]=encode[Math.round(4096*shoulder(r+white+sky[0]*skyExposure+halo))];
      pixels[p+1]=pixels[q+1]=encode[Math.round(4096*shoulder(g+white+sky[1]*skyExposure+halo*.36))];
      pixels[p+2]=pixels[q+2]=encode[Math.round(4096*shoulder(b+white+sky[2]*skyExposure+halo*.085))];
      pixels[p+3]=pixels[q+3]=255;
    }
  }
  return brightest;
}

function drawImage(image,sun,scale,zero,gain){
  if(scene.table && !scene.enhanced)return naturalImage(image,sun,scale,zero);
  const line=new Float64Array(image.width/2*3);
  const band=scene.enhanced?bands[scene.selected]:null;
  const {width:W,height:H,data:pixels}=image;
  const {alt,radius}=sun;
  for(let y=0;y<H;y++){
    const h=(zero-y-.5)/scale;
    const rays=scene.table?null:raysAt(field,h);
    // Low exposure keeps the attenuated limb distinct from the sky.
    const haze=Math.exp(-Math.max(0,h)*1.8);
    const sky=h>=scene.horizon;
    const r=sky?22+56*haze:6,g=sky?29+11*haze:18,b=sky?43-16*haze:25;
    for(let p=y*W*4;p<(y+1)*W*4;p+=4){
      pixels[p]=r; pixels[p+1]=g; pixels[p+2]=b; pixels[p+3]=255;
    }
    if(scene.table){
      const n=spectralLine(scene.table,h,sun,scale,line,band);
      const bg=[decode[Math.round(r)],decode[Math.round(g)],decode[Math.round(b)]];
      for(let x=0;x<n;x++){
        const p=4*(y*W+W/2+x),q=p-4*(2*x+1);
        const k=x*3;
        const max=Math.max(0,line[k],line[k+1],line[k+2])*gain;
        for(let i=0;i<3;i++){
          const value=(bg[i]+Math.max(0,line[k+i])*gain)/(1+max);
          pixels[p+i]=pixels[q+i]=encode[Math.round(4096*value)];
        }
      }
      continue;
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
  const W=Math.min(frame?480:1200,canvas.clientWidth*2), H=W;
  const ctx=canvas.getContext('2d');
  if(!frameData || canvas.width!==W){
    canvas.width=canvas.height=W;
    frameData=ctx.createImageData(W,H);
  }
  const sun=sunPosition(scene.ms+1000*Number(slider.value),scene.city);
  const {alt,radius}=sun;
  const compare=get('vacuum').checked;
  let {center,fov,span,visible}=framing(field,sun,compare);
  // Hold the telescope at contact instead of snapping back to a wide view.
  if(!visible && !compare && scene.peak){
    const contact=sunPosition(scene.ms+scene.peak.seconds*1000,scene.city);
    ({center,fov}=framing(field,contact,false));
  }
  const peak=scene.peak;
  const band=bands[scene.selected];
  const range=scene.table && extent(scene.table,sun,band.nm);
  // Hold the view on the short-wave arc when the long-wave disc sets.
  const tracking=range || (!visible && scene.table && !scene.enhanced &&
    (extent(scene.table,sun,450) || extent(scene.table,sun,410) || extent(scene.table,sun,380)));
  if(tracking && !compare && (scene.enhanced || !visible)){
    center=(tracking.low+tracking.high)/2;
    fov=Math.max(.012,tracking.high-tracking.low,2*tracking.half)*1.09;
  }
  const zoom=get('limbZoom');
  zoom.hidden=compare || peak?.upper==null || +slider.value!==peak.seconds;
  if(zoom.hidden) scene.zoom=false;
  zoom.textContent=scene.zoom?'恢复完整视场':'放大光弧';
  if(scene.zoom){
    center=peak.lower==null?peak.upper:(peak.upper+peak.lower)/2;
    fov=Math.min(fov,Math.max(30,(peak.gap??0)*4)/3600);
  }
  const scale=W/fov,zero=H/2+center*scale;
  const gain=scene.enhanced && range?4/Math.max(range.transmission,1e-300):65;
  const brightest=drawImage(frameData,sun,scale,zero,gain);
  const transmission=range?(range.transmission*100).toPrecision(3)+'%':'无直射光';
  get('spectralRead').textContent=scene.table?
    (scene.enhanced?'单色伪彩 · 自动增益，非肉眼亮度':'CIE 1931 · 81 波长')+
    '　'+band.nm+' nm '+(range?'透过率 ':'')+transmission:'';
  get('weakSignal').hidden=!(range && brightest<.005);
  ctx.putImageData(frameData,0,0);
  if(compare){
    ctx.strokeStyle='#ffffffcc';
    ctx.lineWidth=1.4;
    ctx.setLineDash([5,5]);
    ctx.beginPath();
    ctx.arc(W/2,zero-alt*scale,radius*scale,0,2*Math.PI);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  get('contactInfo').textContent=describeContact();
  get('sunTime').textContent=stamp(+slider.value);
  get('scopeInfo').textContent='视场 '+(fov*60).toFixed(2)+(scene.zoom?'′ · 中心局部　':'′ · 自动跟踪　')+
    (scene.peak && +slider.value===scene.peak.seconds?band.name+'定格':'');
  if(scene.table)span=range?range.high-range.low:0;
  get('sunReadout').textContent='几何高度 '+alt.toFixed(3)+'°　'+
    (span?'可见高度 '+(span*60).toFixed(2)+'′（'+band.nm+' nm）':band.nm+' nm 日面不可见');
}

function animate(button,offset,end,speed){
  if(frame){stopSolar();paint();return;}
  const start=performance.now();
  button.textContent='暂停';
  function tick(now){
    const next=Math.min(end,offset+(now-start)*speed/1000);
    if(+slider.value!==Math.round(next*10)/10){
      slider.value=next;
      paint();
    }
    if(next>=end){stopSolar();paint();}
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
stops.forEach((button,i)=>button.onclick=()=>{
  scene.selected=i;
  scene.peak=scene.contacts[i];
  get('vacuum').checked=false;
  syncControls();
  if(scene.peak)seek(scene.peak.seconds);else seek(+slider.value);
});
for(const id of ['enhance','natural'])get(id).onclick=()=>{
  scene.enhanced=id==='enhance';
  syncControls();
  paint();
};
for(const event of ['input','click'])get('sunControls').addEventListener(event,()=>{
  if(scene)scene.interacted=true;
},true);
get('limbZoom').onclick=()=>{stopSolar();scene.zoom=!scene.zoom;paint();};
get('whole').onclick=()=>{get('vacuum').checked=false;seek(wholeTime());};
get('eyeHeight').onchange=()=>rebuild(true);
get('vacuum').onchange=paint;
new ResizeObserver(paint).observe(canvas);

get('showWeak').onclick=()=>get('enhance').click();
get('sunEV').oninput=()=>{
  const ev=+get('sunEV').value;
  get('evRead').textContent=(ev>0?'+':'')+ev+' EV';
  paint();
};
get('aod').onchange=()=>{
  stopSolar();
  applyAerosol(scene.table,scene.ms,scene.city,selectedAOD());
  scene.contacts=scene.table.contacts;
  scene.peak=scene.contacts[scene.selected];
  syncControls();
  paint();
};
