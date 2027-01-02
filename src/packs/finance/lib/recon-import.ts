/**
 * 核对表导入 · 比对（T-0576；Even E-1425 / E-1436 / E-1492）。服务端专用，页面（T-0611）和脚本都调这里。**这里只出计划，不写库**；写和撤在 recon-batch.ts。
 *   - 谁能用：能导核对表、且能填结算（系统管理员 + 名单里的财务）；切换视图里拒。
 *   - 系统现值用导出同一个取数（取核对行们）；原 = 表里白底、新 = 改成格、现 = 系统现值：
 *       现 = 新 → 已经是这个数；现 = 原 → 要写；都不是 → 以系统为准，不写、列出。
 *     一格依赖的格（金额和它的币种、确认所依据的数）导出后被改过，这一格也算过期：财务核的不是系统现在这一组。
 *   - 有格式错的单整单不写，别的单照写；写函数不许改的那一格不写，列原因。
 *   - 「确认结算」和「已确认单补底价」会当场固定提成：不带 带确认 时一律暂缓，只列出；会固定几单照 固定实际提成 同一个判断（算固定）数。
 *   - 外币结算没有赢单日汇率：知道哪天进的订单 = 写之前自动取；不知道 = 这一单不写，先在项目里补。
 */
import { 读项目, 读附件, 事务里读 } from "@/lib/pack-read";
import { createHash } from "node:crypto";
import { 包库 } from "@/lib/pack-db";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能填结算, 是系统管理员, type 谁 } from "@/lib/biz-core/permissions";
import { 视图外部拒 } from "@/lib/biz-core/view-as";
import { 分段查 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import { 本人填过底价话 } from "@/lib/project-core/settle-words";
import { 财务能写底价, 算固定 } from "@/packs/finance/lib/commission-db";
import { 补齐不固定提示 } from "@/packs/finance/lib/recon-formula-note";
import type { 公式项目改 } from "@/packs/finance/lib/commission-formula-calc";
import { 赢单日 } from "@/packs/finance/lib/order-fx-db";
import { 规整合同 } from "@/lib/project-core/contracts";
import { 多合同开着 } from "@/lib/project-core/contracts-switch";
import { 项目钱要走改合同, 要走改合同话 } from "@/packs/finance/lib/board/change-guard";
import { 签订合同已完成 } from "@/lib/project-core/nodes";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 已成交条件 } from "@/packs/finance/lib/invoice-list";
import { 开票按金额开着 } from "@/packs/finance/lib/invoiced-state";
import { 平台单们 } from "@/packs/finance/lib/board/platform-show";
import { 规整回款 } from "@/packs/finance/lib/payment-db";
import { 回款汇率开着 } from "@/lib/project-core/payment-fx-switch";
import { 项目成交钱改成 } from "@/lib/project/profile-rules";
import { 发票作废原因选项 } from "@/lib/project-core/proof-card";
import { 凭证开着, 口径 } from "@/lib/project-core/proof-switch";
import { 其他原因前缀, 发票已作废话, 已确认锁住话, 确认后不能改话, 确认后能改发票, 结算确认后不能改发票话, 规整发票, 规整原因 } from "@/lib/project-core/proof-rules";
import { 看得到底价 } from "@/packs/finance/lib/settle-card";
import { 结算底价名 } from "@/lib/project-core/settle-names";
import { 能导核对表, 取核对行们, type 核对行们 } from "@/packs/finance/lib/recon-export";
import { 作废字, 备注头, 已确认字, 底价头们, 底价币种头, 核对列们, 校验头, 编号头, 行校验of, 规整文字, 订单编号头, 页名, 改成, type 格值, type 数据页, 手续费头, 规整数字, type 表版本 } from "@/packs/finance/lib/recon-sheet";
import { 可填列们, 数据页们, 规整格, 认改成格, type 读到的表 } from "@/packs/finance/lib/recon-read";

const prisma = 包库("财务");

export { 读核对表 } from "@/packs/finance/lib/recon-read";

export type 格结果 = "要写" | "已是" | "以系统为准" | "不写" | "暂缓";
export type 计划格 = {
  页: 数据页; 行号: number; 行编号: string; 订单编号: string; 字段: string;
  /** 表里白底的值、系统现值：规整过的字，空 = "" */ 原: string; 现: string;
  /** 财务填的：金额、汇率是数，其余是字；格式认不出 = null（原文不带出来） */ 新: string | number | null;
  结果: 格结果; 因?: string;
};
export type 核对计划 = {
  ok: true; 版本: 表版本; 指纹: string;
  格们: 计划格[];
  整行不写: { 页: 数据页; 行号: number; 行编号: string; 因: string }[];
  /** 作废用掉的不在内；文字可能有客户名，只给页面上有权的人看，不进日志、不落盘 */
  备注们: { 页: 数据页; 行号: number; 订单编号: string; 文字: string }[];
  /** 发票、合同作废的原因（规整过，照它写库）：键 = 页:行编号 */
  作废原因: Record<string, string>;
  提示: string[];
  /** 这次要写、但提成已固定不随它变的单 */
  提成已固定: string[];
  /** 确认结算、已确认单补底价（要写的和暂缓的都算）那一刻会当场固定提成的单；不会固定的按原因数单数 */
  会固定: string[]; 不固定: Record<string, number>;
  /** 会固定 里还缺赢单日汇率、写之前才自动取的那几单：取到才固定，取不到这一单不写也不固定 */
  取到汇率后会固定: string[];
  /** 外币结算、项目里还没有这个币种的赢单日汇率：日 = 进订单那天（写之前按它自动取），空 = 不知道哪天，这一单不写 */
  外币缺汇率: { 订单编号: string; 币种: string; 日: string | null }[];
  计数: Record<格结果, number> & { 单: number };
};
export type 比对结果 = 核对计划 | { ok: false; error: string };

export const 不能导入话 = "只有系统管理员和名单里的财务能导入核对表";
export const 首批不确认话 = "确认结算这次先不写，等提成核完";
export const 首批不补底价话 = "结算已确认的单补底价会当场固定提成，这次先不写";
export const 白底改过话 = "白底的格被改过，请在旁边「改成」里填";
export const 整单不写话 = "这一单有格式不对的格，改好再导";
export const 撤销再改话 = "结算已确认，要改先由系统管理员撤销确认";
export const 去合同明细话 = "这一单录了合同，请在「合同明细」里改";
export const 作废要原因话 = "作废要在备注里写原因";
const 先填结算话 = "先填结算金额";
export const 平台单开票不写话 = "平台单按批次开票，这一格没写";
export const 没取到汇率不固定话 = "写入时没取到赢单日汇率，这一单没写";
export const 外币缺汇率话 = "外币结算没有汇率：先在项目里补赢单日汇率再导";

/** 一格依据的别的格：它们在导出后被改过，这一格也不能写。头一次填时自己的币种格是空的，比不出变化：已开票金额、没结算时的底价按合同币种记，要连合同币种一起比 */
const 依据: Record<数据页, Record<string, readonly string[]>> = {
  主表: {
    合同金额: ["合同币种"], 合同币种: ["合同金额"], 居间费: ["合同币种"], 可开票金额: ["合同币种"],
    结算金额: ["结算币种"], 结算币种: ["结算金额"], [结算底价名]: [底价币种头, "结算币种", "合同币种"], 已开票金额: ["已开票币种", "合同币种"],
    结算确认状态: ["结算金额", "结算币种", 结算底价名, 底价币种头],
  },
  回款: { 回款金额: ["回款币种"], 回款币种: ["回款金额"], 汇率: ["回款币种", "回款日期"], 财务确认: ["回款日期", "回款金额", "回款币种", "汇率"] },
  发票: { 发票金额: ["发票币种"], 发票币种: ["发票金额"], 状态: ["发票号码", "开票日期", "发票金额", "发票币种"] },
  合同: { 合同金额: ["合同币种"], 合同币种: ["合同金额"], 状态: ["合同号", "合同类型", "合同金额", "合同币种"] },
};

const 单选 = {
  id: true, ownerId: true, phase: true, node: true, currency: true, result: true, dealDemand: true, contractAmount: true, contractCurrency: true, depositAmount: true, depositCurrency: true, brokerFee: true, otherFee: true,
  settleAmount: true, settleCurrency: true, settleStatus: true, invoiced: true, invoicedAmount: true, invoiceAmountOverride: true,
} as const;

/** 能不能用：不能 = 回一句话 */
export async function 导入拒(me: 谁): Promise<string | null> {
  const 视 = await 视图外部拒();
  if (视) return 视.error;
  return (await 能导核对表(me)) && 能填结算(me, await 权限组织()) ? null : 不能导入话;
}

export type 比对选项 = { /** 确认结算、已确认单补底价也写（会当场固定提成） */ 带确认?: boolean };
/** 比对时先读下来的库里原样（写之前拿它核有没有人改过）：比 系统现值 先读，中间有人改 = 写的时候对不上、跳过，不会漏 */
export type 原行们 = Awaited<ReturnType<typeof 读原行>>;
const 按号 = <T extends { id: string }>(们: T[]) => new Map(们.map((x) => [x.id, x]));
async function 读原行(ids: readonly string[]) {
  return 看全部(async () => ({
    项目: 按号(await 分段查(ids, (s) => 读项目("财务").project.findMany({ where: { AND: [已成交条件, { id: { in: s } }] }, select: 单选 }))),
    提成: new Map((await 分段查(ids, (s) => prisma.entCommission.findMany({ where: { projectId: { in: s } } }))).map((c) => [c.projectId, c])),
    回款: 按号(await 分段查(ids, (s) => prisma.entProjectPayment.findMany({ where: { projectId: { in: s } } }))),
    发票: 按号(await 分段查(ids, (s) => prisma.entProjectInvoice.findMany({ where: { projectId: { in: s } } }))),
    合同: 按号(await 分段查(ids, (s) => 事务里读("财务", "金额", prisma).entProjectContract.findMany({ where: { projectId: { in: s } } }))),
    汇率: new Set((await 分段查(ids, (s) => prisma.entProjectFx.findMany({ where: { projectId: { in: s }, rate: { not: null } }, select: { projectId: true, currency: true } }))).map((x) => `${x.projectId} ${x.currency}`)),
  }));
}

export async function 比对核对表(me: 谁, 表: 读到的表, 现在: Date = new Date(), 选项: 比对选项 = {}): Promise<比对结果> {
  const r = await 比对带原行(me, 表, 现在, 选项);
  return r.ok ? r.计划 : r;
}

export async function 比对带原行(me: 谁, 表: 读到的表, 现在: Date = new Date(), 选项: 比对选项 = {}): Promise<{ ok: true; 计划: 核对计划; 原行: 原行们 } | { ok: false; error: string }> {
  const 挡 = await 导入拒(me);
  if (挡) return { ok: false, error: 挡 };
  const org = await 权限组织();
  const 看底价 = 看得到底价(me, org);
  const 多合同 = 多合同开着(), 凭证 = 凭证开着(), 汇率开 = 回款汇率开着(), 按金额 = 开票按金额开着();
  const 格们: 计划格[] = [], 整行不写: 核对计划["整行不写"] = [], 备注们: 核对计划["备注们"] = [], 提示 = [...表.提示];
  const 作废原因: Record<string, string> = {};

  // 一、挑出填了东西的行；白底被改过、没有编号的整行不写
  type 填行 = { 页: 数据页; 行号: number; 行编号: string; 订单编号: string; 值: Record<string, string>; 填: { 头: string; 改头: string }[] };
  const 填行们: 填行[] = [];
  for (const 页 of 数据页们) {
    const 有底价 = 看底价 && 表.含底价;
    const 列 = 可填列们(页).filter((c) => (有底价 || !底价头们.includes(c.头)) && (c.头 !== "状态" || 表.版本 >= 2));
    for (const { 行号, 值 } of 表.页们[页]) {
      const 行编号 = 规整文字(值[编号头]), 订单编号 = 页 === "主表" ? 行编号 : 规整文字(值[订单编号头]);
      const 文字 = 规整文字(值[备注头]);
      if (文字) 备注们.push({ 页, 行号, 订单编号, 文字 });
      const 不写 = (因: string) => 整行不写.push({ 页, 行号, 行编号, 因 });
      if (!行编号 || (页 !== "主表" && !订单编号)) { 不写("没有系统编号：系统里没有的请写在主表的备注里"); continue; }
      if (行校验of(页, 值) !== 规整文字(值[校验头])) { 不写(白底改过话); continue; }
      const 填 = 列.filter((c) => 规整文字(值[c.改头]) !== "");
      if (!填.length) continue;
      if (填.length > 1 && 填.some((c) => c.头 === "状态")) { 不写("同一行又填作废又改别的格，只能选一样"); continue; }
      填行们.push({ 页, 行号, 行编号, 订单编号, 值, 填 });
    }
  }

  // 银行手续费这一列只给看：和系统里记的不一样就提示，这一行别的格照常（T-1649；版本 1、2 的表没有这一列）
  const 费行 = 表.页们.回款.filter((r) => r.值[手续费头] !== undefined && 规整文字(r.值[编号头]));
  const 记费 = new Map((await 分段查(费行.map((r) => 规整文字(r.值[编号头])), (s) => prisma.entProjectPayment.findMany({ where: { id: { in: s } }, select: { id: true, bankFee: true } }))).map((x) => [x.id, x.bankFee]));
  for (const { 行号, 值 } of 费行) {
    const 号 = 规整文字(值[编号头]);
    if (!记费.has(号)) continue;
    const 现 = 财务板块开着() && 记费.get(号) ? Math.round(记费.get(号)! * 100) / 100 : null;
    if (规整数字(值[手续费头]) !== 规整数字(现)) 提示.push(`「${页名.回款}」第 ${行号} 行的银行手续费和系统里记的不一样：这一列不能从表里改，要改请到项目页`);
  }

  // 二、只取填了东西的那些单的现值（和导出同一份取数）
  const 要 = [...new Set(填行们.map((r) => r.订单编号))];
  const 原行 = await 读原行(要);
  const { 项目: 单们, 提成: 底价行, 回款: 款行, 发票: 票行 } = 原行;
  const ids = 要.filter((id) => 单们.has(id));
  const 现行: 核对行们 = await 取核对行们(me, org, ids, 现在);
  const 现表 = Object.fromEntries(数据页们.map((页) => [页, new Map(现行[页].map((r) => [String(r[编号头]), r]))])) as Record<数据页, Map<string, Record<string, 格值>>>;
  const 凭证数 = new Map((await 分段查(填行们.filter((r) => r.页 === "回款").map((r) => r.行编号), (s) => 读附件("财务").attachment.groupBy({ by: ["paymentId"], where: { paymentId: { in: s }, returnedAt: null }, _count: { _all: true } }))).map((c) => [c.paymentId, c._count._all]));
  const 有合同行 = new Set([...原行.合同.values()].map((c) => c.projectId));
  const 有票单 = new Set([...票行.values()].map((x) => x.projectId)); // 有过发票（含全作废）= 已开票金额跟发票走

  // 三、逐格判：格式 → 过期 → 要写
  const 错单 = new Set<string>(), 外币缺汇率: 核对计划["外币缺汇率"] = [];
  const 行格 = new Map<填行, 计划格[]>();
  const 平台 = await 平台单们(ids); // 平台单的开票记在结算批次上（T-1056）；开关关着是空的
  for (const r of 填行们) {
    const 现 = 现表[r.页].get(r.行编号);
    const 不写 = (因: string) => 整行不写.push({ 页: r.页, 行号: r.行号, 行编号: r.行编号, 因 });
    if (!单们.has(r.订单编号)) { 不写("这个订单不在了，或者已经不在「开票」页的范围里"); continue; }
    if ((r.页 === "合同" && !多合同) || (r.页 === "发票" && !凭证) || (r.页 === "回款" && !凭证)) { 不写(`对应的开关没打开，「${页名[r.页]}」这一页不写`); continue; }
    if (!现) { 不写("系统里找不到这一行"); continue; }
    if (r.页 !== "主表" && String(现[订单编号头]) !== r.订单编号) { 不写("这一行的订单编号和系统里的对不上"); continue; }
    const 列of = new Map(核对列们[r.页].map((c) => [c.头, c]));
    const 原of = (头: string) => 规整格(列of.get(头)!, r.值[头]), 现of = (头: string) => 规整格(列of.get(头)!, 现[头]);
    const 认 = new Map(r.填.map((c) => [c.头, 认改成格(c.头, 列of.get(c.改头)!, r.值[c.改头])]));
    const 新字 = (头: string) => { const x = 认.get(头); return x?.ok ? 规整格(列of.get(头)!, x.值) : null; };
    /** 以前导出的表：合同金额、居间费、可开票金额全空的单，合同币种留空。这三格现在还是空的，就不算改过 */
    const 旧空币 = (头: string) => r.页 === "主表" && 头 === "合同币种" && 原of(头) === "" && ["合同金额", "居间费", "可开票金额"].every((k) => 现of(k) === "");
    const 改过 = (头: string) => 现of(头) !== 原of(头) && !旧空币(头);
    /** 财务确认有三种写法，系统里都是「已确认」 */
    const 就是现值 = (头: string) => { const n = 新字(头); return n !== null && (n === 现of(头) || (头 === "财务确认" && 现of(头) === 已确认字)); };
    const 出 = r.填.map(({ 头 }): 计划格 => {
      const x = 认.get(头)!;
      const 底 = { 页: r.页, 行号: r.行号, 行编号: r.行编号, 订单编号: r.订单编号, 字段: 头, 原: 原of(头), 现: 现of(头), 新: x.ok ? x.值 : null };
      if (r.页 === "主表" && 头 === "已开票金额" && 平台.has(r.订单编号)) return { ...底, 结果: "不写", 因: 平台单开票不写话 }; // 只这一格不写，不带累整单
      if (!x.ok) { 错单.add(r.订单编号); return { ...底, 结果: "不写", 因: x.因 }; }
      if (头 === 结算底价名 && x.值 === 0) { 错单.add(r.订单编号); return { ...底, 结果: "不写", 因: "底价要大于 0，没有底价就空着" }; }
      if (就是现值(头)) return { ...底, 结果: "已是" };
      if (改过(头)) return { ...底, 结果: "以系统为准", 因: "导出后系统里改过" };
      const 变 = (依据[r.页][头] ?? []).find((k) => 列of.has(k) && r.值[k] !== undefined && 改过(k) && !就是现值(k));
      if (变) return { ...底, 结果: "以系统为准", 因: `导出后系统里的「${变}」改过` };
      return { ...底, 结果: "要写" };
    });
    行格.set(r, 出);
    格们.push(...出);
  }

  // 四、写函数不许改的，先在这里列出来（写的时候写函数还会再判一遍）
  for (const [r, 出] of 行格) {
    const p = 单们.get(r.订单编号)!, 现 = 现表[r.页].get(r.行编号)!, 底 = 底价行.get(p.id);
    const 取 = (头: string) => 出.find((g) => g.字段 === 头 && g.结果 === "要写");
    const 停 = (g: 计划格 | undefined, 因: string, 结果: 格结果 = "不写") => { if (g?.结果 === "要写") { g.结果 = 结果; g.因 = 因; } };
    const 全停 = (因: string) => 出.forEach((g) => 停(g, 因));
    /** 写完之后这一格会是什么：要写的取新值，其余取现值 */
    const 后 = (头: string): 格值 => 取(头)?.新 ?? 现[头] ?? null;
    const 已确认 = p.settleStatus === 已确认字;
    // 签订合同完成后合同金额走「发起变更」（T-1056）：有合同行的单，合同页改金额 / 币种、作废都会改合计
    if (r.页 === "合同" && 财务板块开着() && 签订合同已完成(p)) for (const k of ["合同金额", "合同币种", "状态"]) 停(取(k), 要走改合同话);
    if (r.页 === "主表") {
      if (多合同 && 有合同行.has(p.id)) for (const k of ["合同金额", "合同币种"]) 停(取(k), 去合同明细话);
      if (取("合同币种") && 后("合同金额") === null) 停(取("合同币种"), "先填合同金额");
      const 挡改 = 项目钱要走改合同(p, { contractAmount: 后("合同金额") === null ? null : Number(后("合同金额")), contractCurrency: (取("合同币种")?.新 as string | undefined) ?? p.contractCurrency }, !!(取("合同金额") || 取("合同币种")));
      if (挡改) for (const k of ["合同金额", "合同币种"]) 停(取(k), 挡改);
      if (取("合同金额") || 取("合同币种") || 取("居间费")) {
        const 钱 = 项目成交钱改成({ ...(取("合同金额") ? { contractAmount: 取("合同金额")!.新 } : {}), ...(取("合同币种") ? { contractCurrency: 取("合同币种")!.新 } : {}), ...(取("居间费") ? { brokerFee: 取("居间费")!.新 } : {}) }, p);
        if (!钱.ok) for (const k of ["合同金额", "合同币种", "居间费"]) 停(取(k), 钱.error);
      }
      if (已确认) for (const k of ["结算金额", "结算币种"]) 停(取(k), 撤销再改话);
      const 结 = 取("结算金额");
      if (结 && Number(结.新) <= 0) { 停(结, "结算金额要大于 0"); 停(取("结算币种"), "结算金额要大于 0"); }
      if (结?.结果 === "要写" && 后("结算币种") === null) 停(结, "结算币种也要填");
      if (后("结算金额") === null) { 停(取("结算币种"), 先填结算话); 停(取("已开票金额"), 先填结算话); 停(取("结算确认状态"), 先填结算话); }
      const 底格 = 取(结算底价名);
      if (底格) {
        if (Number(底格.新) < 0) 停(底格, "底价要大于 0");
        else if (底?.fixedAt) 停(底格, 撤销再改话);
        else if (me.id !== p.ownerId && !(await 看全部(() => 财务能写底价(包库("财务"), p.ownerId, 底, org)))) 停(底格, 本人填过底价话);
        else if (已确认 && !选项.带确认) 停(底格, 首批不补底价话, "暂缓");
      }
      if (凭证 && 有票单.has(p.id)) 停(取("已开票金额"), "这一单录了发票，已开票金额跟发票走，请在「发票明细」里改");
      if (取("已开票金额") && Number(取("已开票金额")!.新) <= 0) 停(取("已开票金额"), "已开票金额要大于 0");
      // 可开票金额没手改过时是按合同金额、居间费算的：同一次又改这两格，写完它就变了，现在正好相等也要写成手改的数
      const 可开 = 出.find((g) => g.字段 === "可开票金额");
      if (可开?.结果 === "已是" && p.invoiceAmountOverride !== 可开.新 && 连带改合同(r, 取)) 可开.结果 = "要写";
      if (取("可开票金额")) {
        if (Number(可开!.新) < 0) 停(可开, "可开票金额不能是负数");
        if (按金额 ? Number(现.已开票金额 ?? 0) > 0 || 取("已开票金额") : p.invoiced) 停(可开, "这一单已经开过票，可开票金额不能再改");
      }
      // 这一行的结算、底价有一格写不成：确认的就不是财务核的那一组，不确认
      if (出.some((g) => [...结算格们, 结算底价名].includes(g.字段) && (g.结果 === "不写" || g.结果 === "以系统为准"))) 停(取("结算确认状态"), 结算没写成不确认话);
      const 结币 = 后("结算币种") as string | null;
      const 写结算 = !已确认 && 后("结算金额") !== null && [...结算格们, 结算底价名, "已开票金额"].some((k) => 取(k));
      if (汇率开 && 结币 && 结币 !== "CNY" && (写结算 || 取("结算确认状态")) && !原行.汇率.has(`${p.id} ${结币}`)) {
        // 只填确认、没动结算金额的也一样：知道哪天就自动取（确认那一步同事务先落汇率再确认），不知道就拒
        const 日 = await 看全部(() => 赢单日(包库("财务"), p.id));
        外币缺汇率.push({ 订单编号: p.id, 币种: 结币, 日 });
        if (!写结算 && 日 === null) 停(取("结算确认状态"), 外币缺汇率话);
      }
      if (!选项.带确认) 停(取("结算确认状态"), 首批不确认话, "暂缓");
    } else if (r.页 === "回款") {
      if (款行.get(r.行编号)?.confirmedAt) { 全停(已确认锁住话); continue; }
      if (!汇率开) 停(取("汇率"), "「回款汇率」没打开，汇率不写");
      if (后("回款币种") === "CNY") 停(取("汇率"), "人民币不用填汇率");
      const 查 = 规整回款({ paidAt: 后("回款日期"), currency: 后("回款币种"), amount: 后("回款金额") });
      if ("error" in 查) { 全停(查.error); continue; }
      const 确 = 取("财务确认");
      if (确 && 确.新 === 已确认字 && !凭证数.get(r.行编号)) 停(确, "没有凭证：请选「已确认（现金，没有凭证）」或「已确认（凭证后补）」");
      // 币种换成别的外币、没填新汇率：写的时候会重取，这里不拦
      if (确 && 汇率开 && 后("回款币种") !== "CNY" && !取("回款币种") && 后("汇率") === null) 停(确, "外币回款还没有汇率，先补汇率再确认");
    } else if (r.页 === "发票") {
      const 票 = 票行.get(r.行编号)!;
      if (票.voidedAt) { 全停(发票已作废话); continue; }
      if (!确认后能改发票({ 结算已确认: 已确认, 系统管理员: 是系统管理员(me, org) }, 口径.确认后财务能改已开票)) { 全停(结算确认后不能改发票话); continue; }
      if (取("状态")) {
        const 说 = 规整文字(r.值[备注头]);
        const 判 = 规整原因((发票作废原因选项 as readonly string[]).includes(说) || 说.startsWith(其他原因前缀) ? 说 : `${其他原因前缀}${说}`, 发票作废原因选项);
        if (!说) 停(取("状态"), 作废要原因话);
        else if (!判.ok) 停(取("状态"), "作废原因最多 50 个字");
        else 作废原因[`发票:${r.行编号}`] = 判.值;
        continue;
      }
      if (已确认) { 全停(确认后不能改话); continue; }
      const 查 = 规整发票({ amount: 后("发票金额"), currency: 后("发票币种"), invoiceDate: 后("开票日期"), invoiceNo: 后("发票号码"), orderCount: 票.orderCount, invoiceTotal: 票.invoiceTotal, red: (票.amount ?? 0) < 0 }, p.contractCurrency || p.currency, 口径.发票录金额, 财务板块开着());
      if ("error" in 查) 全停(查.error);
    } else {
      if (现.状态 === 作废字) { 全停("作废的合同不能改"); continue; }
      if (取("状态")) {
        const 说 = 规整文字(r.值[备注头]);
        if (说) 作废原因[`合同:${r.行编号}`] = 说; else 停(取("状态"), 作废要原因话);
        continue;
      }
      const 查 = 规整合同({ contractNo: 后("合同号"), kind: 后("合同类型"), amount: 后("合同金额"), currency: 后("合同币种") });
      if ("error" in 查) 全停(查.error);
      else if (查.amount === 0 && Number(现["合同金额"]) !== 0) 全停("合同金额要填，不能是 0");
    }
  }
  /** 这一单这次还会改到合同金额或居间费（主表的，或合同明细的） */
  function 连带改合同(r: 填行, 取: (头: string) => 计划格 | undefined): boolean {
    return !!(取("合同金额") || 取("合同币种") || 取("居间费")) || 格们.some((g) => g.页 === "合同" && g.订单编号 === r.订单编号 && g.结果 === "要写");
  }

  // 五、有格式错的单、外币结算取不到汇率的单整单不写
  整单停(格们, new Set(外币缺汇率.filter((x) => x.日 === null && 格们.some((g) => g.订单编号 === x.订单编号 && 要汇率的格(g) && g.字段 !== "结算确认状态")).map((x) => x.订单编号)), 外币缺汇率话);
  整单停(格们, 错单, 整单不写话);

  /** 按公式提成的单还要看合同金额、居间费、可开票金额（T-0699）：给出这一次写完之后的数。可开票金额写在补底价之后、确认之前，只补底价时用不上新的 */
  function 公式项目改of(r: 填行, 有: (头: string) => 计划格 | undefined): 公式项目改 {
    const 值 = (头: string) => { const g = 有(头); return g?.结果 === "要写" ? g.新 : undefined; };
    const p = 单们.get(r.订单编号)!, 合同额 = 值("合同金额"), 合同币 = 值("合同币种"), 居间 = 值("居间费"), 可开 = 有("结算确认状态") ? 值("可开票金额") : undefined;
    const 改合同格 = 格们.filter((g) => g.页 === "合同" && g.订单编号 === p.id && g.结果 === "要写");
    const 合同行 = 改合同格.length ? [...原行.合同.values()].filter((c) => c.projectId === p.id).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1)).map((c) => {
      const 新 = new Map(改合同格.filter((g) => g.行编号 === c.id).map((g) => [g.字段, g.新]));
      return { ...c, status: 新.has("状态") ? "作废" : c.status, amount: (新.get("合同金额") as number | undefined) ?? c.amount, currency: (新.get("合同币种") as string | undefined) ?? c.currency };
    }) : undefined;
    return {
      ...(合同额 !== undefined ? { contractAmount: 合同额 as number, contractCurrency: p.contractCurrency || p.currency } : {}), ...(合同币 !== undefined ? { contractCurrency: 合同币 as string } : {}),
      ...(居间 !== undefined ? { brokerFee: 居间 as number } : {}), ...(可开 !== undefined ? { invoiceAmountOverride: 可开 as number } : {}), ...(合同行 ? { 合同行 } : {}),
    };
  }

  // 六、确认和补底价那一刻会不会固定提成：和真的写的时候同一个判断，按写完之后的数算
  const 会固定: string[] = [], 取到汇率后会固定: string[] = [], 不固定: Record<string, number> = {};
  const 待取 = new Map(外币缺汇率.filter((x) => x.日 !== null).map((x) => [x.订单编号, x.币种]));
  for (const [r, 出] of 行格) {
    if (r.页 !== "主表") continue;
    const 有 = (头: string) => 出.find((g) => g.字段 === 头 && (g.结果 === "要写" || g.结果 === "暂缓"));
    const p = 单们.get(r.订单编号)!, 底 = 底价行.get(p.id), 底格 = 有(结算底价名);
    if (!有("结算确认状态") && !(底格 && p.settleStatus === 已确认字)) continue;
    const 币 = (有("结算币种")?.新 as string | undefined) ?? p.settleCurrency ?? p.currency;
    const f = await 看全部(() => 算固定(包库("财务"), p.id, 现在, {
      settleAmount: (有("结算金额")?.新 as number | undefined) ?? p.settleAmount, settleCurrency: 币,
      basePrice: (底格?.新 as number | undefined) ?? 底?.basePrice ?? null, basePriceCurrency: 底格 ? 币 : 底?.basePriceCurrency ?? null,
      会取汇率: 待取.get(p.id) ?? null, 项目改: 公式项目改of(r, 有),
    }, undefined, !!有("结算确认状态")));
    if ("数据" in f) { 会固定.push(p.id); if (待取.has(p.id)) 取到汇率后会固定.push(p.id); }
    else 不固定[f.因] = (不固定[f.因] ?? 0) + 1;
  }

  const 写格 = 格们.filter((g) => g.结果 === "要写");
  提示.push(...await 补齐不固定提示(写格, 单们, (id) => !!底价行.get(id)?.fixedAt || (!!选项.带确认 && 会固定.includes(id))));
  for (const k of Object.keys(作废原因)) if (!写格.some((g) => g.字段 === "状态" && `${g.页}:${g.行编号}` === k)) delete 作废原因[k];
  const 用掉 = new Set(写格.filter((g) => g.字段 === "状态").map((g) => `${g.页}:${g.行号}`));
  const 计数 = { 要写: 0, 已是: 0, 以系统为准: 0, 不写: 0, 暂缓: 0, 单: new Set(写格.map((g) => g.订单编号)).size };
  for (const g of 格们) 计数[g.结果]++;
  const 计划: 核对计划 = {
    ok: true, 版本: 表.版本, 格们, 整行不写, 作废原因, 提示, 计数, 会固定, 取到汇率后会固定, 不固定, 外币缺汇率,
    备注们: 备注们.filter((b) => !用掉.has(`${b.页}:${b.行号}`)),
    提成已固定: [...new Set(写格.map((g) => g.订单编号))].filter((id) => 底价行.get(id)?.fixedAt),
    // 会当场固定提成的单也算进去：预演后有人配了比例，格没变也要重看（不带确认时一单都不固定，不算）
    指纹: createHash("sha256").update(JSON.stringify([写格.map(格键).sort(), Object.entries(作废原因).sort(), 选项.带确认 ? [...会固定].sort() : []])).digest("hex").slice(0, 16),
  };
  return { ok: true, 计划, 原行 };
}

/** 填了但不写的格（以系统为准、不写、暂缓；已经是这个数的不算）和整行没收的行。预览和写完都从这里数 */
export const 没写的 = (计: 核对计划) => ({ 格们: 计.格们.filter((g) => g.结果 !== "要写" && g.结果 !== "已是"), 行们: 计.整行不写 });

/** 一格「从多少改成多少」：指纹用它；页面把给财务看过的那些带回来，写的时候只写看过的 */
export const 格键 = (g: 计划格): string => [g.页, g.行编号, g.字段, g.现, g.新].join("\u0000");
/** 只留给人看过的：没看过的「要写」退掉；同一行靠它的格（金额和它的币种、依据它的确认）跟着退，一直退到没有为止，不会只写一半 */
export function 退没看过(格们: 计划格[], 看过: ReadonlySet<string>): void {
  const 退 = 格们.filter((g) => g.结果 === "要写" && !看过.has(格键(g)));
  for (const g of 退) { g.结果 = "以系统为准"; g.因 = "预览之后系统里改过，请重新预览"; }
  for (const x of 退) for (const g of 格们) { // 退 边走边加长
    if (g.结果 !== "要写" || g.页 !== x.页 || g.行编号 !== x.行编号 || !依据[g.页][g.字段]?.includes(x.字段)) continue;
    g.结果 = "以系统为准"; g.因 = `预览之后系统里的「${x.字段}」改过，请重新预览`;
    退.push(g);
  }
}
const 结算格们: readonly string[] = ["结算金额", "结算币种"];
/** 这一格要写、写它得先有赢单日汇率（外币结算时）：填结算那几格和确认 */
export const 要汇率的格 = (g: 计划格): boolean => g.页 === "主表" && g.结果 === "要写" && [...结算格们, 结算底价名, "已开票金额", "结算确认状态"].includes(g.字段);
export const 结算没写成不确认话 = "同一行的结算金额、币种或底价没写成，先不确认";
function 整单停(格们: 计划格[], 单: ReadonlySet<string>, 因: string): void {
  for (const g of 格们) if (单.has(g.订单编号) && (g.结果 === "要写" || g.结果 === "暂缓")) { g.结果 = "不写"; g.因 = 因; }
}

/** 这次真要去取、或要人补汇率的单：确认暂缓、又没别的格要用汇率的，不取也不拦，就不说「自动取」 */
export const 要说的缺汇率 = (计: Pick<核对计划, "外币缺汇率" | "格们">) => 计.外币缺汇率.filter((x) => x.日 === null || 计.格们.some((g) => g.订单编号 === x.订单编号 && 要汇率的格(g)));

/** 能落盘、能打在屏幕上的样子：只有编号、字段名、数目和原因，没有金额、名字、备注的字 */
export function 计划摘要(计: 核对计划): string[] {
  const 位 = (x: { 页: 数据页; 行号: number }) => `${页名[x.页]} 第 ${x.行号} 行`;
  // 编号是从表里读的，可能被人改成别的字：不像编号的不打出来
  const 号 = (s: string) => (!s ? "没有编号" : /^[\w-]{1,40}$/.test(s) ? s : "编号不对");
  return [
    `表格版本 ${计.版本}；指纹 ${计.指纹}`,
    `要写 ${计.计数.单} 单 ${计.计数.要写} 格；已经是这个数 ${计.计数.已是} 格；以系统为准 ${计.计数.以系统为准} 格；不写 ${计.计数.不写} 格；暂缓 ${计.计数.暂缓} 格；整行不写 ${计.整行不写.length} 行；备注 ${计.备注们.length} 条`,
    ...计.提示,
    ...计.格们.filter((g) => g.结果 !== "已是").map((g) => `${g.结果}｜${位(g)}｜${号(g.行编号)}｜${改成(g.字段)}${g.因 ? `｜${g.因}` : ""}`),
    ...计.整行不写.map((x) => `整行不写｜${位(x)}｜${号(x.行编号)}｜${x.因}`),
    ...计.备注们.map((b) => `有备注｜${位(b)}｜${号(b.订单编号)}`),
    ...(计.会固定.length ? [`${计.格们.some((g) => g.结果 === "暂缓") ? "暂缓的确认、补底价放开后" : "写入后"}会当场固定提成 ${计.会固定.length} 单`] : []),
    ...计.会固定.map((id) => `会固定提成｜${id}${计.取到汇率后会固定.includes(id) ? "｜取到汇率后会固定" : ""}`),
    ...Object.entries(计.不固定).map(([因, n]) => `确认或补底价后不固定提成 ${n} 单｜${因}`),
    ...要说的缺汇率(计).map((x) => `外币结算缺汇率｜${x.订单编号}｜${x.币种}｜${x.日 ? "写之前按进订单那天自动取，取不到这一单不写" : "先在项目里补汇率"}`),
    ...计.提成已固定.map((id) => `提成已固定，不随这次改动变｜${id}`),
  ];
}
