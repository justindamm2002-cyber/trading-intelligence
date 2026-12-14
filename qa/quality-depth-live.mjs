import assert from 'node:assert/strict';import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('/tmp/ti-session-browser/node_modules/playwright');
const host='https://chart-first-worker-integration-trading-intelligence-history.justindamm2002.workers.dev',url=host+'/chart-live-preview/?session=1&quality=1&depth=1',frames=['1m','3m','5m','10m','15m','1h','4h','1d','1w'];
const b=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox']});
const requests=[],responses=[],errors=[],failed=[],markets=[];let stop=null,blocked=0;
try{
 const p=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
 p.on('pageerror',e=>{errors.push(e.message);stop??='browser error'});
 p.on('response',async r=>{if(r.url().startsWith(host+'/kline?')){const v={url:r.url(),status:r.status()};responses.push(v);if(r.status()!==200){stop??='REST HTTP '+r.status();try{v.detail=(await r.text()).slice(0,200)}catch{}}console.log('DEPTH_LIVE_HTTP '+JSON.stringify(v))}});
 p.on('requestfailed',r=>{if(r.url().startsWith(host+'/kline?')){failed.push({url:r.url(),error:r.failure()?.errorText});stop??='request failed'}});
 await p.route(host+'/kline?**',async r=>{if(stop||requests.length>=8){blocked++;stop??='eight-request cap';return r.abort()}requests.push({url:r.request().url(),at:Date.now()});return r.continue()});
 const res=await p.goto(url,{waitUntil:'domcontentloaded',timeout:20000});assert.equal(res.status(),200);assert.equal(await res.headerValue('X-TI-Preview'),'session-quality-v2-depth');
 for(const s of ['SOLUSDT','BTCUSDT']){
  if(stop)break;if(s==='BTCUSDT')await p.locator('#market').selectOption(s);
  const x=await p.waitForFunction(s=>{const progress=$('depthStatus').textContent;if(progress.startsWith('Sitzung gestoppt:'))return {error:progress};if(data.symbol!==s||Object.keys(data.frames).length!==9||!progress.includes('synchronisiert'))return false;return {symbol:s,frames:Object.fromEntries(Object.entries(data.frames).map(([t,f])=>[t,{n:f.n,ema:f.ema200,close:(f.restEnd??f.end)+1}])),quote:$('liveQuote').textContent,warning:$('staleBanner').textContent,feed:$('feedShort').textContent,tick:lastTick?{t:lastTick.t,p:lastTick.p}:null,now:Date.now()}},s,{timeout:45000}).catch(e=>null);
  if(!x){stop??='startup timeout';break}const m=await x.jsonValue();console.log('DEPTH_LIVE_STARTUP '+JSON.stringify(m));if(m.error){stop??=m.error;break}
  assert.equal(Object.keys(m.frames).length,9);assert(m.frames['1h'].n>=600);assert(m.frames['4h'].n>=(s==='BTCUSDT'?600:405));assert(m.now-m.frames['1m'].close<=120000);
  for(const tf of frames){if(stop)break;await p.locator('#tabs button[data-tf="'+tf+'"]').click();const check=await p.evaluate(()=>({symbol:data.symbol,tf,chart:$('chart').innerHTML}));assert.equal(check.symbol,s);assert.equal(check.tf,tf);assert(!/NaN|Infinity/.test(check.chart))}
  if(stop)break;const quote=await p.waitForFunction(()=>lastTick&&Date.now()-lastTick.t>=0&&Date.now()-lastTick.t<15000?{p:lastTick.p,t:lastTick.t}:false,null,{timeout:15000}).catch(()=>null);
  markets.push({symbol:s,frames:9,liveQuote:quote?await quote.jsonValue():null,latest1m:m.frames['1m'].close,depth1h:m.frames['1h'].n,depth4h:m.frames['4h'].n});if(!quote){stop??='no fresh WS quote';break}
 }
 await p.close();
} catch(e){stop??=String(e)} finally{await b.close()}
console.log('DEPTH_REAL_BROWSER_RESULT '+JSON.stringify({markets,requests:requests.length,responses,errors,failed,blocked,stop,scope:'actual hosted mobile Chromium, bounded startup; no long-run or iPhone claim'}));
if(markets.length!==2||stop||errors.length)process.exitCode=1;
