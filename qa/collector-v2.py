#!/usr/bin/env python3
"""Offline-testable, bounded per-frame collector candidate. No network or publishing here.
fetch_page(symbol, timeframe, cutoff) must return (original_request_asof_ms, raw Bitunix page).
Stop the whole cycle on upstream error; keep successful frames and original provenance.
The distinct candidate schema MUST NOT be published as a legacy history pack.
"""
import math
from email.utils import parsedate_to_datetime

class UpstreamLimited(Exception):
    def __init__(self,message,retry_after_ms=0):
        super().__init__(message)
        self.retry_after_ms=retry_after_ms

def retry_after_ms(value,now):
    if value is None:return 0
    v=str(value).strip()
    if v.isascii() and v.isdigit():return int(v)*1000
    try:
        d=parsedate_to_datetime(v)
        if d.tzinfo is None:return 0
        return max(0,int(d.timestamp()*1000)-now)
    except (ValueError,TypeError,OverflowError):return 0
STEPS={'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000,'1d':86400000}
CAPS={'1m':3002,'5m':2002,'15m':1000,'1h':1000,'4h':1000,'1d':1000}
# Recheck even if the close boundary is unchanged; slower frames do not need a 5-minute poll.
RECHECK={'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000,'1d':14400000}
SYMBOLS=('BTCUSDT','SOLUSDT')
SCHEMA='ti-frame-collection-1'
VENUE='bitunix-futures-last'

def num(x):
    if x is None or isinstance(x,bool) or x=='': raise ValueError('missing number')
    n=float(x)
    if not math.isfinite(n): raise ValueError('nonfinite number')
    return n

def integer(x):
    n=num(x)
    if n!=int(n) or abs(n)>9007199254740991: raise ValueError('invalid integer')
    return int(n)

def page_rows(p,t,stamp,cap,exact=None):
    if not isinstance(p,dict) or p.get('code')!=0 or not isinstance(p.get('data'),list): raise ValueError('invalid page')
    if not 180<=len(p['data'])<=cap: raise ValueError('invalid page length')
    step=STEPS[t]; rows={}
    for x in p['data']:
        ts=integer(x['time']);o,h,l,c,v=[num(x[k]) for k in ('open','high','low','close','baseVol')]
        if ts<=0 or ts%step or ts+step>stamp or ts in rows or min(o,h,l,c)<=0 or h<l or v<0 or x.get('type','LAST_PRICE')!='LAST_PRICE':raise ValueError('invalid candle')
        rows[ts]=x
    times=sorted(rows)
    if any(b-a!=step for a,b in zip(times,times[1:])):raise ValueError('gap')
    if exact is not None and times[-1]+step!=exact:raise ValueError('missing latest close')
    return [rows[k] for k in times]

def read_prior(p,s,now):
    if p.get('symbol')!=s or p.get('venue')!=VENUE or p.get('schema') not in (SCHEMA,'ti-history-cache-1','ti-rolling-history-1'):raise ValueError('source identity')
    if set(p['frames'])!=set(STEPS):raise ValueError('frame set')
    global_stamp=integer(p['asof'])
    if not 0<global_stamp<=now:raise ValueError('future/invalid prior stamp')
    stamps=p.get('frameAsOf')
    if p['schema']==SCHEMA and (not isinstance(stamps,dict) or set(stamps)!=set(STEPS)):raise ValueError('missing frame provenance')
    if stamps is not None and set(stamps)!=set(STEPS):raise ValueError('frame provenance set')
    out={}
    for t in STEPS:
        stamp=integer(stamps[t] if stamps is not None else global_stamp)
        if not 0<stamp<=global_stamp:raise ValueError('invalid frame stamp')
        rows=page_rows(p['frames'][t],t,stamp,CAPS[t])
        out[t]=(stamp,rows)
    return out

def merge(old,new,t):
    step=STEPS[t];last=integer(new[-1]['time'])
    if last<integer(old[-1]['time']):raise ValueError('regressed close')
    m={integer(x['time']):x for x in old};m.update({integer(x['time']):x for x in new})
    tail=[];k=last
    while k in m and len(tail)<CAPS[t]:tail.append(m[k]);k-=step
    return list(reversed(tail))

def collect(prior,now,fetch_page,control=None):
    """Fixed cycle cutoff; at most 12 requests, short TFs first, no retries.
    An incomplete cycle still returns valid old/new frames with precise timestamps.
    Caller must atomically persist report.control with packs between cycles.
    """
    now=integer(now)
    if now<=0 or set(prior)!=set(SYMBOLS):raise ValueError('invalid cycle')
    states={s:read_prior(prior[s],s,now) for s in SYMBOLS}
    results={s:{} for s in SYMBOLS};calls=[];failure=None
    control={} if control is None else control
    streak=integer(control.get('failureStreak',0));retry_at=integer(control.get('retryAt',0))
    if not 0<=streak<=5 or retry_at<0:raise ValueError('invalid persisted cooldown')
    blocked=now<retry_at
    for t,step in STEPS.items():
        cut=now//step*step
        for s in SYMBOLS:
            stamp,old=states[s][t];end=integer(old[-1]['time'])+step
            if end==cut and now-stamp<RECHECK[t]:
                results[s][t]='reused';continue
            if blocked or failure is not None:
                results[s][t]='deferred';continue
            calls.append((s,t,cut))
            try:
                fetched,payload=fetch_page(s,t,cut)
                fetched=integer(fetched)
                if not now<=fetched<=now+120000:raise ValueError('invalid original request timestamp')
                rows=page_rows(payload,t,fetched,200,cut)
                joined=merge(old,rows,t)
                states[s][t]=(fetched,joined);results[s][t]='fetched'
            except Exception as e:
                # Any malformed/failed response stops additional exchange traffic this cycle.
                failure={'symbol':s,'tf':t,'type':type(e).__name__,'message':str(e)[:160]}
                results[s][t]='failed'
                streak=min(5,streak+1)
                retry_at=max(retry_at,now+120000+max(min(600000,60000*2**(streak-1)),integer(getattr(e,'retry_after_ms',0))))
    # The extra 120s bounds the fixed collection cycle, so even the last request respects the cooldown.
    if not blocked and failure is None and calls:streak=0;retry_at=0
    packs={}
    for s,frames in states.items():
        stamps={t:v[0] for t,v in frames.items()}
        packs[s]={'schema':SCHEMA,'venue':VENUE,'symbol':s,'asof':max(stamps.values()),'plannedAt':now,
          'frameAsOf':stamps,'frames':{t:{'code':0,'data':v[1]} for t,v in frames.items()},
          'boundsIssues':{t:sum(num(x['low'])>min(num(x['open']),num(x['close'])) or num(x['high'])<max(num(x['open']),num(x['close'])) for x in v[1]) for t,v in frames.items()},
          'cycleState':results[s]}
        read_prior(packs[s],s,now+120000)
    return packs,{'calls':calls,'failure':failure,'blockedByCooldown':blocked,'complete':failure is None and not blocked,'control':{'failureStreak':streak,'retryAt':retry_at}}

def frame_state(p,t,now):
    """Coverage and verification age are independent. Never promote stale rows with global asof."""
    stamp=integer(p['frameAsOf'][t]);step=STEPS[t]
    end=integer(p['frames'][t]['data'][-1]['time'])+step;cut=now//step*step
    return {'verifiedAt':stamp,'closedThrough':end,'missing':max(0,(cut-end)//step),
            'coversCutoff':end==cut,'verificationAgeMs':now-stamp,
            'freshVerified':0<=now-stamp<300000 and end==cut}
