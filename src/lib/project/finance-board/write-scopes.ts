/**
 * 只读账号的写放行里管钱的三段：回款汇率、发票 / 回款 / 凭证、财务板块新表。限定层（lib/team-scope.ts 只读拦）认它们，三个函数也从那边照旧导出。
 * 放这里只为 team-scope.ts 不再变长（T-1056）
 */
import { 全进程上下文 } from "@/lib/process-als";

const 回款汇率写这段 = 全进程上下文<true>("回款汇率写");
/**
 * 这一段里写 EntProjectPayment（金额第二刀 C 单）：财务名单里的人（业务角色是只读管理员）手填 / 补回款汇率。
 * 身份已在 lib/project/payment-fx-db.ts 里按 能填结算 / 系统管理员 判过、已确认的拒改也在那里；只放这一张表，包在里面写别的表照样拦；切换视图照样拦（视图拦 在前、不看这里）
 */
export function 回款汇率写<T>(fn: () => Promise<T>): Promise<T> {
  return 回款汇率写这段.run(true, async () => await fn());
}
const 凭证写这段 = 全进程上下文<true>("凭证写");
const 凭证表 = new Set(["EntProjectInvoice", "EntProjectPayment", "Attachment"]); // 发票、回款、附件（回款凭证 / 发票附件）
/**
 * 这一段里写发票、回款确认、凭证附件（金额第二刀 B1 单）：财务名单里的人（业务角色是只读管理员）录 / 改 / 作废发票、确认回款、传凭证。
 * 身份已在 lib/project/proof-db.ts 里按 能写发票 / 能传回款凭证 / 能确认回款 判过；只放 凭证表 那三张，包在里面写别的表照样拦；切换视图照样拦（视图拦 在前、不看这里）
 */
export function 凭证写<T>(fn: () => Promise<T>): Promise<T> {
  return 凭证写这段.run(true, async () => await fn());
}
const 财务板块写这段 = 全进程上下文<true>("财务板块写");
/** 财务板块的新表（T-1056）。回款、发票、附件、合同仍走 凭证写 / 合同写，不在这里 */
const 财务板块表 = new Set(["EntProjectFinance", "EntPriceLog", "EntRefund", "EntContractChange", "EntPaymentStage", "EntPaymentAlloc", "EntInvoiceRequest", "EntCustomerBilling", "EntPlatformSettle", "EntPlatformSettleItem", "EntPlatformReceipt", "EntShipment"]);
/**
 * 这一段里写财务板块的新表：财务名单、生产管理、发运里业务角色是只读管理员的人也要写得进去。
 * 别直接调，走 lib/project/finance-board/write.ts 的 按身份写（先判身份再包）；只放 财务板块表 那几张，包在里面写别的表照样拦；切换视图照样拦（视图拦 在前、不看这里）
 */
export function 财务板块写<T>(fn: () => Promise<T>): Promise<T> {
  return 财务板块写这段.run(true, async () => await fn());
}
/** 当前这一段放不放这张表 */
export function 钱写放行(model?: string): boolean {
  if ((model === "EntProjectPayment" || model === "EntFxRate" || model === "EntProjectFx") && 回款汇率写这段.getStore()) return true; // EntFxRate：取到的汇率进缓存，财务（只读的管理员）点「重取」也要能写
  if (model && 凭证表.has(model) && 凭证写这段.getStore()) return true;
  return !!model && 财务板块表.has(model) && !!财务板块写这段.getStore();
}
