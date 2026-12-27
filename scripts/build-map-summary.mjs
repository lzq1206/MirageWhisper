import fs from 'node:fs';
import {fromEC,coastalDay} from '../optics.mjs';
import {mapDay} from '../map-score.mjs';
import {mapFlash,eyeLevels} from '../map-flash.mjs';
import {offshore} from '../offshore.mjs';
const cities=JSON.parse(fs.readFileSync(new URL('../data/cities.json',import.meta.url)));
const byId=new Map(cities.map(c=>[c.id,c]));

export function cityDays(row){
  const city=byId.get(row.id);
  const point=offshore[city.name];
  const oceanDays=row.ocean && point ? fromEC({lat:point[0],lon:point[1]},row.ocean,row.sea?.hourly,row.native?.ocean).daily.map(coastalDay) : [];
  const days=fromEC(city,row.land,null,row.native?.land).daily;
  return {days:Object.fromEntries(days.map(day=>{
    const ocean=oceanDays.find(d=>d.day===day.day);
    const strength=mode=>eyeLevels.map(h=>mapFlash(day,mode,city,h));
    return [day.day,{sunrise:mapDay(day,'sunrise'),sunset:mapDay(day,'sunset'),
      flash:{sunrise:strength('sunrise'),sunset:strength('sunset')},
      daytime:ocean?mapDay(ocean,'daytime'):null}];
  }))};
}

if(process.argv[1]?.endsWith('/build-map-summary.mjs')){
  const raw=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
  const output={version:5,generatedAt:new Date().toISOString(),source:'ECMWF IFS 0.25° / Open-Meteo',cities:{}};
  for(const [i,row] of raw.entries()){
    output.cities[row.id]=cityDays(row);
    if(row.native){
      const dest=new URL('../data/ifs-ml/',import.meta.url);
      fs.mkdirSync(dest,{recursive:true});
      const name='point-'+i+'.json';
      fs.writeFileSync(new URL(name,dest),JSON.stringify(row.native));
      output.cities[row.id].native=name;
    }
    if(i%25===0) console.log('逐城光学剖面',i+1);
  }
  if(Object.keys(output.cities).length!==cities.length) throw Error('预报不完整，保留旧缓存');
  fs.writeFileSync(process.argv[3],JSON.stringify(output));
}
