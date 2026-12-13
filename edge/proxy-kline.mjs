// Read-only bounded pagination for the existing history worker.
const ORIGIN='https://justindamm2002-cyber.github.io';
const PREVIEW='https://chart-first-worker-integration-trading-intelligence-history.justindamm2002.workers.dev';
const UPSTREAM='https://fapi.bitunix.com/api/v1/futures/market/kline';
const STEPS={'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000,'1d':86400000,'1w':604800000};
const ALLOWED=new Set(['symbol','interval','type','endTime','limit']);
const response=(body,status=200,extra={})=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Access-Control-Allow-Origin':ORIGIN,'Vary':'Origin','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...extra}});
// Best-effort per-isolate upstream budget, NOT a global rate limiter or authentication.
let recent=[],active=0,cooldownUntil=0,rateFailures=0;
function rateLimit(headers,code){const now=Date.now(),v=headers.get('Retry-After')?.trim()??'';let hint=0;if(/^\d+$/.test(v)){const n=Number(v);if(Number.isSafeInteger(n))hint=n}else if(v){const t=Date.parse(v);if(Number.isFinite(t))hint=Math.max(0,Math.ceil((t-now)/1000))}rateFailures=Math.min(rateFailures+1,6);const seconds=Math.max(hint,Math.min(600,30*2**(rateFailures-1)));cooldownUntil=Math.max(cooldownUntil,now+seconds*1000);return response({error:'upstream rate limited',...(code?{code}:{})},429,{'Retry-After':String(Math.ceil((cooldownUntil-now)/1000))})}
export async function handleKline(request,fetcher=fetch,cache=null,now=Date.now()){
 const u=new URL(request.url),p=u.searchParams;
 if(u.pathname!=='/kline')return response({error:'not found'},404);
 const origin=request.headers.get('Origin');
 const previewSameOrigin=u.origin===PREVIEW&&(origin===PREVIEW||(!origin&&request.headers.get('Sec-Fetch-Site')==='same-origin'));
 if(origin!==ORIGIN&&!previewSameOrigin)return response({error:'origin not allowed'},403);
 if(request.method!=='GET')return response({error:'GET only'},405,{'Allow':'GET'});
 for(const k of p.keys())if(!ALLOWED.has(k)||p.getAll(k).length!==1)return response({error:'invalid parameters'},400);
 const symbol=p.get('symbol'),tf=p.get('interval'),step=STEPS[tf],type=p.get('type')??'LAST_PRICE',limit=Number(p.get('limit')??'200');
 const endRaw=p.get('endTime'),end=endRaw===null?null:Number(endRaw),offset=tf==='1w'?345600000:0;
 if(!['BTCUSDT','SOLUSDT'].includes(symbol)||!Object.hasOwn(STEPS,tf)||type!=='LAST_PRICE'||!Number.isInteger(limit)||limit<1||limit>200||(end!==null&&(!/^\d+$/.test(endRaw)||!Number.isSafeInteger(end)||end<=0||end>now+5000||(end-offset)%step!==0)))return response({error:'invalid request'},400);
 const q=new URLSearchParams({symbol,interval:tf,type,limit:String(limit)});
 if(end!==null)q.set('endTime',String(end));
 const key=new URL('/kline',u.origin);key.search=q.toString();if(end===null)key.searchParams.set('_bucket',String(Math.floor((now-offset)/step)));
 const cacheKey=new Request(key.toString());
 if(cache)try{const hit=await cache.match(cacheKey);if(hit)return hit}catch{}
 const current=Date.now();
 if(current<cooldownUntil)return response({error:'upstream rate limited; retry later'},429,{'Retry-After':String(Math.max(1,Math.ceil((cooldownUntil-current)/1000)))});
 recent=recent.filter(t=>current-t<1000);
 if(recent.length>=4||active>=4)return response({error:'upstream budget; retry later'},429,{'Retry-After':'1'});
 recent.push(current);active++;

 try{
  const upstream=await fetcher(UPSTREAM+'?'+q.toString(),{method:'GET',redirect:'manual',headers:{Accept:'application/json'},signal:AbortSignal.timeout(6000)});
  if(upstream.status===429)return rateLimit(upstream.headers);
  if(!upstream.ok)return response({error:'upstream HTTP '+upstream.status},502);
  const reader=upstream.body.getReader(),chunks=[];let size=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>262144){await reader.cancel();return response({error:'upstream response too large'},502)}chunks.push(value)}}finally{reader.releaseLock()}
  const buf=new Uint8Array(size);let pos=0;for(const c of chunks){buf.set(c,pos);pos+=c.byteLength}const payload=JSON.parse(new TextDecoder().decode(buf));
  if([10005,10006].includes(payload?.code))return rateLimit(upstream.headers,payload.code);
  if(payload?.code!==0||!Array.isArray(payload.data)||payload.data.length>limit)return response({error:'upstream payload invalid'},502);
  rateFailures=0;
  const out=response(payload,200,{'Cache-Control':'public, max-age='+ (end===null?10:60),'X-TI-Kline-AsOf':String(now)});
  if(cache)try{await cache.put(cacheKey,out.clone())}catch{}
  return out;
 }catch(e){return response({error:'upstream unavailable',stage:e?.name==='TimeoutError'?'timeout':'fetch-or-decode'},502)}finally{active--}
}
