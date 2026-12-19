const CITY_LIST_URL = './data/cities.json';
const LEVELS = [1000, 925, 850, 700, 600, 500];
const GFS_URL = 'https://api.open-meteo.com/v1/gfs';
const MARINE_URL = 'https://marine-api.open-meteo.com/v1/marine';
const CITY_CONCURRENCY = 6;
const INVERSION_MIN_CENTER_DIFF = 2.5;
const INVERSION_MIN_EDGE_GRAD = 2.0;
const INVERSION_MIN_TEMP_JUMP = 1.2;
const INVERSION_MIN_THICKNESS_M = 350;

const citySelect = document.getElementById('citySelect');
const eventTypeSelect = document.getElementById('eventType');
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

function nearestIndex(times, targetIso) {
  const t = new Date(targetIso).getTime();
  let best = 0;
  let bestDiff = Infinity;
  for (let i = 0; i < times.length; i += 1) {
    const diff = Math.abs(new Date(times[i]).getTime() - t);
    if (diff < bestDiff) {
      best = i;
      bestDiff = diff;
    }
  }
  return best;
}

function average(arr) {
  const vals = arr.filter((x) => Number.isFinite(x));
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}

function pressureToAltitudeM(p) {
  return 44330 * (1 - Math.pow(p / 1013.25, 0.1903));
}

function gradientCPerKm(t1, t2, p1, p2) {
  const z1 = pressureToAltitudeM(p1);
  const z2 = pressureToAltitudeM(p2);
  const dz = z2 - z1;
  if (dz <= 1) return null;
  return ((t2 - t1) / dz) * 1000;
}

function detectInversionSegments(tempByLevel) {
  const segments = [];
  for (let i = 1; i < LEVELS.length - 1; i += 1) {
    const pPrev = LEVELS[i - 1];
    const pMid = LEVELS[i];
    const pNext = LEVELS[i + 1];
    const tPrev = tempByLevel[pPrev];
    const tMid = tempByLevel[pMid];
    const tNext = tempByLevel[pNext];
    if (tPrev == null || tMid == null || tNext == null) continue;

    const upGrad = gradientCPerKm(tPrev, tMid, pPrev, pMid);
    const downGrad = gradientCPerKm(tMid, tNext, pMid, pNext);

    // 口径：必须形成低温-高温-低温的夹层峰值，才算逆温层。
    const tempJumpUp = tMid - tPrev;
    const tempJumpDown = tMid - tNext;
    if (
      upGrad != null &&
      downGrad != null &&
      upGrad >= INVERSION_MIN_EDGE_GRAD &&
      Math.abs(downGrad) >= INVERSION_MIN_EDGE_GRAD &&
      tempJumpUp >= INVERSION_MIN_TEMP_JUMP &&
      tempJumpDown >= INVERSION_MIN_TEMP_JUMP
    ) {
      const baseM = pressureToAltitudeM(pPrev);
      const peakM = pressureToAltitudeM(pMid);
      const topM = pressureToAltitudeM(pNext);
      const centerDiffCPerKm = (upGrad + Math.abs(downGrad)) / 2;
      const thicknessM = topM - baseM;
      if (centerDiffCPerKm < INVERSION_MIN_CENTER_DIFF || thicknessM < INVERSION_MIN_THICKNESS_M) continue;
      segments.push({
        baseM,
        peakM,
        topM,
        thicknessM,
        strengthCPerKm: Math.max(upGrad, Math.abs(downGrad)),
        centerDiffCPerKm,
        lowLevel: baseM <= 1500,
      });
    }
  }
  return segments;
}

function strongestSegment(segments, preferLow = false) {
  const pool = preferLow ? segments.filter((s) => s.lowLevel) : segments;
  const sorted = (pool.length ? pool : segments).slice().sort((a, b) => b.strengthCPerKm - a.strengthCPerKm || a.baseM - b.baseM);
  return sorted[0] || null;
}

function profileAtIndex(hourly, idx) {
  const tempByLevel = {};
  for (const lv of LEVELS) tempByLevel[lv] = hourly[`temperature_${lv}hPa`]?.[idx] ?? null;
  return {
    tempByLevel,
    cloudCover: hourly.cloud_cover?.[idx] ?? null,
    time: hourly.time?.[idx],
  };
}

function scanWindow(hourly, startTime, endTime) {
  const startIdx = nearestIndex(hourly.time, startTime);
  const endIdx = nearestIndex(hourly.time, endTime);
  const left = Math.min(startIdx, endIdx);
  const right = Math.max(startIdx, endIdx);
  const window = [];
  for (let i = left; i <= right; i += 1) window.push(i);

  const lowHits = [];
  const strengths = [];
  let best = null;
  for (const idx of window) {
    const prof = profileAtIndex(hourly, idx);
    const segments = detectInversionSegments(prof.tempByLevel);
    const lowBest = strongestSegment(segments, true);
    if (lowBest) {
      lowHits.push(lowBest);
      strengths.push(lowBest.strengthCPerKm);
      if (!best || lowBest.strengthCPerKm > best.strengthCPerKm) best = lowBest;
    }
  }

  const persistence = window.length ? lowHits.length / window.length : 0;
  const meanStrength = average(strengths);
  const lowestBase = lowHits.length ? Math.min(...lowHits.map((x) => x.baseM)) : null;
  return { best, persistence, meanStrength, lowestBase, hours: window.length };
}

function scoreDayMirage(dayWindow, seaContrast, seaTemp, isCoastal) {
  const centerDiff = clamp((dayWindow.best?.centerDiffCPerKm || 0) - 1.8, 0, 6) / 6;
  const lowBase = dayWindow.lowestBase == null ? 0 : clamp(1 - dayWindow.lowestBase / 1800, 0, 1);
  const persist = clamp((dayWindow.persistence || 0) - 0.15, 0, 0.75) / 0.75;
  const marineBoost = isCoastal ? clamp((seaContrast || 0) - 1.5, 0, 6) / 6 * 0.08 : 0;
  const seaWarmBoost = isCoastal && seaTemp != null ? clamp((seaTemp - 12) / 18, 0, 1) * 0.04 : 0;
  const raw = 0.58 * centerDiff + 0.22 * lowBase + 0.16 * persist + marineBoost + seaWarmBoost;
  return Math.round(clamp(raw * 100, 0, 100));
}

function scoreGreenFlash(inv, cloudCover, baseBias = 0) {
  const invPart = inv ? clamp(inv.strengthCPerKm / 10, 0, 1) : 0;
  const clearPart = clamp(1 - (cloudCover ?? 50) / 100, 0, 1);
  const lowBasePart = inv ? clamp(1 - inv.baseM / 1200, 0, 1) : 0;
  return Math.round(50 * invPart + 35 * clearPart + 15 * lowBasePart + baseBias);
}

function formatEventTime(iso) {
  if (!/[Z]|[+-]\d\d:\d\d$/.test(iso)) return iso.slice(11,16);
  return new Date(iso).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Shanghai' });
}

function buildDayProfileFromHourly(hourly, day) {
  const altitudes = LEVELS.map(pressureToAltitudeM);
  const hours = Array.from({ length: 24 }, (_, i) => i);
  const grid = altitudes.map(() => Array(24).fill(null));

  for (let h = 0; h < 24; h += 1) {
    const hourText = String(h).padStart(2, '0');
    const idx = (hourly.time || []).findIndex((t) => t.startsWith(day) && t.slice(11, 13) === hourText);
    if (idx < 0) continue;
    for (let li = 0; li < LEVELS.length; li += 1) {
      grid[li][h] = hourly[`temperature_${LEVELS[li]}hPa`]?.[idx] ?? null;
    }
  }

  const temps = grid.flat().filter((v) => Number.isFinite(v));
  return {
    day,
    hours,
    altitudes,
    grid,
    minTemp: temps.length ? Math.min(...temps) : null,
    maxTemp: temps.length ? Math.max(...temps) : null,
  };
}

async function fetchJson(url) {
  const res = await fetch(url);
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

async function mapLimit(items, limit, mapper) {
  const results = new Array(items.length);
  let index = 0;
  async function worker() {
    while (true) {
      const i = index;
      index += 1;
      if (i >= items.length) break;
      try {
        results[i] = { status: 'fulfilled', value: await mapper(items[i], i) };
      } catch (error) {
        results[i] = { status: 'rejected', reason: error };
      }
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, worker);
  await Promise.all(workers);
  return results;
}

function seededValue(seed) {
  const x = Math.sin(seed) * 10000;
  return x - Math.floor(x);
}

// Demo only. Run the same detection and scoring as the GFS path.
function buildSyntheticForecast(city, startDate = new Date()) {
  const daily = { time: [], sunrise: [], sunset: [] };
  const hourly = { time: [], cloud_cover: [] };
  for (const p of LEVELS) hourly[`temperature_${p}hPa`] = [];
  const sea = [];
  const seed = [...city.id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0);
  for (let i = 0; i < 7; i++) {
    const date = new Date(+startDate + (i * 24 + 8) * 3600000);
    const day = date.toISOString().slice(0, 10);
    const random = n => seededValue(seed + Math.floor(+date / 86400000) * 97 + n);
    daily.time.push(day);
    daily.sunrise.push(day + 'T06:20');
    daily.sunset.push(day + 'T18:10');
    const peak = random(1) < .7 ? 1 : 2;
    const center = 6 + random(2) * 12;
    const width = 2 + random(3) * 4;
    for (let h = 0; h < 24; h++) {
      hourly.time.push(day + 'T' + pad(h) + ':00');
      hourly.cloud_cover.push(Math.round(random(20 + h) * 90));
      sea.push(22 - (city.lat - 25) * .4 + random(5));
      const surface = 36 - city.lat * .55 + 4 * Math.cos((h - 15) * Math.PI / 12);
      LEVELS.forEach((p, j) => {
        const warm = j === peak ? (5 + 5 * random(4)) * Math.exp(-(((h - center) / width) ** 2)) : 0;
        hourly[`temperature_${p}hPa`].push(surface - pressureToAltitudeM(p) * .006 + warm);
      });
    }
  }
  const marine = city.coastal ? { hourly: { time: hourly.time, sea_surface_temperature: sea } } : null;
  return { ...buildCityForecast(city, { hourly, daily }, marine), source: 'synthetic-fallback' };
}

async function loadStaticForecast() {
  try {
    const res = await fetch('./data/latest.json', { cache: 'no-store' });
    if (!res.ok) return null;
    const payload = await res.json();
    if (!payload?.cities?.length) return null;
    return payload.cities;
  } catch {
    return null;
  }
}

async function fetchCity(city) {
  const hourlyVars = `${LEVELS.map((lv) => `temperature_${lv}hPa`).join(',')},cloud_cover`;
  const gfsUrl = new URL(GFS_URL);
  gfsUrl.searchParams.set('latitude', city.lat);
  gfsUrl.searchParams.set('longitude', city.lon);
  gfsUrl.searchParams.set('hourly', hourlyVars);
  gfsUrl.searchParams.set('daily', 'sunrise,sunset');
  gfsUrl.searchParams.set('forecast_days', '7');
  gfsUrl.searchParams.set('timezone', 'Asia/Shanghai');

  const gfs = await fetchJson(gfsUrl.toString());

  let marine = null;
  if (city.coastal) {
    try {
      const marineUrl = new URL(MARINE_URL);
      marineUrl.searchParams.set('latitude', city.lat);
      marineUrl.searchParams.set('longitude', city.lon);
      marineUrl.searchParams.set('hourly', 'sea_surface_temperature');
      marineUrl.searchParams.set('forecast_days', '7');
      marineUrl.searchParams.set('timezone', 'Asia/Shanghai');
      marine = await fetchJson(marineUrl.toString());
    } catch (err) {
      marine = null;
    }
  }

  return buildCityForecast(city, gfs, marine);
}

function buildCityForecast(city, gfs, marine) {
  const rows = [];
  const hourly = gfs.hourly || {};
  const daily = gfs.daily || { time: [], sunrise: [], sunset: [] };
  const marineHourly = marine?.hourly || {};

  for (let d = 0; d < daily.time.length; d += 1) {
    const day = daily.time[d];
    const sunrise = daily.sunrise[d];
    const sunset = daily.sunset[d];
    const sunriseIdx = nearestIndex(hourly.time, sunrise);
    const sunsetIdx = nearestIndex(hourly.time, sunset);

    const sunriseProf = profileAtIndex(hourly, sunriseIdx);
    const sunsetProf = profileAtIndex(hourly, sunsetIdx);
    const sunriseSegs = detectInversionSegments(sunriseProf.tempByLevel);
    const sunsetSegs = detectInversionSegments(sunsetProf.tempByLevel);
    const sunriseInv = strongestSegment(sunriseSegs, false);
    const sunsetInv = strongestSegment(sunsetSegs, false);
    const sunriseLowInv = strongestSegment(sunriseSegs, true);
    const sunsetLowInv = strongestSegment(sunsetSegs, true);

    const dayWindow = scanWindow(hourly, sunrise, sunset);
    const middayIdx = nearestIndex(hourly.time, new Date((new Date(sunrise).getTime() + new Date(sunset).getTime()) / 2).toISOString());
    const middayProf = profileAtIndex(hourly, middayIdx);
    const seaIdx = marineHourly.time ? nearestIndex(marineHourly.time, new Date((new Date(sunrise).getTime() + new Date(sunset).getTime()) / 2).toISOString()) : null;
    const seaTemp = seaIdx != null ? marineHourly.sea_surface_temperature?.[seaIdx] ?? null : null;
    const nearSurfaceTemp = middayProf.tempByLevel[1000] ?? middayProf.tempByLevel[925] ?? null;
    const seaContrast = seaTemp != null && nearSurfaceTemp != null ? Math.abs(seaTemp - nearSurfaceTemp) : null;

    const mirageScore = scoreDayMirage(dayWindow, seaContrast, seaTemp, city.coastal);
    const sunriseGreenScore = scoreGreenFlash(sunriseLowInv || sunriseInv, sunriseProf.cloudCover, city.coastal ? 3 : 0);
    const sunsetGreenScore = scoreGreenFlash(sunsetLowInv || sunsetInv, sunsetProf.cloudCover, city.coastal ? 3 : 0);

    rows.push({
      day,
      sunrise: {
        time: sunrise,
        inversion: sunriseInv,
        lowInversion: sunriseLowInv,
        cloudCover: sunriseProf.cloudCover,
        greenScore: sunriseGreenScore,
      },
      sunset: {
        time: sunset,
        inversion: sunsetInv,
        lowInversion: sunsetLowInv,
        cloudCover: sunsetProf.cloudCover,
        greenScore: sunsetGreenScore,
      },
      daytime: {
        window: dayWindow,
        mirageScore,
        seaTemp,
        seaContrast,
      },
      bestGreenScore: Math.max(sunriseGreenScore, sunsetGreenScore),
      profile: buildDayProfileFromHourly(hourly, day),
    });
  }

  return {
    city,
    coastal: city.coastal,
    generatedAt: gfs.generationtime_ms,
    daily: rows,
  };
}

function selectMetricRow(day) {
  const mode = eventTypeSelect.value;
  if (mode === 'sunrise') return { score: day.sunrise.greenScore, inv: day.sunrise.lowInversion || day.sunrise.inversion, label: '日出绿闪' };
  if (mode === 'sunset') return { score: day.sunset.greenScore, inv: day.sunset.lowInversion || day.sunset.inversion, label: '日落绿闪' };
  return { score: day.daytime.mirageScore, inv: day.daytime.window.best, label: '白天海市蜃楼' };
}

const el = id => document.getElementById(id);
const pad = n => String(n).padStart(2, '0');
const palette = ['#213d80','#327cb3','#6bc7c9','#f1e6ac','#ffa061','#dc4635'];
let dayIndex = 0, hour = 12, zoom = false;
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
  if (!selected) return;
  const { c, w, h } = canvas('map');
  const curve = canvas('curve');
  if (!profile) {
    c.fillText('暂无逐小时分层数据', 45, h / 2);
    return;
  }
  const { grid, altitudes } = profile;
  const values = grid.flat().filter(Number.isFinite);
  const min = Math.floor(Math.min(...values)), max = Math.ceil(Math.max(...values));
  const ceiling = zoom ? 2000 : 5600;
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
    for (let j = 1; j < grid.length; j++) {
      const a = grid[j-1][i], b = grid[j][i];
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      const bottom = y(altitudes[j-1]), top = y(altitudes[j]);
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
    const mid = x(hour + .5), z = y(focus.peakM);
    const left = mid < x(12) ? mid + 18 : mid - 85;
    line(c,mid,z,left+33,z,'#10263a',5);
    line(c,mid,z,left+33,z,'#efff4a',2);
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
  const y = z => h-16 - z/5600*(h-32);
  const x = t => 49 + (t-min)/(max-min || 1)*(w-99);
  for (const layer of segments[hour]) {
    c.fillStyle = '#dbe9ec';
    c.fillRect(0,y(layer.topM),w,y(layer.baseM)-y(layer.topM));
    line(c,0,y(layer.peakM),w,y(layer.peakM),'#efff4a',7);
  }
  let prev;
  profile.altitudes.forEach((z,j) => {
    const t = profile.grid[j][hour];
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
  const complete = profile?.grid.every(row => Number.isFinite(row[hour]));
  el('time').textContent = pad(hour) + ':00';
  el('map').setAttribute('aria-valuenow', hour);
  el('hit').textContent = layer ? '峰值 '+Math.round(layer.peakM)+' m' : complete ? '未检出逆温' : '数据不足';
  el('stats').textContent = layer
    ? `最强层 ${fmt(layer.baseM,0)}–${fmt(layer.topM,0)} m · 厚 ${fmt(layer.thicknessM,0)} m · ${fmt(layer.strengthCPerKm)} °C/km`
    : '左低右高 · 橙线表示随高度升温';
  draw();
}

function renderDay() {
  const day = selected.daily[dayIndex];
  profile = day.profile?.grid?.length === LEVELS.length ? day.profile : null;
  segments = Array.from({length:24}, (_,h) => profile ? detectInversionSegments(
    Object.fromEntries(LEVELS.map((p,j) => [p,profile.grid[j][h]]))) : []);
  const hits = segments.flatMap((list,h) => list.length ? [h] : []);
  el('hours').textContent = profile ? `检出逆温 ${hits.length} 小时 · 点按或拖动查看逐时温度` : '';
  el('date').textContent = day.day;
  el('scale').textContent = '';
  const {inv,label,score} = selectMetricRow(day);
  const {seaTemp,seaContrast,window} = day.daytime;
  el('window').innerHTML = `<strong>${label}　${score} 分</strong>
    <span>${inv ? '层底 / 峰 / 顶　'+[inv.baseM,inv.peakM,inv.topM].map(v=>fmt(v,0)).join(' / ')+' m' : '窗口内无明显逆温'}</span>
    <span>日间持续率 ${fmt(window.persistence*100,0)}%</span>
    <span>日出 ${formatEventTime(day.sunrise.time)}　日落 ${formatEventTime(day.sunset.time)}</span>
    ${seaTemp == null ? '' : `<span>海温 ${fmt(seaTemp)}°C　海气温差 ${fmt(seaContrast)}°C</span>`}`;
  const nearest = event => {
    const [h,m] = formatEventTime(event.time).split(':').map(Number);
    return Math.round(h+m/60);
  };
  const mode = eventTypeSelect.value;
  const daylight = hits.filter(h => h >= nearest(day.sunrise) && h <= nearest(day.sunset));
  const best = daylight.sort((a,b) => strongestSegment(segments[b],true).strengthCPerKm - strongestSegment(segments[a],true).strengthCPerKm)[0];
  setHour(mode === 'daytime' ? best ?? hits[0] ?? 12 : nearest(day[mode]));
}

function updateAllViews() {
  selected = allCityData.find(x => x.city.id === citySelect.value) || allCityData[0];
  const {city,daily} = selected;
  dayIndex = Math.min(dayIndex,daily.length-1);
  cityMetaEl.textContent = `${city.coastal ? '沿海' : '内陆'}　${fmt(city.lat,2)}°N　${fmt(city.lon,2)}°E`;
  dailyCardsEl.innerHTML = daily.map((day,i) => {
    const {score} = selectMetricRow(day);
    return `<button data-index="${i}" aria-pressed="${i===dayIndex}">${day.day.slice(5).replace('-','/')}<strong>${score}</strong></button>`;
  }).join('');
  el('week').innerHTML = '<div>日期<span>海市蜃楼</span><span>日出绿闪</span><span>日落绿闪</span><span>日间持续</span></div>' +
    daily.map((d,i) => `<button data-index="${i}" aria-pressed="${i===dayIndex}">${d.day.slice(5)}
    <b>${d.daytime.mirageScore}</b><span>${d.sunrise.greenScore}</span><span>${d.sunset.greenScore}</span><span>${fmt(d.daytime.window.persistence*100,0)}%</span></button>`).join('');
  const rows = allCityData.flatMap(x => {
    const d = x.daily.find(day => day.day === daily[dayIndex].day);
    return d ? [{city:x.city,score:selectMetricRow(d).score,inv:d.daytime.window.best}] : [];
  }).sort((a,b)=>b.score-a.score);
  summaryEl.textContent = daily[dayIndex].day.slice(5)+' · '+selectMetricRow(daily[dayIndex]).label+'　日间逆温 '+rows.filter(x=>x.inv).length+'/'+rows.length+' 城';
  rankingEl.innerHTML = rows.map(({city:c,score},i) => `<button data-city="${c.id}" aria-pressed="${city.id===c.id}">
    <small>${pad(i+1)}</small>${c.name}<meter min="0" max="100" value="${score}"></meter><b>${score}</b></button>`).join('');
  renderDay();
}

async function load() {
  refreshBtn.disabled = true;
  try {
    displayCatalog = buildDisplayCatalog(await loadCityCatalog());
    const cached = await loadStaticForecast();
    const previous = citySelect.value;
    const available = new Map(cached?.filter(x=>x.daily?.length).map(x=>[x.city.id,x]));
    allCityData = displayCatalog.merged.map(c=>available.get(c.id)).filter(Boolean);
    const demo = !allCityData.length;
    if (demo) allCityData = displayCatalog.merged.map(city=>buildSyntheticForecast(city));
    const enabled = c => demo || available.has(c.id);
    renderCityOptions({topPopulation:displayCatalog.topPopulation.filter(enabled), coastalMajor:displayCatalog.coastalMajor.filter(enabled)});
    citySelect.value = allCityData.find(x=>x.city.id===previous)?.city.id ?? allCityData[0].city.id;
    statusEl.textContent = demo ? '离线模拟 · 非实时预报' : '本地缓存';
    updateAllViews();
  } catch (error) {
    console.error(error);
    statusEl.textContent = '加载失败，请刷新重试';
  } finally {
    refreshBtn.disabled = false;
  }
}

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
  updateAllViews();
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
citySelect.onchange = eventTypeSelect.onchange = updateAllViews;
refreshBtn.onclick = load;
load();
