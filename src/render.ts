import type {State} from './core'
const COL=['#2e9e6b','#e6a700','#8a8a8a']
function dot(c:CanvasRenderingContext2D,x:number,y:number,col:string){
  c.beginPath();c.arc(x,y,4,0,7);c.shadowColor=col;c.shadowBlur=6;c.fillStyle=col;c.fill();c.shadowBlur=0;c.strokeStyle='#fff';c.lineWidth=1;c.stroke()}
export class Renderer{
  layered=true;focus=-1;times:number[]=[];ver=-1;sc:number;spr:HTMLCanvasElement[];grid=new Map<number,number[]>()
  constructor(public bg:HTMLCanvasElement,public fg:HTMLCanvasElement,public nodes:Float32Array,W:number){
    this.sc=bg.width/W
    // 离屏缓存：每种状态的节点图标只画一次，之后 drawImage 贴图
    this.spr=COL.map(c=>{const s=document.createElement('canvas');s.width=s.height=16;dot(s.getContext('2d')!,8,8,c);return s})
    for(let i=0;i<nodes.length/2;i++){const k=Math.floor(nodes[2*i]/40)*1000+Math.floor(nodes[2*i+1]/40);const a=this.grid.get(k);a?a.push(i):this.grid.set(k,[i])}
  }
  // 命中检测：均匀网格索引，只查鼠标所在格及相邻 8 格
  hit(x:number,y:number){let b=-1,bd=100;const cx=Math.floor(x/40),cy=Math.floor(y/40)
    for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(const i of this.grid.get((cx+dx)*1000+cy+dy)||[]){
      const d=(this.nodes[2*i]-x)**2+(this.nodes[2*i+1]-y)**2;if(d<bd){bd=d;b=i}}
    return b}
  draw(S:State,t:number){
    const t0=performance.now(),b=this.bg.getContext('2d')!,f=this.fg.getContext('2d')!,k=this.sc,N=this.nodes.length/2,W=this.bg.width
    if(!this.layered){b.clearRect(0,0,W,W);for(let i=0;i<N;i++)dot(b,this.nodes[2*i]*k,this.nodes[2*i+1]*k,COL[S.st[i]])}
    else if(this.ver!==S.ver){b.clearRect(0,0,W,W);for(let i=0;i<N;i++)b.drawImage(this.spr[S.st[i]],this.nodes[2*i]*k-8,this.nodes[2*i+1]*k-8);this.ver=S.ver}
    f.clearRect(0,0,W,W)
    for(let c=0;c<S.nc;c++){const[x,y]=S.pos(c,t),m=c*8;f.fillStyle=f.strokeStyle=c?'#d33':'#36c'
      f.globalAlpha=.3;f.beginPath();f.moveTo(S.mv[m]*k,S.mv[m+1]*k);f.lineTo(S.mv[m+2]*k,S.mv[m+3]*k);f.stroke()
      if(t<S.mv[m+7]){f.globalAlpha=.2;f.beginPath();f.arc(x*k,y*k,S.mv[m+6]*k,0,7);f.fill()}
      f.globalAlpha=1;f.fillRect(x*k-5,y*k-5,10,10)}
    if(this.focus>=0){f.strokeStyle='#e0245e';f.lineWidth=2;f.beginPath();f.arc(this.nodes[2*this.focus]*k,this.nodes[2*this.focus+1]*k,10,0,7);f.stroke();f.lineWidth=1}
    this.times.push(performance.now()-t0)
  }
}
