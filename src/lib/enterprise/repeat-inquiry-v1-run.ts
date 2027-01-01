/**
 * 重复咨询 v1 · 确认卡点「是」之后按客户当前状态走分支（E-850；E-853 为准）。
 * 活跃 → 活跃支重复咨询（repeat-inquiry-v1.ts）；沉睡 / 即将回收 → 沉睡支：当场收回公海（系统身份，原因固定）+ 按公海规则自动分配，
 * 原负责人回避、触发人不占优先权也不被排除（平等参与）、不能点名；收回不成（订单阶段 / 交接中 / 验证中 / 没有线索阶段项目）→ 退回走活跃支，不丢这条咨询。
 * 活跃、沉睡、即将回收，只要客户负责人接不了（暂停 / 停用 / 到持有上限，同出口 C 一处判）→ 不推给他、不收回、不由系统挑人，交他的直属上级手动指定（T-0577，客户 E-1416 第 04 条）。
 * 公海 → 不在这里：照公海现有「查重领取 / 分配」走，本次录入人就是新项目创建人（原项目创建人只留历史、客户创建人不变）。
 */
import { 原文上限 } from "./repeat-material";
import { 北京时刻话 } from "@/lib/biz-core/cn-workday";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 重复咨询收回公海 } from "@/app/(app)/customers/pool-actions";
import { 重复咨询收回后分配 } from "@/app/(app)/leads/assign-actions";
import { notify } from "./notify";
import { recordAudit } from "@/lib/audit";
import { 分配通知, 看得到这些项目 } from "./notice-sources";
import { 通知里的客户名 } from "@/lib/biz-core/notice-mask";
import { 系统操作人 } from "./scheduled-assign";
import { 重复咨询转令牌 } from "./scheduled-assign-token";
import { 挑要换的项目, type 要换的项目 } from "./repeat-sleep";
import { 重复咨询收回拦 } from "./repeat-recall-block";
import { 权限组织, 读组织 } from "@/lib/biz-core/org";
import { 交接中的客户 } from "@/lib/biz-core/handover-db";
import { 出口C没人接收件人, 该交上级的原因, 待指定收件人 } from "./repeat-inquiry";
import { 没人接收尾 } from "./repeat-no-taker";
import { 告诉等确认的接手人 } from "./repeat-handover-notice";
import { 验号码 } from "@/lib/biz-core/contact-format";
import { 撞上的联系人 } from "./dedupe-claim";
import { 名字号打码 } from "@/lib/name-phone"; import { 新数据渠道不行, 认渠道值, 主渠道入口们 } from "./channel-main"; import { 有打码样子 } from "@/lib/name-restore";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 同号标题, 同号节点 } from "@/lib/project-core/same-number-mark";
import { 系统写沟通挂哪个项目, 按最近在跟排, 最近在跟们 } from "@/lib/project-core/follow-needs-project";
import { 活跃支重复咨询, 查重键行, 客户当前状态, 沉睡收回原因, 沉睡支算名额, type 客户状态 } from "./repeat-inquiry-v1";
import { 自动分配没开通话 } from "@/lib/biz-core/auto-assign-on";
import { 来访口 } from "@/packs/channel-visit-steps";

export type 走分支结果 = { 状态: 客户状态; 走了: "活跃支" | "沉睡支" | "公海支" | "手动指定"; 提示: string; 已推: boolean; /** 卡上内容认不出、让他重填的：这条还没收下 */ 没收下?: true; /** 只在 只沉睡 时带：什么都没做，照调用方自己的流程走 */ 没走沉睡?: true; /** 沉睡支办完了、这次的沟通没写成 */ 没写成?: true };

/** 这些人里谁能接：在职、不是「无负责人」占位账号（同 repeat-sleep 挑要换的项目） */
async function 能接的人(ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const 人们 = await 分段查([...new Set(ids)], (段) => prisma.user.findMany({ where: { id: { in: 段 }, active: true, email: { not: 无负责人占位邮箱 } }, select: { id: true } }));
  return new Set(人们.map((u) => u.id));
}

/** 活跃支要挂的项目：客户名下任一在推项目（没进公海、没结局、没删、不在待分配；不只客户负责人本人的），负责人要是在职真人、不是录入人自己（推给别人才有意义）；几个里挑最近在跟的（同 系统写沟通挂哪个项目 的排法） */
async function 挂的项目(customerId: string, 我id: string, 现在: Date): Promise<{ id: string; ownerId: string } | null> {
  const 们 = await 看全部(() => prisma.project.findMany({ where: { customerId, pooledAt: null, awaitAssignAt: null, result: null, deletedAt: null }, orderBy: { updatedAt: "desc" }, select: { id: true, ownerId: true, updatedAt: true }, take: 200 }));
  const 行 = await 能接的人(们.map((p) => p.ownerId).filter(Boolean));
  const 能推 = 们.filter((p) => p.ownerId && p.ownerId !== 我id && 行.has(p.ownerId));
  return (能推.length > 1 ? 按最近在跟排(能推, await 最近在跟们(能推.map((p) => p.id), 现在)) : 能推)[0] ?? null;
}

/** 系统挑的项目回给录入人时能不能写名：他自己看得到才回名字，看不到（或没挂上）回 null */
async function 能露的项目名(我id: string, p: { id: string; name: string } | null | undefined): Promise<string | null> {
  return p && (await 看得到这些项目(我id, [p.id])).has(p.id) ? p.name : null;
}
/** 回给录入人的那一句（活跃支、沉睡支共用；飞书 / 手机 / 导入的回执原样转这句）：挂项目 = 能露的项目名 */
export const 已挂项目话 = (x: { 挂项目: string | null }): string => (x.挂项目 ? `这次咨询已记在在推项目「${x.挂项目}」的沟通里` : "这次咨询已记在在推项目里");

export type 咨询材料 = { 渠道?: string | null; 联系人?: string | null; 原文?: string | null; 号码?: string | null; /** 市场填的沟通方式、发生时间（出口 C 有）：写进正文，不丢 */ 方式?: string | null; 发生时间?: Date | null; /** 撞上的那个键（服务端给）：转手动指定时记在撞号台账上、认号码对应的联系人 */ 撞键?: { 类型: string; 值: string }; /** 出口 C 用：只在真走沉睡支时动；活跃的、负责人接不了的什么都不写、回 没走沉睡（T-1468） */ 只沉睡?: boolean };
/** 服务端规整录入材料：只认字符串，去首尾空白，限长；空 = 不带 */
export function 规整材料(m: unknown): 咨询材料 {
  const o = (m && typeof m === "object" ? m : {}) as Record<string, unknown>;
  const 取 = (k: string, n: number) => (typeof o[k] === "string" && (o[k] as string).trim() ? (o[k] as string).trim().slice(0, n) : null);
  return { 渠道: 取("渠道", 100), 联系人: 取("联系人", 100), 原文: 取("原文", 原文上限) };
}

/** 沉睡支写的沟通首行：出口 C 防重只认这一种（活跃支同标题，不算） */
export const 沉睡记录首行 = "来源：重复咨询（客户已收回公海）";
/** 沟通没写成时记的操作日志（不带原文、号码）：出口 C 重新查重再交时认它走补记 */
export const 沟通没写成记号 = "重复咨询的沟通没写成";
export const 沟通没写成话 = (接手人?: string) => `沟通没写成，请留好内容，找${接手人 ? `${接手人}或销售管理` : "销售管理"}补记`;

/** 出口 C 补记成了：告诉接手人谁补记了、去哪看；不带原文、号码（T-1468） */
export async function 通知补记(我: { id: string; name: string }, customerId: string, 接手人Id: string, 项目Id: string | null, 现在: Date): Promise<void> {
  const c = await 看全部(() => prisma.customer.findUnique({ where: { id: customerId }, select: { id: true, name: true, shortName: true, customerNo: true } }));
  if (!c) return;
  // 接手人已停用：改通知他停用前的直属上级，没有就系统管理员
  const 在职 = (await prisma.user.findUnique({ where: { id: 接手人Id }, select: { active: true } }))?.active;
  const org = 在职 ? null : await 权限组织();
  await notify(org ? 待指定收件人(org, 接手人Id, 我.id).人们 : [接手人Id], { kind: "撞号", title: `重复咨询有补记：${通知里的客户名(c)}`, body: `${我.name} 再次录入了同一号码，这次的内容已补记到跟进记录里，请查看${org ? "（原接手人已停用）" : ""}`, link: 项目Id ? `/projects/${encodeURIComponent(项目Id)}` : `/customers/${c.id}`, key: `repeat-v1-more:${c.id}:${现在.getTime()}` });
}

/** 沉睡支记录里这次填的那一段（到录入人为止）：记沟通和出口 C 防重共用，逐项全同才算同一次提交 */
export const 沉睡材料段 = (材料: 咨询材料, 录入人: string): string =>
  [沉睡记录首行, 材料.渠道 ? `渠道：${名字号打码(材料.渠道)}` : null, 材料.联系人 ? `联系人：${材料.联系人}` : null, 材料.原文 ? `原文：${材料.原文}` : null, 材料.方式 ? `沟通方式：${材料.方式}` : null, 材料.发生时间 ? `发生时间：${北京时刻话(材料.发生时间)}` : null, `录入人：${录入人}`].filter(Boolean).join("\n");

/** 沉睡支把这次材料（渠道、联系人、原文、录入人）记成一条沟通：分出去了写到项目上（归接手人）；没分出去先走系统写入模式找客户名下在推项目（T-0668：收回后一般没有了），0 个才写到客户上（归录入人） */
export async function 记沉睡材料(我: { id: string; name: string }, customerId: string, 项目Id: string | null, 归: string, 入口: string, 材料: 咨询材料, 现在: Date): Promise<{ 挂项目: string | null; 挂了: boolean; followUpId?: string | null; 没写成?: true }> {
  const 内容 = [沉睡材料段(材料, 我.name), 材料.号码 ? 查重键行(材料.号码) : null, `入口：${入口}`, `时间：${北京时刻话(现在)}`].filter(Boolean).join("\n");
  let 挂到: { id: string; name: string } | null = null;
  let 沟通Id: string | null = null;
  try {
    // 写沟通和挂项目同一个事务：挂不上就整条不留
    const 找到 = await 看全部(() => prisma.$transaction(async (tx) => {
      const 找 = 项目Id ? null : await 系统写沟通挂哪个项目(customerId, 现在, tx);
      const 挂 = 项目Id ?? 找?.projectId ?? null;
      const f = await tx.followUp.create({ data: { type: "OTHER", title: `${同号标题}（重复咨询）`, content: 内容, status: "已完成", occurredAt: 现在, customerId, ownerId: 归 }, select: { id: true } });
      if (挂) await tx.followUpProject.create({ data: { followUpId: f.id, projectId: 挂, node: 同号节点 } });
      return { ...找, followUpId: f.id };
    }));
    // 只有系统自己找到项目才回（调用方传了项目的，文案本来就说分给了谁）
    沟通Id = 找到.followUpId;
    if (找到?.projectId) 挂到 = { id: 找到.projectId, name: 找到.name || "未命名项目" };
  } catch (e) {
    console.error("[重复咨询沉睡支] 记材料出错（不挡主流程）", e);
    await recordAudit({ user: 我, action: "update", entity: "Customer", entityId: customerId, summary: 沟通没写成记号, detail: { 项目Id } });
    return { 挂项目: null, 挂了: false, 没写成: true };
  }
  return { 挂项目: await 能露的项目名(我.id, 挂到), 挂了: !!挂到, followUpId: 沟通Id };
}

const 记尾 = (记: { 挂项目: string | null; 挂了: boolean; 没写成?: true }) => 记.没写成 ? `；${沟通没写成话()}` : 记.挂了 ? `；${已挂项目话(记)}` : "";

const 在交接中 = async (customerId: string): Promise<boolean> => (await 看全部(() => 交接中的客户([customerId]))).size > 0;

/** 确认卡点了「是」却没推给任何人（走分支结果 已推 = false）：这次什么都没存，照实告诉录入人为什么、怎么办；他填的留在卡片 / 表单上 */
export async function 没存上话(customerId: string, 提示: string): Promise<string> {
  return (await 在交接中(customerId))
    ? "这次咨询没存上：这位客户正在转让交接中，现在没有能接的负责人。你填的内容还在这里，先别关；等接手人确认后再点一次「是，重复咨询」，着急请找系统管理员"
    : `这次咨询没存上：${提示}。你填的内容还在这里，请重新查重后再试，还不行请找系统管理员`;
}

/** 这次没推给谁（录入人就是负责人、没有能接的人、转上级手动指定）也记渠道来访（T-1629）；记不上只写日志、不挡主流程 */
export async function 只记来访(byUserId: string, customerId: string, 入口: string, 现在: Date, 渠道: string | null | undefined, 交到?: { projectId?: string | null; followUpId?: string; state?: 客户状态 }): Promise<void> {
  if (!渠道) return;
  try {
    const 状态 = 交到?.state ?? await 客户当前状态(customerId, 现在);
    // 交到人手里的（出口 C 建了线索、补记）不算没推出去
    await 看全部(() => prisma.$transaction((tx) => 来访口.记来访(tx, { customerId, 渠道, at: 现在, byUserId, entry: 入口, state: 状态, stuck: !交到 && 状态 !== "活跃" && 状态 !== "公海", projectId: 交到?.projectId, followUpId: 交到?.followUpId })));
  } catch (e) {
    console.error("[重复咨询] 记渠道来访出错（不挡主流程）", (e as { code?: string })?.code ?? "未知错误");
  }
}

/**
 * 客户负责人接不了（活跃、沉睡、即将回收都一样）：不推给他、不收回公海、不由系统挑人，留待补建、通知他的直属上级手动指定（和出口 C 同一处判、同一个收尾）。
 * 回给录入人的话；null = 不走这条（负责人能接、没有负责人 / 占位、录入人就是负责人、客户在转让交接中），照原规则
 */
export async function 接不了转手动指定(我: { id: string; name: string }, customerId: string, 入口: string, 现在: Date, 材料: 咨询材料): Promise<string | null> {
  const c = await 看全部(() => prisma.customer.findUnique({ where: { id: customerId }, select: { id: true, customerNo: true, salesOwnerId: true, salesOwner: { select: { name: true, email: true } } } }));
  const org = await 权限组织();
  if (!org || !c?.salesOwnerId || c.salesOwnerId === 我.id || c.salesOwner?.email === 无负责人占位邮箱) return null;
  // 看全部：录入人看不到这位客户时也要认得出交接中，不然会误交上级
  if (await 在交接中(c.id)) return null;
  const 因 = await 该交上级的原因(org, c.salesOwnerId);
  if (!因) return null;
  const 负责人名 = c.salesOwner?.name ?? "负责人";
  const 内容 = [材料.原文?.trim() || "老客户再次咨询（录入时没有填沟通内容）", 材料.联系人 ? `联系人：${材料.联系人}` : null, `入口：${入口}`].filter(Boolean).join("\n");
  // 渠道在这几个入口是名字或 ID、选填：认得出又能用才记 id，认不出只留名字（补建时来源留空）
  let 渠 = 材料.渠道 ? await 认渠道值(材料.渠道, 我) : null;
  // 只有主渠道的来源交来的是名字：按入口落成渠道，待补建存得上编号（T-1311）
  const 主入口 = 渠 && !渠.id ? (await 主渠道入口们()).find((m) => m.name === 渠!.名) : null;
  if (主入口) 渠 = await 认渠道值(主入口.id, 我);
  const 渠道id = 渠?.id && !(await 新数据渠道不行(渠.id)) ? 渠.id : null;
  const 验 = 材料.撞键 ? 验号码(材料.撞键.类型, 材料.撞键.值) : null;
  const 联系人 = 验?.ok ? await 看全部(() => 撞上的联系人(prisma, c.id, 验)) : null;
  const r = await 没人接收尾(
    org, 我, 验?.ok ? 验 : { 类型: 材料.撞键?.类型 ?? "重复咨询", 值: 材料.撞键?.值 ?? "", 键: "" }, c,
    { ...因, 负责人: c.salesOwnerId, 负责人名 }, { id: 渠道id, 名: 渠?.名 || "没填" },
    { type: "OTHER", method: null, initiator: null, content: 内容, occurredAt: 现在, nextStepAt: null, nextStepText: null },
    联系人 ? { 撞上的联系人: 联系人 } : { 没填: true }, 现在, { 原话: 材料.原文?.trim() ?? "" },
  );
  await 只记来访(我.id, customerId, 入口, 现在, 材料.渠道);
  return r.提示;
}

/**
 * 客户负责人能接时，这次按沉睡支走会不会真的收回公海（只读；出口 C 的预告、缺手机号判线共用，和 按状态走 同一串条件）。回要换的那条项目；null = 不收回
 */
export async function 沉睡会收回(我id: string, customerId: string, 现在: Date = new Date()): Promise<要换的项目 | null> {
  const 状态 = await 客户当前状态(customerId, 现在);
  if (状态 !== "沉睡" && 状态 !== "即将回收") return null;
  const c = await 看全部(() => prisma.customer.findUnique({ where: { id: customerId }, select: { id: true, salesOwnerId: true } }));
  const org = await 权限组织();
  if (!c?.salesOwnerId || c.salesOwnerId === 我id || (org && (await 该交上级的原因(org, c.salesOwnerId)))) return null;
  const 项目 = await 挑要换的项目(c.id);
  if (!项目 || 项目.ownerId === 我id || (await 重复咨询收回拦({ id: c.id, salesOwnerId: c.salesOwnerId }))) return null;
  return 项目;
}

export async function 走重复咨询分支(我: { id: string; name: string }, customerId: string, 入口: string, 现在: Date = new Date(), 材料: 咨询材料 = {}): Promise<走分支结果> {
  const r = await 按状态走(我, customerId, 入口, 现在, 材料);
  // 走完再查：客户还在等接手人确认的，告诉接手人（T-1320）
  if (r.走了 !== "公海支" && !r.没收下 && !r.没走沉睡) await 告诉等确认的接手人(我, customerId, 现在, [材料.渠道, 材料.联系人, 材料.原文, 材料.撞键?.值 ?? 材料.号码]);
  return r;
}

async function 按状态走(我: { id: string; name: string }, customerId: string, 入口: string, 现在: Date = new Date(), 材料: 咨询材料 = {}): Promise<走分支结果> {
  const 状态 = await 客户当前状态(customerId, 现在);
  // 公海里的客户被另一个渠道再带来也记一次来访，归属要看它（T-1629）
  if (状态 === "公海") await 只记来访(我.id, customerId, 入口, 现在, 材料.渠道);
  if (状态 === "公海") return { 状态, 走了: "公海支", 提示: "客户已在公海：按公海领取 / 分配走，你这次录入就是新项目的创建人", 已推: false };
  const c = await 看全部(() => prisma.customer.findUnique({ where: { id: customerId }, select: { id: true, name: true, shortName: true, customerNo: true, salesOwnerId: true } }));
  if (!c) return { 状态, 走了: "活跃支", 提示: "客户已经不在了，刷新看看", 已推: false };
  // 沟通正文、待补建记的都是渠道名，不是 ID
  if (材料.渠道) {
    const 渠 = await 认渠道值(材料.渠道, 我);
    // 打码名认不回唯一一条：什么都不写（T-1200）
    if (!渠.id && 有打码样子(渠.名)) return { 状态, 走了: "活跃支", 提示: "卡上的渠道认不出是哪一个，请重新选渠道", 已推: false, 没收下: true };
    材料 = { ...材料, 渠道: 渠.名 };
  }
  const 活跃 = async (): Promise<走分支结果> => {
    if (材料.只沉睡) return { 状态, 走了: "活跃支", 提示: "", 已推: false, 没走沉睡: true };
    // 挂客户名下任一在推项目、推给那个项目的负责人；找不到项目就把沟通记在客户上（推给客户负责人）。录入人自己就是要推的那位 = 没人可推（不丢：回 已推 false，入口走原路径）
    const p = await 挂的项目(c.id, 我.id, 现在);
    const 收 = p?.ownerId ?? c.salesOwnerId;
    // 客户负责人也要是在职真人；找不到合格的人 = 没人可推，走旧路径（不丢：已推 false）
    if (!p && (!收 || (收 !== 我.id && !(await 能接的人([收])).has(收)))) {
      await 只记来访(我.id, c.id, 入口, 现在, 材料.渠道);
      return { 状态, 走了: "活跃支", 提示: "没有能接这条咨询的在职负责人，按原流程处理", 已推: false };
    }
    const r = await 活跃支重复咨询({ 我, customerId: c.id, projectId: p?.id ?? null, ownerId: 收, 现在, ...材料, 来访: { entry: 入口, state: 状态, stuck: 状态 !== "活跃" } });
    if (!r.触发) await 只记来访(我.id, c.id, 入口, 现在, 材料.渠道);
    if (!r.触发) return { 状态, 走了: "活跃支", 提示: "负责人就是你自己，这次咨询没有要推给的人", 已推: false };
    return { 状态, 走了: "活跃支", 提示: p ? "已把这次咨询推给负责人，并给他一条待办（自己继续跟 / 邀请协同）" : r.重复 ? "这次咨询刚刚已记过，也通知过负责人了，没有重复记" : r.挂项目 ? `${已挂项目话({ 挂项目: await 能露的项目名(我.id, r.挂项目) })}，并通知了负责人` : "负责人在这位客户名下没有在推的项目，已把这次咨询记在客户沟通里并通知负责人", 已推: true };
  };
  // 先判客户负责人能不能接：接不了 = 不管活跃还是沉睡，都不推给他、不收回、不挑人，交直属上级手动指定（T-0577，客户 E-1415、E-1416）
  // 出口 C 自己会收尾（沟通方式、对接人都照留），这里只回「没走沉睡」
  if (材料.只沉睡 && c.salesOwnerId) {
    const org = await 权限组织();
    if (org && (await 该交上级的原因(org, c.salesOwnerId))) return { 状态, 走了: "活跃支", 提示: "", 已推: false, 没走沉睡: true };
  }
  const 转 = await 接不了转手动指定(我, c.id, 入口, 现在, 材料);
  if (转) return { 状态, 走了: "手动指定", 提示: 转, 已推: true };
  if (状态 === "活跃") return 活跃();

  // 沉睡 / 即将回收、负责人能接：先看有没有能分出去的线索阶段项目（没有就不收回，走活跃支）；真正分的项目从收回后进了公海的里挑
  const 项目 = await 挑要换的项目(c.id);
  if (!项目 || 项目.ownerId === 我.id) return 活跃();
  const 原 = c.salesOwnerId;
  const 收前负责人 = new Map((await 看全部(() => prisma.project.findMany({ where: { customerId: c.id, deletedAt: null }, select: { id: true, ownerId: true } }))).map((p) => [p.id, p.ownerId]));
  const 进公海痕 = async () => (await 看全部(() => prisma.customerOwnerLog.findFirst({ where: { customerId: c.id, kind: "pool-release" }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { id: true } })))?.id ?? null;
  const 收前痕 = await 进公海痕();
  const 收 = await 重复咨询收回公海(重复咨询转令牌, c.id, 沉睡收回原因);
  if (!收.ok) {
    // 没收成可能是途中刚换了负责人 / 进了公海（T-0902）：按现在的负责人推，不通知原来那位
    const 现 = await 看全部(() => prisma.customer.findUnique({ where: { id: c.id }, select: { salesOwnerId: true } }));
    if (现) c.salesOwnerId = 现.salesOwnerId;
    return 活跃();
  }
  const 真进的 = (await 分段查(收.项目, (段) => 看全部(() => prisma.project.findMany({ where: { id: { in: 段 }, deletedAt: null, phase: "线索", result: null, awaitAssignAt: null }, select: { id: true, name: true, updatedAt: true } })))).sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  const 要分 = 真进的[0];
  // 渠道来访（T-1629）：收回已经成了，记不上只写日志、不挡主流程（同记材料）
  const 记沉睡并来访 = async (项目Id: string | null, 归: string) => {
    const 记 = await 记沉睡材料(我, c.id, 项目Id, 归, 入口, 材料, 现在);
    try {
      const 后痕 = await 进公海痕();
      await 看全部(() => prisma.$transaction((tx) => 来访口.记来访(tx, { customerId: c.id, projectId: 项目Id, followUpId: 记.followUpId, 渠道: 材料.渠道, at: 现在, byUserId: 我.id, entry: 入口, state: 状态, releaseLogId: 后痕 === 收前痕 ? null : 后痕 })));
    } catch (e) {
      console.error("[重复咨询沉睡支] 记渠道来访出错（不挡主流程）", (e as { code?: string })?.code ?? "未知错误");
    }
    return 记;
  };
  // 没人接就得有人分：通知能分配的人（销售管理、系统管理员，同旧沉睡支挑不到人的收件人；T-1468）。已经另收到通知的不重复发
  const 通知能分配的 = async (已通知: string[], 因: string) => {
    const 能分的 = (await 出口C没人接收件人(await 读组织(), null)).人们.filter((id) => !已通知.includes(id));
    if (能分的.length) await notify(能分的, { kind: "待分配", title: `重复咨询的客户在公海等分配：${通知里的客户名(c)}`, body: `${我.name} 再次录入了同一号码，客户已按规则收回公海；${因}。请到公海指定接手人`, link: 要分 ? `/projects/${encodeURIComponent(要分.id)}` : `/customers/${c.id}`, key: `repeat-v1-pool-assign:${c.id}:${现在.getTime()}` });
  };
  if (!要分) {
    await 通知能分配的([], "没有可自动分配的线索项目");
    const 记 = await 记沉睡并来访(null, 我.id);
    return { 状态, 走了: "沉睡支", 提示: `客户已按规则收回公海，没有可自动分配的线索项目，留在公海等分配${记尾(记)}`, 已推: true, ...(记.没写成 ? { 没写成: true as const } : {}) };
  }
  const 附 = `${沉睡收回原因}（${我.name} 再次录入了同一号码，入口：${入口}）`;
  // 触发人没有优先权、不能点名分配：不单独排除，按公海规则平等参与；只回避原负责人（客户和项目的原负责人）
  const 分 = await 重复咨询收回后分配(重复咨询转令牌, 系统操作人, 要分.id, 收前负责人.get(要分.id) || 项目.ownerId, 附, await 沉睡支算名额(), [原]);
  const 客户名 = 通知里的客户名(c);
  const 链接 = `/projects/${encodeURIComponent(要分.id)}`;
  if (!分.ok) {
    const 记 = await 记沉睡并来访(null, 我.id);
    const 没开通 = 分.error === 自动分配没开通话; // 付费开关关着（T-0577）：不是没人接，说清是没开通
    const 因 = 没开通 ? "公司没有开通自动分配" : 分.判不出线 ? "判不出该分给内贸还是外贸（线索没有定线，原负责人也没有所在事业部）" : `自动分配没有挑到人（${分.error}）`;
    await notify([原, 我.id], { kind: "撞号", title: `客户已收回公海，暂没分出去：${客户名}`, body: `${沉睡收回原因}；${因}，客户留在公海等分配`, link: 链接, key: `repeat-v1-pool:${c.id}:${现在.getTime()}` });
    await 通知能分配的([原, 我.id], 因);
    return { 状态, 走了: "沉睡支", 提示: `客户已按规则收回公海，${没开通 ? "公司没有开通自动分配" : "暂时没有能接的人"}，留在公海等分配${记尾(记)}`, 已推: true, ...(记.没写成 ? { 没写成: true as const } : {}) };
  }
  const 记 = await 记沉睡并来访(要分.id, 分.接手人Id);
  await 分配通知(系统操作人, [{ projectId: 要分.id, toUserId: 分.接手人Id }], true, 附);
  await notify([原], { kind: "撞号", title: `客户已收回公海并自动分配：${客户名}`, body: `${沉睡收回原因}；已按公海规则自动分给 ${分.接手人}`, link: 链接, key: `repeat-v1-old:${c.id}:${分.接手人Id}` });
  await notify([我.id], { kind: "撞号", title: `这位客户已收回公海并自动分配：${客户名}`, body: `${沉睡收回原因}；已自动分给 ${分.接手人}（你没有优先权，也不能指定，和公海里其他人一样平等参与）`, link: 链接, key: `repeat-v1-trigger:${c.id}:${分.接手人Id}` });
  return { 状态, 走了: "沉睡支", 提示: `客户已按规则收回公海并自动分给 ${分.接手人}${记.没写成 ? `；${沟通没写成话(分.接手人)}` : ""}`, 已推: true, ...(记.没写成 ? { 没写成: true as const } : {}) };
}
