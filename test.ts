import {gen,parse,seek,State} from './src/core'
const r=parse(JSON.stringify(gen(800,3600,3)),300)
const A=new State(r.meta.n,r.meta.nc),B=new State(r.meta.n,r.meta.nc)
const aliveAt=(t:number)=>{let v=r.ys[0];for(let j=0;j<r.xs.length;j++){if(r.xs[j]<=t)v=r.ys[j];else break}return v}
const ts=[...Array.from({length:40},()=>Math.random()*3600),...r.dt.slice(0,30)] // 含恰好落在失效时刻的边界点
for(const t of ts){seek(A,r.ev,r.kfs,t,true);seek(B,r.ev,r.kfs,t,false)
  for(let i=0;i<r.meta.n;i++)if(A.st[i]!==B.st[i]||A.e[i]!==B.e[i])throw new Error('kf mismatch at '+t)
  if(r.meta.n-A.dead!==aliveAt(t))throw new Error('chart/replay mismatch at '+t+': '+aliveAt(t)+' vs '+(r.meta.n-A.dead))}
console.log('events',r.ev.t.length,'kfs',r.kfs.length,'deaths',r.dt.length,'PASS')
