/**
 * 新建时的跨线判定（1212A-70，E-1246-回）：
 * 1. 新建给别人：负责人只能是同线的人（按表单选的业务线；「暂不分配」/ 没选 = 不拦）。
 * 2. 创建人自己受线管（销售、销售管理、市场管理、渠道运营、项目组员、条线总管理，名单在 owner-same-line-core.ts 按线管新建的角色，一处）：不能新建别线的客户 / 项目，
 *    自己负责自己建的也一样；存量跨线客户名下，负责人本人照常建同线项目（例外.客户线）。
 */
import { 权限组织 } from "./org";
import { 同线话, 接手人的线, 受线管的线, 新建别线话 } from "./owner-same-line-core";

export async function 新建跨线问题(我: string, 负责人: string, 表单线: string | null | undefined): Promise<string | null> {
  const org = await 权限组织();
  if (!org || (表单线 !== "内贸" && 表单线 !== "外贸")) return null;
  if (负责人 === 我) return null;
  return 同线话(表单线, 接手人的线(org, 负责人), "客户");
}

/**
 * 创建人自己别线：放行 = null。例外.客户线 = 在这位已有客户名下新建项目、且客户归我时，客户自己的线（项目线和它一样就放行：存量跨线的客户照常建项目）
 */
export async function 新建别线问题(我: string, 对象线: string | null | undefined, 对象: "客户" | "项目", 例外?: { 客户线?: string | null }): Promise<string | null> {
  const org = await 权限组织();
  if (!org) return null;
  if (例外?.客户线 && 例外.客户线 === 对象线) return null;
  return 新建别线话(受线管的线(org, 我), 对象线, 对象);
}

/** 导入按表里的负责人判：导入的人是系统管理员，要看的是这一行落在谁名下。负责人不在组织里（占位账号）= 不拦 */
export async function 导入新建别线问题(负责人: string | null | undefined, 对象线: string | null | undefined, 对象: "客户" | "项目"): Promise<string | null> {
  const org = await 权限组织();
  if (!org || !负责人) return null;
  const 线 = 受线管的线(org, 负责人);
  if (!线 || 对象线 === 线 || (对象线 !== "内贸" && 对象线 !== "外贸")) return null;
  return `这位负责人是${线}线，不能新建${对象线}${对象}：请让${对象线}的同事建好后，邀请他加入项目组`;
}

/** 前端下拉要置灰哪条线：受线管的人 = 他自己的线以外那条；不受管 = null */
export async function 我被限在的线(我: string): Promise<"内贸" | "外贸" | null> {
  const org = await 权限组织();
  return org ? 受线管的线(org, 我) : null;
}
