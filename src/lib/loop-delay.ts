/**
 * 事件循环堵塞记录（T-0747）：同步计算把进程占住时，现象和「等连接」一样，靠这一行分开。
 * instrumentation-node.ts 启动时起一次；每 30 秒看一眼这段里最长堵了多久，超过 500 毫秒记一行。
 * 只能跑在 Node 运行时（node:perf_hooks）
 */
import { monitorEventLoopDelay } from "node:perf_hooks";
import { 记慢 } from "./slow-log";

export const 堵塞线毫秒 = 500;
export const 查看间隔毫秒 = 30_000;
const 分辨率毫秒 = 20;

let 钟: ReturnType<typeof setInterval> | null = null;

export function 起堵塞监视(): void {
  if (钟) return;
  const h = monitorEventLoopDelay({ resolution: 分辨率毫秒 });
  h.enable();
  钟 = setInterval(() => {
    // max 是纳秒，含采样间隔本身
    const ms = Math.round(h.max / 1e6 - 分辨率毫秒);
    h.reset();
    if (ms > 堵塞线毫秒) 记慢({ kind: "loop", ms });
  }, 查看间隔毫秒);
  钟.unref();
}
