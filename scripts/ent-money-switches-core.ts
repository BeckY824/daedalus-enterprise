/**
 * 金额四个开关的打开 / 撤回（T-0485；依据 E-1508 第 09 条同意 E-1492）。命令行在 ent-money-switches.ts，这里是逻辑，用例直接调。
 * 开关和操作日志写在同一个事务里（写一笔()）：中途被杀 = 两样都没有，不会「已开、没日志、撤不了」。
 * 事务里不能调 写能力开关() / recordAudit()（它们走外面的连接，单连接会互等），所以照它们的格式自己写；用例钉着两边写出的行一样，那两处改了格式这里要跟。
 * 打开前的原值记在这次的操作日志里（detail.前：原文，null = 没有这个键），撤回照它还原，不另存文件。
 * 返回的码：0 好（含「已经是了，不动」）/ 1 动手了但没写成（已整笔回滚）或读回不对 / 2 没动手（前置不满足、参数不对）。
 */
import "../src/flows-boot/ai-call-hooks"; // 调模型底层的登记（T-1798）
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { 查完再写 } from "@/lib/check-then-write";
import { beijingDay } from "@/lib/business-clock";
import { 授权允许, 授权模式判定 } from "@/lib/capability";
import type { 能力key } from "@/lib/capability-data";
import { 解析能力值, 能力键前缀, 载入能力开关 } from "@/lib/capability-store";
import { invalidateSettingsCache } from "@/lib/settings";
import type { FxDeps } from "@/lib/fx";
import { 系统操作人 } from "@/lib/project/contract-seed";
import { 多合同开着 } from "@/lib/project-core/contracts-switch";
import { 开票按金额开着 } from "@/lib/project-core/invoice-by-amount-switch";
import { 汇率待补 } from "@/packs/finance/lib/payment-fx";
import { 取回款汇率 } from "@/packs/finance/lib/payment-fx-db";
import { 回款汇率开着 } from "@/lib/project-core/payment-fx-switch";
import { 凭证开着 } from "@/lib/project-core/proof-switch";
import { 结算开着 } from "@/lib/project-core/settle-switch";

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

/** 丢掉进程里的旧值，换上库里现在的。先等完正在跑的那次后台重读：它可能是写之前发的，载入会直接并到它上面 */
async function 换新(): Promise<void> {
  await 载入能力开关().catch(() => {});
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

export type T0573结果 = "有" | "没有" | "查不了";
/**
 * T-0573（推进必填加财务项）在不在这份构建里：找它独有的通知键前缀 fin-req:（src/packs/finance/lib/finance-required-db.ts；字符串压缩后原样留着）。
 * 看的是磁盘上 目录/.next/server 的 js，不是进程内存；换过构建要确认进程都重启过。没有目录、一个 js 都没有、读出错 = 查不了
 */
export function 查T0573(目录: string): T0573结果 {
  try {
    const 根 = path.join(目录, ".next", "server");
    const js = readdirSync(根, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".js"));
    if (!js.length) return "查不了";
    return js.some((f) => readFileSync(path.join(根, f)).includes("fin-req:")) ? "有" : "没有";
  } catch { return "查不了"; }
}

export async function 看现状() {
  await 换新();
  const 开关 = [];
  for (const x of 开关们) 开关.push({ k: x.k, 名: x.名, 库值: await 原文(库键(x.k)), 生效: x.生效(), 授权放行: 授权允许(x.k as 能力key) });
  const 名单 = await 原文(财务名单键);
  let 财务ids: string[] = [];
  try { const v: unknown = JSON.parse(名单 ?? "[]"); if (Array.isArray(v)) 财务ids = v.filter((x) => typeof x === "string"); } catch { /* 坏值按空名单 */ }
  const 没确认外币 = await prisma.entProjectPayment.findMany({ where: { currency: { not: "CNY" }, confirmedAt: null }, select: { currency: true, amount: true, fxRate: true } });
  return {
    财务管理: 结算开着(),
    授权模式: 授权模式判定(),
    开关,
    数: {
      财务名单在职人数: 财务ids.length ? await prisma.user.count({ where: { id: { in: 财务ids }, active: true } }) : 0,
      勾过没填金额: await prisma.project.count({ where: { invoiced: true, OR: [{ invoicedAmount: null }, { invoicedAmount: { lte: 0 } }] } }),
      填过其他费用: await prisma.project.count({ where: { AND: [{ otherFee: { not: null } }, { otherFee: { not: 0 } }] } }),
      合同行: await prisma.entProjectContract.count(),
      回款: await prisma.entProjectPayment.count(),
      外币回款: await prisma.entProjectPayment.count({ where: { currency: { not: "CNY" } } }),
      外币没汇率没确认: 没确认外币.filter(汇率待补).length,
      已确认回款: await prisma.entProjectPayment.count({ where: { confirmedAt: { not: null } } }),
      发票: await prisma.entProjectInvoice.count(),
    },
  };
}

type 库行 = { value: string; updatedAt: Date } | null;
type 日志 = { summary: string; detail: Record<string, unknown> };
/**
 * 一个事务：重读现在的行 → 核（回一句话 = 不对，不写）→ 写 Setting → 写 AuditLog。哪一步抛错都整笔回滚。
 * 后 = 要写成的原文，null = 删掉这个键。行的样子同 写能力开关()，日志的样子同 recordAudit()。返回 null = 写了；停 / 坏 = 没写
 */
async function 写一笔(k: 开关名, 后: string | null, 志: 日志, 核: (行: 库行, 最近日志: string | null) => string | null): Promise<结果 | null> {
  const key = 库键(k);
  try {
    const 不对 = await 查完再写(async (tx) => {
      const 行 = await tx.setting.findUnique({ where: { key } });
      const 近 = await tx.auditLog.findFirst({ where: { entity: "Setting", entityId: key }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { id: true } });
      const 话 = 核(行, 近?.id ?? null);
      if (话) return 话;
      if (后 === null) await tx.setting.deleteMany({ where: { key } });
      else await tx.setting.upsert({ where: { key }, update: { value: 后 }, create: { key, value: 后 } });
      await tx.auditLog.create({
        data: { userId: 系统操作人.id, userName: 系统操作人.name, action: "update", entity: "Setting", entityId: key, summary: 志.summary, detail: JSON.stringify(志.detail) },
        select: { id: true },
      });
      return null;
    });
    return 不对 ? 停(不对) : null;
  } catch (e) {
    console.error("写开关和日志的事务失败：", e);
    return { 码: 1, 动了: false, 话: [`${项of(k).名}：没写成，开关和日志整笔回滚，现在是 ${值话(await 原文(key))}。查明原因再重跑`] };
  } finally {
    await 换新();
  }
}

export async function 打开开关(k: 开关名, o: { 写: boolean; 依据: string; 已备份?: string; 探?: () => Promise<探结果>; 查T0573?: () => T0573结果; t0573已上线?: boolean }): Promise<结果> {
  const 项 = 项of(k);
  const 现 = await 看现状();
  const 前 = await 原文(库键(k));
  if (前 !== null && 解析能力值(前) === undefined) return 停(`${项.名}：库里的值认不出（${前}），先查清是谁写的`);
  if (!现.财务管理) return 停("财务管理没开，这四项开了也不生效，先开财务管理");
  if (!授权允许(k as 能力key)) return 停(`授权文件不含 ${k}，写了也不生效，先核授权`);
  if (解析能力值(前 ?? "") === true) return 好(false, `${项.名}：已经是开的，不动、不记日志`);
  if (k === "invoice-by-amount" && 现.数.勾过没填金额 > 0) return 停(`还有 ${现.数.勾过没填金额} 个项目勾过「已开票」但没填金额，打开后会变成「未开」，先请财务补金额`);
  if (k === "finance-proof" && !开票按金额开着()) return 停("去掉「已开票」勾选（invoice-by-amount）还没开，财务确认必须排在它后面");
  const 缺率 = 现.数.外币没汇率没确认;
  if (k === "finance-proof") {
    if (!现.数.财务名单在职人数) return 停("财务名单是空的（或名单里的人都停用了），打开后只有系统管理员能确认，先在「设置 → 组织架构」配财务名单");
    if (缺率 && !回款汇率开着()) return 停(`有 ${缺率} 笔外币回款没有汇率，而回款汇率（payment-fx）没开：这时财务点确认不会拦，确认后汇率就锁住、补不了。先开回款汇率`);
    const 在 = (o.查T0573 ?? (() => 查T0573(process.cwd())))();
    if (在 === "没有") return 停("这份构建里没有 T-0573（推进必填加财务项），先上线它再开财务确认");
    if (在 === "查不了" && !o.t0573已上线) return 停("查不了这份构建里有没有 T-0573（当前目录下没有 .next/server）：到 app 目录里跑；人工核过已上线的，加 --t0573-已上线");
  }
  const 话: string[] = [];
  if (k === "payment-fx") {
    const r = await (o.探 ?? (() => 探汇率("USD", 前一天(new Date()))))();
    if (!r.成) return 停(`当场取汇率没取到（${r.原因 ?? "没给原因"}，${r.毫秒} 毫秒）。按 E-1492 先不开这一项，报 Even`);
    话.push(`当场取汇率：成功，${r.毫秒} 毫秒`);
  }
  if (k === "finance-proof" && 缺率) 话.push(`提醒：有 ${缺率} 笔外币回款没有汇率，要先补汇率，财务才确认得了`);
  if (k === "finance-proof" && !回款汇率开着()) 话.push("提醒：回款汇率没开，以后记的外币回款没有汇率也确认得了，确认后汇率就锁住");
  const 前面没开 = 开关们.slice(0, 开关们.indexOf(项)).filter((x) => !x.生效()).map((x) => x.名);
  if (前面没开.length) 话.push(`提醒：排在前面的「${前面没开.join("」「")}」还没开，确认是有意跳过`);
  话.push(`${项.名}：${值话(前)} → true`);
  if (!o.写) return 好(false, ...话, "只看，没写（真写要带 CONFIRM=yes）");
  if (!o.已备份) return 停("没写备份编号（--已备份）：先做整库备份");

  const 没写 = await 写一笔(k, "true", {
    summary: `打开${项.名}（服务方代开，依据 ${o.依据}）`,
    detail: { 来源, 动作: "打开", 键: 库键(k), 前, 后: "true", 依据: o.依据, 已备份: o.已备份 },
  }, (行) => ((行?.value ?? null) === 前 ? null : `${项.名}：刚被别人改过（${值话(前)} → ${值话(行?.value ?? null)}），先查清再跑`));
  if (没写) return 没写;
  const 后 = await 原文(库键(k));
  if (后 !== "true" || !项.生效()) return 坏(...话, `读回不对：库里 ${值话(后)}，生效 ${项.生效() ? "是" : "否"}`);
  话.push("读回：库里 true，已生效；操作日志已记");
  if (k === "multi-contract") 话.push("下一步：等 10 秒、刷新一次页面，再跑合同带入（ent-contract-seed）；没带入前项目上的合同金额还能改");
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

  const 原 = 详.前;
  const 没写 = await 写一笔(k, 原, {
    summary: `撤回${项.名}，回到打开前（服务方代撤）`,
    detail: { 来源, 动作: "撤回", 键: 库键(k), 前: "true", 后: 原, 撤的日志: 志.id, 已备份: o.已备份 },
  }, (今, 近) => (今?.value === "true" && 今.updatedAt <= 志.at && 近 === 志.id ? null : `${项.名}：刚被别人改过（现在 ${值话(今?.value ?? null)}），不撤`));
  if (没写) return 没写;
  const 后 = await 原文(库键(k));
  if (后 !== 原 || 项.生效()) return 坏(...话, `读回不对：库里 ${值话(后)}，生效 ${项.生效() ? "是" : "否"}`);
  return 好(true, ...话, `读回：${值话(后)}，已不生效；操作日志已记`);
}
