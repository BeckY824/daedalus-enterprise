/**
 * 「新功能开着」的轻量入口（二阶段 3.2 构建修复）。
 *
 * 为什么有这个文件：permissions.ts / permissions-delete.ts 会被客户端组件（经 coach-topic、visibility 等）引到，
 * 它们不能直接 import `@/lib/capability`（后者经 capability-store 动态 import prisma，会把服务端代码带进浏览器包）。
 * 所以这里不 import 任何东西，只持有一个判断函数：
 *  - 服务端：`capability.ts` 加载时调 `注册新功能判断(新功能开着)` 把真函数放进来（instrumentation 启动时就加载它）；
 *  - 客户端 / 没人注册：一律 false（关 = 走旧逻辑）。漏注册只会变成关，绝不会变成开。
 * 存在 globalThis 上，Next 把 instrumentation 和各路由打成不同的包时也共用同一份。
 */
type 判断 = (key: string) => boolean;
const g = globalThis as unknown as { __newFeatureGate?: 判断 };

/** 仅 capability.ts 调。 */
export function 注册新功能判断(f: 判断): void {
  g.__newFeatureGate = f;
}

/** 同 capability.ts 的 `新功能开着`；没注册 / 注册的函数抛异常 = false。 */
export function 新功能开着(key: string): boolean {
  try {
    return g.__newFeatureGate?.(key) === true;
  } catch {
    return false;
  }
}
