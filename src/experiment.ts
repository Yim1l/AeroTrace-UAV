import { gen, parse, transfers } from "./core";
self.onmessage = async ({ data: c }) => {
  try {
    if (c.files) {
      for (const file of c.files as File[]) {
        try {
          const result = parse(await file.text());
          self.postMessage({ result }, { transfer: transfers(result) });
        } catch (e) {
          throw Error(file.name + " · " + String(e));
        }
      }
      return;
    }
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
