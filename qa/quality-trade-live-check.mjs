import assert from 'node:assert/strict';import {createTradeAudit} from './trade-audit.mjs';
const markets=['BTCUSDT','SOLUSDT'],audits=Object.fromEntries(markets.map(s=>[s,createTradeAudit()])),seen=Object.fromEntries(markets.map(s=>[s,{messages:0,accepted:0,first:null,last:null,maxMessageGap:0}]));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let socket,started=0,end=0,ended=false,reason=null,ping=null,deadlineTimer=null;
await new Promise((resolve,reject)=>{
 function finish(error=null){if(ended)return;ended=true;reason=error;clearInterval(ping);clearTimeout(deadlineTimer);try{socket?.close()}catch{}if(error)reject(Error(error));else resolve()}
 socket=new WebSocket('wss://fapi.bitunix.com/public/');
 deadlineTimer=setTimeout(()=>finish('bounded observation expired'),210000);
 socket.onopen=()=>{started=Date.now();const target=Math.ceil(started/60000)*60000;end=target+120000;for(const s of markets)audits[s].start(s,started);socket.send(JSON.stringify({op:'subscribe',args:markets.map(symbol=>({symbol,ch:'trade'}))}));ping=setInterval(()=>{if(socket.readyState===1)socket.send(JSON.stringify({op:'ping',ping:Math.floor(Date.now()/1000)}))},20000);setTimeout(()=>finish(),end+5000-Date.now())};
 socket.onmessage=ev=>{try{const m=JSON.parse(String(ev.data)),now=Date.now();if(m.code&&m.code!==0){finish('trade subscription rejected: '+String(m.code));return}if(m.ch!=='trade'||!markets.includes(m.symbol))return;const s=seen[m.symbol];s.messages++;if(s.last!==null)s.maxMessageGap=Math.max(s.maxMessageGap,now-s.last);s.first??=now;s.last=now;s.accepted+=audits[m.symbol].ingest(m,now)}catch{finish('invalid trade envelope')}};
 socket.onerror=()=>finish('WebSocket transport error; no retry');
 socket.onclose=()=>{if(!ended)finish('WebSocket closed before observation completed; no retry')};
});
console.log('QUALITY_TRADE_CAPTURE',JSON.stringify({started,end,seen,observations:Object.fromEntries(markets.map(s=>[s,audits[s].summary()]))}));
assert(markets.every(s=>seen[s].accepted>0&&seen[s].first<=end-120000&&seen[s].last>=end-3000),'both symbols must have observed trades around the full window; no REST requests on insufficient capture');
const target=end-120000,results=[];
for(const s of markets){
 const u=new URL('https://fapi.bitunix.com/api/v1/futures/market/kline');u.search=new URLSearchParams({symbol:s,interval:'1m',type:'LAST_PRICE',endTime:String(end),limit:'200'});
 const res=await fetch(u,{signal:AbortSignal.timeout(10000),cache:'no-store',redirect:'error',headers:{Accept:'application/json'}});
 console.log('QUALITY_REST_STATUS',JSON.stringify({symbol:s,http:res.status,retryAfter:res.headers.get('Retry-After')}));
 assert.equal(res.status,200,'REST not available; stop without retries or alternate route');
 const p=await res.json();assert.equal(p.code,0,'Bitunix application rejection; stop without retry');assert(Array.isArray(p.data)&&p.data.length<=200);
 const rows=p.data.filter(x=>+x.time>=target&&+x.time<end).sort((a,b)=>+a.time-+b.time);
 assert.equal(rows.length,2,'two complete reference minutes required');assert(rows.every((r,i)=>+r.time===target+i*60000&&(!r.symbol||r.symbol===s)));
 const q=audits[s].compare(rows,Date.now());
 console.log('QUALITY_TRADE_REST_COMPARISON',JSON.stringify({symbol:s,reference:rows.map(r=>({time:r.time,open:r.open,high:r.high,low:r.low,close:r.close})),audit:q}));
 assert.equal(q.compared,2,'two observed minutes per symbol required');results.push({symbol:s,matching:q.matching,outside:q.outside,subrange:q.subrange,invalid:q.invalid});
 if(q.outside)throw Error('Observed trade outside reported REST range; do not certify');
 if(s!==markets.at(-1))await sleep(2000);
}
console.log('QUALITY_REAL_OBSERVED_RANGE_RESULT',JSON.stringify({results,sequenceCompletenessProven:false,referenceRequests:2,scope:'observed trades only, no claim of historical trade completeness'}));
