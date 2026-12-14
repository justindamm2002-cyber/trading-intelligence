import {setTimeout as delay} from 'node:timers/promises';
const plan=[{"symbol":"BTCUSDT","tf":"1h","first":1796479200000,"n":218,"goal":600},{"symbol":"SOLUSDT","tf":"1h","first":1796479200000,"n":218,"goal":600},{"symbol":"BTCUSDT","tf":"4h","first":1794312000000,"n":205,"goal":600},{"symbol":"SOLUSDT","tf":"4h","first":1794312000000,"n":205,"goal":600},{"symbol":"BTCUSDT","tf":"1d","first":1779840000000,"n":201,"goal":600},{"symbol":"SOLUSDT","tf":"1d","first":1779840000000,"n":201,"goal":600},{"symbol":"BTCUSDT","tf":"15m","first":1797021900000,"n":270,"goal":600},{"symbol":"SOLUSDT","tf":"15m","first":1797021900000,"n":270,"goal":600},{"symbol":"BTCUSDT","tf":"5m","first":1797016800000,"n":828,"goal":1202},{"symbol":"SOLUSDT","tf":"5m","first":1797016800000,"n":828,"goal":1202},{"symbol":"BTCUSDT","tf":"1w","first":1675641600000,"n":200,"goal":300},{"symbol":"SOLUSDT","tf":"1w","first":1675641600000,"n":200,"goal":300}];
const host='https://chart-first-worker-integration-trading-intelligence-history.justindamm2002.workers.dev';
const steps={'5m':300000,'15m':900000,'1h':3600000,'4h':14400000,'1d':86400000,'1w':604800000};
let requests=0,accepted=0,stop=null;
for(const item of plan){let cursor=item.first,n=item.n;
 while(n<item.goal&&requests<22){
  if(requests)await delay(20000);
  const q=new URLSearchParams({symbol:item.symbol,interval:item.tf,type:'LAST_PRICE',endTime:String(cursor),limit:'200'});requests++;
  try{
   const r=await fetch(host+'/kline?'+q,{signal:AbortSignal.timeout(12000),cache:'no-store',redirect:'error',headers:{Accept:'application/json','Sec-Fetch-Site':'same-origin',Origin:host}});
   const text=await r.text();let p;try{p=JSON.parse(text)}catch{}
   console.log('DEPTH_HTTP '+JSON.stringify({request:requests,symbol:item.symbol,tf:item.tf,cursor,http:r.status,code:p?.code,retryAfter:r.headers.get('Retry-After')}));
   if(!r.ok||p?.code!==0||!Array.isArray(p.data)||p.data.length>200){stop='upstream or invalid response';break}
   const stamp=Number(r.headers.get('X-TI-Kline-AsOf')),step=steps[item.tf],rows=p.data.filter(x=>+x.time<cursor).sort((a,b)=>+a.time-+b.time);
   if(!Number.isSafeInteger(stamp)||stamp<cursor||stamp>Date.now()+5000||p.data.some(x=>+x.time>cursor)){stop='invalid stamp or time';break}
   if(!rows.length){console.log('DEPTH_END '+JSON.stringify({symbol:item.symbol,tf:item.tf,cursor,n}));break}
   if(+rows.at(-1).time+step!==cursor||rows.some((x,i)=>!Number.isSafeInteger(+x.time)||i&&+x.time-+rows[i-1].time!==step||x.symbol!==undefined&&x.symbol!==item.symbol||x.type!==undefined&&x.type!=='LAST_PRICE'||['open','high','low','close','baseVol'].some(k=>!['number','string'].includes(typeof x[k])||!String(x[k]).trim()||!Number.isFinite(+x[k])||(k==='baseVol'?+x[k]<0:+x[k]<=0))||+x.high<+x.low)){stop='noncontiguous or invalid page';break}
   for(let i=0;i<rows.length;i+=25)console.log('DEPTH_ROWS '+JSON.stringify({request:requests,symbol:item.symbol,tf:item.tf,cursor,stamp,index:i,total:rows.length,rows:rows.slice(i,i+25)}));
   accepted+=rows.length;n+=rows.length;cursor=+rows[0].time;
   if(rows.length<199){console.log('DEPTH_END '+JSON.stringify({symbol:item.symbol,tf:item.tf,cursor,n}));break}
  }catch(e){stop=String(e);break}
 }
 if(stop||requests>=22)break;
}
console.log('DEPTH_RESULT '+JSON.stringify({requests,accepted,stop,scope:'one paced archive acquisition; no retry on error'}));
