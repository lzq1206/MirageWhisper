#!/usr/bin/env python3
"""Preserve the newest previously published cache if the upstream update fails."""
import json
import urllib.request
from pathlib import Path
path = Path('data/national-summary.json')
try:
    req = urllib.request.Request('https://lzq1206.github.io/MirageWhisper/data/national-summary.json', headers={'User-Agent':'MirageWhisper/1.0'})
    with urllib.request.urlopen(req, timeout=15) as response:
        published = json.load(response)
    current = json.loads(path.read_text()) if path.exists() else {}
    if (not any(r.get('native') for r in published.get('cities',{}).values())
            and published.get('version') == 4 and len(published.get('cities',{})) >= 600
            and (current.get('version') != 4 or published.get('generatedAt','') > current.get('generatedAt',''))):
        path.write_text(json.dumps(published,ensure_ascii=False))
        print('已恢复上次发布的全国缓存',published['generatedAt'])
    else:
        print('继续使用仓库中的全国缓存')
except Exception as exc:
    print('无法读取已发布缓存，继续使用仓库中的缓存：',exc)
