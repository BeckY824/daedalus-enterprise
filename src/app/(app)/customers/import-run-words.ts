/** 导入途中的出错话、等待、剩余时间（从 ImportDrawer.tsx 抽出） */
import { 是旧版本动作错, 动作出错话 } from "@/lib/stale-deploy";

/** 导入途中出的错说成人话。server action 断网时抛的是浏览器的英文（Failed to fetch），服务端出错是 React 的一串编号 */
export function 说人话(e: unknown): string {
  // 发版后老页面交的（lib/stale-deploy.ts）
  if (是旧版本动作错(e)) return 动作出错话(e, "");
  const m = e instanceof Error ? e.message : String(e ?? "");
  if (/failed to fetch|networkerror|load failed|network|fetch failed|econn/i.test(m)) return "连不上软件的后台服务（网断了，或者软件正好在重启）";
  if (/body exceeded|413|too large/i.test(m)) return "这一段数据太大，没送过去";
  if (/[\u4e00-\u9fa5]/.test(m)) return m;
  return "后台服务出了错，没有回话";
}

export const 等 = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 「大约还要多久」：按这一轮已经写过的速度估。头两秒样本太少不说 */
export function 还要多久(进: { 已: number; 共: number; 起点: number; 起时: number }): string | null {
  const 过了 = Date.now() - 进.起时;
  const 写了 = 进.已 - 进.起点;
  if (过了 < 2000 || 写了 <= 0) return null;
  const 秒 = ((进.共 - 进.已) / 写了) * (过了 / 1000);
  return 秒 < 60 ? "不到 1 分钟" : `约 ${Math.ceil(秒 / 60)} 分钟`;
}
