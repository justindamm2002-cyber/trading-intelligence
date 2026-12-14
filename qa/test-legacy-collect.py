import unittest,pathlib,importlib.util,json,copy,tempfile
ROOT=pathlib.Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('legacy',ROOT/'qa/legacy-collect.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
BASE={s:json.loads((ROOT/'preview-data/market-rolling'/f'{s}.json').read_text()) for s in m.SYMBOLS}
NOW=BASE['BTCUSDT']['asof']+86400000
class Tests(unittest.TestCase):
    def run_case(self,fail=None):
        with tempfile.TemporaryDirectory() as td:
            root=pathlib.Path(td);(root/'market-history').mkdir();p=root/'market-history'/'SOLUSDT.json';p.write_text('original')
            calls=[];wall=[NOW]
            def fetch(s,t):
                calls.append((s,t,wall[0]))
                if len(calls)==fail:return {'code':0,'data':[]}
                step=m.STEPS[t];rows=copy.deepcopy(BASE[s]['frames'][t]['data'][-200:])
                d=NOW//step*step-step-int(rows[-1]['time'])
                for r in rows:r['time']=str(int(r['time'])+d)
                return {'code':0,'data':rows}
            ok=m.collect(root,root/'capture.json',fetch,lambda:wall[0],lambda n:wall.__setitem__(0,wall[0]+round(n*1000)))
            captures=json.loads((root/'capture.json').read_text())
            self.assertTrue(all(b[2]-a[2]>=2000 for a,b in zip(calls,calls[1:])))
            self.assertEqual(len(calls),fail or 12);self.assertEqual(len(captures),fail-1 if fail else 12)
            self.assertEqual(ok,fail is None)
            if fail:self.assertEqual(p.read_text(),'original');self.assertFalse((root/'market-history'/'BTCUSDT.json').exists())
            else:
                self.assertEqual(json.loads(p.read_text())['asof'],NOW)
                self.assertEqual(captures[-1]['stamp'],NOW+22000)
    def test_complete(self):self.run_case()
    def test_empty_last(self):self.run_case(12)
    def test_empty_first(self):self.run_case(1)
    def test_midcycle(self):self.run_case(4)
    def test_persistent_rate_limit_even_without_success(self):
        spec=importlib.util.spec_from_file_location('capture',ROOT/'qa/collector-capture.py')
        cap=importlib.util.module_from_spec(spec);spec.loader.exec_module(cap)
        with tempfile.TemporaryDirectory() as td:
            root=pathlib.Path(td);(root/'market-rolling').mkdir()
            for s,p in BASE.items():(root/'market-rolling'/f'{s}.json').write_text(json.dumps(p))
            calls=[]
            def limited(s,t):calls.append((s,t));raise m.c.UpstreamLimited('429',1200000)
            p=root/'capture.json'
            self.assertFalse(m.collect(root,p,limited,lambda:NOW,lambda n:None))
            cap.main(root,p,NOW)
            saved=cap.b.read(root/'market-collection'/'state.json',NOW)
            self.assertEqual(saved['control']['retryAt'],NOW+1200000)
            self.assertEqual(saved['lastCycle']['requests'],1)
            self.assertFalse(m.collect(root,p,limited,lambda:NOW+60000,lambda n:None))
            cap.main(root,p,NOW+60000)
            self.assertEqual(len(calls),1)
            self.assertEqual(cap.b.read(root/'market-collection'/'state.json',NOW+60000),saved)
if __name__=='__main__':unittest.main(verbosity=2)
