/**
 * 只读账号的写放行里管钱的三段：回款汇率、发票 / 回款 / 凭证、财务板块新表。限定层（lib/team-scope.ts 只读拦）认它们，三个函数也从那边照旧导出。
 * 放这里只为 team-scope.ts 不再变长（T-1056）
 */
import { 全进程上下文 } from "@/lib/process-als";
import { 分片 } from "@/lib/sql-chunk";

const 回款汇率写这段 = 全进程上下文<true>("回款汇率写");
/**
 * 这一段里写 EntProjectPayment（金额第二刀 C 单）：财务名单里的人（业务角色是只读管理员）手填 / 补回款汇率。
 * 身份已在 packs/finance/lib/payment-fx-db.ts 里按 能填结算 / 系统管理员 判过、已确认的拒改也在那里；只放这一张表，包在里面写别的表照样拦；切换视图照样拦（视图拦 在前、不看这里）
 */
export function 回款汇率写<T>(fn: () => Promise<T>): Promise<T> {
  return 回款汇率写这段.run(true, async () => await fn());
}
const 凭证写这段 = 全进程上下文<true>("凭证写");
const 凭证表 = new Set(["EntProjectInvoice", "EntProjectPayment", "Attachment"]); // 发票、回款、附件（回款凭证 / 发票附件）
/**
 * 这一段里写发票、回款确认、凭证附件（金额第二刀 B1 单）：财务名单里的人（业务角色是只读管理员）录 / 改 / 作废发票、确认回款、传凭证。
 * 身份已在 packs/finance/lib/proof-db.ts 里按 能写发票 / 能传回款凭证 / 能确认回款 判过；只放 凭证表 那三张，包在里面写别的表照样拦；切换视图照样拦（视图拦 在前、不看这里）
 */
export function 凭证写<T>(fn: () => Promise<T>): Promise<T> {
  return 凭证写这段.run(true, async () => await fn());
}
export type 财务段 = { 岗位: "财务" | "生产" | "发运"; 项目: readonly string[] };
const 财务板块写这段 = 全进程上下文<财务段>("财务板块写");
/** 财务板块的新表（T-1056）。回款、发票、附件、合同仍走 凭证写 / 合同写，不在这里 */
export const 财务板块表 = new Set(["EntProjectFinance", "EntPriceLog", "EntRefund", "EntContractChange", "EntPaymentStage", "EntPaymentAlloc", "EntInvoiceRequest", "EntCustomerBilling", "EntPlatformSettle", "EntPlatformSettleItem", "EntPlatformReceipt", "EntShipment"]);
/** 发货单上各岗位只改自己那几步：能改的列、能改成的状态。发货申请是负责人建的，谁在这一段里都不能新建、不能删 */
const 发货段: Record<财务段["岗位"], { 列: readonly string[]; 状态: readonly string[] }> = {
  财务: { 列: ["status", "verdict", "verdictById", "verdictAt", "verdictReason", "owedAmount", "owedCurrency", "promisedPayAt", "chasedById", "adminDoneById", "withdrawnById", "withdrawnAt", "withdrawReason", "arrangedById", "arrangedAt", "pickupAt", "arrangeNote", "trackingNo"], 状态: ["已放行", "不同意", "已备好"] }, // 已备好 和后面几列：财务撤回放行（T-1429）
  生产: { 列: ["status", "readyById", "readyAt", "adminDoneById"], 状态: ["已备好", "待备货"] }, // 待备货：当场撤销备好（T-1194）
  发运: { 列: ["status", "arrangedById", "arrangedAt", "pickupAt", "arrangeNote", "trackingNo", "shippedById", "shippedAt", "adminDoneById"], 状态: ["已安排", "已发货"] },
};
/** 这几张不挂项目（挂客户 / 结算批次）；别的都有 projectId */
const 不挂项目的表 = new Set(["EntCustomerBilling", "EntPlatformSettle", "EntPlatformReceipt"]);
const 改数操作 = new Set(["update", "updateMany", "updateManyAndReturn"]);
const 数运算 = new Set(["set", "increment", "decrement", "multiply", "divide"]);
/** data 里带关联写法（connect / create / update 关联表）：嵌套写不过限定钩子，看表名拦不住 */
const 带嵌套 = (d: Record<string, unknown>) => Object.values(d).some((v) => !!v && typeof v === "object" && !(v instanceof Date) && Object.keys(v).some((k) => !数运算.has(k)));
/**
 * 财务板块写段里的每一笔写都在这里认（不管业务角色是不是只读）：岗位能写哪张表、哪几列。
 * 财务写挂项目的表只限 按身份写 报上来（并核过看得到）的项目：新建看 projectId，改删把条件并进 where。回传要用的参数。
 */
export function 核财务板块写段<T>(段: 财务段, model: string, operation: string, args: T, 外: { 别的放行: boolean; 拒: () => never; 并限定: (where: Record<string, unknown> | undefined, 条件: Record<string, unknown>) => unknown }): T {
  const { 拒, 并限定 } = 外;
  if (!财务板块表.has(model)) {
    // 只读也能写的（日志、通知）和同时包着的凭证写 / 合同写照它们自己的规矩
    if (外.别的放行) return args;
    return 拒();
  }
  const a = (args ?? {}) as { where?: Record<string, unknown>; data?: unknown; create?: Record<string, unknown>; update?: Record<string, unknown> };
  const 新建 = (operation === "upsert" ? [a.create] : operation.startsWith("create") ? [a.data].flat() : []) as Record<string, unknown>[];
  const 改的 = (operation === "upsert" ? [a.update] : 改数操作.has(operation) ? [a.data] : []) as Record<string, unknown>[];
  if ([...新建, ...改的].some(带嵌套)) return 拒();
  if (model === "EntShipment") {
    const 许 = 发货段[段.岗位];
    if (!改数操作.has(operation) || 改的.some((d) => Object.entries(d).some(([k, v]) => v !== undefined && (!许.列.includes(k) || (k === "status" && !许.状态.includes(v as string)))))) return 拒();
  } else if (段.岗位 !== "财务") return 拒();
  if (段.岗位 !== "财务" || 不挂项目的表.has(model)) return args;
  if (新建.some((d) => !段.项目.includes(d.projectId as string)) || 改的.some((d) => d.projectId !== undefined && !段.项目.includes(d.projectId as string))) return 拒();
  const 限: Record<string, unknown>[] = [];
  for (const 批 of 分片(段.项目)) 限.push({ projectId: { in: 批 } });
  return (operation.startsWith("create") ? args : { ...a, where: 并限定(a.where, 限.length ? { OR: 限 } : { projectId: { in: [] } }) }) as T; // 不能给 { OR: [] }：套进 AND 会被整个丢掉
}
/**
 * 这一段里写财务板块的新表：财务名单、生产管理、发运里业务角色是只读管理员的人也要写得进去。
 * 别直接调，走 packs/finance/lib/board/write.ts 的 按身份写（先判身份、核项目再包）；切换视图照样拦（视图拦 在前、不看这里）
 */
export function 财务板块写<T>(岗位: 财务段["岗位"], 项目: readonly string[], fn: () => Promise<T>): Promise<T> {
  return 财务板块写这段.run({ 岗位, 项目 }, async () => await fn());
}
/** 现在在不在财务板块写段里 */
export const 财务段中 = () => 财务板块写这段.getStore();
/** 当前这一段放不放这张表 */
export function 钱写放行(model?: string): boolean {
  if ((model === "EntProjectPayment" || model === "EntFxRate" || model === "EntProjectFx") && 回款汇率写这段.getStore()) return true; // EntFxRate：取到的汇率进缓存，财务（只读的管理员）点「重取」也要能写
  if (model && 凭证表.has(model) && 凭证写这段.getStore()) return true;
  return !!model && 财务板块表.has(model) && !!财务板块写这段.getStore();
}
