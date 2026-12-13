/**
 * 财务「开票」列表（E-593 一）：财务和系统管理员能打开全部订单（项目），只看和开票有关的几样——客户、订单号、可开票金额（E-628：合同金额 − 居间费 − 其他费用，明细悬停看）、开票状态——能勾、能取消，
 * 其他一律不给看不给改（沟通、提成、联系人、负责人都不出现）。
 *
 *   - 谁能进：能进开票名单（permissions.ts：系统管理员或 permissions.ts 开票列表财务 里写死的两位财务账号（E-618）；销售教练、只看某人的不行；只读管理员只有名单里的才行）。不新增角色
 *   - 范围：全部已成交的订单（含已结束，不含公海里的、没成交的，见 已成交条件），不受可见范围限制（看全部）；但**只在这个列表里**放开——客户 / 项目 / 订单详情、沟通、提成、搜索、首页 AI 照旧按原范围
 *   - 服务端只 select 四样 + id（行键、勾的时候回传）；不整行取出来再在界面藏。多出来的「取消不给」只是一句提示话，由服务端按身份和 30 天算好
 *   - 勾 / 取消：走 勾已开票（lib/project/invoiced.ts，全部订单=true 越过读范围），身份、30 天、操作日志（谁、何时、哪张订单、勾 / 取消）都在那里
 *   - 订单号：库里项目没有单独的订单号列，用项目名；列头写「项目 / 订单」（Even E-599 三.1）
 */
import { prisma } from "@/lib/prisma";
import { 企业版 } from "@/lib/enterprise/switch";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能进开票名单, 取消已开票不给, 能标已开票, type 谁 } from "@/lib/enterprise/permissions";
import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";
import { 创建时间段 } from "@/lib/custom-date-range";
import { 看全部 } from "@/lib/team-scope";
import { 客户名或整号, 公海名字例外 } from "@/lib/search-keyword";
import { 并入id们, 排除id们 } from "@/lib/pool-name-exception";
import { 已开票撤回天数 } from "./invoiced-words";
import { 可开票币种, 可开票金额 } from "./invoice-amount";
import { 结算开着 } from "./settle-switch";
import { 开票百分比 } from "./settle-view";

export const 开票状态们 = ["", "yes", "no"] as const;
export type 开票状态 = (typeof 开票状态们)[number];

export type 开票行 = {
  id: string;
  /** 客户 id（点客户名进客户详情用）；公海客户不给（名字也是打码的） */
  客户Id: string | null;
  客户: string;
  订单号: string;
  /** 可开票金额（E-628）= 合同金额 − 居间费 − 其他费用，财务手改过以手改值为准；合同金额没填且没手改 null（界面显示「—」） */
  可开票金额: number | null;
  /** 财务手改过（界面标「已手改」） */
  已手改: boolean;
  /** 明细（悬停）：合同金额、居间费、其他费用，空 = null */
  合同金额: number | null;
  居间费: number | null;
  其他费用: number | null;
  /** 和合同金额同币种（合同金额没币种落项目币种） */
  币种: string;
  已开票: boolean;
  /** 能不能点「取消已开票标记」：null = 能，字 = 不能的原因（服务端按身份和 30 天算好，界面灰着只是提示） */
  取消不给: string | null;
  /**
   * 已开票金额和开票%（金额第一刀·界面，1212A-67D）：只有「财务管理」开着才有这个键，关着一个字段都不多（页面和现在逐字一样）。
   * 开票比 = 已开票金额 ÷ 可开票金额（E-1135 / E-1147；和本行「可开票金额」同一个数，手改过以手改值为准），可开票金额空 / 0 / 币种和已开票币种不同 = null（界面「—」），超过 100% 照实给
   */
  开票?: { 已开票金额: number | null; 已开票币种: string; 开票比: number | null };
};

export type 开票页 =
  | { ok: true; 行: 开票行[]; 总数: number; 页: number; 每页: number; 能勾: boolean; 有开票金额列?: true }
  | { ok: false; status: 403; error: string };

/**
 * 只列已成交的（E-599 三.2）：订单阶段的项目，进行中和已结束（交付结清，含旧名成功交付）都算；公海里的、没成交的（线索 / 商机阶段、丢单、异常状态）都不列。
 * 谁看全部订单都是这一把尺；勾 / 取消也认它（接口直接传 id 也勾不到没成交的）
 */
export const 已成交条件 = {
  deletedAt: null,
  pooledAt: null,
  phase: "订单",
  OR: [{ result: null }, { result: { in: ["交付结清", "成功交付"] } }],
};

export const 没权限话 = "开票列表只有财务和系统管理员能看";
const 每页们 = [10, 20, 50, 100];

export function 读页码(v: unknown, 默认: number): number {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 100000 ? n : 默认;
}

/** 这个人能不能用开票列表（页面、导航、接口同一处判） */
export async function 能用开票列表(me: 谁): Promise<boolean> {
  if (!企业版()) return false;
  return 能进开票名单(me.id, await 权限组织());
}

export async function 读开票页(
  me: 谁,
  q: { 状态?: string; 关键词?: string; from?: string; to?: string; page?: unknown; pageSize?: unknown },
  现在: Date = new Date(),
): Promise<开票页> {
  if (!企业版()) return { ok: false, status: 403, error: 没权限话 };
  const org = await 权限组织();
  if (!能进开票名单(me.id, org)) return { ok: false, status: 403, error: 没权限话 };
  const 状态 = q.状态 === "yes" || q.状态 === "no" ? q.状态 : "";
  const 每页 = 每页们.includes(Number(q.pageSize)) ? Number(q.pageSize) : 20;
  const 页 = 读页码(q.page, 1);
  const 段 = 创建时间段(q.from, q.to);
  // 关键词（服务端搜，跨页）：客户名 / 简称 / 客户编号、项目名；和已成交范围、状态、日期叠加（AND），不放宽
  const 词 = (q.关键词 ?? "").trim().slice(0, 100);
  const 项目名 = 词 ? await 公海名字例外("项目", "name", 词) : null;
  const 词条件 = 词 && 项目名
    ? { AND: [{ OR: [{ name: { contains: 词 }, ...排除id们(项目名.排除) }, ...并入id们(项目名.并入), { customer: await 客户名或整号(词) }] }] }
    : {};
  const where = {
    ...已成交条件,
    ...词条件,
    ...(状态 ? { invoiced: 状态 === "yes" } : {}),
    ...(段 ? { createdAt: 段 } : {}),
  };
  const 开 = 结算开着();
  const [总数, 取] = await 看全部(() => Promise.all([
    prisma.project.count({ where }),
    prisma.project.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (页 - 1) * 每页,
      take: 每页,
      // 只取这几样：不整行取出来再在界面藏（沟通、提成、联系人、负责人一概不取）
      select: { id: true, name: true, currency: true, contractAmount: true, contractCurrency: true, brokerFee: true, otherFee: true, invoiceAmountOverride: true, invoiced: true, invoicedAt: true, settleAmount: true, settleCurrency: true, settleStatus: true, invoicedAmount: true, customer: { select: { ...显名列, pool: { select: { customerId: true } } } } },
    }),
  ]));
  const 行 = 取.map((p): 开票行 => {
    const 可开 = 可开票金额(p);
    return {
      id: p.id,
      客户Id: p.customer.pool ? null : p.customer.id,
      客户: 公海名打码(客户显名(p.customer), !!p.customer.pool),
      订单号: 公海名打码(p.name, !!p.customer.pool),
      可开票金额: 可开.值,
      已手改: 可开.手改,
      合同金额: p.contractAmount,
      居间费: p.brokerFee,
      其他费用: p.otherFee,
      币种: 可开票币种(p),
      已开票: p.invoiced,
      取消不给: p.invoiced ? 取消已开票不给(me, org, p.invoicedAt, 现在, 已开票撤回天数) : null,
      ...(开 ? { 开票: { 已开票金额: p.invoicedAmount ?? null, 已开票币种: 可开票币种(p), 开票比: 开票百分比(p.invoicedAmount, 可开.值, 可开票币种(p), 可开票币种(p)) } } : {}),
    };
  });
  return { ok: true, 行, 总数, 页, 每页, 能勾: 能标已开票(me, org), ...(开 ? { 有开票金额列: true as const } : {}) };
}
