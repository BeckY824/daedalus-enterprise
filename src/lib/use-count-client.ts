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

/** 同一人同一页多久内只算一次（15b-2） */
export const 页面去重毫秒 = 30 * 60_000;
const 页上次 = new Map<string, number>();
export function 重置页面打开记忆(): void { 页上次.clear(); }

/**
 * 记一次「真的看到了这一页」：页面不在前台（后台标签、预渲染）不记，等切回前台再记；同一人同一页 30 分钟内一次
 * （进程内记忆，刷新页面就重来；够用——要的是「几个人看了」，不是精确次数）。看得见 / 现在 都可注入，测试用固定值
 */
export function 记页面打开(功能: string, 人: string, 现在: number = Date.now(), 看得见: boolean = typeof document === "undefined" || document.visibilityState === "visible"): boolean {
  if (!看得见) return false;
  const 键 = `${人}|${功能}`;
  const 上 = 页上次.get(键);
  if (上 !== undefined && 现在 - 上 < 页面去重毫秒) return false;
  页上次.set(键, 现在);
  记一次使用(功能, 现在);
  return true;
}

/** 露出多久才算「看了」（15b-4：挂载就计会把预热 / 一闪而过算进来） */
export const 露出毫秒 = 1000;

/**
 * 盯一个元素：连续露出在屏幕里 露出毫秒 且页面在前台，才记一次（只一次）；中途移出 / 切走重新计时。返回收手函数。
 * 没有 IntersectionObserver（老浏览器、测试夹具没给）时按「已露出」处理，仍要等满 露出毫秒 且页面在前台。观察器 / 定时器 / 看得见 都可注入
 */
export function 盯露出(
  el: Element,
  功能: string,
  选: { 毫秒?: number; 观察器?: typeof IntersectionObserver; 看得见?: () => boolean; 记?: (f: string) => void } = {},
): () => void {
  const 毫秒 = 选.毫秒 ?? 露出毫秒;
  const 看得见 = 选.看得见 ?? (() => typeof document === "undefined" || document.visibilityState === "visible");
  const 记 = 选.记 ?? ((f: string) => 记一次使用(f));
  let 计时: ReturnType<typeof setTimeout> | undefined;
  let 记过 = false;
  const 停 = () => { if (计时) clearTimeout(计时); 计时 = undefined; };
  const 开始 = () => {
    if (记过 || 计时) return;
    计时 = setTimeout(() => { 计时 = undefined; if (!看得见()) return; 记过 = true; 记(功能); obs?.disconnect(); }, 毫秒);
  };
  const IO = 选.观察器 ?? (typeof IntersectionObserver !== "undefined" ? IntersectionObserver : undefined);
  const obs = IO ? new IO((es) => { const 露 = es[es.length - 1]?.isIntersecting; if (露) 开始(); else 停(); }, { threshold: 0.01 }) : undefined;
  if (obs) obs.observe(el); else 开始();
  return () => { 停(); obs?.disconnect(); };
}
