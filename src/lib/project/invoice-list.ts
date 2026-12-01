/**
 * 财务「开票」列表（E-593 一）：财务和系统管理员能打开全部订单（项目），只看和开票有关的四样——客户、订单号、金额、开票状态——能勾、能取消，
 * 其他一律不给看不给改（沟通、提成、联系人、负责人都不出现）。
 *
 *   - 谁能进：能进开票名单（permissions.ts：系统管理员或财务的人；只读管理员、销售教练、只看某人的不行）。不新增角色
 *   - 范围：全部没删的订单，不受可见范围限制（看全部）；但**只在这个列表里**放开——客户 / 项目 / 订单详情、沟通、提成、搜索、首页 AI 照旧按原范围
 *   - 服务端只 select 四样 + id（行键、勾的时候回传）；不整行取出来再在界面藏。多出来的「取消不给」只是一句提示话，由服务端按身份和 30 天算好
 *   - 勾 / 取消：走 勾已开票（lib/project/invoiced.ts，全部订单=true 越过读范围），身份、30 天、操作日志（谁、何时、哪张订单、勾 / 取消）都在那里
 *   - 订单号：库里项目没有单独的订单号列，先用项目名（口径待总控确认）
 */
import { prisma } from "@/lib/prisma";
import { 企业版 } from "@/lib/enterprise/switch";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能进开票名单, 取消已开票不给, 能标已开票, type 谁 } from "@/lib/enterprise/permissions";
import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 创建时间段 } from "@/lib/custom-date-range";
import { 看全部 } from "@/lib/team-scope";
import { 已开票撤回天数 } from "./invoiced-words";

export const 开票状态们 = ["", "yes", "no"] as const;
export type 开票状态 = (typeof 开票状态们)[number];

export type 开票行 = {
  id: string;
  客户: string;
  订单号: string;
  金额: number;
  币种: string;
  已开票: boolean;
  /** 能不能点「取消已开票标记」：null = 能，字 = 不能的原因（服务端按身份和 30 天算好，界面灰着只是提示） */
  取消不给: string | null;
};

export type 开票页 =
  | { ok: true; 行: 开票行[]; 总数: number; 页: number; 每页: number; 能勾: boolean }
  | { ok: false; status: 403; error: string };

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
  q: { 状态?: string; from?: string; to?: string; page?: unknown; pageSize?: unknown },
  现在: Date = new Date(),
): Promise<开票页> {
  if (!企业版()) return { ok: false, status: 403, error: 没权限话 };
  const org = await 权限组织();
  if (!能进开票名单(me.id, org)) return { ok: false, status: 403, error: 没权限话 };
  const 状态 = q.状态 === "yes" || q.状态 === "no" ? q.状态 : "";
  const 每页 = 每页们.includes(Number(q.pageSize)) ? Number(q.pageSize) : 20;
  const 页 = 读页码(q.page, 1);
  const 段 = 创建时间段(q.from, q.to);
  const where = {
    deletedAt: null,
    ...(状态 ? { invoiced: 状态 === "yes" } : {}),
    ...(段 ? { createdAt: 段 } : {}),
  };
  const [总数, 取] = await 看全部(() => Promise.all([
    prisma.project.count({ where }),
    prisma.project.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (页 - 1) * 每页,
      take: 每页,
      // 只取这几样：不整行取出来再在界面藏（沟通、提成、联系人、负责人一概不取）
      select: { id: true, name: true, amount: true, currency: true, invoiced: true, invoicedAt: true, customer: { select: 显名列 } },
    }),
  ]));
  const 行 = 取.map((p): 开票行 => ({
    id: p.id,
    客户: 客户显名(p.customer),
    订单号: p.name,
    金额: p.amount,
    币种: p.currency,
    已开票: p.invoiced,
    取消不给: p.invoiced ? 取消已开票不给(me, org, p.invoicedAt, 现在, 已开票撤回天数) : null,
  }));
  return { ok: true, 行, 总数, 页, 每页, 能勾: 能标已开票(me, org) };
}
