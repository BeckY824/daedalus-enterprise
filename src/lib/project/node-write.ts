/**
 * 项目节点 / 结局的写入收口（2C 第 1 批，2026-11-29）：写 Project.phase / node / result 的地方，联动（提成、撤培育计划、作废补位、节点变更留痕、客户状态）
 * 都在这一个函数里按固定顺序做，不再各入口自己抄一份。校验（权限、必填、推进关）不在这里，留在调用方（改节点、按必填推进详）。
 * 守卫：tests/project-node-write-guard.test.ts——别处直接写 node / result / phase 的，除白名单外一律红。
 *
 * 固定顺序（和原来改节点一致）：写项目 → 提成（只在换阶段）→ 撤培育计划（读旧位置）→ 作废补位 → 改回时还原线索验证 → 留痕 → 客户状态重算（可选，最后一步，读到的是写完的新状态）。
 * 只收 tx，不自己开事务。
 */
import type { Prisma } from "@/generated/prisma";
import { 企业版 } from "@/lib/enterprise/switch";
import { 作废补位 } from "@/lib/enterprise/invalid-makeup";
import { 跟着项目重算 } from "@/lib/enterprise/cust-status-auto-db";
import { 节点变了的提成 } from "./commission-db";
import { 导入进订单记号 } from "./commission-import-skip";
import { 改回清取消 } from "./finance-board/cancel-revert";
import { 改回接着发货 } from "./finance-board/cancel-resume";
import { 登记赢单汇率 } from "./order-fx-db";
import { 点评后有进展 } from "@/lib/enterprise/review-progress-notice";
import { 读组织于 } from "@/lib/enterprise/org";
import { 节点序号 } from "./nodes";
import { 企业版字典 } from "./stage-dict";
import { 计步 } from "./step-timing";
import { 改回还原验证 } from "./lead-verify-reopen";
import { 在潜客培育, 离开了潜客培育, 撤培育计划, type 撤用库 } from "./nurture-plan";
import { 进生产备货建发货单 } from "./finance-board/shipment-enter";
import { 进方案敲定问财务 } from "./finance-board/price-ask";
import { 节点财务待办 } from "./finance-board/todo-notice";
import { 丢单撤变更, 丢单撤开票申请 } from "./finance-board/change-lost";
import { 已取消项目 } from "./finance-board/states";
import { 取消叫停发货, 取消前提成, 取消提醒提成 } from "./finance-board/cancel-tell";
import { 丢了 } from "./finance-board/change-guard";
import { 换阶段签约人 } from "./sign-owner";
import { 丢单关活, 丢单带回活 } from "./lost-tasks";

type 落点 = { phase: string; node: string; result: string | null };

/** 另写里不许出现的列：节点和结局只走「到」；负责人 / 公海 / 待分配 / 定时分配相关列由各自入口写（owner-write-guard 只管 ownerId，其余列它不管，所以这里禁掉） */
const 另写禁列 = ["phase", "node", "result", "ownerId", "creatorId", "pooledAt", "assignMode", "awaitAssignAt", "scheduledAssignAt", "scheduledAssignTo", "assignDir", "signOwnerId"] as const;
export type 另写入参 = Omit<Prisma.ProjectUncheckedUpdateInput, (typeof 另写禁列)[number]>;

export type 改项目节点入参 = {
  projectId: string;
  /** 改之前在哪（已按本套名对好） */
  从: 落点;
  到: 落点;
  /** 撤培育计划、留痕的操作人 */
  操作人: { id: string };
  /** 除 phase / node 之外一起写进项目的列（result、异常类别、closedAt、下一步清 / 换……）；由调用方按自己的规矩给 */
  另写: 另写入参;
  /** at：留痕时刻，不给 = 库里默认的现在；合并项目要用自己那一刻的「现在」（和同一笔事务里别的记录同一时刻） */
  留痕: { userId: string; categoryId?: string | null; reason?: string | null; at?: Date };
  /** 给了就在留痕之后重算这几位客户的状态（开 = 客户状态自动开关）；不给 = 调用方自己补 */
  状态重算?: { 开: boolean; 客户ids: Iterable<string | null | undefined> };
  /** F-072：系统批量改数据（项目合并、导入改项目）不是人推进，不提醒点评人 */
  不提醒点评人?: boolean;
  /** T-0219：历史留存划转——历史成交不能拿划转当天的汇率当赢单日汇率，进订单时不登记（财务要用时手录） */
  不登记汇率?: boolean;
  /** 导入批量改进订单：补底价提醒不发负责人本人（「财务管理」开着时，T-0696） */
  补底价不发本人?: boolean;
  /** T-0826：导入批量改项目时传——订单里「异常状态」改回正常不固定实际提成（进名单给财务核） */
  导入不固定?: boolean;
  /** T-1056：导入更新、撤回导入把项目放到「生产备货」不自动建发货单、不请备货，等负责人点「需要发货」 */
  不建发货单?: boolean;
  /** T-1237：人在页面上点出来的改节点才给财务发结清 / 取消消息 */
  点出来的?: boolean;
  /** T-1436：项目合并传——并入项目的计划已经改指给留下的那个，不能再关 */
  不关活?: boolean;
};

/** 返回撤了几条自动培育计划 */
export async function 改项目节点(tx: Prisma.TransactionClient, 入: 改项目节点入参): Promise<number> {
  const { projectId, 从, 到, 另写, 留痕 } = 入;
  // 分段计时（T-0722）：单步 >= 500ms 才记一行，不改顺序、不改结果
  const 步 = <T,>(名: string, 做: () => Promise<T>): Promise<T> => 计步(`改项目节点·${名}`, projectId, 做);
  // 运行时兜底（类型被 as 绕过时）：另写里带了禁列就报错，不悄悄盖掉「到」或绕开负责人写入口
  for (const k of 另写禁列) if (k in 另写) throw new Error(`改项目节点：另写里不许带 ${k}（节点、结局走「到」，负责人走 换负责人）`);
  const 签约人 = await 步("签约负责人", () => 换阶段签约人(tx, projectId, 从, 到)); // T-1487
  // 停在别的异常类别（项目停滞等）再改成取消，算这一次才取消（T-1526）
  const 原已取消 = 从.result === "丢单" || (!!到.result && 从.result === "异常状态" && 已取消项目((await tx.project.findUnique({ where: { id: projectId }, select: { result: true, exceptionCategoryId: true } })) ?? { result: null, exceptionCategoryId: null }));
  await 步("写项目", () => tx.project.update({ where: { id: projectId }, data: { ...另写, ...签约人, phase: 到.phase, node: 到.node, result: 到.result } }));
  // 企业版提成：进订单（赢单）固定实际提成（lib/project/commission-db.ts）
  const 提成前 = 到.result ? await 步("读提成", () => 取消前提成(tx, projectId)) : { 算定于: null, 线下结清于: null };
  await 步("提成", () => 节点变了的提成(tx, projectId, 从, 到, 入.操作人, 入.留痕?.at, { 不发本人: 入.补底价不发本人, 不固定: 入.导入不固定, 这次是导入: 从.phase !== 到.phase ? 留痕.reason === 导入进订单记号 : undefined }));
  // 赢单日汇率（1217A-191）：进订单这一刻登记各外币一行（不连网），事务提交后由 改节点 补取
  if (!入.不登记汇率) await 步("登记赢单汇率", () => 登记赢单汇率(tx, projectId, 从, 到, 入.留痕?.at ?? new Date()));
  // 项目离开潜客培育：判 MQL 不合格时系统自动建、还没完成的培育计划一起撤（E-396）
  // 在潜客培育上终止进程（落线索流失等结局，节点不动）也算：项目不会再培育了（E-396 客户口径）。撤销条 / 撤销不恢复计划
  let 撤了 = 0;
  const 企 = 企业版();
  if (企 && (离开了潜客培育(从.node, 到.node) || (!!到.result && 从.result !== 到.result && 在潜客培育(到.node)))) 撤了 = await 步("撤培育计划", () => 撤培育计划(tx, 入.操作人, projectId));
  // 判无效的线索被恢复（线索流失 → 回到进行中）：判无效时记的待补没用掉的作废（invalid-makeup.ts，11-20），已用掉的不回收
  if (企 && 从.result === "线索流失" && 到.result !== "线索流失") await 步("作废补位", () => 作废补位(tx, projectId));
  // 改回进行中（T-0885）：销售初判判死的，验证结果跟着回到判死之前（lead-verify-reopen.ts）
  if (从.result && !到.result) await 步("还原线索验证", () => 改回还原验证(tx, projectId, 从.node));
  // 离开「异常状态」：财务确认过的平台单取消当场清掉、通知财务；算进确认到账批次的在这里抛错兜底（T-1056）
  if ((从.result === "异常状态" || 从.result === "丢单") && 到.result !== 从.result) await 步("清平台取消", () => 改回清取消(tx, projectId, 留痕.at));
  if (从.result && !到.result) await 步("接着发货", () => 改回接着发货(tx, projectId, 留痕.at));
  await 步("写节点变更", () => tx.projectNodeLog.create({
    data: {
      projectId, userId: 留痕.userId, ...(留痕.at ? { at: 留痕.at } : {}),
      fromPhase: 从.phase, fromNode: 从.node, fromResult: 从.result,
      toPhase: 到.phase, toNode: 到.node, toResult: 到.result,
      ...(留痕.categoryId !== undefined ? { categoryId: 留痕.categoryId } : {}),
      ...(留痕.reason !== undefined ? { reason: 留痕.reason } : {}),
    },
  }));
  // T-1436：丢单 / 线索流失关掉负责人在这个项目上没做完的待办和计划，改回在推带回；两个结局之间换不再动
  if (企 && !入.不关活 && !丢了(从) && 丢了(到)) await 步("丢单关活", () => 丢单关活(tx, projectId, 入.操作人.id, 留痕.at ?? new Date()));
  if (企 && 丢了(从) && !到.result) await 步("丢单带回活", () => 丢单带回活(tx, projectId));
  await 步("财务待办", () => 节点财务待办(tx, projectId, 从, 到, 留痕.userId ?? "", 留痕.at, !!入.点出来的));
  if (到.result) await 步("撤合同变更", () => 丢单撤变更(tx, projectId, 留痕.userId ?? 入.操作人.id, 留痕.at));
  if (到.result) await 步("撤开票申请", () => 丢单撤开票申请(tx, projectId, 留痕.userId ?? 入.操作人.id, 留痕.at));
  if (到.result) await 步("叫停发货", () => 取消叫停发货(tx, projectId, 原已取消, 留痕.at));
  if (到.result || 从.result) await 步("提成取消提醒", () => 取消提醒提成(tx, projectId, 从.result, 提成前, 留痕.at));
  if (!入.不建发货单) await 步("发货建单", () => 进生产备货建发货单(tx, projectId, 从, 到));
  await 步("问参考底价", () => 进方案敲定问财务(tx, projectId, 从, 到, 留痕.userId));
  if (入.状态重算) { const 重算 = 入.状态重算; await 步("重算客户状态", () => 跟着项目重算(tx, 重算.开, 重算.客户ids)); }
  // F-072：节点往前推进才提醒这个项目 30 天内的点评人（总控定，E-1029「推进到下一个节点」）：往回退、只换结局不算；项目合并、导入改项目是系统批量改数据，也不算
  if (!入.不提醒点评人 && (从.phase !== 到.phase || 从.node !== 到.node) && 节点序号(到, 企业版字典) > 节点序号(从, 企业版字典)) await 步("点评后有进展", () => 点评后有进展(tx, { projectId, 谁: 留痕.userId, 事件: { 种: "节点", 到: 到.node }, ...(留痕.at ? { 现在: 留痕.at } : {}) }));
  return 撤了;
}

export type 批量改项目节点入参 = {
  ids: readonly string[];
  /** 只改这个位置上的（读和写之间被人动过的不碰）；结局必须是空 */
  从: { phase: string; node: string };
  /** 同阶段换节点（阶段变了的提成要逐行读，这里不管；要换阶段先改这里） */
  到节点: string;
  操作人: string;
  reason: string;
};

/**
 * 批量版（市场分配进线索验证）：同阶段、没结局的一批项目换节点，各记一行节点变更，离开潜客培育的撤培育计划。
 * 和单个版同一个顺序：写项目 → 留痕 → 撤培育计划。不重算客户状态、不碰提成（同阶段）——和迁移前一样。没有返回值；留痕按传进来的 ids（调用方已读出来的这一批）全记，即使读写之间有的被别人推走、updateMany 实际改到的更少。
 */
export async function 批量改项目节点(tx: Pick<Prisma.TransactionClient, "project" | "projectNodeLog"> & 撤用库, 入: 批量改项目节点入参): Promise<void> {
  const { ids, 从, 到节点, 操作人, reason } = 入;
  if (!ids.length) return;
  // 运行时兜底：只许同阶段换到一个非空节点、起点没有结局；类型之外的入参（as 绕过）也不放行
  if (!到节点 || typeof 到节点 !== "string") throw new Error("批量改项目节点：到节点不能为空");
  if ("到" in 入 || "另写" in 入) throw new Error("批量改项目节点：不收「到」「另写」，只换同阶段节点");
  // 条件再带一遍：读和写之间被人动过的不碰
  await tx.project.updateMany({ where: { id: { in: [...ids] }, phase: 从.phase, node: 从.node, result: null }, data: { node: 到节点 } });
  await tx.projectNodeLog.createMany({
    data: ids.map((projectId) => ({
      projectId, userId: 操作人, kind: "node", reason,
      fromPhase: 从.phase, fromNode: 从.node, fromResult: null, toPhase: 从.phase, toNode: 到节点, toResult: null,
    })),
  });
  // 离开潜客培育：判 MQL 不合格自动建的培育计划一起撤（E-396）
  if (企业版() && 离开了潜客培育(从.node, 到节点)) for (const projectId of ids) await 撤培育计划(tx, { id: 操作人 }, projectId);
  // F-072：同上，节点往前推进才提醒各项目的点评人。调用方传的是整个事务（这里的类型只收窄到用到的几张表），没有教练主题表的桩跳过
  if (节点序号({ phase: 从.phase, node: 到节点 }, 企业版字典) > 节点序号(从, 企业版字典) && "entCoachTopic" in tx) {
    const full = tx as unknown as Prisma.TransactionClient;
    const org = await 读组织于(full).catch(() => undefined); // 循环外读一次，各项目共用（读不到就让每个项目自己读，不挡节点推进）
    for (const projectId of ids) await 点评后有进展(full, { projectId, 谁: 操作人, 事件: { 种: "节点", 到: 到节点 }, org });
  }
}
