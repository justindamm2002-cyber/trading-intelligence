import {depthHtml} from '../edge/quality-depth-ui.mjs';

const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
const scripts=[...depthHtml.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
assert(scripts.length===2,'two scripts');
for(const s of scripts)new Function(s);
const engineSource=depthHtml.slice(depthHtml.indexOf('function rsiSeries('),depthHtml.indexOf('function annotation('));
const ema=depthHtml.match(/const ema=\(a,n\)=>[^\n]+/)[0];
const frame=new Function(ema+'\n'+engineSource+'\nreturn frame;')();
const evidenceSource=depthHtml.slice(depthHtml.indexOf('function structureEvidence('),depthHtml.indexOf('// Report observed transitions'));
const highPivot=depthHtml.match(/(?:const highPivot=[^\n]+|function highPivot\([^\n]+)/)?.[0];
assert(highPivot,'highPivot source');
const evidence=new Function(highPivot+'\n'+evidenceSource+'\nreturn structureEvidence;')();
const TI={bucketOpen:(step,t)=>Math.floor((t-345600000)/step)*step+345600000,structureEvidence:evidence};
const tfSteps={'1m':60000,'3m':180000,'5m':300000,'10m':600000,'15m':900000,'1h':3600000,'4h':14400000,'1d':86400000,'1w':604800000};
const markets={},rowsByMarket={};
let profiles=0;
for(const [symbol,base] of [['SOLUSDT',57],['BTCUSDT',47000]]){
 const frames={},raw={};
 for(const [t,step] of Object.entries(tfSteps)){
  const end=t==='1w'?Math.floor((1797177600000-345600000)/step)*step+345600000:Math.floor(1797177600000/step)*step;
  const rows=Array.from({length:620},(_,i)=>{const c=base*(1+.012*Math.sin(i/9)+.005*Math.sin(i/2.5)+i*.000008),o=base*(1+.012*Math.sin((i-1)/9)+.005*Math.sin((i-1)/2.5)+(i-1)*.000008);return {t:end-(620-i)*step,o,h:Math.max(c,o)*1.001,l:Math.min(c,o)*.999,c,v:100+(i%37)*3}});
  const f=frame(rows,step);
  assert(f.profile.bins.length===24,'profile 24 bins');
  assert(Math.abs(f.profile.bins.reduce((s,b)=>s+b.v,0)-rows.slice(-60).reduce((s,b)=>s+b.v,0))<1e-8,'profile conserves volume');
  assert(f.profile.val<=f.profile.poc&&f.profile.poc<=f.profile.vah,'value area');
  frames[t]=f;raw[t]=rows;profiles++;
 }
 markets[symbol]={schema:'ti-chart-snapshot-1',symbol,source:'SYNTHETIC TEST',asof:1797177600001,frames,notes:'TEST ONLY'};
 rowsByMarket[symbol]=raw;
}
const staticIds=[...depthHtml.split('<script>')[0].matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert(new Set(staticIds).size===staticIds.length,'unique static ids');
const storage=new Map(),local={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)};
function mockDom(){
 const nodes=new Map();
 function node(){return {children:[],dataset:{},open:false,style:{},listeners:{},classList:{toggle(){},add(){},remove(){}},setAttribute(){},addEventListener(k,f){this.listeners[k]=f},append(...a){this.children.push(...a)},appendChild(a){this.children.push(a);return a},replaceChildren(...a){this.children=a},getBoundingClientRect(){return {width:374,height:400,left:0}}}}
 for(const id of [...staticIds,'cross','crossline','crossdot'])nodes.set(id,node());
 nodes.get('rsiPanel').open=true;nodes.get('macdPanel').open=true;
 return {getElementById:id=>nodes.get(id)??null,createElement:node,createTextNode:s=>s};
}
function run(extra){return new Function('document','localStorage','window','ResizeObserver','requestAnimationFrame','markets','TI',scripts[0]+'\n'+extra)(mockDom(),local,{addEventListener(){},dispatchEvent(){}},class{observe(){}},()=>1,markets,TI)}
const result=run("const assert=(ok,msg)=>{if(!ok)throw Error(msg)};let views=0;\nassert(rsiPreset==='single','RSI14 default');\nfor(const [sym,s] of Object.entries(markets)){data=s;for(const t of Object.keys(s.frames)){tf=t;offset=0;count=40;render();const chart=$('chart').innerHTML;\nassert($('instrument').textContent.startsWith(sym),'symbol');\nassert(!/NaN|Infinity/.test(chart),'finite chart '+sym+' '+t);\nassert(chart.includes('class=\"candle\"'),'candles');\nassert(chart.includes('data-profile-bin'),'profile');\nassert($('rsiChart').innerHTML.includes('data-period=\"14\"'),'RSI14');\nassert($('macdChart').innerHTML.includes('<path'),'MACD');\nassert(!$('chartViewNotice').textContent,'no history notice');\nassert($('macdValue').children.length===3,'MACD values');views++}}\nconst f=data.frames[tf],input=toggleInputs.get('ema200');flags.ema200=false;saveUI();modeSet('focus');assert(!flags.ema200,'mode preserves flag');assert(toggleInputs.get('ema200')===input,'stable checkbox node');\nassert(JSON.parse(localStorage.getItem(uiKey)).flags.ema200===false,'flag persisted');assert(viewportContext(f)===viewportContext(f),'viewport context reused');\n$('allLayers').onclick();assert(Object.values(flags).every(Boolean),'all layers');\noffset=4;draw(f,context(f));assert(!$('chartViewNotice').hidden,'history notice');assert(!$('chart').innerHTML.includes('data-profile-bin'),'no future profile');\noffset=0;data.displayOnly=true;draw(f,context(f));assert($('chart').innerHTML.includes('data-profile-state=\"historical\"'),'historical profile retained');assert(!$('chartViewNotice').hidden&&$('chartViewNotice').textContent.includes('Keine Live-Signale'),'display-only notice');data.displayOnly=false;data.analysisHistorical=true;draw(f,context(f));assert($('chart').innerHTML.includes('data-profile-state=\"historical\"'),'historical profile without tick');data.analysisHistorical=false;draw(f,context(f));assert($('chart').innerHTML.includes('data-profile-state=\"current\"'),'fresh profile restores');data.analysisHistorical=true;const center=f.bars.at(-1).c,delta=f.atr*.05,i=f.bars.length-5,c={...context(f),R:{p:center+delta},S:{p:center-delta},higher:[],gaps:[{i,lo:center-delta,hi:center+delta,side:'bull',rank:1}],obs:[{i,lo:center-2*delta,hi:center-delta,side:'bear'}],lsobs:[]};draw(f,c);assert($('chart').innerHTML.includes('H·FVG 1'),'historical FVG');assert($('chart').innerHTML.includes('H·OB'),'historical OB');assert($('chart').innerHTML.includes('H·R ')&&$('chart').innerHTML.includes('H·S '),'historical S/R');assert(Object.values(flags).every(Boolean),'historical state does not reset flags');data.analysisHistorical=false;\nconst copy={...f,bars:f.bars.map(b=>({...b,gap:true}))};draw(copy,context(f));assert($('chart').innerHTML.includes('Keine Kerzen'),'all-gap notice');\nassert(!/NaN|Infinity/.test($('chart').innerHTML),'all-gap finite');\n$('navLayers').onclick();assert($('layerPanel').open,'nav layers');$('navLevels').onclick();assert($('levelsPanel').open,'nav levels');\nconst divFrame={...f,bars:f.bars.map(b=>({...b})),piv:[{i:600,p:47000,label:'LL'},{i:610,p:46900,label:'LL'}]};\nObject.assign(divFrame.bars[600],{rsi:25,macd:-.5});Object.assign(divFrame.bars[610],{rsi:40,macd:-.2});\ndata={...data,frames:{...data.frames,[tf]:divFrame}};offset=0;count=40;\nconst dv=viewDivergences(divFrame,580,620,true);assert(dv.length===2,'two confirmed divergence kinds');\ndraw(divFrame,context(divFrame));assert($('chart').innerHTML.includes('data-divergence=\"rsi\"'),'price divergence');assert($('rsiChart').innerHTML.includes('data-divergence=\"rsi\"'),'RSI divergence');assert($('macdChart').innerHTML.includes('data-divergence=\"macd\"'),'MACD divergence');\noffset=4;draw(divFrame,context(divFrame));assert(!$('chart').innerHTML.includes('data-divergence='),'history suppresses current divergences');\noffset=0;flags.ema200=false;saveUI();$('rsiPreset').onchange({target:{value:'triple'}});$('macdPanel').open=false;$('macdPanel').listeners.toggle();\nreturn {views,additionalChecks:25};");
const reloaded=run("if(flags.ema200!==false||rsiPreset!=='triple'||$('macdPanel').open!==false)throw Error('reload preference mismatch');return true;");
const resultOut={syntax:scripts.length,profiles,views:result.views,additionalChecks:result.additionalChecks,reloaded,realMarketRequests:0,scope:'JS engine + strict mock DOM; not browser, not iPhone'};

console.log('DEPTH_UI_OFFLINE_UNIT_OK',JSON.stringify(resultOut));
