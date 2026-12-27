#!/usr/bin/env python3
"""Fetch bounded batches of IFS city and verified offshore points, then build an atomic map cache."""
import json, os, subprocess, sys, tempfile, time, urllib.parse, urllib.request
from pathlib import Path
from datetime import datetime, timezone
root = Path(__file__).resolve().parent.parent
os.chdir(root)
cities = json.loads((root/'data/cities.json').read_text())
# Avoid repeating a full upstream download immediately after a fresh cache
# was committed or restored. Scheduled and manual refreshes always run.
cache=root/'data/national-summary.json'
if os.getenv('GITHUB_EVENT_NAME')=='push' and cache.exists():
    current=json.loads(cache.read_text())
    if current.get('version')==2 and len(current.get('cities',{}))==len(cities):
        age=datetime.now(timezone.utc)-datetime.fromisoformat(current['generatedAt'].replace('Z','+00:00'))
        if 0<=age.total_seconds()<3600:
            print('复用一小时内生成的全国光学缓存')
            sys.exit(0)
# offshore.mjs is generated JSON syntax after its export declaration.
text = (root/'offshore.mjs').read_text().split('export const offshore = ',1)[1].rstrip().rstrip(';')
offshore = json.loads(text)
fields=['temperature_2m','surface_pressure','relative_humidity_2m']+[f'{kind}{p}hPa' for p in [1000,925,850,700,600,500,400,300] for kind in ['temperature_','geopotential_height_','relative_humidity_']]
def fetch(points,marine=False,coastal=False):
    requested=[f for f in fields if not coastal or (not f.startswith("relative_humidity") and f!="surface_pressure")]
    q={'latitude':','.join(str(p['lat']) for p in points),'longitude':','.join(str(p['lon']) for p in points),
       'timezone':'Asia/Shanghai','forecast_days':7,'hourly':','.join(['sea_surface_temperature'] if marine else requested)}
    if marine:q['cell_selection']='sea'
    else:q.update(models='ecmwf_ifs025',daily='sunrise,sunset')
    url=('https://marine-api.open-meteo.com/v1/marine' if marine else 'https://api.open-meteo.com/v1/forecast')+'?'+urllib.parse.urlencode(q)
    for attempt in range(3):
        try:
            req=urllib.request.Request(url,headers={'User-Agent':'MirageWhisper/1.0'})
            with urllib.request.urlopen(req,timeout=45) as res:data=json.load(res)
            data=data if isinstance(data,list) else [data]
            if len(data)!=len(points):raise ValueError('返回位置数量不符')
            return data
        except Exception as exc:
            if attempt==2:raise RuntimeError(f'无法获取预报：{exc}') from exc
            time.sleep(65 if getattr(exc,"code",None)==429 else 2**attempt*3)
    return []
# A 1.5° regional grid reduces upstream load. Every city is assigned its
# nearest grid representative; the selected city is loaded separately in the UI.
import math
groups={}
for city in cities:
    key=(round(city['lat']/1.5),round(city['lon']/1.5))
    groups.setdefault(key,[]).append(city)
representatives=[]
for (lat,lon),members in groups.items():
    representatives.append(min(members,key=lambda c:(c['lat']-lat*1.5)**2+(c['lon']-lon*1.5)**2))
rows={}
for i in range(0,len(representatives),30):
    chunk=representatives[i:i+30]
    for city,data in zip(chunk,fetch(chunk)):
        key=(round(city['lat']/1.5),round(city['lon']/1.5))
        for member in groups[key]:
            rows[member['id']]={'id':member['id'],'land':data,'sample':{'lat':city['lat'],'lon':city['lon'],'name':city['name']}}
    print(f'区域 {min(i+30,len(representatives))}/{len(representatives)}',flush=True)
points=[{'id':c['id'],'lat':offshore[c['name']][0],'lon':offshore[c['name']][1]} for c in cities if c['coastal'] and c['name'] in offshore]
for i in range(0,len(points),30):
    chunk=points[i:i+30]
    ocean=fetch(chunk,coastal=True)
    try:sea=fetch(chunk,marine=True)
    except Exception as exc:
        print(f'海温不可用，使用未修正的近海剖面：{exc}',file=sys.stderr,flush=True)
        sea=[None]*len(chunk)
    for city,air,water in zip(chunk,ocean,sea):
        if air.get('elevation')==0:rows[city['id']].update(ocean=air,sea=water)
with tempfile.TemporaryDirectory() as tmp:
    raw=Path(tmp)/'raw.json';output=Path(tmp)/'summary.json'
    raw.write_text(json.dumps(list(rows.values()),ensure_ascii=False))
    subprocess.run(['node','scripts/build-map-summary.mjs',str(raw),str(output)],check=True)
    os.replace(output,root/'data/national-summary.json')
