// 日志行: [t,type,a,b,c,d]  type 0 状态(node,status) 1 能量(node,energy,rate) 2 移动(charger,x,y,arriveT) 3 充电(charger,range,dur) 4 派单(node,charger,eta) 5 到达(node,charger)
export interface Log {
  meta: {
    w: number;
    h: number;
    T: number;
    chargers: number;
    nodes: number[][];
  };
  ev: number[][];
}
export interface Ev {
  t: Float64Array;
  ty: Uint8Array;
  f: Float32Array;
}
export interface KF {
  idx: number;
  t: number;
  e: Float32Array;
  r: Float32Array;
  lt: Float32Array;
  st: Uint8Array;
  mv: Float32Array;
  dead: number;
}

// 示例数据生成器：简化规则（能耗随机、低于阈值发请求、最近优先），非任何论文算法
export function gen(
  n = 5000,
  T = 3600,
  seed = 1,
  mode = 0,
  TH = 30,
  speed = 1,
): Log {
  let s = seed;
  const rnd = () =>
    (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  const W = 1000,
    R = 40,
    requested = new Float64Array(n),
    nodes: number[][] = [],
    ev: number[][] = [];
  const e = new Float32Array(n),
    r = new Float32Array(n),
    lt = new Float32Array(n),
    st = new Uint8Array(n),
    cl = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    nodes.push([rnd() * W, rnd() * W]);
    e[i] = 50 + rnd() * 50;
    r[i] = 0.02 + rnd() * 0.04;
    ev.push([0, 1, i, e[i], r[i], 0]);
  }
  const sp = [8 * speed, 25 * speed],
    pos = [
      [W / 2, W / 2],
      [W / 2, W / 2],
    ],
    ft = [0, 0],
    pend: any[] = [null, null];
  for (let k = 0; k < 2; k++) ev.push([0, 2, k, W / 2, W / 2, 0]);
  for (let t = 1; t <= T; t++) {
    for (let k = 0; k < 2; k++) {
      const p = pend[k];
      if (p && t >= p.at) {
        ev.push([p.at, 5, p.b, k, 0, 0]);
        ev.push([p.at, 3, k, R, 5, 0]);
        pos[k] = [p.x, p.y];
        cl[p.b] = 0;
        for (let i = 0; i < n; i++)
          if (
            st[i] !== 2 &&
            (nodes[i][0] - p.x) ** 2 + (nodes[i][1] - p.y) ** 2 <= R * R
          ) {
            e[i] = 100;
            lt[i] = p.at;
            ev.push([p.at, 1, i, 100, r[i], 0]);
            if (st[i] === 1) {
              st[i] = 0;
              ev.push([p.at, 0, i, 0, 0, 0]);
            }
          }
        pend[k] = null;
        ft[k] = p.at + 5;
      }
    }
    for (let i = 0; i < n; i++) {
      if (st[i] === 2) continue;
      const c = e[i] - r[i] * (t - lt[i]);
      if (t % 20 === 0 && c > 0) {
        e[i] = c;
        lt[i] = t;
        ev.push([t, 1, i, c, r[i], 0]);
      } // 周期性能量采样（遥测）
      if (c <= 0) {
        st[i] = 2;
        ev.push([t, 0, i, 2, 0, 0]);
      } else if (c < TH && st[i] === 0) {
        requested[i] = t;
        st[i] = 1;
        ev.push([t, 0, i, 1, 0, 0]);
      }
    }
    for (let k = 0; k < 2; k++)
      if (!pend[k] && t >= ft[k]) {
        let b = -1,
          bd = 1e18;
        for (let i = 0; i < n; i++)
          if (st[i] === 1 && !cl[i]) {
            const d =
              (nodes[i][0] - pos[k][0]) ** 2 + (nodes[i][1] - pos[k][1]) ** 2;
            const score =
              mode === 1 ? requested[i] : mode === 2 ? lt[i] + e[i] / r[i] : d;
            if (score < bd) {
              bd = score;
              b = i;
            }
          }
        if (b >= 0) {
          cl[b] = 1;
          const at =
            t +
            Math.max(
              1,
              Math.ceil(
                Math.hypot(nodes[b][0] - pos[k][0], nodes[b][1] - pos[k][1]) /
                  sp[k],
              ),
            );
          ev.push([t, 4, b, k, at, 0]);
          ev.push([t, 2, k, nodes[b][0], nodes[b][1], at]);
          pend[k] = { at, x: nodes[b][0], y: nodes[b][1], b };
        }
      }
  }
  ev.sort((a, b) => a[0] - b[0]);
  return { meta: { w: W, h: W, T, chargers: 2, nodes }, ev };
}

// 回放状态：节点能量不逐帧存，用 e - r*(t-lt) 推算
export class State {
  e: Float32Array;
  r: Float32Array;
  lt: Float32Array;
  st: Uint8Array;
  mv: Float32Array;
  dead = 0;
  ver = 0;
  constructor(
    public n: number,
    public nc: number,
  ) {
    this.e = new Float32Array(n);
    this.r = new Float32Array(n);
    this.lt = new Float32Array(n);
    this.st = new Uint8Array(n);
    this.mv = new Float32Array(nc * 8);
  }
  reset() {
    this.e.fill(0);
    this.r.fill(0);
    this.lt.fill(0);
    this.st.fill(0);
    this.mv.fill(0);
    this.dead = 0;
  }
  load(k: KF) {
    this.e.set(k.e);
    this.r.set(k.r);
    this.lt.set(k.lt);
    this.st.set(k.st);
    this.mv.set(k.mv);
    this.dead = k.dead;
  }
  snap(idx: number, t: number): KF {
    return {
      idx,
      t,
      e: this.e.slice(),
      r: this.r.slice(),
      lt: this.lt.slice(),
      st: this.st.slice(),
      mv: this.mv.slice(),
      dead: this.dead,
    };
  }
  energy(i: number, t: number) {
    return Math.max(0, this.e[i] - this.r[i] * (t - this.lt[i]));
  }
  pos(c: number, t: number): [number, number] {
    const m = c * 8,
      v = this.mv,
      t0 = v[m + 4],
      t1 = v[m + 5];
    if (t >= t1 || t1 <= t0) return [v[m + 2], v[m + 3]];
    const u = (t - t0) / (t1 - t0);
    return [v[m] + (v[m + 2] - v[m]) * u, v[m + 1] + (v[m + 3] - v[m + 1]) * u];
  }
  apply(ev: Ev, i: number) {
    const ty = ev.ty[i],
      t = ev.t[i],
      o = i * 4,
      a = ev.f[o] | 0,
      b = ev.f[o + 1],
      c = ev.f[o + 2],
      d = ev.f[o + 3],
      v = this.mv;
    if (ty === 0) {
      if (b === 2 && this.st[a] !== 2) this.dead++;
      if (this.st[a] !== b) {
        this.st[a] = b;
        this.ver++;
      }
    } else if (ty === 1) {
      this.e[a] = b;
      this.r[a] = c;
      this.lt[a] = t;
    } else if (ty === 2) {
      const m = a * 8,
        [x, y] = d <= t ? [b, c] : this.pos(a, t);
      v[m] = x;
      v[m + 1] = y;
      v[m + 2] = b;
      v[m + 3] = c;
      v[m + 4] = t;
      v[m + 5] = d;
    } else if (ty === 3) {
      v[a * 8 + 6] = b;
      v[a * 8 + 7] = t + c;
    }
  }
}

// 拖动重建：二分找最近关键帧 -> 载入快照 -> 只重放其后的少量事件
export function seek(
  S: State,
  ev: Ev,
  kfs: KF[],
  target: number,
  useKf: boolean,
) {
  let i = 0;
  if (useKf) {
    let lo = 0,
      hi = kfs.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (kfs[mid].t <= target) lo = mid;
      else hi = mid - 1;
    }
    S.load(kfs[lo]);
    i = kfs[lo].idx;
  } else S.reset();
  const m = ev.t.length;
  while (i < m && ev.t[i] <= target) S.apply(ev, i++);
  S.ver++;
  return i;
}

// 解析：JSON -> 列式 TypedArray + 关键帧 + 存活率曲线（可在 Worker 中运行）
export function parse(text: string, K = 0, budget = 8 * 1024 * 1024) {
  let log: Log;
  try {
    log = JSON.parse(text);
  } catch {
    throw new Error("文件不是有效的 JSON");
  }
  if (
    !log?.meta ||
    !Array.isArray(log.meta.nodes) ||
    !Array.isArray(log.ev) ||
    !Number.isFinite(log.meta.w) ||
    log.meta.w <= 0 ||
    !Number.isFinite(log.meta.T) ||
    log.meta.T < 0 ||
    !Number.isInteger(log.meta.chargers) ||
    log.meta.chargers < 0 ||
    !log.meta.nodes.every(
      (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]),
    )
  ) {
    throw new Error("日志格式不符合要求");
  }
  const m = log.ev.length,
    n = log.meta.nodes.length,
    nc = log.meta.chargers,
    T = log.meta.T;
  const t = new Float64Array(m),
    ty = new Uint8Array(m),
    f = new Float32Array(m * 4);
  for (let i = 0; i < m; i++) {
    const x = log.ev[i];
    if (
      !Array.isArray(x) ||
      x.length !== 6 ||
      !x.every(Number.isFinite) ||
      (x[1] >= 4 && (!Number.isInteger(x[3]) || x[3] < 0 || x[3] >= nc)) ||
      (x[1] === 3 && (x[3] < 0 || x[4] < 0)) ||
      x[0] < 0 ||
      x[0] > T ||
      (i > 0 && x[0] < t[i - 1]) ||
      !Number.isInteger(x[1]) ||
      x[1] < 0 ||
      x[1] > 5 ||
      !Number.isInteger(x[2]) ||
      x[2] < 0 ||
      x[2] >= (x[1] < 2 || x[1] >= 4 ? n : nc) ||
      (x[1] === 0 && ![0, 1, 2].includes(x[3]))
    ) {
      throw new Error(`第 ${i + 1} 条事件无效或未按时间排序`);
    }
    t[i] = x[0];
    ty[i] = x[1];
    f[i * 4] = x[2];
    f[i * 4 + 1] = x[3];
    f[i * 4 + 2] = x[4];
    f[i * 4 + 3] = x[5];
  }
  const nodes = new Float32Array(n * 2);
  log.meta.nodes.forEach((p, i) => {
    nodes[2 * i] = p[0];
    nodes[2 * i + 1] = p[1];
  });
  const ev: Ev = { t, ty, f },
    S = new State(n, nc),
    kfs: KF[] = [],
    xs = [0],
    ys = [n],
    dt: number[] = [],
    di: number[] = [];
  // Limit snapshot payload and amortize copying larger states over more events.
  const bytes = n * 13 + nc * 32,
    slots = Math.max(1, Math.floor(budget / Math.max(1, bytes)));
  // Heuristic: allow 1.6 bytes of copied state per replayed event.
  const interval =
    K ||
    Math.max(
      10000,
      Math.min(40000, Math.ceil(bytes / 1.6)),
      Math.ceil(m / slots),
    );
  const offsets = new Uint32Array(n + 1),
    events = new Uint32Array(m),
    dispatch: number[] = [];
  for (let i = 0; i < m; i++)
    if (ty[i] < 2 || ty[i] >= 4) offsets[f[i * 4] + 1]++;
  for (let i = 1; i <= n; i++) offsets[i] += offsets[i - 1];
  const next = offsets.slice();
  kfs.push(S.snap(0, 0));
  for (let i = 0; i < m; i++) {
    if (ty[i] === 4) dispatch.push(i);
    if (ty[i] < 2 || ty[i] >= 4) events[next[f[i * 4]]++] = i;
    if (i > 0 && i % interval === 0) kfs.push(S.snap(i, t[i]));
    const d0 = S.dead;
    S.apply(ev, i);
    if (S.dead !== d0) {
      xs.push(t[i]);
      ys.push(n - S.dead);
      dt.push(t[i]);
      di.push(f[i * 4] | 0);
    }
  } // 存活数只在失效时刻变化，记录精确变化点
  xs.push(T);
  ys.push(n - S.dead);
  return {
    interval,
    bytes: bytes * kfs.length,
    dispatch,
    offsets,
    events,
    meta: { w: log.meta.w, h: log.meta.h ?? log.meta.w, T, n, nc },
    ev,
    kfs,
    nodes,
    xs,
    ys,
    dt,
    di,
  };
}
export function transfers(r: ReturnType<typeof parse>) {
  const b: ArrayBuffer[] = [
    r.offsets.buffer,
    r.events.buffer,
    r.ev.t.buffer,
    r.ev.ty.buffer,
    r.ev.f.buffer,
    r.nodes.buffer,
  ] as ArrayBuffer[];
  for (const k of r.kfs)
    b.push(
      ...([
        k.e.buffer,
        k.r.buffer,
        k.lt.buffer,
        k.st.buffer,
        k.mv.buffer,
      ] as ArrayBuffer[]),
    );
  return b;
}
