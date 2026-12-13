#!/usr/bin/env python3
import importlib.util,json,pathlib,copy,unittest
ROOT=pathlib.Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('candidate',ROOT/'qa/collector-v2.py')
c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c)
BASE={s:json.loads((ROOT/'preview-data/market-rolling'/f'{s}.json').read_text()) for s in c.SYMBOLS}
SEED=BASE['BTCUSDT']['asof']
def page(s,t,cut,close=None):
    step=c.STEPS[t];rows=copy.deepcopy(BASE[s]['frames'][t]['data'][-200:])
    shift=cut-int(rows[-1]['time'])-step
    for r in rows:r['time']=str(int(r['time'])+shift)
    if close is not None:rows[-1].update(open=str(close),close=str(close),high=str(close+1),low=str(close-1))
    return {'code':0,'data':rows}
def run(prior,now,fail_at=None,mode=None,control=None):
    calls=[]
    def fetch(s,t,cut):
        calls.append((s,t,cut))
        if fail_at==len(calls):raise c.UpstreamLimited('429 stop',retry_after_ms=1200000 if mode=='longhint' else 0)
        p=page(s,t,cut,close=77 if mode=='correct' else None)
        if mode=='gap':p['data'].pop(10)
        if mode=='old':p=page(s,t,cut-c.STEPS[t])
        if mode=='future':return now+120001,p
        if mode=='duplicate':p['data'][1]=copy.deepcopy(p['data'][0])
        if mode=='wrongtype':p['data'][-1]['type']='MARK_PRICE'
        return now,p
    out,report=c.collect(prior,now,fetch,control)
    assert calls==report['calls']
    return out,report

class Tests(unittest.TestCase):
    def test_seed_identity(self):
        for s in c.SYMBOLS:self.assertEqual(len(c.read_prior(BASE[s],s,SEED)),6)
    def test_no_due_no_calls(self):
        # The real fixture may already be behind by a bucket; establish exact current coverage.
        initial,_=run(BASE,SEED+60000);_,r=run(initial,SEED+60000)
        self.assertEqual(len(r['calls']),0)
    def test_five_minute_savings(self):
        now=SEED+60000;first,_=run(BASE,now);out,r=run(first,now+300000)
        self.assertGreaterEqual(len(r['calls']),4);self.assertLess(len(r['calls']),12)
        for s in c.SYMBOLS:
            for t in c.STEPS:
                if out[s]['cycleState'][t]=='reused':self.assertEqual(out[s]['frameAsOf'][t],first[s]['frameAsOf'][t])
        print('FIVE_MINUTE_REQUESTS',len(r['calls']),'of 12')
    def test_priority_and_cap(self):
        _,r=run(BASE,SEED+86400000)
        self.assertEqual(len(r['calls']),12);self.assertEqual([x[1] for x in r['calls'][:4]],['1m','1m','5m','5m'])
    def test_partial_429(self):
        now=SEED+86400000;out,r=run(BASE,now,fail_at=2)
        self.assertEqual(len(r['calls']),2);self.assertFalse(r['complete'])
        self.assertEqual(out['BTCUSDT']['frameAsOf']['1m'],now)
        self.assertEqual(out['SOLUSDT']['frameAsOf']['1m'],BASE['SOLUSDT']['asof'])
        self.assertEqual(out['BTCUSDT']['cycleState']['5m'],'deferred')
        self.assertFalse(c.frame_state(out['SOLUSDT'],'1m',now)['coversCutoff'])
        self.assertTrue(c.frame_state(out['BTCUSDT'],'1m',now)['freshVerified'])
    def test_first_failure_no_retimestamp(self):
        out,r=run(BASE,SEED+86400000,fail_at=1)
        self.assertEqual(len(r['calls']),1)
        for s in c.SYMBOLS:self.assertEqual(out[s]['asof'],BASE[s]['asof'])
    def test_partial_no_mutation(self):
        p=copy.deepcopy(BASE);run(p,SEED+86400000,fail_at=4);self.assertEqual(p,BASE)
    def test_future_stamp(self):
        _,r=run(BASE,SEED+86400000,mode='future');self.assertEqual(len(r['calls']),1);self.assertFalse(r['complete'])
    def test_bad_rows(self):
        for mode in ('gap','old','duplicate','wrongtype'):
            with self.subTest(mode=mode):
                out,r=run(BASE,SEED+86400000,mode=mode)
                self.assertEqual(len(r['calls']),1);self.assertFalse(r['complete'])
                self.assertEqual(out['BTCUSDT']['frameAsOf']['1m'],BASE['BTCUSDT']['asof'])
    def test_correction(self):
        now=SEED+60000;out,r=run(BASE,now,mode='correct')
        self.assertEqual(out['BTCUSDT']['frames']['1m']['data'][-1]['close'],'77')
        self.assertEqual(out['BTCUSDT']['frameAsOf']['1m'],now)
    def test_no_synthetic_bridge(self):
        out,_=run(BASE,SEED+86400000)
        self.assertEqual(len(out['BTCUSDT']['frames']['1m']['data']),200)
        for s in c.SYMBOLS:
            for t,step in c.STEPS.items():
                rows=out[s]['frames'][t]['data'];self.assertLessEqual(len(rows),c.CAPS[t])
                self.assertTrue(all(int(b['time'])-int(a['time'])==step for a,b in zip(rows,rows[1:])))
    def test_invalid_prior(self):
        for key,val in [('symbol','ETHUSDT'),('venue','wrong'),('asof',SEED+1)]:
            p=copy.deepcopy(BASE);p['BTCUSDT'][key]=val
            with self.assertRaises(ValueError):run(p,SEED)
    def test_missing_provenance(self):
        p,_=run(BASE,SEED+60000);del p['BTCUSDT']['frameAsOf']
        with self.assertRaises(ValueError):run(p,SEED+60000)
    def test_reused_does_not_become_fresh(self):
        now=SEED+3600000;out,_=run(BASE,now)
        for s in c.SYMBOLS:
            for t in ('4h','1d'):
                if out[s]['cycleState'][t]=='reused':
                    q=c.frame_state(out[s],t,now);self.assertTrue(q['coversCutoff']);self.assertFalse(q['freshVerified'])
    def test_recheck_even_same_bucket(self):
        now=SEED+14400000;out,r=run(BASE,now)
        self.assertTrue(all(out[s]['cycleState']['1d']=='fetched' for s in c.SYMBOLS))
    def test_long_history_caps(self):
        p=copy.deepcopy(BASE);now=SEED
        for i in range(50):
            now+=300000;p,r=run(p,now);self.assertTrue(r['complete'])
        for s in c.SYMBOLS:
            for t in c.STEPS:self.assertLessEqual(len(p[s]['frames'][t]['data']),c.CAPS[t])
    def test_clock_age_independent_of_global(self):
        now=SEED+86400000;out,_=run(BASE,now,fail_at=2)
        self.assertEqual(out['BTCUSDT']['asof'],now)
        self.assertFalse(c.frame_state(out['BTCUSDT'],'5m',now)['freshVerified'])

    def test_persisted_cooldown(self):
        now=SEED+86400000;p,r=run(BASE,now,fail_at=2)
        ctrl=r['control'];self.assertEqual(ctrl['failureStreak'],1);self.assertEqual(ctrl['retryAt'],now+180000)
        p2,r2=run(p,now+179999,control=ctrl);self.assertTrue(r2['blockedByCooldown']);self.assertEqual(len(r2['calls']),0);self.assertEqual(r2['control'],ctrl)
        p3,r3=run(p2,now+180000,fail_at=1,control=ctrl);self.assertEqual(r3['control']['failureStreak'],2);self.assertEqual(r3['control']['retryAt'],now+420000)
        p4,r4=run(p3,now+420000,control=r3['control']);self.assertTrue(r4['complete']);self.assertEqual(r4['control'],{'failureStreak':0,'retryAt':0})
    def test_retry_after_longer_than_local(self):
        now=SEED+86400000;p,r=run(BASE,now,fail_at=1,mode='longhint')
        self.assertEqual(r['control']['retryAt'],now+1320000)
        _,r2=run(p,now+600000,control=r['control']);self.assertTrue(r2['blockedByCooldown']);self.assertEqual(r2['calls'],[])
    def test_retry_after_parser(self):
        self.assertEqual(c.retry_after_ms('1200',SEED),1200000)
        self.assertEqual(c.retry_after_ms('garbage',SEED),0)
        from datetime import datetime,timezone
        from email.utils import format_datetime
        now=SEED//1000*1000
        self.assertEqual(c.retry_after_ms(format_datetime(datetime.fromtimestamp((now+1800000)/1000,timezone.utc),usegmt=True),now),1800000)
    def test_no_due_does_not_clear_failure_streak(self):
        now=SEED+60000;p,_=run(BASE,now)
        _,r=run(p,now,control={'failureStreak':2,'retryAt':now})
        self.assertEqual(r['calls'],[]);self.assertEqual(r['control']['failureStreak'],2)
    def test_bad_control_fails_before_network(self):
        with self.assertRaises(ValueError):run(BASE,SEED,control={'failureStreak':-1,'retryAt':0})

if __name__=='__main__':unittest.main(verbosity=2)
