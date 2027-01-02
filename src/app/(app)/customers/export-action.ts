"use server";

import type { Prisma } from "@/generated/prisma";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { 能导入导出, 不能导入导出 } from "@/lib/enterprise/import-perm";
import { 号码脱敏器按客户, 公海脱敏, 公海文字打码, 公海名打码, 微信脱敏器 } from "@/lib/biz-core/phone-mask";
import { 客户筛选条件, 认得的条件, 客户行字段, 成列表行, type 客户条件, type 客户行 } from "@/lib/enterprise/customer-list-query";
import { 负责人候选 } from "@/lib/biz-core/owner-candidates";
import type { 跟进导出行 } from "./export-table";
import { 客户附件个数 } from "@/lib/biz-core/attachments";
import { 有规矩 } from "@/lib/house-rules";
import { 主联系人号码选, 客户电话 } from "@/lib/biz-core/primary-contact-phone";
import { 视图外部拒, 视图外部拦 } from "@/lib/biz-core/view-as";
import { recordAudit } from "@/lib/audit";
import { 全称或显名 } from "@/lib/biz-core/customer-title";
import { 按主键取没删的 } from "@/lib/soft-delete-core";
import { 分段查 } from "@/lib/sql-chunk";
import { 冷却收起的沟通, 冷却内容不显示 } from "@/lib/biz-core/cooldown-talk-hide";
import { 名字打过码, 行备注打过码 } from "@/lib/biz-core/name-mask";

/** 旧调用保留有明确截断标志的有界结果；产品按钮使用下面的完整分批出口。 */
const 导出上限 = 20_000;
const 跟进上限 = 50_000;

/**
  主联系人另查、每段 500 位（11-25 3703 实操：总管理导 1.5 万 / 1.95 万位客户失败）。
  Prisma 6.16 + SQLite 实测：第二层关系（contacts 下面的 contactMethods）带 orderBy、且第一层（客户）一句里超过 999 行时，
  引擎拆 IN 批查询引擎 panic（record.rs:69 no entry found for key），整句失败、导出报「导出失败，请重试」。
  客户每批 1000 + 1 条、跟进每批 2500 条（涉及 1600 多位客户）都过了这条线；630 位的小范围不过线所以正常。
  所以导出的主查询不带 contacts，取回来按客户 id 每段 500 位、照 主联系人号码选 原样另查一次再拼回去；拼出来的行和原来一字不差（列、打码、指纹都不变）。
  每段 500 安全的前提是 主联系人号码选 的 contacts 带 take: 1（每位只取一位联系人，contactMethods 的父记录也不过 500）：
  以后去掉这个 take、或把每段加大过 999，会再踩到这条线。
  每段各包一次 按主键取没删的：顶层「id in 段」不并 deletedAt IS NULL，走主键、不走 Customer_deletedAt_idx（见那个函数的注释）
*/
const 联系人每段 = 500;
type 主联系人行 = Prisma.CustomerGetPayload<{ select: { contacts: typeof 主联系人号码选 } }>["contacts"];
const { contacts: _主联系人, ...客户行不带联系人 } = 客户行字段;
async function 主联系人们(ids: readonly string[]): Promise<Map<string, 主联系人行>> {
  const 出 = new Map<string, 主联系人行>();
  const 去重 = [...new Set(ids)];
  const 行们 = await 分段查(去重, (段) => 按主键取没删的(() => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, deletedAt: true, contacts: 主联系人号码选 } })), { 每段: 联系人每段 });
  for (const r of 行们) 出.set(r.id, r.contacts);
  return 出;
}
/** 不带 contacts 取回来的客户行，补上主联系人（没取到的当没有联系人，同原来的空数组） */
async function 补主联系人<T extends { id: string }>(rows: readonly T[]): Promise<(T & { contacts: 主联系人行 })[]> {
  const 联系人 = await 主联系人们(rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, contacts: 联系人.get(r.id) ?? [] }));
}

/**
  导出留痕（11-03）：谁、什么时候、导了哪张表、多少行、按什么筛的。日志平时只记写操作，
  导出是数据整批离开系统，单独记一条；设置 →「导出记录」给系统管理员翻。
  按勾选导的（T-0842）另记勾了几位：按去重后的名单数，不收前端报的数；没勾选时摘要、明细一字不变
*/
async function 记导出(条件: 客户条件, 客户数: number, 跟进数: number, 导出的客户ids: readonly string[] = [], 勾选?: readonly string[]) {
  const me = await requireUser();
  const 筛选 = Object.fromEntries(Object.entries(条件 ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== ""));
  const 勾选数 = 勾选 && new Set(勾选).size;
  await recordAudit({ user: me, action: "export", entity: "Customer", summary: `导出客户表 ${客户数} 位、沟通记录 ${跟进数} 条${勾选数 ? `（按勾选导出，勾了 ${勾选数} 位）` : ""}`, detail: { 筛选, 客户数, 跟进数, ...(勾选数 ? { 勾选数 } : {}) }, targets: { ids: 导出的客户ids } });
}

/**
  导出每一处取客户都走这里：有认不出的筛选条件（同跨页全选，见 query.ts 认得的条件）回 null，整个拒绝，也不记导出（T-0171）。
  例：筛着「电话 有」、管理员随后藏掉电话，这时再点导出，丢掉它照导会比页面上多出客户来
*/
async function 导出筛选(条件: 客户条件): Promise<Prisma.CustomerWhereInput | null> {
  const 干净 = await 认得的条件(条件, (await requireUser()).id);
  return 干净 && 客户筛选条件(干净);
}
const 条件认不出 = "有筛选条件没认出来，没有导出。请刷新页面，核对筛选后再导出";
/**
  勾了几位再导出（T-0842）：前端交来勾选的编号，这里和 导出筛选（列表同一份条件，含这个人的可见范围）取交集，
  看不到的、不符合筛选的编号交来也导不出。编号每 500 个一段，一段一份 where，下面数数、分批读都逐份跑再合起来；没交编号就是原来那一份。
  空名单、超上限、不是编号的一律报参数无效，不当成「没勾选」去导全部。上限同跨页全选（actions.ts 全选上限）
*/
const 勾选上限 = 2000;
const 参数无效 = "导出参数无效，请重新导出";
const 勾选没有 = "勾选的客户现在看不到了，或已不符合筛选，没有导出。请刷新页面，重新勾选后再导出";
function 核勾选(勾选?: string[]) {
  if (勾选 === undefined) return;
  if (!Array.isArray(勾选) || !勾选.length || 勾选.length > 勾选上限 || 勾选.some((id) => typeof id !== "string" || !id || id.length > 128)) throw new Error(参数无效);
}
async function 导出范围(条件: 客户条件, 勾选?: string[]): Promise<Prisma.CustomerWhereInput[] | null> {
  核勾选(勾选);
  const where = await 导出筛选(条件);
  if (!where || !勾选) return where && [where];
  return 分段查([...new Set(勾选)].sort(), async (段) => [{ AND: [where, { id: { in: 段 } }] }]);
}
async function 要导出范围(条件: 客户条件, 勾选?: string[]): Promise<Prisma.CustomerWhereInput[]> {
  const 们 = await 导出范围(条件, 勾选);
  if (!们) throw new Error(条件认不出);
  return 们;
}
async function 数范围(们: readonly Prisma.CustomerWhereInput[], 数: (where: Prisma.CustomerWhereInput) => Promise<number>): Promise<number> {
  let 共 = 0;
  for (const w of 们) 共 += await 数(w);
  return 共;
}
/** 按编号从小到大取前几条：每份各取这么多，合起来重新排、再截（只有一份时就是原样那一句） */
async function 取范围<T extends { id: string }>(们: readonly Prisma.CustomerWhereInput[], 几条: number, 取: (where: Prisma.CustomerWhereInput) => Promise<T[]>): Promise<T[]> {
  if (们.length === 1) return 取(们[0]);
  const 出: T[] = [];
  for (const w of 们) 出.push(...await 取(w));
  return 出.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).slice(0, 几条);
}

async function 导出客户未打码(条件: 客户条件): Promise<
  { ok: true; rows: 客户行[]; 跟进: 跟进导出行[]; 截断了: boolean; 跟进截断了: boolean } | { ok: false; error: string }
> {
  if (!(await 能导入导出(await requireUser()))) return { ok: false, error: 不能导入导出 };
  const 拒 = await 视图外部拒();
  if (拒) return 拒;
  const where = await 导出筛选(条件);
  if (!where) return { ok: false, error: 条件认不出 };
  const 全部 = await prisma.customer.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 导出上限 + 1, select: { ...客户行不带联系人, createdAt: true } });
  const 微 = await 微信脱敏器();
  const 按 = await 号码脱敏器按客户(全部.map((c) => c.id)); // 只因市场下级建过项目才看得到的客户号码一律藏（T-0527）
  const rows = await 补主联系人(全部.slice(0, 导出上限));
  /*
    这些客户的跟进记录（2026-10-05 外贸客户建议），一起放进同一个 Excel 的第二张表。
    按客户在列表里的顺序、每位里按时间先后排：在 Excel 里往下读就是一位一位的往来经过
  */
  const 顺序 = new Map(rows.map((r, i) => [r.id, i]));
  /*
    按客户的筛选条件查，不拼「customerId in 两万个 id」（SQLite 一条语句的参数有上限，复查）。
    新的在前取、超了截掉的是最老的那些；取回来再按客户、时间先后排
  */
  const 跟进行 = rows.length
    ? await prisma.followUp.findMany({
        where: { customer: { AND: [where, { OR: [
          { createdAt: { gt: rows.at(-1)!.createdAt } },
          { createdAt: rows.at(-1)!.createdAt, id: { gte: rows.at(-1)!.id } },
        ] }] } },
        orderBy: { occurredAt: "desc" },
        take: 跟进上限 + 1,
        select: {
          id: true, ownerId: true, customerId: true, occurredAt: true, type: true, method: true, title: true, content: true, status: true,
          owner: { select: { name: true } },
        },
      })
    : [];
  const 人 = new Map(rows.map((r) => [r.id, r]));
  const 收 = await 冷却收起的沟通(await requireUser(), 跟进行); // 本人回避期内的收正文，行照给（T-0804）
  const 跟进 = 跟进行
    .slice(0, 跟进上限)
    // 客户超了导出上限、没进第一张表的那几位，跟进也不带
    .filter((f) => 人.has(f.customerId))
    .sort((a, b) => (顺序.get(a.customerId) ?? 0) - (顺序.get(b.customerId) ?? 0) || a.occurredAt.getTime() - b.occurredAt.getTime())
    .map((f) => ({
      // 客户名称选填（11-19）：导出文件里的客户名用全称或显名（有全称写全称，空着兜简称 → 客户编号，认得出是哪位；客户表的全称列照原样留空）
      customerName: 人.has(f.customerId) ? 公海名打码(全称或显名(人.get(f.customerId)!), !!人.get(f.customerId)?.pool) : "",
      // 企业版客户没有电话（E-260）：取主联系人的第一个号（同客户表「联系电话」）
      phone: 公海脱敏(按(f.customerId), !!人.get(f.customerId)?.pool)(人.has(f.customerId) ? 客户电话(人.get(f.customerId)!) : ""),
      occurredAt: f.occurredAt.toISOString(),
      type: f.type,
      method: f.method,
      title: 收.has(f.id) ? "" : 公海文字打码(f.title, !!人.get(f.customerId)?.pool),
      content: 收.has(f.id) ? 冷却内容不显示 : 公海文字打码(f.content, !!人.get(f.customerId)?.pool),
      status: f.status,
      ownerName: f.owner.name,
      customerNo: 人.get(f.customerId)?.customerNo ?? null,
    }));
  const 附件 = await 客户附件个数(prisma, rows.map((r) => r.id), 有规矩("客户"));
  await 记导出(条件, rows.length, 跟进.length, rows.map((r) => r.id));
  return { ok: true, rows: await 行备注打过码(rows.map((r) => ({ ...成列表行(r, 按(r.id), 微(r.id)), 附件数: 附件.get(r.id) ?? null }))), 跟进, 截断了: 全部.length > 导出上限, 跟进截断了: 跟进行.length > 跟进上限 };
}


async function 导出归属省略(们: readonly Prisma.CustomerWhereInput[]) {
  // 按整份授权导出范围决定一次，不让不同分片误用不同表头；稳定ID保留同名旧成员。
  const 候选 = await 负责人候选();
  const 唯一 = 候选.length === 1 ? 候选[0].id : null;
  let 其他归属 = !唯一;
  for (const where of 们) 其他归属 ||= !!(await prisma.customer.findFirst({
    where: { AND: [where, { OR: [{ salesOwnerId: { not: 唯一! } }, { channelOwnerId: { not: 唯一! } }] }] },
    select: { id: true },
  }));
  return { 隐藏负责人: !!唯一 && !其他归属, 负责人指纹: createHash("sha256").update(JSON.stringify(候选.map(u => u.id).sort())).digest("hex") };
}

/** 企业版只给老板和总管理员（10-27 会议）；按钮藏了，这里再挡直调 */
async function 要能导出() {
  if (!(await 能导入导出(await requireUser()))) throw new Error(不能导入导出);
  await 视图外部拦(); // 切换视图（只读预览）不把数据带走
}

/**
  跟进只取开始导出那一刻已经有的。只看 createdAt 会漏掉导入 / 迁移带来的未来创建时间（D8-2）。
  **客户不加这道时间线**：客户条件和列表完全同一份（客户筛选条件），列表显示几位、导出就是几位（11-03）——
  创建和修改时间都在未来的导入行，加了时间线照样被截掉，列表 122、导出 121。
  导出期间新建的客户会让条数对不上，校验时报「数据发生变化」请人重导，不会悄悄少一位或多一位
*/
const 截止前有 = (截止: Date) => ({ OR: [{ createdAt: { lte: 截止 } }, { updatedAt: { lte: 截止 } }] });

/**
  完整导出的重活（11-14 体验优化，正式服务器只有一个共享核）：
  - 小批：客户每批 1000、跟进每批 2500（原来 5000 / 10000）。一批读库、整理、回包是一整段同步活，批越大卡主线程越久；
    8.6 万库拷贝实测（1.87 万客户 + 4.5 万跟进）主线程最长一次阻塞 ~110 ms → ~26 ms，总耗时持平（13.0 s / 13.3 s），来回多 29 趟。
    每批照旧一句读库：拆成小段读实测更慢（每段都把客户筛选条件重算一遍，13 s → 33 s）
  - 读回来以后整理行、算指纹按 1000 行一段，段与段之间、批与批之间让出事件循环（setImmediate）
  - 同一进程同一时刻只跑一份导出的读库（开始时数数、分批读、整表复核），别的导出在服务端排队等，前端照旧显示「正在导出…」，普通页面不排这个队
  保证不变：每批照旧整批算指纹，复核（校验完整导出）照旧整表重读、逐批比指纹和条数（改过、删过、旁表变了、权限范围变了都靠它拦）。
  指纹算法不变：逐行 JSON 用逗号拼、首尾方括号，正是 JSON.stringify(整批) 的原样字节，分段喂给 sha256 结果相同
*/
const 导出队 = globalThis as unknown as { __完整导出队尾?: Promise<void>; __完整导出排队上限毫秒?: number };
/**
  排队最多等 60 秒：前端每一趟等 120 秒就报超时，排 60 秒 + 自己这趟的活还在 120 秒内。
  等过上限（含前端已取消、已超时还挂在队里的那份）：不读库、不查权限、不记导出，报「导出繁忙，请稍后再试」；
  自己这一格接在前一个后面放掉，后面排的照旧按顺序轮到，链不会断在一个永远不放行的格子上。
  轮到以后、真正读库之前再查一次「要能导出」：排队期间权限被收回、账号被停用的，不读库（进队前那次照旧留着，快速拒绝）
*/
const 导出繁忙 = "导出繁忙，请稍后再试";
async function 排队导出<T>(活: () => Promise<T>): Promise<T> {
  const 上限 = 导出队.__完整导出排队上限毫秒 ?? 60_000; // 只有测试改它
  const 前一个 = 导出队.__完整导出队尾 ?? Promise.resolve();
  let 放行!: () => void;
  导出队.__完整导出队尾 = new Promise<void>((r) => { 放行 = r; });
  const 起 = Date.now();
  let 计时: ReturnType<typeof setTimeout> | undefined;
  const 轮到 = await Promise.race([前一个.then(() => true), new Promise<false>((r) => { 计时 = setTimeout(() => r(false), 上限); })]);
  clearTimeout(计时);
  if (!轮到 || Date.now() - 起 > 上限) {
    void 前一个.then(放行);
    throw new Error(导出繁忙);
  }
  try {
    await 要能导出();
    return await 活();
  } finally {
    放行();
  }
}
const 让一让 = () => new Promise<void>((r) => setImmediate(r));
const 每段 = 1000;
const 客户每批 = 1000;
const 跟进每批 = 2500;

/** 逐段映射、段间让一让：几千行的整理不一口气占住主线程 */
async function 分段映射<T, R>(xs: readonly T[], 转: (x: T) => R): Promise<R[]> {
  const 出: R[] = [];
  for (let i = 0; i < xs.length; i += 每段) {
    if (i) await 让一让();
    for (const x of xs.slice(i, i + 每段)) 出.push(转(x));
  }
  return 出;
}

/** 等于 createHash("sha256").update(JSON.stringify(values)).digest("hex")，按段喂、段间让一让 */
async function 分段指纹(values: readonly unknown[]): Promise<string> {
  const h = createHash("sha256");
  h.update("[");
  for (let i = 0; i < values.length; i += 每段) {
    if (i) { h.update(","); await 让一让(); }
    h.update(values.slice(i, i + 每段).map((v) => JSON.stringify(v)).join(","));
  }
  h.update("]");
  return h.digest("hex");
}

/** 完整导出按固定顺序分批读取，每批请求独立检查当前权限。 */
export async function 开始完整导出(条件: 客户条件, 勾选?: string[]): Promise<{ 截止: string; 客户数: number; 跟进数: number; 渠道两层: boolean; 隐藏负责人: boolean; 负责人指纹: string; /** 不能导的原因，有它就别往下取 */ 拒绝?: string }> {
  await 要能导出();
  return 排队导出(async () => {
    const 截止 = new Date(), 渠道两层 = 有规矩("客户");
    const 们 = await 导出范围(条件, 勾选);
    // 用返回值说：正式环境里动作抛的错原文到不了浏览器，看不到「请刷新」。起点是空的，不看这句硬往下取也过不了后面两步
    const 不导 = (拒绝: string) => ({ 截止: "", 客户数: 0, 跟进数: 0, 渠道两层, 隐藏负责人: false, 负责人指纹: "", 拒绝 });
    if (!们) return 不导(条件认不出);
    const [客户数, 跟进数] = await Promise.all([
      数范围(们, (where) => prisma.customer.count({ where })),
      数范围(们, (where) => prisma.followUp.count({ where: { customer: where, ...截止前有(截止) } })),
    ]);
    if (勾选 && !客户数) return 不导(勾选没有);
    // 企业版渠道两层（P-渠道-01 附.5）：客户表来源拆主渠道、子渠道两列。企业版() 只在服务端读得到，随起点带给 worker
    return { 截止: 截止.toISOString(), 客户数, 跟进数, 渠道两层, ...await 导出归属省略(们) };
  });
}

export async function 读取完整导出批次(条件: 客户条件, 截止文本: string, 类别: "客户" | "跟进", 游标?: string, 勾选?: string[]) {
  await 要能导出();
  核勾选(勾选);
  const 截止 = new Date(截止文本);
  if (!Number.isFinite(截止.getTime()) || 截止 > new Date() || (类别 !== "客户" && 类别 !== "跟进") || (游标 !== undefined && (typeof 游标 !== "string" || 游标.length > 128))) throw new Error(参数无效);
  return 排队导出(() => 读一批(条件, 截止, 类别, 游标, 勾选));
}

/** 读一批（不排队、不查权限：调用方已排上队、查过权限） */
async function 读一批(条件: 客户条件, 截止: Date, 类别: "客户" | "跟进", 游标?: string, 勾选?: string[]) {
  const 们 = await 要导出范围(条件, 勾选);
  if (类别 === "客户") {
    const all = await 取范围(们, 客户每批 + 1, (where) => prisma.customer.findMany({ where: { AND: [where, ...(游标 ? [{ id: { gt: 游标 } }] : [])] }, orderBy: { id: "asc" }, take: 客户每批 + 1, select: 客户行不带联系人 }));
    const rows = await 补主联系人(all.slice(0, 客户每批));
    const 按 = await 号码脱敏器按客户(rows.map((r) => r.id)), 微 = await 微信脱敏器();
    const 附件 = await 客户附件个数(prisma, rows.map((r) => r.id), 有规矩("客户"));
    await 让一让();
    const values = await 名字打过码(await 行备注打过码(await 分段映射(rows, (r) => ({ ...成列表行(r, 按(r.id), 微(r.id)), 附件数: 附件.get(r.id) ?? null }))));
    return { 类别: "客户" as const, rows: values, 指纹: await 分段指纹(values), 游标: all.length > 客户每批 ? rows.at(-1)!.id : null };
  }
  const all = await 取范围(们, 跟进每批 + 1, (where) => prisma.followUp.findMany({
    where: { customer: where, ...截止前有(截止), ...(游标 ? { id: { gt: 游标 } } : {}) },
    orderBy: { id: "asc" }, take: 跟进每批 + 1,
    select: { id: true, ownerId: true, customerId: true, customer: { select: { id: true, name: true, shortName: true, phone: true, customerNo: true, pool: { select: { customerId: true } } } }, occurredAt: true, type: true, method: true, title: true, content: true, status: true, owner: { select: { name: true } } },
  }));
  const 取到 = all.slice(0, 跟进每批);
  const 按 = await 号码脱敏器按客户(取到.map((f) => f.customerId));
  const 联系人 = await 主联系人们(取到.map((f) => f.customerId)), 收 = await 冷却收起的沟通(await requireUser(), 取到); // 本人回避期内的收正文，行照给（T-0804）
  const rows = 取到.map((f) => ({ ...f, customer: { ...f.customer, contacts: 联系人.get(f.customerId) ?? [] } }));
  await 让一让();
  const values = await 名字打过码(await 分段映射(rows, (f) => ({ id: f.id, customerId: f.customerId, customerName: 公海名打码(全称或显名(f.customer), !!f.customer.pool), phone: 公海脱敏(按(f.customerId), !!f.customer.pool)(客户电话(f.customer)), customerNo: f.customer.customerNo, occurredAt: f.occurredAt.toISOString(), type: f.type, method: f.method, title: 收.has(f.id) ? "" : 公海文字打码(f.title, !!f.customer.pool), content: 收.has(f.id) ? 冷却内容不显示 : 公海文字打码(f.content, !!f.customer.pool), status: f.status, ownerName: f.owner.name })));
  return { 类别: "跟进" as const, rows: values, 指纹: await 分段指纹(values), 游标: all.length > 跟进每批 ? rows.at(-1)!.id : null };
}

/** 导出期间发生相关写入/删除时不把分批结果冒充同一时刻的完整快照。 */
export async function 校验完整导出(条件: 客户条件, 起点: Awaited<ReturnType<typeof 开始完整导出>>, 指纹: { 类别: "客户" | "跟进"; 指纹: string }[], 勾选?: string[]) {
  await 要能导出();
  核勾选(勾选);
  if (!起点 || typeof 起点.截止 !== "string" || !Number.isSafeInteger(起点.客户数) || 起点.客户数 < 0 || !Number.isSafeInteger(起点.跟进数) || 起点.跟进数 < 0 || !Array.isArray(指纹) || 指纹.some((x) => !x || (x.类别 !== "客户" && x.类别 !== "跟进") || !/^[a-f0-9]{64}$/.test(x.指纹))) throw new Error(参数无效);
  const 截止 = new Date(起点.截止);
  if (!Number.isFinite(截止.getTime()) || 截止 > new Date()) throw new Error(参数无效);
  // 整表复核是最重的一步：排上队再做，批与批之间让一让（见 排队导出）
  await 排队导出(() => 整表复核(条件, 起点, 指纹, 截止, 勾选));
  // 校验过了才记：中途失败、要重导的那次不算导出去了
  await 记导出(条件, 起点.客户数, 起点.跟进数, [], 勾选);
  return { ok: true as const };
}

async function 整表复核(条件: 客户条件, 起点: Awaited<ReturnType<typeof 开始完整导出>>, 指纹: { 类别: "客户" | "跟进"; 指纹: string }[], 截止: Date, 勾选?: string[]) {
  const 们 = await 要导出范围(条件, 勾选);
  const [客户数, 跟进数, 改过客户, 改过跟进] = await Promise.all([
    数范围(们, (where) => prisma.customer.count({ where })),
    数范围(们, (where) => prisma.followUp.count({ where: { customer: where, ...截止前有(截止) } })),
    prisma.customer.findFirst({ where: { createdAt: { lte: 截止 }, updatedAt: { gt: 截止 } }, select: { id: true } }),
    prisma.followUp.findFirst({ where: { createdAt: { lte: 截止 }, updatedAt: { gt: 截止 } }, select: { id: true } }),
  ]);
  if (客户数 !== 起点.客户数 || 跟进数 !== 起点.跟进数 || 改过客户 || 改过跟进) throw new Error("导出期间数据发生变化，请等待修改结束后重新导出；本次不会生成不完整文件");
  const 归属 = await 导出归属省略(们);
  if (起点.隐藏负责人 !== 归属.隐藏负责人 || 起点.负责人指纹 !== 归属.负责人指纹) throw new Error("导出期间负责人范围发生变化，请重新导出");
  let index = 0;
  for (const 类别 of ["客户", "跟进"] as const) {
    let 游标: string | undefined;
    do {
      // 和原来逐批调 读取完整导出批次 一样：每批重新查一次权限（复核中途被收了权限照样拦下）
      await 要能导出();
      await 让一让();
      const r = await 读一批(条件, 截止, 类别, 游标, 勾选);
      const before = 指纹[index++];
      if (!before || before.类别 !== 类别 || before.指纹 !== r.指纹) throw new Error("导出期间数据或权限发生变化，请重新导出；本次不会生成不完整文件");
      游标 = r.游标 ?? undefined;
    } while (游标);
  }
  if (index !== 指纹.length) throw new Error("导出批次不完整，请重新导出");
}

export async function 导出客户(...a: Parameters<typeof 导出客户未打码>): ReturnType<typeof 导出客户未打码> {
  return 名字打过码(await 导出客户未打码(...a));
}
