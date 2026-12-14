import {depthHtml} from '../edge/quality-depth-ui.mjs';
const a=depthHtml.indexOf("const TI ="),b=depthHtml.indexOf("return {native,gridOffset",a),z=depthHtml.indexOf("})();",b)+5;
const TI=new Function(depthHtml.slice(a,z)+"\nreturn TI;")();
const host='https://chart-first-worker-integration-trading-intelligence-history.justindamm2002.workers.dev',symbols=['SOLUSDT','BTCUSDT'],step=60000,channels={'1m':'1min'},steps={'1m':step};
const started=Date.now(),firstClose=(Math.floor(started/step)+1)*step,closeAt=firstClose-started>=20000?firstClose:firstClose+step,openAt=closeAt-step;
const stream=new Map(symbols.map(s=>[s,new Map()])),counts=Object.fromEntries(symbols.map(s=>[s,0])),trades=Object.fromEntries(symbols.map(s=>[s,{count:0,lo:null,hi:null}])),errors=[];
const report={scope:'one observed native 1m close per market, no final WS flag, not long-run or iPhone proof',started,openAt,closeAt,ws:{},rest:[],requests:0,stop:null};
const wait=ms=>new Promise(r=>setTimeout(r,Math.max(0,ms)));
let ws,opened=false;
try{
 ws=new WebSocket('wss://fapi.bitunix.com/public/');
 ws.addEventListener('open',()=>{opened=true;ws.send(JSON.stringify({op:'subscribe',args:symbols.flatMap(symbol=>[{symbol,ch:'market_kline_1min'},{symbol,ch:'trade'}])}));});
 ws.addEventListener('error',()=>errors.push('WebSocket error'));
 ws.addEventListener('message',ev=>{try{const x=JSON.parse(String(ev.data)),s=x.symbol;if(!stream.has(s))return;const now=Date.now();
 if(x.ch==='trade'&&Array.isArray(x.data)){for(const t of x.data){const time=Date.parse(t.t),p=Number(t.p);if(time>=openAt&&time<closeAt&&Number.isFinite(p)&&p>0){const v=trades[s];v.count++;v.lo=v.lo===null?p:Math.min(v.lo,p);v.hi=v.hi===null?p:Math.max(v.hi,p)}}return;}
 const v=TI.streamCandle(x,s,channels,steps,now);if(!v)return;counts[s]++;if(v.b.t!==openAt||v.b.ts>=closeAt)return;const m=stream.get(s),old=m.get(openAt);if(!old||old.ts<=v.b.ts)m.set(openAt,v.b);
 }catch(e){if(errors.length<5)errors.push(String(e).slice(0,120));}});
 await wait(10000);if(!opened)throw Error('no WS connection within 10 seconds');
 await wait(closeAt+2500-Date.now());
 for(const s of symbols){const v=stream.get(s).get(openAt);report.ws[s]={validMessages:counts[s],lastObservation:v??null,lagMs:v?closeAt-v.ts:null,nearClose:!!v&&closeAt-v.ts<=5000,observedTradeSpan:trades[s],tradeCompleteness:false};}
 ws.close();
 if(!symbols.some(s=>report.ws[s].nearClose)){report.stop='no comparable near-close WS observation; no REST requests';}
 else for(const s of symbols){
  if(!report.ws[s].nearClose)continue;
  if(report.requests)await wait(20000);
  const u=new URL('/kline',host);u.search=new URLSearchParams({symbol:s,interval:'1m',type:'LAST_PRICE',endTime:String(closeAt),limit:'2'});
  report.requests++;
  let res;try{res=await fetch(u,{headers:{Origin:host,Accept:'application/json'},signal:AbortSignal.timeout(10000),cache:'no-store'});}catch(e){report.stop='REST network error';report.rest.push({symbol:s,error:String(e).slice(0,160)});break;}
  const stamp=Number(res.headers.get('X-TI-Kline-AsOf')),body=await res.text();
  if(!res.ok){report.rest.push({symbol:s,status:res.status,retryAfter:res.headers.get('Retry-After'),body:body.slice(0,200)});report.stop='REST HTTP '+res.status+'; no retry';break;}
  const raw=JSON.parse(body);if(raw.code!==0){report.rest.push({symbol:s,code:raw.code});report.stop='REST nonzero code; no retry';break;}
  if(!Number.isSafeInteger(stamp)||stamp<closeAt||!Array.isArray(raw.data)||raw.data.length>2){report.stop='REST source stamp or shape invalid';break;}
  const rr=raw.data.find(v=>Number(v.time)===openAt),previous=raw.data.find(v=>Number(v.time)===openAt-step);if(!rr){report.stop='closed minute absent';break;}
  const rows=TI.olderPage(raw,step,closeAt),row=rows.find(v=>v.t===openAt),audit=TI.reconcile([row],stream.get(s),step),v=trades[s],hi=+rr.high,lo=+rr.low;
  report.rest.push({symbol:s,status:res.status,stamp,raw:rr,previousClose:previous?.close??null,audit,observedTradeSpanWithinRest:v.count?lo<=v.lo&&hi>=v.hi:null,tradeCompleteness:false});
 }
}catch(e){report.stop=String(e).slice(0,300);}finally{try{ws?.close()}catch{}}
report.errors=errors;report.finished=Date.now();console.log('BITUNIX_BOUNDED_LIVE_OBSERVATION '+JSON.stringify(report));
if(report.stop||!report.rest.length||report.rest.some(v=>v.status!==200))process.exitCode=1;
