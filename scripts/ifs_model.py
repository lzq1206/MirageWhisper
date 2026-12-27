"""Extract IFS L137 deterministic forecast columns for the two sets of sites."""
import math
from datetime import datetime, timedelta

G = 9.80665
RD = 287.06


def column(fields, pv, site, marine):
    """ECMWF hydrostatic full-level geopotential relative to the surface."""
    def get(param, level=0):
        v = float(fields[param, level][site])
        if not math.isfinite(v) or v == 9999:
            raise ValueError(param)
        return v

    if marine and not 0<=get('lsm')<.5:
        raise ValueError('land')
    sp = get('sp') if ('sp', 0) in fields else math.exp(get('lnsp'))
    elev = get('z') / G
    t2 = get('2t')
    if not 30000 < sp < 110000 or not 170 < t2 < 340 or not -500 < elev < 9000:
        raise ValueError('surface')
    if marine and abs(elev) > 2:
        raise ValueError('orography')
    if len(pv) != 276:
        raise ValueError('L137')
    def pressure(i):
        return pv[i] + pv[i+138]*sp
    if abs(pressure(137)-sp) > .01:
        raise ValueError('surface pressure')
    def row(z,t,p,q):
        c = t-273.15
        vapour = p*q/(.62198+.37802*q)
        sat = 611.21*math.exp((18.678-c/234.5)*c/(257.14+c))
        return [round(z,3),round(c,4),round(p/100,5),round(100*vapour/sat,3)]

    phi = 0.
    levels = []
    for k in range(137,1,-1):
        t,q = get('t',k),get('q',k)
        if not 150<t<350 or not 0<=q<.06:
            raise ValueError('T/q')
        lo,hi = pressure(k),pressure(k-1)
        if not 0<hi<lo:
            raise ValueError('pressure')
        rt = RD*t*(1+.609133*q)
        dlog = math.log(lo/hi)
        alpha = 1-hi*dlog/(lo-hi)
        height = (phi + rt*alpha)/G
        if k==137:
            levels.append(row(2,t2,sp*math.exp(-2*G/(RD*t2*(1+.609133*q))),q))
        if height<=levels[-1][0]:
            raise ValueError('height')
        levels.append(row(height,t,(lo+hi)/2,q))
        phi += rt*dlog
        if height>=10000:
            return {'elevation':round(elev,2),'levels':levels}
    raise ValueError('coverage')


def extract(path, sites):
    import eccodes as ec
    import numpy as np
    # One forecast run, one horizontal grid. Never mix fields across cycles.
    groups, static, pv = {}, {}, None
    grid = run = None
    with open(path,'rb') as f:
        while True:
            g = ec.codes_grib_new_from_file(f)
            if g is None:
                break
            try:
                key = lambda name: ec.codes_get(g,name)
                tag = key('shortName')
                if tag not in ('t','q','sp','lnsp','2t','z','lsm'):
                    continue
                ml = key('typeOfLevel')=='hybrid'
                if tag in ('t','q') and not ml:
                    continue
                if tag=='z' and key('typeOfLevel')!='surface' and not (ml and key('level')==1):
                    continue
                if key('centre')!='ecmf' or key('stepType')!='instant' or ec.codes_is_defined(g,'perturbationNumber'):
                    continue
                stamp = (key('dataDate'),key('dataTime'))
                if grid is None:
                    run,grid = stamp,key('md5GridSection')
                    nearest = ec.codes_grib_find_nearest_multiple(g,False,
                        [s['lat'] for s in sites],[s['lon'] for s in sites])
                    ids = [n['index'] for n in nearest]
                    valid = [n['distance']<=25 for n in nearest]
                if stamp!=run or grid!=key('md5GridSection'):
                    raise ValueError('mixed grid or forecast cycle')
                if ml and key('NV'):
                    coeff = list(ec.codes_get_array(g,'pv'))
                    if len(coeff)!=276 or (pv is not None and pv!=coeff):
                        raise ValueError('expected consistent IFS L137 coefficients')
                    pv = coeff
                vals = np.array(ec.codes_get_elements(g,'values',ids))
                vals[vals==key('missingValue')] = np.nan
                if tag in ('lsm','z'):
                    static[tag,0] = vals
                    continue
                when = datetime.strptime('%08d%04d'%(key('validityDate'),key('validityTime')),'%Y%m%d%H%M')
                local = (when+timedelta(hours=8)).strftime('%Y-%m-%dT%H:%M')
                field=(tag,key('level') if tag in ('t','q') else 0)
                group=groups.setdefault(local,{})
                if field in group:
                    raise ValueError('duplicate field')
                group[field]=vals
            finally:
                ec.codes_release(g)
    if not pv:
        raise ValueError('missing hybrid coefficients')
    result={}
    for time,fields in groups.items():
        fields.update(static)
        for i,s in enumerate(sites):
            if not valid[i]:
                continue
            try:
                data=column(fields,pv,i,s['kind']=='ocean')
            except (ValueError,KeyError,OverflowError):
                continue
            result.setdefault(s['id'],{}).setdefault(s['kind'],{})[time]=data
    if not result:
        raise ValueError('no complete L137 columns')
    return result
