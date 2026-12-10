/**
 * E-1157 ①④：已分出的项目 / 客户负责人不是销售（c2 上 120 项目 / 113 客户，不变量「已分出的项目…负责人是销售」）——按确认表逐条落库。
 * 规矩（业务负责人已定）：
 *   - 去向：商机 / 订单阶段只有 ②分配给指定销售（填接手人）③退回公海 ④无效结束；线索阶段另可选「继续潜客培育」（项目回到 线索·潜客培育，退出已分出）。
 *   - ② 改项目负责人 + 客户负责人（客户负责人 + 名下跟着客户转的项目，走 带走并记下在事务里，同客户页转让；留换负责人记录）；
 *   - ③ 退回公海：线索 / 商机阶段走现有 放回公海；订单阶段现有函数不许（能进公海的阶段 = 线索 / 商机），走本文件 订单退公海（同 放回公海 的写入顺序，缺额度 / 复核 / 联系方式三道人工闸）；
 *   - ④ 无效结束：项目记结局（线索→线索流失；商机 / 订单→丢单），原因固定「无效结束」，走收口 改项目节点（订单阶段的字典出口只有交付结清 / 异常状态，
 *     丢单只在商机阶段点，所以订单阶段这一支绕过 改节点问题——见脚本头注「订单阶段两支」，落库前要业务负责人 / 总控点头）。
 *   - 同一客户：② 的接手人必须是同一位；名下还有已分出、却不在表里的项目 → 报错（不留下「客户非销售而名下仍有已分出项目」）。
 * 纯校验 + 写入都在这里（脚本 scripts/ent-e1157-owner-fix.ts 只管读文件、打印、备份提示）；输出只写编号和计数，不写客户名、项目名、号码。
 */
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { 放回公海, 记转让 } from "@/lib/project/db";
import { 改项目节点 } from "@/lib/project/node-write";
import { 带走并记下在事务里 } from "@/lib/carry-over-db";
import { 是已分出的项目 } from "@/lib/enterprise/owner-sales-only";
import { 换负责人 } from "@/lib/project/owner-write";
import { 进公海后负责人, 进公海清组员, 进公海关主题, 进公海关待办 } from "@/lib/project/pool-owner";
import { 进公海清验证 } from "@/lib/project/lead-verify-guard";
import { 项目们撤培育计划 } from "@/lib/project/nurture-plan";
import { 单项目客户跟进公海 } from "@/lib/enterprise/pool-link";
import { 进出公海重算, 客户状态自动 } from "@/lib/enterprise/cust-status-auto-db";
import { 企业版字典 } from "@/lib/project/stage-dict";
import { 分段查 } from "@/lib/sql-chunk";
import { 记换负责人 } from "@/lib/owner-log-db";
import { 还负责人 } from "@/lib/project/owner-write";
import { 查完再写 } from "@/lib/check-then-write";

export const 去向们 = ["分配给指定销售", "退回公海", "无效结束", "继续潜客培育"] as const;
export type 去向 = (typeof 去向们)[number];
export const 无效原因 = "无效结束";
const 销售角色们 = ["sales", "sales_mgr"];

export type 确认行 = { 行号: number; 项目编号: string; 客户编号: string; 去向原文: string; 接手人: string; 备注: string };
export type 校验错 = { 行号: number | null; 项: string; 话: string };
export type 计划行 = { 行号: number; 项目: string; 客户: string; 阶段: string; 去向: 去向; 接手人id: string | null; 原负责人: string };

/** 去向写法容错：去掉 ①②③④ / 序号 / 空格；「分配」「指定销售」等简写按前缀认 */
export function 规整去向(原: string): 去向 | null {
  const t = (原 ?? "").replace(/[①②③④\s.、)）]/g, "").replace(/^[1-4]/, "");
  if (!t) return null;
  return 去向们.find((d) => d === t) ?? null;
}

const 表头别名: Record<string, keyof Omit<确认行, "行号">> = {
  项目编号: "项目编号", 客户编号: "客户编号", 去向: "去向原文", 接手人登录名: "接手人", 接手人: "接手人", 备注: "备注",
};

/** 读出的表（第一行可以是填表说明）→ 确认行；认不出表头报错 */
export function 读确认行(rows: string[][]): { 行: 确认行[]; 错: 校验错[] } {
  const 错: 校验错[] = [];
  const 头位 = rows.findIndex((r) => r.some((c) => (c ?? "").trim() === "项目编号") && r.some((c) => (c ?? "").trim() === "去向"));
  if (头位 < 0) return { 行: [], 错: [{ 行号: null, 项: "表头", 话: "找不到表头（要有「项目编号」「去向」两列）" }] };
  const 列 = new Map<keyof Omit<确认行, "行号">, number>();
  rows[头位].forEach((c, i) => { const k = 表头别名[(c ?? "").trim()]; if (k && !列.has(k)) 列.set(k, i); });
  for (const k of ["项目编号", "客户编号", "去向原文", "接手人"] as const) if (!列.has(k)) 错.push({ 行号: null, 项: "表头", 话: `缺列「${k === "去向原文" ? "去向" : k === "接手人" ? "接手人登录名" : k}」` });
  const 取 = (r: string[], k: keyof Omit<确认行, "行号">) => ((列.has(k) ? r[列.get(k)!] : "") ?? "").toString().trim();
  const 行: 确认行[] = [];
  for (let i = 头位 + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.every((c) => !(c ?? "").toString().trim())) continue;
    行.push({ 行号: i + 1, 项目编号: 取(r, "项目编号"), 客户编号: 取(r, "客户编号"), 去向原文: 取(r, "去向原文"), 接手人: 取(r, "接手人"), 备注: 取(r, "备注") });
  }
  return { 行, 错 };
}

/** 极简 csv 解析（支持引号、转义引号、BOM） */
export function 读csv(text: string): string[][] {
  const 出: string[][] = [];
  let 行: string[] = [], 格 = "", 引 = false;
  const t = text.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (引) {
      if (c === '"') { if (t[i + 1] === '"') { 格 += '"'; i++; } else 引 = false; } else 格 += c;
    } else if (c === '"') 引 = true;
    else if (c === ",") { 行.push(格); 格 = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; 行.push(格); 格 = ""; 出.push(行); 行 = []; }
    else 格 += c;
  }
  if (格 !== "" || 行.length) { 行.push(格); 出.push(行); }
  return 出;
}

const 客户号文字 = (n: number | null) => (n == null ? "" : `NO.${String(n).padStart(5, "0")}`);

/** 校验：全部只读。返回错 + 能写的计划（有任何错时脚本不许 --apply） */
export async function 校验(行们: 确认行[], db: Prisma.TransactionClient | typeof prisma = prisma): Promise<{ 错: 校验错[]; 计划: 计划行[]; 未填: number }> {
  const 错: 校验错[] = [];
  const 计划: 计划行[] = [];
  let 未填 = 0;
  const 见过 = new Set<string>();
  const 接手缓存 = new Map<string, string | null>();
  const 母 = new Map<string, string>();
  const 找接手人 = async (登录名: string): Promise<{ id: string } | string> => {
    const 缓 = 接手缓存.get(登录名);
    if (缓 !== undefined) return 缓 ? { id: 缓 } : (母.get(登录名) ?? "找不到这位接手人");
    const u = await db.user.findFirst({ where: { OR: [{ email: 登录名 }, { email: `${登录名}@import.invalid` }] }, select: { id: true, active: true } });
    const 员 = u ? await db.entMember.findUnique({ where: { userId: u.id }, select: { bizRole: true } }) : null;
    let 话: string | null = null;
    if (!u) 话 = "找不到这位接手人（登录名不对）";
    else if (!u.active) 话 = "接手人已停用，要在职的";
    else {
      const 角 = (员?.bizRole ?? "").split(",").map((x: string) => x.trim());
      if (!角.some((r: string) => 销售角色们.includes(r))) 话 = "接手人不是销售 / 销售管理";
    }
    接手缓存.set(登录名, 话 ? null : u!.id);
    if (话) 母.set(登录名, 话);
    return 话 ?? { id: u!.id };
  };
  const 客户去向 = new Map<string, { 去向: 去向; 接手人id: string | null; 行号: number; 项目: string }[]>();
  for (const r of 行们) {
    const 在 = (话: string) => 错.push({ 行号: r.行号, 项: r.项目编号 || "（空）", 话 });
    if (!r.项目编号) { 在("项目编号是空的"); continue; }
    if (见过.has(r.项目编号)) { 在("同一个项目出现两行"); continue; }
    见过.add(r.项目编号);
    if (!r.去向原文) { 未填++; continue; }
    const 去 = 规整去向(r.去向原文);
    if (!去) { 在(`去向不认识（只认：${去向们.join(" / ")}）`); continue; }
    const p = await db.project.findUnique({ where: { id: r.项目编号 }, select: { id: true, phase: true, node: true, result: true, pooledAt: true, awaitAssignAt: true, deletedAt: true, ownerId: true, customerId: true, customer: { select: { customerNo: true, pool: { select: { customerId: true } } } } } });
    if (!p) { 在("找不到这个项目"); continue; }
    if (r.客户编号 && r.客户编号 !== 客户号文字(p.customer?.customerNo ?? null) && r.客户编号 !== p.customerId) { 在("客户编号和项目对不上"); continue; }
    if (!是已分出的项目(p)) { 在("这个项目现在不在「已分出」范围（已处理 / 已结束 / 在公海 / 待分配 / 在潜客培育），不用再处理"); continue; }
    const 主 = await db.entMember.findUnique({ where: { userId: p.ownerId }, select: { bizRole: true } });
    if ((主?.bizRole ?? "").split(",").some((x: string) => 销售角色们.includes(x.trim()))) { 在("项目负责人已经是销售，不用处理（可能已处理过）"); continue; }
    if (去 === "继续潜客培育") {
      if (p.phase !== "线索") { 在("潜客培育只给线索阶段，商机 / 订单阶段不能选（回退起点风险）"); continue; }
    }
    let 接手人id: string | null = null;
    if (去 === "分配给指定销售") {
      if (!r.接手人) { 在("选了「分配给指定销售」，接手人登录名没填"); continue; }
      if (p.customer?.pool) { 在("客户在客户公海里，不能直接分配"); continue; }
      const 人 = await 找接手人(r.接手人);
      if (typeof 人 === "string") { 在(人); continue; }
      接手人id = 人.id;
    } else if (r.接手人) { 在("只有「分配给指定销售」才填接手人，这一行请清空接手人或改去向"); continue; }
    const 组 = 客户去向.get(p.customerId) ?? [];
    组.push({ 去向: 去, 接手人id, 行号: r.行号, 项目: p.id });
    客户去向.set(p.customerId, 组);
    计划.push({ 行号: r.行号, 项目: p.id, 客户: p.customerId, 阶段: p.phase, 去向: 去, 接手人id, 原负责人: p.ownerId });
  }
  // 同一客户：② 接手人必须同一位；表外还有已分出项目要报
  for (const [客户, 组] of 客户去向) {
    const 接 = new Set(组.filter((x) => x.去向 === "分配给指定销售").map((x) => x.接手人id));
    if (接.size > 1) for (const x of 组.filter((y) => y.去向 === "分配给指定销售")) 错.push({ 行号: x.行号, 项: x.项目, 话: "同一客户名下的「分配给指定销售」接手人不一致，客户只能有一位负责人" });
    const 名下 = await db.project.findMany({ where: { customerId: 客户, deletedAt: null }, select: { id: true, phase: true, node: true, result: true, pooledAt: true, awaitAssignAt: true, deletedAt: true } });
    const 表内 = new Set(组.map((x) => x.项目));
    const 漏 = 名下.filter((p) => 是已分出的项目(p) && !表内.has(p.id));
    for (const p of 漏) 错.push({ 行号: null, 项: p.id, 话: "同一客户名下还有已分出的项目没在表里 / 没填去向，处理后客户仍会挂在非销售名下" });
    // 同一客户矛盾：线索阶段之外都选③ 而另一项目选②，没问题（先退后转）；唯一矛盾 = 接手人不一致，已在上面
  }
  return { 错, 计划, 未填 };
}

export type 快照项 = { 种: "项目"; id: string; 旧: Record<string, unknown> } | { 种: "客户"; id: string; 旧: Record<string, unknown> };
export type 写入结果 = { 成: number; 败: { 项目: string; 话: string }[]; 快照: 快照项[] };

export type 写选项 = { 操作人: { id: string; name: string; role: string }; 批次: string; 依据: string; 现在?: Date; 含订单直写: boolean };

const 项目旧值 = (p: Record<string, unknown>) => ({ ownerId: p.ownerId, pooledAt: p.pooledAt, result: p.result, closedAt: p.closedAt, phase: p.phase, node: p.node, awaitAssignAt: p.awaitAssignAt, poolPrevOwnerId: p.poolPrevOwnerId });

/** 订单阶段退公海：同 放回公海 的写入顺序，不查额度 / 复核 / 联系方式（订单阶段没有这些前置） */
export async function 订单退公海(me: { id: string; role: string }, projectId: string, 理由: string, 现在: Date): Promise<{ ok: true } | { ok: false; error: string }> {
  return 查完再写(async (tx) => {
    const p = await tx.project.findUnique({ where: { id: projectId } });
    if (!p) return { ok: false as const, error: "项目不在了" };
    if (p.pooledAt || p.result) return { ok: false as const, error: "项目已经在公海或已结束" };
    await tx.project.update({ where: { id: p.id }, data: { ...换负责人(进公海后负责人(p.ownerId)), pooledAt: 现在, nextStepAt: null, nextStepText: null } });
    await 进公海清组员(tx, [p.id], me.id);
    await 进公海清验证(tx, [p.id], me.id);
    await 进公海关主题(tx, [p.id], me.id, 现在);
    await 项目们撤培育计划(tx, me, [p.id]);
    await 记转让(tx, p, me.id, p.ownerId, null, "pool-release", 理由, 现在);
    await 单项目客户跟进公海(tx, p, me.id, 现在, 理由);
    await 进公海关待办(tx, p, p.ownerId, 现在);
    await 进出公海重算(tx, [p.customerId]);
    return { ok: true as const };
  });
}

/** ④ 无效结束：线索→线索流失，商机 / 订单→丢单；原因固定。收口 改项目节点（节点、结局、closedAt、节点变更一行、培育计划撤、客户状态重算） */
export async function 无效结束(me: { id: string }, projectId: string, 现在: Date): Promise<{ ok: true } | { ok: false; error: string }> {
  const 开 = await 客户状态自动();
  return 查完再写(async (tx) => {
    const p = await tx.project.findUnique({ where: { id: projectId } });
    if (!p) return { ok: false as const, error: "项目不在了" };
    if (p.result) return { ok: false as const, error: "项目已经有结局" };
    const 结局 = p.phase === "线索" ? "线索流失" : "丢单";
    await 改项目节点(tx, {
      projectId: p.id,
      从: { phase: p.phase, node: p.node, result: p.result },
      到: { phase: p.phase, node: p.node, result: 结局 },
      操作人: me,
      另写: { closedAt: 现在, nextStepAt: null, nextStepText: null },
      留痕: { userId: me.id, at: 现在, reason: 无效原因 },
      状态重算: { 开, 客户ids: [p.customerId] },
    });
    return { ok: true as const };
  });
}

/** 继续潜客培育：线索阶段项目回到 线索·潜客培育（收口写节点痕；退出「已分出」） */
export async function 回潜客培育(me: { id: string }, projectId: string, 现在: Date): Promise<{ ok: true } | { ok: false; error: string }> {
  const 开 = await 客户状态自动();
  const 节点 = 企业版字典.节点们.线索[0];
  return 查完再写(async (tx) => {
    const p = await tx.project.findUnique({ where: { id: projectId } });
    if (!p || p.result || p.phase !== "线索") return { ok: false as const, error: "只有没结局的线索阶段项目能回潜客培育" };
    await 改项目节点(tx, {
      projectId: p.id,
      从: { phase: p.phase, node: p.node, result: p.result },
      到: { phase: "线索", node: 节点, result: null },
      操作人: me,
      另写: { closedAt: null, nextStepAt: null, nextStepText: null },
      留痕: { userId: me.id, at: 现在, reason: "E-1157 继续潜客培育" },
      状态重算: { 开, 客户ids: [p.customerId] },
    });
    return { ok: true as const };
  });
}

/** 按计划写。顺序：先每个客户的 ③④① 项目，再 ②（客户 + 跟着客户转的项目）。每项独立事务；失败的记在败里、不连带停（脚本按败数决定退出码）。写前取快照（回滚文件用） */
export async function 执行(计划: 计划行[], o: 写选项): Promise<写入结果> {
  const 现在 = o.现在 ?? new Date();
  const 结果: 写入结果 = { 成: 0, 败: [], 快照: [] };
  const 先 = 计划.filter((x) => x.去向 !== "分配给指定销售");
  const 转 = 计划.filter((x) => x.去向 === "分配给指定销售");
  const 拍 = async (项目ids: string[], 客户ids: string[]) => {
    for (const p of await 分段查(项目ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } } }))) 结果.快照.push({ 种: "项目", id: p.id, 旧: 项目旧值(p as unknown as Record<string, unknown>) });
    for (const c of await 分段查(客户ids, (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, salesOwnerId: true } }))) 结果.快照.push({ 种: "客户", id: c.id, 旧: { salesOwnerId: c.salesOwnerId } });
  };
  await 拍([...new Set(计划.map((x) => x.项目))], [...new Set(计划.map((x) => x.客户))]);
  const 记 = async (x: 计划行, ok: { ok: true } | { ok: false; error: string }, 摘要: string) => {
    if (!ok.ok) { 结果.败.push({ 项目: x.项目, 话: ok.error }); return; }
    结果.成++;
    await prisma.auditLog.create({
      data: {
        userId: o.操作人.id, userName: o.操作人.name, action: "update", entity: "Project", entityId: x.项目,
        summary: `[批次 ${o.批次} · 依据 ${o.依据}] ${摘要}`,
        detail: JSON.stringify({ 批次: o.批次, 依据: o.依据, 表: "Project", 对应行: { Project: x.项目, Customer: x.客户 }, 去向: x.去向, 原负责人: x.原负责人, 接手人: x.接手人id }),
      },
    });
  };
  for (const x of 先) {
    try {
      if (x.去向 === "退回公海") {
        if (x.阶段 === "订单") {
          if (!o.含订单直写) { 结果.败.push({ 项目: x.项目, 话: "订单阶段退公海现有函数不许，要加 --含订单直写（落库前要点头）" }); continue; }
          await 记(x, await 订单退公海(o.操作人, x.项目, "E-1157 退回公海", 现在), "E-1157 订单阶段项目退回公海");
        } else {
          const r = await 放回公海(o.操作人, x.项目, undefined, { 验证放行: true, 跳过限额: true });
          await 记(x, "ok" in r && r.ok && !("待审批" in r) ? { ok: true } : { ok: false, error: "error" in r ? String(r.error) : "挂了待审批" }, "E-1157 项目退回公海");
        }
      } else if (x.去向 === "无效结束") {
        if (x.阶段 === "订单" && !o.含订单直写) { 结果.败.push({ 项目: x.项目, 话: "订单阶段记丢单字典不许，要加 --含订单直写（落库前要点头）" }); continue; }
        await 记(x, await 无效结束(o.操作人, x.项目, 现在), `E-1157 无效结束（原因：${无效原因}）`);
      } else if (x.去向 === "继续潜客培育") {
        await 记(x, await 回潜客培育(o.操作人, x.项目, 现在), "E-1157 继续潜客培育");
      }
    } catch (e) { 结果.败.push({ 项目: x.项目, 话: `出错：${(e as Error).message}` }); }
  }
  // ② 按客户一次转：客户负责人 + 跟着客户转的项目
  const 按客户 = new Map<string, 计划行[]>();
  for (const x of 转) 按客户.set(x.客户, [...(按客户.get(x.客户) ?? []), x]);
  for (const [客户, 组] of 按客户) {
    const 新 = 组[0].接手人id!;
    try {
      const c = await prisma.customer.findUnique({ where: { id: 客户 }, select: { salesOwnerId: true } });
      if (!c) { for (const x of 组) 结果.败.push({ 项目: x.项目, 话: "客户不在了" }); continue; }
      const 旧 = c.salesOwnerId;
      await prisma.$transaction(async (tx) => {
        if (旧 !== 新) {
          await tx.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 新 } });
          await 带走并记下在事务里(tx, [{ customerId: 客户, 旧 }], 新, o.操作人.id, "assign", null);
        }
      }, { timeout: 60_000 });
      // 客户本来就在接手人名下（旧 = 新）时，项目没人带：逐个转
      for (const x of 组) {
        const p = await prisma.project.findUnique({ where: { id: x.项目 }, select: { ownerId: true } });
        if (p && p.ownerId !== 新) await prisma.project.update({ where: { id: x.项目 }, data: { ...换负责人(新) } });
        await 记(x, { ok: true }, "E-1157 分配给指定销售（客户和项目负责人一并改）");
      }
    } catch (e) { for (const x of 组) 结果.败.push({ 项目: x.项目, 话: `出错：${(e as Error).message}` }); }
  }
  return 结果;
}

/** 回滚：按快照把项目 / 客户的几格改回去（整库备份仍是主回滚；这个只还负责人 / 公海 / 结局 / 节点，不还待办、提成、通知） */
export async function 回滚(快照: 快照项[], o: { 操作人: { id: string; name: string }; 批次: string; 依据: string }): Promise<number> {
  let n = 0;
  for (const s of 快照) {
    if (s.种 === "客户") {
      const 旧人 = String(s.旧.salesOwnerId);
      await prisma.$transaction(async (tx) => {
        const 现 = await tx.customer.findUnique({ where: { id: s.id }, select: { salesOwnerId: true } });
        await tx.customer.update({ where: { id: s.id }, data: { salesOwnerId: 旧人 } });
        if (现 && 现.salesOwnerId !== 旧人) await 记换负责人(tx, [{ customerId: s.id, from: 现.salesOwnerId, to: 旧人 }], o.操作人.id, "assign");
      });
    } else {
      const 旧 = s.旧;
      const 日 = (v: unknown) => (v == null ? null : new Date(String(v)));
      await prisma.project.update({
        where: { id: s.id },
        data: { ...还负责人(String(旧.ownerId ?? "")), pooledAt: 日(旧.pooledAt), result: (旧.result as string | null) ?? null, closedAt: 日(旧.closedAt), phase: String(旧.phase), node: String(旧.node), awaitAssignAt: 日(旧.awaitAssignAt), poolPrevOwnerId: (旧.poolPrevOwnerId as string | null) ?? null },
      });
    }
    n++;
  }
  await prisma.auditLog.create({
    data: { userId: o.操作人.id, userName: o.操作人.name, action: "update", entity: "Project", entityId: o.批次, summary: `[批次 ${o.批次}-rollback · 依据 ${o.依据}] E-1157 按回滚文件还原 ${n} 项`, detail: JSON.stringify({ 批次: `${o.批次}-rollback`, 依据: o.依据, 还原: n }) },
  });
  return n;
}
