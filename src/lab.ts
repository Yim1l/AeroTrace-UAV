import { parse, State } from "./core";
export type Run = ReturnType<typeof parse>;
export function historyOf(d: Run, id: number) {
  const {
    ev: { ty, t, f },
  } = d;
  const rows: { time: number; index: number; label: string; type: number }[] =
    [];
  let previous = -1;
  for (const i of d.events.subarray(d.offsets[id], d.offsets[id + 1])) {
    const v = f[i * 4 + 1],
      type = ty[i];
    if (type === 1) {
      if (v <= previous) {
        previous = v;
        continue;
      }
      previous = v;
    }
    rows.push({
      time: t[i],
      index: i,
      type,
      label:
        type === 0
          ? ["恢复正常", "发出请求", "节点失效"][v]
          : type === 1
            ? (t[i] === 0 ? "初始电量 " : "电量升至 ") + v.toFixed(1)
            : type === 4
              ? "派单给无人机 " +
                (v + 1) +
                " · 预计 " +
                f[i * 4 + 2] +
                " s 到达"
              : "无人机 " + (v + 1) + " 到达",
    });
  }
  return rows;
}
export function diagnose(d: Run, id: number, limit: number) {
  const rows = historyOf(d, id),
    death = rows.find((x) => x.label === "节点失效");
  const request = rows
    .filter(
      (x) => x.label === "发出请求" && x.index < (death?.index ?? Infinity),
    )
    .pop();
  const from = request?.time ?? 0;
  const order = rows.find(
    (x) =>
      x.type === 4 &&
      x.index >= (request?.index ?? 0) &&
      x.index < (death?.index ?? Infinity),
  );
  const arrival = rows.find(
    (x) =>
      x.type === 5 &&
      order &&
      x.index > order.index &&
      d.ev.f[x.index * 4 + 1] === d.ev.f[order.index * 4 + 1],
  );
  const notes: string[] = [];
  if (death && !d.dispatch.length) notes.push("缺少派单记录，无法判断派单等待");
  else if (death && request) {
    const wait = (order?.time ?? death.time) - from;
    if (wait > limit) notes.push("等待派单超时 " + wait + " s");
    if (!order) notes.push("失效前未见派单");
    else if (arrival && arrival.time > death.time)
      notes.push("到达晚于失效 " + (arrival.time - death.time) + " s");
    else if (!arrival) notes.push("缺少到达记录");
  }
  return {
    rows,
    from,
    death,
    notes: notes.join(" · ") || (death ? "证据不足，待核对" : "观察期内未失效"),
  };
}
export function divergence(a: Run, b: Run) {
  for (let j = 0; j < Math.max(a.dispatch.length, b.dispatch.length); j++) {
    const i = a.dispatch[j],
      k = b.dispatch[j];
    if (
      i === undefined ||
      k === undefined ||
      a.ev.t[i] !== b.ev.t[k] ||
      a.ev.f[i * 4] !== b.ev.f[k * 4] ||
      a.ev.f[i * 4 + 1] !== b.ev.f[k * 4 + 1]
    ) {
      const time = Math.min(a.ev.t[i] ?? Infinity, b.ev.t[k] ?? Infinity);
      return {
        time,
        id: a.ev.t[i] === time ? a.ev.f[i * 4] : b.ev.f[k * 4],
        targets: [
          a.ev.t[i] === time ? a.ev.f[i * 4] : "—",
          b.ev.t[k] === time ? b.ev.f[k * 4] : "—",
        ],
      };
    }
  }
}
export function restore(d: Run, s: State, end: number) {
  let l = 0,
    h = d.kfs.length;
  while (l + 1 < h) {
    const m = (l + h) >> 1;
    if (d.kfs[m].idx <= end) l = m;
    else h = m;
  }
  const k = d.kfs[l];
  s.load(k);
  for (let i = k.idx; i < end; i++) s.apply(d.ev, i);
  s.ver++;
}

export function checkScene(d: Run, base?: Run) {
  const { w, h, n, T } = d.meta;
  if (!n || T <= 0 || !d.ev.t.length || !Number.isFinite(h) || h <= 0)
    throw Error("需要节点、事件和正数仿真时长及场地尺寸");
  if (!base) return;
  if (w !== base.meta.w || h !== base.meta.h) throw Error("场地尺寸不一致");
  if (n !== base.meta.n) throw Error("节点数量不一致");
  if (T !== base.meta.T) throw Error("仿真时长不一致，请导出相同时间范围");
  const i = d.nodes.findIndex((v, j) => v !== base.nodes[j]);
  if (i >= 0)
    throw Error("节点 #" + Math.floor(i / 2) + " 坐标不一致，请检查节点顺序");
}
