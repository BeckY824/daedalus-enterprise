/** 操作日志、必填拦截记录按范围取最近 200 条（范围见 log-scope.ts；只读，没有导出） */
import { prisma } from "@/lib/prisma";
import type { 日志范围 } from "./log-scope";
import { 费用值动作, 读可见费用日志页带扫到 } from "@/lib/project/fee-values";
import { 遮日志底价 } from "@/lib/project/base-price-log-mask";
import { 一律看得到底价 } from "@/lib/project/commission-db";
import { 提成公式动作 } from "@/lib/project/settle-words";
import { 权限组织 } from "./org";
import { 公海名打码, 在公海的客户们 } from "./phone-mask";
import { 出公海那一行动作 } from "./pool-exit-row";
import type { 谁 } from "./permissions";

/** 「改提成公式」的留痕带整份公式（T-0699）：从严，只给一律看得到底价的人（财务、系统管理员），不论隐藏开关开没开；没传看的人 = 不给 */
async function 藏的动作(我?: 谁 | string): Promise<string[]> {
  const 能看 = typeof 我 === "object" && 一律看得到底价({ ...我, role: 我.role ?? "" }, await 权限组织());
  return 能看 ? [] : [提成公式动作];
}

export const 日志取数上限 = 200;

/** 看的人：传 谁 对象（设置页）才会筛费用字段改动；只传 id 字符串（老写法）= 范围不是「全部」时一律不带费用字段改动 */
export async function 读操作日志(范围: 日志范围, 我?: 谁 | string) {
  return (await 读操作日志页(范围, 我)).行们;
}

/** 同上，另回「费用字段改动还有更早的」：有 = 最老一条已显示的费用改动的 at / id（界面「加载更早的」按它往前取，见 audit-fee-more-actions.ts） */
export async function 读操作日志页(范围: 日志范围, 我?: 谁 | string) {
  if (!范围) return { 行们: [], 更早: null };
  const 页 = await 读基(范围, 我);
  // 不该看底价的人，隐藏结算底价开着时底价数字换成「已隐藏」（T-0696）；看不到这单提成的人，提成金额一律换掉（T-0699）。没传看的人 = 从严，当谁都不是
  return { ...页, 行们: await 遮日志底价(typeof 我 === "object" ? 我 : { id: 我 ?? "", role: "" }, await 权限组织(), 页.行们) };
}

async function 读基(范围: NonNullable<日志范围>, 我?: 谁 | string): Promise<{ 行们: Awaited<ReturnType<typeof prisma.auditLog.findMany>>; 更早: { at: string; id: string } | null }> {
  const 看的人 = typeof 我 === "string" ? 我 : 我?.id;
  const 谁对象 = typeof 我 === "string" ? undefined : 我;
  // 范围不是「全部」（销售管理）：费用字段改动的摘要带金额和字段名，不在这里一股脑取，下面按「看得到项目金额 + 看得到字段」单独筛了再并进来（筛在取 200 条之前）
  const 藏 = await 藏的动作(我);
  const 基 = await prisma.auditLog.findMany({
    // ai_call = 每次调模型一行的用量明细（1214A-09，不给人看、数量大）：不进这份最近 200 条，免得把真正的操作挤出去
    where: 范围.全部 ? { action: { notIn: ["ai_call", 出公海那一行动作, ...藏] } } : { userId: { in: 范围.人们 }, action: { notIn: ["ai_call", 出公海那一行动作, 费用值动作, ...藏] } },
    orderBy: { at: "desc" },
    take: 日志取数上限,
  });
  const 费用页 = 范围.全部 || !谁对象 ? null : await 读可见费用日志页带扫到(谁对象, 范围.人们, 日志取数上限);
  const 费用 = 费用页?.行们 ?? [];
  const 合 = 费用.length ? [...基, ...费用].sort((a, b) => b.at.getTime() - a.at.getTime() || (a.id < b.id ? 1 : -1)).slice(0, 日志取数上限) : 基;
  // 更早游标：被 200 条截掉（留下的比取到的少）= 合并后最后一行（后面被截的费用行都比它旧，不能漏）；
  // 没被截：刚好取满 = 留下来的最老一条；翻到页数上限 = 扫到的那一行（比它新的都看过了）
  const 费用id = new Set(费用.map((r) => r.id));
  const 留下 = 合.filter((r) => 费用id.has(r.id));
  const 最老 = 留下[留下.length - 1];
  const 被截 = 留下.length < 费用.length;
  const 末 = 合[合.length - 1];
  const 更早 = 被截 && 末 ? { at: 末.at.toISOString(), id: 末.id }
    : 最老 && 费用.length >= 日志取数上限 ? { at: 最老.at.toISOString(), id: 最老.id }
    : 费用页?.到上限 && 费用页.扫到 ? { at: 费用页.扫到.at.toISOString(), id: 费用页.扫到.id } : null;
  // 能力打分：上级给「我」打的分（含分数）不进我看到的日志，免得本人在交自评之前从日志里看到上级打没打、打了多少（E-1269）
  return { 行们: 看的人 ? 合.filter((r) => !(r.entity === "EntSkillScore" && 是给我的上级分(r.detail, 看的人))) : 合, 更早 };
}
function 是给我的上级分(detail: string | null, 我: string): boolean {
  try {
    const d = JSON.parse(detail ?? "null") as { 被评人?: unknown; 方?: unknown } | null;
    return d?.被评人 === 我 && d?.方 === "上级";
  } catch { return false; }
}

export type 拦截记录行 = { id: string; at: string; 操作人: string; 项目: string; 节点: string; 拦法: string; 缺: string; 入口: string };

const 读缺 = (s: string): string => {
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v.map(String).join("、") : "";
  } catch { return ""; }
};

/** 必填拦截记录（EntRequiredBlock）：范围内的人被拦的最近 200 条，不看 全部 以外的人 */
export async function 读必填拦截记录(范围: 日志范围): Promise<拦截记录行[]> {
  if (!范围) return [];
  const 行们 = await prisma.entRequiredBlock.findMany({
    where: 范围.全部 ? {} : { userId: { in: 范围.人们 } },
    orderBy: [{ at: "desc" }, { id: "desc" }],
    take: 日志取数上限,
  });
  if (!行们.length) return [];
  const [人们, 项目们] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: [...new Set(行们.map((r) => r.userId))] } }, select: { id: true, name: true } }),
    prisma.project.findMany({ where: { id: { in: [...new Set(行们.map((r) => r.projectId))] } }, select: { id: true, name: true, deletedAt: true, customerId: true } }),
  ]);
  const 公 = await 在公海的客户们(项目们.map((p) => p.customerId)); // 和导出同一把尺（T-1602）
  const 人 = new Map(人们.map((u) => [u.id, u.name]));
  const 项目 = new Map(项目们.map((p) => [p.id, p]));
  return 行们.map((r) => {
    const p = 项目.get(r.projectId);
    return {
      id: r.id, at: r.at.toISOString(), 操作人: 人.get(r.userId) ?? "（账号已不在）",
      项目: p ? `${公海名打码(p.name, 公.has(p.customerId))}${p.deletedAt ? "（已删）" : ""}` : "（已删）",
      节点: `${r.phase}·${r.node}`, 拦法: r.kind, 缺: 读缺(r.missing), 入口: r.entry,
    };
  });
}
