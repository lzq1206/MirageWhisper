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
if os.getenv('GITHUB_EVENT_NAME')=='push' and cache.exists() and not os.getenv('IFS_ML_URL') and not os.getenv('IFS_ML_FILE'):
    current=json.loads(cache.read_text())
    if current.get('version')==5 and len(current.get('cities',{}))==len(cities):
        age=datetime.now(timezone.utc)-datetime.fromisoformat(current['generatedAt'].replace('Z','+00:00'))
        if 0<=age.total_seconds()<3600:
            print('复用一小时内生成的全国光学缓存')
            sys.exit(0)
# offshore.mjs is generated JSON syntax after its export declaration.
text = (root/'offshore.mjs').read_text().split('export const offshore = ',1)[1].rstrip().rstrip(';')
offshore = json.loads(text)
fields=['temperature_2m','surface_pressure','relative_humidity_2m']+[f'{kind}{p}hPa' for p in [1000,925,850,700,600,500,400,300] for kind in ['temperature_','geopotential_height_','relative_humidity_']]
def fetch(points,marine=False,coastal=False):
    requested=fields
    q={'latitude':','.join(str(p['lat']) for p in points),'longitude':','.join(str(p['lon']) for p in points),
       'timezone':'Asia/Shanghai','forecast_days':7,'hourly':','.join(['sea_surface_temperature'] if marine else requested)}
    if marine or coastal:q['cell_selection']='sea'
    if not marine:q.update(models='ecmwf_ifs025',daily='sunrise,sunset')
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
# Cache each city at its own coordinates, exactly as in the detail request.
rows={}
for i in range(0,len(cities),30):
    chunk=cities[i:i+30]
    for city,data in zip(chunk,fetch(chunk)):
        rows[city['id']]={'id':city['id'],'land':data}
    print(f'城市 {len(rows)}/{len(cities)}',flush=True)
    time.sleep(7)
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
    source=os.getenv('IFS_ML_FILE')
    url=os.getenv('IFS_ML_URL')
    if source or url:
        try:
            from ifs_model import extract
            if not source:
                import shutil
                if not url.startswith('https://'):raise ValueError('HTTPS required')
                source=Path(tmp)/'forecast.grib'
                with urllib.request.urlopen(url,timeout=120) as res, source.open('wb') as f:
                    shutil.copyfileobj(res,f)
            sites=[dict(c,kind='land') for c in cities]+[dict(c,kind='ocean') for c in points]
            columns=extract(source,sites)
            for key,profiles in columns.items():
                rows[key]['native']=profiles
            print('模式层覆盖城市数',len(columns))
        except Exception as exc:
            print('模式层不可用，使用等压面',type(exc).__name__,file=sys.stderr)
    raw=Path(tmp)/'raw.json';output=Path(tmp)/'summary.json'
    raw.write_text(json.dumps(list(rows.values()),ensure_ascii=False))
    subprocess.run(['node','scripts/build-map-summary.mjs',str(raw),str(output)],check=True)
    os.replace(output,root/'data/national-summary.json')
