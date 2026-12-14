// Public trade observations are a cross-check, not proof of complete exchange tick history.
// No network, timer, credentials, or persistent trade data. Only the current socket session.
export function createTradeAudit({clock=Date.now,maxMinutes=32,maxDuration=30*60000,maxBatch=2000}={}){
 let symbol=null,started=0,stopped=true,invalid=0,lastSeen=null,windows=new Map(),reports=new Map();
 const cut=t=>Math.floor(t/60000)*60000;
 function start(s,at=clock()){if(!['BTCUSDT','SOLUSDT'].includes(s)||!Number.isSafeInteger(at))throw Error('trade audit identity');symbol=s;started=at;stopped=false;invalid=0;lastSeen=null;windows=new Map();reports=new Map()}
 function stop(){stopped=true}
 function ingest(msg,now=clock()){
  if(stopped||now<started||now-started>=maxDuration){stop();return 0}
  if(msg?.ch!=='trade'||msg.symbol!==symbol)return 0;
  if(!Array.isArray(msg.data)||!msg.data.length||msg.data.length>maxBatch){invalid++;return 0}
  let count=0;
  for(const x of msg.data){
   const t=typeof x?.t==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(x.t)?Date.parse(x.t):NaN;
   const p=typeof x?.p==='string'&&x.p.trim()?Number(x.p):NaN;
   if(!Number.isSafeInteger(t)||t>now+2000||t<started||now-t>120000||!Number.isFinite(p)||p<=0){invalid++;continue}
   const k=cut(t),b=windows.get(k)??{minute:k,high:p,low:p,n:0,first:t,last:t};
   b.high=Math.max(b.high,p);b.low=Math.min(b.low,p);b.first=Math.min(b.first,t);b.last=Math.max(b.last,t);b.n++;windows.set(k,b);lastSeen=lastSeen===null?t:Math.max(lastSeen,t);count++;
  }
  for(const k of [...windows.keys()].sort((a,b)=>a-b).slice(0,Math.max(0,windows.size-maxMinutes))){windows.delete(k);reports.delete(k)}
  return count;
 }
 function compare(rows,now=clock()){
  if(now-started>=maxDuration)stop();if(stopped||!Array.isArray(rows))return summary();
  for(const r of rows){
   const t=r.t??Number(r.time),b=windows.get(t),high=r.reportedHigh??r.h??Number(r.high),low=r.reportedLow??r.l??Number(r.low);
   if(!b||t<started||t+60000>now||!Number.isFinite(high)||!Number.isFinite(low)||high<low)continue;
   // Decimal prices parsed from the same API. Equality is exact at representable exchange price precision.
   // No sequence IDs in documented feed: even a matching observed range cannot prove completeness.
   const verdict=b.high>high||b.low<low?'observed-outside-rest':b.high===high&&b.low===low?'observed-range-match':'observed-subrange';
   reports.set(t,{minute:t,n:b.n,observedHigh:b.high,observedLow:b.low,restHigh:high,restLow:low,verdict,first:b.first,last:b.last,complete:false});
  }
  return summary();
 }
 function summary(){const a=[...reports.values()];return {symbol,active:!stopped,started,lastSeen,observedMinutes:windows.size,invalid,compared:a.length,matching:a.filter(x=>x.verdict==='observed-range-match').length,subrange:a.filter(x=>x.verdict==='observed-subrange').length,outside:a.filter(x=>x.verdict==='observed-outside-rest').length,complete:false,results:a}}
 return {start,stop,ingest,compare,summary};
}
