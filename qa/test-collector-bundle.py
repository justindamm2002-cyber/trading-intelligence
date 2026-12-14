#!/usr/bin/env python3
import importlib.util,json,pathlib,tempfile,unittest,copy
ROOT=pathlib.Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('bundle',ROOT/'qa/collector-bundle.py')
b=importlib.util.module_from_spec(spec);spec.loader.exec_module(b)
c=b.c
BASE={s:json.loads((ROOT/'preview-data/market-rolling'/f'{s}.json').read_text()) for s in c.SYMBOLS}
SEED=BASE['BTCUSDT']['asof']
def page(s,t,cut):
    a=copy.deepcopy(BASE[s]['frames'][t]['data'][-200:])
    d=cut-int(a[-1]['time'])-c.STEPS[t]
    for r in a:r['time']=str(int(r['time'])+d)
    return {'code':0,'data':a}
class Tests(unittest.TestCase):
    def setUp(self):
        self.dir=tempfile.TemporaryDirectory();self.path=pathlib.Path(self.dir.name)/'state.json';self.now=SEED+86400000
    def tearDown(self):self.dir.cleanup()
    def test_empty_last_frame_preserves_eleven_successes(self):
        calls=[]
        def fetch(s,t,cut):
            calls.append((s,t));return self.now,{'code':0,'data':[]} if len(calls)==12 else page(s,t,cut)
        out,r=b.advance(self.path,BASE,self.now,fetch,lambda:self.now)
        self.assertEqual(len(calls),12);self.assertFalse(r['complete']);self.assertEqual(out['lastCycle']['failure']['tf'],'1d')
        stamps=[v for p in out['markets'].values() for v in p['frameAsOf'].values()]
        self.assertEqual(stamps.count(self.now),11);self.assertEqual(stamps.count(SEED),1)
        self.assertEqual(b.read(self.path,self.now),out)
        print('PARTIAL_REPLAY_OK 11 new frames, one retained old frame, original provenance')
    def test_restart_respects_persisted_cooldown(self):
        calls=[]
        def fetch(s,t,cut):calls.append((s,t));raise c.UpstreamLimited('429',1200000)
        out,r=b.advance(self.path,BASE,self.now,fetch,lambda:self.now)
        _,r2=b.advance(self.path,None,self.now+60000,fetch,lambda:self.now+60000)
        self.assertEqual(len(calls),1);self.assertTrue(r2['blockedByCooldown']);self.assertEqual(r2['control'],r['control'])
    def test_invalid_prior_bundle_never_replaced(self):
        self.path.write_text('{"schema":"wrong"}');old=self.path.read_bytes()
        with self.assertRaises(ValueError):b.advance(self.path,BASE,self.now,lambda *a: self.fail('unexpected fetch'),lambda:self.now)
        self.assertEqual(self.path.read_bytes(),old)
    def test_failed_validation_preserves_previous_file(self):
        fetch=lambda s,t,cut:(self.now,page(s,t,cut))
        b.advance(self.path,BASE,self.now,fetch,lambda:self.now);old=self.path.read_bytes()
        with self.assertRaises(ValueError):b.advance(self.path,None,self.now+60000,lambda s,t,cut:(self.now+60000,page(s,t,cut)),lambda:self.now)
        self.assertEqual(self.path.read_bytes(),old)
    def test_stale_frame_never_fresh_from_bundle_timestamp(self):
        out,_=b.advance(self.path,BASE,self.now,lambda s,t,cut:(self.now,{'code':0,'data':[]}),lambda:self.now+1000)
        for p in out['markets'].values():
            self.assertEqual(p['asof'],SEED)
            self.assertFalse(c.frame_state(p,'1m',self.now+1000)['freshVerified'])
if __name__=='__main__':unittest.main(verbosity=2)
