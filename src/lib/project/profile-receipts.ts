/**
 * 补画像回执刷新后恢复（D2，11-29）：原来回执（逐项退回 / 撤销 / 查看）只在浏览器内存里，刷新就没了。
 * 现在项目页加载时从操作日志取回：本人确认写入的（ai_apply · project_profile）、没撤完且至少还有一项能退的，不限时间。
 * 只恢复最近 3 条：再老的回执从操作记录 / 项目画像那块进（同一个撤回函数）；回执只是入口之一，不堆满屏。
 * 项目态按库里此刻的值和 ai_undo 留痕判：退过的 = 已退，写入后被人改成别的 = 改过，其余仍可退。
 */
import { prisma } from "@/lib/prisma";
import { 项目画像项, 字典定义 } from "@/lib/enterprise/dict-kinds";
import { 读现值, 同值 } from "./profile-suggest";
import type { 项目卡 } from "@/lib/agent/project-proposals";

type 画像卡 = Extract<项目卡, { kind: "project_profile" }>;

export const 最多恢复条数 = 3;

export type 恢复回执 = {
  /** ai_apply 留痕的 id：前端按它记「×关掉了」 */
  审计号: string;
  /** 确认写入的时刻（ISO） */
  at: string;
  号: string;
  卡: 画像卡;
  画像项: { 键: string; 名: string; 旧文: string; 新文: string }[];
  项态: Record<string, "已退" | "改过">;
};

const 项名 = (键: string): string => { const 项 = 项目画像项.find((x) => x.键 === 键); return 项 ? 字典定义[项.种类].名 : 键; };

type 写入项 = { 键: string; 旧: string[]; 新: string[] };

export async function 取恢复回执(me: { id: string }, projectId: string, 上限 = 最多恢复条数): Promise<恢复回执[]> {
  if (!projectId) return [];
  const 项目号 = `"项目":${JSON.stringify(projectId)}`;
  const 行们 = await prisma.auditLog.findMany({
    where: { action: "ai_apply", entity: "Ai", entityId: "project_profile", userId: me.id, detail: { contains: 项目号 } },
    orderBy: { at: "desc" }, take: 30, select: { id: true, at: true, detail: true },
  });
  if (!行们.length) return [];
  const 项目 = await prisma.project.findFirst({ where: { id: projectId }, select: { name: true, customerId: true, customer: { select: { name: true } }, ...Object.fromEntries(项目画像项.map((x) => [x.键, true])) } });
  if (!项目) return [];
  const 现 = 读现值(项目 as unknown as Record<string, unknown>);
  // 这个项目上这段时间的撤回留痕：号 → 退过的键
  const 退们 = await prisma.auditLog.findMany({
    where: { action: "ai_undo", entity: "Ai", entityId: "project_profile", detail: { contains: 项目号 } },
    select: { detail: true },
  });
  const 退过 = new Map<string, Set<string>>();
  for (const u of 退们) {
    try {
      const d = JSON.parse(u.detail ?? "null") as { 号?: string; 项们?: { 键?: string }[] } | null;
      if (!d?.号 || !Array.isArray(d.项们)) continue;
      const s = 退过.get(d.号) ?? new Set<string>();
      for (const x of d.项们) if (x?.键) s.add(x.键);
      退过.set(d.号, s);
    } catch { /* 读不出的留痕当没有 */ }
  }
  const 出: 恢复回执[] = [];
  for (const 行 of 行们) {
    let d: { 画像?: { 号?: string; 项目?: string; 写入?: 写入项[]; 可撤?: boolean } } | null = null;
    try { d = JSON.parse(行.detail ?? "null"); } catch { continue; }
    const 画 = d?.画像;
    if (!画 || 画.项目 !== projectId || 画.可撤 === false || !画.号 || !/^[0-9a-f-]{36}$/.test(画.号)) continue;
    const 写入 = Array.isArray(画.写入) ? 画.写入.filter((w) => w && 项目画像项.some((x) => x.键 === w.键) && Array.isArray(w.旧) && Array.isArray(w.新)) : [];
    if (!写入.length) continue;
    const 退 = 退过.get(画.号);
    const 项态: Record<string, "已退" | "改过"> = {};
    for (const w of 写入) {
      const v = 现[w.键 as keyof typeof 现];
      if (退?.has(w.键) || 同值(v, w.旧)) 项态[w.键] = "已退";
      else if (!同值(v, w.新)) 项态[w.键] = "改过";
    }
    // 每一项都退回去了 / 又改过了 = 没有能退的了，不再摆回执
    if (写入.every((w) => 项态[w.键])) continue;
    const 条们 = 写入.map((w) => ({ 键: w.键 as 画像卡["条们"][number]["键"], 名: 项名(w.键), 多选: !!项目画像项.find((x) => x.键 === w.键)?.多选, 值: w.新, 现值: w.旧, 覆盖: false, 勾: true, 来源: "", 选项: w.新 }));
    if (出.length >= 上限) break;
    出.push({
      审计号: 行.id, at: 行.at.toISOString(), 号: 画.号, 项态,
      画像项: 写入.map((w) => ({ 键: w.键, 名: 项名(w.键), 旧文: w.旧.join("、") || "—", 新文: w.新.join("、") || "—" })),
      卡: { id: `project_profile-restored-${行.id}`, kind: "project_profile", customerId: 项目.customerId, customerName: 项目.customer?.name ?? "", reason: "按你刚记的这条沟通补画像", targetId: projectId, targetName: 项目.name, projectId, followUpId: "", 条们 },
    });
  }
  return 出;
}
