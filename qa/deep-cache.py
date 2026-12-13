#!/usr/bin/env python3
"""Read-only public Bitunix history: separate, paced, optional long prefix."""
import json, math, pathlib, sys, time, urllib.parse, urllib.request
URL='https://fapi.bitunix.com/api/v1/futures/market/kline'
FRAMES={'1m':(60000,800),'5m':(300000,600)}
def page(symbol,tf,step,end):
    query=urllib.parse.urlencode(dict(symbol=symbol,interval=tf,endTime=end,limit=200,type='LAST_PRICE'))
    with urllib.request.urlopen(urllib.request.Request(URL+'?'+query,headers={'User-Agent':'TI-History-Depth'}),timeout=10) as r:
        p=json.load(r)
    if p.get('code')!=0 or not isinstance(p.get('data'),list): raise ValueError(f'API code {p.get("code")}')
    rows=sorted(p['data'],key=lambda x:int(x['time']))
    if len(rows)<180 or int(rows[-1]['time'])+step!=end: raise ValueError('Missing page or nonadjacent end')
    for i,b in enumerate(rows):
        t=int(b['time']);o,h,l,c,v=map(float,(b['open'],b['high'],b['low'],b['close'],b['baseVol']))
        if t%step or (i and t-int(rows[i-1]['time'])!=step) or not all(map(math.isfinite,(o,h,l,c,v))) or min(o,h,l,c)<=0 or h<l or v<0: raise ValueError('Invalid candle')
    return rows
def join(old,new,step,limit):
    if not old or not new:return new
    first=int(new[0]['time'])
    if not any(int(b['time'])==first for b in old):return new
    prefix=[b for b in old if int(b['time'])<first]
    if not prefix or int(prefix[-1]['time'])+step!=first or any(int(b['time'])-int(a['time'])!=step for a,b in zip(prefix,prefix[1:])):return new
    return (prefix+new)[-limit:]
def main(root):
    root.mkdir(parents=True,exist_ok=True)
    for symbol in ('SOLUSDT','BTCUSDT'):
        path=root/(symbol+'.json')
        try: old=json.loads(path.read_text())
        except (OSError,ValueError):old={}
        if old.get('symbol')!=symbol or old.get('venue')!='bitunix-futures-last':old={}
        now=int(time.time()*1000)
        pack={'schema':'ti-history-cache-1','depth':True,'symbol':symbol,'venue':'bitunix-futures-last','asof':now,'frames':{},'depthWarnings':{},'boundsIssues':{}}
        try:
            for tf,(step,limit) in FRAMES.items():
                end=now//step*step;time.sleep(.35)
                rows=page(symbol,tf,step,end)
                rows=join(old.get('frames',{}).get(tf,{}).get('data',[]),rows,step,limit)
                for _ in range(limit//200-1):
                    if len(rows)>=limit:break
                    try:
                        time.sleep(.35);older=page(symbol,tf,step,int(rows[0]['time']));rows=(older+rows)[-limit:]
                    except Exception as e:
                        pack['depthWarnings'][tf]=str(e)[:100];break
                assert len(rows)>=180 and all(int(b['time'])-int(a['time'])==step for a,b in zip(rows,rows[1:]))
                pack['frames'][tf]={'code':0,'data':rows}
                pack['boundsIssues'][tf]=sum(float(b['low'])>min(float(b['open']),float(b['close'])) or float(b['high'])<max(float(b['open']),float(b['close'])) for b in rows)
                print('CACHE_DEPTH_OK',symbol,tf,len(rows),flush=True)
            path.write_text(json.dumps(pack,separators=(',',':'))+'\n')
        except Exception as e:
            print('CACHE_DEPTH_FAILED',symbol,str(e)[:100],flush=True)
            raise
if __name__=='__main__':main(pathlib.Path(sys.argv[1]))
