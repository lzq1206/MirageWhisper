import {fetchAerosol,aerosolAt} from './aerosol.mjs';
import {showCoast} from './coast-view.js';
import {showSolar,stopSolar} from './solar-view.js';
import {openCityMap,updateCityMap,focusCity} from './city-map.js';
import {mapFlash,flashStrength,markerColor,eyeLevels} from './map-flash.mjs';
import {mapDay} from './map-score.mjs';
import {offshore} from './offshore.mjs';
import {coastalDay,weight,lowLayers,detect,forecastDay,fromEC,levels} from './optics.mjs';
const CITY_LIST_URL = './data/cities.json';
const EC_URL = 'https://api.open-meteo.com/v1/forecast';
const MARINE_URL = 'https://marine-api.open-meteo.com/v1/marine';
let selectedCityId = '上海';
let mode = 'sunset', phase = 'sunset';
const refreshBtn = document.getElementById('refreshBtn');
const statusEl = document.getElementById('status');
const summaryEl = document.getElementById('summary');
const cityMetaEl = document.getElementById('cityMeta');
const dailyCardsEl = document.getElementById('dailyCards');
const rankingEl = document.getElementById('ranking');

let cityCatalog = [];
let displayCatalog = [];
let allCityData = [];
let nationalSummary = null, summaryStale=false;

function fmt(n, d = 1) {
  if (n == null || Number.isNaN(n)) return '-';
  return Number(n).toFixed(d);
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

async function fetchJson(url) {
  const res = await fetch(url,{signal:AbortSignal.timeout(12000)});
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.json();
}

async function loadCityCatalog() {
  if (cityCatalog.length) return cityCatalog;
  const res = await fetch(CITY_LIST_URL);
  if (!res.ok) throw new Error(`城市名单加载失败: ${res.status}`);
  cityCatalog = await res.json();
  return cityCatalog;
}

function buildDisplayCatalog(catalog) {
  return {merged:catalog};
}
function activeCities() {
  const cities = displayCatalog.merged || [];
  return mode==='daytime' ? cities.filter(city=>city.coastal) : cities;
}

function seededValue(seed) {
  const x = Math.sin(seed) * 10000;
  return x - Math.floor(x);
}

function demoCity(city) {
  const seed = [...city.id].reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,0);
  const daily = Array.from({length:7},(_,d)=>{
    const day = new Date(Date.now()+(d*24+8)*3600000).toISOString().slice(0,10);
    const random = n=>seededValue(seed+d*97+n);
    const hours = Array.from({length:24},(_,h)=>{
      const surface = 36-city.lat*.55+4*Math.cos((h-15)*Math.PI/12);
      const warm = (2+5*random(1))*Math.exp(-(((h-6-11*random(2))/4)**2));
      const points = [2,110,320,550,760,990,1450,1950,3000,4200,5500].map((z,j)=>({
        z,t:surface-z*.006+(j===2?warm:0)
      }));
      return {h,points,layers:detect(points),sea:offshore[city.name]?surface-2+4*Math.sin(h/3):null};
    });
    return forecastDay(day,city,hours);
  });
  return {city,daily,demo:true};
}

const variables = ['temperature_2m','surface_pressure','relative_humidity_2m',
  ...levels.map(p=>'relative_humidity_'+p+'hPa'),
  ...levels.flatMap(p=>['temperature_'+p+'hPa','geopotential_height_'+p+'hPa'])];

async function fetchForecast(cities) {
  function query(points) {
    return new URLSearchParams({latitude:points.map(c=>c.lat),longitude:points.map(c=>c.lon),
      timezone:'Asia/Shanghai',forecast_days:7,hourly:variables,daily:'sunrise,sunset'});
  }
  const getEC = params => fetchJson(EC_URL+'?models=ecmwf_ifs025&'+params);
  const land = getEC(query(cities));
  const aerosols=Promise.all(cities.map(city=>fetchAerosol(city)));
  const coast = cities.filter(c=>offshore[c.name]).map(c=>{
    const [lat,lon] = offshore[c.name];
    return {...c,lat,lon};
  });
  let air,water;
  if (coast.length) {
    const params = query(coast);
    params.set('cell_selection','sea');
    air = getEC(params).catch(()=>null);
    params.delete('daily');
    params.set('hourly','sea_surface_temperature');
    water = fetchJson(MARINE_URL+'?'+params).catch(()=>null);
  }
  const model=Promise.all(cities.map(async city=>{
    const name=nationalSummary?.cities?.[city.id]?.native;
    if(!/^point-\d+\.json$/.test(name)) return null;
    try{
      return await fetchJson('./data/ifs-ml/'+name+'?run='+encodeURIComponent(nationalSummary.generatedAt));
    }catch{return null;}
  }));
  const [cityData,airData,seaData,columns,cams] = await Promise.all([land,air,water,model,aerosols]);
  const marine = new Map();
  coast.forEach((point,i)=>{
    const data = [airData].flat()[i];
    if (!data || data.elevation!==0) return;
    const sea = [seaData].flat()[i];
    const row=fromEC(point,data,sea?.hourly,columns[cities.findIndex(c=>c.id===point.id)]?.ocean);
    row.daily=row.daily.map(coastalDay);
    marine.set(point.id,row);
  });
  return [cityData].flat().map((data,i)=>{
    const row = fromEC(cities[i],data,null,columns[i]?.land);
    // The observer is on land, even for cities with a separate marine profile.
    for(const day of row.daily)for(const phase of ['sunrise','sunset']){
      const event=day[phase];
      event.aod=aerosolAt(cams[i],day.day,event.time);
    }
    const ocean = marine.get(row.city.id);
    if (!ocean) {
      if (row.city.coastal) row.daily = row.daily.map(day=>({...day,daytime:{...day.daytime,score:null,best:null,hits:[]}}));
      return row;
    }
    // Keep the city profiles at twilight and the offshore profiles in daylight.
    row.offshore = ocean.city;
    row.daily = row.daily.map(day=>{
      const matching = ocean.daily.find(d=>d.day===day.day);
      if (!matching) throw Error('海陆预报日期不一致');
      return {...matching,cityHours:day.hours,sunrise:day.sunrise,sunset:day.sunset};
    });
    return row;
  });
}

const el = id => document.getElementById(id);
const pad = n => String(n).padStart(2, '0');
const palette = ['#213d80','#327cb3','#6bc7c9','#f1e6ac','#ffa061','#dc4635'];
let dayIndex = 0, hour = 12, zoom = true;
let selected, profile, segments;

function canvas(id) {
  const node = el(id);
  const w = node.clientWidth, h = node.clientHeight;
  const ratio = window.devicePixelRatio || 1;
  node.width = w * ratio;
  node.height = h * ratio;
  const c = node.getContext('2d');
  c.scale(ratio, ratio);
  c.font = '11px monospace';
  c.textBaseline = 'middle';
  c.fillStyle = '#48616c';
  return { c, w, h };
}

function line(c, x, y, endX, endY, color, width = 1) {
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(endX, endY);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke();
}

function draw() {
  if (!selected || !el('map').clientWidth) return;
  const { c, w, h } = canvas('map');
  const curve = canvas('curve');
  if (!profile) {
    c.fillText('暂无逐小时分层数据', 45, h / 2);
    return;
  }
  const grid = profile.map(x=>x.points.map(p=>p.t));
  const full = grid.flat().filter(Number.isFinite);
  const values = zoom ? profile.flatMap(({points})=>points.filter((p,i)=>!i || points[i-1].z<(mode==='daytime'?2000:10000))
    .map(p=>p.t).filter(Number.isFinite)) : full;
  const min = Math.floor(Math.min(...values)), max = Math.ceil(Math.max(...values));
  const ceiling = mode==='daytime' ? 2000 : 10000;
  const step = (w - 42) / 24;
  const x = i => 42 + i * step;
  const y = z => h - 24 - z / ceiling * (h - 38);
  const color = t => {
    const k = clamp((t - min) / (max - min || 1), 0, 1) * (palette.length - 1);
    const i = Math.min(Math.floor(k), palette.length - 2);
    return 'rgb(' + [1,3,5].map(offset => {
      const channel = j => parseInt(palette[j].slice(offset, offset + 2), 16);
      return Math.round(channel(i) + (channel(i + 1) - channel(i)) * (k - i));
    }).join(',') + ')';
  };
  el('scale').innerHTML = values.length ? `${min}° <em style="background:linear-gradient(90deg,${palette})"></em> ${max}°C` : '缺测';
  c.save();
  c.beginPath();
  c.rect(42, 14, w - 42, h - 38);
  c.clip();
  c.fillStyle = '#dfe5e6';
  c.fillRect(42, 14, w, h);
  for (let i = 0; i < 24; i++) {
    for (let j = 1; j < grid[i].length; j++) {
      const a = grid[i][j-1], b = grid[i][j];
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      const bottom = y(profile[i].points[j-1].z), top = y(profile[i].points[j].z);
      const gradient = c.createLinearGradient(0, bottom, 0, top);
      for (let n = 0; n <= 12; n++) gradient.addColorStop(n/12, color(a + (b-a)*n/12));
      c.fillStyle = gradient;
      c.fillRect(x(i), top, step + .5, bottom - top + .5);
    }
    line(c,x(i),14,x(i),h-24,'#ffffff33');
    for (const layer of segments[i]) {
      const top = y(layer.topM), bottom = y(layer.baseM);
      c.fillStyle = '#10243db0';
      c.fillRect(x(i), top, step + .4, bottom-top);
      for (const z of [top,bottom]) line(c,x(i),z,x(i+1),z,'white',1.5);
      line(c,x(i),y(layer.peakM),x(i+1),y(layer.peakM),'#efff4a',3);
    }
  }
  // Keep the entire hour visible even on narrow screens.
  for (const edge of [x(hour),x(hour+1)]) {
    line(c,edge,14,edge,h-24,'#10263a',3);
    line(c,edge,14,edge,h-24,'white',1);
  }
  const focus = strongestSegment(segments[hour]);
  if (focus && focus.peakM <= ceiling) {
    const mid = x(hour + .5), z = clamp(y(focus.peakM),25,h-35);
    const left = mid < x(12) ? mid + 18 : mid - 85;
    line(c,mid,y(focus.peakM),left+33,z,'#10263a',5);
    line(c,mid,y(focus.peakM),left+33,z,'#efff4a',2);
    c.fillStyle = '#10263a';
    c.fillRect(left,z-11,67,22);
    c.fillStyle = '#efff4a';
    c.textAlign = 'center';
    c.fillText(Math.round(focus.peakM)+' m',left+33,z);
  }
  if(mode!=='daytime'){
    const day=selected.daily[dayIndex];
    for(const key of ['sunrise','sunset']){
      // Hourly samples are centred in their one-hour columns.
      const at=x(day[key].minute/60+.5);
      const tint=key==='sunrise'?'#ffe290':'#ffb899';
      line(c,at,14,at,h-24,'#142637',3);
      c.setLineDash([5,3]);
      line(c,at,14,at,h-24,tint,2);
      c.setLineDash([]);
      const mid=clamp(at,81,w-39);
      c.fillStyle='#10263a';
      c.fillRect(mid-38,15,76,22);
      c.fillStyle=tint;
      c.textAlign='center';
      c.fillText(phaseName(key)+' '+day[key].time,mid,26);
    }
  }
  c.restore();
  c.textAlign = 'right';
  for (let z = 0; z <= ceiling; z += mode==='daytime' ? 250 : 1000) {
    c.fillText(z || '0 m',36,y(z));
    line(c,42,y(z),w,y(z),'#ffffff55');
  }
  c.textAlign = 'center';
  for (let i = 0; i < 24; i += w < 450 ? 4 : 2) c.fillText(pad(i), x(i+.5), h-9);
  c.fillText('时', w-7, h-9);
  drawCurve(curve, Math.floor(Math.min(...full)), Math.ceil(Math.max(...full)));
}

function drawCurve({c,w,h}, min, max) {
  const points = profile[hour].points.filter(p=>p.z<=(mode==='daytime'?2000:10000));
  const y = z => h-16 - points.findIndex(p=>p.z===z)/Math.max(1,points.length-1)*(h-32);
  const x = t => 49 + (t-min)/(max-min || 1)*(w-99);
  for (const layer of segments[hour]) {
    c.fillStyle = '#dbe9ec';
    c.fillRect(0,y(layer.topM),w,y(layer.baseM)-y(layer.topM));
    line(c,0,y(layer.peakM),w,y(layer.peakM),'#efff4a',7);
  }
  let prev;
  points.forEach(({z,t},i) => {
    line(c,40,y(z),w-43,y(z),'#173c5022');
    c.fillStyle = '#48616c';
    const stride=Math.max(1,Math.ceil(points.length*16/(h-32)));
    if(i===0 || i===points.length-1 || (i%stride===0 && i+stride<points.length)){
      c.fillText(Math.round(z)+'m',0,y(z));
      c.fillText(Number.isFinite(t) ? fmt(t)+'°' : '—', w-40,y(z));
    }
    if (!Number.isFinite(t)) { prev = null; return; }
    if (prev) line(c,x(prev.t),y(prev.z),x(t),y(z),t > prev.t ? '#ed5327' : '#17476b',2.5);
    c.beginPath();
    c.arc(x(t),y(z),3.5,0,2*Math.PI);
    c.fillStyle = '#122f45';
    c.fill();
    prev = { t,z };
  });
}

function setHour(value) {
  hour = (value + 24) % 24;
  const layer = strongestSegment(segments[hour] || []);
  const complete = profile[hour].points.some((p,i,all)=>p.z<(mode==='daytime'?2000:10000) && all[i+1]?.z<=(mode==='daytime'?2000:10000) &&
    Number.isFinite(p.t) && Number.isFinite(all[i+1].t));
  el('time').textContent = pad(hour) + ':00';
  el('profileSource').textContent=demo?'模拟数据':profile[hour].native?
    'IFS 原生模式层 · L137 · 2 m 诊断气温':'IFS 等压面 · 2 m 诊断气温';
  el('map').setAttribute('aria-valuenow', hour);
  el('hit').textContent = layer ? '层顶 '+Math.round(layer.peakM)+' m' : complete ? '未检出逆温' : '数据不足';
  el('stats').textContent = layer
    ? `${fmt(layer.baseM,0)}–${fmt(layer.topM,0)} m · 升温 ${fmt(layer.jump)}°C · 厚 ${fmt(layer.thicknessM,0)} m · ${fmt(layer.strengthCPerKm)} °C/km`
    : '左低右高 · 橙线表示随高度升温';
  const {sea,points} = profile[hour];
  const air = points[0].t;
  const diff = Number.isFinite(sea) && Number.isFinite(air) ? air-sea : null;
  const temp = value=>Number.isFinite(value)?fmt(value)+'°C':'—';
  el('boundary').innerHTML = `<span>${pad(hour)}:00　${selected.offshore?'近海':demo?'演示':'陆地'}剖面</span>
    <span>海温 <b>${temp(sea)}</b></span><span>2 m 气温 <b>${temp(air)}</b></span>
    <span>气温 − 海温 <b>${diff>0?'+':''}${temp(diff)}</b></span>`;
  el('spacing').classList.toggle('modelLevels',!!profile[hour].native);
  el('spacing').innerHTML = points.slice(1).flatMap((p,i)=>{
    const base = points[i];
    if (p.z>(mode==='daytime'?2000:10000)) return [];
    const rise = Number.isFinite(p.t) && Number.isFinite(base.t) ? p.t-base.t : null;
    return [`<span>${profile[hour].native?'L'+(137-i)+' · ':''}${fmt(base.z,0)}–${fmt(p.z,0)} m · 间隔 ${fmt(p.z-base.z,0)} m · <b>${rise>0?'+':''}${temp(rise)}</b></span>`];
  }).join('') || '分层数据不足';
  if (mode==='daytime' && selected.offshore && !Number.isFinite(sea)) el('spacing').append('海温缺测，未修正');
  if(mode==='daytime') showCoast(profile[hour],demo);
  draw();
}

function strongestSegment(list) {
  const low = list.filter(l=>l.baseM<=500);
  return low.length ? low.sort((a,b)=>weight(b)-weight(a))[0]
    : [...list].sort((a,b)=>b.strengthCPerKm-a.strengthCPerKm)[0];
}

const phaseName = key => key==='sunrise' ? '日出' : '日落';
const metric = day => mode==='daytime' ? day.daytime.score : day[mode].jump;
const jumpText = value => value==null ? '—' : fmt(value);
const score = day => mode==='daytime' ? day.daytime.score ?? '—' : jumpText(day[mode].jump);
const pressed = (id,value) => el(id).setAttribute('aria-pressed',String(value));

function renderMirage(day) {
  profile = mode==='daytime' ? day.hours : (day.cityHours || day.hours);
  segments = profile.map(x=>mode==='daytime'?lowLayers(x.points):detect(x.points.filter(p=>p.z<=10000)));
  el('profileTitle').textContent = mode==='daytime'?'海市蜃楼 · 2000 m 以下剖面':'绿闪 · 10000 m 以下剖面';
  el('boundary').hidden = el('runs').hidden = el('window').hidden = mode!=='daytime';
  el('zoom').hidden = true;
  const {best,hits,persistence,valid,total} = day.daytime;
  const runs = [];
  for (const {h} of hits) {
    if (runs.at(-1)?.end===h-1) runs.at(-1).end = h;
    else runs.push({start:h,end:h});
  }
  el('runs').innerHTML = '日间脱海时段　'+(runs.map(({start,end})=>
    `<button data-hour="${start}">${pad(start)}:00${end===start?'':' – '+pad(end)+':00'}</button>`).join(' ') ||
    (day.daytime.score==null?'数据不足':'未检出'))+
    (best?` <button data-hour="${best.h}">定位最强信号 ↗ ${pad(best.h)}:00</button>`:'');
  el('hours').textContent = '距地高度 · 图中颜色为层间插值 · 上方列出实际分层 · 点击或拖动查看各小时';
  el('date').textContent = day.day;
  el('window').innerHTML = `<strong>脱海蜃景条件　${score(day)} / 100</strong>
    <span>持续率 ${valid?fmt(persistence*100,0)+'%':'—'}　有效 ${valid}/${total} 时次</span>
    <span>日照 ${day.daytime.start} – ${day.daytime.end}</span>
    <span>达标逆温 ${day.daytime.inversions??0} 个时次 · 脱海 ${hits.length} 个时次</span>`;
  setHour(mode==='daytime' ? best?.h ?? 12 : day[mode].sample.h);
}

function renderFlash(day) {
  const {time,az,sample} = day[mode];
  const {layer,jump} = day[mode];
  const direction = ['北','东北','东','东南','南','西南','西','西北'][Math.round(az/45)%8];
  el('bearing').innerHTML = `<div><span>${day.day} · ${phaseName(mode)}</span><strong>${time}</strong>
    <b>${direction}　${az}°</b></div><small>北京时间 · 方位角自正北顺时针计</small>`;
  const thin=sample.points.slice(1).flatMap((top,i)=>{
    const base=sample.points[i];
    if(top.z>10000 || top.z-base.z>=30 || !Number.isFinite(top.t) || !Number.isFinite(base.t) || top.t<=base.t) return [];
    return [fmt(base.z,0)+'–'+fmt(top.z,0)+' m · '+fmt(base.t)+' → '+fmt(top.t)+'°C'];
  });
  const title = layer ? '逆温升温　+'+fmt(jump)+'°C' : jump==null ? '剖面数据不足' : thin.length?'薄层逆温 · 未计入指数':'未检出达标逆温';
  el('weather').innerHTML = `<h2>${title}</h2>
    <small>最近整点 ${pad(sample.h)}:00 · ${demo?'演示':sample.native?'IFS 原生模式层 L137':'IFS 等压面'} · 距地高度</small>
    ${thin.length?'<div>'+thin.join('、')+'</div>':''}
    <dl ${layer?'':'hidden'}><dt>层底</dt><dd>${layer?fmt(layer.baseM,0)+' m':'—'}</dd>
    <dt>层顶</dt><dd>${layer?fmt(layer.topM,0)+' m':'—'}</dd>
    <dt>厚度</dt><dd>${layer?fmt(layer.thicknessM,0)+' m':'—'}</dd></dl>
    ${layer?'<small>平均升温梯度 '+fmt(layer.strengthCPerKm)+' °C/km</small>':''}`;
  const others = detect(sample.points.filter(p=>p.z<=10000)).filter(l=>!layer || l.baseM!==layer.baseM || l.topM!==layer.topM).map(l=>`${fmt(l.baseM,0)}–${fmt(l.topM,0)} m（+${fmt(l.jump)}°C）`);
  el('advice').textContent = '比较距地 10000 米以内的采样层，显示升温最大的一层。'+(others.length?'其他逆温层　'+others.join('、'):'0 表示未达到升温 0.5°C、厚度 30 m 的筛选标准，— 表示数据不足。光线追迹仍使用全部有效层。');
}

const localFlash=new WeakMap();
let currentFlash;
function renderMap() {
  if (!displayCatalog.merged) return;
  const day = selected?.daily[dayIndex]?.day || allCityData[0]?.daily[dayIndex]?.day || new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
  const eye=Number(el('eyeHeight').value);
  el('mapEyeLabel').hidden=mode==='daytime';
  const values = new Map(), greens=new Map(), provenance = new Map();
  if (!demo && nationalSummary?.cities) {
    for (const city of activeCities()) {
      const row = nationalSummary.cities[city.id];
      const value = row?.days?.[day]?.[mode];
      if (Number.isFinite(value)) {
        values.set(city.id,value);
        if(mode!=='daytime') greens.set(city.id,row.days[day].flash?.[mode]?.[eyeLevels.indexOf(eye)]);
        provenance.set(city.id,mode==='daytime' ? '近海预报' : `城市格点 · 视点 ${eye} m`);
      }
    }
  }
  for (const row of allCityData) {
    if (mode==='daytime' && (!row.city.coastal || (!row.offshore && !demo))) continue;
    const forecast = row.daily.find(d=>d.day===day);
    const value = forecast ? mapDay(forecast,mode) : null;
    if(mode!=='daytime' && forecast){
      const event=forecast[mode];
      if(selected===row && currentFlash?.event===event){
        greens.set(row.city.id,currentFlash.strength);
      }else{
        if(!localFlash.has(event)) localFlash.set(event,new Map());
        const byEye=localFlash.get(event);
        if(!byEye.has(eye) && !demo) byEye.set(eye,mapFlash(forecast,mode,row.city,eye));
        greens.set(row.city.id,byEye.get(eye));
      }
    }
    if (Number.isFinite(value)) { values.set(row.city.id,value); provenance.set(row.city.id,demo?'模拟数据':'城市实时预报'); }
    else { values.delete(row.city.id); provenance.delete(row.city.id); }
  }
  const active=mode!=='daytime' && selected?.daily[dayIndex]?.[mode]===currentFlash?.event && currentFlash;
  const arc=active?.arc?selectedCityId:null;
  if(active) provenance.set(selectedCityId,(demo?'模拟数据':'城市预报')+' · 视点 '+active.eye+' m');
  const q=el('mapSearch').value.trim();
  const cities=activeCities().filter(c=>!q || (c.name+c.province).includes(q));
  updateCityMap({cities,values,greens,arc,provenance,selected:selectedCityId,mode,select:id=>{selectedCityId=id;load();}});
  const count=[...values.keys()].filter(id=>greens.get(id)>0).length;
  el('mapLegend').innerHTML=mode==='daytime'?'<span><i></i>脱海时段逆温 · 弱 → 强</span><span class="emptySea">未检出脱海</span>':
    `<span><i class="greenScale"></i>分离或悬空绿弧 · 越深越强（${count} 城）</span><span><i></i>绿边或未分离 · 逆温弱 → 强</span>${arc?'<span class="arcKey">选中城市 · 绿环表示贴地残弧</span>':''}`;
  el('mapNote').textContent=mode==='daytime'?'视点 5 m · 船 55 km · 城 60 km · 非发生概率':`逐城预报 · 视点 ${eye} m · 非发生概率`;
  const stamp=nationalSummary?.generatedAt && !demo ? new Date(nationalSummary.generatedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}) : null;
  el('mapDescription').textContent = `${day} · ${mode==='daytime'?'海市蜃楼':'日出日落逆温'}${mode==='sunrise'?' · 日出':mode==='sunset'?' · 日落':''} · 地图 ${values.size}/${activeCities().length} 城有数据${stamp?' · 全国缓存 '+stamp+'（北京时间）':''}${summaryStale&&!demo?' · 全国缓存刷新失败':''} · 点击选城`;
  return {day,values,greens};
}
function renderEmptyMap() { renderRanking(); }

function renderRanking() {
  const mapData = renderMap();
  if (!mapData) return;
  const {day,values,greens} = mapData;
  const rows = activeCities().filter(city=>values.has(city.id))
    .map(city=>({city,value:values.get(city.id),green:greens.get(city.id)||0}))
    .sort((a,b)=>b.green-a.green || b.value-a.value);
  summaryEl.textContent = day.slice(5)+' · '+(mode==='daytime'?'海市蜃楼':'日出日落逆温')+'条件指数 · '+rows.length+' 城有数据';
  if(mode!=='daytime') summaryEl.textContent+=' · 分离绿像按绿光强度优先排列';
  rankingEl.innerHTML = rows.map(({city,value,green},i)=>`<div class="rank-row">
    <small>${pad(i+1)}</small><span>${city.name}</span><span class="mapBar"><i style="width:${green||value}%;background:${markerColor(value,green)}"></i></span><b>${green?'分离 '+green:mode==='daytime' && value===0?'未检出':value}</b></div>`).join('');
}

function updateAllViews() {
  const flash = mode!=='daytime';
  document.body.classList.toggle('green',flash);
  pressed('mirageTab',!flash);
  pressed('flashTab',flash);
  if (!selected) { renderEmptyMap(); return; }
  const location = flash ? selected.city : selected.offshore || selected.city;
  const kind = flash ? '城市' : selected.offshore ? '近海' : demo ? '模拟' : '近海数据缺失';
  cityMetaEl.textContent = `${kind}　${fmt(location.lat,2)}°N　${fmt(location.lon,2)}°E`;
  el('mapDescription').textContent = `正在查看 ${selected.city.name} · 点击城市圆点切换` ;
  const {daily} = selected;
  dayIndex = Math.min(dayIndex,daily.length-1);
  const day = daily[dayIndex];
  const noMarine = !flash && !selected.offshore && !demo;
  el('mirage').hidden = noMarine;
  el('coastModel').hidden=flash || noMarine;
  el('marineMissing').hidden = !noMarine;
  el('phases').hidden = el('flash').hidden = !flash;
  for (const key of ['sunrise','sunset']) {
    pressed(key,key===mode);
    el(key).innerHTML = `${phaseName(key)} <b>${day[key].time}</b>　${day[key].jump==null?'—':fmt(day[key].jump)+'°C'}`;
  }
  el('caption').textContent = flash ? phaseName(mode)+'全剖面逆温升温 · °C' : '脱海蜃景条件指数　/　满分 100 · 非概率';
  dailyCardsEl.innerHTML = daily.map((d,i)=>`<button data-index="${i}" aria-pressed="${i===dayIndex}">${d.day.slice(5).replace('-','/')}<strong>${score(d)}</strong></button>`).join('');
  el('weekTitle').textContent = flash?'晨昏逆温升温对照 · °C':'日间脱海记录';
  const labels = flash?['日出','升温','日落','升温']:['指数','最强时刻','升温','持续率'];
  el('week').innerHTML = '<div>日期'+labels.map(x=>'<span>'+x+'</span>').join('')+'</div>'+
    daily.map((d,i)=>{
      const {best,persistence,valid} = d.daytime;
      const cells = flash?[d.sunrise.time,jumpText(d.sunrise.jump),d.sunset.time,jumpText(d.sunset.jump)]:
        [score(d),best?pad(best.h)+':00':'—',best?fmt(best.layer.jump)+'°C':'—',valid?fmt(100*persistence,0)+'%':'—'];
      return `<button data-index="${i}" aria-pressed="${i===dayIndex}">${d.day.slice(5)}${cells.map(v=>'<span>'+(v??'—')+'</span>').join('')}</button>`;
    }).join('');
  showSolar(day,mode,selected.city,demo,(peak,eye,changed)=>{
    const strength=peak===undefined?null:flashStrength(peak);
    currentFlash={event:day[mode],strength,eye,arc:!!peak && !peak.detached && !peak.floating};
    el('mapEye').value=String(eye);
    if(!localFlash.has(day[mode])) localFlash.set(day[mode],new Map());
    localFlash.get(day[mode]).set(eye,strength);
    if(changed) renderRanking();
  });
  if (flash) renderFlash(day);
  if (!noMarine) renderMirage(day);
  renderRanking();
}

let demo = false, revision = 0;
const article = document.querySelector('article');
async function load(refresh=false) {
  const id = ++revision;
  cityMetaEl.textContent = "";
  stopSolar();
  selected = null;
  article.hidden = true;
  el('source').textContent = demo?'返回预报':'切换演示';
  statusEl.textContent = demo?'模拟数据 · 仅供演示':'读取 ECMWF IFS…';
  el('notice').textContent = demo?'':'正在读取所选城市的分层预报…';
  try {
    if (!displayCatalog.merged) {
      const catalog = await loadCityCatalog();
      if (id!==revision) return;
      displayCatalog = buildDisplayCatalog(catalog);
    }
    if(!demo && (refresh || !nationalSummary)){
      try{
        const response=await fetch('./data/national-summary.json?refresh='+Date.now(),{cache:'no-store'});
        const data=await response.json();
        if(id!==revision) return;
        if(!response.ok || data.version!==5 || !data.cities) throw Error('缓存不可用');
        nationalSummary=data;
        summaryStale=false;
      }catch(error){summaryStale=true;console.warn('未能获取全国预报，保留上次缓存',error);}
    }
    if(id!==revision) return;
    if(refresh) allCityData=[];
    try { openCityMap(); renderEmptyMap(); } catch { el('mapError').hidden = false; }
    const city = activeCities().find(c=>c.id===selectedCityId);
    if (!city) throw new Error('城市不在当前观测范围');
    el('selectedCity').textContent = city.name;
    cityMetaEl.textContent = `${city.coastal?'沿海':'内陆'}　${fmt(city.lat,2)}°N　${fmt(city.lon,2)}°E`;

    if (demo && !allCityData.length) allCityData = displayCatalog.merged.map(demoCity);
    let row = allCityData.find(x=>x.city.id===city.id);
    if(demo && row?.city.coastal && !row.daily[0].daytime.screened){
      for(const day of row.daily) for(const h of day.hours)
        h.pressures=h.points.map(p=>1013.25*(1-p.z/44330)**5.255);
      row.daily=row.daily.map(coastalDay);
    }
    if (!row) {
      [row] = await fetchForecast([city]);
      if (id!==revision) return;
      allCityData.push(row);
    }
    selected = row;
    article.hidden = false;
    statusEl.textContent = demo?'模拟数据 · 仅供演示':'ECMWF IFS · 北京时间';
    el('notice').textContent = '';
    updateAllViews();

  } catch(error) {
    if (id!==revision) return;
    console.error(error);
    statusEl.textContent = '数据不可用';
    el('notice').textContent = '读取失败，请刷新重试，或切换演示查看模拟数据。';
  }
}

el('mapSearch').oninput = ()=>{
  if (selected) renderRanking(); else renderEmptyMap();
  const query=el('mapSearch').value.trim();
  const matches=activeCities().filter(city=>query && (city.name+city.province).includes(query));
  if(matches.length===1) focusCity(matches[0]);
};
el('source').onclick = ()=>{demo=!demo;dayIndex=0;load(true);};
el('mirageTab').onclick = ()=>{el('mapSearch').value='';mode='daytime';if(!activeCities().some(c=>c.id===selectedCityId)) {selectedCityId='上海';load();} else updateAllViews();};
el('flashTab').onclick = ()=>{el('mapSearch').value='';mode=phase;updateAllViews();};
for (const key of ['sunrise','sunset']) el(key).onclick = ()=>{mode=phase=key;updateAllViews();};
el('runs').onclick = e=>{if (e.target.dataset.hour) setHour(+e.target.dataset.hour);};
for (const node of [dailyCardsEl,el('week')]) node.onclick = e => {
  const button = e.target.closest('button');
  if (!button) return;
  dayIndex = Number(button.dataset.index);
  updateAllViews();
  node.children[dayIndex + Number(node.id==='week')].focus({preventScroll:true});
};
el('mapEye').onchange=()=>{
  el('eyeHeight').value=el('mapEye').value;
  if(selected) el('eyeHeight').dispatchEvent(new Event('change'));
  else renderRanking();
};
el('coastHour').oninput=e=>setHour(+e.target.value);
el('prev').onclick = () => setHour(hour-1);
el('next').onclick = () => setHour(hour+1);
el('zoom').onclick = () => {
  zoom = !zoom;
  el('zoom').textContent = zoom ? '显示全高' : '低空放大';
  draw();
};
const map = el('map');
function pick(e) {
  if (profile) setHour(clamp(Math.floor((e.clientX-map.getBoundingClientRect().left-42)*24/(map.clientWidth-42)),0,23));
}
map.onpointerdown = e => { map.setPointerCapture(e.pointerId); pick(e); };
map.onpointermove = e => { if (map.hasPointerCapture(e.pointerId)) pick(e); };
map.onkeydown = e => {
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    setHour(hour + (e.key === 'ArrowLeft' ? -1 : 1));
  }
};
new ResizeObserver(draw).observe(map);

refreshBtn.onclick = ()=>load(true);
load();
