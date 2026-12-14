import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {createRequire} from 'node:module';
const {Miniflare}=createRequire(import.meta.url)('/tmp/ti-runtime/node_modules/miniflare');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ti-ws-runtime-'));
const opts={modules:true,scriptPath:path.resolve('qa/ws-runtime-worker.mjs'),compatibilityDate:'2026-07-30',durableObjects:{COLLECTOR:{className:'WsRuntimeCollector',useSQLite:true}},durableObjectsPersist:dir,cf:false};
let mf=new Miniflare(opts);
const request=async(p,method='GET',body)=>{const r=await mf.dispatchFetch('https://local.test'+p,{method,...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});assert.equal(r.status,200,await r.clone().text());return r.json()};
const until=async(fn)=>{for(let i=0;i<30;i++){const s=await request('/status');if(fn(s))return s;await new Promise(r=>setTimeout(r,200))}throw Error('runtime state timeout')};
try{
 const before=await request('/status');assert.equal(before.connected,false);assert.equal(before.control,null);
 assert.equal((await request('/start','POST')).started,true);
 // No polling to initiate the alarm; wait for its independently scheduled execution.
 await new Promise(r=>setTimeout(r,3000));
 const opened=await until(s=>s.connected&&s.subscribed);assert.equal(opened.control.attempts,1);
 const t=Math.floor(Date.now()/60000)*60000;
 await request('/emit','POST',{ts:t+59000});await until(s=>s.received>=2);
 await request('/emit','POST',{ts:t+60100});const observed=await until(s=>s.received>=4);
 for(const sym of ['BTCUSDT','SOLUSDT']){assert.equal(observed.observations.rows[sym].length,1);assert.equal(observed.observations.rows[sym][0].provenance,'ws-near-close')}
 await request('/stop','POST');const saved=await request('/status');assert.equal(saved.control.active,false);assert.equal(saved.connected,false);
 await mf.dispose();mf=new Miniflare(opts);
 const restored=await request('/status');assert.deepEqual(restored.observations,saved.observations);assert.equal(restored.control.active,false);assert.equal(restored.control.attempts,1);assert.equal((await request('/start','POST')).started,false);
 console.log('WORKERD_WS_SQLITE_OK alarm, WebSocketPair, two subscriptions, provisional minute persistence, stop and no rearm across restart; synthetic ticks');
}finally{await mf.dispose();fs.rmSync(dir,{recursive:true,force:true})}
