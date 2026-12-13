// Local-only workerd smoke test. Never deploy this file; all market traffic mocked.
import {TradingCollectorCandidate,STEPS,cut} from './persistent-collector.mjs';
export class RuntimeTestCollector extends TradingCollectorCandidate{
 constructor(ctx,env){super(ctx,env);this.collector.fetcher=async url=>{
  const q=new URL(url).searchParams,t=q.get('interval'),step=STEPS[t],end=+q.get('endTime');
  const data=Array.from({length:200},(_,i)=>({time:String(end-(200-i)*step),open:'57',high:'58',low:'56',close:'57.4',baseVol:'10',type:'LAST_PRICE'}));
  return Response.json({code:0,data});
 }}
}
export default {fetch(request,env){return env.COLLECTOR.getByName('local-runtime-test').fetch(request)}};
