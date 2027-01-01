/**
 * 新建时的跨线判定（1212A-70，E-1246-回）：
 * 1. 新建给别人：负责人只能是同线的人（按表单选的业务线；「暂不分配」/ 没选 = 不拦）。
 * 2. 创建人自己受线管（销售、销售管理、市场管理、渠道运营、项目组员、条线总管理，名单在 owner-same-line-core.ts 按线管新建的角色，一处）：不能新建别线的客户 / 项目，
 *    自己负责自己建的也一样；存量跨线客户名下，负责人本人照常建同线项目（例外.客户线）。
 *    市场管理、渠道运营（可跨线分出）例外：这次新建会分出去（自动分配、指定给别人）就放行，会留在自己名下的拒（E-1535）。
 */
import { 权限组织 } from "@/lib/biz-core/org";
import { 同线话, 接手人对线, 受线管的线, 新建别线话, 可跨线分出, 留自己名下话, 定时线不符话, type 线名 } from "@/lib/biz-core/owner-same-line-core";
import { 算市场转客户 } from "./market-transfer";
import { 是业务线 } from "@/lib/biz-core/assign-line";
import { 自动分配能用 } from "@/lib/biz-core/auto-assign-on";

export async function 新建跨线问题(我: string, 负责人: string, 表单线: string | null | undefined): Promise<string | null> {
  const org = await 权限组织();
  if (!org || (表单线 !== "内贸" && 表单线 !== "外贸")) return null;
  if (负责人 === 我) return null;
  return 同线话(表单线, 接手人对线(org, 负责人, 表单线), "客户");
}

/**
 * 创建人自己别线：放行 = null。例外.客户线 = 在这位已有客户名下新建项目、且客户归我时，客户自己的线（项目线和它一样就放行：存量跨线的客户照常建项目）
 * 分出去 = 这次新建会不会分出去（会分出去()），只对市场成员有用；市场成员不吃 例外.客户线：待分配的别线客户还占在他名下，不能借它把别线项目留给自己
 */
export async function 新建别线问题(我: string, 对象线: string | null | undefined, 对象: "客户" | "项目", 例外?: { 客户线?: string | null; 分出去?: boolean }): Promise<string | null> {
  const org = await 权限组织();
  if (!org) return null;
  if (可跨线分出(org, 我)) return !例外?.分出去 && 新建别线话(受线管的线(org, 我), 对象线, 对象) ? 留自己名下话(对象线 as 线名, !自动分配能用()) : null;
  if (例外?.客户线 && 例外.客户线 === 对象线) return null;
  return 新建别线话(受线管的线(org, 我), 对象线, 对象);
}

/**
 * 选了「指定时间」的建前判（T-0784）：到点才分，分不出去时客户 / 项目早就建好了，所以把到点那两道线的判定提前到建之前，一行不写就拒。
 * 1. 客户、项目都标了内贸 / 外贸又相反 = 到点「标签冲突」（项目目标线），指定、自动都分不出去；
 * 2. 客户在市场手里、到点要随项目一起转给接手人（X-18）：客户标的线也得和接手人同线（项目选「暂不分配」时第 1 条看不出来）。
 * 客户没标线 / 暂不分配：到点按项目线判，接手人和项目线由 新建跨线问题 管，这里不拦。
 */
export async function 定时建前问题(定时: { 接手人: string | null } | null, 客户: { salesOwnerId: string; bizLine: string | null | undefined; pool: { customerId: string } | null } | null, 项目线: string | null | undefined): Promise<string | null> {
  const org = 定时 ? await 权限组织() : null;
  if (!定时 || !org || !客户 || !是业务线(客户.bizLine)) return null;
  if (是业务线(项目线) && 项目线 !== 客户.bizLine) return 定时线不符话(客户.bizLine, 项目线);
  return 定时.接手人 && 算市场转客户(org, 客户, 定时.接手人) ? 同线话(客户.bizLine, 接手人对线(org, 定时.接手人, 客户.bizLine), "客户") : null;
}

/** 导入按表里的负责人判：导入的人是系统管理员，要看的是这一行落在谁名下。负责人不在组织里（占位账号）= 不拦 */
export async function 导入新建别线问题(负责人: string | null | undefined, 对象线: string | null | undefined, 对象: "客户" | "项目"): Promise<string | null> {
  const org = await 权限组织();
  if (!org || !负责人) return null;
  const 线 = 受线管的线(org, 负责人);
  if (!线 || 对象线 === 线 || (对象线 !== "内贸" && 对象线 !== "外贸")) return null;
  return `这位负责人是${线}线，不能新建${对象线}${对象}：请让${对象线}的同事建好后，邀请他加入项目组`;
}

/** 我能不能录另一条线、只要分出去（前端按分配方式决定置不置灰） */
export async function 我可跨线分出(我: string): Promise<boolean> {
  const org = await 权限组织();
  return !!org && 可跨线分出(org, 我);
}

/** 前端下拉要置灰哪条线：受线管的人 = 他自己的线以外那条；不受管 = null */
export async function 我被限在的线(我: string): Promise<"内贸" | "外贸" | null> {
  const org = await 权限组织();
  return org ? 受线管的线(org, 我) : null;
}
