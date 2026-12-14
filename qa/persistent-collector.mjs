// Candidate only: not imported by the deployed Worker. No timer starts without explicit arm().
export const STEPS={'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000,'1d':86400000,'1w':604800000};
export const CAPS={'1m':3002,'5m':2002,'15m':1000,'1h':1000,'4h':1000,'1d':1000,'1w':300};
export const SYMBOLS=['BTCUSDT','SOLUSDT'];
export const JOBS=Object.keys(STEPS).flatMap(t=>SYMBOLS.map(s=>s+':'+t));
export const PERIOD=15000,LEASE=30*60000,MAX_CALLS=120,MINUTE_PERIOD=60000,MINUTE_MAX_CALLS=30;
const OFF=345600000,VENUE='bitunix-futures-last',UPSTREAM='https://fapi.bitunix.com/api/v1/futures/market/kline';
export const cut=(t,now)=>Math.floor((now-(t==='1w'?OFF:0))/STEPS[t])*STEPS[t]+(t==='1w'?OFF:0);
function num(x){if(x===null||x===undefined||typeof x==='boolean'||x==='')throw Error('missing number');const n=Number(x);if(!Number.isFinite(n))throw Error('bad number');return n}
export function rowsOf(p,t,stamp,cap=200,expected=null){
 if(p?.code!==0||!Array.isArray(p.data)||p.data.length<180||p.data.length>cap)throw Error('invalid page');
 const step=STEPS[t],m=new Map();
 for(const x of p.data){const k=num(x.time),[o,h,l,c,v]=[x.open,x.high,x.low,x.close,x.baseVol].map(num);if(!Number.isSafeInteger(k)||k<=0||cut(t,k)!==k||k+step>stamp||m.has(k)||Math.min(o,h,l,c)<=0||h<l||v<0||(x.type!==undefined&&x.type!=='LAST_PRICE'))throw Error('invalid candle');m.set(k,x)}
 const a=[...m.values()].sort((a,b)=>+a.time-+b.time);
 if(a.some((x,i)=>i&&+x.time-+a[i-1].time!==step)||expected!==null&&+a.at(-1).time+step!==expected)throw Error('gap or missing close');
 return a;
}
export function mergeRows(old,fresh,t){
 const last=+fresh.at(-1).time,step=STEPS[t];if(old.length&&last<+old.at(-1).time)throw Error('regression');
 const m=new Map([...old,...fresh].map(b=>[+b.time,b])),out=[];for(let k=last;m.has(k)&&out.length<CAPS[t];k-=step)out.push(m.get(k));return out.reverse();
}
export function retryMs(header,now){const v=String(header??'').trim();if(/^\d+$/.test(v)&&Number.isSafeInteger(Number(v))&&Number(v)<=Number.MAX_SAFE_INTEGER/1000)return Number(v)*1000;const n=Date.parse(v);return Number.isFinite(n)?Math.max(0,n-now):0}
export class RateLimited extends Error{constructor(ms){super('upstream rate limited');this.retryMs=ms}}
export async function fetchFrame(s,t,end,fetcher=fetch,clock=Date.now){
 if(!SYMBOLS.includes(s)||!Object.hasOwn(STEPS,t)||cut(t,end)!==end)throw Error('invalid request');
 const stamp=clock();if(end>stamp)throw Error('future cutoff');
 const q=new URLSearchParams({symbol:s,interval:t,type:'LAST_PRICE',endTime:String(end),limit:'200'});
 const r=await fetcher(UPSTREAM+'?'+q,{redirect:'manual',signal:AbortSignal.timeout(6000),headers:{Accept:'application/json'}});
 const hint=retryMs(r.headers.get('Retry-After'),clock());
 if([403,429,503].includes(r.status))throw new RateLimited(hint);
 if(!r.ok)throw Error('HTTP '+r.status);
 const reader=r.body.getReader(),parts=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>262144){await reader.cancel();throw Error('oversize response')}parts.push(value)}}finally{reader.releaseLock()}
 const bytes=new Uint8Array(size);let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.byteLength}
 const data=JSON.parse(new TextDecoder().decode(bytes));if([10005,10006].includes(data?.code))throw new RateLimited(hint);
 return {stamp,rows:rowsOf(data,t,stamp,200,end)};
}
function frameKey(j){return 'frame:'+j}
function meta(rows,stamp,t){return {stamp,end:+rows.at(-1).time+STEPS[t],n:rows.length}}
function state0(){return {schema:1,leaseUntil:0,leaseCalls:0,nextAt:0,retryAt:0,streak:0,cursor:0,frames:{},lastError:null}}
export function pick(c,now){
 // Oldest attempted due job first; rotating ties prevents a market starving.
 const due=JOBS.map((j,i)=>{const t=j.split(':')[1],m=c.frames[j];return {j,i,t,end:cut(t,now-2000),m,order:(i-c.cursor+JOBS.length)%JOBS.length}})
 .filter(x=>(c.mode!=='minute'||x.t==='1m')&&(!x.m||x.m.end<x.end||now-x.m.stamp>=Math.min(STEPS[x.t],4*3600000)))
 .sort((a,b)=>(a.m?.attempt??0)-(b.m?.attempt??0)||a.order-b.order);
 return due[0]??null;
}
// storage must implement get/put, transaction, setAlarm/deleteAlarm (Cloudflare SQLite DO).
// Public reads must not invoke arm, seed or run. A single named instance and operator-only
// authenticated control route are required before wiring. Alarm lease never auto-renews.
export class PersistentCollector{
 constructor(storage,fetcher=fetch,clock=Date.now){this.storage=storage;this.fetcher=fetcher;this.clock=clock;this.running=false}
 async seed(packs,pilot=null){
  const now=this.clock(),entries=[];
  for(const p of packs){
   if(!SYMBOLS.includes(p.symbol)||p.venue!==VENUE||!['ti-rolling-history-1','ti-history-cache-1','ti-frame-collection-1'].includes(p.schema)||!Number.isSafeInteger(p.asof)||p.asof>now||p.asof<=0)throw Error('invalid seed');
   for(const [t,f] of Object.entries(p.frames??{})){
    if(!Object.hasOwn(STEPS,t))throw Error('invalid seed frame');const stamp=p.schema==='ti-frame-collection-1'?p.frameAsOf?.[t]:t==='1w'?(p.weeklyAsOf??p.asof):p.asof;
    if(!Number.isSafeInteger(stamp)||stamp>p.asof||stamp<=0)throw Error('invalid seed provenance');
    entries.push({j:p.symbol+':'+t,t,stamp,rows:rowsOf(f,t,stamp,CAPS[t])});
   }
  }
  return this.storage.transaction(async tx=>{const c=await tx.get('control')??state0();
   if(pilot){if(pilot.mode==='minute'){if(c.minuteRepairId)return false;if(!c.pilotId)throw Error('original pilot required');const ws=await tx.get('ws-control');if(!ws||ws.active||ws.id!=='ti-20261214-ws-3')throw Error('WS predecessor must be stopped')}else if(c.pilotId)return false;if(now>=pilot.deadline||c.pending||c.retryAt>now)throw Error('pilot unavailable')}
   if(c.leaseUntil>now)throw Error('cannot seed active collector');
   for(const {j,t,stamp,rows} of entries){const old=c.frames[j];if(old&&(stamp<=old.stamp||+rows.at(-1).time+STEPS[t]<old.end))continue;
    const prev=await tx.get(frameKey(j))??[],joined=mergeRows(prev,rows,t);await tx.put(frameKey(j),joined);c.frames[j]=meta(joined,stamp,t)}
   if(pilot){if(JOBS.some(j=>!c.frames[j]))throw Error('incomplete pilot seed');if(pilot.mode==='minute'){c.minuteRepairId=pilot.id;c.mode='minute';c.period=MINUTE_PERIOD;c.callCap=MINUTE_MAX_CALLS;c.startedAt=now;c.cursor=0;c.lastError=null}else c.pilotId=pilot.id;c.leaseUntil=now+LEASE;c.leaseCalls=0;c.nextAt=now;c.haltOnRateLimit=true;await tx.setAlarm(now)}
   await tx.put('control',c);return true;
  });
 }
 async arm(){const now=this.clock();
  await this.storage.transaction(async tx=>{const c=await tx.get('control')??state0();if(c.pilotId||c.leaseUntil>now)throw Error('already armed or pilot used');if(c.pending||c.retryAt>now)throw Error('pending request or cooldown active');
   c.leaseUntil=now+LEASE;c.leaseCalls=0;c.nextAt=now;await tx.put('control',c);await tx.setAlarm(now);
  });
 }
 async stop(){await this.storage.transaction(async tx=>{const c=await tx.get('control')??state0();c.leaseUntil=0;if(c.pending)c.retryAt=Math.max(c.retryAt,this.clock()+600000);await tx.put('control',c);if(c.pending)await tx.setAlarm(c.retryAt);else await tx.deleteAlarm()})}
 async run(){
  if(this.running)return;this.running=true;
  try{
   const now=this.clock();
   // Reserve before upstream I/O: crash/retry cannot immediately duplicate the request.
   const job=await this.storage.transaction(async tx=>{
    const c=await tx.get('control')??state0();
    if(c.pending){if(now<c.pending.at+15000){await tx.setAlarm(c.pending.at+15000);return null}c.streak=Math.min(5,c.streak+1);c.retryAt=Math.max(c.retryAt,now+600000);c.lastError={job:c.pending.j,at:now,reason:'interrupted request; conservative cooldown'};delete c.pending;await tx.put('control',c)}
    const period=c.period??PERIOD,cap=c.callCap??MAX_CALLS;if(now>=c.leaseUntil||c.leaseCalls>=cap){await tx.deleteAlarm();return null}
    const next=Math.max(c.nextAt,c.retryAt);
    if(now<next){await tx.setAlarm(Math.min(next,c.leaseUntil));return null}
    const j=pick(c,now);if(!j){await tx.setAlarm(Math.min(now+period,c.leaseUntil));return null}
    c.leaseCalls++;c.cursor=(j.i+1)%JOBS.length;c.nextAt=now+period;
    // Do not write a successful stamp until a valid response is committed.
    c.pending={j:j.j,cut:j.end,at:now,leaseUntil:c.leaseUntil};
    await tx.put('control',c);await tx.setAlarm(Math.min(now+period,c.leaseUntil));return {...j,leaseUntil:c.leaseUntil};
   });
   if(!job)return;
   const [s,t]=job.j.split(':');let result,error;
   try{result=await fetchFrame(s,t,job.end,this.fetcher,this.clock)}catch(e){error=e}
   await this.storage.transaction(async tx=>{
    const c=await tx.get('control')??state0();const wall=this.clock();if(c.leaseUntil!==job.leaseUntil){if(c.pending?.leaseUntil===job.leaseUntil){if(error)c.retryAt=Math.max(c.retryAt,wall+Math.max(600000,error.retryMs??0));delete c.pending;await tx.put('control',c);await tx.deleteAlarm()}return;}
    if(error){c.streak=Math.min(5,c.streak+1);c.retryAt=wall+Math.max(Math.min(600000,60000*2**(c.streak-1)),error.retryMs??0);c.lastError={job:job.j,at:wall,reason:String(error.message).slice(0,120)};if(c.haltOnRateLimit&&error instanceof RateLimited)c.leaseUntil=0}
    else{
     const prev=await tx.get(frameKey(job.j))??[],a=mergeRows(prev,result.rows,t);
     if(c.frames[job.j]?.stamp>result.stamp)throw Error('regressed stamp');
     await tx.put(frameKey(job.j),a);c.frames[job.j]={...meta(a,result.stamp,t),attempt:now};c.streak=0;c.retryAt=0;c.lastError=null;
    }
    delete c.pending;await tx.put('control',c);
    const next=Math.max(wall+1000,c.nextAt,c.retryAt);
    if(next>=c.leaseUntil||c.leaseCalls>=(c.callCap??MAX_CALLS))await tx.deleteAlarm();else await tx.setAlarm(next);
   });
  }finally{this.running=false}
 }
 async status(s){
  if(!SYMBOLS.includes(s))throw Error('invalid symbol');const now=this.clock();
  return this.storage.transaction(async tx=>{const c=await tx.get('control')??state0(),frameAsOf={},coverage={};for(const t of Object.keys(STEPS)){const m=c.frames[s+':'+t];if(!m)continue;frameAsOf[t]=m.stamp;coverage[t]={closedThrough:m.end,missing:Math.max(0,(cut(t,now)-m.end)/STEPS[t]),n:m.n}}
   return {schema:'ti-pilot-status-1',symbol:s,now,frameAsOf,coverage,control:{pilotId:c.pilotId??null,leaseUntil:c.leaseUntil,leaseCalls:c.leaseCalls,retryAt:c.retryAt,lastError:c.lastError,active:now<c.leaseUntil&&c.leaseCalls<(c.callCap??MAX_CALLS),minuteRepairId:c.minuteRepairId??null,mode:c.mode??null,startedAt:c.startedAt??null}};
  });
 }
 async snapshot(s){
  if(!SYMBOLS.includes(s))throw Error('invalid symbol');const now=this.clock();
  return this.storage.transaction(async tx=>{const c=await tx.get('control')??state0(),frames={},frameAsOf={},coverage={};
   for(const t of Object.keys(STEPS)){const j=s+':'+t,m=c.frames[j];if(!m)continue;const rows=await tx.get(frameKey(j));if(!rows?.length)throw Error('missing committed frame');frames[t]={code:0,data:rows};frameAsOf[t]=m.stamp;coverage[t]={closedThrough:m.end,missing:Math.max(0,(cut(t,now)-m.end)/STEPS[t]),n:m.n}}
   return {schema:'ti-persistent-collector-1',venue:VENUE,symbol:s,asof:Math.max(0,...Object.values(frameAsOf)),frames,frameAsOf,coverage,control:{leaseUntil:c.leaseUntil,leaseCalls:c.leaseCalls,retryAt:c.retryAt,lastError:c.lastError}};
  })
 }
}
// Cloudflare class adapter, no deployment binding is committed.
// SQLite transactions operate on ctx.storage, not the legacy transaction object.
export function sqliteStorageAdapter(storage){
 return {transaction:fn=>storage.transaction(()=>fn(storage)),get:k=>storage.get(k),put:(k,v)=>storage.put(k,v),setAlarm:at=>storage.setAlarm(at),deleteAlarm:()=>storage.deleteAlarm()};
}
export class TradingCollectorCandidate{
 constructor(ctx,env){this.collector=new PersistentCollector(sqliteStorageAdapter(ctx.storage));this.env=env}
 async alarm(){await this.collector.run()}
 async fetch(request){const u=new URL(request.url);if(request.method==='GET'&&u.pathname==='/snapshot'){try{return Response.json(await this.collector.snapshot(u.searchParams.get('symbol')),{headers:{'Cache-Control':'no-store'}})}catch{return new Response('invalid snapshot request',{status:400})}}
  // Only an internal operator-controlled stub may invoke this; no public forwarding of POST.
  if(request.method!=='POST'||!this.env?.COLLECTOR_OPERATOR_SECRET||request.headers.get('Authorization')!=='Bearer '+this.env.COLLECTOR_OPERATOR_SECRET)return new Response('not found',{status:404});
  if(u.pathname==='/arm'){await this.collector.arm();return new Response('armed')}
  if(u.pathname==='/stop'){await this.collector.stop();return new Response('stopped')}
  if(u.pathname==='/seed'){await this.collector.seed(await request.json());return new Response('seeded')}
  return new Response('not found',{status:404})
 }
}
