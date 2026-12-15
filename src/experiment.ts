import { gen, parse, transfers } from "./core";
self.onmessage = ({ data: c }) => {
  try {
    for (let mode = 0; mode < 3; mode++) {
      const result = parse(
        JSON.stringify(gen(c.n, c.T, c.seed, mode, c.threshold, c.speed)),
      );
      self.postMessage({ result, mode }, { transfer: transfers(result) });
    }
  } catch (e) {
    self.postMessage({ error: String(e) });
  }
};
