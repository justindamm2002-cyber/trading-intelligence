#!/usr/bin/env python3
"""Existing scheduled collector adapter: no extra requests, no retries.
Capture validated pages independently, legacy publication only after all 12 succeed.
"""
import json, math, pathlib, time, urllib.request, urllib.parse, urllib.error, sys, importlib.util
spec=importlib.util.spec_from_file_location('bundle',pathlib.Path(__file__).with_name('collector-bundle.py'))
bundle=importlib.util.module_from_spec(spec);spec.loader.exec_module(bundle)
c=bundle.c
STEPS={'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000,'1d':86400000}
SYMBOLS=('SOLUSDT','BTCUSDT')
BASE='https://fapi.bitunix.com/api/v1/futures/market/kline'
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*a,**k):return None
def fetch(symbol,tf):
    url=BASE+'?'+urllib.parse.urlencode(dict(symbol=symbol,interval=tf,limit=200,type='LAST_PRICE'))
    req=urllib.request.Request(url,headers={'User-Agent':'Trading-Intelligence-Public-History'})
    try:
        with urllib.request.build_opener(NoRedirect()).open(req,timeout=6) as r:
            raw=r.read(262145)
            if len(raw)>262144:raise ValueError('oversize response')
            p=json.loads(raw)
            if p.get('code') in (10005,10006):raise c.UpstreamLimited('application rate limit',c.retry_after_ms(r.headers.get('Retry-After'),int(time.time()*1000)))
            return p
    except urllib.error.HTTPError as e:
        if e.code in (403,429,503):raise c.UpstreamLimited('HTTP '+str(e.code),c.retry_after_ms(e.headers.get('Retry-After'),int(time.time()*1000))) from e
        raise
def collect(root,capture_path,fetcher=fetch,clock=lambda:int(time.time()*1000),pause=time.sleep):
    root=pathlib.Path(root);capture_path=pathlib.Path(capture_path)
    now=clock();captures=[];packs={};failure=None;last=None;attempts=0
    path=root/'market-collection'/'state.json'
    control=bundle.read(path,now)['control'] if path.exists() else {'failureStreak':0,'retryAt':0}
    blocked=now<control['retryAt']
    report_path=capture_path.with_suffix('.report.json')
    if blocked:
        capture_path.write_text('[]');report_path.write_text(json.dumps({'control':control,'attempts':0,'blockedByCooldown':True,'failure':None}))
        print('COOLDOWN_ACTIVE',control['retryAt'],flush=True);return False
    try:
        for symbol in SYMBOLS:
            pack={'schema':'ti-history-cache-1','venue':'bitunix-futures-last','symbol':symbol,'asof':now,'frames':{},'boundsIssues':{}}
            for tf,step in STEPS.items():
                if last is not None:pause(max(0,(last+2000-clock())/1000))
                stamp=clock();last=stamp;attempts+=1
                p=fetcher(symbol,tf)
                if p.get('code') in (10005,10006):raise c.UpstreamLimited('application rate limit')
                if p.get('code')!=0 or not isinstance(p.get('data'),list):raise ValueError('invalid response envelope')
                rows=sorted([x for x in p['data'] if int(x['time'])+step<=now],key=lambda x:int(x['time']))
                if not 180<=len(rows)<=200:raise ValueError(f'empty or short page: {symbol} {tf} {len(rows)}')
                if not 0<=now-int(rows[-1]['time'])-step<=step+10000:raise ValueError('stale page')
                if any(int(b['time'])-int(a['time'])!=step for a,b in zip(rows,rows[1:])):raise ValueError('noncontiguous page')
                issues=0
                for x in rows:
                    o,h,l,c,v=map(float,(x['open'],x['high'],x['low'],x['close'],x['baseVol']))
                    if not (all(map(math.isfinite,(o,h,l,c,v))) and min(o,h,l,c)>0 and h>=l and v>=0 and int(x['time'])>0 and int(x['time'])%step==0 and x.get('type','LAST_PRICE')=='LAST_PRICE'):raise ValueError('invalid OHLCV')
                    if l>min(o,c) or h<max(o,c):issues+=1
                frame={'code':0,'data':rows}
                pack['frames'][tf]=frame;pack['boundsIssues'][tf]=issues
                captures.append({'symbol':symbol,'tf':tf,'stamp':stamp,'frame':frame})
                print('CAPTURE_OK',symbol,tf,len(rows),flush=True)
            packs[symbol]=pack
    except Exception as e:
        failure=type(e).__name__+': '+str(e)[:160]
        streak=min(5,control['failureStreak']+1)
        control={'failureStreak':streak,'retryAt':max(control['retryAt'],clock()+max(min(600000,60000*2**(streak-1)),getattr(e,'retry_after_ms',0)))}
        print('COLLECTION_INCOMPLETE',failure,flush=True)
    if not failure:control={'failureStreak':0,'retryAt':0}
    report_path.write_text(json.dumps({'control':control,'attempts':attempts,'blockedByCooldown':False,'failure':failure}))
    capture_path.write_text(json.dumps(captures,separators=(',',':'),allow_nan=False))
    if failure:return False
    out=root/'market-history';out.mkdir(exist_ok=True)
    for symbol,pack in packs.items():(out/(symbol+'.json')).write_text(json.dumps(pack,separators=(',',':'),allow_nan=False)+'\n')
    return True
if __name__=='__main__':
    ok=collect(pathlib.Path(sys.argv[1]),pathlib.Path(sys.argv[2]))
    with open(sys.argv[3],'a') as f:f.write('complete='+str(ok).lower()+'\n')
