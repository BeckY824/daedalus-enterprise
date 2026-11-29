/**
 * 补画像回执刷新后恢复（D2，11-29）：原来回执（逐项退回 / 撤销 / 查看）只在浏览器内存里，刷新就没了。
 * 现在项目页加载时从操作日志取回：本人确认写入的（ai_apply · project_profile）、没撤完且至少还有一项能退的，不限时间。
 * 只恢复最近 3 条：再老的回执从操作记录 / 项目画像那块进（同一个撤回函数）；回执只是入口之一，不堆满屏。
 * 项目态按库里此刻的值和 ai_undo 留痕判：退过的 = 已退，没经撤回被改回旧值 = 回原值，写入后被人改成别的 = 改过，其余仍可退。
 */
import { prisma } from "@/lib/prisma";
import { 项目画像项, 字典定义 } from "@/lib/enterprise/dict-kinds";
import { 读现值, 同值 } from "./profile-suggest";
import { 能管项目 } from "./db";
import { 权限组织 } from "@/lib/enterprise/org";
import type { 项目卡 } from "@/lib/agent/project-proposals";

type 画像卡 = Extract<项目卡, { kind: "project_profile" }>;

export const 最多恢复条数 = 3;
/** 项目画像那块「AI 补画像记录」最多取多少条（新到旧；再老的从操作记录进） */
export const 记录最多条数 = 50;

/** 补画像每一项的去向：已退 = ai_undo 里有这一项；回原值 = 没经撤回、被人改回了旧值（不可退）；改过 = 写入后改成别的（不可退）；没有 = 还在，可退 */
export type 项去向 = "已退" | "回原值" | "改过";

/** 一次 AI 补画像的记录（ai_apply 留痕 + 库里此刻的值 + ai_undo 留痕算出每一项的去向） */
export type 补画像记录 = {
  审计号: string; at: string; 号: string; 项目: string; 项目名: string; customerId: string; customerName: string;
  /** 确认写入的人 */
  谁: string; 谁名: string;
  画像项: { 键: string; 名: string; 旧文: string; 新文: string }[];
  项态: Record<string, 项去向>;
  /** 写入时没带自动推进 = 撤销凭据存在（带了推进的不能从界面撤） */
  可撤: boolean;
  写入: 写入项[];
  /** 只读：项目已转走 / 进了公海，此刻本人管不了这个项目（只在 取撤销态 里带；true 时不出退回按钮） */
  只读?: boolean;
};

export type 恢复回执 = {
  /** ai_apply 留痕的 id：前端按它记「×关掉了」 */
  审计号: string;
  /** 确认写入的时刻（ISO） */
  at: string;
  号: string;
  卡: 画像卡;
  画像项: { 键: string; 名: string; 旧文: string; 新文: string }[];
  项态: Record<string, 项去向>;
};

const 项名 = (键: string): string => { const 项 = 项目画像项.find((x) => x.键 === 键); return 项 ? 字典定义[项.种类].名 : 键; };

type 写入项 = { 键: string; 旧: string[]; 新: string[] };


/**
 * 一个项目上的补画像记录们（新的在前）。三个入口（刷新恢复的回执、操作记录、项目画像那块）都从这里取，
 * 撤销 / 退回都走 undoProposal → 撤回画像卡（同一个服务端函数、同一套权限校验），这里只读。
 */
export async function 取补画像记录们(projectId: string, 筛?: { 谁?: string; 审计号?: string; 条数?: number }): Promise<补画像记录[]> {
  if (!projectId) return [];
  const 项目号 = `"项目":${JSON.stringify(projectId)}`;
  const 行们 = await prisma.auditLog.findMany({
    where: { action: "ai_apply", entity: "Ai", entityId: "project_profile", detail: { contains: 项目号 }, ...(筛?.谁 ? { userId: 筛.谁 } : {}), ...(筛?.审计号 ? { id: 筛.审计号 } : {}) },
    orderBy: { at: "desc" }, take: Math.min(筛?.条数 ?? 30, 记录最多条数), select: { id: true, at: true, detail: true, userId: true, userName: true },
  });
  if (!行们.length) return [];
  const 项目 = await prisma.project.findFirst({ where: { id: projectId }, select: { name: true, customerId: true, customer: { select: { name: true } }, ...Object.fromEntries(项目画像项.map((x) => [x.键, true])) } });
  if (!项目) return [];
  const 现 = 读现值(项目 as unknown as Record<string, unknown>);
  // 这个项目上的撤回留痕：号 → 退过的键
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
  const 出: 补画像记录[] = [];
  for (const 行 of 行们) {
    let d: { 画像?: { 号?: string; 项目?: string; 写入?: 写入项[]; 可撤?: boolean } } | null = null;
    try { d = JSON.parse(行.detail ?? "null"); } catch { continue; }
    const 画 = d?.画像;
    if (!画 || 画.项目 !== projectId || !画.号 || !/^[0-9a-f-]{36}$/.test(画.号)) continue;
    const 写入 = Array.isArray(画.写入) ? 画.写入.filter((w) => w && 项目画像项.some((x) => x.键 === w.键) && Array.isArray(w.旧) && Array.isArray(w.新)) : [];
    if (!写入.length) continue;
    const 退 = 退过.get(画.号);
    const 项态: Record<string, 项去向> = {};
    for (const w of 写入) {
      const v = 现[w.键 as keyof typeof 现];
      // 只有撤回留痕里有这一项才算「已退」；没经撤回、现值恰好等于旧值 = 被人改回了原值（不可退）
      if (退?.has(w.键)) 项态[w.键] = "已退";
      else if (同值(v, w.旧)) 项态[w.键] = "回原值";
      else if (!同值(v, w.新)) 项态[w.键] = "改过";
    }
    出.push({
      审计号: 行.id, at: 行.at.toISOString(), 号: 画.号, 项目: projectId, 项目名: 项目.name, customerId: 项目.customerId, customerName: 项目.customer?.name ?? "",
      谁: 行.userId ?? "", 谁名: 行.userName ?? "", 画像项: 写入.map((w) => ({ 键: w.键, 名: 项名(w.键), 旧文: w.旧.join("、") || "—", 新文: w.新.join("、") || "—" })),
      项态, 可撤: 画.可撤 !== false, 写入,
    });
  }
  return 出;
}

const 能退 = (r: 补画像记录) => r.可撤 && !r.画像项.every((x) => r.项态[x.键]);

export async function 取恢复回执(me: { id: string }, projectId: string, 上限 = 最多恢复条数): Promise<恢复回执[]> {
  // 每一项都退回去 / 又改过了 = 没有能退的了，不再摆回执
  const 们 = (await 取补画像记录们(projectId, { 谁: me.id })).filter(能退).slice(0, 上限);
  return 们.map((r) => ({
    审计号: r.审计号, at: r.at, 号: r.号, 项态: r.项态, 画像项: r.画像项,
    卡: {
      id: `project_profile-restored-${r.审计号}`, kind: "project_profile", customerId: r.customerId, customerName: r.customerName, reason: "按你刚记的这条沟通补画像",
      targetId: r.项目, targetName: r.项目名, projectId: r.项目, followUpId: "",
      条们: r.写入.map((w) => ({ 键: w.键 as 画像卡["条们"][number]["键"], 名: 项名(w.键), 多选: !!项目画像项.find((x) => x.键 === w.键)?.多选, 值: w.新, 现值: w.旧, 覆盖: false, 勾: true, 来源: "", 选项: w.新 })),
    },
  }));
}

/** 操作记录里那条 ai_apply：只对确认写入的本人给「撤销 / 逐项退回」入口（别人返回 null，只看记录） */
export async function 取撤销态(me: Parameters<typeof 能管项目>[0], 审计号: string): Promise<补画像记录 | null> {
  const 行 = await prisma.auditLog.findFirst({ where: { id: 审计号, action: "ai_apply", entity: "Ai", entityId: "project_profile" }, select: { userId: true, detail: true } });
  if (!行 || 行.userId !== me.id) return null;
  let 项目 = "";
  try { 项目 = String((JSON.parse(行.detail ?? "null") as { 画像?: { 项目?: string } } | null)?.画像?.项目 ?? ""); } catch { /* 读不出就没有 */ }
  const r = (await 取补画像记录们(项目, { 审计号 }))[0] ?? null;
  if (!r) return null;
  // 项目已转走 / 进了公海：此刻本人管不了它，只读、不出按钮（服务端撤回函数照样会拦）
  const 项 = await prisma.project.findFirst({ where: { id: 项目 }, select: { ownerId: true, pooledAt: true } });
  return { ...r, 只读: !项 || !能管项目(me, 项, await 权限组织()) };
}

/** 项目画像那块「AI 补画像记录」：这个项目全部 ai_apply（新到旧，最多 50 条；任何人补的都显示，撤销入口前端按「是不是本人」决定给不给，服务端撤回函数照样只认本人） */
export async function 取项目补画像记录们(projectId: string): Promise<补画像记录[]> {
  return 取补画像记录们(projectId, { 条数: 记录最多条数 });
}
