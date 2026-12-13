import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {createRequire} from 'node:module';
const {Miniflare}=createRequire(import.meta.url)('/tmp/ti-runtime/node_modules/miniflare');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ti-runtime-'));
const opts={modules:true,scriptPath:path.resolve('qa/persistent-collector-runtime-worker.mjs'),compatibilityDate:'2026-12-13',durableObjects:{COLLECTOR:{className:'RuntimeTestCollector',useSQLite:true}},durableObjectsPersist:dir,bindings:{COLLECTOR_OPERATOR_SECRET:'local-only-test'},cf:false};
let mf=new Miniflare(opts);
const request=(route,method='GET',body)=>mf.dispatchFetch('https://local.test'+route,{method,headers:method==='POST'?{'Authorization':'Bearer local-only-test','Content-Type':'application/json'}:{},...(body?{body:JSON.stringify(body)}:{})});
const snapshot=async()=>{const r=await request('/snapshot?symbol=BTCUSDT');assert.equal(r.status,200);return r.json()};
try{
 const original=JSON.parse(fs.readFileSync('preview-data/market-rolling/BTCUSDT.json','utf8'));
 const other=JSON.parse(fs.readFileSync('preview-data/market-rolling/SOLUSDT.json','utf8'));
 assert.equal((await request('/seed','POST',[original,other])).status,200);
 const before=await snapshot();assert.equal(before.frameAsOf['1m'],original.asof);assert.equal(before.control.leaseCalls,0);
 assert.equal((await request('/arm','POST')).status,200);
 // Alarm must run without a client poll triggering any collection.
 await new Promise(r=>setTimeout(r,3500));
 let after=await snapshot();assert.equal(after.control.leaseCalls,1);assert(after.frameAsOf['1w']||after.frameAsOf['1m']>before.frameAsOf['1m']);
 assert.equal((await request('/stop','POST')).status,200);
 const saved=await snapshot();assert.equal(saved.control.leaseUntil,0);
 await mf.dispose();mf=new Miniflare(opts);
 const restored=await snapshot();assert.deepEqual(restored.frameAsOf,saved.frameAsOf);assert.equal(restored.control.leaseUntil,0);assert.equal(restored.control.leaseCalls,1);
 console.log('WORKERD_SQLITE_ALARM_OK actual local SQLite, alarm invoked, stop and persisted state across restart; exchange network mocked');
}finally{await mf.dispose();fs.rmSync(dir,{recursive:true,force:true})}
