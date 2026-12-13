// Trading Intelligence: read-only on-demand history, no account API and no secrets.
// Cloudflare Worker module; the deployed upstream still requires a real connectivity test.
const origin='https://justindamm2002-cyber.github.io';
const symbols=new Set(['BTCUSDT','SOLUSDT']);
const intervals={'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000,'1d':86400000};
const upstream='https://fapi.bitunix.com/api/v1/futures/market/kline';
const headers={'Content-Type':'application/json; charset=utf-8','Access-Control-Allow-Origin':origin,'Vary':'Origin','Access-Control-Allow-Methods':'GET, OPTIONS','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const response=(body,status=200,extra={})=>new Response(JSON.stringify(body),{status,headers:{...headers,...extra}});
function numeric(v){if(v===null||v===undefined||v==='')throw Error('Missing number');const n=Number(v);if(!Number.isFinite(n))throw Error('Invalid number');return n}
export function normalize(payload,step,now){
  if(payload?.code!==0||!Array.isArray(payload.data))throw Error('Upstream response rejected');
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
export function createHandler({fetcher=fetch,clock=Date.now,cache=null}={}){
  return async request=>{
    const url=new URL(request.url),o=request.headers.get('Origin');
    if(o&&o!==origin)return response({error:'Origin not allowed'},403);
    if(url.pathname!=='/history')return response({error:'Not found'},404);
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
    if(request.method!=='GET')return response({error:'Read-only GET'},405);
    const symbol=url.searchParams.get('symbol');
    if(!symbols.has(symbol)||[...url.searchParams.keys()].some(k=>k!=='symbol')||url.searchParams.getAll('symbol').length!==1)return response({error:'Unsupported request'},400);
    const asof=clock(),key=new Request(url.origin+'/history?symbol='+symbol);
    try{
      const cached=cache?await cache.match(key):null;
      if(cached){
        const p=await cached.json();
        if(p.schema==='ti-history-cache-1'&&p.symbol===symbol&&p.venue==='bitunix-futures-last'&&p.asof<=asof&&asof-p.asof<12000)return response(p);
      }
      const result={schema:'ti-history-cache-1',venue:'bitunix-futures-last',symbol,asof,frames:{},boundsIssues:{}};
      await Promise.all(Object.entries(intervals).map(async ([tf,step])=>{
        const q=new URLSearchParams({symbol,interval:tf,limit:'200',type:'LAST_PRICE'});
        const r=await fetcher(upstream+'?'+q,{method:'GET',redirect:'manual',headers:{Accept:'application/json'},signal:AbortSignal.timeout(8000)});
        if(!r.ok)throw Error('Upstream HTTP '+r.status);
        const p=normalize(await r.json(),step,asof);
        result.frames[tf]={code:0,data:p.data};result.boundsIssues[tf]=p.boundsIssues;
      }));
      if(cache){try{await cache.put(key,response(result,200,{'Cache-Control':'public, max-age=12'}))}catch{}}
      return response(result);
    }catch(e){return response({error:'Bitunix history unavailable or invalid',detail:String(e.message).slice(0,120)},502)}
  };
}
export default {fetch(request){return createHandler({cache:globalThis.caches?.default??null})(request)}};
