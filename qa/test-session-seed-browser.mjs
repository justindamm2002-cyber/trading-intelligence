import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {livePreviewResponse} from '../edge/live-preview.mjs';
const {chromium}=createRequire(import.meta.url)('/tmp/ti-session-browser/node_modules/playwright');
const host='https://chart-first-worker-integration-trading-intelligence-history.justindamm2002.workers.dev',url=host+'/chart-live-preview/?session=1';
const b=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox']});
try{
 const p=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
 let proxyCalls=0;const errors=[],unexpected=[],seeds=[];
 p.on('pageerror',e=>errors.push(e.message));await p.routeWebSocket('wss://fapi.bitunix.com/public/',ws=>ws.close());
 await p.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==host){unexpected.push(u.href);return r.abort()}
  if(u.pathname==='/chart-live-preview/'||u.pathname.startsWith('/chart-live-preview/seed/')){const res=livePreviewResponse(new Request(u.href));assert.equal(res.status,200);if(u.pathname.includes('/seed/'))seeds.push(u.pathname);return r.fulfill({status:200,contentType:res.headers.get('Content-Type'),body:await res.text()})}
  if(u.pathname==='/kline'){proxyCalls++;return r.fulfill({status:429,contentType:'application/json',headers:{'Retry-After':'120'},body:JSON.stringify({error:'simulated quota stop',code:10006})})}
  if(u.pathname.includes('annotations-')||u.pathname.endsWith('favicon.ico'))return r.fulfill({status:404,body:''});
  unexpected.push(u.href);return r.abort()
 });
 await p.goto(url,{waitUntil:'domcontentloaded'});
 for(const s of ['SOLUSDT','BTCUSDT']){
  if(s==='BTCUSDT')await p.locator('#market').selectOption(s);
  await p.waitForFunction(s=>data.symbol===s&&Object.keys(data.frames).length===9&&$('liveContent').style.display!=='none'&&$('depthStatus').textContent.startsWith('Sitzung gestoppt:'),s,{timeout:25000});
  const f=await p.evaluate(()=>Object.fromEntries(Object.entries(data.frames).map(([t,f])=>[t,{n:f.n,ema200:f.ema200,closeTime:(f.restEnd??f.end)+1}])));
  assert.equal(f['1m'].n,1802);assert.equal(f['5m'].n,808);assert.equal(f['1h'].n,216);assert.equal(f['1w'].n,200);assert(f['3m'].n>=600&&f['10m'].n>=403);
  await p.locator('#tabs button[data-tf="1h"]').click();const warn=await p.locator('#staleBanner').textContent();assert.match(warn,/Historie 216\/600/);
  console.log('REAL_ARCHIVED_SEED_CHART_OK',s,JSON.stringify({frames:f,warn}));
 }
 assert.equal(seeds.length,2);assert.equal(proxyCalls,1);assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
 console.log('SESSION_REAL_ARCHIVE_OFFLINE_OK',JSON.stringify({seedRequests:seeds.length,simulated429Requests:proxyCalls,realMarketRequests:0,errors,unexpected}));
 await p.close();
}finally{await b.close()}
