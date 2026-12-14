#!/usr/bin/env python3
"""Replay validated pages from the EXISTING collector; never makes network calls.
Distinct per-frame schema. Legacy packs are untouched. One atomic bundle for both markets.
"""
import json,pathlib,sys,importlib.util,os,tempfile
spec=importlib.util.spec_from_file_location('bundle',pathlib.Path(__file__).with_name('collector-bundle.py'))
b=importlib.util.module_from_spec(spec);spec.loader.exec_module(b);c=b.c
def build(prior,captures,now,previous=None,report=None):
    if previous is not None:b.validate(previous,now)
    state={s:c.read_prior(prior[s],s,now) for s in c.SYMBOLS}
    if previous:
        for s in c.SYMBOLS:
            for t,(stamp,rows) in c.read_prior(previous['markets'][s],s,now).items():
                old_stamp,old=state[s][t]
                if stamp>=old_stamp and int(rows[-1]['time'])>=int(old[-1]['time']):
                    state[s][t]=(stamp,c.merge(old,rows,t))
    seen=set();accepted=0
    for p in captures:
        s,t=p['symbol'],p['tf'];stamp=c.integer(p['stamp'])
        if s not in state or t not in c.STEPS or (s,t) in seen or not 0<stamp<=now:raise ValueError('capture identity')
        seen.add((s,t))
        rows=c.page_rows(p['frame'],t,stamp,200)
        step=c.STEPS[t]
        if stamp-int(rows[-1]['time'])-step>step+10000:raise ValueError('stale capture')
        old_stamp,old=state[s][t]
        if stamp<old_stamp or int(rows[-1]['time'])<int(old[-1]['time']):continue
        state[s][t]=(stamp,c.merge(old,rows,t));accepted+=1
    packs={}
    for s,frames in state.items():
        stamps={t:v[0] for t,v in frames.items()}
        packs[s]={'schema':c.SCHEMA,'venue':c.VENUE,'symbol':s,'asof':max(stamps.values()),'frameAsOf':stamps,'frames':{t:{'code':0,'data':v[1]} for t,v in frames.items()},'boundsIssues':{t:sum(c.num(x['low'])>min(c.num(x['open']),c.num(x['close'])) or c.num(x['high'])<max(c.num(x['open']),c.num(x['close'])) for x in v[1]) for t,v in frames.items()}}
    report=report or {'control':previous['control'] if previous else {'failureStreak':0,'retryAt':0},'attempts':len(seen),'blockedByCooldown':False,'failure':None if len(seen)==12 else 'incomplete legacy collection'}
    if not len(seen)<=c.integer(report['attempts'])<=12 or report['blockedByCooldown'] and report['attempts']:raise ValueError('invalid report')
    result={'schema':b.SCHEMA,'writtenAt':now,'markets':packs,'control':report['control'],'lastCycle':{'complete':len(seen)==12 and not report['failure'] and not report['blockedByCooldown'],'requests':report['attempts'],'accepted':accepted,'failure':report['failure'],'blockedByCooldown':report['blockedByCooldown']}}
    return b.validate(result,now)
def main(root,capture_path,now):
    path=root/'market-collection'/'state.json'
    prior={s:json.loads((root/'market-rolling'/f'{s}.json').read_text()) for s in c.SYMBOLS}
    previous=b.read(path,now) if path.exists() else None
    captures=json.loads(capture_path.read_text())
    report=json.loads(capture_path.with_suffix('.report.json').read_text())
    if report['blockedByCooldown']:return
    result=build(prior,captures,now,previous,report)
    path.parent.mkdir(parents=True,exist_ok=True)
    tmp=None
    try:
        with tempfile.NamedTemporaryFile(mode='w',dir=path.parent,delete=False) as f:
            tmp=pathlib.Path(f.name);json.dump(result,f,separators=(',',':'),allow_nan=False);f.write('\n');f.flush();os.fsync(f.fileno())
        os.replace(tmp,path);tmp=None
    finally:
        if tmp is not None:tmp.unlink(missing_ok=True)
    print('CAPTURE_BUNDLE',json.dumps(result['lastCycle']),flush=True)
if __name__=='__main__':main(pathlib.Path(sys.argv[1]),pathlib.Path(sys.argv[2]),int(sys.argv[3]))
