import { test, expect } from "vitest";
import { gen, State, seek, parse } from "./core";
import { diagnose, divergence, restore } from "./lab";
const log = gen(300, 2400, 7),
  d = parse(JSON.stringify(log), 300);
test("对照实验", () => {
  const b = parse(JSON.stringify(gen(300, 2400, 7, 2)));
  expect(b.nodes).toEqual(d.nodes);
  expect(divergence(d, b)).toBeDefined();
  expect(divergence(d, d)).toBeUndefined();
});
test("快照、逐事件、曲线与从头重放一致", () => {
  const a = new State(300, 2),
    b = new State(300, 2);
  for (const t of [
    0,
    2400,
    ...d.dt.slice(0, 30),
    ...Array.from({ length: 40 }, (_, i) => i * 53.7),
  ]) {
    const end = seek(a, d.ev, d.kfs, t, true);
    seek(b, d.ev, d.kfs, t, false);
    expect(a.snap(end, t)).toEqual(b.snap(end, t));
    expect(300 - a.dead).toBe(d.ys[d.xs.filter((x) => x <= t).length - 1]);
    restore(d, a, end);
    expect(a.snap(end, t)).toEqual(b.snap(end, t));
  }
});
test("预算限制与无效日志", () => {
  expect(parse(JSON.stringify(log), 0, 4096).kfs.length).toBe(1);
  expect(() => parse("{}")).toThrow();
});
test("晚到证据与等待阈值", () => {
  const r = parse(
    JSON.stringify({
      meta: log.meta,
      ev: [
        [1, 0, 1, 1, 0, 0],
        [80, 4, 1, 0, 130, 0],
        [100, 0, 1, 2, 0, 0],
        [130, 5, 1, 0, 0, 0],
      ],
    }),
  );
  expect(diagnose(r, 1, 60).notes).toContain("晚于失效 30");
  expect(diagnose(r, 1, 60).notes).toContain("超时");
  expect(diagnose(r, 1, 100).notes).not.toContain("超时");
});

import { checkScene } from "./lab";
test("多日志校验和旧版兼容", () => {
  checkScene(d, d);
  expect(() => checkScene({ ...d, meta: { ...d.meta, T: 1 } }, d)).toThrow(
    /时长/,
  );
  const nodes = d.nodes.slice();
  nodes[0] += 1;
  expect(() => checkScene({ ...d, nodes }, d)).toThrow(/坐标/);
  const legacy = parse(
    JSON.stringify({
      meta: log.meta,
      ev: [
        [1, 0, 1, 1, 0, 0],
        [100, 0, 1, 2, 0, 0],
      ],
    }),
  );
  expect(diagnose(legacy, 1, 60).notes).toContain("缺少派单");
  expect(diagnose(legacy, 1, 60).notes).not.toContain("超时");
});
