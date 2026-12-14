// WS-first candidate, deliberately separate from authoritative REST storage.
// Bitunix Kline ts is message time, not an explicit candle-open/final marker.
import {STEPS,SYMBOLS,cut} from './persistent-collector.mjs';
export const WS_SCHEMA='ti-ws-observations-1',CHANNEL='market_kline_1min',MAX_ROWS=180,NEAR_CLOSE=2000;
const MINUTE=60000,MAX_AGE=15000;
function number(x){if(x===null||x===undefined||typeof x==='boolean'||x==='')throw Error('missing number');const n=Number(x);if(!Number.isFinite(n))throw Error('invalid number');return n}
export function observation(msg,wall){
 if(!SYMBOLS.includes(msg?.symbol)||msg.ch!==CHANNEL||!Number.isSafeInteger(msg.ts)||msg.ts>wall+1000||wall-msg.ts>MAX_AGE)throw Error('wrong or stale observation');
 const {o,h,l,c,b,q}=msg.data??{},[open,high,low,close,volume]=[o,h,l,c,b].map(number);
 if(Math.min(open,high,low,close)<=0||high<Math.max(open,close)||low>Math.min(open,close)||low>high||volume<0)throw Error('invalid OHLC');
 const quote=q===undefined?null:number(q);if(quote!==null&&quote<0)throw Error('invalid quote volume');
 return {symbol:msg.symbol,t:cut('1m',msg.ts),ts:msg.ts,receivedAt:wall,open,high,low,close,volume,quote,provenance:'ws-observed'};
}
export class ObservationBook{
 constructor(saved=null){
  this.rows=Object.fromEntries(SYMBOLS.map(s=>[s,new Map()]));
  this.live={};this.generation=0;this.connected=false;this.rejected=0;
  if(saved){
   if(saved.schema!==WS_SCHEMA)throw Error('invalid observation store');
   for(const s of SYMBOLS)for(const r of saved.rows?.[s]??[]){
    if(r.symbol!==s||r.provenance!=='ws-near-close'||r.t%MINUTE||r.ts<r.t+MINUTE-NEAR_CLOSE||r.ts>=r.t+MINUTE)throw Error('invalid saved observation');
    this.rows[s].set(r.t,r);
   }
  }
 }
 connect(){this.generation++;this.connected=true;this.live={};return this.generation}
 disconnect(g){if(g===this.generation){this.connected=false;this.live={}}}
 ingest(msg,wall,g){
  if(!this.connected||g!==this.generation)return false;
  let r;try{r=observation(msg,wall)}catch{this.rejected++;return false}
  const prev=this.live[r.symbol];
  if(prev&&r.ts<=prev.ts)return false;
  if(prev&&prev.t<r.t){
   // Require an actually received next-bucket event on this same connection.
   // Crossing a missing minute never certifies it; close quality remains provisional.
   if(r.t===prev.t+MINUTE&&prev.ts>=r.t-NEAR_CLOSE){
    const map=this.rows[r.symbol];
    map.set(prev.t,{...prev,provenance:'ws-near-close',nextObservedAt:r.ts});
    while(map.size>MAX_ROWS)map.delete(Math.min(...map.keys()));
   }
  }
  this.live[r.symbol]=r;return true;
 }
 snapshot(){return {schema:WS_SCHEMA,rows:Object.fromEntries(SYMBOLS.map(s=>[s,[...this.rows[s].values()].sort((a,b)=>a.t-b.t)]))}}
}
export function contiguousTail(restEnd,observations){
 const m=new Map(observations.map(r=>[r.t,r])),out=[];
 for(let t=restEnd;m.has(t);t+=MINUTE)out.push(m.get(t));return out;
}
// Only complete UTC-aligned buckets. Never fill gaps, never overwrite native REST,
// never label an aggregate as exchange-confirmed. Daily/weekly volumes are estimates.
export function aggregateComplete(rows,t,wall){
 if(!Object.hasOwn(STEPS,t)||t==='1m')throw Error('unsupported aggregate');
 const step=STEPS[t],n=step/MINUTE,groups=new Map();
 for(const r of rows){
  if(!Number.isSafeInteger(r.t)||r.t%MINUTE||r.t+MINUTE>wall)continue;
  const k=cut(t,r.t),m=groups.get(k)??new Map();
  if(m.has(r.t))throw Error('duplicate minute');
  m.set(r.t,r);groups.set(k,m);
 }
 const out=[];
 for(const [k,m] of groups){
  if(k+step>wall||m.size!==n)continue;
  const a=Array.from({length:n},(_,i)=>m.get(k+i*MINUTE));if(a.some(r=>!r))continue;
  if(a.some(r=>!['rest-confirmed','ws-near-close'].includes(r.provenance)))throw Error('invalid constituent provenance');
  const ws=a.filter(r=>r.provenance==='ws-near-close').length;
  out.push({t:k,open:a[0].open,high:Math.max(...a.map(r=>r.high)),low:Math.min(...a.map(r=>r.low)),close:a.at(-1).close,volume:a.reduce((s,r)=>s+r.volume,0),quote:a.every(r=>Number.isFinite(r.quote))?a.reduce((s,r)=>s+r.quote,0):null,provenance:ws?'derived-ws-provisional':'derived-rest',wsCount:ws,baseCount:n,volumeCaveat:t==='1d'||t==='1w'});
 }
 return out.sort((a,b)=>a.t-b.t);
}
export function compareNative(derived,native,tolerance=1e-8){
 const m=new Map(native.map(r=>[+r.time,r])),out={count:0,ohlc:0,volume:0,disagreements:[]};
 for(const r of derived){const x=m.get(r.t);if(!x)continue;out.count++;
  const same=['open','high','low','close'].every(k=>Math.abs(r[k]-Number(x[k]))<=tolerance);
  const vol=Math.abs(r.volume-Number(x.baseVol))<=Math.max(1e-6,Math.abs(Number(x.baseVol))*1e-12);
  if(same)out.ohlc++;if(vol)out.volume++;if(!same||!vol)out.disagreements.push({t:r.t,ohlc:same,volume:vol});
 }return out;
}
// Persist one bounded batch per minute, not every 500ms message. This component
// never opens connections, makes REST calls or arms alarms by itself.
export class ObservationStore{
 constructor(storage,book){this.storage=storage;this.book=book;this.savedMinute=null}
 async checkpoint(wall,force=false){const k=cut('1m',wall);if(!force&&this.savedMinute===k)return false;await this.storage.put('ws-observations',this.book.snapshot());this.savedMinute=k;return true}
 static async restore(storage){return new ObservationStore(storage,new ObservationBook(await storage.get('ws-observations')))}
}
