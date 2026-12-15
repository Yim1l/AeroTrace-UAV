import type { State } from "./core";
const COL = ["#2e9e6b", "#e6a700", "#8a8a8a"];
function dot(c: CanvasRenderingContext2D, x: number, y: number, col: string) {
  c.beginPath();
  c.arc(x, y, 4, 0, 7);
  c.shadowColor = col;
  c.shadowBlur = 6;
  c.fillStyle = col;
  c.fill();
  c.shadowBlur = 0;
  c.strokeStyle = "#fff";
  c.lineWidth = 1;
  c.stroke();
}
export class Renderer {
  zoom = 1;
  dx = 0;
  dy = 0;
  cache = new Uint8Array(0);
  layered = true;
  focus = -1;
  times: number[] = [];
  ver = -1;
  sc: number;
  spr: HTMLCanvasElement[];
  grid = new Map<number, number[]>();
  constructor(
    public bg: HTMLCanvasElement,
    public fg: HTMLCanvasElement,
    public nodes: Float32Array,
    W: number,
  ) {
    this.sc = bg.width / W;
    // 离屏缓存：每种状态的节点图标只画一次，之后 drawImage 贴图
    this.spr = COL.map((c) => {
      const s = document.createElement("canvas");
      s.width = s.height = 16;
      dot(s.getContext("2d")!, 8, 8, c);
      return s;
    });
    for (let i = 0; i < nodes.length / 2; i++) {
      const k =
        Math.floor(nodes[2 * i] / 40) * 1000 +
        Math.floor(nodes[2 * i + 1] / 40);
      const a = this.grid.get(k);
      a ? a.push(i) : this.grid.set(k, [i]);
    }
  }
  // 命中检测：均匀网格索引，只查鼠标所在格及相邻 8 格
  hit(x: number, y: number) {
    let b = -1,
      bd = 100;
    const cx = Math.floor(x / 40),
      cy = Math.floor(y / 40);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (const i of this.grid.get((cx + dx) * 1000 + cy + dy) || []) {
          const d =
            (this.nodes[2 * i] - x) ** 2 + (this.nodes[2 * i + 1] - y) ** 2;
          if (d < bd) {
            bd = d;
            b = i;
          }
        }
    return b;
  }
  draw(S: State, t: number) {
    const t0 = performance.now(),
      b = this.bg.getContext("2d")!,
      f = this.fg.getContext("2d")!,
      k = this.sc * this.zoom,
      N = this.nodes.length / 2,
      W = this.bg.width;
    b.save();
    f.save();
    b.translate(this.dx, this.dy);
    f.translate(this.dx, this.dy);
    const left = -this.dx,
      top = -this.dy;
    if (!this.layered) {
      b.clearRect(left, top, W, W);
      for (let i = 0; i < N; i++)
        dot(b, this.nodes[2 * i] * k, this.nodes[2 * i + 1] * k, COL[S.st[i]]);
    } else if (this.ver !== S.ver || this.ver < 0) {
      const dirty: number[] = [];
      if (this.ver >= 0)
        for (let i = 0; i < N; i++)
          if (this.cache[i] !== S.st[i]) dirty.push(i);
      const partial = k >= 0.1 && this.ver >= 0 && dirty.length < 64;
      if (partial) {
        b.beginPath();
        for (const i of dirty)
          b.rect(
            Math.floor(this.nodes[2 * i] * k) - 9,
            Math.floor(this.nodes[2 * i + 1] * k) - 9,
            19,
            19,
          );
        b.clip();
      }
      b.clearRect(left, top, W, W);
      // Include neighbouring sprites that overlap the cleared rectangle.
      let ids: number[] | undefined;
      if (partial) {
        const nearby = new Set<number>();
        for (const i of dirty) {
          const x = this.nodes[2 * i],
            y = this.nodes[2 * i + 1],
            r = 20 / k;
          for (
            let a = Math.floor((x - r) / 40);
            a <= Math.floor((x + r) / 40);
            a++
          )
            for (
              let c = Math.floor((y - r) / 40);
              c <= Math.floor((y + r) / 40);
              c++
            )
              for (const id of this.grid.get(a * 1000 + c) ?? [])
                nearby.add(id);
        }
        ids = [...nearby].sort((a, b) => a - b);
      }
      for (let j = 0; j < (ids?.length ?? N); j++) {
        const i = ids ? ids[j] : j;
        const x = this.nodes[2 * i] * k - 8,
          y = this.nodes[2 * i + 1] * k - 8;
        if (x + 16 >= left && x <= left + W && y + 16 >= top && y <= top + W)
          {
          // At high density the halo obscures neighbours. Restore detailed icons on zoom.
          if (N >= 4000 * this.zoom ** 2) {
            b.fillStyle=COL[S.st[i]]
            b.fillRect(Math.round(x)+6,Math.round(y)+6,4,4)
          } else b.drawImage(this.spr[S.st[i]], x, y);
        }
      }
      if (!this.cache.length) this.cache = S.st.slice();
      else this.cache.set(S.st);
      this.ver = S.ver;
    }
    f.clearRect(left, top, W, W);
    for (let c = 0; c < S.nc; c++) {
      const [x, y] = S.pos(c, t),
        m = c * 8;
      f.fillStyle = f.strokeStyle = c ? "#d33" : "#36c";
      f.globalAlpha = 0.3;
      f.beginPath();
      f.moveTo(S.mv[m] * k, S.mv[m + 1] * k);
      f.lineTo(S.mv[m + 2] * k, S.mv[m + 3] * k);
      f.stroke();
      if (t < S.mv[m + 7]) {
        f.globalAlpha = 0.2;
        f.beginPath();
        f.arc(x * k, y * k, S.mv[m + 6] * k, 0, 7);
        f.fill();
      }
      f.globalAlpha = 1;
      f.fillRect(x * k - 5, y * k - 5, 10, 10);
    }
    if (this.focus >= 0) {
      f.strokeStyle = "#e0245e";
      f.lineWidth = 2;
      f.beginPath();
      f.arc(
        this.nodes[2 * this.focus] * k,
        this.nodes[2 * this.focus + 1] * k,
        10,
        0,
        7,
      );
      f.stroke();
      f.lineWidth = 1;
    }
    b.restore();
    f.restore();
    if (this.times.length > 4096) this.times = [];
    this.times.push(performance.now() - t0);
  }
}
