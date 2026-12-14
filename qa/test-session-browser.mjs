import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {livePreviewResponse} from '../edge/live-preview.mjs';
const {chromium}=createRequire(import.meta.url)('/tmp/ti-session-browser/node_modules/playwright');
const host='https://chart-first-worker-integration-trading-intelligence-history.justindamm2002.workers.dev',url=host+'/chart-live-preview/?session=1';
const res=livePreviewResponse(new Request(url));assert.equal(res.headers.get('X-TI-Preview'),'session-on-demand-v3-seeded');
const original=await res.text(),html=original.replace("createSessionHistory({storage:sessionStorageRef,endpoint:location.origin+'/kline'})","createSessionHistory({storage:sessionStorageRef,endpoint:location.origin+'/kline',spacing:5})");
assert.notEqual(original,html,'test clock pacing override not applied');
const old=livePreviewResponse(new Request(host+'/chart-live-preview/?central=1'));assert.equal(old.headers.get('X-TI-Preview'),'live-central-reconcile-test9');
const step={'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000,'1d':86400000,'1w':604800000};
const frames=['1m','3m','5m','10m','15m','1h','4h','1d','1w'];
const b=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox']});
try{
 const p=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
 const errors=[],calls=[],unexpected=[];
 p.on('pageerror',e=>errors.push(e.message));
 await p.routeWebSocket('wss://fapi.bitunix.com/public/',ws=>{ws.onMessage(msg=>{try{const m=JSON.parse(msg);if(m.op==='subscribe'){const s=m.args[0].symbol;ws.send(JSON.stringify({symbol:s,ch:'market_kline_1min',ts:Date.now(),data:{o:s==='BTCUSDT'?'90000':'60',h:s==='BTCUSDT'?'90001':'61',l:s==='BTCUSDT'?'89999':'59',c:s==='BTCUSDT'?'90000':'60',v:'100'}}))}}catch{}})});
 await p.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin===host&&u.pathname==='/chart-live-preview/')return r.fulfill({status:200,contentType:'text/html',body:html});
  if(u.origin===host&&u.pathname.startsWith('/chart-live-preview/seed/'))return r.fulfill({status:404,body:''});
  if(u.origin===host&&u.pathname==='/kline'){const s=u.searchParams.get('symbol'),t=u.searchParams.get('interval'),end=+u.searchParams.get('endTime'),d=step[t];assert(d);calls.push({s,t,end});const base=s==='BTCUSDT'?90000:60;const data=Array.from({length:200},(_,i)=>{const time=end-(200-i)*d,k=Math.floor(time/d)%29,v=base*(1+0.0002*k);return {symbol:s,type:'LAST_PRICE',time,open:String(v),close:String(v+base*0.0001),high:String(v+base*0.0004),low:String(v-base*0.0004),baseVol:'1.01',quoteVol:String(v*1.01)}});return r.fulfill({status:200,contentType:'application/json',headers:{'X-TI-Kline-AsOf':String(Date.now())},body:JSON.stringify({code:0,data})})}
  if(u.origin===host&&u.pathname.includes('annotations-'))return r.fulfill({status:404,body:''});
  if(u.origin===host&&u.pathname.endsWith('favicon.ico'))return r.fulfill({status:404,body:''});
  unexpected.push(u.href);return r.abort()});
 await p.goto(url,{waitUntil:'domcontentloaded'});
 for(const s of ['SOLUSDT','BTCUSDT']){
  if(s==='BTCUSDT')await p.locator('#market').selectOption(s);
  await p.waitForFunction(s=>data.symbol===s&&Object.keys(data.frames).length===9&&$('liveContent').style.display!=='none'&&$('depthStatus').textContent.includes('synchronisiert'),s,{timeout:25000});
  const result=await p.evaluate(()=>Object.fromEntries(Object.entries(data.frames).map(([t,f])=>[t,{n:f.n,ema:f.ema200,finite:Number.isFinite(f.ema200)}])));
  assert.deepEqual(Object.keys(result).sort(),[...frames].sort());assert(result['1m'].n>=1800&&result['5m'].n>=1200&&result['3m'].n>=600&&result['10m'].n>=600);assert(Object.values(result).every(f=>f.n>=200&&f.finite));
  for(const tf of frames){await p.locator('#tabs button[data-tf="'+tf+'"]').click();assert.equal(await p.evaluate(()=>data.symbol),s)}
  console.log('SESSION_CHART_OK',s,JSON.stringify(result));
 }
 const before=calls.length;await p.reload({waitUntil:'domcontentloaded'});
 await p.waitForFunction(()=>data.symbol==='SOLUSDT'&&Object.keys(data.frames).length===9&&$('depthStatus').textContent.includes('synchronisiert'),null,{timeout:25000});
 assert(calls.length-before<=5,'warm reload must not request full history');
 await p.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))});
 const stopped=calls.length;await p.waitForTimeout(1200);assert.equal(calls.length,stopped);await p.close();
 assert.equal(errors.length,0,JSON.stringify(errors));assert.equal(unexpected.length,0,JSON.stringify(unexpected));
 console.log('SESSION_BROWSER_OFFLINE_OK',JSON.stringify({requests:calls.length,reloadRequests:calls.length-before,errors,unexpected}));
}finally{await b.close()}
