/**
 * 平台单在别处怎么露（T-1056）：开票、到账记在结算批次上，不写项目的回款和发票——对账导出和首页 AI 不能因此答成「没开票」。
 * 开关关着不查库。
 */
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 算批次 } from "@/packs/finance/lib/board/platform-db";
import { 换已开票合计 } from "@/packs/finance/lib/proof-db";
import { 元 } from "@/packs/finance/lib/board/money";
import { 见平台批次, type 批次分表行 } from "@/packs/finance/lib/recon-sheet";
import { 认字段, 关联们, type 查询规格 } from "@/lib/agent/query";
import type { BusinessConfig } from "@/lib/business-config";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能办 } from "@/lib/enterprise/finance-people";
import { 是系统管理员, type 谁 } from "@/lib/enterprise/permissions";

const prisma = 包库("财务");

/** 这些项目里标了平台单的 */
export async function 平台单们(ids: readonly string[]): Promise<Set<string>> {
  if (!财务板块开着() || !ids.length) return new Set();
  const 行 = await 分段查([...new Set(ids)], (s) => 看全部(() => prisma.entProjectFinance.findMany({ where: { projectId: { in: s }, platformOrder: true }, select: { projectId: true } })));
  return new Set(行.map((r) => r.projectId));
}

/** 首页 AI 查项目表：平台单的「是否已开票 / 已开票金额」没有值的换成「见平台批次」（原来记过的照旧给） */
export async function 换平台开票字(rows: Record<string, unknown>[]): Promise<void> {
  const 有 = rows.filter((r) => "invoiced" in r || "invoicedAmount" in r);
  const 平台 = await 平台单们(有.map((r) => String(r.id)));
  for (const r of 有) {
    if (!平台.has(String(r.id))) continue;
    for (const k of ["invoiced", "invoicedAmount"]) if (k in r && !r[k]) r[k] = 见平台批次;
  }
}

/** 首页 AI 查项目表的开票字：发票合计生效时换成合计，再标平台单 */
export async function 换开票字(rows: Record<string, unknown>[]): Promise<void> {
  if (rows.length && "invoicedAmount" in rows[0]) await 换已开票合计(rows as Parameters<typeof 换已开票合计>[0]);
  await 换平台开票字(rows);
}

/** 对账导出的批次分表：含导出订单的没作废批次，一批一行合计、再一单一行。调用方已判过能导 */
export async function 批次分表(ids: readonly string[]): Promise<批次分表行[]> {
  if (!财务板块开着() || !ids.length) return [];
  const 要 = new Set(ids);
  const { 批们, 到, 算 } = await 算批次();
  const 可元 = (n: number | null) => (n == null ? null : 元(n));
  return 批们.filter((b) => b.status !== "已作废" && b.items.some((i) => 要.has(i.projectId))).flatMap((b) => {
    const x = 算.get(b.id)!, 头 = { 平台: b.platform, 结算单号: b.batchNo, 币种: b.currency, 状态: b.status };
    return [
      { ...头, 开票: b.invoicedAmount, 优惠: b.discountConfirmedAt ? b.discountAmount : null, 应收: 元(x.应收), 已收: 可元(到.get(b.id)!.到账分), 待结算: 元(x.待结算), 差额: 可元(x.差额), 结转累计: 可元(x.累计), 批次编号: b.id },
      ...b.items.map((i) => ({ ...头, "项目 / 订单": i.project.name, 订单金额: i.orderAmount, 退货: i.returnConfirmedAt ? i.returnAmount : null, 批次编号: b.id, 订单系统编号: i.projectId })),
    ];
  });
}

const 开票列 = ["invoiced", "invoicedAt", "invoicedAmount"];
const 结清列 = "balanceSettled";

/**
 * 首页 AI 按「开没开票 / 尾款结没结清」问项目时，平台单不能按单上那几格答（它们记在结算批次上）：
 * 不用这几个条件 = null。用到了：底 = 去掉这几个条件的规格（先拿它过一遍可见范围）；收 = 在看得到的这批里把平台单挑出来，
 * 只回个数（按批次口径分开数），原条件加「不是平台单」并回主查询。批次开没开票只告诉财务和系统管理员（批次页只给他们）。
 */
export function 平台单账(规格: 查询规格, b: BusinessConfig | undefined) {
  if (!财务板块开着()) return null;
  const 定 = 规格.关联 ? 关联们[规格.关联.路径] : null;
  const 关联项目 = 定?.到 === "项目" ? 定 : null;
  const 账列 = (表: 查询规格["表"], 字段: string) => { const 列 = 认字段(表, 字段, b).列; return 开票列.includes(列) || 列 === 结清列 ? 列 : null; };
  const 主 = 规格.表 === "项目" ? [...规格.条件.map((c) => c.字段), ...(规格.分组 ? [规格.分组] : [])].map((f) => 账列("项目", f)) : [];
  const 连 = 关联项目 ? 规格.关联!.条件.map((c) => 账列("项目", c.字段)) : [];
  const 用 = [...主, ...连].filter((x): x is string => !!x);
  if (!用.length) return null;
  const 问开票 = 用.some((x) => 开票列.includes(x)), 问结清 = 用.includes(结清列);
  const 底: 查询规格 = {
    ...规格,
    条件: 规格.表 === "项目" ? 规格.条件.filter((c) => !账列("项目", c.字段)) : 规格.条件,
    ...(关联项目 ? { 关联: { ...规格.关联!, 条件: 规格.关联!.条件.filter((c) => !账列("项目", c.字段)) } } : {}),
  };
  /** 项目上的条件套到当前这张表上 */
  const 套 = (w: Record<string, unknown>) => (规格.表 === "项目" ? w : { [关联项目!.列]: { is: 关联项目!.经 ? { [关联项目!.经]: { is: w } } : w } });
  const 是平台: Record<string, unknown> = { entFinance: { is: { platformOrder: true } } };
  return {
    底,
    async 收(看得到: Record<string, unknown>, 原条件: Record<string, unknown>, 数: (w: Record<string, unknown>) => Promise<number>, me: 谁) {
      const 条件 = { AND: [原条件, { NOT: 套(是平台) }] };
      const 数平台 = (批?: Record<string, unknown>) => 数({ AND: [看得到, 套({ ...是平台, ...(批 ? { entPlatformItems: { some: { settle: 批 } } } : {}) })] });
      const 个数 = await 数平台();
      if (!个数) return { 条件, 话: "", data: {} };
      const org = 问开票 ? await 权限组织() : null;
      const 分: Record<string, number> = {};
      if (org && (能办("财务", me, org) || 是系统管理员(me, org))) {
        分.批次已开票 = await 数平台({ status: { not: "已作废" }, invoicedAmount: { not: null } });
        分.批次还没开票 = 个数 - 分.批次已开票;
      }
      if (问结清) {
        分.批次已结清 = await 数平台({ status: "已结清" });
        分.批次还没结清 = 个数 - 分.批次已结清;
      }
      const 事 = [问开票 ? "开票" : "", 问结清 ? "到账" : ""].filter(Boolean).join("、");
      const 细 = Object.entries(分).map(([k, v]) => `${k} ${v} 个`).join("，");
      const 话 = `；另有 ${个数} 个平台单按结算批次${事}，不逐单算，没在这个数和名单里${细 ? `（${细}）` : ""}`;
      return { 条件, 话, data: { 平台单: { 个数, ...分, 说明: 话.slice(1) } } };
    },
  };
}
