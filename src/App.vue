<script setup lang="ts">
import { ref, shallowRef, computed, onUnmounted, onMounted, watch } from "vue";
import * as echarts from "echarts";
import Benchmark from "./Benchmark.vue";
import { State, seek } from "./core";
import { Renderer } from "./render";
import { checkScene, diagnose, divergence, restore, type Run } from "./lab";
const legacy = location.search.includes("bench");
const defaults = ["距离优先", "先到先服务", "剩余寿命优先"];
const names = ref(defaults),
  external = ref(false),
  progress = ref("");
const cfg = ref({ n: 800, T: 2400, seed: 7, speed: 1, threshold: 30 });
const runs = shallowRef<Run[]>([]),
  left = ref(0),
  right = ref(2),
  busy = ref(false),
  error = ref("");
const pair = computed(() => [runs.value[left.value], runs.value[right.value]]);
const hasOrders = computed(() =>
  pair.value.every((d) => d.dispatch.length > 0),
);
const diff = computed(() =>
  runs.value.length && hasOrders.value
    ? divergence(...(pair.value as [Run, Run]))
    : undefined,
);
const focus = ref(0),
  time = ref(0),
  playing = ref(false),
  rate = ref(20),
  limit = ref(60),
  stop = ref(""),
  filter = ref(true),
  side = ref(0),
  zoom = ref(1);
const chartEl = ref<HTMLElement>(),
  stage = ref<HTMLElement>(),
  alive = ref<number[]>([]),
  energy = ref<string[]>([]),
  tooltip = ref("");
let worker: Worker | undefined,
  chart: echarts.ECharts | undefined,
  frame = 0,
  last = 0,
  until = Infinity,
  dx = 0,
  dy = 0;
let views: { s: State; r: Renderer; index: number }[] = [];
const report = computed(() =>
  pair.value.map((d) => diagnose(d, focus.value, limit.value)),
);
const deaths = computed(() => {
  const maps = pair.value.map(
    (d) => new Map(d.di.map((id, j) => [id, d.dt[j]])),
  );
  return Array.from(
    new Set(maps.flatMap((m) => Array.from(m.keys()))),
    (id) => ({ id, a: maps[0].get(id), b: maps[1].get(id) }),
  ).sort(
    (a, b) =>
      Math.min(a.a ?? Infinity, a.b ?? Infinity) -
      Math.min(b.a ?? Infinity, b.b ?? Infinity),
  );
});
const page = ref(0),
  list = computed(() =>
    deaths.value.filter((x) => !filter.value || x.a !== x.b),
  );
watch([filter, left, right], () => (page.value = 0));
function upload(e: Event) {
  const input = e.target as HTMLInputElement,
    files = Array.from(input.files ?? []);
  input.value = "";
  if (files.length < 2) {
    error.value = "请选择至少两份 JSON 日志";
    return;
  }
  run(files);
}
function run(files?: File[]) {
  const labels =
    files?.map((f, i) => String(i + 1) + " · " + f.name) ?? defaults;
  progress.value = files ? "读取 1 / " + files.length : "";
  playing.value = false;
  busy.value = true;
  error.value = "";
  worker?.terminate();
  const next: Run[] = [];
  worker = new Worker(new URL("./experiment.ts", import.meta.url), {
    type: "module",
  });
  worker.onerror = (e) => {
    busy.value = false;
    error.value = e.message || "实验失败，请减小规模";
  };
  worker.onmessage = async ({ data }) => {
    if (data.error) {
      error.value = data.error;
      busy.value = false;
      worker?.terminate();
      return;
    }
    if (files) {
      try {
        checkScene(data.result, next[0]);
      } catch (e) {
        error.value = files[next.length].name + " · " + String(e);
        busy.value = false;
        worker?.terminate();
        return;
      }
      progress.value =
        "读取 " +
        Math.min(files.length, next.length + 2) +
        " / " +
        files.length;
    }
    next.push(data.result);
    if (next.length === labels.length) {
      worker?.terminate();
      busy.value = false;
      focus.value = 0;
      page.value = 0;
      playing.value = false;
      stop.value = "";
      tooltip.value = "";
      side.value = 0;
      names.value = labels;
      external.value = !!files;
      left.value = 0;
      right.value = files ? 1 : 2;
      runs.value = next;
    }
  };
  worker.postMessage(files ? { files } : { ...cfg.value });
}
function init() {
  stop.value = "";
  tooltip.value = "";
  playing.value = false;
  zoom.value = 1;
  dx = dy = 0;
  const el = stage.value!.querySelectorAll("canvas");
  views = pair.value.map((d, j) => ({
    s: new State(d.meta.n, d.meta.nc),
    r: new Renderer(el[2 * j], el[2 * j + 1], d.nodes, d.meta.w),
    index: 0,
  }));
  if (!chart) {
    chart = echarts.init(chartEl.value!);
    chart.getZr().on("click", (e) => {
      const t = chart!.convertFromPixel(
        { xAxisIndex: 0 },
        e.offsetX,
      ) as unknown as number;
      if (Number.isFinite(t)) {
        playing.value = false;
        jump(t);
      }
    });
  }
  chart.setOption(
    {
      animation: false,
      grid: { left: 55, right: 25, top: 16, bottom: 25 },
      tooltip: { trigger: "axis", renderMode: "richText" },
      xAxis: { type: "value", max: pair.value[0].meta.T },
      yAxis: { type: "value", scale: true },
      series: pair.value.map((d, j) => ({
        name: names.value[j ? right.value : left.value],
        color: j ? "#d47a23" : "#007e80",
        type: "line",
        step: "end",
        showSymbol: false,
        data: d.xs.map((t, i) => [t, d.ys[i]]),
      })),
    },
    true,
  );
  const row = list.value[0] ?? deaths.value[0];
  if (row) select(row);
  else jump(0);
}
watch(
  [left, right, runs],
  () => {
    if (runs.value.length) init();
  },
  { flush: "post" },
);
const cursor = ref(0);
function paint() {
  cursor.value = views[side.value].index;
  alive.value = [];
  energy.value = [];
  views.forEach(({ r, s }, j) => {
    r.focus = focus.value;
    r.draw(s, time.value);
    alive.value.push(s.n - s.dead);
    energy.value.push(s.energy(focus.value, time.value).toFixed(1));
  });
}
function jump(t: number, advance = false, end?: number) {
  time.value = Math.max(0, Math.min(t, pair.value[0].meta.T));
  views.forEach((v, j) => {
    const d = pair.value[j];
    if (j === side.value && end !== undefined) {
      restore(d, v.s, end);
      v.index = end;
    } else if (advance) {
      while (v.index < d.ev.t.length && d.ev.t[v.index] <= time.value)
        v.s.apply(d.ev, v.index++);
    } else v.index = seek(v.s, d.ev, d.kfs, time.value, true);
  });
  paint();
}
function select(row: { id: number; a?: number; b?: number }) {
  playing.value = false;
  focus.value = row.id;
  side.value = (row.a ?? Infinity) <= (row.b ?? Infinity) ? 0 : 1;
  jump(Math.min(row.a ?? Infinity, row.b ?? Infinity));
}
function backToDiff() {
  const v = diff.value;
  if (v) {
    playing.value = false;
    focus.value = v.id;
    jump(v.time);
  }
}
function step(dir: number) {
  playing.value = false;
  const j = side.value,
    d = pair.value[j],
    end = Math.max(0, Math.min(d.ev.t.length, views[j].index + dir));
  jump(d.ev.t[end - 1] ?? 0, false, end);
}
function play(evidence = false) {
  if (playing.value && !evidence) {
    playing.value = false;
    return;
  }
  const d = pair.value[side.value],
    info = report.value[side.value];
  until = d.meta.T;
  if (evidence) {
    jump(Math.max(0, info.from - 5));
    until = info.death?.time ?? d.meta.T;
  } else {
    if (time.value >= until) jump(0);
    const next =
      stop.value === "death"
        ? d.dt.find((t) => t > time.value)
        : stop.value === "order"
          ? info.rows.find((x) => x.type === 4 && x.time > time.value)?.time
          : stop.value === "diff"
            ? diff.value?.time
            : undefined;
    if (next !== undefined && next > time.value) until = next;
  }
  playing.value = true;
  last = performance.now();
}
function tick(now: number) {
  if (playing.value) {
    jump(
      Math.min(until, time.value + ((now - last) * rate.value) / 1000),
      true,
    );
    if (time.value >= until) playing.value = false;
  }
  last = now;
  frame = requestAnimationFrame(tick);
}
function camera(z: number, x = 0, y = 0) {
  const factor = z / zoom.value;
  dx = Math.max(700 - 700 * z, Math.min(0, 350 + (dx - 350) * factor + x));
  dy = Math.max(700 - 700 * z, Math.min(0, 350 + (dy - 350) * factor + y));
  zoom.value = z;
  for (const { r } of views) Object.assign(r, { zoom: z, dx, dy, ver: -1 });
  paint();
}
function pointer(e: MouseEvent, j: number, click = false) {
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect(),
    scale = 700 / box.width;
  if (e.buttons === 1 && !click) {
    camera(zoom.value, e.movementX * scale, e.movementY * scale);
    return;
  }
  const { r, s } = views[j],
    k = r.sc * zoom.value;
  const id = r.hit(
    ((e.clientX - box.left) * scale - dx) / k,
    ((e.clientY - box.top) * scale - dy) / k,
  );
  tooltip.value =
    id < 0
      ? ""
      : "#" +
        id +
        " · " +
        ["正常", "请求中", "失效"][s.st[id]] +
        " · 电量 " +
        s.energy(id, time.value).toFixed(1);
  if (click && id >= 0) {
    focus.value = id;
    side.value = j;
    paint();
  }
}
const resize = () => chart?.resize();
onMounted(() => {
  if (!legacy) {
    run();
    frame = requestAnimationFrame(tick);
    window.addEventListener("resize", resize);
  }
});
onUnmounted(() => {
  cancelAnimationFrame(frame);
  worker?.terminate();
  chart?.dispose();
  window.removeEventListener("resize", resize);
});
</script>
<template>
  <template v-if="legacy"><a href="?">← 返回对照实验</a><Benchmark /></template>
  <main v-else>
    <header>
      <strong>AeroTrace</strong> 充电调度实验室
      <a href="?bench">导入日志 / 性能测试 ↗</a>
    </header>
    <form @submit.prevent="run()">
      <label
        >节点数<input
          required
          type="number"
          min="10"
          max="10000"
          v-model.number="cfg.n"
      /></label>
      <label
        >时长 s<input
          required
          type="number"
          min="100"
          max="7200"
          v-model.number="cfg.T"
      /></label>
      <label
        >种子<input required type="number" v-model.number="cfg.seed"
      /></label>
      <label
        >请求阈值<input
          required
          type="number"
          min="5"
          max="50"
          v-model.number="cfg.threshold"
      /></label>
      <label
        >航速倍率<input
          required
          type="number"
          min=".2"
          max="5"
          step=".1"
          v-model.number="cfg.speed"
      /></label>
      <button class="primary" :disabled="busy || cfg.n * cfg.T > 32000000">
        {{ busy ? "计算中…" : "运行对照实验" }}
      </button>
      <span v-if="cfg.n * cfg.T > 32000000">请减少节点或缩短时长</span>
    </form>
    <nav class="importer">
      <label
        >导入多份日志对比
        <input
          type="file"
          multiple
          accept=".json,application/json"
          :disabled="busy"
          @change="upload"
      /></label>
      <span v-if="busy">{{ progress }}</span>
      <span v-else>{{
        external
          ? "当前为外部日志 · 运行对照实验可返回模拟数据"
          : "数据仅在浏览器本地处理"
      }}</span>
      <small
        >同时选择至少两份
        JSON，场地、节点顺序与坐标、时长须一致。下载示例后一起选择：
        <a download href="./near.json">距离优先</a> ·
        <a download href="./urgent.json">寿命优先</a></small
      >
    </nav>
    <p role="alert" v-if="error">{{ error }}</p>
    <template v-if="runs.length">
      <nav>
        <span v-for="(d, i) in runs"
          >{{ names[i] }} · 失效 <b>{{ d.di.length }}</b> / {{ d.meta.n }}</span
        >
        <button v-if="diff" @click="backToDiff">
          首次分歧 {{ diff.time }} s · 目标
          {{ diff.targets.join(" / ") }}</button
        ><span v-else>{{
          hasOrders ? "派单一致" : "缺少派单记录，无法比较派单"
        }}</span>
      </nav>
      <div class="layout">
        <section>
          <div class="pair" ref="stage">
            <article v-for="(d, j) in pair">
              <div>
                <select
                  :value="j ? right : left"
                  @change="
                    j
                      ? (right = +($event.target as HTMLSelectElement).value)
                      : (left = +($event.target as HTMLSelectElement).value)
                  "
                >
                  <option
                    v-for="(name, i) in names"
                    :value="i"
                    :disabled="i === (j ? left : right)"
                  >
                    {{ name }}
                  </option>
                </select>
                存活 {{ alive[j] }} · #{{ focus }} 电量 {{ energy[j] }}
              </div>
              <div
                class="map"
                @mousemove="pointer($event, j)"
                @click="pointer($event, j, true)"
                @mouseleave="tooltip = ''"
              >
                <canvas width="700" height="700" /><canvas
                  width="700"
                  height="700"
                />
              </div>
            </article>
          </div>
          <nav>
            <small>{{
              tooltip || "绿 正常 · 黄 请求中 · 灰 失效 · 方块 无人机"
            }}</small><label
              >缩放 {{ zoom }}×
              <input
                type="range"
                min="1"
                max="6"
                step=".5"
                :value="zoom"
                @input="camera(+($event.target as HTMLInputElement).value)"
            /></label>
          </nav>
          <nav>
            <button class="primary" @click="play()">
              {{ playing ? "暂停" : "播放" }}
            </button>
            <select v-model="rate">
              <option v-for="x in [1, 5, 20, 60, 120]" :value="x">
                {{ x }}×
              </option>
            </select>
            <input
              class="timeline"
              type="range"
              min="0"
              :max="runs[0].meta.T"
              step="0.01"
              :value="time"
              @input="
                playing = false;
                jump(+($event.target as HTMLInputElement).value);
              "
            />
            <b>{{ time.toFixed(2) }} s</b>
          </nav>
          <nav>
            <select v-model="stop">
              <option value="">无断点</option>
              <option value="death">下一次失效</option>
              <option value="order">选中节点派单</option>
              <option :disabled="!diff" value="diff">首次分歧</option>
            </select>
            <button @click="step(-1)">上一事件</button
            ><button @click="step(1)">下一事件</button>
            <small>诊断侧 · 已处理 {{ cursor }} 条</small>
          </nav>
          <h3>存活节点数 · 点击曲线区域跳转</h3>
          <div ref="chartEl" style="height: 150px"></div>
        </section>
        <aside>
          <h3>节点 #{{ focus }} · 失效追踪</h3>
          <nav>
            <button
              v-for="(d, j) in pair"
              :class="{ primary: side === j }"
              @click="
                side = j;
                playing = false;
                paint();
              "
            >
              {{ names[j ? right : left] }}
            </button>
          </nav>
          <label
            >派单超时阈值 (s)<input
              type="number"
              min="0"
              v-model.number="limit"
          /></label>
          <p>{{ report[side].notes }}</p>
          <button
            class="primary"
            @click="play(true)"
            :disabled="!report[side].death"
          >
            回放失效过程
          </button>
          <div class="scroll">
            <button
              v-for="x in report[side].rows"
              :class="{ active: x.time === time }"
              @click="
                playing = false;
                jump(x.time, false, x.index + 1);
              "
            >
              {{ x.time }} s · {{ x.label }}
            </button>
          </div>
          <h3>失效记录 · 左 / 右 (s)</h3>
          <label
            ><input type="checkbox" v-model="filter" />仅看差异 ·
            {{ list.length }} 条</label
          >
          <div class="scroll">
            <button
              v-for="x in list.slice(page * 50, page * 50 + 50)"
              :class="{ active: x.id === focus }"
              @click="select(x)"
            >
              #{{ x.id }}　 {{ x.a ?? "存活" }} / {{ x.b ?? "存活" }}
            </button>
          </div>
          <nav>
            <button :disabled="!page" @click="page--">上页</button>{{ page + 1
            }}<button
              :disabled="(page + 1) * 50 >= list.length"
              @click="page++"
            >
              下页
            </button>
          </nav>
        </aside>
      </div></template
    >
  </main>
</template>
<style scoped>
.importer a {
  color: #006864;
}
.importer small {
  width: 100%;
}
select {
  max-width: 100%;
}
nav,
article,
aside {
  overflow-wrap: anywhere;
  min-width: 0;
}

main {
  max-width: 1320px;
  margin: auto;
  padding: 18px;
  color: #19374a;
  font: 14px/1.6 system-ui;
  font-variant-numeric: tabular-nums;
  background: #f1f5f7;
}
header,
form,
nav,
article > div:first-child {
  display: flex;
  align-items: center;
  gap: 9px;
  flex-wrap: wrap;
  justify-content: space-between;
  padding: 9px 0;
}
header {
  background: #102e40;
  color: white;
  padding: 15px 20px;
  border-radius: 12px;
}
strong {
  font-size: 23px;
  letter-spacing: -1px;
}
a {
  color: #95e6d7;
  margin-left: auto;
}
form,
aside,
section {
  background: white;
  padding: 14px;
  border-radius: 12px;
  min-width: 0;
}
form {
  margin-top: 12px;
}
input,
button,
select {
  font: inherit;
  color: inherit;
  accent-color: #008584;
}
input[type="number"] {
  width: 65px;
  margin-left: 6px;
}
button,
select,
input[type="number"] {
  border: 1px solid #d4e1e6;
  border-radius: 6px;
  background: #fff;
  padding: 5px 8px;
}
button {
  cursor: pointer;
}
.primary {
  color: white;
  background: #007875;
  border-color: #007875;
}
button:disabled {
  opacity: 0.45;
}
button:hover:not(:disabled),
.active {
  background: #def5ef;
  color: #005f57;
}
.layout,
.pair {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 320px;
  gap: 12px;
}
.pair {
  grid-template-columns: 1fr 1fr;
}
.map {
  position: relative;
  aspect-ratio: 1;
  background: #f4f8fa;
  cursor: crosshair;
}
canvas {
  position: absolute;
  width: 100%;
  height: 100%;
}
.timeline {
  flex: 1;
}
h3 {
  font-size: 15px;
  margin: 8px 0;
}
.scroll {
  max-height: 205px;
  overflow: auto;
  margin: 10px 0;
}
.scroll button {
  display: block;
  text-align: left;
  width: 100%;
  border: none;
  border-bottom: 1px solid #edf1f4;
}
p {
  color: #a34a15;
  background: #fff4e7;
  padding: 10px;
}
article:first-child select {
  color: #007e80;
}
article:last-child select {
  color: #a8570b;
}
@media (max-width: 900px) {
  .layout {
    grid-template-columns: 1fr;
  }
  main {
    padding: 4px;
  }
}
@media (max-width: 520px) {
  .pair {
    grid-template-columns: 1fr;
  }
}
</style>
