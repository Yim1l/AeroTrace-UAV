import { parse, gen, State, seek } from "./src/core.ts";
const text = JSON.stringify(gen(5900, 5800, 7));
for (const interval of [20000, 0]) {
  const d = parse(text, interval);
  const s = new State(d.meta.n, d.meta.nc);
  const times = [[], []];
  for (let j = -10; j < 120; j++) {
    const t = (((j + 11) * 0.61803398875) % 1) * d.meta.T;
    for (const fast of [0, 1]) {
      const a = performance.now();
      seek(s, d.ev, d.kfs, t, !!fast);
      if (j >= 0) times[fast].push(performance.now() - a);
    }
  }
  console.log({
    events: d.ev.t.length,
    interval: d.interval,
    snapshotBytes: d.bytes,
    p95: times.map((x) => x.sort((a, b) => a - b)[113]),
  });
}

