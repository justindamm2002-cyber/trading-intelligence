// Bounded central WebSocket transport candidate. No production import, no REST.
import {ObservationStore,CHANNEL} from './ws-observation.mjs';
import {SYMBOLS} from './persistent-collector.mjs';
export const WS_LEASE=5*60000, HEARTBEAT=15000, MAX_CONNECTIONS=2, EXTENDED_LEASE=30*60000, EXTENDED_CONNECTIONS=3;
const URL='https://fapi.bitunix.com/public/';
export async function connectBitunix(fetcher=fetch){
 // Bound the handshake without binding the upgraded socket to a permanently scheduled abort signal.
 let timer,expired=false;
 const request=Promise.resolve().then(()=>fetcher(URL,{headers:{Upgrade:'websocket'},redirect:'manual'})).then(r=>{
  if(expired){try{if(r.webSocket){r.webSocket.accept();r.webSocket.close(1000,'late handshake')}}catch{}throw Error('late WebSocket handshake')}
  return r;
 });
 let r;try{r=await Promise.race([request,new Promise((_,reject)=>{timer=setTimeout(()=>{expired=true;reject(Error('WebSocket handshake timeout'))},8000)})])}finally{clearTimeout(timer)}
 if(r.status!==101||!r.webSocket){const e=Error('WebSocket handshake '+r.status);e.httpStatus=r.status;throw e;}
 return r.webSocket;
}
export class WsPilot{
 constructor(storage,store,connector=connectBitunix,clock=Date.now){this.storage=storage;this.store=store;this.connector=connector;this.clock=clock;this.socket=null;this.last={};this.wireLast={};this.rejected={};this.recovery=null;this.received=0;this.closed=false;this.running=false;this.lastClose=null;this.reported=0}
 static async create(storage,connector=connectBitunix,clock=Date.now){return new WsPilot(storage,await ObservationStore.restore(storage),connector,clock)}
 async start(id,replaceStopped=null,{duration=WS_LEASE,connections=MAX_CONNECTIONS}={}){
  if(![WS_LEASE,EXTENDED_LEASE].includes(duration)||!Number.isInteger(connections)||connections<1||connections>(duration===WS_LEASE?MAX_CONNECTIONS:EXTENDED_CONNECTIONS))throw Error('invalid lease budget');
  const now=this.clock();const started=await this.storage.transaction(async tx=>{
   const previous=await tx.get('ws-control');if(previous&&(previous.active||previous.id!==replaceStopped||previous.id===id))return false;
   await tx.put('ws-control',{id,startedAt:now,until:now+duration,connections,attempts:0,nextAt:now,active:true,error:null,lastClose:null,received:0});
   await tx.setAlarm(now);return true;
  });if(started){this.closed=false;this.received=0;this.reported=0;this.lastClose=null;this.wireLast={};this.rejected={};this.recovery=null}return started;
 }
 closeSocket(){const s=this.socket;this.socket=null;this.store.book.disconnect(this.store.book.generation);this.last={};this.wireLast={};this.recovery=null;try{s?.close(1000,'pilot closed')}catch{}}
 async stop(error=null){
  this.closed=true;this.closeSocket();
  await this.store.checkpoint(this.clock(),true);
  await this.storage.transaction(async tx=>{const c=await tx.get('ws-control');if(c){c.active=false;c.error=error??c.error;c.received=(c.received??0)+this.received-this.reported;c.lastClose=this.lastClose??c.lastClose;c.stoppedAt=this.clock();await tx.put('ws-control',c);this.reported=this.received}await tx.deleteAlarm()});
 }
 async alarm(){
  if(this.running)return;this.running=true;
  try{
   const now=this.clock(),c=await this.storage.get('ws-control');
   if(!c?.active||now>=c.until){if(c?.active)await this.stop();else await this.storage.deleteAlarm();return}
   if(this.closed){await this.stop('runtime closed');return}
   // Persist observed elapsed rows before reconnecting; never promote them to native REST.
   await this.store.checkpoint(now);
   if(this.received!==this.reported||this.lastClose){const n=this.received;c.received=(c.received??0)+n-this.reported;c.lastClose=this.lastClose??c.lastClose;await this.storage.put('ws-control',c);this.reported=n}
   if(this.socket&&now-this.openedAt>30000){
    const stale=SYMBOLS.filter(s=>now-(this.wireLast[s]??this.openedAt)>30000);
    // A malformed candle is a quality failure, not proof of a disconnected transport.
    // Recover a silent subscription once without discarding the healthy market's stream.
    if(stale.length&&stale.length<SYMBOLS.length&&!this.recovery){
      try{this.socket.send(JSON.stringify({op:'unsubscribe',args:stale.map(symbol=>({symbol,ch:CHANNEL}))}));this.recovery={symbols:stale,at:now,phase:'unsubscribed'};for(const s of stale)delete this.store.book.live[s]}catch{this.closeSocket()}
    }else if(this.recovery?.phase==='unsubscribed'){
      try{this.socket.send(JSON.stringify({op:'subscribe',args:this.recovery.symbols.map(symbol=>({symbol,ch:CHANNEL}))}));this.recovery={...this.recovery,phase:'subscribed',at:now}}catch{this.closeSocket()}
    }else if(stale.length&&(!this.recovery||now-this.recovery.at>=45000)){
      this.lastClose={event:'silent-channel',symbols:stale,at:now,ageMs:now-this.openedAt};this.closeSocket()
    }
   }
   if(this.socket){
    try{this.socket.send(JSON.stringify({op:'ping',ping:Math.floor(now/1000)}))}catch{this.closeSocket()}
   }
   if(!this.socket){
    if(c.attempts>=(c.connections??MAX_CONNECTIONS)){await this.stop('connection budget exhausted');return}
    if(now<c.nextAt){await this.storage.setAlarm(Math.min(c.nextAt,c.until));return}
    // Reserve connection attempt before outbound operation, including after runtime eviction.
    c.attempts++;c.nextAt=now+(c.connections===EXTENDED_CONNECTIONS?60000:30000);await this.storage.put('ws-control',c);await this.storage.setAlarm(Math.min(now+HEARTBEAT,c.until));
    let ws;
    try{
     ws=await this.connector();if(this.clock()>=c.until||this.closed){try{ws.close()}catch{}await this.stop();return}
     this.socket=ws;this.openedAt=this.clock();const generation=this.store.book.connect();
     ws.addEventListener('message',e=>{
      if(this.socket!==ws||this.clock()>=c.until)return;
      if(typeof e.data!=='string'||e.data.length>16384)return;
      try{const p=JSON.parse(e.data),at=this.clock();if(p.ch!==CHANNEL||!SYMBOLS.includes(p.symbol))return;this.wireLast[p.symbol]=at;if(this.store.book.ingest(p,at,generation)){this.last[p.symbol]=at;this.received++}else this.rejected[p.symbol]=(this.rejected[p.symbol]??0)+1}catch{}
     });
     for(const name of ['close','error'])ws.addEventListener(name,e=>{if(this.socket===ws){this.lastClose={event:name,code:Number.isInteger(e.code)?e.code:null,reason:String(e.reason??e.message??'').slice(0,120),at:this.clock(),ageMs:this.clock()-this.openedAt};this.closeSocket()}});
     ws.accept();ws.send(JSON.stringify({op:'subscribe',args:SYMBOLS.map(symbol=>({symbol,ch:CHANNEL}))}));
    }catch(e){if(this.socket===ws)this.closeSocket();else try{ws?.close()}catch{}c.error=String(e.message).slice(0,120);await this.storage.put('ws-control',c);if(e.httpStatus===429||e.httpStatus===403){await this.stop(c.error);return}}
   }
   await this.storage.setAlarm(Math.min(this.clock()+HEARTBEAT,c.until));
  }finally{this.running=false}
 }
 async status(){const c=await this.storage.get('ws-control');return {schema:'ti-ws-pilot-1',control:c??null,connected:!!this.socket,received:(c?.received??0)+this.received-this.reported,last:{...this.last},wireLast:{...this.wireLast},rejected:{...this.rejected},recovery:this.recovery,lastClose:this.lastClose??c?.lastClose??null,observations:this.store.book.snapshot()}}
}
