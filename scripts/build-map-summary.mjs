import fs from 'node:fs';
import {fromEC} from '../optics.mjs';
import {mapDay} from '../map-score.mjs';
import {mapFlash} from '../map-flash.mjs';
const regions=new Map();
const raw=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
const cities=JSON.parse(fs.readFileSync(new URL('../data/cities.json',import.meta.url)));
const byId=new Map(cities.map(c=>[c.id,c]));
const output={version:2,generatedAt:new Date().toISOString(),source:'ECMWF IFS 0.25° / Open-Meteo',cities:{}};
for(const row of raw) {
 const city=byId.get(row.id);
 if (!city) continue;
 try {
  const key=JSON.stringify(row.sample);
  if(!regions.has(key)){
    const days=fromEC(row.sample,row.land).daily;
    regions.set(key,days.map(day=>({
      day:day.day,sunrise:mapDay(day,'sunrise'),sunset:mapDay(day,'sunset'),
      flash:{sunrise:mapFlash(day,'sunrise',row.sample),sunset:mapFlash(day,'sunset',row.sample)}
    })));
    if(regions.size%25===0) console.log('已计算光学剖面区域数',regions.size);
  }
  const cityDays=regions.get(key);
  const oceanDays=row.ocean ? fromEC(city,row.ocean,row.sea?.hourly).daily : [];
  output.cities[city.id]={sample:row.sample,days:Object.fromEntries(cityDays.map(day=>{
    const ocean=oceanDays.find(d=>d.day===day.day);
    return [day.day,{sunrise:day.sunrise,sunset:day.sunset,flash:day.flash,daytime:ocean?mapDay(ocean,'daytime'):null}];
  }))};
 } catch(e){console.error(city.name,e.message);}
}
if(Object.keys(output.cities).length<cities.length*.9) throw new Error('全国数据不足，保留现有缓存');
fs.writeFileSync(process.argv[3],JSON.stringify(output));
console.log('缓存城市数',Object.keys(output.cities).length,'生成时间',output.generatedAt);
