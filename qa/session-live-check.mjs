import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {livePreviewResponse} from '../edge/live-preview.mjs';
const {chromium}=createRequire(import.meta.url)('/tmp/ti-session-browser/node_modules/playwright');
const host='https://chart-first-worker-integration-trading-intelligence-history.justindamm2002.workers.dev',url=host+'/chart-live-preview/?session=1';
const digest=s=>createHash('sha256').update(s).digest('hex');
const remote=await fetch(url,{signal:AbortSignal.timeout(10000),cache:'no-store',redirect:'error'});
const remoteText=await remote.text(),local=await livePreviewResponse(new Request(url)).text();
console.log('SESSION_HOSTED',JSON.stringify({http:remote.status,version:remote.headers.get('X-TI-Preview'),expected:digest(local),actual:digest(remoteText)}));
assert.equal(remote.status,200);assert.equal(remote.headers.get('X-TI-Preview'),'session-on-demand-v1');assert.equal(digest(remoteText),digest(local),'new preview not actually deployed');
const b=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox']});
const api='https://fapi.bitunix.com/api/v1/futures/market/kline';
try{
 const p=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
 const received=[],failed=[],errors=[],calls=[],rejected=[];
 p.on('response',async r=>{if(r.url().startsWith(api)){const rec={url:r.url(),status:r.status(),cors:(await r.allHeaders())['access-control-allow-origin']??null};received.push(rec);console.log('SESSION_HTTP',JSON.stringify(rec));}});
 p.on('requestfailed',r=>{if(r.url().startsWith(api)){const item={url:r.url(),error:r.failure()?.errorText};failed.push(item);console.log('SESSION_REQUEST_FAILED',JSON.stringify(item))}});
 p.on('pageerror',e=>{errors.push(e.message);console.log('SESSION_PAGE_ERROR',e.message)});
 let mode='probe';
 await p.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.origin===host&&u.pathname==='/chart-live-preview/'){
   if(mode==='probe')return r.fulfill({status:200,contentType:'text/html',body:'<!doctype html><title>One REST connectivity probe</title>'});
   return r.fulfill({status:200,contentType:'text/html',body:remoteText});
  }
  if(u.origin==='https://fapi.bitunix.com'&&u.pathname==='/api/v1/futures/market/kline'){
   if((mode==='probe'&&calls.length>=1)||calls.length>=77||received.some(x=>x.status>=400)||failed.length){rejected.push(u.href);return r.abort()}
   calls.push({mode,symbol:u.searchParams.get('symbol'),tf:u.searchParams.get('interval'),at:Date.now()});return r.continue();
  }
  if(u.origin===host&&(u.pathname.includes('annotations-')||u.pathname.endsWith('favicon.ico')))return r.fulfill({status:404,body:''});
  rejected.push(u.href);return r.abort();
 });
 await p.goto(url,{waitUntil:'domcontentloaded'});
 // Exactly one direct same-origin browser request. No fallback or automatic retry.
 const probe=await p.evaluate(async api=>{try{const u=new URL(api),end=Math.floor((Date.now()-2000)/60000)*60000;u.search=new URLSearchParams({symbol:'SOLUSDT',interval:'1m',type:'LAST_PRICE',endTime:String(end),limit:'200'});const r=await fetch(u.href,{signal:AbortSignal.timeout(10000),cache:'no-store',redirect:'error',headers:{Accept:'application/json'}});const payload=await r.json();return {status:r.status,code:payload.code,n:payload.data?.length??0}}catch(e){return {error:e.name+': '+e.message}}},api);
 console.log('SESSION_DIRECT_PROBE',JSON.stringify({probe,received,failed}));
 assert.equal(probe.status,200,'Direct browser transport unverified');assert.equal(probe.code,0);assert(probe.n>=180);
 await new Promise(r=>setTimeout(r,2000));
 mode='chart';
 await p.goto(url,{waitUntil:'domcontentloaded'});
 for(const s of ['SOLUSDT','BTCUSDT']){
  if(s==='BTCUSDT')await p.locator('#market').selectOption(s);
  // Race successful chart load vs actual session error, rather than waiting/retrying after upstream rejection.
  const result=await p.waitForFunction(s=>{
   const progress=$('depthStatus').textContent;
   if(progress.startsWith('Sitzung gestoppt:'))return {error:progress};
   if(data.symbol===s&&Object.keys(data.frames).length===9&&$('liveContent').style.display!=='none'&&progress.includes('synchronisiert')){
    return {symbol:s,frames:Object.fromEntries(Object.entries(data.frames).map(([t,f])=>[t,{n:f.n,ema200:f.ema200,closeTime:(f.restEnd??f.end)+1}])),warnings:$('staleBanner').textContent,quote:$('liveQuote').textContent};
   }
   return false;
  },s,{timeout:210000});
  const resultData=await result.jsonValue();console.log('SESSION_LIVE_CHART',JSON.stringify(resultData));assert(!resultData.error,resultData.error);
  assert.equal(Object.keys(resultData.frames).length,9);assert(resultData.frames['1m'].n>=1800);assert(resultData.frames['3m'].n>=600);assert(resultData.frames['10m'].n>=600);
  assert(Object.entries(resultData.frames).every(([t,f])=>t==='1w'&&f.n<200?f.ema200===null:f.n>=200&&Number.isFinite(f.ema200)));
 }
 console.log('SESSION_LIVE_STARTUP_OK',JSON.stringify({marketRequests:calls.length,errors,failed,rejected}));
 assert(!errors.length&&!failed.length&&!rejected.length);
 await p.close();
}finally{await b.close()}
