// Session-owned Bitunix history: no timer, socket, server lease, or background collector.
export function createSessionHistory({fetcher=fetch,clock=Date.now,storage=null,spacing=2000,wait=(ms,signal)=>new Promise((resolve,reject)=>{if(signal.aborted)return reject(signal.reason);const stop=()=>{clearTimeout(timer);reject(signal.reason)};const timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve()},ms);signal.addEventListener('abort',stop,{once:true})}),endpoint='https://fapi.bitunix.com/api/v1/futures/market/kline'}={}){
 const step={'1m':60000,'5m':300000,'15m':900000,'1h':3600000,'4h':14400000,'1d':86400000,'1w':604800000},target={'1m':1802,'5m':1202,'15m':600,'1h':600,'4h':600,'1d':600,'1w':300},venue='bitunix-futures-last',prefix='ti-session-v1:',keys=Object.keys(step),memory=new Map();
 const transport=new URL(endpoint).pathname==='/kline'?'Proxy':'Direkt';
 const cut=(t,at)=>{const off=t==='1w'?345600000:0;return Math.floor((at-off)/step[t])*step[t]+off};
 const insist=(v,m)=>{if(!v)throw Error(m)};const alive=s=>{if(s.aborted)throw s.reason??Error('session stopped')};
 const read=k=>{try{return JSON.parse(storage?.getItem(prefix+k)??'null')}catch{return null}};
 const write=(k,v)=>{try{storage?.setItem(prefix+k,JSON.stringify(v))}catch{}};
 let next=0,queue=Promise.resolve(),blockedUntil=0,blockReason='';
 function pause(ms,reason){blockedUntil=Math.max(blockedUntil,clock()+ms);blockReason=reason;write('cooldown',{until:blockedUntil,reason});throw Error(reason)}
 function cooldown(){const p=read('cooldown');if(Number.isSafeInteger(p?.until)&&p.until>blockedUntil){blockedUntil=p.until;blockReason=p.reason}if(clock()<blockedUntil)throw Error((blockReason||'Abrufpause')+' · erneut ab '+new Date(blockedUntil).toLocaleTimeString())}
 function validate(rows,t,s,stamp,cap){insist(Array.isArray(rows)&&rows.length>0&&rows.length<=cap,'Ungültige Kerzenanzahl '+t);const d=step[t],out=[...rows].sort((a,b)=>+a.time-+b.time);for(let i=0;i<out.length;i++){const r=out[i],n=+r.time;insist(Number.isSafeInteger(n)&&n>0&&cut(t,n)===n&&n+d<=stamp&&(!i||n-+out[i-1].time===d),'Offene, doppelte oder fehlende Kerze '+t);insist((r.symbol===undefined||r.symbol===s)&&(r.type===undefined||r.type==='LAST_PRICE'),'Falscher Markt/Kurstyp');for(const k of ['open','high','low','close','baseVol'])insist(['string','number'].includes(typeof r[k])&&String(r[k]).trim()&&Number.isFinite(+r[k])&&(k==='baseVol'?+r[k]>=0:+r[k]>0),'Ungültiger Wert '+k);insist(+r.high>=+r.low,'Ungültige OHLC-Spanne');}return out}
 function cached(s,t,now){const p=memory.get(s+':'+t)??read(s+':'+t);try{insist(p?.symbol===s&&p.tf===t&&p.venue===venue&&Number.isSafeInteger(p.stamp)&&p.stamp<=now,'Cache identity');return {...p,rows:validate(p.rows,t,s,p.stamp,target[t])}}catch{return null}}
 async function page(s,t,end,signal){alive(signal);cooldown();if(clock()<next)await wait(next-clock(),signal);alive(signal);cooldown();next=clock()+spacing;
  const u=new URL(endpoint);u.search=new URLSearchParams({symbol:s,interval:t,type:'LAST_PRICE',endTime:String(end),limit:'200'});let res;
  try{res=await fetcher(u.href,{signal:AbortSignal.any([signal,AbortSignal.timeout(10000)]),cache:'no-store',redirect:'error',headers:{Accept:'application/json'}})}catch(e){alive(signal);pause(60000,'REST-Verbindung nicht erreichbar (Netz/CORS/Timeout nicht unterscheidbar)')}
  alive(signal);const hint=res.headers.get('Retry-After'),seconds=hint&&/^\d+$/.test(hint)?Number(hint)*1000:Math.max(0,Date.parse(hint??'')-clock())||0;
  if(!res.ok){let detail='';try{const body=await res.text();if(body.length<=4096){const p=JSON.parse(body);if(typeof p.error==='string')detail=' · '+p.error.slice(0,120)}}catch{}alive(signal);pause(Math.max(60000,seconds),'Bitunix REST HTTP '+res.status+detail)}
  let p;try{const raw=await res.text();alive(signal);insist(raw.length<=262144,'Antwort zu groß');p=JSON.parse(raw)}catch(e){alive(signal);pause(60000,'Ungültige REST-Antwort')}
  if(p?.code!==0)pause(Math.max(60000,seconds),'Bitunix REST API '+String(p?.code??'unbekannt'));
  insist((p.symbol===undefined||p.symbol===s)&&Array.isArray(p.data)&&p.data.length<=200,'Falsche REST-Seite');
  const stamp=transport==='Proxy'?Number(res.headers.get('X-TI-Kline-AsOf')):clock();insist(Number.isSafeInteger(stamp)&&stamp>=end&&stamp<=clock()+5000,'Unbekannter originaler REST-Abrufzeitpunkt');
  const rows=p.data.filter(r=>+r.time<end);insist(p.data.every(r=>+r.time<=end),'REST lieferte zukünftige Kerze');if(!rows.length)return {rows:[],stamp};
  const out=validate(rows,t,s,end,200);insist(+out.at(-1).time+step[t]===end,'Letzter bestätigter Kerzenschluss fehlt '+t);return {rows:out,stamp};
 }
 async function frame(s,t,signal,progress){const now=clock(),end=cut(t,now-2000),d=step[t],old=cached(s,t,now),m=new Map();let cursor=end,stamp=old?.stamp??0,requests=0,exhausted=false;
  if(old)for(const r of old.rows)if(+r.time<end)m.set(+r.time,r);
  const contiguous=()=>{const out=[];for(let k=end-d;m.has(k)&&out.length<target[t];k-=d)out.push(m.get(k));return out.reverse()};
  let rows=contiguous();if(rows.length===target[t]||(t==='1w'&&old?.exhausted&&rows.length>=60&&rows.length===old.rows.length))return {...old,rows};
  while(rows.length<target[t]){alive(signal);if(rows.length)cursor=+rows[0].time;else cursor=end;
   if(++requests>Math.ceil(target[t]/199)+2)throw Error('Begrenzte Historienabfrage ausgeschöpft '+t);
   progress({symbol:s,tf:t,loaded:rows.length,target:target[t],requests});const result=await page(s,t,cursor,signal),fresh=result.rows;alive(signal);if(cursor===end&&fresh.length)stamp=result.stamp;if(!fresh.length){exhausted=true;break}for(const r of fresh)m.set(+r.time,r);const before=rows.length;rows=contiguous();insist(rows.length>before,'Historie ohne Fortschritt '+t);if(fresh.length<199){exhausted=true;break}
  }
  insist(rows.length===target[t]||(t==='1w'&&exhausted&&rows.length>=60),'Zu wenig lückenlose Historie '+t+' ('+rows.length+'/'+target[t]+')');
  const p={symbol:s,tf:t,venue,stamp,rows,exhausted,transport};memory.set(s+':'+t,p);write(s+':'+t,p);return p;
 }
 async function run(s,signal,progress){insist(['BTCUSDT','SOLUSDT'].includes(s),'Ungültiger Markt');alive(signal);cooldown();const frames={},frameAsOf={},frameSources={},frameQuality={};async function loadFrame(t){const p=await frame(s,t,signal,progress);frames[t]={code:0,data:p.rows};frameAsOf[t]=p.stamp;frameSources[t]='Bitunix REST · Sitzung ('+(p.transport??transport)+')';frameQuality[t]={historyBreak:null,boundsIssues:p.rows.filter(r=>+r.high<Math.max(+r.open,+r.close)||+r.low>Math.min(+r.open,+r.close)).length,warmup:p.rows.length,target:target[t]};progress({symbol:s,tf:t,loaded:p.rows.length,target:target[t],done:true})}for(const t of keys)await loadFrame(t);for(const t of keys)if(+frames[t].data.at(-1).time+step[t]<cut(t,clock()-2000))await loadFrame(t);alive(signal);return {schema:'ti-session-history-1',venue,symbol:s,asof:Math.max(...Object.values(frameAsOf)),weeklyAsOf:frameAsOf['1w'],frames,frameAsOf,frameSources,frameQuality}}
 return {load(s,signal,progress=()=>{}){const task=queue.then(()=>run(s,signal,progress));queue=task.catch(()=>{});return task},cooldownUntil:()=>Math.max(blockedUntil,read('cooldown')?.until??0)};
}
