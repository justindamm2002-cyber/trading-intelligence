#!/usr/bin/env python3
"""Build a bounded history from existing official snapshots, with NO market/network calls.
Legacy market-history and market-depth files are read-only. Publish market-rolling separately.
"""
import argparse,json,math,pathlib,tempfile,os
STEPS={'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000,'1d':86400000}
CAPS={'1m':3002,'5m':2002,'15m':1000,'1h':1000,'4h':1000,'1d':1000}
VENUE='bitunix-futures-last'
SYMBOLS=('BTCUSDT','SOLUSDT')

def number(x):
    if x is None or isinstance(x,bool) or x=='': raise ValueError('missing number')
    n=float(x)
    if not math.isfinite(n): raise ValueError('nonfinite number')
    return n

def integer(x):
    n=number(x)
    if n!=int(n) or abs(n)>9007199254740991: raise ValueError('noninteger timestamp')
    return int(n)

def validate(pack,symbol,kind):
    if not isinstance(pack,dict) or pack.get('symbol')!=symbol or pack.get('venue')!=VENUE: raise ValueError('wrong source identity')
    schema='ti-rolling-history-1' if kind=='rolling' else 'ti-history-cache-1'
    if pack.get('schema')!=schema: raise ValueError('wrong schema')
    if kind=='depth' and pack.get('depth') is not True: raise ValueError('wrong depth marker')
    asof=integer(pack['asof'])
    if asof<=0: raise ValueError('invalid asof')
    frames=pack['frames']
    expected={'1m','5m'} if kind=='depth' else set(STEPS)
    if set(frames)!=expected: raise ValueError('unexpected frames')
    out={}
    for tf,p in frames.items():
        step=STEPS[tf];rows=p.get('data')
        cap=CAPS[tf] if kind=='rolling' else (1000 if kind=='depth' else 200)
        if p.get('code')!=0 or not isinstance(rows,list) or not 1<=len(rows)<=cap: raise ValueError('invalid frame size/envelope')
        result={}
        for x in rows:
            t=integer(x['time']);o,h,l,c,v=[number(x[k]) for k in ('open','high','low','close','baseVol')]
            if t<=0 or t%step or t+step>asof or min(o,h,l,c)<=0 or h<l or v<0 or x.get('type','LAST_PRICE')!='LAST_PRICE': raise ValueError('invalid candle')
            if t in result: raise ValueError('duplicate candle')
            result[t]=x
        times=sorted(result)
        if any(b-a!=step for a,b in zip(times,times[1:])): raise ValueError('gap in source')
        if kind=='latest' and (len(times)<180 or asof-times[-1]-step>step+10000): raise ValueError('stale latest frame')
        out[tf]=result
    return asof,out

def combine(symbol,latest,depth=None,previous=None):
    asof,new=validate(latest,symbol,'latest')
    sources=[];warnings=[]
    for kind,pack in [('rolling',previous),('depth',depth)]:
        if pack is None:continue
        try:
            ts,frames=validate(pack,symbol,kind)
        except (ValueError,TypeError,KeyError,OverflowError) as e:
            if kind=='rolling':raise ValueError('invalid previous rolling history') from e
            warnings.append('depth rejected: '+str(e));continue
        if ts>asof:
            if kind=='rolling': raise ValueError('latest snapshot regresses')
            warnings.append('newer depth ignored until next latest snapshot');continue
        sources.append((ts,kind,frames))
    sources.sort(key=lambda x:(x[0],x[1]=='rolling'))
    pack={'schema':'ti-rolling-history-1','venue':VENUE,'symbol':symbol,'asof':asof,'frames':{},'boundsIssues':{},'rollingWarnings':warnings}
    for tf,fresh in new.items():
        step=STEPS[tf];last=max(fresh);merged={}
        for _,kind,frames in sources:
            old=frames.get(tf,{})
            if kind=='rolling' and old and max(old)>last:raise ValueError('latest frame regresses: '+tf)
            merged.update({t:x for t,x in old.items() if t<=last})
        merged.update(fresh) # new authoritative snapshot wins corrections
        selected=[];t=last
        while t in merged and len(selected)<CAPS[tf]:
            selected.append(merged[t]);t-=step
        rows=list(reversed(selected))
        if any(k<t for k in merged) and len(rows)<CAPS[tf]: warnings.append(tf+': disconnected older candles excluded')
        pack['frames'][tf]={'code':0,'data':rows}
        pack['boundsIssues'][tf]=sum(number(x['low'])>min(number(x['open']),number(x['close'])) or number(x['high'])<max(number(x['open']),number(x['close'])) for x in rows)
    validate(pack,symbol,'rolling')
    return pack

def load(path,optional=False):
    if optional and not path.exists():return None
    return json.loads(path.read_text())

def main(root,out):
    pending=[]
    for symbol in SYMBOLS:
        name=symbol+'.json'
        dest=out/name
        latest=load(root/'market-history'/name)
        try:depth=load(root/'market-depth'/name,True)
        except (ValueError,OSError):depth=None
        previous=load(dest,True)
        p=combine(symbol,latest,depth,previous)
        pending.append((dest,p))
    # Validate both symbols before writing anything. Atomic replacement per file;
    # caller publishes both in one git commit only on successful process exit.
    out.mkdir(parents=True,exist_ok=True)
    for dest,p in pending:
        # Stable, line-oriented JSON allows git delta compression without changing raw values.
        data=json.dumps(p,separators=(',',':'),indent=0)+'\n'
        if dest.exists() and dest.read_text()==data:continue
        with tempfile.NamedTemporaryFile(mode='w',dir=out,delete=False) as f:
            f.write(data);tmp=f.name
        os.replace(tmp,dest)
        print('ROLLING',json.dumps({'symbol':p['symbol'],'asof':p['asof'],'frames':{k:len(v['data']) for k,v in p['frames'].items()},'warnings':p['rollingWarnings']}),flush=True)

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('root',type=pathlib.Path)
    ap.add_argument('out',type=pathlib.Path)
    args=ap.parse_args();main(args.root,args.out)
