// Only the existing named Preview can use this pilot; main deployment is not modified.
// Start uses a signed GitHub Actions identity, not a shared password or public start button.
import {PersistentCollector,sqliteStorageAdapter,SYMBOLS} from '../qa/persistent-collector.mjs';
import {previewResponse} from './preview-page.mjs';
import {WsPilot,EXTENDED_LEASE,EXTENDED_CONNECTIONS} from '../qa/ws-pilot.mjs';
export const HOST='chart-first-worker-integration-trading-intelligence-history.justindamm2002.workers.dev';
const REPO='justindamm2002-cyber/trading-intelligence',REF='refs/heads/chart-first-worker-integration';
export const AUD='https://'+HOST+'/collector-pilot/start';
const ISS='https://token.actions.githubusercontent.com',WF=REPO+'/.github/workflows/chart-first-pilot-start.yml@'+REF;
const SEED_REF='87c58295121cff120c448c2e97904b89cfa78fd8';
export const PILOT_ID='ti-20261214-pilot-1', DEADLINE=Date.parse('2026-12-14T00:30:00Z');
export const WS_AUD='https://'+HOST+'/collector-pilot/ws-start',WS_ID='ti-20261214-ws-3',WS_DEADLINE=Date.parse('2026-12-14T11:00:00Z');
const WS_WF=REPO+'/.github/workflows/chart-first-ws-start.yml@'+REF;
export const MINUTE_AUD='https://'+HOST+'/collector-pilot/minute-start',MINUTE_ID='ti-20261214-minute-1',MINUTE_DEADLINE=Date.parse('2026-12-14T12:00:00Z');
const MINUTE_WF=REPO+'/.github/workflows/chart-first-minute-start.yml@'+REF,MINUTE_SEED='f20a26179106ed837846bfa132d07022362f89d6';
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'};
const reply=(body,status=200)=>Response.json(body,{status,headers});
// Public signing key verified against GitHub's HTTPS JWKS by the diagnostic runner and official endpoint.
 // Short one-shot pilot only; rotation fails closed. Never accept a key from the token or request.
const PILOT_KEYS=[{"kty":"RSA","alg":"RS256","use":"sig","kid":"38826b17-6a30-5f9b-b169-8beb8202f723","n":"5Manmy-zwsk3wEftXNdKFZec4rSWENW4jTGevlvAcU9z3bgLBogQVvqYLtu9baVm2B3rfe5onadobq8po5UakJ0YsTiiEfXWdST7YI2Sdkvv-hOYMcZKYZ4dFvuSO1vQ2DgEkw_OZNiYI1S518MWEcNxnPU5u67zkawAGsLlmXNbOylgVfBRJrG8gj6scr-sBs4LaCa3kg5IuaCHe1pB-nSYHovGV_z0egE83C098FfwO1dNZBWeo4Obhb5Z-ZYFLJcZfngMY0zJnCVNmpHQWOgxfGikh3cwi4MYrFrbB4NTlxbrQ3bL-rGKR5X318veyDlo8Dyz2KWMobT4wB9U1Q","e":"AQAB"}];
const bytes=s=>{const b=s.replace(/-/g,'+').replace(/_/g,'/');return Uint8Array.from(atob(b+'='.repeat((4-b.length%4)%4)),x=>x.charCodeAt(0))};
const json=s=>JSON.parse(new TextDecoder().decode(bytes(s)));
export async function verifyIdentity(token,fetcher=fetch,now=Date.now(),trustedKeys=null,scope='rest'){
 try{
  if(typeof token!=='string'||token.length>16000||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))return false;
  const [h,p,s]=token.split('.'),head=json(h),c=json(p),sec=Math.floor(now/1000);
  if(head.alg!=='RS256'||typeof head.kid!=='string'||head.kid.length>200||c.iss!==ISS||c.aud!==(scope==='minute'?MINUTE_AUD:scope==='ws'?WS_AUD:AUD)||c.repository!==REPO||String(c.repository_id)!=='1494881260'||String(c.repository_owner_id)!=='368514105'||c.ref!==REF||c.workflow_ref!==(scope==='minute'?MINUTE_WF:scope==='ws'?WS_WF:WF)||c.event_name!=='push'||c.runner_environment!=='github-hosted'||!Number.isInteger(c.exp)||!Number.isInteger(c.iat)||!Number.isInteger(c.nbf)||c.exp<=sec||c.nbf>sec+30||c.iat>sec+30||sec-c.iat>600||c.exp-c.iat>600)return false;
  let keys=trustedKeys;
  if(!keys){const r=await fetcher(ISS+'/.well-known/jwks',{redirect:'manual',signal:AbortSignal.timeout(6000)});
  if(!r.ok)return false;const text=await r.text();if(text.length>100000)return false;keys=JSON.parse(text).keys}
  const jwk=keys?.find(k=>k.kid===head.kid&&k.kty==='RSA'&&(!k.alg||k.alg==='RS256')&&(!k.use||k.use==='sig'));
  if(!jwk)return false;const key=await crypto.subtle.importKey('jwk',{kty:jwk.kty,n:jwk.n,e:jwk.e,alg:'RS256',ext:true},{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify']);
  return await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,bytes(s),new TextEncoder().encode(h+'.'+p));
 }catch{return false}
}
function validEnv(env){return env?.TI_COLLECTOR_PILOT==='enabled'&&!!env.COLLECTOR}
export class PilotCollector{
 constructor(ctx,env){this.storage=sqliteStorageAdapter(ctx.storage);this.collector=new PersistentCollector(this.storage);this.env=env;this.wsPromise=null}
 getWs(){return this.wsPromise??=WsPilot.create(this.storage)}
 async alarm(){const rest=await this.storage.get('control');if(rest?.mode==='minute'){if(validEnv(this.env))await this.collector.run();else await this.collector.stop();return}const ws=await this.storage.get('ws-control');if(ws){const p=await this.getWs();if(validEnv(this.env))await p.alarm();else await p.stop('disabled');return}if(validEnv(this.env))await this.collector.run();else await this.collector.stop()}
 async fetch(request){const u=new URL(request.url);if(!validEnv(this.env))return reply({error:'disabled'},404);
  if(request.method==='GET'&&u.pathname==='/status'&&SYMBOLS.includes(u.searchParams.get('symbol')))return reply(await this.collector.status(u.searchParams.get('symbol')));
  if(request.method==='GET'&&u.pathname==='/snapshot'&&SYMBOLS.includes(u.searchParams.get('symbol')))return reply(await this.collector.snapshot(u.searchParams.get('symbol')));
  if(request.method==='GET'&&u.pathname==='/ws-status')return reply(await (await this.getWs()).status());
  if(request.method==='POST'&&u.pathname==='/ws-start-once'&&Date.now()<WS_DEADLINE){const rest=await this.storage.get('control');if(!rest?.pilotId||rest.leaseUntil>Date.now()||rest.pending||rest.retryAt>Date.now())return reply({error:'REST pilot not stopped or cooldown active'},409);const p=await this.getWs();const started=await p.start(WS_ID,'ti-20261214-ws-2',{duration:EXTENDED_LEASE,connections:EXTENDED_CONNECTIONS});return reply({pilotId:WS_ID,started,alreadyUsed:!started})}
  if(request.method==='POST'&&u.pathname==='/minute-start-once'&&Date.now()<MINUTE_DEADLINE){try{const p=await request.json();const started=await this.collector.seed(p,{id:MINUTE_ID,mode:'minute',deadline:MINUTE_DEADLINE});return reply({pilotId:MINUTE_ID,started,alreadyUsed:!started})}catch(e){return reply({error:'minute seed or state rejected',detail:String(e.message).slice(0,120)},409)}}
  // Internal stub only. Public Worker verifies identity before creating this request.
  if(request.method==='POST'&&u.pathname==='/start-once'&&Date.now()<DEADLINE){
   try{const p=await request.json();const started=await this.collector.seed(p,{id:PILOT_ID,deadline:DEADLINE});return reply({pilotId:PILOT_ID,started,alreadyUsed:!started})}
   catch(e){return reply({error:'pilot seed or state rejected',detail:String(e.message).slice(0,120)},409)}
  }
  return reply({error:'not found'},404)
 }
}
export async function pilotResponse(request,env,{fetcher=fetch,clock=Date.now,seedReader=previewResponse,trustedKeys=PILOT_KEYS}={}){
 const u=new URL(request.url);if(!u.pathname.startsWith('/collector-pilot/'))return null;
 if(u.hostname!==HOST||!validEnv(env))return reply({error:'not found'},404);
 if(request.method==='GET'&&u.pathname==='/collector-pilot/health'&&!u.search)return reply({schema:'ti-pilot-health-1',pilotId:PILOT_ID,deadline:DEADLINE,configured:true});
 if(request.method==='GET'&&['/collector-pilot/status','/collector-pilot/snapshot'].includes(u.pathname)&&u.searchParams.getAll('symbol').length===1&&[...u.searchParams.keys()].every(k=>k==='symbol')&&SYMBOLS.includes(u.searchParams.get('symbol'))){
  const stub=env.COLLECTOR.getByName('trading-collector-singleton');return stub.fetch('https://internal/'+(u.pathname.endsWith('/snapshot')?'snapshot':'status')+'?symbol='+u.searchParams.get('symbol'));
 }
 if(!u.search&&request.method==='GET'&&u.pathname==='/collector-pilot/ws-health')return reply({schema:'ti-ws-health-1',pilotId:WS_ID,deadline:WS_DEADLINE,configured:true});
 if(!u.search&&request.method==='GET'&&u.pathname==='/collector-pilot/ws-status')return env.COLLECTOR.getByName('trading-collector-singleton').fetch('https://internal/ws-status');
 if(!u.search&&request.method==='POST'&&u.pathname==='/collector-pilot/ws-start'&&clock()<WS_DEADLINE){const a=request.headers.get('Authorization')??'';if(!a.startsWith('Bearer ')||!await verifyIdentity(a.slice(7),fetcher,clock(),trustedKeys,'ws'))return reply({error:'not authorized'},403);return env.COLLECTOR.getByName('trading-collector-singleton').fetch('https://internal/ws-start-once',{method:'POST'})}
 if(!u.search&&request.method==='GET'&&u.pathname==='/collector-pilot/minute-health')return reply({schema:'ti-minute-health-1',pilotId:MINUTE_ID,deadline:MINUTE_DEADLINE,configured:true});
 if(!u.search&&request.method==='POST'&&u.pathname==='/collector-pilot/minute-start'&&clock()<MINUTE_DEADLINE){
  const a=request.headers.get('Authorization')??'';if(!a.startsWith('Bearer ')||!await verifyIdentity(a.slice(7),fetcher,clock(),trustedKeys,'minute'))return reply({error:'not authorized'},403);
  const stub=env.COLLECTOR.getByName('trading-collector-singleton');const status=await stub.fetch('https://internal/status?symbol=BTCUSDT');if(!status.ok)return reply({error:'storage unavailable'},503);
  if((await status.json()).control.minuteRepairId)return reply({pilotId:MINUTE_ID,started:false,alreadyUsed:true});
  try{const seeds=[];const root='https://raw.githubusercontent.com/'+REPO+'/'+MINUTE_SEED+'/';
   const read=async path=>{const r=await fetcher(root+path,{redirect:'manual',signal:AbortSignal.timeout(8000)});if(!r.ok)throw Error('published seed unavailable');const text=await r.text();if(text.length>3000000)throw Error('seed too large');return JSON.parse(text)};
   const bundle=await read('market-collection/state.json');if(bundle.schema!=='ti-collection-bundle-1'||bundle.lastCycle?.accepted!==12)throw Error('invalid published bundle');
   for(const s of SYMBOLS){seeds.push(await read('market-rolling/'+s+'.json'));seeds.push(bundle.markets[s])}
   return stub.fetch('https://internal/minute-start-once',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(seeds)});
  }catch(e){return reply({error:'minute seed fetch failed',detail:String(e.message).slice(0,120)},502)}
 }
 if(request.method!=='POST'||u.pathname!=='/collector-pilot/start'||u.search||clock()>=DEADLINE)return reply({error:'not found'},404);
 const a=request.headers.get('Authorization')??'';if(!a.startsWith('Bearer ')||!await verifyIdentity(a.slice(7),fetcher,clock(),trustedKeys))return reply({error:'not authorized'},403);
 // Replays cannot rearm; fixed immutable original input, never a caller-provided seed.
 const stub=env.COLLECTOR.getByName('trading-collector-singleton');
 const status=await stub.fetch('https://internal/status?symbol=BTCUSDT');if(!status.ok)return reply({error:'storage unavailable'},503);
 if((await status.json()).control.pilotId)return reply({pilotId:PILOT_ID,started:false,alreadyUsed:true});
 try{
  const seeds=[];for(const s of SYMBOLS){
   const historic=seedReader(new Request('https://'+HOST+'/chart-preview/data/'+s+'.json'));
   if(!historic?.ok)throw Error('historical seed unavailable');seeds.push(await historic.json());
   const roll=await fetcher('https://raw.githubusercontent.com/'+REPO+'/'+SEED_REF+'/market-rolling/'+s+'.json',{redirect:'manual',signal:AbortSignal.timeout(8000)});
   if(!roll.ok)throw Error('rolling seed unavailable');const text=await roll.text();if(text.length>2000000)throw Error('seed too large');seeds.push(JSON.parse(text));
  }
  return stub.fetch('https://internal/start-once',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(seeds)});
 }catch(e){return reply({error:'seed fetch failed',detail:String(e.message).slice(0,120)},502)}
}
