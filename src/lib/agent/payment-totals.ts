/**
 * X³ 查「项目回款」时的合计：和数据页「已回款」同一口径、同一个函数（算回款），已确认的退款从里面减。
 * 只算调用处交来的 where（和列出的明细同一套可见范围），退款只认这些到账上的。合计同数据页不含公海项目、起算日前建档的项目。
 */
import dayjs from "dayjs";
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 合计文字 } from "@/lib/currency";
import { 算回款 } from "@/lib/project/review-extras";
import { 项目不在公海 } from "@/lib/project/pool-cond";
import { 回款汇率开着 } from "@/lib/project/payment-fx-switch";
import { 财务板块开着 } from "@/lib/project/finance-board/switch";
import { 原到账编号 } from "@/lib/project/finance-board/money";
import { 启用时间 } from "@/lib/project/finance-board/settings";
import { 凭证开着 } from "@/lib/project/proof-switch";
import { 回款已确认 } from "@/lib/project/proof-rules";
import { 统计起算条件 } from "@/lib/enterprise/stats-start";
import { 公海名打码, 在公海的客户们 } from "@/lib/enterprise/phone-mask";
import { 记客户 } from "@/lib/enterprise/name-mask";
import type { Prisma } from "@/generated/prisma";
import type { AI口 } from "@/lib/enterprise/pool-line-gate";
import { 非别线公海客户条件 } from "@/lib/enterprise/pool-line-view";
import { 项目客户挡 } from "./pool-line-filter";
import { 金额看不到标记 } from "./records-reply";
import type { 问到的 } from "./named-project";

const 退款最多列 = 30;
/** 按回款日期问、一条到账都没有时的固定话（run.ts 用它顶掉通用的 0 条话）。只讲口径：有没有退款、几笔、多少钱都不说，那会漏别人的数 */
const 到账口径 = "；退款算在原来到账的那天，不算在退款那天。记录可能不存在，也可能无权访问（看不到），无法据此区分。";
export const 没有到账话 = `当前可访问范围内这段时间没有到账${到账口径}`;
/** 回款日期之外还带了别的条件时用：不能说成这段时间一笔都没有 */
const 没有符合的到账话 = `当前可访问范围内这段时间没有符合条件的到账${到账口径}`;

/** 按名字问、没对上任何看得到的项目：不出合计（一个「¥0」会被当成这个项目的回款） */
const 没对上话 = "没有对上您看得到的项目：可能名字不对或不符合别的条件，也可能您看不到。先换个条件再查一次（刚才用「项目名称」就换「客户名称」，用「客户名称」就换「项目名称」，值只写名字本身）；换了还是没有，回答才照前面这句说，不要报回款金额，也不要说回款是 0";
/** 没按项目或客户筛的合计：排在数前面，写明是全部的（模型漏带条件时会把它当成某一位客户的） */
const 全部的话 = "这是您能看到的、符合这次条件的全部项目合在一起的，没有按项目名或客户名筛，不是某一位客户、某一个项目的。问的是某一位客户或某个项目时，这个数不能用：带条件「客户名称」或「项目名称」再查一次";

/** 程序直答（payment-direct.ts）要的：对上了哪些项目（其中哪些计入合计）、逐笔到账（外币没折算的单列）。合计仍只用返回值里算好的 */
type 到账笔 = { projectId: string; paidAt: Date; amount: number; currency: string; 项目: string };
export type 回款料 = { 问到?: 问到的; 计项目: Set<string>; 笔: 到账笔[]; 未折: 到账笔[] };

/** 模型把回款查询写错时，跟着报错给它的正确写法 */
export const 按项目名查回款写法 = '。按项目名查回款这样写（「条件」里没有项目字段，走关联）：{"表":"项目回款","关联":{"路径":"项目回款.项目","条件":[{"字段":"项目名称","运算":"包含","值":"项目名"}]}}';

/** @param 口 别线公海出口（where 进来前已套过，这里再套一次不改结果）@param 不计 回填：查到了、但不进合计的到账编号 → 列明细时逐笔标的话 @param 按日期 查询带「回款日期」条件 @param 另有条件 回款日期之外还有别的条件、关联或页面筛选 */
export async function 回款合计(where: unknown, 本位币: string, 口: AI口, 不计: Map<string, string>, 看的人: string, 按日期 = false, 另有条件 = false, 问到?: 问到的, 没筛名 = false, 收?: (料: 回款料) => void): Promise<Record<string, unknown>> {
  const 起算 = await 统计起算条件();
  const 折算 = 回款汇率开着() && 本位币 === "CNY";
  // 客户在别线公海、不是本人负责的项目整个不算（退款从到账往下取，同一个条件）：合计、分项滤掉还能拿总数倒推，所以在取到账处就去掉（T-1388；程序直答的「我的回款」也走这里）
  const 非别线 = await 非别线公海客户条件(看的人);
  const 条件: Prisma.EntProjectPaymentWhereInput = { AND: [口.项目下的(where as Prisma.EntProjectPaymentWhereInput), ...(非别线 ? [{ project: { is: 项目客户挡(非别线, 看的人) } }] : [])] };
  const [全部, 到账] = await Promise.all([
    prisma.entProjectPayment.findMany({ where: 条件, select: { id: true, projectId: true } }),
    prisma.entProjectPayment.findMany({
      where: { AND: [条件, { project: { is: { AND: [项目不在公海, ...(起算 ? [起算] : [])] } } }] },
      select: { id: true, projectId: true, paidAt: true, amount: true, currency: true, fxRate: true, confirmedAt: true, createdAt: true, project: { select: { name: true, customerId: true, result: true } } },
    }),
  ]);
  const 号 = new Set(到账.map((x) => x.id));
  const 退款 = 财务板块开着()
    ? (await 分段查([...new Set(到账.map((x) => x.projectId))], (段) => prisma.entRefund.findMany({ where: { projectId: { in: 段 }, status: "已确认" },
        select: { projectId: true, paymentId: true, currency: true, amount: true, refundedAt: true, confirmedAt: true },
      }))).filter((r) => 号.has(原到账编号(r.paymentId)))
    : [];
  const 按项目 = new Map<string, typeof 到账>();
  for (const x of 到账) 按项目.set(x.projectId, [...(按项目.get(x.projectId) ?? []), x]);
  const 们 = [...按项目].map(([id, 款]) => ({
    contractAmount: null, contractCurrency: null, result: 款[0].project.result,
    entPayments: 款, entRefunds: 退款.filter((r) => r.projectId === id),
  }));
  const 净 = 算回款(们, 本位币, 折算);
  const 已减 = Math.round((算回款(们.map((p) => ({ ...p, entRefunds: [] })), 本位币, 折算).已回款 - 净.已回款) * 100) / 100;
  const 钱 = (数: number) => 合计文字([{ 币种: 本位币, 合计: 数 }], 本位币);
  const 分币 = (款: typeof 到账) => 合计文字([...new Set(款.map((x) => x.currency))].map((币种) => ({ 币种, 合计: 款.filter((x) => x.currency === 币种).reduce((n, x) => n + x.amount, 0) })), 本位币);
  // 哪些算「待确认」照财务待办（board-todo.ts 读财务待办）：财务确认开着、启用之后录的、还没确认；启用前的老回款不算。只数计入合计的
  const 打开 = 财务板块开着() && 凭证开着() ? await 启用时间() : null;
  const 待确认话 = (款: typeof 到账) => {
    const 待 = 打开 ? 款.filter((x) => x.createdAt >= 打开 && !回款已确认(x) && (x.currency === 本位币 || (折算 && (x.fxRate ?? 0) > 0))) : [];
    return 待.length ? [`其中 ${待.length} 笔共 ${分币(待)} 还没经财务确认`] : [];
  };
  const 外币笔数 = 折算 ? 0 : 到账.filter((x) => x.currency !== 本位币).length;
  for (const x of 全部) if (!号.has(x.id)) 不计.set(x.id, "不计入合计");
  const 不算 = 不计.size;
  // 没折算的外币到账也逐笔标；话和上面分开，「公海项目或起算日前」的笔数不含它
  for (const x of 到账) if (x.currency !== 本位币 && !(折算 && (x.fxRate ?? 0) > 0)) 不计.set(x.id, "外币没折算，不计入合计");
  // 外币退款折不了（没开回款汇率 / 原到账缺汇率）的，算回款 不减，这里数出来说清
  const 没减的 = 退款.filter((r) => r.currency !== 本位币 && !(折算 && (到账.find((x) => x.id === 原到账编号(r.paymentId))?.fxRate ?? 0) > 0));
  const 没减退款 = 没减的.length;
  if (收) {
    const 计 = 问到 ? await 分段查(问到.项目们.map((x) => x.id), (段) => prisma.project.findMany({ where: 口.项目({ AND: [{ id: { in: 段 } }, 项目不在公海, ...(起算 ? [起算] : [])] }), select: { id: true } })) : [];
    const 笔们 = 到账.map((x) => ({ projectId: x.projectId, paidAt: x.paidAt, amount: x.amount, currency: x.currency, fxRate: x.fxRate, 项目: x.project.name })).sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime());
    const 折得了 = (x: { currency: string; fxRate: number | null }) => x.currency === 本位币 || (折算 && (x.fxRate ?? 0) > 0);
    收({ 问到, 计项目: new Set(计.map((x) => x.id)), 笔: 笔们.filter(折得了), 未折: 笔们.filter((x) => !折得了(x)) });
  }
  const 在公海 = 退款.length ? await 在公海的客户们(到账.map((x) => x.project.customerId)) : new Set<string>();
  const 项目们 = 问到?.项目们 ?? [];
  const 没列话 = 问到?.没列 ? `另有 ${问到.没列} 个项目没列出，回答里要写明` : "";
  // 按项目名对上不止一个、或对上了不止一位客户：按项目分开给，不出总数（T-1227）。每个项目带自己的口径
  const 分项 = 问到?.分开 ? 项目们.map((p) => {
    const 头 = { 所属项目: p.项目, ...(p.客户 ? { 客户: p.客户 } : {}), 阶段: p.阶段 };
    if (p.钱看不到) return 记客户({ ...头, 回款: 金额看不到标记 }, p.customerId);
    const 款 = 按项目.get(p.id) ?? [];
    const 未折 = 款.filter((x) => x.currency !== 本位币 && !(折算 && (x.fxRate ?? 0) > 0));
    const 退 = 没减的.filter((r) => 款.some((x) => x.id === 原到账编号(r.paymentId))).length;
    const 不计的 = 全部.filter((x) => x.projectId === p.id && !号.has(x.id)).length;
    const 口径 = [
      ...待确认话(款),
      ...(未折.length ? [`另有 ${未折.length} 笔${折算 ? "没有汇率的外币" : "别的币种"}回款（${分币(未折)}），没折算、没计入`] : []),
      ...(退 ? [`另有 ${退} 笔外币退款没折算、没减`] : []),
      ...(不计的 ? [`另有 ${不计的} 笔在公海项目或统计起算日前的项目上，不计入`] : []),
    ].join("；");
    const 带 = 口径 ? { 口径 } : {};
    if (!款.length) return 记客户({ ...头, 回款: "这次没查到计入合计的到账", ...带 }, p.customerId);
    if (未折.length === 款.length) return 记客户({ ...头, 回款: "有到账，但都没折算、没计入，看口径", ...带 }, p.customerId);
    const 组 = 们.filter((_, i) => [...按项目.keys()][i] === p.id);
    const 这 = 算回款(组, 本位币, 折算);
    const 减 = Math.round((算回款(组.map((x) => ({ ...x, entRefunds: [] })), 本位币, 折算).已回款 - 这.已回款) * 100) / 100;
    return 记客户({ ...头, ...(这.减了退款 ? { 到账合计: 钱(这.已回款 + 减), 退款合计: 钱(减), 净回款: 钱(这.已回款) } : { 已回款: 钱(这.已回款) }), ...带 }, p.customerId);
  }) : null;
  // 合成一个数时写明是哪个（哪几个）项目的
  // 几个项目的合计只数计入的：公海项目、起算日前建档的没算进这个数（T-1235）
  const 在内 = new Set((await 分段查(项目们.map((p) => p.id), (段) => prisma.project.findMany({ where: 口.项目({ AND: [{ id: { in: 段 } }, 项目不在公海, ...(起算 ? [起算] : [])] }), select: { id: true } }))).map((p) => p.id));
  const 看得到钱 = 项目们.filter((p) => !p.钱看不到);
  const 计的 = 看得到钱.filter((p) => 在内.has(p.id)).map((p) => `「${p.项目}」`);
  const 全不计 = 计的.length ? [] : 看得到钱.map((p) => `「${p.项目}」`);
  const 藏的 = 项目们.filter((p) => p.钱看不到).map((p) => `「${p.项目}」`);
  const 对上 = [
    ...(计的.length > 1 ? [`这是 ${计的.length} 个项目的合计：${计的.join("")}`] : 计的),
    ...(全不计.length ? [`${全不计.join("")}是公海项目或起算日前建档的，没计入合计`] : []),
    ...(藏的.length ? [`${藏的.join("")}的回款金额您看不到，没计入`] : []),
    ...(没列话 ? [没列话] : []),
  ].join("；");
  // 一笔都没有：项目看得到、只按名字问的，直说没有；钱看不到的直说看不到
  const 无款话 = 问到?.只按名 && !全部.length && 项目们.length
    ? 项目们.map((p) => `项目「${p.项目}」${p.客户 ? `（客户「${p.客户}」）` : ""}${p.钱看不到 ? "的回款金额您看不到" : "目前没有回款记录"}`).join("；") + (问到.没列 ? `；另有 ${问到.没列} 个项目没列出` : "") + "。"
    : null;
  const 没对上 = !!问到 && !项目们.length && !全部.length;
  // 到账全是没折算的外币：合出来的本位币是 0，写原币（T-1235）。有没减的退款时不叫「已回款」
  const 全外币 = !净.减了退款 && 到账.length > 0 && 到账.every((x) => x.currency !== 本位币 && !(折算 && (x.fxRate ?? 0) > 0));
  const 原币 = `${分币(到账)}（原币，没折算成 ${本位币}）`;
  return {
    ...(问到?.不是这位客户的 ? { 不是这位客户的: 问到.不是这位客户的.话 } : {}),
    ...(没对上 ? { 没对上项目: 没对上话 } : 无款话 ? { 没有到账: 无款话 } : 按日期 && 财务板块开着() && !全部.length ? { 没有到账: 另有条件 ? 没有符合的到账话 : 没有到账话 } : {}),
    ...(分项 ? { 各项目回款: 分项, 分项说明: `名字对上了 ${项目们.length + 问到!.没列} 个项目，逐个项目分开说，不要加在一起；项目带「口径」的要原样写进回答${没列话 ? `；${没列话}` : ""}` } : {}),
    ...(分项 || 无款话 || 没对上 ? {} : { 回款合计: {
      ...(没筛名 && !问到 ? { 范围: 全部的话 } : {}),
      ...(对上 ? { 对上的项目: 对上 } : {}),
      ...(净.减了退款 ? { 到账合计: 钱(净.已回款 + 已减), 退款合计: 钱(已减), 净回款: 钱(净.已回款) } : !全外币 ? { 已回款: 钱(净.已回款) } : 没减退款 ? { 到账合计: 原币 } : { 已回款: 原币 }),
      口径: [
        全外币 ? `到账都是别的币种，按原币列，没折算成 ${本位币}` : 折算 ? `外币按各笔款到日汇率折成 ${本位币}${净.无率笔数 ? `；另有 ${净.无率笔数} 笔没有汇率，未计入折算` : ""}` : `只合 ${本位币}${外币笔数 ? `；另有 ${外币笔数} 笔别的币种回款，没折算、没计入` : ""}`,
        ...待确认话(到账),
        ...(财务板块开着() && 按日期 ? ["退款算在原来到账的那天，不算在退款那天；以前到账、这段时间才退的，这里没减"] : []),
        ...(没减退款 ? [`另有 ${没减退款} 笔外币退款没折算、没减`] : []),
        ...(不算 ? [`另有 ${不算} 笔在公海项目或统计起算日前的项目上，同数据页不计入（明细里标了「不计入合计」）`] : []),
      ].join("；"),
      说明: "系统按查到的全部到账算好的（不只是列出的几笔），和数据页「已回款」同一种算法；" + (净.减了退款 ? "问回款多少，净回款就是答案（退款已经减过了），不要再减；到账合计、退款合计、净回款三个数照抄。" : "问回款多少时合计照抄，不要自己加减。") + (对上 ? "回答里写明是哪个项目（照「对上的项目」）。" : "") + "标了「不计入合计」的明细不要加进去；「口径」里的说明要原样写进回答，明细逐笔照列、退款另起一行",
    } }),
    ...(退款.length ? {
      退款明细: 退款.slice(0, 退款最多列).map((r) => {
        const p = 到账.find((x) => x.projectId === r.projectId)!.project;
        const 日 = r.refundedAt ?? r.confirmedAt;
        return 记客户({ 记录: "退款", 所属项目: 公海名打码(p.name, 在公海.has(p.customerId)), 退款金额: r.amount, 币种: r.currency, ...(日 ? { 退款日期: dayjs(日).format("YYYY-MM-DD") } : {}) }, p.customerId);
      }),
      ...(退款.length > 退款最多列 ? { 退款明细只列: `共 ${退款.length} 笔，只列了 ${退款最多列} 笔` } : {}),
    } : {}),
  };
}
