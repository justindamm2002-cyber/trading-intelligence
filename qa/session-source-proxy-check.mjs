import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {livePreviewResponse} from '../edge/live-preview.mjs';
const {chromium}=createRequire(import.meta.url)('/tmp/ti-session-browser/node_modules/playwright');
const host='https://chart-first-worker-integration-trading-intelligence-history.justindamm2002.workers.dev',url=host+'/chart-live-preview/?session=1';
const digest=s=>createHash('sha256').update(s).digest('hex');
const remote=await fetch(url,{signal:AbortSignal.timeout(10000),cache:'no-store',redirect:'error'}),remoteText=await remote.text(),html=await livePreviewResponse(new Request(url)).text();
console.log('SESSION_PROXY_SOURCE_AND_HOST',JSON.stringify({http:remote.status,version:remote.headers.get('X-TI-Preview'),sourceHash:digest(html),hostHash:digest(remoteText),sameSource:digest(html)===digest(remoteText),note:'Browser document fulfilled from checked-out source; market requests use real existing same-origin proxy. This is not hosted UI acceptance.'}));
assert.equal(remote.status,200);assert.equal(livePreviewResponse(new Request(url)).headers.get('X-TI-Preview'),'session-on-demand-v2-proxy');
const b=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox']});
try{
 const p=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
 const received=[],failed=[],errors=[],calls=[],rejected=[];
 p.on('response',async r=>{if(r.url().startsWith(host+'/kline?')){const rec={url:r.url(),status:r.status(),stamp:(await r.allHeaders())['x-ti-kline-asof']??null};if(r.status()!==200)try{rec.detail=(await r.text()).slice(0,250)}catch{}received.push(rec);console.log('SESSION_PROXY_HTTP',JSON.stringify(rec));}});
 p.on('requestfailed',r=>{if(r.url().startsWith(host+'/kline?')){const item={url:r.url(),error:r.failure()?.errorText};failed.push(item);console.log('SESSION_PROXY_FAILED',JSON.stringify(item))}});
 p.on('pageerror',e=>{errors.push(e.message);console.log('SESSION_PAGE_ERROR',e.message)});
 await p.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.origin===host&&u.pathname==='/chart-live-preview/')return r.fulfill({status:200,contentType:'text/html',body:html});
  if(u.origin===host&&u.pathname==='/kline'){
   if(calls.length>=80||received.some(x=>x.status>=400)||failed.length){rejected.push(u.href);return r.abort()}
   calls.push({symbol:u.searchParams.get('symbol'),tf:u.searchParams.get('interval'),at:Date.now()});return r.continue();
  }
  if(u.origin===host&&(u.pathname.includes('annotations-')||u.pathname.endsWith('favicon.ico')))return r.fulfill({status:404,body:''});
  rejected.push(u.href);return r.abort();
 });
 await p.goto(url,{waitUntil:'domcontentloaded'});
 for(const s of ['SOLUSDT','BTCUSDT']){
  const start=Date.now();if(s==='BTCUSDT')await p.locator('#market').selectOption(s);
  const result=await p.waitForFunction(s=>{
   const progress=$('depthStatus').textContent;
   if(progress.startsWith('Sitzung gestoppt:'))return {error:progress};
   if(data.symbol===s&&Object.keys(data.frames).length===9&&$('liveContent').style.display!=='none'&&progress.includes('synchronisiert')){
    return {symbol:s,frames:Object.fromEntries(Object.entries(data.frames).map(([t,f])=>[t,{n:f.n,ema200:f.ema200,closeTime:(f.restEnd??f.end)+1}])),warnings:$('staleBanner').textContent,quote:$('liveQuote').textContent};
   }
   return false;
  },s,{timeout:210000});
  const resultData=await result.jsonValue();console.log('SESSION_PROXY_LIVE_CHART',JSON.stringify({...resultData,elapsedMs:Date.now()-start}));assert(!resultData.error,resultData.error);
  assert.equal(Object.keys(resultData.frames).length,9);assert(resultData.frames['1m'].n>=1800);assert(resultData.frames['3m'].n>=600);assert(resultData.frames['10m'].n>=600);
  assert(Object.entries(resultData.frames).every(([t,f])=>t==='1w'&&f.n<200?f.ema200===null:f.n>=200&&Number.isFinite(f.ema200)));
  assert(Date.now()-resultData.frames['1m'].closeTime<=120000,'stale final 1m close');
 }
 const before=await p.evaluate(()=>(data.frames['1m'].restEnd??data.frames['1m'].end)+1);
 const progression=await p.waitForFunction(before=>{const progress=$('depthStatus').textContent;if(progress.startsWith('Sitzung gestoppt:'))return {error:progress};const f=data.frames['1m'],close=(f.restEnd??f.end)+1;if(close>before)return {close,quote:$('liveQuote').textContent};return false},before,{timeout:120000});
 const updated=await progression.jsonValue();console.log('SESSION_PROXY_MINUTE_ADVANCE',JSON.stringify(updated));assert(!updated.error,updated.error);assert(updated.close>before);
 console.log('SESSION_PROXY_LIVE_STARTUP_OK',JSON.stringify({marketRequests:calls.length,errors,failed,rejected}));
 assert(!errors.length&&!failed.length&&!rejected.length);
 await p.close();
}finally{await b.close()}
