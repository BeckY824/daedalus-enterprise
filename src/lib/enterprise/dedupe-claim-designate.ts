/**
 * 查重领取在「自动分配」关着时改成「领取并指定分配」（T-0811，E-1412 第 04 条：自动分配付费，关掉后市场手动指定）。
 * 能指定谁不另写一套，和平时指定分配用同一批判断：
 *   - 指定问题 / 可指定的人（assign-eta.ts）：在职的销售 / 销售管理，没暂停、没禁止、没关接收、回收没满
 *   - 市场成员另按分配方向：指定方向候选表（assign-direction-pick.ts，同客户转让框）
 *   - 客户、分配方向的业务线：同线可选人 / 客户跨线问题 / 只留同线（owner-same-line）
 * 再加查重领取原有的两道：原负责人回避（创建人豁免）、放回冷却。不能选自己；市场成员不是销售，过不了 指定问题。
 * 月度名额、持有上限在领取的同一个事务里核（pool-actions.ts 查重领取）
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 带暂停, 成员选项 } from "@/lib/utils";
import { 项目回避人 } from "@/lib/biz-core/pool-owner";
import { 读组织 } from "@/lib/biz-core/org";
import type { 组织 } from "@/lib/project-core/org-core";
import { 挡分配方式, 我能用的分配方式, 分配方式叫法 } from "@/lib/biz-core/dict";
import { 规则开着 } from "@/lib/biz-core/rules";
import { 可指定的人, 指定问题 } from "./assign-eta";
import { 按方向挑, 指定方向候选表, 指定方向暂停灰显表, 指定方向话 } from "./assign-direction-pick";
import { 市场分配限指定 } from "./cust-auto-assign";
import { 暂停可指定的人, 暂停置灰话们除 } from "./leave-manual-assign";
import { 只留同线, 没同线可选话 } from "@/lib/biz-core/owner-same-line-core";
import { 客户跨线问题 } from "@/lib/biz-core/owner-same-line";
import { 同线可选人 } from "./owner-same-line-pick";
import { 客户默认分配方向 } from "./assign-direction-db";
import { 客户冷却中的人们, 项目冷却中的人们 } from "@/lib/biz-core/return-cooldown-db";
import { 拦原负责人 } from "@/lib/project-core/pool-rules";
import { 公海客户的原负责人, 客户创建人, 最近的公海项目, 要回避, 查重领取作废 } from "./dedupe-claim";
import { 自动分配不参与key, 认参与状态, 参与状态of, type 线 } from "@/lib/biz-core/lead-assign";
import type { 选项 } from "./designate-options";

export const 请选接手人话 = "公司没有开通自动分配（付费功能），请选一位销售再领取；没看到选人框就关掉这个框重新打开";
export const 规则没开话 = "规则「线索分配」没开，这次没领，客户还在公海：请找系统管理员，或请销售管理从公海分配";
export const 自动分配刚打开话 = "公司刚打开了自动分配，这次没领，客户还在公海：请关掉这个框重新打开，按系统规则自动分配";
export const 不能领给自己话 = "不能指定给自己：从公海领取只能分给销售";
/** 指定不成那一句（同 挑不到话 的说法）：一律没领、没分、没记 */
export const 没指定成话 = (为什么: string): string => `没有指定出去：${为什么}。这次没领，客户还在公海，沟通也没记；请换一位，或找销售管理处理`;

/** 查重领取用的那种分配方式（自动分配；关着 = 指定分配，T-0811）这个人用不用得了：null = 能用 */
export async function 查重领取方式问题(me: { id: string; role: string }, 指定: boolean): Promise<string | null> {
  if (指定 && !(await 规则开着("线索分配"))) return 规则没开话;
  const i = 指定 ? 0 : 1;
  if ((await 我能用的分配方式(me)).some((x) => x.i === i)) return null;
  return (await 挡分配方式(me, i)) ?? `「${await 分配方式叫法(i)}」已停用，查重领取只能${指定 ? "指定" : "自动"}分配；请找系统管理员`;
}

/** 这位公海客户不能再给谁：原负责人（客户创建人豁免，P-公海-04）、还在放回冷却里的人（E-926）。自动、指定两种领法共用 */
export async function 查重领取回避(cid: string, 新建: boolean) {
  const [原负责人, 创建人, 目标] = [await 公海客户的原负责人(prisma, cid), await 客户创建人(prisma, cid), await 最近的公海项目(prisma, cid)];
  // 客户的原负责人、最近那条公海项目的原负责人都认 poolPrevOwnerId 列（最近一次把它放进公海的人）
  const 回避原 = 拦原负责人()
    ? [原负责人, 目标 ? await 项目回避人(prisma, 目标.id) : null].filter((x): x is string => !!x && 要回避(x, 创建人))
    : [];
  // 冷却：客户、要挂的旧项目各一份名单；创建人豁免只管上面的回避，冷却期内不放行
  const 冷 = [...(await 客户冷却中的人们(cid)), ...(!新建 && 目标 ? await 项目冷却中的人们(目标.id) : [])];
  return { 原负责人, 目标, 回避: [...new Set([...回避原, ...冷])] };
}

export type 指定领框 = { 选项: 选项[]; 说明: string };

/** 领取框的选人下拉：能指定的照列，只差「被暂停」的灰着写原因（同客户转让框）。只给界面用，领的时候 指定领问题 再核 */
export async function 指定领候选(org: 组织, me: { id: string }, cid: string, 新建: boolean): Promise<指定领框> {
  const { 目标, 回避 } = await 查重领取回避(cid, 新建);
  const 向 = (await 客户默认分配方向(org, cid, me.id, 新建 ? null : (目标?.id ?? null))).线;
  const 限方向 = 市场分配限指定(org, me.id);
  const [可, 停, 表, 灰表, 同线] = await Promise.all([
    可指定的人(org), 暂停可指定的人(org), 限方向 ? 指定方向候选表(org) : null, 限方向 ? 指定方向暂停灰显表(org) : null, 同线可选人({ 客户: [cid] }),
  ]);
  const 能给 = (ids: readonly string[]) => 只留同线(ids.map((id) => ({ id })), org, 向).map((x) => x.id)
    .filter((id) => id !== me.id && !回避.includes(id) && (!同线.可选 || 同线.可选.includes(id)));
  const 可的 = 能给(表 ? 可.filter((id) => 按方向挑(表, 向).includes(id)) : 可);
  const 灰的 = 能给(灰表 ? 停.filter((id) => 按方向挑(灰表, 向).includes(id)) : 停).filter((id) => !可的.includes(id));
  // 可指定的人 是同步读规则和参与状态的快名单；本人关了接收这类只有 指定问题 认，逐个过一遍，不让人选了才被拒
  const 过 = (await Promise.all(可的.map(async (id) => ((await 指定问题(org, id)) ? null : id)))).filter((x): x is string => !!x);
  const 人们 = await 分段查([...过, ...灰的], (段) => prisma.user.findMany({ where: { id: { in: 段 }, active: true }, orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true, email: true } }));
  const 话们 = await 暂停置灰话们除(me.id);
  const 选项 = 成员选项(带暂停(人们, Object.fromEntries(灰的.map((id) => [id, 话们[id] ?? "暂停接收"]))));
  return {
    选项: [...选项.filter((o) => !o.disabled), ...选项.filter((o) => o.disabled)],
    说明: 过.length ? (限方向 ? 指定方向话(向) : "只能指定给销售、销售管理") : `${同线.话 ?? (向 ? 没同线可选话(向) : "没有能指定的销售")}，请找销售管理或总管理员从公海分配`,
  };
}

/** 领之前核这个人（服务端，不信页面）：null = 能给 */
export async function 指定领问题(org: 组织, me: { id: string }, 给: string, cid: string, 向: 线 | null, 回避: readonly string[]): Promise<string | null> {
  if (给 === me.id) return 不能领给自己话;
  const 问 = await 指定问题(org, 给);
  if (问) return 没指定成话(问);
  if (市场分配限指定(org, me.id) && !按方向挑(await 指定方向候选表(org), 向).includes(给)) return 没指定成话(指定方向话(向));
  if (!只留同线([{ id: 给 }], org, 向).length) return 没指定成话(`这位客户走${向}，他不是${向}线的`);
  if (回避.includes(给)) return 没指定成话("他是这位客户的原负责人，或退回公海后还在冷却期，按规矩回避");
  const 跨 = await 客户跨线问题(给, [cid], prisma, org);
  return 跨 ? 没指定成话(跨) : null;
}

/** 写入那一刻在同一个事务里再看一眼：上面核完到写入之间他可能刚停用、刚被暂停（事务占着唯一连接，只读 tx）。不行 = 抛作废，整笔回滚 */
export async function 指定的人还能接(tx: Pick<Prisma.TransactionClient, "user" | "setting">, 给: string): Promise<void> {
  if (!(await tx.user.findUnique({ where: { id: 给 }, select: { active: true } }))?.active) throw new 查重领取作废(没指定成话("他刚被停用"));
  const 行 = await tx.setting.findUnique({ where: { key: 自动分配不参与key }, select: { value: true } });
  let 值: unknown = null;
  try { 值 = 行 ? JSON.parse(行.value) : null; } catch { /* 存坏了当人人允许，同 认参与状态 */ }
  const 态 = 参与状态of(认参与状态(值), 给);
  if (态 !== "允许") throw new 查重领取作废(没指定成话(`他刚被设成「${态}」`));
}

/**
 * 事务里没过业务线 / 持有上限：说清是哪一种，不带别人名下的数和上限（同查重领取自动那一支）。
 * 组织重读：他刚停用、刚改线时，领取事务里那道跨线先拦，拿进门时的组织来说会错说成「到上限」
 */
export async function 指定领超了话(给: string, cid: string): Promise<string> {
  const org = await 读组织();
  return 没指定成话((await 指定问题(org, 给)) ?? (await 客户跨线问题(给, [cid], prisma, org)) ?? "他名下已到持有上限");
}
