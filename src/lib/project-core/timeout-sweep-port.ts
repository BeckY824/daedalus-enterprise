/**
 * 超时回收的登记口（T-1798）：真正的回收在 lib/flows/timeout-reclaim.ts，lib/enterprise 里要「先收再列」的经这里调。
 * 存在 globalThis 上：Next 把 instrumentation 和各路由打成不同的包时也共用同一份。没登记时抛错，由调用方的 catch 打日志。
 */
type 我 = { id: string; name: string };
const g = globalThis as unknown as { __timeoutSweep?: (me: 我) => Promise<unknown> };

export function 登记超时收回(f: (me: 我) => Promise<unknown>): void {
  g.__timeoutSweep = f;
}

export async function 先收超时的(me: 我): Promise<void> {
  if (!g.__timeoutSweep) throw new Error("超时回收没接上");
  await g.__timeoutSweep(me);
}
