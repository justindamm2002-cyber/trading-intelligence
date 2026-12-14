// Independent, straightforward reference calculation: do not use engine suffix arrays or its zone output to construct expected FVGs/pivots.
export function checkFrame(a,f,check){
 const near=(x,y)=>Number.isFinite(x)&&Number.isFinite(y)&&Math.abs(x-y)<=1e-10*Math.max(1,Math.abs(x),Math.abs(y));
 const stats={bars:a.length,pivots:0,fvg:0,levels:0,ob:0,lsob:0};
 const atrAt=Array(a.length).fill(null),tr=[];for(let i=1;i<a.length;i++){const prev=a[i-1].c,b=a[i];tr.push(Math.max(b.h-b.l,Math.abs(b.h-prev),Math.abs(b.l-prev)));if(i===14)atrAt[i]=tr.reduce((s,x)=>s+x,0)/14;else if(i>14)atrAt[i]=atrAt[i-1]+(tr.at(-1)-atrAt[i-1])/14}
 check(near(f.atr,atrAt.at(-1)),'Wilder ATR');
 const expectedP=[],prev={};for(let i=2;i<a.length-2;i++)for(const side of ['h','l']){
  const p=a[i][side],neighbors=[a[i-2],a[i-1],a[i+1],a[i+2]];
  if(!neighbors.every(x=>side==='h'?p>x.h:p<x.l))continue;
  const prior=prev[side],label=prior===undefined?(side==='h'?'H':'L'):side==='h'?(p>prior?'HH':p<prior?'LH':'EQH'):(p>prior?'HL':p<prior?'LL':'EQL');
  prev[side]=p;expectedP.push({i,p,label});
 }
 check(JSON.stringify(f.piv)===JSON.stringify(expectedP),'all confirmed pivots / labels');stats.pivots=f.piv.length;
 const expectedF=[];for(let i=15;i<a.length;i++){const x=a[i-2],y=a[i],atr=atrAt[i-1],future=a.slice(i+1);
  if(y.l>x.h+.05*atr){let hi=y.l;for(const z of future)hi=Math.min(hi,z.l);if(hi>x.h)expectedF.push({i,side:'bull',lo:x.h,hi,originalLo:x.h,originalHi:y.l,remaining:(hi-x.h)/(y.l-x.h),touched:future.some(z=>z.l<=y.l)})}
  if(y.h<x.l-.05*atr){let lo=y.h;for(const z of future)lo=Math.max(lo,z.h);if(lo<x.l)expectedF.push({i,side:'bear',lo,hi:x.l,originalLo:y.h,originalHi:x.l,remaining:(x.l-lo)/(x.l-y.h),touched:future.some(z=>z.h>=y.h)})}
 }
 check(f.gaps.length===expectedF.length,'all active FVGs');
 for(let i=0;i<expectedF.length;i++){const x=expectedF[i],y=f.gaps[i];check(x.i===y.i&&x.side===y.side&&x.touched===y.touched&&['lo','hi','originalLo','originalHi','remaining'].every(k=>near(x[k],y[k])),'FVG formation and mitigation '+i);check(near(y.impulse,Math.abs(a[y.i-1].c-a[y.i-1].o)/atrAt[y.i-1]),'FVG impulse')}
 stats.fvg=f.gaps.length;
 const levels=expectedP.filter(p=>a.slice(p.i+1).every(b=>['H','HH','LH','EQH'].includes(p.label)?b.c<=p.p:b.c>=p.p));
 check(levels.length===f.majorLevels.length,'all unbroken levels');
 for(let i=0;i<levels.length;i++){const p=levels[i],z=f.majorLevels[i],b=a[p.i],high=['H','HH','LH','EQH'].includes(p.label);const body=high?Math.max(b.o,b.c):Math.min(b.o,b.c),edge=Math.max(b.l,Math.min(b.h,body)),lo=high?Math.max(edge,p.p-.35*f.atr):p.p,hi=high?p.p:Math.min(edge,p.p+.35*f.atr);
  check(z.t===b.t&&z.kind===(high?'resistance':'support')&&near(z.p,p.p)&&near(z.lo,lo)&&near(z.hi,hi)&&z.lo<=z.p&&z.p<=z.hi,'support/resistance bounds and lifecycle');
 }
 stats.levels=f.majorLevels.length;
 for(const z of [...f.obs,...f.lsobs]){
  const i=z.confirmI,j=z.sourceI,b=a[j],x=a[i],bull=z.side==='bull',sign=bull?1:-1,atr=atrAt[i-1],swept=z.sweepI!==undefined;
  check(z.i===i&&j<i&&i-j<=3&&z.lo===b.l&&z.hi===b.h&&!b.boundsAdjusted&&!x.boundsAdjusted&&z.lo<z.hi,'zone origin/confirmation');
  check(sign*(x.c-x.o)>=atr,'displacement uses prior ATR');
  check(a.slice(j+1).every(v=>bull?v.c>=b.l:v.c<=b.h),'zone not invalidated by close');
  check(z.touched===a.slice(i+1).some(v=>bull?v.l<=b.h:v.h>=b.l),'zone touch uses reported extremes');
  if(!swept){const window=a.slice(i-10,i);check(sign*(b.c-b.o)<0&&(bull?x.c>Math.max(...window.map(v=>v.h)):x.c<Math.min(...window.map(v=>v.l))),'OB prior range and opposite source');stats.ob++}
  else {const p=expectedP.filter(p=>p.i+3<=j&&(bull?!['H','HH','LH','EQH'].includes(p.label):['H','HH','LH','EQH'].includes(p.label))).at(-1);check(p&&p.i===z.referenceI&&p.p===z.referencePrice&&!a[p.i].boundsAdjusted&&z.sweepI===j,'LSOB previously known reference');check(bull?b.l<p.p&&b.c>p.p&&x.c>b.h:b.h>p.p&&b.c<p.p&&x.c<b.l,'LSOB sweep and displacement');stats.lsob++}
 }
 return stats;
}
