"use server";

/**
 * 历史变更弹窗「为什么？」（T-0205）：只读、不写业务数据（AI 讲成了记一条用量日志，T-0765）。
 * 可见范围 = 历史变更弹窗同一道：客户过 看得到的客户，项目过 客户页可看项目（history-data.ts），看不到的不取。
 * 取出来的只有 id 和枚举（不取理由、备注、人名、客户名），按看的人角色裁剪 + 脱敏（why-qa-core.ts）后才交给模型；
 * 模型走仓库已有的中转站客户端，失败 / 超时退回模板句。
 */
import { requireUser } from "@/lib/auth";
import { 企业版 } from "@/lib/enterprise/switch";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 企业版只用项目 } from "@/lib/enterprise/project-only";
import { 读组织 } from "@/lib/enterprise/org";
import { 别线公海只读 } from "@/lib/enterprise/pool-line-view";
import { 三态开着 } from "@/lib/enterprise/tri-state-db";
import { 无负责人占位Id只读 } from "@/lib/no-owner-db";
import { chatTextStream } from "@/lib/llm";
import { 在用量里 } from "@/lib/ai-call-log";
import { recordAiUse } from "@/lib/ai-usage";
import { 讲为什么, 讲的范围of, 裁剪脱敏, type 原始事件, type 问模型 } from "@/lib/enterprise/why-qa-core";
import { 看得到的客户, 客户页可看项目, 状态记不记 } from "./history-data";

const 每链最多 = 300;
const 不在 = { ok: false as const, error: "这位客户不存在或当前账号无权查看，请刷新确认" };

const 走中转站: 问模型 = (系统, 用户) =>
  chatTextStream(
    [{ role: "system", content: 系统 }, { role: "user", content: 用户 }],
    { feature: "explain", timeoutMs: 20_000, maxTokens: 600, temperature: 0.2, thinking: false },
    () => {},
  );

const 项目种 = (k: string): 原始事件["种"] => (k === "transfer" ? "assign" : k === "pool-claim" ? "claim" : k === "pool-release" ? "pool-release" : "node");
const 客户种 = new Set(["assign", "market-assign", "claim", "pool-assign", "deactivate", "pool-release"]);

export async function 问为什么(customerId: string) {
  const me = await requireUser();
  if (!企业版()) return 不在;
  if (typeof customerId !== "string" || !customerId || customerId.length > 256) return 不在;
  const c = await 看得到的客户(customerId);
  if (!c) return 不在;
  // 别线公海客户只给名（P-公海-21）：不取留痕、不调模型
  if (await 别线公海只读(me, customerId)) return 不在;
  const org = await 读组织();
  const 范围 = 讲的范围of(org.成员.get(me.id)?.角色们 ?? []);
  const 可看 = (await 企业版只用项目()) ? (await 客户页可看项目(me, customerId)).flatMap((p) => (p.只给名 ? [] : [p.id])) : [];
  const 状态开 = await 三态开着();
  const [换人, 状态, 节点, 占位] = await 看全部(() => Promise.all([
    prisma.customerOwnerLog.findMany({ where: { customerId }, orderBy: [{ at: "desc" }, { id: "desc" }], take: 每链最多, select: { at: true, userId: true, fromOwnerId: true, toOwnerId: true, kind: true } }),
    状态开 ? prisma.entCustomerStateLog.findMany({ where: { customerId }, orderBy: [{ at: "desc" }, { id: "desc" }], take: 每链最多, select: { at: true, userId: true, toState: true, fromState: true, via: true, reason: true } }) : [],
    分段查(可看, (段) => prisma.projectNodeLog.findMany({ where: { projectId: { in: 段 } }, orderBy: [{ at: "desc" }, { id: "desc" }], take: 每链最多, select: { at: true, projectId: true, userId: true, kind: true, fromOwnerId: true, toOwnerId: true } })),
    无负责人占位Id只读(prisma),
  ]));
  const 事件们: 原始事件[] = [
    ...换人.filter((r) => 客户种.has(r.kind)).map((r): 原始事件 => ({ 链: "customer", at: r.at, 种: r.kind as 原始事件["种"], 操作人: r.userId, 从: r.fromOwnerId, 到: r.toOwnerId })),
    ...状态.filter(状态记不记).map((r): 原始事件 => ({ 链: "customer", at: r.at, 种: "state", 操作人: r.userId, 从: null, 到: null, 状态: r.toState, 方式: r.via })),
    ...节点.map((r): 原始事件 => ({ 链: r.projectId, at: r.at, 种: 项目种(r.kind), 操作人: r.userId, 从: r.fromOwnerId, 到: r.toOwnerId })),
  ];
  const 事件 = 裁剪脱敏(事件们, me.id, 范围, new Set(占位 ? [占位] : []));
  const 讲 = await 在用量里({ 功能: "ai-explain", 谁: me.id }, () => 讲为什么(事件, 范围, 走中转站, undefined, 事件们.length > 0 && 事件.length === 0));
  // 只有模型真讲成了才记；退回模板句（没记录可讲、超时、失败）不记。摘要不带客户名和正文
  if (讲.来源 === "AI") await recordAiUse(me, "why", "AI 历史问为什么", customerId);
  return { ok: true as const, 来源: 讲.来源, 文: 讲.文 };
}
