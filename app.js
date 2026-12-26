import {weight,detect,forecastDay,fromGfs,levels} from './optics.mjs';
const CITY_LIST_URL = './data/cities.json';
const GFS_URL = 'https://api.open-meteo.com/v1/gfs';
const MARINE_URL = 'https://marine-api.open-meteo.com/v1/marine';
const citySelect = document.getElementById('citySelect');
let mode = 'daytime', phase = 'sunset';
const refreshBtn = document.getElementById('refreshBtn');
const statusEl = document.getElementById('status');
const summaryEl = document.getElementById('summary');
const cityMetaEl = document.getElementById('cityMeta');
const dailyCardsEl = document.getElementById('dailyCards');
const rankingEl = document.getElementById('ranking');

let cityCatalog = [];
let displayCatalog = [];
let allCityData = [];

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
  const topPopulation = catalog.slice(0, 50);
  const coastalMajor = catalog.filter((city) => city.coastal && !topPopulation.some((x) => x.id === city.id));
  const byId = new Map();
  for (const city of [...topPopulation, ...coastalMajor]) byId.set(city.id, city);
  return {
    topPopulation,
    coastalMajor,
    merged: [...byId.values()],
  };
}

function renderCityOptions(groups) {
  const renderOptions = (items) => items.map((c) => `<option value="${c.id}">${c.name}${c.coastal ? ' · 沿海' : ''}</option>`).join('');
  citySelect.innerHTML = `
    <optgroup label="人口前 50">
      ${renderOptions(groups.topPopulation)}
    </optgroup>
    <optgroup label="沿海主要城市（补充）">
      ${renderOptions(groups.coastalMajor)}
    </optgroup>
  `;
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
      const cloud = Math.round(95*random(10+h));
      return {h,points,layers:detect(points),cloud,low:Math.round(cloud*random(40+h)),visibility:Math.round(30000*random(70+h))};
    });
    return forecastDay(day,city,hours);
  });
  return {city,daily,demo:true};
}

const variables = ['temperature_2m','cloud_cover','cloud_cover_low','visibility',
  ...levels.flatMap(p=>['temperature_'+p+'hPa','geopotential_height_'+p+'hPa'])];

async function fetchForecast(cities) {
  const params = new URLSearchParams({latitude:cities.map(c=>c.lat),longitude:cities.map(c=>c.lon),
    timezone:'Asia/Shanghai',forecast_days:7,hourly:variables,daily:'sunrise,sunset'});
  const gfs = fetchJson(GFS_URL+'?'+params);
  let marine;
  if (cities.length===1 && cities[0].coastal) {
    params.delete('daily');
    params.set('hourly','sea_surface_temperature');
    marine = fetchJson(MARINE_URL+'?'+params).catch(()=>null);
  }
  const [results,water] = await Promise.all([gfs,marine]);
  return [results].flat().map((data,i)=>({
    ...fromGfs(cities[i],data,water?.hourly),single:cities.length===1
  }));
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
  if (!selected || mode!=='daytime' || !el('map').clientWidth) return;
  const { c, w, h } = canvas('map');
  const curve = canvas('curve');
  if (!profile) {
    c.fillText('暂无逐小时分层数据', 45, h / 2);
    return;
  }
  const grid = profile.map(x=>x.points.map(p=>p.t));
  const values = grid.flat().filter(Number.isFinite);
  const min = Math.floor(Math.min(...values)), max = Math.ceil(Math.max(...values));
  const ceiling = zoom ? 1500 : 6000;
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
  c.restore();
  c.textAlign = 'right';
  for (let z = 0; z <= ceiling; z += zoom ? 500 : 1000) {
    c.fillText(z || '0 m',36,y(z));
    line(c,42,y(z),w,y(z),'#ffffff55');
  }
  c.textAlign = 'center';
  for (let i = 0; i < 24; i += w < 450 ? 4 : 2) c.fillText(pad(i), x(i+.5), h-9);
  c.fillText('时', w-7, h-9);
  drawCurve(curve, min, max);
}

function drawCurve({c,w,h}, min, max) {
  const points = profile[hour].points;
  const y = z => h-16 - points.findIndex(p=>p.z===z)/Math.max(1,points.length-1)*(h-32);
  const x = t => 49 + (t-min)/(max-min || 1)*(w-99);
  for (const layer of segments[hour]) {
    c.fillStyle = '#dbe9ec';
    c.fillRect(0,y(layer.topM),w,y(layer.baseM)-y(layer.topM));
    line(c,0,y(layer.peakM),w,y(layer.peakM),'#efff4a',7);
  }
  let prev;
  points.forEach(({z,t}) => {
    line(c,40,y(z),w-43,y(z),'#173c5022');
    c.fillStyle = '#48616c';
    c.fillText(Math.round(z)+'m',0,y(z));
    c.fillText(Number.isFinite(t) ? fmt(t)+'°' : '—', w-40,y(z));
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
  const complete = profile[hour].points.filter(p=>p.z<=1500 && Number.isFinite(p.t)).length>=2;
  el('time').textContent = pad(hour) + ':00';
  el('map').setAttribute('aria-valuenow', hour);
  el('hit').textContent = layer ? (layer.baseM>500?'非低空 ':'')+'层顶 '+Math.round(layer.peakM)+' m' : complete ? '未检出逆温' : '数据不足';
  el('stats').textContent = layer
    ? `${fmt(layer.baseM,0)}–${fmt(layer.topM,0)} m · 升温 ${fmt(layer.jump)}°C · 厚 ${fmt(layer.thicknessM,0)} m · ${fmt(layer.strengthCPerKm)} °C/km`
    : '左低右高 · 橙线表示随高度升温';
  const {sea,points} = profile[hour];
  if (selected.city.coastal && !demo && !Number.isFinite(sea)) el('stats').textContent += ' · 海温缺测';
  if (Number.isFinite(sea) && Number.isFinite(points[0].t)) {
    el('stats').textContent += ' · 邻近海温 '+fmt(sea)+'°C · 气温减海温 '+fmt(points[0].t-sea)+'°C';
  }
  if (layer && zoom && layer.topM>1500) el('stats').textContent += ' · 切换全高查看层顶';
  draw();
}

function strongestSegment(list) {
  const low = list.filter(l=>l.baseM<=500);
  return low.length ? low.sort((a,b)=>weight(b)-weight(a))[0]
    : [...list].sort((a,b)=>b.strengthCPerKm-a.strengthCPerKm)[0];
}

const phaseName = key => key==='sunrise' ? '日出' : '日落';
const score = day => day[mode].score ?? '—';
const pressed = (id,value) => el(id).setAttribute('aria-pressed',String(value));

function renderMirage(day) {
  profile = day.hours;
  segments = profile.map(x=>x.layers);
  const {best,hits,persistence,valid,total} = day.daytime;
  const runs = [];
  for (const {h} of hits) {
    if (runs.at(-1)?.end===h-1) runs.at(-1).end = h;
    else runs.push({start:h,end:h});
  }
  el('runs').innerHTML = '日间低空逆温　'+(runs.map(({start,end})=>
    `<button data-hour="${start}">${pad(start)}:00${end===start?'':' – '+pad(end)+':00'}</button>`).join(' ') ||
    (day.daytime.score==null?'数据不足':'未检出'))+
    (best?` <button data-hour="${best.h}">定位最强信号 ↗ ${pad(best.h)}:00</button>`:'');
  el('hours').textContent = '距地高度 · 拖动查看逐时温度 · 曲线按采样层等距排列';
  el('date').textContent = day.day;
  el('window').innerHTML = `<strong>上蜃景条件　${score(day)} / 100</strong>
    <span>持续率 ${valid?fmt(persistence*100,0)+'%':'—'}　有效 ${valid}/${total} 时次</span>
    <span>日照 ${day.sunrise.time} – ${day.sunset.time}</span>
    <span>沿开阔水面或平原寻找远处目标的抬升、倒像或拉伸。</span>`;
  setHour(best?.h ?? 12);
}

function renderFlash(day) {
  const {time,az,sample} = day[mode];
  const {h,low,cloud,visibility} = sample;
  const inversion = sample.layers.find(l=>l.baseM<=500);
  const context = inversion
    ? '格点低空逆温层顶约 '+fmt(inversion.topM,0)+' m。模拟蜃景型绿闪通常需要视点位于逆温层上方。'
    : '未确认低空逆温。暖表面上方仍可能出现下蜃景型绿闪。';
  const direction = ['北','东北','东','东南','南','西南','西','西北'][Math.round(az/45)%8];
  const rise = mode==='sunrise';
  const center = rise?90:270;
  const x = 300+(az-center)*4;
  const ticks = Array.from({length:25},(_,i)=>{
    const a = center-60+i*5;
    return `<path d="M${60+i*20} 145v${i%3?6:13}" stroke="#c1e8dd"/>`+
      (i%3?'':`<text x="${60+i*20}" y="180">${a}°</text>`);
  }).join('');
  el('bearing').innerHTML = `<div><span>${day.day} · ${phaseName(mode)}</span><strong>${time}</strong>
    <b>${direction}　${az}°</b></div>
    <svg viewBox="0 0 600 200" role="img" aria-label="太阳方位 ${az} 度">
    <defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#082f36"/><stop offset="1" stop-color="${rise?'#659d9b':'#ba7856'}"/></linearGradient></defs>
    <path fill="url(#sky)" d="M0 0h600v145H0z"/>
    <path d="M${x} 115L${x+(rise?75:-75)} 10" stroke="#fff9" stroke-dasharray="5 7"/>
    <path fill="#ffd595" d="M${x-47} 145a47 47 0 0 1 94 0"/>
    <path stroke="#7cffa5" stroke-width="6" d="M${x-16} 99q16 -5 32 0"/>
    <path stroke="#c1e8dd" d="M0 145h600"/>${ticks}
    <path fill="#83ffc5" d="M${x} 145l-8 -12h16z"/>
    </svg><small>方位示意 · 正北 0°，顺时针计角 · 绿色标记为太阳上缘</small>`;
  el('weather').innerHTML = `<h2>通透指数　${score(day)} / 100</h2>
    <small>最近整点 ${pad(h)}:00 · 格点条件</small>
    <dl><dt>水平能见度</dt><dd>${visibility==null?'缺测':fmt(visibility/1000)+' km'}</dd>
    <dt>低云量</dt><dd>${low==null?'缺测':low+'%'}</dd>
    <dt>总云量</dt><dd>${cloud==null?'缺测':cloud+'%'}</dd></dl><small>${context}</small>`;
  el('advice').textContent = `提前确认${az}°方向的地平线无遮挡。${rise?'日出时留意太阳上缘初现的瞬间。':'日落时留意太阳上缘消失前的瞬间。'}绿闪常仅持续一两秒，时刻为估算值。`+
    (low>=70?'低云偏多，视线可能受阻。':visibility!=null && visibility<10000?'能见度偏低，远处可能有霾或雾。':'');
}

function renderRanking() {
  const day = selected.daily[dayIndex];
  const rows = allCityData.flatMap(x=>{
    const d = x.daily.find(d=>d.day===day.day);
    return d && d[mode].score!=null ? [{city:x.city,value:score(d)}] : [];
  }).sort((a,b)=>b.value-a.value);
  summaryEl.textContent = day.day.slice(5)+' · '+(mode==='daytime'?'上蜃景条件':phaseName(mode)+'通透指数')+' · 有效 '+rows.length+' 城';
  rankingEl.innerHTML = rows.map(({city,value},i)=>`<button data-city="${city.id}" aria-pressed="${city.id===selected.city.id}">
    <small>${pad(i+1)}</small>${city.name}<meter min="0" max="100" value="${value}"></meter><b>${value}</b></button>`).join('');
}

function updateAllViews() {
  const flash = mode!=='daytime';
  document.body.classList.toggle('green',flash);
  pressed('mirageTab',!flash);
  pressed('flashTab',flash);
  if (!selected) return;
  const {daily} = selected;
  dayIndex = Math.min(dayIndex,daily.length-1);
  const day = daily[dayIndex];
  el('mirage').hidden = flash;
  el('phases').hidden = el('flash').hidden = !flash;
  for (const key of ['sunrise','sunset']) {
    pressed(key,key===mode);
    el(key).innerHTML = `${phaseName(key)} <b>${day[key].time}</b>　${day[key].score??'—'} 分`;
  }
  el('caption').textContent = (flash?phaseName(mode)+'通透指数':'上蜃景条件指数')+'　/　满分 100 · 非概率';
  dailyCardsEl.innerHTML = daily.map((d,i)=>`<button data-index="${i}" aria-pressed="${i===dayIndex}">${d.day.slice(5).replace('-','/')}<strong>${score(d)}</strong></button>`).join('');
  el('weekTitle').textContent = flash?'晨昏通透指数对照':'日间低空逆温记录';
  const labels = flash?['日出','指数','日落','指数']:['指数','最强时刻','升温','持续率'];
  el('week').innerHTML = '<div>日期'+labels.map(x=>'<span>'+x+'</span>').join('')+'</div>'+
    daily.map((d,i)=>{
      const {best,persistence,valid} = d.daytime;
      const cells = flash?[d.sunrise.time,d.sunrise.score,d.sunset.time,d.sunset.score]:
        [score(d),best?pad(best.h)+':00':'—',best?fmt(best.layer.jump)+'°C':'—',valid?fmt(100*persistence,0)+'%':'—'];
      return `<button data-index="${i}" aria-pressed="${i===dayIndex}">${d.day.slice(5)}${cells.map(v=>'<span>'+(v??'—')+'</span>').join('')}</button>`;
    }).join('');
  if (flash) renderFlash(day); else renderMirage(day);
  renderRanking();
}

let demo = false, revision = 0;
const article = document.querySelector('article');
async function load(refresh=false) {
  const id = ++revision;
  cityMetaEl.textContent = "";
  selected = null;
  article.hidden = true;
  el('compare').disabled = false;
  el('compare').textContent = '加载全部城市';
  el('compare').hidden = demo;
  el('source').textContent = demo?'返回预报':'切换演示';
  statusEl.textContent = demo?'模拟数据 · 仅供演示':'读取 GFS…';
  el('notice').textContent = demo?'':'正在读取所选城市的分层预报…';
  try {
    if (!displayCatalog.merged) {
      const catalog = await loadCityCatalog();
      if (id!==revision) return;
      displayCatalog = buildDisplayCatalog(catalog);
      renderCityOptions(displayCatalog);
    }
    const city = displayCatalog.merged.find(c=>c.id===citySelect.value);
    cityMetaEl.textContent = `${city.coastal?'沿海':'内陆'}　${fmt(city.lat,2)}°N　${fmt(city.lon,2)}°E`;
    if (refresh) allCityData = [];
    if (demo && !allCityData.length) allCityData = displayCatalog.merged.map(demoCity);
    let row = allCityData.find(x=>x.city.id===city.id);
    if (row?.city.coastal && !demo && !row.single) {
      // A batch comparison omits Marine. Preserve its weather if the network fails.
      const [detail] = await fetchForecast([city]).catch(()=>[row]);
      if (id!==revision) return;
      allCityData[allCityData.indexOf(row)] = detail;
      row = detail;
    }
    if (!row) {
      [row] = await fetchForecast([city]);
      if (id!==revision) return;
      allCityData.push(row);
    }
    selected = row;
    article.hidden = false;
    statusEl.textContent = demo?'模拟数据 · 仅供演示':'GFS 模式预报 · 北京时间';
    el('notice').textContent = '';
    updateAllViews();
  } catch(error) {
    if (id!==revision) return;
    console.error(error);
    statusEl.textContent = '数据不可用';
    el('notice').textContent = '读取失败，请刷新重试，或切换演示查看模拟数据。';
  }
}

el('compare').onclick = async () => {
  const id = revision;
  const missing = displayCatalog.merged.filter(c=>!allCityData.some(x=>x.city.id===c.id));
  el('compare').disabled = true;
  try {
    for (let i=0;i<missing.length;i+=10) {
      el('compare').textContent = '已加载 '+allCityData.length+' 城';
      const rows = await fetchForecast(missing.slice(i,i+10));
      if (id!==revision) return;
      allCityData.push(...rows);
      renderRanking();
    }
    el('compare').textContent = '已加载全部';
  } catch {
    if (id!==revision) return;
    el('compare').disabled = false;
    el('compare').textContent = '重试剩余城市';
  }
};
el('source').onclick = ()=>{demo=!demo;dayIndex=0;load(true);};
el('mirageTab').onclick = ()=>{mode='daytime';updateAllViews();};
el('flashTab').onclick = ()=>{mode=phase;updateAllViews();};
for (const key of ['sunrise','sunset']) el(key).onclick = ()=>{mode=phase=key;updateAllViews();};
el('runs').onclick = e=>{if (e.target.dataset.hour) setHour(+e.target.dataset.hour);};
for (const node of [dailyCardsEl,el('week')]) node.onclick = e => {
  const button = e.target.closest('button');
  if (!button) return;
  dayIndex = Number(button.dataset.index);
  updateAllViews();
  node.children[dayIndex + Number(node.id==='week')].focus({preventScroll:true});
};
rankingEl.onclick = e => {
  const button = e.target.closest('button');
  if (!button) return;
  citySelect.value = button.dataset.city;
  load();
  citySelect.scrollIntoView({block:'start'});
};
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
citySelect.onchange = ()=>load();
refreshBtn.onclick = ()=>load(true);
load();
