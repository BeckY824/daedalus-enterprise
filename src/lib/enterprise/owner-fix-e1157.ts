/**
 * E-1157 ①④：已分出的项目 / 客户负责人不是销售（c2 上 120 项目 / 113 客户，不变量「已分出的项目…负责人是销售」）——按确认表逐条落库。
 * 规矩（业务负责人已定）：
 *   - 去向：商机 / 订单阶段只有 ②分配给指定销售（填接手人）③退回公海 ④无效结束；线索阶段另可选「继续潜客培育」（项目回到 线索·潜客培育，退出已分出）。
 *   - ② 改项目负责人 + 客户负责人（客户负责人 + 名下跟着客户转的项目，走 带走并记下在事务里，同客户页转让；留换负责人记录）；
 *     客户负责人若已是别的销售，不改客户、只改项目（单列计数）；接手人暂停接收（回收次数已满，E-926）报错；
 *   - ③ 退回公海：线索 / 商机阶段同 放回公海 的写入顺序（本文件 退公海在事务里；复核 / 额度闸不查，联系方式 / 交接中在校验里查）；
 *     订单阶段现有函数不许，**默认拒绝**（校验报「订单阶段此去向待业务负责人确认」），要 `--订单退公海=允许` 才走，且客户只有这一个订单项目时仍报错（整位客户会进客户公海，M-公海-02）；
 *   - ④ 无效结束：项目记结局（线索→线索流失；商机→丢单），原因固定「无效结束」，走收口 改项目节点；订单阶段**默认拒绝**，
 *     要 `--订单终止记=丢单|异常状态` 指定落库方式（业务负责人可能改口径：订单阶段只给 ②，或 ④ 记异常状态而非丢单）。
 *   - 订单 ④ 记「异常状态」时，同正常入口（终止进程 / 改节点）写 exceptionCategoryId、exceptionReason（=「无效结束」）和节点变更留痕的 categoryId；要 `--异常类别=<id>`（类别须存在且在用，缺参 / 不在用报错）。
 *   - 不处理 EntNotice：已分出的项目没有培育计划（培育计划只在潜客培育里），此处不动通知 / 培育提醒表；① 回潜客培育走收口，计划由收口按原规则撤 / 不建。
 *   - 整批原子：先全部校验（任何错整批不写）→ 写前快照落盘 → 全部写入在一个事务里，任一条失败整批撤回；回滚按快照逐表还原（owner-fix-snap.ts）。
 *   - 同一客户：② 的接手人必须是同一位；名下还有已分出、却不在表里的项目 → 报错（不留下「客户非销售而名下仍有已分出项目」）。
 * 纯校验 + 写入都在这里（脚本 scripts/ent-e1157-owner-fix.ts 只管读文件、打印、备份提示）；输出只写编号和计数，不写客户名、项目名、号码。
 */
import "./tri-state-attach"; // 放回时打小标要读附件（T-1909）：直接引，脚本进程不靠间接引用
import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma";
import { 记转让 } from "@/lib/biz-core/owner-trace-write";
import { 改项目节点 } from "@/lib/biz-core/node-write";
import { 带走并记下在事务里 } from "@/lib/enterprise/carry-over-db";
import { 是已分出的项目 } from "@/lib/biz-core/owner-sales-only";
import { 换负责人 } from "@/lib/project-core/owner-write";
import { 进公海后负责人, 进公海清组员, 进公海关主题, 进公海关待办 } from "@/lib/biz-core/pool-owner";
import { 进公海清验证 } from "@/lib/project-core/lead-verify-guard";
import { 项目们撤培育计划 } from "@/lib/project-core/nurture-plan";
import { 单项目客户跟进公海 } from "@/lib/enterprise/pool-link";
import { 进出公海重算, 客户状态自动 } from "@/lib/biz-core/cust-status-auto-db";
import { 企业版字典 } from "@/lib/project-core/stage-dict";
import { 回收暂停问题 } from "@/lib/enterprise/recycle-cap";
import { 项目退回前查联系方式, 退回号码种类表 } from "@/lib/enterprise/return-contact-check";
import { 交接中的客户 } from "@/lib/biz-core/handover-db";
import { 标导入未沟通放回 } from "@/lib/biz-core/import-history-read";
import { 有规矩 } from "@/lib/house-rules";
import { 拍表, 算改动, 按改动还原, 回滚冲突, type 表快照, type 改动 } from "@/lib/enterprise/owner-fix-snap";

export const 去向们 = ["分配给指定销售", "退回公海", "无效结束", "继续潜客培育"] as const;
export type 去向 = (typeof 去向们)[number];
export const 无效原因 = "无效结束";
const 销售角色们 = ["sales", "sales_mgr"];

export type 确认行 = { 行号: number; 项目编号: string; 客户编号: string; 去向原文: string; 接手人: string; 备注: string };
export type 校验错 = { 行号: number | null; 项: string; 话: string };
export type 订单终止记法 = "丢单" | "异常状态";
export const 订单终止记法们: readonly 订单终止记法[] = ["丢单", "异常状态"];
export type 计划行 = { 行号: number; 项目: string; 客户: string; 阶段: string; 去向: 去向; 接手人id: string | null; 原负责人: string; 改客户: boolean };
export type 校验选项 = { 现在?: Date; 订单终止记?: 订单终止记法 | null; 订单退公海允许?: boolean; 异常类别?: string | null };
export const 订单待确认话 = (去向: string) => `订单阶段此去向待业务负责人确认（${去向}）`;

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

/** 订单 ④ 记异常状态要的类别：缺参 / 不存在 / 已停用都报（同 改节点 里的校验） */
export async function 异常类别问题(db: Prisma.TransactionClient | typeof prisma, id: string | null | undefined): Promise<string | null> {
  if (!id) return "订单 ④ 记「异常状态」要给 --异常类别=<类别 id>（异常类别字典里在用的一个）";
  const c = await db.projectExceptionCategory.findUnique({ where: { id } });
  if (!c) return "这个异常类别不存在";
  if (!c.active) return "这个异常类别已经停用了，换一个在用的";
  return null;
}

/** 校验：全部只读，所有「能不能写」的判断都在这里（含订单阶段的默认拒绝）。返回错 + 能写的计划（有任何错时脚本不许 --apply，整批不写） */
export async function 校验(行们: 确认行[], db: Prisma.TransactionClient | typeof prisma = prisma, 选项: 校验选项 = {}): Promise<{ 错: 校验错[]; 计划: 计划行[]; 未填: number; 只改项目的客户: string[] }> {
  const 现在 = 选项.现在 ?? new Date();
  const 错: 校验错[] = [];
  const 计划: 计划行[] = [];
  let 未填 = 0;
  const 只改项目 = new Set<string>();
  const 见过 = new Set<string>();
  const 接手缓存 = new Map<string, string | null>();
  const 母 = new Map<string, string>();
  const 销售缓存 = new Map<string, boolean>();
  const 是销售 = async (userId: string): Promise<boolean> => {
    const 缓 = 销售缓存.get(userId);
    if (缓 !== undefined) return 缓;
    const 主 = await db.entMember.findUnique({ where: { userId }, select: { bizRole: true } });
    const 是 = (主?.bizRole ?? "").split(",").some((x: string) => 销售角色们.includes(x.trim()));
    销售缓存.set(userId, 是);
    return 是;
  };
  const 号码表 = 有规矩("移交") ? await 退回号码种类表() : null;
  const 找接手人 = async (登录名: string): Promise<{ id: string } | string> => {
    const 缓 = 接手缓存.get(登录名);
    if (缓 !== undefined) return 缓 ? { id: 缓 } : (母.get(登录名) ?? "找不到这位接手人");
    const u = await db.user.findFirst({ where: { OR: [{ email: 登录名 }, { email: `${登录名}@import.invalid` }] }, select: { id: true, active: true } });
    let 话: string | null = null;
    if (!u) 话 = "找不到这位接手人（登录名不对）";
    else if (!u.active) 话 = "接手人已停用，要在职的";
    else if (!(await 是销售(u.id))) 话 = "接手人不是销售 / 销售管理";
    else 话 = await 回收暂停问题(u.id, 现在); // E-926：回收次数已满，暂停接收
    接手缓存.set(登录名, 话 ? null : u!.id);
    if (话) 母.set(登录名, 话);
    return 话 ?? { id: u!.id };
  };
  const 客户去向 = new Map<string, { 去向: 去向; 接手人id: string | null; 改客户: boolean; 行号: number; 项目: string }[]>();
  for (const r of 行们) {
    const 在 = (话: string) => 错.push({ 行号: r.行号, 项: r.项目编号 || "（空）", 话 });
    if (!r.项目编号) { 在("项目编号是空的"); continue; }
    if (见过.has(r.项目编号)) { 在("同一个项目出现两行"); continue; }
    见过.add(r.项目编号);
    if (!r.去向原文) { 未填++; continue; }
    const 去 = 规整去向(r.去向原文);
    if (!去) { 在(`去向不认识（只认：${去向们.join(" / ")}）`); continue; }
    const p = await db.project.findUnique({ where: { id: r.项目编号 }, select: { id: true, phase: true, node: true, result: true, pooledAt: true, awaitAssignAt: true, deletedAt: true, ownerId: true, customerId: true, customer: { select: { customerNo: true, salesOwnerId: true, pool: { select: { customerId: true } } } } } });
    if (!p) { 在("找不到这个项目"); continue; }
    if (r.客户编号 && r.客户编号 !== 客户号文字(p.customer?.customerNo ?? null) && r.客户编号 !== p.customerId) { 在("客户编号和项目对不上"); continue; }
    if (!是已分出的项目(p)) { 在("这个项目现在不在「已分出」范围（已处理 / 已结束 / 在公海 / 待分配 / 在潜客培育），不用再处理"); continue; }
    if (await 是销售(p.ownerId)) { 在("项目负责人已经是销售，不用处理（可能已处理过）"); continue; }
    if (去 === "继续潜客培育") {
      if (p.phase !== "线索") { 在("潜客培育只给线索阶段，商机 / 订单阶段不能选（回退起点风险）"); continue; }
    }
    if (去 === "退回公海") {
      if (p.phase === "订单") {
        // 默认拒绝：订单阶段退公海是否允许，待业务负责人确认
        if (!选项.订单退公海允许) { 在(订单待确认话("退回公海")); continue; }
        // M-公海-02：客户只有这一个项目时，项目进公海会带着整位客户进客户公海，不能走这一支
        if ((await db.project.count({ where: { customerId: p.customerId } })) === 1) { 在("客户只有这一个订单项目，退回公海会带着整位客户进客户公海（M-公海-02），不能走这一支"); continue; }
      } else {
        if ((await 交接中的客户([p.customerId], db)).size) { 在("这个项目的客户正在转让交接中，先撤回交接再退回公海"); continue; }
        if (号码表) { const 话 = await 项目退回前查联系方式(db, p.id, 号码表); if (话) { 在(话); continue; } }
      }
    }
    if (去 === "无效结束" && p.phase === "订单" && !选项.订单终止记) { 在(订单待确认话("无效结束")); continue; }
    if (去 === "无效结束" && p.phase === "订单" && 选项.订单终止记 === "异常状态") {
      const 话 = await 异常类别问题(db, 选项.异常类别);
      if (话) { 在(话); continue; }
    }
    let 接手人id: string | null = null;
    let 改客户 = false;
    if (去 === "分配给指定销售") {
      if (!r.接手人) { 在("选了「分配给指定销售」，接手人登录名没填"); continue; }
      if (p.customer?.pool) { 在("客户在客户公海里，不能直接分配"); continue; }
      const 人 = await 找接手人(r.接手人);
      if (typeof 人 === "string") { 在(人); continue; }
      接手人id = 人.id;
      // 客户负责人若已是别的销售，不改客户，只改项目（单列）；客户还挂在非销售名下才连客户一起改
      const 客主 = p.customer?.salesOwnerId ?? "";
      改客户 = !(客主 && 客主 !== p.ownerId && (await 是销售(客主)));
      if (!改客户) 只改项目.add(p.customerId);
    } else if (r.接手人) { 在("只有「分配给指定销售」才填接手人，这一行请清空接手人或改去向"); continue; }
    const 组 = 客户去向.get(p.customerId) ?? [];
    组.push({ 去向: 去, 接手人id, 改客户, 行号: r.行号, 项目: p.id });
    客户去向.set(p.customerId, 组);
    计划.push({ 行号: r.行号, 项目: p.id, 客户: p.customerId, 阶段: p.phase, 去向: 去, 接手人id, 原负责人: p.ownerId, 改客户 });
  }
  // 同一客户：要改客户负责人的 ② 接手人必须同一位；表外还有负责人是非销售的已分出项目要报
  for (const [客户, 组] of 客户去向) {
    const 改的 = 组.filter((x) => x.去向 === "分配给指定销售" && x.改客户);
    if (new Set(改的.map((x) => x.接手人id)).size > 1) for (const x of 改的) 错.push({ 行号: x.行号, 项: x.项目, 话: "同一客户名下的「分配给指定销售」接手人不一致，客户只能有一位负责人" });
    const 名下 = await db.project.findMany({ where: { customerId: 客户, deletedAt: null }, select: { id: true, phase: true, node: true, result: true, pooledAt: true, awaitAssignAt: true, deletedAt: true, ownerId: true } });
    const 表内 = new Set(组.map((x) => x.项目));
    for (const p of 名下) {
      if (表内.has(p.id) || !是已分出的项目(p) || (await 是销售(p.ownerId))) continue;
      错.push({ 行号: null, 项: p.id, 话: "同一客户名下还有负责人是非销售的已分出项目没在表里 / 没填去向" });
    }
  }
  return { 错, 计划, 未填, 只改项目的客户: [...只改项目] };
}

export type 写选项 = {
  操作人: { id: string; name: string; role: string }; 批次: string; 依据: string; 现在?: Date;
  订单终止记?: 订单终止记法 | null; 订单退公海允许?: boolean; 异常类别?: string | null;
  /** 写前快照（写之前已落盘）；事务里会再拍一次核对，不一致整批不写 */
  前: 表快照;
  /** 事务里算出改动后、提交之前调（同步落盘，回滚文件靠它补全） */
  落盘改动?: (动: 改动, 后: 表快照) => void;
  /** 仅测试用：事务里核对完、开写之前调（用来模拟别的连接在这个空档里写库） */
  核对后?: () => Promise<void>;
};
export type 写入结果 = { 成: number; 败: { 项目: string; 话: string }[]; 改动: 改动 | null; 只改项目: number; 通知未发: number };

/** 写前快照要拍的客户：计划里涉及的全部客户（连同名下全部项目、子表行） */
export const 计划客户们 = (计划: 计划行[]): string[] => [...new Set(计划.map((x) => x.客户))];
export const 拍计划 = (计划: 计划行[]): Promise<表快照> => 拍表(prisma, 计划客户们(计划));

class 写败 extends Error { constructor(readonly 项目: string, 话: string) { super(话); } }

/** 退公海的写入（线索 / 商机同 放回公海 的顺序；订单阶段同样的顺序，不查复核 / 额度 / 联系方式）。全在调用方的事务里 */
async function 退公海在事务里(tx: Prisma.TransactionClient, me: { id: string; role: string }, projectId: string, 理由: string, 现在: Date): Promise<void> {
  const p = await tx.project.findUnique({ where: { id: projectId } });
  if (!p) throw new 写败(projectId, "项目不在了");
  if (p.pooledAt || p.result) throw new 写败(projectId, "项目已经在公海或已结束");
  await tx.project.update({ where: { id: p.id }, data: { ...换负责人(进公海后负责人(p.ownerId)), pooledAt: 现在, nextStepAt: null, nextStepText: null } });
  await 进公海清组员(tx, [p.id], me.id);
  await 进公海清验证(tx, [p.id], me.id);
  await 进公海关主题(tx, [p.id], me.id, 现在);
  await 项目们撤培育计划(tx, me, [p.id]);
  await 记转让(tx, p, me.id, p.ownerId, null, "pool-release", 理由, 现在);
  if (p.phase !== "订单") await 标导入未沟通放回(tx, [p.id], 现在);
  await 单项目客户跟进公海(tx, p, me.id, 现在, 理由);
  await 进公海关待办(tx, p, p.ownerId, 现在);
  await 进出公海重算(tx, [p.customerId]);
  if (p.phase !== "订单") await tx.$executeRaw(Prisma.sql`UPDATE "Customer" SET "poolReturns" = "poolReturns" + 1 WHERE "id" = ${p.customerId}`);
}

/** ④ 无效结束：线索→线索流失，商机→丢单，订单→按 订单终止记（丢单 / 异常状态）；原因固定。收口 改项目节点（节点、结局、closedAt、节点变更一行、培育计划撤、客户状态重算） */
async function 无效结束在事务里(tx: Prisma.TransactionClient, 开: boolean, me: { id: string }, projectId: string, 订单记: 订单终止记法 | null | undefined, 现在: Date, 异常类别?: string | null): Promise<void> {
  const p = await tx.project.findUnique({ where: { id: projectId } });
  if (!p) throw new 写败(projectId, "项目不在了");
  if (p.result) throw new 写败(projectId, "项目已经有结局");
  const 结局 = p.phase === "线索" ? "线索流失" : p.phase === "订单" ? 订单记 : "丢单";
  if (!结局) throw new 写败(projectId, 订单待确认话("无效结束"));
  // 异常状态同正常入口（project/db.ts 改节点）：项目写 exceptionCategoryId / exceptionReason，留痕带 categoryId
  const 异常 = 结局 === "异常状态";
  if (异常) {
    const 话 = await 异常类别问题(tx, 异常类别);
    if (话) throw new 写败(projectId, 话);
  }
  await 改项目节点(tx, {
    projectId: p.id,
    从: { phase: p.phase, node: p.node, result: p.result },
    到: { phase: p.phase, node: p.node, result: 结局 },
    操作人: me,
    另写: { closedAt: 现在, nextStepAt: null, nextStepText: null, ...(异常 ? { exceptionCategoryId: 异常类别!, exceptionReason: 无效原因 } : {}) },
    留痕: { userId: me.id, at: 现在, reason: 无效原因, ...(异常 ? { categoryId: 异常类别! } : {}) },
    状态重算: { 开, 客户ids: [p.customerId] },
  });
}

/** 继续潜客培育：线索阶段项目回到 线索·潜客培育（收口写节点痕；退出「已分出」） */
async function 回潜客培育在事务里(tx: Prisma.TransactionClient, 开: boolean, me: { id: string }, projectId: string, 现在: Date): Promise<void> {
  const p = await tx.project.findUnique({ where: { id: projectId } });
  if (!p || p.result || p.phase !== "线索") throw new 写败(projectId, "只有没结局的线索阶段项目能回潜客培育");
  await 改项目节点(tx, {
    projectId: p.id,
    从: { phase: p.phase, node: p.node, result: p.result },
    到: { phase: "线索", node: 企业版字典.节点们.线索[0], result: null },
    操作人: me,
    另写: { closedAt: null, nextStepAt: null, nextStepText: null },
    留痕: { userId: me.id, at: 现在, reason: "E-1157 继续潜客培育" },
    状态重算: { 开, 客户ids: [p.customerId] },
  });
}

/**
 * 按计划写，**整批原子**：全部写入在同一个事务里（先每个客户的 ③④①，再 ②），任何一条失败整批撤回、一行不留。
 * 调用方先 校验（零错）+ 拍计划 并把写前快照落盘，再调这里。事务里再拍一次与写前快照核对，不一致（库在变）整批不写。
 * ② 的改项目负责人也在事务里，改了项目一律写转让记录；不发通知（同客户页转让走的 带走并记下在事务里 本来也不发），数在 通知未发 里。
 */
export async function 执行(计划: 计划行[], o: 写选项): Promise<写入结果> {
  const 现在 = o.现在 ?? new Date();
  const 结果: 写入结果 = { 成: 0, 败: [], 改动: null, 只改项目: 0, 通知未发: 0 };
  // 防御：订单阶段默认拒绝（校验已拦，直接调用这里也不放）
  for (const x of 计划) {
    if (x.阶段 !== "订单") continue;
    if (x.去向 === "退回公海" && !o.订单退公海允许) 结果.败.push({ 项目: x.项目, 话: 订单待确认话("退回公海") });
    if (x.去向 === "无效结束" && !o.订单终止记) 结果.败.push({ 项目: x.项目, 话: 订单待确认话("无效结束") });
    if (x.去向 === "无效结束" && o.订单终止记 === "异常状态") { const 话 = await 异常类别问题(prisma, o.异常类别); if (话) 结果.败.push({ 项目: x.项目, 话 }); }
  }
  if (结果.败.length) return 结果;
  const 开 = await 客户状态自动();
  const 先 = 计划.filter((x) => x.去向 !== "分配给指定销售");
  const 转 = 计划.filter((x) => x.去向 === "分配给指定销售");
  const 客户们 = 计划客户们(计划);
  try {
    await prisma.$transaction(async (tx) => {
      // 隔离：先做一次空写拿到写锁（SQLite 同一时刻只有一个写者，别的连接的写到这里就等 / 失败），再核对、再写；
      // 这样「核对写前快照」到「写入」之间没有别人能插进来写。（Prisma 在 SQLite 上只认 Serializable，下面也显式给；deferred BEGIN 先读后写会在升级写锁时被打断，所以先写）
      await tx.$executeRaw(Prisma.sql`UPDATE "Customer" SET "id" = "id" WHERE "id" = ${客户们[0]}`);
      const 现前 = await 拍表(tx, 客户们);
      if (JSON.stringify(现前) !== JSON.stringify(o.前)) throw new Error("事务里重拍的写前快照和落盘的不一致（库在变），整批不写，请重跑");
      await o.核对后?.();
      let 成 = 0, 只改 = 0, 未通知 = 0;
      const 记 = async (x: 计划行, 摘要: string) => {
        成++;
        await tx.auditLog.create({
          data: {
            userId: o.操作人.id, userName: o.操作人.name, action: "update", entity: "Project", entityId: x.项目,
            summary: `[批次 ${o.批次} · 依据 ${o.依据}] ${摘要}`,
            detail: JSON.stringify({ 批次: o.批次, 依据: o.依据, 表: "Project", 对应行: { Project: x.项目, Customer: x.客户 }, 去向: x.去向, 原负责人: x.原负责人, 接手人: x.接手人id }),
          },
        });
      };
      for (const x of 先) {
        if (x.去向 === "退回公海") { await 退公海在事务里(tx, o.操作人, x.项目, "E-1157 退回公海", 现在); await 记(x, x.阶段 === "订单" ? "E-1157 订单阶段项目退回公海" : "E-1157 项目退回公海"); }
        else if (x.去向 === "无效结束") { await 无效结束在事务里(tx, 开, o.操作人, x.项目, o.订单终止记, 现在, o.异常类别); await 记(x, `E-1157 无效结束（原因：${无效原因}）`); }
        else { await 回潜客培育在事务里(tx, 开, o.操作人, x.项目, 现在); await 记(x, "E-1157 继续潜客培育"); }
      }
      // ② 按客户一次转：要改客户的，客户负责人 + 跟着客户转的项目；客户在别的销售名下的，只改项目
      const 按客户 = new Map<string, 计划行[]>();
      for (const x of 转) 按客户.set(x.客户, [...(按客户.get(x.客户) ?? []), x]);
      for (const [客户, 组] of 按客户) {
        const 新 = 组[0].接手人id!;
        const c = await tx.customer.findUnique({ where: { id: 客户 }, select: { salesOwnerId: true } });
        if (!c) throw new 写败(组[0].项目, "客户不在了");
        if (组.some((x) => x.改客户) && c.salesOwnerId !== 新) {
          const 旧 = c.salesOwnerId;
          await tx.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 新 } });
          await 带走并记下在事务里(tx, [{ customerId: 客户, 旧 }], 新, o.操作人.id, "assign", null);
        }
        // 没被带走的（客户本来就在接手人名下 / 客户在别的销售名下 / 项目负责人不是客户负责人）：逐个改项目，留转让记录
        for (const x of 组) {
          const p = await tx.project.findUnique({ where: { id: x.项目 } });
          if (!p) throw new 写败(x.项目, "项目不在了");
          if (p.ownerId !== 新) {
            await tx.project.update({ where: { id: x.项目 }, data: { ...换负责人(新) } });
            await 记转让(tx, p, o.操作人.id, p.ownerId, 新, "transfer", "E-1157 分配给指定销售", 现在);
            未通知++;
          }
          if (!x.改客户) 只改++;
          await 记(x, x.改客户 ? "E-1157 分配给指定销售（客户和项目负责人一并改）" : "E-1157 分配给指定销售（客户在别的销售名下，只改项目负责人）");
        }
      }
      const 后 = await 拍表(tx, 客户们);
      const 动 = 算改动(o.前, 后);
      o.落盘改动?.(动, 后);
      结果.成 = 成; 结果.只改项目 = 只改; 结果.通知未发 = 未通知; 结果.改动 = 动;
    }, { maxWait: 30_000, timeout: 600_000, isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  } catch (e) {
    结果.成 = 0; 结果.改动 = null; 结果.只改项目 = 0; 结果.通知未发 = 0;
    结果.败 = [e instanceof 写败 ? { 项目: e.项目, 话: `${e.message}（整批已撤回，一行没写）` } : { 项目: "整批", 话: `出错，整批已撤回、一行没写：${(e as Error).message}` }];
  }
  return 结果;
}

/**
 * 回滚：按回滚文件（写前快照 + 改动 + 写后快照）一个事务里逐表还原；只动这次写过的行，幂等，AuditLog 保留。
 * 冲突检测：写过之后别人又改了这些行（现在 ≠ 写后），整批拒绝并列出（表:id）——还原会盖掉别人的新改动；`强制回滚` 才跳过（默认不开）。
 * 没有写后快照的旧回滚文件同样拒绝（无法比对），要 `强制回滚`。
 */
export async function 回滚(文件: { 前: 表快照; 改动: 改动 | null; 后?: 表快照 }, o: { 操作人: { id: string; name: string }; 批次: string; 依据: string; 强制回滚?: boolean }): Promise<number> {
  if (!文件.改动) throw new Error("回滚文件里没有改动记录（写入没走完？），不能按它回滚；用整库备份还原");
  const 动 = 文件.改动;
  const 客户们 = [...new Set([...(文件.前.Customer ?? []), ...(文件.后?.Customer ?? [])].map((r) => String(r.id)))];
  return prisma.$transaction(async (tx) => {
    if (客户们.length) await tx.$executeRaw(Prisma.sql`UPDATE "Customer" SET "id" = "id" WHERE "id" = ${客户们[0]}`); // 先拿写锁，比对到还原之间没人插写
    if (!o.强制回滚) {
      if (!文件.后) throw new Error("回滚文件里没有写后快照（旧版文件），无法核对写后有没有被别人改过；确认无人改过再加 --强制回滚");
      const 冲突 = 回滚冲突(await 拍表(tx, 客户们), 文件.后, 动, 文件.前);
      if (冲突.length) throw new Error(`回滚被拒（整批一行没还原）：写入之后这 ${冲突.length} 行又被改过，还原会盖掉新改动：${冲突.slice(0, 50).join("、")}${冲突.length > 50 ? "…" : ""}；确认要盖掉再加 --强制回滚`);
    }
    const n = await 按改动还原(tx, 文件.前, 动);
    await tx.auditLog.create({
      data: { userId: o.操作人.id, userName: o.操作人.name, action: "update", entity: "Project", entityId: o.批次, summary: `[批次 ${o.批次}-rollback · 依据 ${o.依据}] E-1157 按回滚文件还原 ${n} 行${o.强制回滚 ? "（强制，跳过冲突检测）" : ""}`, detail: JSON.stringify({ 批次: `${o.批次}-rollback`, 依据: o.依据, 还原: n, 强制: !!o.强制回滚 }) },
    });
    return n;
  }, { maxWait: 30_000, timeout: 600_000, isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
