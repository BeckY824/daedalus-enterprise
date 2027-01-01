/**
 * 线索在潜客培育 / 线索验证里「终止进程」（以及任何人工把结局改成线索流失）= 判无效（F-079 / E-1290，Even 12-14）：必选无效原因，不查节点必填、有效沟通。
 * 销售建的初判即终判，当场结束（留判定记录、不送审）；其余写 EntLeadVerify pending（无效交给：市场复核，规则关了或没有市场管理 = 总管理终判），复核也判无效才结束。
 * 服务端判（projects/actions.ts 的 终止项目进程、改项目节点 先问这里），界面只是跟着改话。
 *
 * 照旧直接结束、不进这里的：系统代推 / 到期落定、市场判定判不合格选终止（lib 终止进程 的 市场判定终止）、负责人还是市场成员（市场自己名下没分出去的）、
 * 待分配占位（占位人自己点会被拦「待分配不能动」，管理员 / 能分配的人点才直接结束）、项目合并、复核 / 终判判死、数据脚本（都不走 actions 这两个入口）；销售 / 系统 / 导入 / 总管理建的项目 = 照旧。线索推进及以后照旧（不在潜客培育 / 线索验证）。
 */
import { 读市场成员们 } from "@/lib/biz-core/market-members-db";
import { 在潜客培育, 在验证, 读当前, 可判无效, 能拍板, 创建人是销售, 销售初判, type 谁, type 结果 } from "@/lib/project/lead-verify"; import { 无效交给 } from "@/lib/biz-core/lead-verify-route";
import { 读组织 } from "@/lib/biz-core/org";
import { 收手写 } from "@/lib/enterprise/reason-write";

export type 终止附 = { 无效原因?: string | null; 备注?: string | null; 凭证?: string | null };
export type 送复核结果 = 结果 & { 送复核?: "市场复核" | "总管理终判"; 已结束?: true };

/** 不适用返回 null（调用方走原来的终止 / 改节点）；适用 = 已按判无效送复核（成功带 送复核 = 送给谁；失败把话原样回） */
export async function 改送市场复核(me: 谁, projectId: unknown, 附: 终止附 | null | undefined, 到结局: string | null | undefined): Promise<送复核结果 | null> {
  if (到结局 !== "线索流失") return null;
  const { p, v, org, 待, 交给 } = await 读当前(projectId);
  if (!p || p.result || p.pooledAt) return null;
  if (!(在验证(p) || 在潜客培育(p))) return null;
  // 已经在等复核 / 等销售处理的：照旧由 改节点 的「等复核拦」说话
  if (待 || v?.pending) return null;
  if (!可判无效(org, p)) return null;
  // 现在没权限终止 / 初判的人：照旧由原来的路说话（权限不变，谁现在能终止谁才能点）
  if (!能拍板(me, "销售初判", p, org)) return null;
  // 没点选无效原因、只给了一句话的（首页 AI 卡）：当「其他：这句话」，字典里「其他」停用了会被 核无效原因 拦下说明
  const 备注 = typeof 附?.备注 === "string" ? 附.备注.trim() : "";
  const 原因 = (typeof 附?.无效原因 === "string" && 附.无效原因.trim()) || (备注 ? (收手写() ? 备注 : `其他：${备注}`) : ""); // 手写开着不垫「其他：」，那两个字会被算进字数
  const r = await 销售初判(me, p.id, "无效", { invalidReason: 原因, 凭证: 附?.凭证, verifyNote: 附?.无效原因 ? 附.备注 : undefined });
  // 销售建的初判即终判：当场结束，不送审（不带 送复核）
  const 终 = 创建人是销售(org, p.creatorId, await 读市场成员们(org));
  return r.ok ? (终 ? { ...r, 已结束: true as const } : { ...r, 送复核: 交给 }) : r;
}

export type 判无效预告 = "当场结束" | "送市场复核" | "送管理员最终确认" | "已在等复核" | "照旧";

/**
 * 首页 AI 卡出卡时的预告（F-079 尾巴）：和 改送市场复核 同一套判法（可判无效 + 创建人是销售 + 无效交给），不在前端另判。
 * 照旧 = 这一条不走判无效（市场成员负责、待分配、仅记录用；有权限的人点确认直接结束，待分配占位人本人点会被拒）；已在等复核 = 卡上写「已在等复核」，不写「会送」；确认时仍以服务端那一刻的状态为准
 */
export async function 算判无效预告(p: { id?: string; ownerId: string; creatorId: string; awaitAssignAt: Date | null; source?: string | null; phase?: string; node?: string }): Promise<判无效预告> {
  const org = await 读组织();
  if (!可判无效(org, p)) return "照旧";
  // 已经在等复核 / 等销售处理：不会再送，写「已在等复核」（确认时 改节点 的等复核拦会说话）
  if (p.id) { const { v, 待 } = await 读当前(p.id); if (待 || v?.pending) return "已在等复核"; }
  if (创建人是销售(org, p.creatorId, await 读市场成员们(org))) return "当场结束";
  return (await 无效交给(org)) === "总管理终判" ? "送管理员最终确认" : "送市场复核";
}
