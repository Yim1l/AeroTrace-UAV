# UAVReplay - 无人机充电仿真回放

在浏览器中回放充电调度仿真，观察节点状态、能量变化和失效时刻。

[在线演示](https://yim1l.github.io/AeroTrace-UAV/)

## 本地运行

使用 Node.js 22 或更新的 LTS 版本。

```sh
npm ci
npm run dev
```

点击「生成示例数据」，或导入符合 src/core.ts 数据结构的 JSON 日志。内置示例由程序合成。可播放、拖动时间轴、点击曲线跳转，或点击失效记录定位节点。

```sh
npm run build
npm run preview
```

生产预览路径为 /AeroTrace-UAV/。

## 技术与设计

- Vue 3 和 TypeScript 管理界面与回放控制，ECharts 绘制统计曲线。
- src/core.ts 使用快照和二分查找定位重放起点，再应用后续事件。
- src/worker.ts 在 Web Worker 内处理导入和预计算，减少对主线程的占用。
- src/render.ts 使用 Canvas 渲染，缓存节点层并按需重绘。
