import assert from 'node:assert/strict';
import {createHandler,normalize} from './worker.mjs';
const now=1797195780000, origin='https://justindamm2002-cyber.github.io', host='https://trading-intelligence-history.justindamm2002.workers.dev';
const steps={'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000,'1d':86400000,'1w':604800000};
let calls=0,mode='ok';const requested=[];
const mock=async input=>{
 const u=new URL(input);assert.equal(u.origin,'https://fapi.bitunix.com');assert.equal(u.pathname,'/api/v1/futures/market/kline');calls++;requested.push(u.searchParams.toString());
 if(mode==='429')return new Response('',{status:429});if(mode==='bad')return new Response('broken');
 if(mode==='big')return new Response('x'.repeat(262145));
 const s=steps[u.searchParams.get('interval')],end=Number(u.searchParams.get('endTime')),n=Number(u.searchParams.get('limit'));
 assert.equal(u.searchParams.get('type'),'LAST_PRICE');
 return new Response(JSON.stringify({code:0,data:Array.from({length:n},(_,i)=>({time:String(end-(n-i)*s),open:'100',high:'104',low:'99',close:'103',baseVol:'3'})).reverse()}));
};
const m=new Map(),cache={match:async k=>m.get(k.url)?.clone(),put:async(k,v)=>m.set(k.url,v.clone())};
const handler=createHandler({fetcher:mock,clock:()=>now,cache,sleep:async()=>{}});
const req=(path,headers={Origin:origin},method='GET')=>new Request(host+path,{headers,method});
const q='/kline?symbol=BTCUSDT&interval=1m&type=LAST_PRICE&limit=200&endTime=1797195720000';
let checks=0;async function test(name,fn){await fn();checks++;console.log('PASS '+name)}
await test('health announces new route',async()=>{const p=await (await handler(req('/health'))).json();assert.equal(p.kline,true);assert.equal(p.version,'06.5-kline-test')});
await test('legacy history six frames',async()=>{const r=await handler(req('/history?symbol=BTCUSDT'));assert.equal(r.status,200);const p=await r.json();assert.equal(p.schema,'ti-history-cache-1');assert.equal(Object.keys(p.frames).length,6);assert(Object.values(p.frames).every(f=>f.data.length===200))});
await test('legacy history cache',async()=>{const n=calls;assert.equal((await handler(req('/history?symbol=BTCUSDT'))).status,200);assert.equal(calls,n)});
await test('legacy depth unchanged',async()=>{const r=await handler(req('/history-depth?symbol=SOLUSDT'));assert.equal(r.status,200);const p=await r.json();assert.equal(p.frames['1m'].data.length,800);assert.equal(p.frames['5m'].data.length,600)});
await test('legacy options',async()=>{assert.equal((await handler(req('/history',{},'OPTIONS'))).status,204)});
await test('legacy invalid origin and route',async()=>{assert.equal((await handler(req('/history?symbol=BTCUSDT',{Origin:'https://example.com'}))).status,403);assert.equal((await handler(req('/unknown'))).status,404)});
await test('new route exact original response and cors',async()=>{const r=await handler(req(q));assert.equal(r.status,200);assert.equal(r.headers.get('Access-Control-Allow-Origin'),origin);assert.equal((await r.json()).data.length,200)});
await test('canonical cache reuse',async()=>{const n=calls;const rev='/kline?'+q.split('?')[1].split('&').reverse().join('&');assert.equal((await handler(req(rev))).status,200);assert.equal(calls,n)});
await test('weekly offset and short final page',async()=>{const r=await handler(req('/kline?symbol=SOLUSDT&interval=1w&endTime=1796601600000&limit=43'));assert.equal(r.status,200);assert.equal((await r.json()).data.length,43)});
await test('validation rejects requests without upstream calls',async()=>{const n=calls;for(const x of [q+'&symbol=SOLUSDT',q+'&url=https://example.com',q.replace('BTCUSDT','ETHUSDT'),q.replace('1m','1M'),q.replace('200&','201&'),q.replace('LAST_PRICE','MARK_PRICE'),q.replace('1797195720000','1797195720001')])assert.equal((await handler(req(x))).status,400);assert.equal((await handler(req(q,{}))).status,403);assert.equal((await handler(req(q,{Origin:origin},'POST'))).status,405);assert.equal(n,calls)});
await new Promise(r=>setTimeout(r,1100));
await test('bad and oversized payload',async()=>{mode='bad';assert.equal((await handler(req(q.replace('BTCUSDT','SOLUSDT')))).status,502);mode='big';assert.equal((await handler(req(q.replace('BTCUSDT','SOLUSDT')))).status,502)});
await test('per isolate budget',async()=>{mode='ok';assert.equal((await handler(req(q.replace('BTCUSDT','SOLUSDT')))).status,200);assert.equal((await handler(req(q.replace('endTime=1797195720000','endTime=1797195660000')))).status,200);const n=calls;const r=await handler(req(q.replace('endTime=1797195720000','endTime=1797195600000')));assert.equal(r.status,429);assert.equal(calls,n)});
for(const code of [429,10005,10006]){
 await test('rate limit '+code+' cooldown without extra upstream calls',async()=>{
   const {handleKline}=await import('./proxy-kline.mjs?test='+code);
   let count=0;const f=async (url,options)=>{count++;assert.equal(options.redirect,'manual');return code===429?new Response('',{status:429}):new Response(JSON.stringify({code,msg:'too many requests'}))};
   const r=await handleKline(req(q),f,null,now);assert.equal(r.status,429);assert.equal(r.headers.get('Retry-After'),'30');
   const r2=await handleKline(req(q.replace('BTCUSDT','SOLUSDT')),f,null,now);assert.equal(r2.status,429);assert.equal(count,1);
 });
}
await test('upstream redirect refused',async()=>{const {handleKline}=await import('./proxy-kline.mjs?redirect');const r=await handleKline(req(q),async(u,o)=>{assert.equal(o.redirect,'manual');return new Response('',{status:302,headers:{Location:'https://example.com'}})},null,now);assert.equal(r.status,502)});
await test('repeated 429 exponential cooldown, upstream Retry-After and success reset',async()=>{
 const {handleKline}=await import('./proxy-kline.mjs?backoff');
 const realNow=Date.now;let time=now,calls=0,kind='429';
 Date.now=()=>time;
 const f=async()=>{calls++;return kind==='ok'?new Response(JSON.stringify({code:0,data:[]})):kind==='hint'?new Response('',{status:429,headers:{'Retry-After':'1200'}}):kind==='date'?new Response('',{status:429,headers:{'Retry-After':new Date(time+1800000).toUTCString()}}):new Response('',{status:429})};
 try{
  let r=await handleKline(req(q),f,null,time);assert.equal(r.headers.get('Retry-After'),'30');assert.equal(calls,1);
  time+=30000;r=await handleKline(req(q),f,null,time);assert.equal(r.headers.get('Retry-After'),'60');assert.equal(calls,2);
  time+=59000;r=await handleKline(req(q),f,null,time);assert.equal(r.headers.get('Retry-After'),'1');assert.equal(calls,2);
  time+=1000;kind='hint';r=await handleKline(req(q),f,null,time);assert.equal(r.headers.get('Retry-After'),'1200');assert.equal(calls,3);
  time+=1200000;kind='date';r=await handleKline(req(q),f,null,time);assert.equal(r.headers.get('Retry-After'),'1800');assert.equal(calls,4);
  time+=1800000;kind='ok';r=await handleKline(req(q),f,null,time);assert.equal(r.status,200);assert.equal(calls,5);
  time+=1000;kind='429';r=await handleKline(req(q),f,null,time);assert.equal(r.headers.get('Retry-After'),'30');assert.equal(calls,6);
 }finally{Date.now=realNow}
});
await test('preview same-origin only, cache retains original timestamp',async()=>{
 const {handleKline}=await import('./proxy-kline.mjs?preview-origin');
 const preview='https://chart-first-worker-integration-trading-intelligence-history.justindamm2002.workers.dev';
 const reqP=(h)=>new Request(preview+q,{headers:h});let count=0;const f=async()=>{count++;return new Response(JSON.stringify({code:0,data:[]}))};
 const store=new Map(),c={match:async k=>store.get(k.url)?.clone(),put:async(k,v)=>store.set(k.url,v.clone())};
 assert.equal((await handleKline(reqP({'Sec-Fetch-Site':'cross-site'}),f,c,now)).status,403);
 assert.equal((await handleKline(reqP({Origin:'https://example.com','Sec-Fetch-Site':'same-origin'}),f,c,now)).status,403);
 const r=await handleKline(reqP({'Sec-Fetch-Site':'same-origin'}),f,c,now);assert.equal(r.status,200);assert.equal(r.headers.get('X-TI-Kline-AsOf'),String(now));
 const cached=await handleKline(reqP({Origin:preview}),f,c,now+1000);assert.equal(cached.headers.get('X-TI-Kline-AsOf'),String(now));assert.equal(count,1);
});
console.log('SUMMARY '+checks+' checks passed');
