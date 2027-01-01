/**
 * 金额四开关打开前的准备·把现有订单带入合同表（T-0399，1220A）。服务端 / 脚本专用（scripts/ent-contract-seed.ts 调这里），读写库，不要进浏览器包。
 *
 * 为什么要带：多合同开关打开后，没有合同行的项目取项目上那一格（数字不掉），但界面里「合同」卡是空的、销售想补一份补充协议时看不到原合同。
 * 带入 = 把项目上的合同金额写成合同表第一行（主合同、生效、币种 = 合同币种，没有取项目币种），项目上那一格不动。
 * 同口径函数 contracts-db.ts 的 带入现有单合同 只有系统管理员界面外的函数入口、不分阶段、不留来源与清单；本文件是写库脚本用的受控版本，
 * 规则只在这里写一处（那个函数不再有人调用，按 Even「先报再写」的做法，写 c2 一律走本脚本）。
 *
 * 范围（可核的判断，不写死 id、不写死条数；期望条数由调用方给，对不上整批不写）：
 *   带入 = 阶段订单 ∧ 没删 ∧ 合同金额 > 0 ∧ 还没有任何合同行（含作废）∧ 金额是两位小数以内、不超 1e12 ∧ 币种（合同币种，空取项目币种）认得（三位大写、Intl 认得）。
 *   不带但单独列出（待定，默认不带）：商机阶段、线索阶段里有合同金额的（口径没覆盖，等 Even 定）、金额非两位小数、币种不认得、其他阶段。
 *   已删项目不带，只报条数。订单的结局（异常 / 已完成等）不分，一律带：历史单也要在合同卡里有第一行。
 * 来源与操作人：合同 id = 「cseed-」+ 项目 id（一眼认出来源、重复写会撞主键）；createdById = 操作人；每个项目一条 contract-seed 留痕（正文带批次 / 依据前缀，detail 带合同 id、金额、币种、已备份标志）。
 * 顺序（必做）：先在设置页开「财务管理」与「多合同」，紧接着带入。开关关着时项目上的合同金额还能改、不同步合同行，带入的行会过期、开关一开数字就变；
 *   所以 --apply 写之前从库读 enterprise.cap.multi-contract 与 finance-mgmt，两个都 true 才写，否则停（一行不写）。只数（--dry）不受限。
 * 写入：按批（默认 200 个项目一批）各一个事务，每批写完同事务里回读；任一批失败只回滚这一批，已提交的批留着（输出写清写了几批，撤回清单覆盖整个计划，没写到的在撤回时算「合同不在」）。
 *   写前先把整个计划落成撤回清单（权限 600、不覆盖）。幂等：范围条件要求没有合同行，写过的重跑 = 0 条（期望数写 0）。
 * 撤回：只删「合同还在、生效、金额币种和写入时一样、合同号空、项目上只有这一份合同行」的；被改过 / 作废了 / 项目后来又录了别的合同的跳过并分类列出。每个项目一条 contract-seed-revert 留痕。
 * 前后一致：用同一套取数口径（订单展示金额含来源 / 合计金额，合同行走 合计合同）算一遍「不看合同行」（= 关着多合同）和「看合同行」（= 打开后）的各币种合计与逐项目的数 / 币种，
 *   带入的项目差必须为 0：写前按计划模拟一遍（不为 0 就不写），写后按库里真实的行再算一遍。
 * 时间一律由调用方传 现在，不在这里取当下时刻。输出只有条数、项目 id 和金额合计，没有名称、号码。
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync, chmodSync } from "node:fs";
import path from "node:path";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 分段查, 分段写, 分片 } from "@/lib/sql-chunk";
import { 是币种 } from "@/lib/currency";
import { 读库能力开关 } from "@/lib/capability-store";
import { 合计合同, 两位, type 合同行 } from "@/lib/project-core/contracts";
import { 合计金额, 订单展示金额含来源, type 带金额的项目 } from "./order-amount";

export const 带入动作 = "contract-seed";
export const 撤回动作 = "contract-seed-revert";
export const 来源名 = "带入现有单合同";
export const 合同id前缀 = "cseed-";
export const 默认批大小 = 200;
/** 没写 --操作人 时记的人：同补建创建人那个值（不是哪位成员），名字同批量写入前缀里的「执行」 */
export const 系统操作人 = { id: "system", name: "Becky（服务商）" } as const;

export type 操作人 = { id: string; name: string };
export type 留痕写法 = { 加前缀: (summary: string) => string; 加详情: (detail: Record<string, unknown>, 项目id: string) => Record<string, unknown> };

export type 待定原因 = "商机阶段" | "线索阶段" | "其他阶段" | "金额非两位小数或超限" | "币种不认得";
export type 带入行 = { 项目id: string; 合同id: string; 金额: number; 币种: string; 阶段: string; 结局: string | null };
export type 待定行 = { id: string; 原因: 待定原因 };

const 项目选 = {
  id: true, phase: true, result: true, amount: true, currency: true, contractAmount: true, contractCurrency: true, source: true,
  settleAmount: true, settleCurrency: true, settleStatus: true,
} satisfies Prisma.ProjectSelect;
type 项目行 = Prisma.ProjectGetPayload<{ select: typeof 项目选 }>;

type 库 = Pick<Prisma.TransactionClient, "project" | "entProjectContract" | "auditLog">;

const 合同id = (项目id: string) => `${合同id前缀}${项目id}`;
const 分 = (n: number) => Math.round(n * 100);

/** 一行落在哪：带入 或 待定（带原因）。纯判断，范围（合同金额 > 0、没合同行、没删）已由查询保证 */
export function 分类(p: Pick<项目行, "id" | "phase" | "result" | "contractAmount" | "contractCurrency" | "currency">): { 带: 带入行 } | { 待: 待定行 } {
  if (p.phase === "商机") return { 待: { id: p.id, 原因: "商机阶段" } };
  if (p.phase === "线索") return { 待: { id: p.id, 原因: "线索阶段" } };
  if (p.phase !== "订单") return { 待: { id: p.id, 原因: "其他阶段" } };
  const 金额 = p.contractAmount ?? Number.NaN;
  if (!Number.isFinite(金额) || 金额 <= 0 || 金额 > 1e12 || 两位(金额) !== 金额) return { 待: { id: p.id, 原因: "金额非两位小数或超限" } };
  const 币 = p.contractCurrency || p.currency;
  if (!是币种(币)) return { 待: { id: p.id, 原因: "币种不认得" } };
  return { 带: { 项目id: p.id, 合同id: 合同id(p.id), 金额, 币种: 币, 阶段: p.phase, 结局: p.result } };
}

export type 范围结果 = { 带入: 带入行[]; 待定: 待定行[]; 已删跳过: number; 已有合同行项目数: number };

/** 读范围：只读。没删、合同金额 > 0、没有合同行的项目分成 带入 / 待定；已删的只数条数 */
export async function 读范围(db: Pick<Prisma.TransactionClient, "project">): Promise<范围结果> {
  const 条件: Prisma.ProjectWhereInput = { contractAmount: { gt: 0 }, entContracts: { none: {} } };
  const 活 = await 看全部(() => db.project.findMany({ where: { ...条件, deletedAt: null }, select: 项目选, orderBy: { id: "asc" } }));
  const 已删跳过 = await 看已删(() => 看全部(() => db.project.count({ where: { ...条件, deletedAt: { not: null } } })));
  const 已有合同行项目数 = await 看全部(() => db.project.count({ where: { deletedAt: null, entContracts: { some: {} } } }));
  const 带入: 带入行[] = [];
  const 待定: 待定行[] = [];
  for (const p of 活) {
    const r = 分类(p);
    if ("带" in r) 带入.push(r.带); else 待定.push(r.待);
  }
  return { 带入, 待定, 已删跳过, 已有合同行项目数 };
}

export type 数结果 = {
  带入数: number;
  带入按币种: Record<string, { 个数: number; 合计: number }>;
  带入按结局: Record<string, number>;
  待定按原因: Record<string, number>;
  已删跳过: number;
  已有合同行项目数: number;
};
export function 汇总(r: 范围结果): 数结果 {
  const 币: Record<string, { 个数: number; 分: number }> = {};
  const 结局: Record<string, number> = {};
  for (const x of r.带入) {
    (币[x.币种] ??= { 个数: 0, 分: 0 });
    币[x.币种].个数 += 1;
    币[x.币种].分 += 分(x.金额);
    const k = x.结局 ?? "无结局";
    结局[k] = (结局[k] ?? 0) + 1;
  }
  const 待: Record<string, number> = {};
  for (const x of r.待定) 待[x.原因] = (待[x.原因] ?? 0) + 1;
  return {
    带入数: r.带入.length,
    带入按币种: Object.fromEntries(Object.entries(币).map(([k, v]) => [k, { 个数: v.个数, 合计: v.分 / 100 }])),
    带入按结局: 结局, 待定按原因: 待, 已删跳过: r.已删跳过, 已有合同行项目数: r.已有合同行项目数,
  };
}

// ---------------------------------------------------------------- 前后一致性

export type 合计表 = Record<string, number>; // 币种 → 分
export type 对比结果 = {
  结算开: boolean;
  /** 参与对比的项目数（没删；原本就有合同行的项目不参与，它们的数本来就由合同行定） */
  项目数: number;
  排除的原有合同行项目数: number;
  带入项目数: number;
  前: { 展示: 合计表; 合计: 合计表 };
  后: { 展示: 合计表; 合计: 合计表 };
  /** 后 − 前，只列不为 0 的币种 */
  差: { 展示: 合计表; 合计: 合计表 };
  /** 带入的项目里，展示金额的 数 / 币种 / 来源 前后不同的个数（应为 0）；逐个 id 最多列 10 个 */
  逐项差异数: number;
  差异ids: string[];
  /** 全部项目逐个比的总差异数（含非带入的）：和 逐项差异数 不等说明有非本次带入的项目也变了，不影响通过与否但要查 */
  全部逐项差异数: number;
  过: boolean;
};

const 加到 = (t: 合计表, 币: string, n: number) => { t[币] = (t[币] ?? 0) + 分(n); };
const 差表 = (后: 合计表, 前: 合计表): 合计表 => {
  const 出: 合计表 = {};
  for (const k of new Set([...Object.keys(后), ...Object.keys(前)])) { const d = (后[k] ?? 0) - (前[k] ?? 0); if (d !== 0) 出[k] = d; }
  return 出;
};

type 对比项目 = 项目行 & { amountPending?: boolean | null };

/**
 * 前后对比。模拟 = 计划里的带入行当作已写进去（写前用）；不给计划 = 按库里现有合同行（写后用）。
 * 「前」= 不看合同行（多合同关着）：行上的合同金额 / 币种原样；「后」= 看合同行：有合同行的项目 合同金额 / 币种换成 合计合同 的主币种那份（同 contracts-db.ts 的 改写合同列），再走同一个订单展示金额 / 合计金额。
 */
export async function 前后对比(db: Pick<Prisma.TransactionClient, "project" | "entProjectContract">, 结算开: boolean, 模拟?: readonly 带入行[]): Promise<对比结果> {
  const 项目们 = (await 看全部(() => db.project.findMany({ where: { deletedAt: null }, select: 项目选, orderBy: { id: "asc" } }))) as 对比项目[];
  const 合同们 = await 看全部(() => db.entProjectContract.findMany({ select: { id: true, projectId: true, contractNo: true, kind: true, amount: true, currency: true, status: true, createdAt: true } }));
  const 按项目 = new Map<string, (合同行 & { createdAt: Date })[]>();
  for (const c of 合同们) (按项目.get(c.projectId) ?? 按项目.set(c.projectId, []).get(c.projectId)!).push(c);
  if (模拟) {
    const 时 = new Date(0);
    for (const x of 模拟) 按项目.set(x.项目id, [...(按项目.get(x.项目id) ?? []), { id: x.合同id, contractNo: null, kind: "主合同", amount: x.金额, currency: x.币种, status: "生效", createdAt: 时 }]);
  }
  const 前: { 展示: 合计表; 合计: 合计表 } = { 展示: {}, 合计: {} };
  const 后: { 展示: 合计表; 合计: 合计表 } = { 展示: {}, 合计: {} };
  let 项目数 = 0, 排除 = 0, 带入项目数 = 0, 逐项差异数 = 0, 全部逐项差异数 = 0;
  const 差异ids: string[] = [];
  for (const p of 项目们) {
    const 行们 = [...(按项目.get(p.id) ?? [])].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const 是带入 = 行们.some((c) => c.id === 合同id(p.id));
    const 原本就有行 = 行们.some((c) => c.id !== 合同id(p.id));
    const 前行: 带金额的项目 = p;
    const 钱前 = 订单展示金额含来源(前行, 结算开);
    let 后行: 带金额的项目 = p;
    if (行们.length) {
      const 合 = 合计合同(行们, p);
      if (合.来源 === "合同表") 后行 = { ...p, contractAmount: 合.数, contractCurrency: 合.币种 };
    }
    const 钱后 = 订单展示金额含来源(后行, 结算开);
    const 变 = 钱前.数 !== 钱后.数 || 钱前.币种 !== 钱后.币种 || 钱前.来源 !== 钱后.来源;
    if (变) 全部逐项差异数 += 1;
    if (原本就有行) { 排除 += 1; continue; }
    项目数 += 1;
    if (是带入) {
      带入项目数 += 1;
      if (变) { 逐项差异数 += 1; if (差异ids.length < 10) 差异ids.push(p.id); }
    }
    加到(前.展示, 钱前.币种, 钱前.数);
    加到(后.展示, 钱后.币种, 钱后.数);
    const 合前 = 合计金额(前行, 结算开);
    const 合后 = 合计金额(后行, 结算开);
    加到(前.合计, 合前.币种, 合前.数);
    加到(后.合计, 合后.币种, 合后.数);
  }
  const 差 = { 展示: 差表(后.展示, 前.展示), 合计: 差表(后.合计, 前.合计) };
  const 过 = 逐项差异数 === 0 && Object.keys(差.展示).length === 0 && Object.keys(差.合计).length === 0;
  return { 结算开, 项目数, 排除的原有合同行项目数: 排除, 带入项目数, 前, 后, 差, 逐项差异数, 差异ids, 全部逐项差异数, 过 };
}

// ---------------------------------------------------------------- 写

export type 清单文件 = {
  版本: 1; 批次: string; 依据: string; 操作人: 操作人; 已备份: string; 写入时刻: string; 批大小: number;
  行: { 项目id: string; 合同id: string; 金额: number; 币种: string }[];
};

export type 带入选项 = {
  现在: Date;
  apply?: boolean;
  期望?: number;
  清单路径?: string;
  批次?: string;
  依据?: string;
  操作?: 操作人;
  已备份?: string;
  批大小?: number;
  写法?: 留痕写法;
};
export type 带入结果 =
  | { 状态: "只数"; 数: 数结果; 对比: 对比结果[]; 前5: 带入行[] }
  | { 状态: "停"; 原因: string[]; 数: 数结果; 对比: 对比结果[] }
  | { 状态: "已写"; 数: 数结果; 写了: number; 批数: number; 清单路径: string; 写后对比: 对比结果[] }
  | { 状态: "部分"; 数: 数结果; 写了: number; 已写批数: number; 总批数: number; 失败原因: string; 清单路径: string };

const 事务选项 = { timeout: 30_000, maxWait: 30_000 };

const 默认写法 = (批次: string, 依据: string): 留痕写法 => ({
  加前缀: (s) => `[批次 ${批次} · 依据 ${依据}] ${s}`,
  加详情: (d, id) => ({ 批次, 依据, ...d, 对应行: { Project: id } }),
});

/** 操作人在不在：系统操作人不查（不是账号）；别的要是库里有的账号 */
export async function 核操作人(db: Pick<Prisma.TransactionClient, "user">, id: string): Promise<string | null> {
  if (id === 系统操作人.id) return null;
  const u = await db.user.findUnique({ where: { id }, select: { id: true } });
  return u ? null : `找不到操作人「${id}」（--操作人 要填账号的 userId，不写默认 system）`;
}

function 落清单(路径: string, 内容: 清单文件) {
  mkdirSync(path.dirname(路径), { recursive: true });
  writeFileSync(路径, JSON.stringify(内容), { mode: 0o600, flag: "wx" });
  chmodSync(路径, 0o600);
}

export async function 跑带入(o: 带入选项): Promise<带入结果> {
  const 范围 = await 读范围(prisma);
  const 数 = 汇总(范围);
  const 对比们 = async (模拟?: readonly 带入行[]) => [await 前后对比(prisma, true, 模拟), await 前后对比(prisma, false, 模拟)];
  const 模拟对比 = await 对比们(范围.带入);
  const 停 = (原因: string[]): 带入结果 => ({ 状态: "停", 原因, 数, 对比: 模拟对比 });
  if (!o.apply) {
    if (o.操作) { const 话 = await 核操作人(prisma, o.操作.id); if (话) return 停([话]); }
    return { 状态: "只数", 数, 对比: 模拟对比, 前5: 范围.带入.slice(0, 5) };
  }
  const 缺: string[] = [];
  if (o.期望 === undefined) 缺.push("写入要给期望条数（--expect <带入数>）");
  if (!o.清单路径) 缺.push("写入要给撤回清单的路径（--清单）");
  if (!o.批次 || !o.依据 || !o.操作) 缺.push("写入要给批次、依据、操作人");
  if (!o.已备份 || !o.已备份.trim()) 缺.push("写入前要有备份：--已备份 <备份文件名或编号>（没备份不写）");
  if (缺.length) return 停(缺);
  const 人话 = await 核操作人(prisma, o.操作!.id);
  if (人话) return 停([人话]);
  const 开 = await 读库能力开关();
  if (开.get("multi-contract") !== true || 开.get("finance-mgmt") !== true) return 停(["多合同或财务管理还没开，什么都没写：先开多合同与财务管理，紧接着带入"]);
  if (o.期望 !== 数.带入数) return 停([`期望数对不上，什么都没写：期望 ${o.期望}，实际 ${数.带入数}`]);
  if (!模拟对比.every((c) => c.过)) return 停(["前后一致性模拟不过（带入后展示金额会变），什么都没写；先查差异项目"]);
  const 批大小 = o.批大小 ?? 默认批大小;
  if (!Number.isInteger(批大小) || 批大小 < 1 || 批大小 > 999) return 停(["批大小要是 1 到 999 的整数"]);
  if (!范围.带入.length) return { 状态: "已写", 数, 写了: 0, 批数: 0, 清单路径: "", 写后对比: await 对比们() };
  if (existsSync(o.清单路径!)) return 停(["撤回清单已存在，不覆盖（换一个路径；若是上次没写成功留下的，确认库里没有「cseed-」开头的合同行后删掉它）"]);
  落清单(o.清单路径!, {
    版本: 1, 批次: o.批次!, 依据: o.依据!, 操作人: o.操作!, 已备份: o.已备份!.trim(), 写入时刻: o.现在.toISOString(), 批大小,
    行: 范围.带入.map((x) => ({ 项目id: x.项目id, 合同id: x.合同id, 金额: x.金额, 币种: x.币种 })),
  });
  const 写法 = o.写法 ?? 默认写法(o.批次!, o.依据!);
  const 批们 = 分片(范围.带入, 批大小);
  let 写了 = 0, 已写批数 = 0;
  for (const 批 of 批们) {
    try {
      await prisma.$transaction(async (tx) => {
        const ids = 批.map((x) => x.项目id);
        // 写的当时再核一遍：项目还在、没删、仍是订单、合同金额 / 币种没变、一份合同行都没有
        const 现 = await 分段查(ids, (段) => 看全部(() => tx.project.findMany({ where: { id: { in: 段 } }, select: { id: true, phase: true, deletedAt: true, contractAmount: true, contractCurrency: true, currency: true, _count: { select: { entContracts: true } } } })));
        const 表 = new Map(现.map((p) => [p.id, p]));
        for (const x of 批) {
          const p = 表.get(x.项目id);
          if (!p || p.deletedAt || p.phase !== "订单" || p.contractAmount !== x.金额 || (p.contractCurrency || p.currency) !== x.币种 || p._count.entContracts !== 0) {
            throw new Error(`写入时发现项目已变（不在了 / 已删 / 不再是订单 / 合同金额或币种变了 / 已有合同行），这一批回滚：${x.项目id}`);
          }
        }
        await tx.entProjectContract.createMany({
          data: 批.map((x) => ({ id: x.合同id, projectId: x.项目id, contractNo: null, kind: "主合同", amount: x.金额, currency: x.币种, status: "生效", createdById: o.操作!.id, createdAt: o.现在 })),
        });
        await tx.auditLog.createMany({
          data: 批.map((x) => ({
            userId: o.操作!.id, userName: o.操作!.name, action: 带入动作, entity: "Project", entityId: x.项目id, at: o.现在,
            summary: 写法.加前缀(`合同-${来源名}：项目上的合同金额写成合同表第一行`),
            detail: JSON.stringify(写法.加详情({ 来源: 来源名, 合同: x.合同id, 金额: x.金额, 币种: x.币种, 已备份: o.已备份!.trim() }, x.项目id)),
          })),
        });
        const 回 = await 分段查(批.map((x) => x.合同id), (段) => tx.entProjectContract.findMany({ where: { id: { in: 段 } }, select: { id: true, projectId: true, amount: true, currency: true, status: true, kind: true } }));
        const 回表 = new Map(回.map((c) => [c.id, c]));
        const 不符 = 批.filter((x) => { const c = 回表.get(x.合同id); return !c || c.projectId !== x.项目id || c.amount !== x.金额 || c.currency !== x.币种 || c.status !== "生效" || c.kind !== "主合同"; });
        if (不符.length) throw new Error(`写入后回读不一致 ${不符.length} 条，这一批回滚：${不符.map((x) => x.项目id).join(" ")}`);
      }, 事务选项);
      写了 += 批.length;
      已写批数 += 1;
    } catch (e) {
      return { 状态: "部分", 数, 写了, 已写批数, 总批数: 批们.length, 失败原因: e instanceof Error ? e.message : String(e), 清单路径: o.清单路径! };
    }
  }
  return { 状态: "已写", 数, 写了, 批数: 批们.length, 清单路径: o.清单路径!, 写后对比: await 对比们() };
}

// ---------------------------------------------------------------- 撤回

export type 撤回跳过原因 = "合同不在" | "合同被改过" | "项目另有别的合同行" | "清单与来源对不上";
export type 撤回计划 = { 撤: 清单文件["行"]; 跳过: { id: string; 原因: 撤回跳过原因 }[] };

export async function 算撤回(db: Pick<Prisma.TransactionClient, "entProjectContract" | "auditLog">, 清单: 清单文件): Promise<撤回计划> {
  const 合同们 = await 分段查(清单.行.map((r) => r.合同id), (段) => db.entProjectContract.findMany({ where: { id: { in: 段 } }, select: { id: true, projectId: true, contractNo: true, kind: true, amount: true, currency: true, status: true } }));
  const 合同表 = new Map(合同们.map((c) => [c.id, c]));
  const 项目们 = [...new Set(清单.行.map((r) => r.项目id))];
  const 各项目行数 = new Map<string, number>();
  for (const c of await 分段查(项目们, (段) => db.entProjectContract.findMany({ where: { projectId: { in: 段 } }, select: { projectId: true } }))) 各项目行数.set(c.projectId, (各项目行数.get(c.projectId) ?? 0) + 1);
  // 来源标记：带入时每个项目留的 contract-seed 留痕（entityId = 项目 id，detail 里有合同 id）；合同 id 还必须正好是「cseed-」+ 项目 id，别的一律不删（不动真主合同）
  const 痕合同 = new Set<string>();
  for (const a of await 分段查(项目们, (段) => db.auditLog.findMany({ where: { action: 带入动作, entityId: { in: 段 } }, select: { entityId: true, detail: true } }))) {
    try { const 合 = (JSON.parse(a.detail ?? "{}") as { 合同?: unknown }).合同; if (typeof 合 === "string") 痕合同.add(`${a.entityId}|${合}`); } catch { /* 坏留痕当没有 */ }
  }
  const 撤: 清单文件["行"] = [];
  const 跳过: 撤回计划["跳过"] = [];
  for (const r of 清单.行) {
    if (r.合同id !== 合同id(r.项目id) || !痕合同.has(`${r.项目id}|${r.合同id}`)) { 跳过.push({ id: r.项目id, 原因: "清单与来源对不上" }); continue; }
    const c = 合同表.get(r.合同id);
    if (!c) { 跳过.push({ id: r.项目id, 原因: "合同不在" }); continue; }
    if (c.projectId !== r.项目id || c.status !== "生效" || c.kind !== "主合同" || c.amount !== r.金额 || c.currency !== r.币种 || c.contractNo !== null) { 跳过.push({ id: r.项目id, 原因: "合同被改过" }); continue; }
    if ((各项目行数.get(r.项目id) ?? 0) !== 1) { 跳过.push({ id: r.项目id, 原因: "项目另有别的合同行" }); continue; }
    撤.push(r);
  }
  return { 撤, 跳过 };
}

export type 撤回选项 = { 现在: Date; 清单路径: string; 期望清单数?: number; apply?: boolean; 批次?: string; 依据?: string; 操作?: 操作人; 已备份?: string; 批大小?: number; 写法?: 留痕写法 };
export type 撤回结果 =
  | { 状态: "只数"; 清单数: number; 可撤: number; 跳过: Record<string, number>; 跳过ids: { id: string; 原因: 撤回跳过原因 }[] }
  | { 状态: "停"; 原因: string[] }
  | { 状态: "已撤"; 清单数: number; 撤了: number; 跳过: Record<string, number>; 跳过ids: { id: string; 原因: 撤回跳过原因 }[] }
  | { 状态: "部分"; 清单数: number; 撤了: number; 已撤批数: number; 总批数: number; 失败原因: string };

export async function 跑撤回(o: 撤回选项): Promise<撤回结果> {
  let 清单: 清单文件;
  try { 清单 = JSON.parse(readFileSync(o.清单路径, "utf8")) as 清单文件; } catch { return { 状态: "停", 原因: ["撤回清单读不了或不是带入清单"] }; }
  if (清单.版本 !== 1 || !Array.isArray(清单.行)) return { 状态: "停", 原因: ["撤回清单格式不对"] };
  const 清单数 = 清单.行.length;
  if (o.期望清单数 !== undefined && o.期望清单数 !== 清单数) return { 状态: "停", 原因: [`清单行数对不上：期望 ${o.期望清单数}，清单里 ${清单数}，什么都没写`] };
  const 汇跳 = (跳过: { 原因: string }[]) => { const m: Record<string, number> = {}; for (const s of 跳过) m[s.原因] = (m[s.原因] ?? 0) + 1; return m; };
  if (!o.apply) {
    const 计划 = await 算撤回(prisma, 清单);
    return { 状态: "只数", 清单数, 可撤: 计划.撤.length, 跳过: 汇跳(计划.跳过), 跳过ids: 计划.跳过 };
  }
  if (o.期望清单数 === undefined) return { 状态: "停", 原因: ["撤回写入要给 --expect <清单行数>（清单 N = 可撤 + 各类跳过）"] };
  if (!o.批次 || !o.依据 || !o.操作) return { 状态: "停", 原因: ["撤回要给批次、依据、操作人"] };
  if (!o.已备份 || !o.已备份.trim()) return { 状态: "停", 原因: ["撤回前要有备份：--已备份 <备份文件名或编号>"] };
  const 人话 = await 核操作人(prisma, o.操作.id);
  if (人话) return { 状态: "停", 原因: [人话] };
  const 写法 = o.写法 ?? 默认写法(o.批次, o.依据);
  const 批大小 = o.批大小 ?? 清单.批大小 ?? 默认批大小;
  const 计划 = await 算撤回(prisma, 清单);
  let 撤了 = 0, 已撤批数 = 0;
  const 撤批们 = 分片(计划.撤, 批大小);
  for (const 批 of 撤批们) {
    try {
    await prisma.$transaction(async (tx) => {
      // 事务里再算一遍这批（算完到写之间没人能插进来）：和外面算的不一样就回滚
      const 再 = await 算撤回(tx, { ...清单, 行: 批 });
      if (再.撤.length !== 批.length) throw new Error(`撤回时发现有合同已变，这一批回滚：${再.跳过.map((s) => s.id).join(" ")}`);
      const 删 = await 分段写(批.map((x) => x.合同id), (段) => tx.entProjectContract.deleteMany({ where: { id: { in: 段 } } }));
      if (删.count !== 批.length) throw new Error(`撤回删了 ${删.count} 条、该删 ${批.length} 条，这一批回滚`);
      await tx.auditLog.createMany({
        data: 批.map((x) => ({
          userId: o.操作!.id, userName: o.操作!.name, action: 撤回动作, entity: "Project", entityId: x.项目id, at: o.现在,
          summary: 写法.加前缀(`合同-撤回${来源名}：删掉带入的那份合同`),
          detail: JSON.stringify(写法.加详情({ 来源: 来源名, 合同: x.合同id, 金额: x.金额, 币种: x.币种, 已备份: o.已备份!.trim() }, x.项目id)),
        })),
      });
      const 剩 = (await 分段查(批.map((x) => x.合同id), (段) => tx.entProjectContract.findMany({ where: { id: { in: 段 } }, select: { id: true } }))).length;
      if (剩 !== 0) throw new Error(`撤回后回读还剩 ${剩} 条，这一批回滚`);
    }, 事务选项);
    撤了 += 批.length;
    已撤批数 += 1;
    } catch (e) {
      return { 状态: "部分", 清单数, 撤了, 已撤批数, 总批数: 撤批们.length, 失败原因: e instanceof Error ? e.message : String(e) };
    }
  }
  return { 状态: "已撤", 清单数, 撤了, 跳过: 汇跳(计划.跳过), 跳过ids: 计划.跳过 };
}
