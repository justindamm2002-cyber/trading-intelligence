// Local workerd integration: real WebSocketPair, SQLite and alarm, synthetic market messages only.
import {WsPilot} from './ws-pilot.mjs';
import {sqliteStorageAdapter} from './persistent-collector.mjs';
const minute=60000;
export class WsRuntimeCollector{
 constructor(ctx){
  this.ctx=ctx;this.storage=sqliteStorageAdapter(ctx.storage);this.virtualNow=Date.now();this.peer=null;this.subscribed=false;
  this.ready=ctx.blockConcurrencyWhile(async()=>{this.pilot=await WsPilot.create(this.storage,async()=>{
   const pair=new WebSocketPair();this.peer=pair[1];this.peer.accept();
   this.peer.addEventListener('message',e=>{const x=JSON.parse(e.data);if(x.op==='subscribe'&&x.args.length===2)this.subscribed=true});
   return pair[0];
  },()=>this.virtualNow)});
 }
 async alarm(){await this.ready;this.virtualNow=Date.now();await this.pilot.alarm()}
 async fetch(request){await this.ready;const p=new URL(request.url).pathname;
  if(p==='/start'&&request.method==='POST')return Response.json({started:await this.pilot.start('local-runtime')});
  if(p==='/emit'&&request.method==='POST'){
   if(!this.subscribed||!this.peer)return Response.json({error:'not connected'}, {status:409});
   const {ts}=await request.json();this.virtualNow=ts;
   for(const symbol of ['BTCUSDT','SOLUSDT'])this.peer.send(JSON.stringify({symbol,ch:'market_kline_1min',ts,data:{o:'57',h:'58',l:'56',c:'57.4',b:'10'}}));
   return Response.json({sent:true});
  }
  if(p==='/stop'&&request.method==='POST'){await this.pilot.stop();return Response.json({stopped:true})}
  if(p==='/status')return Response.json({...await this.pilot.status(),subscribed:this.subscribed});
  return new Response('not found',{status:404});
 }
}
export default {fetch(request,env){return env.COLLECTOR.getByName('ws-local-runtime').fetch(request)}};
