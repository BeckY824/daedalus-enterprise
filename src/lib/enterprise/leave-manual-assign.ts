/**
 * 离职交接「找不到接手人」时系统管理员人工指定（T-0384，Even E-1137 第三节 / E-1312 第三条，从 12-27 提前）。
 *
 * 「找不到」怎么判（此前代码里没有这一问，只有下拉候选为空）：
 *   候选 = 在职、能当负责人（有业务角色、不是只读、没设只看某人）、不是离职者本人的人，再去掉
 *     - 被管理员暂停的（手拨「暂停」、回收次数已满）
 *     - 本人关了接收的（管理员交接不看休息日）
 *   一位都不剩 = 找不到。这时才开人工指定；还剩一位以上 = 这条路不存在（服务端重判，不靠界面）。
 * 人工指定能选的人：上面被「管理员暂停」挡住的在职成员。放行不了的：停用的、不是能接的角色、本人关了接收的。
 * 放行只放「暂停」这一道；公海回避冷却（P-公海-04，90 天）、已分出只能销售、跨线、持有上限（确认那一刻核）一道都不绕。
 * 接手人仍要点确认才生效（确认时对这种人工指定的单，暂停那一道不再拦，否则被暂停的人永远确认不了）。
 * 「现在」一律注入（默认走接收时钟），不写日期。
 */
import { 权限组织 } from "@/lib/biz-core/org";
import { 能改后台设置 } from "@/lib/biz-core/permissions";
import type { 谁 } from "@/lib/biz-core/permissions";
import { 管理员暂停们, 管理员暂停种of } from "./receive-pause";
import { 本人不接收原因, 读本人接收表, 认一人 } from "./receive-self";
import { 接收现在 } from "./receive-clock";
import { 负责人候选 } from "@/lib/biz-core/owner-candidates";
import type { 管理员暂停种 } from "./receive-pause";
import type { 组织 } from "@/lib/project-core/org-core";
import { 接手问题 } from "@/lib/biz-core/lead-assign";
import { prisma } from "@/lib/prisma";
import { 异议待手工退回 } from "@/lib/biz-core/objection-core";
import { 系统管理员们 } from "@/lib/biz-core/tri-state-people";
import { 分段查 } from "@/lib/sql-chunk";

export const 人工指定前缀 = "人工指定：";
export const 原因上限 = 200;
/** 交接记录 reason 列里存的整句；确认、通知、备注都从这里认 */
export const 记人工原因 = (原因: string) => `${人工指定前缀}${原因.trim()}`;
export const 是人工指定 = (reason: string | null | undefined): boolean => typeof reason === "string" && reason.startsWith(人工指定前缀);
export const 人工原因of = (reason: string | null | undefined): string => (是人工指定(reason) ? reason!.slice(人工指定前缀.length) : "");

export const 暂停种话 = (种: 管理员暂停种): string => (种 === "回收满" ? "本月回收次数已满，暂停接收" : "已设为「暂停」，暂不接收");

export type 接手状况 = {
  /** 全公司还有没有别的能接手的人（有 = 不开人工指定） */
  找得到: boolean;
  /** 人工指定能选的人：在职、能当负责人、被管理员暂停挡着、本人没关接收；话 = 为什么被挡 */
  可人工选: { id: string; name: string; 话: string }[];
};

export async function 接手状况of(fromId: string, 现在: Date = 接收现在()): Promise<接手状况> {
  const org = await 权限组织();
  if (!org) return { 找得到: true, 可人工选: [] };
  const 停 = await 管理员暂停们(现在);
  let 找得到 = false;
  const 可人工选: 接手状况["可人工选"] = [];
  for (const u of await 负责人候选()) {
    if (u.id === fromId) continue;
    const 关了 = (await 本人不接收原因(u.id, 现在, "管理员交接")) !== null;
    if (关了) continue;
    const 种 = 停.get(u.id);
    if (种) 可人工选.push({ id: u.id, name: u.name, 话: 暂停种话(种) });
    else 找得到 = true;
  }
  return { 找得到, 可人工选 };
}

/** 人工指定的服务端闸（不含冷却 / 线 / 只能销售，那些由 交接挡 接着判）：null = 过；"FORBIDDEN" = 不是系统管理员 */
export async function 人工指定闸(me: 谁, fromId: string, toId: string, 原因: unknown, 现在: Date = 接收现在()): Promise<string | null> {
  const org = await 权限组织();
  if (!org || !能改后台设置(me, org)) return "FORBIDDEN";
  const 因 = typeof 原因 === "string" ? 原因.trim() : "";
  if (!因) return "请写明人工指定的原因（必填）";
  if (因.length > 原因上限) return `原因最多 ${原因上限} 个字`;
  if (typeof toId !== "string" || !toId || toId === fromId) return "先选接手人";
  const 状 = await 接手状况of(fromId, 现在);
  if (状.找得到) return "现在还有能接手的人，请直接在下拉里选；人工指定只在全公司找不到别人时才能用";
  if (!状.可人工选.some((u) => u.id === toId)) return "这位不能人工指定：只能选在职、有业务角色、被暂停接收的成员（停用的、没有业务角色或只读的、「接收新线索」关着的都不行）";
  // 防御：此刻确实被管理员暂停（上面已判过，这里再认一次种，给后续留痕）
  return (await 管理员暂停种of(toId, 现在)) ? null : "这位现在没有被暂停，请直接在下拉里选";
}

/** 下拉置灰用：此刻被管理员暂停的、本人关了接收的 → 灰字原因（服务端这两样不管谁办、哪种办法都拦，T-1561）；请假、休息日只拦一部分办法，不灰。不是企业版 = 空 */
export async function 暂停置灰话们(现在: Date = 接收现在()): Promise<Record<string, string>> {
  if (!(await 权限组织())) return {};
  const 出: Record<string, string> = {};
  for (const [id, 设] of Object.entries(await 读本人接收表())) if (!认一人(设).接收) 出[id] = "「接收新线索」关着";
  for (const [id, 种] of await 管理员暂停们(现在)) 出[id] = 暂停种话(种);
  return 出;
}

/** 同上，但把「自己」和指定的几位（比如现任负责人）去掉：指定给自己不查暂停、改的人本来就在格子里，不能把他们也灰掉 */
export async function 暂停置灰话们除(...不灰: (string | null | undefined)[]): Promise<Record<string, string>> {
  const 话 = { ...(await 暂停置灰话们()) };
  for (const id of 不灰) if (id) delete 话[id];
  return 话;
}

/**
 * 指定下拉里能「灰着露出」的暂停的人：除了被管理员暂停这一条，其余都合格（在职、销售 / 销售管理）的人。
 * 下拉只许灰显这些——不是销售 / 销售管理的角色、停用的本来就不能被指定，不能因为带着灰字就露出来（T-0384 审后改）。方向 / 线由调用方再按 方向可指定 过滤
 */
export async function 暂停可指定的人(org: 组织, 现在: Date = 接收现在()): Promise<string[]> {
  return [...(await 管理员暂停们(现在)).keys()].filter((id) => org.成员.has(id) && 接手问题(org, id, null) === null);
}

/** 只留候选名单里有的暂停人员话（客户列表 / 详情只发这些给浏览器，不把全公司的暂停名单都发出去，T-0384 审后改） */
export function 只留候选的暂停话(话们: Record<string, string>, 候选: readonly { id: string }[]): Record<string, string> {
  const 有 = new Set(候选.map((u) => u.id));
  return Object.fromEntries(Object.entries(话们).filter(([id]) => 有.has(id)));
}

/**
 * 系统管理员「手工退回给异议人」时下拉要放开的人（1215A-06c 服务端本来放行，界面不能再把他灰掉）：
 * 返回 对象 id（客户 id / 项目 id）→ 这个对象「待手工退回」的异议人们，只收**手拨暂停**的（回收满照灰：服务端回收暂停那道仍拦）。
 * 操作人不是系统管理员、异议已结（不是待手工退回）= 不收。不碰库写。
 */
export async function 手工退回放行们(操作人id: string, 对象: { customerIds?: readonly string[]; projectIds?: readonly string[] }, 现在: Date = 接收现在()): Promise<Record<string, string[]>> {
  const org = await 权限组织();
  if (!org || !操作人id || !系统管理员们(org).includes(操作人id)) return {};
  const 客户们 = [...new Set(对象.customerIds ?? [])];
  const 项目们 = [...new Set(对象.projectIds ?? [])];
  if (!客户们.length && !项目们.length) return {};
  const 手拨 = new Set([...(await 管理员暂停们(现在))].filter(([, 种]) => 种 === "暂停").map(([id]) => id));
  if (!手拨.size) return {};
  const 出: Record<string, string[]> = {};
  const 记 = (对象id: string | null, 人: string) => { if (对象id && 手拨.has(人)) (出[对象id] ??= []).push(人); };
  if (客户们.length) for (const r of await 分段查(客户们, (段) => prisma.entTransferObjection.findMany({ where: { status: 异议待手工退回, kind: "客户", customerId: { in: 段 } }, select: { customerId: true, objectorUserId: true } }))) 记(r.customerId, r.objectorUserId);
  if (项目们.length) for (const r of await 分段查(项目们, (段) => prisma.entTransferObjection.findMany({ where: { status: 异议待手工退回, kind: "项目", projectId: { in: 段 } }, select: { projectId: true, objectorUserId: true } }))) 记(r.projectId, r.objectorUserId);
  return 出;
}
