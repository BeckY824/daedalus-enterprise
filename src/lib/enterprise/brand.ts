import { 读授权 } from "@/lib/license";
import { 有规矩 } from "@/lib/house-rules";

/**
 * 企业版的产品名（2026-10-27）。私有部署给客户用，界面上显示客户自己定的名字，
 * 不显示我们的产品名。名字只从部署环境变量 CRM_PRODUCT_NAME 来，代码里不写任何客户的名字。
 *
 * 不是企业版、或没设 → null，各处照旧显示自己原来的名字。只在服务端读，客户端组件由服务端当 prop 传。
 */
export function 自定产品名(): string | null {
  return 读企业版名()?.产品名 ?? null;
}

function 读企业版名(): { 产品名: string | null } | null {
  if (!有规矩("部署")) return null;
  const 名 = process.env.CRM_PRODUCT_NAME?.trim();
  return { 产品名: 名 ? 名.slice(0, 40) : null };
}

/**
 * 登录、忘记密码这几扇门用的名字：部署设的产品名，没设用授权里的公司名，都没有就不写名字（不露我们的产品名）。
 * null = 不是企业版。
 */
export function 企业版门口(): { 名: string | null } | null {
  const 版 = 读企业版名();
  if (!版) return null;
  if (版.产品名) return { 名: 版.产品名 };
  const 状 = 读授权();
  return { 名: (状.状态 === "有效" && 状.授权.客户?.trim().slice(0, 40)) || null };
}

/** 浏览器标签标题里的产品名（根布局、404、应用壳的「页名 · 产品名」同一个取法）：企业版同门口那个名字，都没有只写 CRM。null = 不是企业版 */
export function 标题产品名(): string | null {
  const 门口 = 企业版门口();
  return 门口 ? 门口.名 ?? "CRM" : null;
}
