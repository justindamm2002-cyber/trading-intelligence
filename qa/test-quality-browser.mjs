import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {livePreviewResponse} from '../edge/live-preview.mjs';import {sessionSeeds} from '../edge/session-seed.mjs';
const {chromium}=createRequire(import.meta.url)('/tmp/ti-session-browser/node_modules/playwright');
const host='https://chart-first-worker-integration-trading-intelligence-history.justindamm2002.workers.dev',url=host+'/chart-live-preview/?session=1&quality=1';
const b=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox']});
try{
 const p=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
 let proxyCalls=0;const errors=[],unexpected=[],seeds=[],subscriptions=[];
 p.on('pageerror',e=>errors.push(e.message));await p.routeWebSocket('wss://fapi.bitunix.com/public/',ws=>ws.onMessage(m=>{const x=JSON.parse(m);if(x.op==='subscribe'){subscriptions.push(x.args);const s=x.args[0].symbol;ws.send(JSON.stringify({ch:'trade',symbol:s,data:[{t:new Date().toISOString(),p:s==='BTCUSDT'?'47000':'57',v:'0.01',s:'buy'}]}))}}));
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
  const actual=await p.evaluate(()=>data.frames['1m'].bars.map(x=>({t:x.t,h:x.h,l:x.l,o:x.o,c:x.c})));const expected=JSON.parse(sessionSeeds[s]).frames['1m'].data.slice(-1802);assert.equal(actual.length,expected.length);for(let i=0;i<actual.length;i++){assert.deepEqual(actual[i],{t:+expected[i].time,h:+expected[i].high,l:+expected[i].low,o:+expected[i].open,c:+expected[i].close})}
  await p.locator('#tabs button[data-tf="1m"]').click();const readout=await p.evaluate(()=>{const f=data.frames['1m'];const i=f.bars.findLastIndex(b=>b.boundsAdjusted);if(i<0)throw Error('missing real bounds case');const b=f.bars[i];offset=Math.min(f.bars.length-count,Math.max(0,f.bars.length-i-1));selectedCandle={tf:'1m',symbol:data.symbol,t:b.t};draw(f,context(f));return {label:$('readout').textContent,h:fmt(b.h),l:fmt(b.l),svg:$('chart').innerHTML}});assert(readout.label.includes('Original-H/L'));assert(readout.label.includes('H '+readout.h+' · L '+readout.l));assert(!/NaN|Infinity/.test(readout.svg));
  console.log('QUALITY_ARCHIVED_CHART_OK',s,JSON.stringify({frames:f,warn,readout:readout.label}));
 }
 assert.equal(seeds.length,2);assert.equal(proxyCalls,1);assert(subscriptions.some(a=>a.some(x=>x.ch==='trade'&&x.symbol==='SOLUSDT')));assert(subscriptions.some(a=>a.some(x=>x.ch==='trade'&&x.symbol==='BTCUSDT')));assert(subscriptions.every(a=>a.filter(x=>x.ch==='trade').length===1));assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
 console.log('QUALITY_BROWSER_OFFLINE_OK',JSON.stringify({seedRequests:seeds.length,simulated429Requests:proxyCalls,realMarketRequests:0,errors,unexpected}));
 await p.close();
}finally{await b.close()}
