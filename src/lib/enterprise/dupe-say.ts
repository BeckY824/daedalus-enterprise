/**
 * 保存 / 单格改号撞上已有客户时那句话（原在 customers/actions.ts，F-060 审后改搬出来，好单测）。
 *   公海里的（含我自己退回、要回避的）：不露负责人、不提挂靠，和撞号结论同一句；
 *   看得到的：说是谁；看不到的：不写客户名，负责人「姓名 · 级别 · 状态」，企业版话末指申请挂靠，并记撞号台账、带回 撞（弹窗摆 AttachEntry）
 */
import { prisma } from "@/lib/prisma";
import { 看得到, type 谁 } from "@/lib/team-scope";
import { 负责人显示名 } from "@/lib/pool";
import { 同事撞号说法 } from "@/lib/dupe-words";
import { 离职负责人找谁, 离职负责人说法 } from "./departed-owner";
import { 全称或显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 露出负责人, 负责人一行, 名撞说法, 撞上客户, type 名撞结论, type 撞号露出, type 撞号键类型 } from "./dupe-ledger";
import { 撞号结论 } from "./contact-dedupe";
import { 有规矩 } from "@/lib/house-rules";
import { 退回公海提示 } from "@/lib/project-core/pool-rules";
import { 公海话按角色 } from "./pool-say";

export type 撞到的 = { id: string; name: string; shortName: string | null; customerNo: number | null; salesOwnerId: string | null; channelOwnerId: string | null; pool: unknown; salesOwner: { name: string } | null };
// 撞到的客户要叫得出来（11-19 全称选填：空着兜简称 / 客户编号），所以带上显名列
export const 撞到的字段 = { ...显名列, salesOwnerId: true, channelOwnerId: true, pool: { select: { customerId: true } }, salesOwner: { select: { name: true } } } as const;

export type 撞号说法结果 = { 话: string; 撞?: 撞号露出 };

/** 依据 =「手机号 138…」或「邮箱 a@b.com」；键 = 台账用的键类型和值（企业版看不到的撞上才记台账、带回 撞） */
export async function 撞号说法详(
  依据: string, dup: 撞到的, 我: 谁 | null, 客户: string, 我id: string, 键?: { 类型: 撞号键类型; 值: string }, 入口?: string,
): Promise<撞号说法结果> {
  const 企 = 有规矩("查重合并");
  // 公海里的（没人在跟）：同 撞号结论 那句，不露负责人、不提挂靠；我退回的另补一句（和 AI 建档、查重面板口径一致）
  if (dup.pool) {
    const 结论 = await 撞号结论(prisma, [dup.id], 我id, 我);
    return { 话: 结论.状态 === "公海待捞" && 结论.原负责人是我 ? `${结论.提示}（${退回公海提示(结论.代退)}）` : await 公海话按角色(结论.提示, { id: 我id }, 键) };
  }
  // 负责人已离职（11-03 C4-5）：不叫人去找他，指他的直属上级
  const 找谁 = await 离职负责人找谁(dup.salesOwnerId);
  // 查重提示里的客户名用 全称或显名（11-19 口径：有全称照旧写全称）
  const 名 = 全称或显名(dup);
  if (看得到(dup, 我)) {
    // 撞上自己名下的号码也带确认卡（写明理由另建，T-1438）；名字键 撞上客户 回 null
    const 自己 = 企 && 键 && dup.salesOwnerId === 我id ? await 撞上客户(我id, 我 ?? null, 键.类型, 键.值, dup.id, "拦截", 入口) : null;
    return { 话: `${依据} 已存在（${名}），请勿重复录入${找谁 ? `；${离职负责人说法(找谁)}` : ""}`, ...(自己 ? { 撞: 自己 } : {}) };
  }
  // 看不到的客户不写客户名（和撞号面板一致）；负责人写成同一套「姓名 · 级别 · 状态」（F-060，P-挂靠-01）
  const 露 = dup.salesOwnerId ? await 露出负责人(dup.salesOwnerId) : null;
  const 谁说 = 露 ? 负责人一行(露) : 负责人显示名(dup.salesOwner?.name ?? "同事");
  // 企业版：记撞号台账、带回 撞，弹窗摆「申请挂靠」（和号码撞上同一个函数）
  const 撞 = 企 && 键 ? await 撞上客户(我id, 我 ?? null, 键.类型, 键.值, dup.id, "拦截", 入口) : null;
  const 带 = 撞 ? { 撞 } : {};
  if (找谁) return { 话: `${依据} 已是同事名下的${客户}（${谁说}），请勿重复录入；${离职负责人说法(找谁)}`, ...带 };
  // 带回了撞（界面摆确认卡）才指向确认卡；没带（无卡场景，E-850 同单）说请找负责人
  return { 话: 同事撞号说法(依据, 谁说, 客户, 企 && !!撞), ...带 };
}

export async function 撞号说法(依据: string, dup: 撞到的, 我: 谁 | null, 客户: string, 我id: string): Promise<string> {
  return (await 撞号说法详(依据, dup, 我, 客户, 我id)).话;
}

/** 撞号那句的话末（「；」后面那半句），从 同事撞号说法 里取，那边改字这里跟着变 */
const 撞号话末 = (有卡: boolean) => 同事撞号说法("", "", "", 有卡).split("；")[1];

/**
 * saveCustomer 撞上已有客户回的那句，给没有确认卡的入口用（T-0758，AI 背调「新建客户并存入」）：
 * 撞同名按无卡说法重说；撞号码只把话末「请在确认卡里选…」换成「请找负责人」。别的话（公海、我名下、负责人已离职）本来就不提确认卡，原样回
 */
export function 无卡撞说法(r: { error: string; 撞号?: 名撞结论 }): string {
  if (!r.撞号 || !("撞" in r.撞号)) return r.error;
  const { 键类型 } = r.撞号.撞;
  if (键类型 === "客户名" || 键类型 === "公司名") return 名撞说法(r.撞号, undefined, false);
  return r.error.replace(撞号话末(true), 撞号话末(false));
}
