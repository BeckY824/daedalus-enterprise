/**
 * 系统自检的取数内部函数（可注入时钟，测试直接调它）。不放进 "use server" 文件：那里的导出都是客户端可调的动作，不能收「现在」。
 * 身份判断照旧：只给系统管理员（能进设置），别的 403。
 */
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能进设置 } from "@/lib/enterprise/permissions";
import { 遥测目录, 遥测开着 } from "@/lib/telemetry/store";
import { 整理夜扫, 整理报错, 整理通知, 读近期记录, 看窗口天数, type 夜扫概况, type 报错概况, type 通知概况 } from "@/lib/enterprise/health-board";

export type 自检结果 =
  | { ok: false; status: 403 | 404; error: string }
  | {
      ok: true;
      /** 服务端取数的时刻（ISO），页面显示「截至」 */
      截至: string;
      /** null = 运行记录没开 / 目录不在：整块显示「暂无记录」 */
      夜扫: 夜扫概况 | null;
      报错: 报错概况 | null;
      通知: 通知概况;
    };

export async function 系统自检取数(现在: number): Promise<自检结果> {
  const me = await requireUser();
  const org = await 权限组织();
  // 没有组织（非企业版）= 没这个功能；不直接调 企业版()（调用数守门，capability-guard）
  if (!org) return { ok: false, status: 404, error: "系统自检是企业版的功能" };
  if (!能进设置(me, org)) return { ok: false, status: 403, error: "只有系统管理员能看系统自检" };
  const 行们 = 遥测开着() ? await 读近期记录(遥测目录(), 现在) : null;
  const 起 = new Date(现在 - 看窗口天数 * 86_400_000);
  // 铃铛合并行（due-merged:）不走飞书，每人每天 1 条会把「没推」顶高，不进这个数
  const [各态, 失败们] = await Promise.all([
    prisma.entNotice.groupBy({ by: ["feishuStatus"], where: { createdAt: { gte: 起 }, NOT: { dedupeKey: { startsWith: "due-merged:" } } }, _count: { _all: true } }),
    prisma.entNotice.findMany({ where: { createdAt: { gte: 起 }, feishuStatus: "失败" }, select: { feishuError: true }, orderBy: { createdAt: "desc" }, take: 200 }),
  ]);
  return {
    ok: true,
    截至: new Date(现在).toISOString(),
    夜扫: 行们 ? 整理夜扫(行们, 现在) : null,
    报错: 行们 ? 整理报错(行们, 现在) : null,
    通知: 整理通知(各态, 失败们.map((x) => x.feishuError), 看窗口天数),
  };
}
