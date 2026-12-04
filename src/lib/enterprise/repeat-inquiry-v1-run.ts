/**
 * 重复咨询 v1 · 确认卡点「是」之后按客户当前状态走分支（E-850；E-853 为准）。
 * 活跃 → 活跃支重复咨询（repeat-inquiry-v1.ts）；沉睡 / 即将回收 → 沉睡支：当场收回公海（系统身份，原因固定）+ 按公海规则自动分配，
 * 原负责人回避、触发人不占优先权、不能点名；收回不成（订单阶段 / 交接中 / 验证中 / 没有线索阶段项目）→ 退回走活跃支，不丢这条咨询。
 * 公海 → 不在这里：照公海现有「查重领取 / 分配」走，本次录入人就是新项目创建人（原项目创建人只留历史、客户创建人不变）。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 重复咨询收回公海 } from "@/app/(app)/customers/pool-actions";
import { 重复咨询收回后分配 } from "@/app/(app)/leads/assign-actions";
import { notify } from "./notify";
import { 分配通知 } from "./notice-sources";
import { 通知里的客户名 } from "./notice-mask";
import { 系统操作人 } from "./scheduled-assign";
import { 重复咨询转令牌 } from "./scheduled-assign-token";
import { 挑要换的项目 } from "./repeat-sleep";
import { 活跃支重复咨询, 客户当前状态, 沉睡收回原因, 沉睡支算名额, type 客户状态 } from "./repeat-inquiry-v1";

export type 走分支结果 = { 状态: 客户状态; 走了: "活跃支" | "沉睡支" | "公海支"; 提示: string };

/** 活跃支要挂的项目：客户名下现负责人手上最近动过的、没进公海没结局的项目 */
async function 挂的项目(customerId: string, ownerId: string): Promise<string | null> {
  const p = await 看全部(() => prisma.project.findFirst({ where: { customerId, ownerId, pooledAt: null, result: null, deletedAt: null }, orderBy: { updatedAt: "desc" }, select: { id: true } }));
  return p?.id ?? null;
}

export async function 走重复咨询分支(我: { id: string; name: string }, customerId: string, 入口: string, 现在: Date = new Date(), 材料: { 渠道?: string | null; 联系人?: string | null; 原文?: string | null } = {}): Promise<走分支结果> {
  const 状态 = await 客户当前状态(customerId, 现在);
  if (状态 === "公海") return { 状态, 走了: "公海支", 提示: "客户已在公海：按公海领取 / 分配走，你这次录入就是新项目的创建人" };
  const c = await 看全部(() => prisma.customer.findUnique({ where: { id: customerId }, select: { id: true, name: true, shortName: true, customerNo: true, salesOwnerId: true } }));
  if (!c) return { 状态, 走了: "活跃支", 提示: "客户已经不在了，刷新看看" };
  const 活跃 = async (): Promise<走分支结果> => {
    const pid = await 挂的项目(c.id, c.salesOwnerId);
    if (!pid) return { 状态, 走了: "活跃支", 提示: "负责人名下没有在推的项目，这次咨询没能推给他；请直接联系负责人" };
    await 活跃支重复咨询({ 我, customerId: c.id, projectId: pid, ownerId: c.salesOwnerId, 现在, ...材料 });
    return { 状态, 走了: "活跃支", 提示: "已把这次咨询推给负责人，并给他一条待办（自己继续跟 / 邀请协同）" };
  };
  if (状态 === "活跃") return 活跃();

  // 沉睡 / 即将回收
  const 项目 = await 挑要换的项目(c.id);
  if (!项目 || 项目.ownerId === 我.id) return 活跃();
  const 原 = c.salesOwnerId;
  const 收 = await 重复咨询收回公海(重复咨询转令牌, c.id, 沉睡收回原因);
  if (!收.ok) return 活跃();
  const 附 = `${沉睡收回原因}（${我.name} 再次录入了同一号码，入口：${入口}）`;
  const 分 = await 重复咨询收回后分配(重复咨询转令牌, 系统操作人, 项目.id, 项目.ownerId, 我.id, 附, await 沉睡支算名额(), [原]);
  const 客户名 = 通知里的客户名(c);
  const 链接 = `/projects/${encodeURIComponent(项目.id)}`;
  if (!分.ok) {
    await notify([原, 我.id], { kind: "撞号", title: `客户已收回公海，暂没分出去：${客户名}`, body: `${沉睡收回原因}；自动分配没有挑到人（${分.error}），客户留在公海等分配`, link: 链接, key: `repeat-v1-pool:${c.id}:${现在.getTime()}` });
    return { 状态, 走了: "沉睡支", 提示: "客户已按规则收回公海，暂时没有能接的人，留在公海等分配" };
  }
  await 分配通知(系统操作人, [{ projectId: 项目.id, toUserId: 分.接手人Id }], true, 附);
  await notify([原], { kind: "撞号", title: `客户已收回公海并自动分配：${客户名}`, body: `${沉睡收回原因}；已按公海规则自动分给 ${分.接手人}`, link: 链接, key: `repeat-v1-old:${c.id}:${分.接手人Id}` });
  await notify([我.id], { kind: "撞号", title: `这位客户已收回公海并自动分配：${客户名}`, body: `${沉睡收回原因}；已自动分给 ${分.接手人}（你没有优先权，也不能指定）`, link: 链接, key: `repeat-v1-trigger:${c.id}:${分.接手人Id}` });
  return { 状态, 走了: "沉睡支", 提示: `客户已按规则收回公海并自动分给 ${分.接手人}` };
}
