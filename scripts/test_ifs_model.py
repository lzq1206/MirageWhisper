"""Exercise the decoder with a synthetic isothermal L137 GRIB2 column."""
import math
from pathlib import Path
import tempfile
import unittest
import eccodes as ec
from ifs_model import extract


class ModelLayerTest(unittest.TestCase):
    def test_grib_column(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/'test.grib'
            pv = [0.0]*138+[math.exp(-(.0024*(137-k)+.00033*(137-k)**2)) for k in range(138)]
            with path.open('wb') as f:
                for tag,value in [('sp',101325),('z',0),('lsm',0),('2t',285),('t',285),('q',.005)]:
                    g=ec.codes_grib_new_from_samples('regular_ll_sfc_grib2')
                    ec.codes_set(g,'dataDate',20261227)
                    ec.codes_set(g,'dataTime',0)
                    ec.codes_set(g,'forecastTime',9)
                    if tag in ('t','q'):
                        ec.codes_set(g,'typeOfLevel','hybrid')
                        ec.codes_set(g,'PVPresent',1)
                        ec.codes_set_array(g,'pv',pv)
                    ec.codes_set(g,'shortName',tag)
                    ec.codes_set_values(g,[value]*ec.codes_get(g,'numberOfPoints'))
                    for k in (range(137,66,-1) if tag in ('t','q') else [None]):
                        if k:
                            ec.codes_set(g,'level',k)
                        ec.codes_write(g,f)
                    ec.codes_release(g)
            sites=[dict(id='a',kind=kind,lat=46,lon=10) for kind in ('land','ocean')]
            data=extract(path,sites)['a']
            self.assertEqual(data['land'],data['ocean'])
            rows=data['land']['2026-12-27T17:00']['levels']
            self.assertEqual(rows[0][0],2)
            self.assertGreaterEqual(rows[-1][0],10000)
            for z,t,p,rh in rows[1:]:
                expected=287.06*285*(1+.609133*.005)/9.80665*math.log(1013.25/p)
                self.assertAlmostEqual(z,expected,delta=1)
                self.assertAlmostEqual(t,11.85)
                self.assertGreater(rh,0)


if __name__=='__main__':
    unittest.main()
