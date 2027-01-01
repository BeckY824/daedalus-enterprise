/**
 * 财务「开票」列表（E-593 一）：财务和系统管理员能打开全部订单（项目），只看和开票有关的几样——客户、订单号、可开票金额（E-628：合同金额 − 居间费 − 其他费用，明细悬停看）、开票状态——能勾、能取消，
 * 其他一律不给看不给改（沟通、提成、联系人、负责人都不出现）。
 *
 *   - 谁能进：能进开票名单（permissions.ts：系统管理员或 permissions.ts 开票列表财务 里写死的两位财务账号（E-618）；销售教练、只看某人的不行；只读管理员只有名单里的才行）。不新增角色
 *   - 范围：全部已成交的订单（含已结束，不含公海里的、没成交的，见 已成交条件），不受可见范围限制（看全部）；但**只在这个列表里**放开——客户 / 项目 / 订单详情、沟通、提成、搜索、首页 AI 照旧按原范围
 *   - 服务端只 select 四样 + id（行键、勾的时候回传）；不整行取出来再在界面藏。多出来的「取消不给」只是一句提示话，由服务端按身份和 30 天算好
 *   - 勾 / 取消：走 勾已开票（packs/finance/lib/invoiced.ts，全部订单=true 越过读范围），身份、30 天、操作日志（谁、何时、哪张订单、勾 / 取消）都在那里
 *   - 订单号：库里项目没有单独的订单号列，用项目名；列头写「项目 / 订单」（Even E-599 三.1）
 */
import { 读项目 } from "@/lib/pack-read";
import { 名字打码器 } from "@/lib/enterprise/name-mask";
import { 红冲清零号们 } from "@/packs/finance/lib/red-zero";
import { 改写合同列 } from "@/lib/project/contracts-db";
import { 改写已开票列 } from "@/packs/finance/lib/proof-db";
import { 包库 } from "@/lib/pack-db";
import type { Prisma } from "@/generated/prisma";
import { 有规矩 } from "@/lib/house-rules";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能进开票名单, 取消已开票不给, 能标已开票, type 谁 } from "@/lib/enterprise/permissions";
import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";
import { 创建时间段 } from "@/lib/custom-date-range";
import { 看全部 } from "@/lib/team-scope";
import { 客户名或整号, 公海名字例外 } from "@/lib/search-keyword";
import { 并入id们, 排除id们 } from "@/lib/pool-name-exception";
import { 已开票撤回天数 } from "@/lib/project-core/invoiced-words";
import { 可开票币种, 可开票金额 } from "@/lib/project-core/invoice-amount";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 开票百分比 } from "@/packs/finance/lib/settle-view";
import { 开票按金额开着, 已开票了, 原勾没填金额, 开票状态of, 开票三态们, 开票条件, 费用口径of, type 开票三态 } from "@/packs/finance/lib/invoiced-state";
import type { 费用扣口径 } from "@/lib/project-core/invoice-amount";
import { 读算法包, 带自定义费用, type 算法包 } from "@/packs/finance/lib/fee-algo";
import { 实际扣口径, 算式文字 } from "@/packs/finance/lib/fee-formula";
import { 我看得到的费用字段集 } from "@/packs/finance/lib/fee-values";

const prisma = 包库("财务");

/** yes / no 是去勾选之前的两档（去勾选开着时 yes = 已开票金额 > 0、no = 未开）；后四档按已开票金额算，只在去勾选开着时认 */
export const 开票状态们 = ["", "yes", "no", ...开票三态们] as const;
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
  /** 可开票算法里有 N 项自定义费用币种和合同币种不同、没减（0 不出现这个键；界面标「有 N 项币种不同没减」） */
  费用币种不同?: number;
  /** 开票列表悬停里自定义费用的明细（1217A-196）：在算法里减的字段、这个人看得到的、这个项目填了金额的；减了 = false 是币种和合同币种不同、没减。没有算法包（关着 / 没存过设置）不带这个键 */
  自定义费用?: { 名称: string; 金额: number; 币种: string; 减了: boolean }[];
  /** 手改过的行：按现在的算法算出来的公式值（悬停写「按公式算 …」），和 可开票金额 同一个出口算的 */
  按公式算?: number | null;
  /** 明细（悬停）：合同金额、居间费、其他费用，空 = null */
  合同金额: number | null;
  居间费: number | null;
  其他费用: number | null;
  /** 和合同金额同币种（合同金额没币种落项目币种） */
  币种: string;
  已开票: boolean;
  /** 去勾选开着才有：未开 / 部分 / 已开满 / 币种不同（按已开票金额算） */
  开票态?: 开票三态;
  /** 去勾选开着才有：旧勾选为真、但没填已开票金额（界面标「原来勾过已开票，没填金额」，不静默丢） */
  原勾没填金额?: true;
  /** 能不能点「取消已开票标记」：null = 能，字 = 不能的原因（服务端按身份和 30 天算好，界面灰着只是提示） */
  取消不给: string | null;
  /**
   * 已开票金额和开票%（金额第一刀·界面，1212A-67D）：只有「财务管理」开着才有这个键，关着一个字段都不多（页面和现在逐字一样）。
   * 开票比 = 已开票金额 ÷ 可开票金额（E-1135 / E-1147；和本行「可开票金额」同一个数，手改过以手改值为准），可开票金额空 / 0 / 币种和已开票币种不同 = null（界面「—」），超过 100% 照实给
   */
  开票?: { 已开票金额: number | null; 已开票币种: string; 开票比: number | null };
};

export type 开票页 =
  | { ok: true; 行: 开票行[]; 总数: number; 页: number; 每页: number; 能勾: boolean; 有开票金额列?: true; 去勾选?: true; 费用显?: 费用扣口径; /** 可开票金额的算式（「财务管理」开着才有；设置里的算法写成人话，看不到的在减字段只写项数） */ 算式?: string }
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
  if (!有规矩("财务")) return false;
  return 能进开票名单(me.id, await 权限组织());
}

/** 一行开票要取的列：只取这几样，沟通、提成、联系人、负责人一概不取。开票页和核对表导出（recon-export.ts）同一份 */
export const 开票行选 = { id: true, name: true, currency: true, contractAmount: true, contractCurrency: true, brokerFee: true, otherFee: true, invoiceAmountOverride: true, invoiced: true, invoicedAt: true, invoicedAmount: true, customer: { select: { ...显名列, pool: { select: { customerId: true } } } } } as const satisfies Prisma.ProjectSelect;
export type 开票源行 = Prisma.ProjectGetPayload<{ select: typeof 开票行选 }> & { 已开币种?: string | null };

/** 一批订单 → 开票行。开票页和核对表导出都走这里，两边的数是同一次算法。不判身份，调用方先判。已换 = 合同、已开票两列调用方已经换成合计 */
export async function 开票行们of(me: 谁, org: Awaited<ReturnType<typeof 权限组织>>, 取原: 开票源行[], 包: 算法包 | undefined, 现在: Date, 已换 = false) {
  const 按 = 开票按金额开着();
  const 开 = 结算开着();
  const 扣 = 费用口径of();
  // 多合同开着时合同金额取合计（关着原样返回、不查库）；读合同金额清单第 3 项
  // 有有效发票的项目，已开票金额取发票合计（发票录金额 + 凭证开着才生效，关着同一个引用原样返回、不查库）；金额第二刀 B1
  const 取 = 已换 ? 取原 : await 改写已开票列(await 改写合同列(取原));
  // 1217A-196：居间费 / 其他费用到底减不减、自定义费用哪些看得到，全按算法设置和「我」算一次，列表每行和悬停同一口径
  const 实 = 实际扣口径(扣, 包?.算法);
  const 可见 = 包 ? await 我看得到的费用字段集(me) : new Set<string>();
  const 在减 = (包?.字段们 ?? []).filter((f) => 可见.has(f.id));
  const 行 = 取.map((p): 开票行 => {
    const 可开 = 可开票金额(带自定义费用(p, 包), 扣, 包?.算法);
    const 合币 = 可开票币种(p);
    const 自 = 包 ? 在减.flatMap((f) => { const v = 包.值of(p.id)?.find((x) => x.字段Id === f.id); return v && v.金额 != null ? [{ 名称: f.name, 金额: v.金额, 币种: v.币种, 减了: v.金额 === 0 || v.币种 === 合币 }] : []; }) : [];
    const 已开 = 已开票了(p, 按);
    return {
      id: p.id,
      客户Id: p.customer.pool ? null : p.customer.id,
      客户: 公海名打码(客户显名(p.customer), !!p.customer.pool),
      订单号: 公海名打码(p.name, !!p.customer.pool),
      可开票金额: 可开.值,
      已手改: 可开.手改,
      ...(包 ? { 自定义费用: 自 } : {}),
      ...(可开.手改 ? { 按公式算: 可开票金额({ ...带自定义费用(p, 包), invoiceAmountOverride: null }, 扣, 包?.算法).值 } : {}),
      ...(可开.币种不同 ? { 费用币种不同: 可开.币种不同 } : {}),
      合同金额: p.contractAmount,
      居间费: 实.居间费 ? p.brokerFee : null,
      其他费用: 实.其他费用 ? p.otherFee : null,
      币种: 可开票币种(p),
      已开票: 已开,
      ...(按 ? { 开票态: 开票状态of(p.invoicedAmount, 可开.值, p.已开币种 ?? 可开票币种(p), 可开票币种(p)) } : {}),
      ...(原勾没填金额(p, 按) ? { 原勾没填金额: true as const } : {}),
      取消不给: !按 && p.invoiced ? 取消已开票不给(me, org, p.invoicedAt, 现在, 已开票撤回天数) : null,
      ...(开 || 按 ? { 开票: { 已开票金额: p.invoicedAmount ?? null, 已开票币种: p.已开币种 ?? 可开票币种(p), 开票比: 开票百分比(p.invoicedAmount, 可开.值, p.已开币种 ?? 可开票币种(p), 可开票币种(p)) } } : {}),
    };
  });
  return { 行, 实, 在减 };
}

export async function 读开票页(
  me: 谁,
  q: { 状态?: string; 关键词?: string; from?: string; to?: string; page?: unknown; pageSize?: unknown },
  现在: Date = new Date(),
): Promise<开票页> {
  if (!有规矩("财务")) return { ok: false, status: 403, error: 没权限话 };
  const org = await 权限组织();
  if (!能进开票名单(me.id, org)) return { ok: false, status: 403, error: 没权限话 };
  const 按 = 开票按金额开着();
  const 状态 = q.状态 === "yes" || q.状态 === "no" ? q.状态 : 按 && (开票三态们 as readonly string[]).includes(String(q.状态)) ? (q.状态 as 开票三态) : "";
  const 扣 = 费用口径of();
  const 每页 = 每页们.includes(Number(q.pageSize)) ? Number(q.pageSize) : 20;
  const 页 = 读页码(q.page, 1);
  const 段 = 创建时间段(q.from, q.to);
  // 关键词（服务端搜，跨页）：客户名 / 简称 / 客户编号、项目名；和已成交范围、状态、日期叠加（AND），不放宽
  const 词 = (q.关键词 ?? "").trim().slice(0, 100);
  const 项目名 = 词 ? await 公海名字例外("项目", "name", 词) : null;
  const 词条件 = 词 && 项目名
    ? { AND: [{ OR: [{ name: { contains: 词 }, ...排除id们(项目名.排除) }, ...并入id们(项目名.并入), { customer: await 客户名或整号(词) }] }] }
    : {};
  // 去勾选开着：yes / no / 四态都按已开票合计算（有有效发票按发票、没有按手填金额；金额大于 0 才算开过，口径全在 开票条件）；
  // 部分 / 已开满 / 币种不同要拿可开票金额比，库里不好算：先按「已开」条件缩小（整批取出、不 take），内存里分档后再分页，总数和页数同一批算出来
  const 清零 = 状态 ? await 红冲清零号们(prisma) : [];
  const 金额与: Prisma.ProjectWhereInput[] = !按 ? [] : 状态 === "no" || 状态 === "none"
    ? [开票条件.没开(清零)]
    : 状态 ? [开票条件.已开(清零)] : [];
  const where = {
    ...已成交条件,
    ...词条件,
    ...(!按 && 状态 ? { invoiced: 状态 === "yes" } : {}),
    ...(段 ? { createdAt: 段 } : {}),
    ...(金额与.length ? { AND: [...("AND" in 词条件 ? (词条件.AND as Prisma.ProjectWhereInput[]) : []), ...金额与] } : {}),
  };
  const 全 = 按 && 状态 !== "" && 状态 !== "yes" && 状态 !== "no" && 状态 !== "none";
  const 查 = where;
  const 开 = 结算开着();
  const 选 = 开票行选;
  let 总数: number;
  let 包: 算法包 | undefined;
  let 取原: 开票源行[];
  if (全) {
    // 合同金额、已开票金额先换成合计（多合同 / 发票）再分档；不换会拿项目上手填那一格去比
    const 一批 = await 改写已开票列(await 改写合同列(await 看全部(() => 读项目("财务").project.findMany({ where: 查, orderBy: [{ createdAt: "desc" }, { id: "asc" }], select: 选 }))));
    包 = await 读算法包(一批.map((p) => p.id));
    const 对上 = 一批.filter((p) => 开票状态of(p.invoicedAmount, 可开票金额(带自定义费用(p, 包), 扣, 包?.算法).值, p.已开币种 ?? 可开票币种(p), 可开票币种(p)) === 状态);
    总数 = 对上.length;
    取原 = 对上.slice((页 - 1) * 每页, 页 * 每页);
  } else {
    [总数, 取原] = await 看全部(() => Promise.all([
      读项目("财务").project.count({ where: 查 }),
      读项目("财务").project.findMany({
        where: 查,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: (页 - 1) * 每页,
        take: 每页,
        // 只取这几样：不整行取出来再在界面藏（沟通、提成、联系人、负责人一概不取）
        select: 选,
      }),
    ]));
  }
  if (!全) 包 = await 读算法包(取原.map((p) => p.id));
  const { 行: 原行, 实, 在减 } = await 开票行们of(me, org, 取原, 包, 现在, 全);
  // 订单号一列装的是项目名，键名认不出，在页面这一路按行打码；导出、导回比对走 开票行们of 原样（T-1099）
  const 打 = await 名字打码器(me.id);
  const 行 = 打.要打 ? 原行.map((r) => ({ ...r, 订单号: 打.名(r.订单号, r.客户Id) })) : 原行;
  return { ok: true, 行, 总数, 页, 每页, 能勾: !按 && 能标已开票(me, org), ...(开 || 按 ? { 有开票金额列: true as const } : {}), ...(按 ? { 去勾选: true as const } : {}), ...(按 || 包 ? { 费用显: 实 } : {}), ...(开 ? { 算式: 算式文字(包?.算法, 扣, 在减.map((f) => f.name), (包?.字段们.length ?? 0) - 在减.length) } : {}) };
}
