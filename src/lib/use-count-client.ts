/**
 * 功能使用计数 · 浏览器端（1215A-15）：往 /api/use-count 报「我用了某功能」。
 * 不阻塞界面（fire-and-forget + keepalive）、失败静默；同一功能短时间（合并窗口）连点只发一次。
 * 只传功能名，不传人（人服务端认）、不传内容 / 客户 / 网址参数。功能名要在 lib/enterprise/use-count-registry.ts 登记，没登记服务端不收。
 */
export const 合并毫秒 = 3000;
const 上次发 = new Map<string, number>();

/** 测试用：清掉合并记忆 */
export function 重置使用计数合并(): void {
  上次发.clear();
}

export function 记一次使用(功能: string, 现在: number = Date.now()): void {
  try {
    const 上 = 上次发.get(功能);
    if (上 !== undefined && 现在 - 上 < 合并毫秒) return;
    上次发.set(功能, 现在);
    void fetch("/api/use-count", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ f: 功能 }),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // 静默
  }
}
