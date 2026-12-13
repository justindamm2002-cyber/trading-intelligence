import {previewResponse} from './preview-page.mjs';
import {livePreviewResponse} from './live-preview.mjs';
import {handleKline} from './proxy-kline.mjs';
import {pilotResponse} from './collector-pilot.mjs';
export {PilotCollector} from './collector-pilot.mjs';
// Trading Intelligence: read-only on-demand history, no account API and no secrets.
// Cloudflare Worker module; the deployed upstream still requires a real connectivity test.
const origin='https://justindamm2002-cyber.github.io';
const symbols=new Set(['BTCUSDT','SOLUSDT']);
const intervals={'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000,'1d':86400000};
const upstream='https://fapi.bitunix.com/api/v1/futures/market/kline';
const headers={'X-TI-Worker-Version':'06.5-kline-test','Content-Type':'application/json; charset=utf-8','Access-Control-Allow-Origin':origin,'Vary':'Origin','Access-Control-Allow-Methods':'GET, OPTIONS','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const response=(body,status=200,extra={})=>new Response(JSON.stringify(body),{status,headers:{...headers,...extra}});
function numeric(v){if(v===null||v===undefined||v==='')throw Error('Missing number');const n=Number(v);if(!Number.isFinite(n))throw Error('Invalid number');return n}
export function normalize(payload,step,now){
  if(payload?.code!==0||!Array.isArray(payload.data))throw Error('Upstream response rejected (code '+(typeof payload?.code==='number'?payload.code:'unknown')+')');
  const map=new Map();
  for(const x of payload.data){
    const t=numeric(x.time);
    if(t%step!==0||t>now)throw Error('Invalid candle timestamp');
    if(t+step>now)continue;
    const [o,h,l,c,v]=[x.open,x.high,x.low,x.close,x.baseVol].map(numeric);
    if(Math.min(o,h,l,c)<=0||h<l||v<0)throw Error('Invalid candle values');
    if(map.has(t)&&JSON.stringify(map.get(t))!==JSON.stringify(x))throw Error('Conflicting candle');
    map.set(t,x);
  }
  const rows=[...map.values()].sort((a,b)=>Number(a.time)-Number(b.time));
  if(rows.length<180||rows.some((x,i)=>i&&Number(x.time)-Number(rows[i-1].time)!==step))throw Error('History gap');
  if(now-(Number(rows.at(-1).time)+step)>step+10000)throw Error('Stale upstream');
  return {code:0,data:rows,boundsIssues:rows.filter(x=>+x.low>Math.min(+x.open,+x.close)||+x.high<Math.max(+x.open,+x.close)).length};
}
export function createHandler({fetcher=fetch,clock=Date.now,cache=null,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
  return async request=>{
    const url=new URL(request.url),o=request.headers.get('Origin');
    if(url.pathname==='/kline')return handleKline(request,fetcher,cache,clock());
    if(o&&o!==origin)return response({error:'Origin not allowed'},403);
    if(url.pathname==='/health'&&request.method==='GET')return response({version:'06.5-kline-test',service:'bitunix-public-history',depth:'paced-optional',kline:true});
    if(!['/history','/history-depth'].includes(url.pathname))return response({error:'Not found'},404);
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
    if(request.method!=='GET')return response({error:'Read-only GET'},405);
    const symbol=url.searchParams.get('symbol');
    if(!symbols.has(symbol)||[...url.searchParams.keys()].some(k=>k!=='symbol')||url.searchParams.getAll('symbol').length!==1)return response({error:'Unsupported request'},400);
    const asof=clock(),deep=url.pathname==='/history-depth',key=new Request(url.origin+url.pathname+'?symbol='+symbol);
    try{
      const cached=cache?await cache.match(key):null;
      if(cached){
        const p=await cached.json();
        if(p.schema==='ti-history-cache-1'&&p.symbol===symbol&&p.venue==='bitunix-futures-last'&&p.asof<=asof&&asof-p.asof<(deep?90000:12000)&&(!deep||p.depth===true))return response(p);
      }
      const result={schema:'ti-history-cache-1',venue:'bitunix-futures-last',symbol,asof,frames:{},boundsIssues:{},...(deep?{depth:true,depthWarnings:{}}:{})};
      const loadFrame=async ([tf,step])=>{
        const cut=Math.floor(asof/step)*step;
        const frameKey=new Request(url.origin+'/internal-frame/'+symbol+'/'+tf+'/'+cut);
        let p=null;
        if(!deep&&cache)try{
          const hit=await cache.match(frameKey);
          if(hit){const x=await hit.json();const checked=normalize(x,step,asof);if(Number(checked.data.at(-1).time)+step===cut)p=checked}
        }catch{}
        if(!p){
          const q=new URLSearchParams({symbol,interval:tf,limit:'200',type:'LAST_PRICE',endTime:String(cut)});
          for(let attempt=0;attempt<2;attempt++){
            await sleep(attempt?1300:220);
            const r=await fetcher(upstream+'?'+q,{method:'GET',redirect:'manual',headers:{Accept:'application/json'},signal:AbortSignal.timeout(3000)});
            if(r.status===429&&attempt===0)continue;
            if(!r.ok)throw Error('Upstream HTTP '+r.status);
            const raw=await r.json();if([10005,10006].includes(raw?.code)&&attempt===0)continue;
            p=normalize(raw,step,asof);break;
          }
          if(!p)throw Error('No official frame');
          if(!deep&&cache&&Number(p.data.at(-1).time)+step===cut){
            // Cache only an exact closed interval. Short TTL for 1m; bounded for higher frames.
            const ttl=Math.max(1,Math.min(3600,Math.floor((cut+step-asof)/1000)));
            try{await cache.put(frameKey,response({code:0,data:p.data},200,{'Cache-Control':'public, max-age='+ttl}))}catch{}
          }
        }
        let rows=p.data;
        if(deep){
          const target=tf==='1m'?800:600;
          // Backfill only an adjacent validated page; never let older failures destroy fresh history.
          for(let page=0;page<(tf==='1m'?3:2)&&rows.length<target;page++){
            try{
              await sleep(350);const end=Number(rows[0].time),oldQ=new URLSearchParams({symbol,interval:tf,limit:'200',type:'LAST_PRICE',endTime:String(end)});
              const oldR=await fetcher(upstream+'?'+oldQ,{method:'GET',redirect:'manual',headers:{Accept:'application/json'},signal:AbortSignal.timeout(2200)});
              if(!oldR.ok)throw Error('HTTP '+oldR.status);
              const older=normalize(await oldR.json(),step,end).data;
              if(Number(older.at(-1).time)+step!==end)throw Error('Nonadjacent history');
              rows=older.concat(rows).slice(-target);
            }catch(e){result.depthWarnings[tf]=String(e.message).slice(0,100);break}
          }
        }
        result.frames[tf]={code:0,data:rows};result.boundsIssues[tf]=rows.filter(x=>+x.low>Math.min(+x.open,+x.close)||+x.high<Math.max(+x.open,+x.close)).length;
      };
      if(deep){await sleep(1200);for(const t of ['1m','5m']){await sleep(350);await loadFrame([t,intervals[t]])}}else for(const entry of Object.entries(intervals))await loadFrame(entry);
      if(cache){try{await cache.put(key,response(result,200,{'Cache-Control':'public, max-age='+(deep?90:12)}))}catch{}}
      return response(result);
    }catch(e){return response({error:'Bitunix history unavailable or invalid',detail:String(e.message).slice(0,120)},502)}
  };
}
export default {async fetch(request,env){const preview=livePreviewResponse(request)||previewResponse(request);if(preview)return preview;const pilot=await pilotResponse(request,env);if(pilot)return pilot;return createHandler({cache:globalThis.caches?.default??null})(request)}};
