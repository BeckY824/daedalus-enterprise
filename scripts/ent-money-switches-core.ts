/**
 * 金额四个开关的打开 / 撤回（T-0485；依据 E-1508 第 09 条同意 E-1492）。命令行在 ent-money-switches.ts，这里是逻辑，用例直接调。
 * 写库只走设置页同一个函数 写能力开关()（src/lib/capability-store.ts）和 recordAudit()，不直接写 SQL。
 * 打开前的原值记在这次的操作日志里（detail.前：原文，null = 没有这个键），撤回照它还原，不另存文件。
 * 返回的码：0 好（含「已经是了，不动」）/ 1 动手了但结果不对 / 2 没动手（前置不满足、参数不对）。
 */
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { beijingDay } from "@/lib/business-clock";
import { 授权允许, 授权模式判定 } from "@/lib/capability";
import type { 能力key } from "@/lib/capability-data";
import { 写能力开关, 解析能力值, 能力键前缀, 载入能力开关 } from "@/lib/capability-store";
import { invalidateSettingsCache } from "@/lib/settings";
import type { FxDeps } from "@/lib/fx";
import { 系统操作人 } from "@/lib/project/contract-seed";
import { 多合同开着 } from "@/lib/project/contracts-switch";
import { 开票按金额开着 } from "@/lib/project/invoice-by-amount-switch";
import { 取回款汇率 } from "@/lib/project/payment-fx-db";
import { 回款汇率开着 } from "@/lib/project/payment-fx-switch";
import { 凭证开着 } from "@/lib/project/proof-switch";
import { 结算开着 } from "@/lib/project/settle-switch";

export type 开关名 = "multi-contract" | "payment-fx" | "invoice-by-amount" | "finance-proof";
/** 按打开的先后排（E-1492 第二件第 2 条） */
export const 开关们: readonly { k: 开关名; 名: string; 生效: () => boolean }[] = [
  { k: "multi-contract", 名: "多合同", 生效: 多合同开着 },
  { k: "payment-fx", 名: "回款汇率", 生效: 回款汇率开着 },
  { k: "invoice-by-amount", 名: "去掉「已开票」勾选", 生效: 开票按金额开着 },
  { k: "finance-proof", 名: "发票与回款凭证的财务确认", 生效: 凭证开着 },
];
export const 来源 = "ent-money-switches";
const 财务名单键 = "enterprise.invoice_markers";

export type 探结果 = { 成: boolean; 毫秒: number; 原因?: string };
export type 结果 = { 码: 0 | 1 | 2; 动了: boolean; 话: string[] };

const 项of = (k: 开关名) => 开关们.find((x) => x.k === k)!;
const 库键 = (k: string) => 能力键前缀 + k;
const 原文 = async (key: string): Promise<string | null> => (await prisma.setting.findUnique({ where: { key } }))?.value ?? null;
const 停 = (...话: string[]): 结果 => ({ 码: 2, 动了: false, 话: [...话, "停，什么都没写"] });
const 好 = (动了: boolean, ...话: string[]): 结果 => ({ 码: 0, 动了, 话 });
const 坏 = (...话: string[]): 结果 => ({ 码: 1, 动了: true, 话 });
const 值话 = (v: string | null) => v ?? "（没有这个键）";

/** 丢掉进程里的旧值，换上库里现在的 */
async function 换新(): Promise<void> {
  invalidateSettingsCache();
  await 载入能力开关();
}

/** 北京日的前一天：当天的中间价可能还没公布，前一天的一定该取得到（周末由取数函数自己往前找） */
export const 前一天 = (现在: Date): string => beijingDay(new Date(现在.getTime() - 86_400_000));

/** 用应用记回款时的那个取数函数取一次；不带缓存，所以不读也不写 EntFxRate */
export async function 探汇率(币种: string, 日: string, deps: Partial<FxDeps> = {}): Promise<探结果> {
  const 起 = performance.now();
  const r = await 取回款汇率(币种, 日, { ...deps, cache: undefined });
  const 毫秒 = Math.round(performance.now() - 起);
  return r.ok ? { 成: true, 毫秒 } : { 成: false, 毫秒, 原因: r.reason };
}

export async function 看现状() {
  await 换新();
  const 开关 = [];
  for (const x of 开关们) 开关.push({ k: x.k, 名: x.名, 库值: await 原文(库键(x.k)), 生效: x.生效(), 授权放行: 授权允许(x.k as 能力key) });
  const 名单 = await 原文(财务名单键);
  let 财务人数 = 0;
  try { const v: unknown = JSON.parse(名单 ?? "[]"); 财务人数 = Array.isArray(v) ? v.length : 0; } catch { /* 坏值按 0 */ }
  return {
    财务管理: 结算开着(),
    授权模式: 授权模式判定(),
    开关,
    数: {
      财务名单人数: 财务人数,
      勾过没填金额: await prisma.project.count({ where: { invoiced: true, OR: [{ invoicedAmount: null }, { invoicedAmount: { lte: 0 } }] } }),
      填过其他费用: await prisma.project.count({ where: { AND: [{ otherFee: { not: null } }, { otherFee: { not: 0 } }] } }),
      合同行: await prisma.entProjectContract.count(),
      回款: await prisma.entProjectPayment.count(),
      外币回款: await prisma.entProjectPayment.count({ where: { currency: { not: "CNY" } } }),
      已确认回款: await prisma.entProjectPayment.count({ where: { confirmedAt: { not: null } } }),
      发票: await prisma.entProjectInvoice.count(),
    },
  };
}

/** 按原文还原：没有键就删掉，true / false 走同一个写函数 */
const 还原 = (k: 开关名, 前: string | null) => 写能力开关(k, 前 === null ? undefined : 解析能力值(前));

export async function 打开开关(k: 开关名, o: { 写: boolean; 依据: string; 已备份?: string; 探?: () => Promise<探结果> }): Promise<结果> {
  const 项 = 项of(k);
  const 现 = await 看现状();
  const 前 = await 原文(库键(k));
  if (前 !== null && 解析能力值(前) === undefined) return 停(`${项.名}：库里的值认不出（${前}），先查清是谁写的`);
  if (!现.财务管理) return 停("财务管理没开，这四项开了也不生效，先开财务管理");
  if (!授权允许(k as 能力key)) return 停(`授权文件不含 ${k}，写了也不生效，先核授权`);
  if (解析能力值(前 ?? "") === true) return 好(false, `${项.名}：已经是开的，不动、不记日志`);
  if (k === "invoice-by-amount" && 现.数.勾过没填金额 > 0) return 停(`还有 ${现.数.勾过没填金额} 个项目勾过「已开票」但没填金额，打开后会变成「未开」，先请财务补金额`);
  if (k === "finance-proof" && !开票按金额开着()) return 停("去掉「已开票」勾选（invoice-by-amount）还没开，财务确认必须排在它后面");
  const 话: string[] = [];
  if (k === "payment-fx") {
    const r = await (o.探 ?? (() => 探汇率("USD", 前一天(new Date()))))();
    if (!r.成) return 停(`当场取汇率没取到（${r.原因 ?? "没给原因"}，${r.毫秒} 毫秒）。按 E-1492 先不开这一项，报 Even`);
    话.push(`当场取汇率：成功，${r.毫秒} 毫秒`);
  }
  const 前面没开 = 开关们.slice(0, 开关们.indexOf(项)).filter((x) => !x.生效()).map((x) => x.名);
  if (前面没开.length) 话.push(`提醒：排在前面的「${前面没开.join("」「")}」还没开，确认是有意跳过`);
  话.push(`${项.名}：${值话(前)} → true`);
  if (!o.写) return 好(false, ...话, "只看，没写（真写要带 CONFIRM=yes）");
  if (!o.已备份) return 停("没写备份编号（--已备份）：先做整库备份");

  await 写能力开关(k, true);
  const 志 = await recordAudit({
    user: 系统操作人, action: "update", entity: "Setting", entityId: 库键(k),
    summary: `打开${项.名}（服务方代开，依据 ${o.依据}）`,
    detail: { 来源, 动作: "打开", 键: 库键(k), 前, 后: "true", 依据: o.依据, 已备份: o.已备份 },
  });
  if (!志) {
    await 还原(k, 前);
    return 坏(...话, `操作日志没记上，开关已还原，现在是 ${值话(await 原文(库键(k)))}`);
  }
  await 换新();
  const 后 = await 原文(库键(k));
  if (后 !== "true" || !项.生效()) return 坏(...话, `读回不对：库里 ${值话(后)}，生效 ${项.生效() ? "是" : "否"}`);
  话.push("读回：库里 true，已生效；操作日志已记");
  if (k === "multi-contract") 话.push("下一步：紧接着跑合同带入（ent-contract-seed），没带入前项目上的合同金额还能改");
  return 好(true, ...话);
}

export async function 撤回开关(k: 开关名, o: { 写: boolean; 已备份?: string }): Promise<结果> {
  const 项 = 项of(k);
  const 现 = await 看现状();
  const 行 = await prisma.setting.findUnique({ where: { key: 库键(k) } });
  const 志 = await prisma.auditLog.findFirst({ where: { entity: "Setting", entityId: 库键(k) }, orderBy: [{ at: "desc" }, { id: "desc" }] });
  let 详: { 来源?: string; 动作?: string; 前?: string | null } = {};
  try { 详 = JSON.parse(志?.detail ?? "{}") ?? {}; } catch { /* 不是本脚本写的 */ }
  if (!志 || 详.来源 !== 来源) return 停(`${项.名}：最近一次改动不是这个脚本做的（现在 ${值话(行?.value ?? null)}），不撤`);
  if (行 && 行.updatedAt > 志.at) return 停(`${项.名}：脚本动过之后又有人改过（现在 ${行.value}），不撤`);
  if (详.动作 !== "打开") return 好(false, `${项.名}：已经撤回过，现在 ${值话(行?.value ?? null)}，不动`);
  if (行?.value !== "true" || 详.前 === undefined) return 停(`${项.名}：现在不是脚本写的那个值（${值话(行?.value ?? null)}），不撤`);
  if (k === "invoice-by-amount" && 解析能力值((await 原文(库键("finance-proof"))) ?? "") === true) return 停("财务确认还开着，先撤 finance-proof，再撤这一项");
  const 话 = [`${项.名}：true → ${值话(详.前)}`];
  if (k === "multi-contract" && 现.数.合同行) 话.push(`提醒：已有 ${现.数.合同行} 份合同，撤回后不读但留着；金额回到项目上那一格，那一格又能改，再打开前要核两边是否一致`);
  if (k === "finance-proof") 话.push(`提醒：已有发票 ${现.数.发票} 张、已确认回款 ${现.数.已确认回款} 笔，撤回后不读但留着；已确认的回款仍锁着，只有系统管理员能撤销确认`);
  if (!o.写) return 好(false, ...话, "只看，没写（真写要带 CONFIRM=yes）");
  if (!o.已备份) return 停("没写备份编号（--已备份）：先做整库备份");

  await 还原(k, 详.前);
  const 记了 = await recordAudit({
    user: 系统操作人, action: "update", entity: "Setting", entityId: 库键(k),
    summary: `撤回${项.名}，回到打开前（服务方代撤）`,
    detail: { 来源, 动作: "撤回", 键: 库键(k), 前: "true", 后: 详.前, 撤的日志: 志.id, 已备份: o.已备份 },
  });
  await 换新();
  const 后 = await 原文(库键(k));
  if (后 !== 详.前 || 项.生效()) return 坏(...话, `读回不对：库里 ${值话(后)}，生效 ${项.生效() ? "是" : "否"}`);
  if (!记了) return 坏(...话, "开关已撤回，但操作日志没记上，要补");
  return 好(true, ...话, `读回：${值话(后)}，已不生效；操作日志已记`);
}
