import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHandler} from '../edge/worker.mjs';
const runner=process.argv.includes('--runner'),handler=createHandler();
const html=fs.readFileSync('index.html','utf8');
const code=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(x=>x[1]).find(x=>x.includes('const TI ='));
const mod={exports:{}};new Function('module',code.slice(code.indexOf('const TI ='),code.indexOf('/* Runs inside')))(mod);const TI=mod.exports;
// Independent closed-form weighted sums rather than application's recursive update.
function weighted(a,alpha){let n=a.length-1,b=1-alpha;return a[0]*b**n+a.slice(1).reduce((sum,x,i)=>sum+x*alpha*b**(n-i-1),0)}
const ema=(a,n)=>weighted(a,2/(n+1));
const wilder=a=>weighted([a.slice(0,14).reduce((s,v)=>s+v,0)/14,...a.slice(14)],1/14);
function compare(a,f){
  const c=a.map(b=>b.c),delta=c.slice(1).map((v,i)=>v-c[i]),tr=a.slice(1).map((b,i)=>Math.max(b.h-b.l,Math.abs(b.h-c[i]),Math.abs(b.l-c[i])));
  const g=wilder(delta.map(d=>Math.max(0,d))),l=wilder(delta.map(d=>Math.max(0,-d)));
  const macd=c.map((_,i)=>ema(c.slice(0,i+1),12)-ema(c.slice(0,i+1),26)),signal=ema(macd,9);
  const x={rsi:l?100-100/(1+g/l):g?100:50,atr:wilder(tr),ema21:ema(c,21),ema50:ema(c,50),macd:macd.at(-1),signal,hist:macd.at(-1)-signal,relvol:a.at(-1).v/(a.slice(-21,-1).reduce((s,b)=>s+b.v,0)/20)};
  if(a.length>=200)x.ema200=ema(c,200);
  const y={...f.bars.at(-1),rsi:f.rsi,atr:f.atr,relvol:f.relvol,ema200:f.ema200};
  for(const [k,v] of Object.entries(x))assert(Math.abs(v-y[k])<=1e-8*Math.max(1,Math.abs(v),Math.abs(y[k])),JSON.stringify({k,expected:v,actual:y[k]}));
  for(const p of f.piv){const i=a.length-f.bars.length+p.i,b=a[i],hi=['H','HH','LH','EQH'].includes(p.label);assert(i+2<a.length);assert.equal(p.p,hi?b.h:b.l);for(const j of [i-2,i-1,i+1,i+2])assert(hi?b.h>a[j].h:b.l<a[j].l)}
  for(const z of f.gaps){const i=a.length-f.bars.length+z.i;assert(i>=2);const after=a.slice(i+1);assert(z.side==='bull'?z.lo===a[i-2].h&&z.hi===Math.min(a[i].l,...after.map(b=>b.l)):z.hi===a[i-2].l&&z.lo===Math.max(a[i].h,...after.map(b=>b.h)));assert(z.remaining>0&&z.remaining<=1)}
  assert(f.profile.val<=f.profile.poc&&f.profile.poc<=f.profile.vah);
  return Object.keys(x).length;
}
const base='https://trading-intelligence-history.justindamm2002.workers.dev',origin='https://justindamm2002-cyber.github.io';
async function get(path,s){
 const start=Date.now(),req=new Request(base+path+'?symbol='+s,{headers:{Origin:origin},signal:AbortSignal.timeout(20000)}),r=runner?await handler(req):await fetch(req);const p=await r.json();assert.equal(r.status,200,JSON.stringify(p).slice(0,300));assert.equal(r.headers.get('access-control-allow-origin'),origin);assert.equal(p.symbol,s);assert.equal(p.venue,'bitunix-futures-last');assert(Date.now()-p.asof<120000&&p.asof<=Date.now()+5000);return {p,ms:Date.now()-start};
}
const health=await fetch(base+'/health',{signal:AbortSignal.timeout(10000)});console.log('WORKER_HEALTH',health.status,(await health.text()).slice(0,200));
let comparisons=0,frames=0;
for(const s of ['SOLUSDT','BTCUSDT']){
 await new Promise(resolve=>setTimeout(resolve,1500));
 const {p,ms}=await get('/history',s);const started=Date.now(),resp=await fetch('https://raw.githubusercontent.com/justindamm2002-cyber/trading-intelligence/market-data/market-depth/'+s+'.json',{signal:AbortSignal.timeout(15000)});assert(resp.ok);const d=await resp.json(),dm=Date.now()-started;assert.equal(d.depth,true);assert.equal(d.symbol,s);assert.equal(d.venue,p.venue);assert(Date.now()-d.asof<2*3600000&&d.asof<=Date.now()+5000);
 const a=Object.fromEntries(Object.entries(TI.native).map(([t,step])=>[t,TI.decode(p.frames[t],step,p.asof)]));
 for(const t of ['1m','5m']){const older=TI.decode(d.frames[t],TI.native[t],d.asof),short=a[t];a[t]=TI.joinHistory(older,short,TI.native[t],t==='1m'?800:600);assert(a[t].length>short.length,JSON.stringify({s,t,n:a[t].length,warnings:d.depthWarnings}));}
 console.log(runner?'RUNNER_DEPTH_OK':'PRODUCTION_DEPTH_OK',s,'native1m',a['1m'].length,'native5m',a['5m'].length,'fast_ms',ms,'depth_ms',dm,JSON.stringify(d.depthWarnings));
 a['3m']=TI.aggregate(a['1m'],3,60000);a['10m']=TI.aggregate(a['5m'],2,300000);
 for(const [t,rows] of Object.entries(a)){const step=TI.native[t]??(t==='3m'?180000:600000),f=TI.frame(rows,step);comparisons+=compare(rows,f);frames++;
 const raw=rows.map(b=>({...b,h:b.reportedHigh??b.h,l:b.reportedLow??b.l}));const rawFrame=TI.frame(raw,step);
 const atrBp=10000*(f.atr-rawFrame.atr)/f.bars.at(-1).c;
 const short=rows.length>200?TI.frame(rows.slice(-200),step):null;
 console.log('INDEPENDENT_OK',s,t,'n',rows.length,'adjusted',f.boundsCount,'ATR_delta_bps',atrBp.toFixed(5),'FVG_count',f.gaps.length,'raw_count',rawFrame.gaps.length,'EMA200_warmup_delta_pct',short?((short.ema200/f.ema200-1)*100).toFixed(5):'NA');
 }
}
console.log('INDICATOR_AUDIT_OK',frames,'frames',comparisons,'independent numerical comparisons');
const mk=(i,c,hist=0,rsi=50)=>({t:i*60000,o:c,h:c+.1,l:c-.1,c,hist,rsi,macd:hist,v:1});
const oldBars=[mk(0,10),mk(1,9,0,20),mk(2,10),mk(3,10),mk(4,11),mk(5,10),mk(6,10),mk(7,8,0,35),mk(8,10),mk(9,10)];
const piv=[{i:1,p:9,label:'L'},{i:4,p:11,label:'H'},{i:7,p:8,label:'LL'}];
const old={bars:oldBars,piv,step:60000,end:599999,gaps:[{i:3,lo:9,hi:9.5,side:'bull'}]};
let e=TI.structureEvidence(old);assert(e.div.some(z=>z.k==='rsi'&&z.side==='bull'&&z.kind==='regular'&&z.t===600000));
const b1=mk(10,12,1),b2=mk(11,8.5,-1),next={...old,bars:[...oldBars,b1,b2],end:719999,piv:[...piv]};
const events=TI.marketEvents(old,next);
assert(events.some(e=>e.msg.includes('über Swing-High')&&e.stamp===660000));
assert(events.some(e=>e.msg.includes('FVG gefüllt')&&e.stamp===720000));
assert(events.some(e=>e.msg.includes('MACD-Histogramm unter null')&&e.stamp===720000));
assert(TI.structureEvidence(next).breaks.some(e=>e.side==='up'&&!e.active));
assert.equal(TI.marketEvents({...old,end:old.end-60000},next).some(e=>e.stamp>next.end+1),false);
const provisional={...next,bars:[...oldBars,{...b1,provisional:true},b2]};assert(TI.marketEvents(old,provisional).some(e=>e.stamp===660000&&e.provisional));
console.log('STRUCTURE_EVENT_OK confirmed pivot divergence, exact close timestamps, broken-vs-active state and provisional event provenance');
