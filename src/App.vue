<script setup lang="ts">
import {ref,onMounted,onUnmounted} from 'vue'
import * as echarts from 'echarts'
import {gen,parse,seek,State} from './core'
import {Renderer} from './render'
const bg=ref<HTMLCanvasElement>(),fg=ref<HTMLCanvasElement>(),chartEl=ref<HTMLDivElement>()
const n=ref(5000),T=ref(3600),useKf=ref(true),useWorker=ref(true),layered=ref(true)
const deadList=ref<{t:number;id:number}[]>([]),tm=ref(0),playing=ref(false),speed=ref(30),tip=ref(''),status=ref('点击「生成示例数据」或导入日志'),res=ref<string[][]>([])
// 大数据放在响应式之外，避免 Vue 代理开销
const busy=ref(false)
let D:ReturnType<typeof parse>|null=null,S:State,R:Renderer,chart:echarts.ECharts,idx=0,raf=0,last=0,lastCur=0,dirty=true,source:Blob|null=null,rec:number[]|null=null
const med=(a:number[])=>[...a].sort((x,y)=>x-y)[a.length>>1]
const p95=(a:number[])=>[...a].sort((x,y)=>x-y)[Math.floor(a.length*.95)]

function load(r:ReturnType<typeof parse>){
  playing.value=false;tip.value='';D=r;S=new State(r.meta.n,r.meta.nc);R=new Renderer(bg.value!,fg.value!,r.nodes,r.meta.w);R.layered=layered.value
  idx=seek(S,r.ev,r.kfs,0,true);tm.value=0;T.value=r.meta.T;dirty=true
  chart.setOption({grid:{top:34,bottom:25,left:50,right:10},xAxis:{type:'value',max:r.meta.T},yAxis:{type:'value',name:'存活节点'},
    series:[{type:'line',step:'end',showSymbol:false,data:r.xs.map((x:number,i:number)=>[x,r.ys[i]]),markLine:{symbol:'none',animation:false,data:[{xAxis:0}]}}]})
  deadList.value=r.dt.slice(0,200).map((t:number,i:number)=>({t,id:r.di[i]}))
  status.value=`${r.meta.n} 节点，${r.ev.t.length} 条事件，${r.kfs.length} 个关键帧`
}
// 计时到解析结果返回，界面初始化单独执行。
async function run(file:Blob,workerMode:boolean) {
  let gap=0,lastBeat=performance.now()
  const start=lastBeat
  const sample=()=>{
    const now=performance.now()
    gap=Math.max(gap,now-lastBeat-5)
    lastBeat=now
  }
  const timer=setInterval(sample,5)
  let worker:Worker|undefined
  try {
    const result=workerMode
      ? await new Promise<ReturnType<typeof parse>>((resolve,reject)=>{
          const task=new Worker(new URL('./worker.ts',import.meta.url),{type:'module'})
          worker=task
          task.onmessage=({data})=>data.ok?resolve(data.result):reject(new Error(data.error))
          task.onerror=()=>reject(new Error('Worker 处理日志失败'))
          task.onmessageerror=()=>reject(new Error('无法接收 Worker 的解析结果'))
          task.postMessage(file)
        })
      : parse(await file.text())
    sample()
    return {result,gap,ms:performance.now()-start}
  } finally {
    clearInterval(timer)
    worker?.terminate()
  }
}
async function importLog(getFile:()=>Blob) {
  if(busy.value)return
  busy.value=true
  status.value='正在导入日志…'
  try {
    await new Promise(resolve=>setTimeout(resolve,0))
    const file=getFile()
    const {result}=await run(file,useWorker.value)
    load(result)
    source=file
  } catch(error) {
    status.value=error instanceof Error?error.message:'无法导入日志'
  } finally {
    busy.value=false
  }
}
function makeData(){return importLog(()=>new Blob([JSON.stringify(gen(n.value,T.value))]))}
function onFile(e:Event){
  const input=e.target as HTMLInputElement
  const file=input.files?.[0]
  input.value=''
  if(file)void importLog(()=>file)
}
function jump(v:number){if(!D)return;tm.value=v;idx=seek(S,D.ev,D.kfs,v,useKf.value);dirty=true}
function onSlide(e:Event){jump(+(e.target as HTMLInputElement).value)}
function pick(d:{t:number;id:number}){R.focus=d.id;jump(d.t)}
function onMode(){if(R){R.layered=layered.value;R.ver=-1;dirty=true}}
function onMove(e:MouseEvent){if(!D)return;const r=fg.value!.getBoundingClientRect(),w=D.meta.w
  const i=R.hit((e.clientX-r.left)/r.width*w,(e.clientY-r.top)/r.height*w)
  tip.value=i<0?'':`节点 #${i}  状态 ${['正常','请求中','失效'][S.st[i]]}  能量 ${S.energy(i,tm.value).toFixed(1)}`}
function tick(ts:number){
  const raw=ts-last,dt=Math.min(raw/1000,.1);last=ts;if(rec)rec.push(raw)
  if(D){if(playing.value){tm.value=Math.min(D.meta.T,tm.value+dt*speed.value);if(tm.value>=D.meta.T)playing.value=false
      const m=D.ev.t.length;while(idx<m&&D.ev.t[idx]<=tm.value)S.apply(D.ev,idx++);dirty=true}
    if(dirty){R.draw(S,tm.value);dirty=false}
    if(ts-lastCur>100){lastCur=ts;chart.setOption({series:[{markLine:{data:[{xAxis:tm.value}]}}]})}}
  raf=requestAnimationFrame(tick)}

// ---- 实测：每个指标都是「优化前 vs 优化后」两组对照，取中位数 ----
async function benchDraw(){if(!D||busy.value)return;busy.value=true;playing.value=false;const F=150  // 主线程绘制耗时：不含 GPU 光栅化，丢弃前 10 帧预热
  for(const mode of [false,true]){R.layered=mode;R.times=[];R.ver=-1;let i=seek(S,D.ev,D.kfs,0,true);await new Promise(r=>setTimeout(r))
    for(let f=1;f<=F;f++){const t=D.meta.T*f/F;while(i<D.ev.t.length&&D.ev.t[i]<=t)S.apply(D.ev,i++);R.draw(S,t)}
    const a=R.times.slice(10);res.value.push([`主线程绘制 ${D.meta.n}节点 ${mode?'缓存图标+按需重绘':'节点层逐帧重绘'}`,`中位数 ${med(a).toFixed(2)} ms`,`P95 ${p95(a).toFixed(2)} ms`])}
  onMode();idx=seek(S,D.ev,D.kfs,tm.value,true);dirty=true;busy.value=false}
async function benchPlay(){if(!D||busy.value)return;busy.value=true;const keep=layered.value  // 真实播放 3 秒，用 rAF 帧间隔算帧率（含 GPU 光栅化）
  for(const mode of [false,true]){layered.value=mode;onMode();idx=seek(S,D.ev,D.kfs,0,true);tm.value=0;playing.value=false;await new Promise(r=>setTimeout(r,300))
    rec=[];playing.value=true;await new Promise(r=>setTimeout(r,3000));playing.value=false
    const a=rec.slice(10);rec=null;const fps=1000/(a.reduce((x,y)=>x+y,0)/a.length)
    res.value.push([`播放 ${D.meta.n}节点 ${mode?'缓存图标+按需重绘':'节点层逐帧重绘'}`,`平均 ${fps.toFixed(0)} fps`,`P95 帧间隔 ${p95(a).toFixed(1)} ms`])}
  layered.value=keep;onMode();idx=seek(S,D.ev,D.kfs,0,true);tm.value=0;busy.value=false}
function benchSeek(){if(!D)return;const ts=Array.from({length:80},()=>Math.random()*(D?.meta.T??0)),a:number[][]=[[],[]]
  for(let k=0;k<2;k++){for(let w=0;w<20;w++){seek(S,D.ev,D.kfs,ts[w],k===1)}}  // 预热
  for(const t of ts){for(const k of [0,1]){const t0=performance.now();seek(S,D.ev,D.kfs,t,k===1);a[k].push(performance.now()-t0)}}  // 两种方式交替测
  for(const k of [0,1]){res.value.push([`拖动重建 ${D.ev.t.length}事件 ${k?'关键帧+二分':'从头重放'}`,`中位数 ${med(a[k]).toFixed(2)} ms`,`P95 ${p95(a[k]).toFixed(2)} ms`])}
  idx=seek(S,D.ev,D.kfs,tm.value,true);dirty=true}
async function benchImport(){
  if(busy.value)return
  if(!source)await makeData()
  const file=source
  if(!file)return
  busy.value=true
  const g:number[][]=[[],[]],ms:number[][]=[[],[]]
  try {
    for(let round=0;round<6;round++){
      for(const mode of round%2===0?[1,0]:[0,1]){
        const result=await run(file,mode===1)
        g[mode].push(result.gap)
        ms[mode].push(result.ms)
      }
    }
    for(const mode of [0,1]){
      res.value.push([`导入 ${mode?'Worker 解析':'主线程解析'}（${(file.size/1e6).toFixed(1)}MB）`,`解析阶段最大心跳延迟 ${med(g[mode]).toFixed(0)} ms`,`读取至解析完成 ${med(ms[mode]).toFixed(0)} ms`])
    }
  } catch(error) {
    status.value=error instanceof Error?error.message:'测量失败'
  } finally {
    busy.value=false
  }
}
onMounted(()=>{chart=echarts.init(chartEl.value!);chart.getZr().on('click',(p:any)=>{if(!D)return;const v=chart.convertFromPixel({seriesIndex:0},[p.offsetX,p.offsetY]);if(v)jump(Math.max(0,Math.min(D.meta.T,v[0])))});raf=requestAnimationFrame(tick)})
onUnmounted(()=>cancelAnimationFrame(raf))
</script>
<template>
<div style="font:14px sans-serif;display:flex;gap:16px;padding:12px;flex-wrap:wrap">
  <div>
    <div style="position:relative;width:700px;height:700px;border:1px solid #ccc">
      <canvas ref="bg" width="700" height="700" style="position:absolute"/>
      <canvas ref="fg" width="700" height="700" style="position:absolute" @mousemove="onMove"/>
    </div>
    <div style="height:20px">{{tip}}</div>
  </div>
  <div style="width:480px">
    <h3 style="margin:0 0 8px">仿真调度过程回放工具</h3>
    <div>节点数 <input type="number" v-model.number="n" style="width:70px"> 时长(s) <input type="number" v-model.number="T" style="width:70px">
      <button :disabled="busy" @click="makeData">生成示例数据</button> <input :disabled="busy" type="file" accept=".json" @change="onFile"></div>
    <div style="color:#666;margin:4px 0">{{status}}（示例数据由简化规则生成）</div>
    <div><button @click="playing=!playing">{{playing?'暂停':'播放'}}</button>
      倍速 <select v-model.number="speed"><option>10</option><option>30</option><option>100</option><option>300</option></select> 时间 {{tm.toFixed(0)}}s</div>
    <input type="range" min="0" :max="T" step="1" :value="tm" @input="onSlide" style="width:100%">
    <div ref="chartEl" style="width:480px;height:200px"></div>
    <div style="font-size:12px;color:#666">点击曲线可跳转；失效节点（点击定位，前200条）：</div>
    <div style="height:90px;overflow:auto;border:1px solid #ddd"><div v-for="d in deadList" :key="d.id" @click="pick(d)" style="cursor:pointer;padding:1px 6px">{{d.t.toFixed(0)}}s · 节点 #{{d.id}} 失效</div></div>
    <div><b>对照开关</b>：<label><input type="checkbox" v-model="layered" @change="onMode">分层+离屏缓存</label>
      <label><input type="checkbox" v-model="useKf">关键帧+二分</label>
      <label><input type="checkbox" v-model="useWorker">Worker 解析</label></div>
    <div style="margin:6px 0"><button :disabled="busy" @click="benchDraw">测主线程绘制</button> <button :disabled="busy" @click="benchPlay">测播放帧率</button> <button :disabled="busy" @click="benchSeek">测拖动重建</button> <button :disabled="busy" @click="benchImport">测导入阻塞</button> <button @click="res=[]">清空</button></div>
    <table border="1" cellspacing="0" cellpadding="3" style="border-collapse:collapse"><tr v-for="(r,i) in res" :key="i"><td v-for="(c,j) in r" :key="j">{{c}}</td></tr></table>
  </div>
</div>
</template>

