import unittest,pathlib,importlib.util,json,copy
ROOT=pathlib.Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('capture',ROOT/'qa/collector-capture.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);c=m.c
BASE={s:json.loads((ROOT/'preview-data/market-rolling'/f'{s}.json').read_text()) for s in c.SYMBOLS}
NOW=BASE['BTCUSDT']['asof']+86400000
def captures():
    result=[]
    for s in c.SYMBOLS:
        for t,step in c.STEPS.items():
            rows=copy.deepcopy(BASE[s]['frames'][t]['data'][-200:])
            diff=NOW//step*step-step-int(rows[-1]['time'])
            for r in rows:r['time']=str(int(r['time'])+diff)
            result.append({'symbol':s,'tf':t,'stamp':NOW,'frame':{'code':0,'data':rows}})
    return result
class Tests(unittest.TestCase):
    def test_partial(self):
        p=m.build(BASE,captures()[:-1],NOW)
        self.assertEqual(p['lastCycle']['accepted'],11);self.assertFalse(p['lastCycle']['complete'])
        self.assertEqual(p['markets']['SOLUSDT']['frameAsOf']['1d'],BASE['SOLUSDT']['asof'])
    def test_all(self):
        p=m.build(BASE,captures(),NOW);self.assertTrue(p['lastCycle']['complete'])
    def test_previous_retained(self):
        p=m.build(BASE,captures(),NOW)
        q=m.build(BASE,[],NOW+60000,p);self.assertEqual(q['markets'],p['markets'])
    def test_duplicates_invalid(self):
        a=captures()
        with self.assertRaises(ValueError):m.build(BASE,a+[a[0]],NOW)
    def test_future_invalid(self):
        a=captures();a[0]['stamp']=NOW+1
        with self.assertRaises(ValueError):m.build(BASE,a,NOW)
    def test_empty_invalid(self):
        a=captures();a[0]['frame']['data']=[]
        with self.assertRaises(ValueError):m.build(BASE,a,NOW)
    def test_older_does_not_replace(self):
        p=m.build(BASE,captures(),NOW)
        old={'symbol':'BTCUSDT','tf':'1m','stamp':BASE['BTCUSDT']['asof'],'frame':{'code':0,'data':BASE['BTCUSDT']['frames']['1m']['data'][-200:]}}
        q=m.build(BASE,[old],NOW+60000,p);self.assertEqual(q['markets']['BTCUSDT']['frames']['1m'],p['markets']['BTCUSDT']['frames']['1m'])
if __name__=='__main__':unittest.main(verbosity=2)
