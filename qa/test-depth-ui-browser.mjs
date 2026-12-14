import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {livePreviewResponse} from '../edge/live-preview.mjs';import {deepSeeds} from '../edge/session-deep-seed.mjs';
const require=createRequire(import.meta.url);const {chromium}=require(process.env.TI_PLAYWRIGHT_PATH||'/tmp/ti-session-browser/node_modules/playwright');
const host='https://chart-first-worker-integration-trading-intelligence-history.justindamm2002.workers.dev',url=host+'/chart-live-preview/?session=1&quality=1&depth=1&ui=1',T=Date.UTC(2026,11,14,16,25,5);
const r=livePreviewResponse(new Request(url));assert.equal(r.headers.get('X-TI-Preview'),'session-quality-v2-depth-ui');
const original=await r.text(),html=original.replace("createSessionHistory({storage:sessionStorageRef,endpoint:location.origin+'/kline'})","createSessionHistory({storage:sessionStorageRef,endpoint:location.origin+'/kline',spacing:5})").replace('sessionMode?15000:60000','sessionMode?2000:60000');assert.notEqual(original,html);
const step={'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000,'1d':86400000,'1w':604800000},frames=['1m','3m','5m','10m','15m','1h','4h','1d','1w'];
const archive=Object.fromEntries(Object.entries(deepSeeds).map(([s,j])=>[s,JSON.parse(j)])),maps=Object.fromEntries(Object.entries(archive).map(([s,p])=>[s,Object.fromEntries(Object.entries(p.frames).map(([t,f])=>[t,new Map(f.data.map(x=>[+x.time,x]))]))]));
const b=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox']});
try {
 const p=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
 await p.clock.install({time:new Date(T)});
 const errors=[],unexpected=[],calls=[],sub=[],seedReads=[];let reject=false;
 p.on('pageerror',e=>errors.push(e.message));
 await p.routeWebSocket('wss://fapi.bitunix.com/public/',ws=>ws.onMessage(m=>{const x=JSON.parse(m);if(x.op==='subscribe'){const s=x.args[0].symbol;sub.push(s);void p.evaluate(()=>Date.now()).then(now=>{try{ws.send(JSON.stringify({symbol:s,ch:'market_kline_1min',ts:now,data:{o:s==='BTCUSDT'?'47000':'57',h:s==='BTCUSDT'?'47001':'57.01',l:s==='BTCUSDT'?'46999':'56.99',c:s==='BTCUSDT'?'47000':'57',b:'100'}}));ws.send(JSON.stringify({ch:'trade',symbol:s,data:[{t:new Date(now).toISOString(),p:s==='BTCUSDT'?'47000':'57',v:'1',s:'buy'}]}))}catch{}})}}));
 await p.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==host){unexpected.push(u.href);return r.abort()}
  if(u.pathname==='/chart-live-preview/')return r.fulfill({status:200,contentType:'text/html',body:html});
  if(u.pathname.startsWith('/chart-live-preview/deep-seed/')||u.pathname.startsWith('/chart-live-preview/seed/')){seedReads.push(u.pathname);const res=livePreviewResponse(new Request(u.href));return r.fulfill({status:res.status,contentType:res.headers.get('Content-Type'),body:await res.text()})}
  if(u.pathname==='/kline'){const s=u.searchParams.get('symbol'),t=u.searchParams.get('interval'),end=+u.searchParams.get('endTime'),d=step[t];assert(d);calls.push({s,t,end});if(reject)return r.fulfill({status:429,contentType:'application/json',headers:{'Retry-After':'120'},body:JSON.stringify({error:'simulated 429',code:10006})});
   const last=archive[s].frames[t].data.at(-1),v=+last.close;
   const data=Array.from({length:200},(_,i)=>{const time=end-(200-i)*d;return maps[s][t].get(time)??{symbol:s,type:'LAST_PRICE',time,open:String(v),close:String(v),high:String(v*1.0001),low:String(v*.9999),baseVol:'1.01',quoteVol:String(v*1.01)}});
   return r.fulfill({status:200,contentType:'application/json',headers:{'X-TI-Kline-AsOf':String(end+2000)},body:JSON.stringify({code:0,data})})}
  if(u.pathname.includes('annotations-')||u.pathname.endsWith('favicon.ico'))return r.fulfill({status:404,body:''});unexpected.push(u.href);return r.abort();
 });
 const ready=async s=>p.waitForFunction(s=>data.symbol===s&&Object.keys(data.frames).length===9&&$('liveContent').style.display!=='none'&&$('depthStatus').textContent.includes('synchronisiert'),s,{timeout:25000});
 await p.goto(url,{waitUntil:'domcontentloaded'});
 for(const s of ['SOLUSDT','BTCUSDT']){
  if(s==='BTCUSDT')await p.locator('#market').selectOption(s);
  await ready(s);
  const a=await p.evaluate(()=>Object.fromEntries(Object.entries(data.frames).map(([t,f])=>[t,{n:f.n,ema:f.ema200,close:(f.restEnd??f.end)+1}])));assert(a['1h'].n>=600);assert(a['4h'].n>=(s==='BTCUSDT'?600:405));assert(Object.values(a).every(f=>f.n>=200&&Number.isFinite(f.ema)));
  for(const tf of frames){await p.locator('#tabs button[data-tf="'+tf+'"]').click();const x=await p.evaluate(()=>({symbol:data.symbol,tf,chart:$('chart').innerHTML,rsi:$('rsiChart').innerHTML,macd:$('macdChart').innerHTML,displayOnly:!!data.displayOnly,overflow:document.documentElement.scrollWidth>innerWidth+1,chartWidth:$('chart').getBoundingClientRect().width,profile:Array.isArray(data.frames[tf].profile.bins)}));assert.equal(x.symbol,s);assert.equal(x.tf,tf);assert(!/NaN|Infinity/.test(x.chart+x.rsi+x.macd));assert(x.rsi.includes('data-period="14"'));assert(x.macd.includes('<path'));assert(x.chartWidth>=280);assert(!x.overflow);assert(x.profile);if(x.displayOnly&&x.chart.includes('data-profile-bin'))assert(x.chart.includes('data-profile-state="historical"'));}
  await p.locator('#tabs button[data-tf="1m"]').click();const mark=await p.evaluate(()=>context(data.frames['1m']).higher.flatMap(z=>z.limitedOrigins??[]));assert(mark.length>0,'limited HTF origins must not be hidden');
  console.log('DEPTH_MOBILE_MARKET_OK',s,JSON.stringify({frames:a,limited:mark}));if(s==='BTCUSDT'){await p.evaluate(()=>scrollTo(0,0));const layout=await p.evaluate(()=>({chartTop:$('chart').getBoundingClientRect().top,chartBottom:$('chart').getBoundingClientRect().bottom,rsiBottom:$('rsiChart').getBoundingClientRect().bottom,macdBottom:$('macdChart').getBoundingClientRect().bottom,navTop:document.querySelector('.mobileNav').getBoundingClientRect().top,viewport:innerHeight}));console.log('DEPTH_UI_LAYOUT',JSON.stringify(layout));assert(layout.macdBottom<=layout.navTop+2,'MACD pane must fit above mobile navigation in default view');console.log('DEPTH_UI_SCREENSHOT_JPEG '+(await p.screenshot({type:'jpeg',quality:55})).toString('base64'));}
 }

 await p.locator('#navLayers').click();assert(await p.locator('#layerPanel').evaluate(e=>e.open));
 await p.locator('#allLayers').click();assert(await p.evaluate(()=>Object.values(flags).every(Boolean)));
 await p.evaluate(()=>{const i=toggleInputs.get('ema200');i.checked=false;i.dispatchEvent(new Event('change'))});
 await p.locator('#focus').click();assert.equal(await p.evaluate(()=>flags.ema200),false);
 await p.locator('#detail').click();assert.equal(await p.evaluate(()=>flags.ema200),false);
 await p.evaluate(()=>{const f=data.frames[tf];data.analysisHistorical=true;draw(f,context(f));if(!$('chartViewNotice').textContent.includes('Keine Live-Signale'))throw Error('missing historical notice');data.analysisHistorical=false;draw(f,context(f))});
 await p.locator('#tabs button[data-tf="15m"]').click();await p.waitForFunction(()=>!document.getElementById('candleClock').hidden&&/^\d{2}:\d{2}$/.test(document.getElementById('candleClockValue').textContent),null,{timeout:5000});
 await p.locator('#left').click();assert(await p.evaluate(()=>offset>0&&!$('chartViewNotice').hidden&&!$('chart').innerHTML.includes('data-profile-bin')));
 await p.locator('#reset').click();assert.equal(await p.evaluate(()=>offset),0);
 await p.locator('#navChart').click();assert(await p.locator('#chart').isVisible());
 if(process.env.TI_QA_SCREENSHOT)await p.screenshot({path:process.env.TI_QA_SCREENSHOT,fullPage:true});
 const before=calls.length;await p.reload({waitUntil:'domcontentloaded'});await ready('SOLUSDT');assert.equal(await p.evaluate(()=>flags.ema200),false);const warm=calls.length-before;assert(warm<=2,'warm reload must not refetch all native history: '+warm);
 const first=await p.evaluate(()=>data.frames['1m'].end+1);
 await p.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))});const hidden=calls.length;
 await p.clock.fastForward(8*60000);assert.equal(calls.length,hidden,'hidden session initiated requests');
 await p.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});document.dispatchEvent(new Event('visibilitychange'))});
 await p.waitForFunction(first=>data.frames['1m'].end+1>first&&$('depthStatus').textContent.includes('synchronisiert'),first,{timeout:25000});
 const resumed=await p.evaluate(()=>({close:data.frames['1m'].end+1,n:data.frames['1h'].n,missing:data.frames['1m'].bars.some((x,i,a)=>i&&x.t-a[i-1].t!==60000)}));assert(resumed.close>first);assert.equal(resumed.missing,false);assert(resumed.n>=600);
 await p.locator('#tabs button[data-tf="4h"]').click();const preDepth=calls.length;await p.locator('#moreHistory').click();await p.waitForFunction(()=>$('depthStatus').textContent.includes('ältere Kerzen ergänzt'),null,{timeout:25000});assert.equal(calls.length-preDepth,1);assert((await p.evaluate(()=>data.frames['4h'].n))>=600);
 reject=true;await p.locator('#tabs button[data-tf="1d"]').click();const preReject=calls.length;await p.locator('#moreHistory').click();await p.waitForFunction(()=>$('depthStatus').textContent.startsWith('Sitzung gestoppt:'),null,{timeout:25000});assert.equal(calls.length-preReject,1);assert((await p.evaluate(()=>data.frames['1h'].n))>=600);
 const stop=calls.length;await p.clock.fastForward(3*60000);assert.equal(calls.length,stop,'429 followed by automatic retry');assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);assert(sub.includes('BTCUSDT')&&sub.includes('SOLUSDT'));
 console.log('DEPTH_UI_BROWSER_SESSION_OK',JSON.stringify({allFrames:18,requests:calls.length,warmReloadRequests:warm,resumed,onePageDeepening:true,quotaStop:true,realMarketRequests:0,errors,unexpected}));
 await p.close();
}finally{await b.close()}
