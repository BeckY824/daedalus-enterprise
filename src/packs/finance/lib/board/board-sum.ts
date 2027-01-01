/**
 * 财务页「总览」的读法（T-1056，定稿二-11、二之二）。只给财务、系统管理员，别人 null。
 * 钱一律用 money.ts 算（应收of / 算一份 / 合计们 / 拆老单 / 冲抵 / 平台合计），这里只批量取数、分栏。
 * 应收直接走项目页的 读钱（stage-db.ts 读应收，含负数、混币的规整），数据用 预读款项 一批读好；出去的金额是元。
 */
import { 读项目 as 读项目表 } from "@/lib/pack-read";
import { 起算叫法 } from "@/packs/finance/lib/board/ship-due";
import type { SessionUser } from "@/lib/auth";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { beijingDay } from "@/lib/business-clock";
import { 读组织 } from "@/lib/enterprise/org";
import { 是系统管理员 } from "@/lib/enterprise/permissions";
import { 能办 } from "@/lib/enterprise/finance-people";
import { 生效的合同状态 } from "@/lib/project-core/proj-fields";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 取项目合同金额 } from "@/lib/project-core/contracts";
import { 合同格列, 合同格币种 } from "@/lib/project/order-amount";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 启用时间 } from "@/packs/finance/lib/board/settings";
import { 预读款项 } from "@/packs/finance/lib/board/stage-batch";
import { 读钱 } from "@/packs/finance/lib/board/stage-db";
import { 阶段话 } from "@/lib/project/finance-board/stage-words";
import { 算批次 } from "@/packs/finance/lib/board/platform-db";
import { 手续费抵 } from "@/packs/finance/lib/board/bank-fee";
import { 分, 元, 应收of, 算一份, 合计们, 拆老单, 拆转抵, 冲抵, 平台合计, type 到账, type 退款, type 币额, type 一份结果, type 阶段 } from "@/packs/finance/lib/board/money";

const prisma = 包库("财务");

export type 额 = { 币种: string; 金额: number };
export type 三数 = { 应收: number; 已收: number; 余额: number };
export type 总览段 = { id: string; 名: string; 归: "原来的" | null; 币种: string; 金额: number | null; 百分比: number | null; 应收日: string; 到账: "已到" | "部分" | "未到" | "合同已作废"; 已冲: number; /** 已冲里有多少是银行手续费补的（T-1653）；有才带 */ 手续费?: number; 开票: "已开" | "未开" | null };
export type 总览单 = {
  id: string; 名: string; 订单号: string; 能填单号: boolean;
  /** null = 没填金额（平台单也是 null，看 平台） */
  应收: 额[] | null; /** 减款用了别的币种（旧单），项目页也算不出；不进合计 */ 算不出: boolean; 已收: 额[]; 余额: 额[]; 已开票: 额[];
  /** 老单：启用后 / 历史未核 各自的应收（null = 没填） */
  老: { 启用后: 额[]; 历史未核: 额[] | null } | null;
  缺汇率: string[];
  /** 财务记的银行手续费，补掉了多少余额（T-1638）；有才带 */
  手续费?: 额[];
  /** 这单要点收齐（别的币种顶过），余额是折好的人民币 */
  余额折人民币?: boolean;
  /** 要点收齐但人民币那份折不出（缺汇率、没填金额）：余额不写 */
  余额算不出?: boolean;
  /** 取消 只在财务核过取消时有；留下 null = 没约定留下钱 */
  平台: { 订单金额: 额 | null; 批: "已结清" | "未结清" | null; 取消?: { 留下: 额 | null } } | null;
  段: 总览段[];
};
export type 总览客户 = 三数 & { id: string; 名: string; 平台订单: 额[]; 平台取消: boolean; 没算进: number; 单: 总览单[] };
export type 财务总览数据 = {
  启用后: 三数; 历史未核: 三数;
  尾款未收: number; 质保金未收: number; 预收: number; 汇率差: number;
  /** 进了应收总数的平台待结算；外币的不折人民币，只在这里列 */
  平台待结算: 额[];
  /** 外币那部分的原币数（不含人民币） */
  原币: (额外币)[];
  缺汇率单数: number; 没填单数: number; 算不出单数: number;
  客户: 总览客户[];
};
type 额外币 = { 币种: string; /** 有别的币种到账的单，这行余额不准 */ 跨币?: boolean } & 三数;

const 人民币 = "CNY";
const 合额 = (行们: readonly 币额[]): 额[] => {
  const m = new Map<string, number>();
  for (const r of 行们) m.set(r.币种, (m.get(r.币种) ?? 0) + r.分);
  return [...m].filter(([, n]) => n).map(([币种, n]) => ({ 币种, 金额: 元(n) }));
};
const 组 = <T extends { projectId: string }>(行们: readonly T[]) => {
  const m = new Map<string, T[]>();
  for (const r of 行们) { const x = m.get(r.projectId); if (x) x.push(r); else m.set(r.projectId, [r]); }
  return (id: string): T[] => m.get(id) ?? [];
};
const 三 = (x: { 应收: number; 已收: number; 余额: number }): 三数 => ({ 应收: 元(x.应收), 已收: 元(x.已收), 余额: 元(x.余额) });

const 签约条件 = [
  { phase: "订单" }, { result: { in: ["交付结清", "成功交付"] } }, { signDate: { not: null } }, { contractStatus: 生效的合同状态 },
  { entContracts: { some: { status: "生效" } } },
  { entFinance: { is: { OR: [{ platformOrder: true }, { orderConfirmAt: { not: null } }, { cancelStatus: { not: null } }] } } },
];
/** 打开前就登记过回款、却没有签约痕迹的单；没丢的单才带。项目停滞不算丢（同 due-remind 停了） */
const 旧款条件 = (打开: Date | null) => 打开 ? {
  OR: [{ result: null }, { result: "异常状态", OR: [{ exceptionCategoryId: null }, { exceptionCategoryId: { notIn: ["dispute-cancel", "void"] } }] }],
  entPayments: { some: { createdAt: { lt: 打开 } } },
} : null;
const 收单条件 = (旧款: ReturnType<typeof 旧款条件>) => ({ deletedAt: null, OR: [...签约条件, { entPayments: { some: { confirmedAt: { not: null } } } }, ...(旧款 ? [旧款] : [])] });
/** 财务总览收不收这一单；提成卡「没到账」那行用同一个条件（T-1398） */
export async function 总览收吗(projectId: string): Promise<boolean> {
  const 条件 = 收单条件(旧款条件(await 启用时间()));
  return (await 看全部(() => 读项目表("财务").project.count({ where: { id: projectId, ...条件 } }))) > 0;
}

/**
 * 已签约：进了订单、交付结清、有签约日 / 合同生效、录过合同、平台单 / 订单确认 / 取消核定、收过确认的钱。
 * 另带上打开前就登记过回款、却没有签约痕迹的单（旧款单）：这些款不进财务待办，只在「历史未核」里找得到；已经丢单、纠纷取消、作废的不带（没有应收，回款在项目页看）
 */
async function 读项目(打开: Date | null) {
  const 旧款 = 旧款条件(打开);
  // 打开后又登记、确认过新款的，照原来的分法走（新款要进「启用后」）
  const 不算旧款单 = 打开 ? { OR: [...签约条件, { entPayments: { some: { createdAt: { gte: 打开 }, confirmedAt: { not: null } } } }] } : {};
  const [项目们, 旧款们, 签过们] = await 看全部(() => Promise.all([
    读项目表("财务").project.findMany({
      where: 收单条件(旧款),
      select: { id: true, name: true, customerId: true, currency: true, settleAmount: true, settleCurrency: true, settleStatus: true, ...合同格列, customer: { select: { name: true } } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
    // 不用 NOT：结局、合同状态这些空着的列会让整行两头都不算
    旧款 ? 读项目表("财务").project.findMany({ where: { deletedAt: null, ...旧款 }, select: { id: true } }) : [],
    旧款 ? 读项目表("财务").project.findMany({ where: { deletedAt: null, AND: [旧款, 不算旧款单] }, select: { id: true } }) : [],
  ]));
  const 签过 = new Set(签过们.map((p) => p.id));
  return { 项目们, 旧款单: new Set(旧款们.map((p) => p.id).filter((id) => !签过.has(id))) };
}

export async function 读财务总览(me: SessionUser): Promise<财务总览数据 | null> {
  if (!财务板块开着()) return null;
  const org = await 读组织();
  if (!org || !(能办("财务", me, org) || 是系统管理员(me, org))) return null;
  const { 项目们, 旧款单 } = await 读项目(await 启用时间());
  const ids = 项目们.map((p) => p.id);
  const [预, 票们, 批] = await Promise.all([
    看全部(() => 预读款项(ids)),
    分段查(ids, (s) => 看全部(() => prisma.entProjectInvoice.findMany({ where: { projectId: { in: s }, voidedAt: null } }))),
    算批次(),
  ]);
  const 票of = 组(票们);
  const 在批 = new Map(批.批们.filter((b) => b.status !== "已作废").flatMap((b) => b.items.map((i) => [i.projectId, { b, i }] as const)));

  const 后份: 一份结果[] = [], 史份: 一份结果[] = [], 按币: (一份结果["按币"][number])[] = [];
  const 缺汇率单 = new Set<string>(), 没填单 = new Set<string>(), 算不出单 = new Set<string>();
  const 跨币币种 = new Set<string>();
  const 没进批: NonNullable<Parameters<typeof 平台合计>[1]>[number][] = [];
  let 尾款 = 0, 质保 = 0;
  const 客户们 = new Map<string, { 名: string; 份: 一份结果[]; 平台: 币额[]; 平台取消: boolean; 没算进: Set<string>; 单: 总览单[] }>();

  for (const p of 项目们) {
    const 本项 = { where: { projectId: p.id } };
    const f = await 预.db.entProjectFinance.findUnique(本项);
    let 客 = 客户们.get(p.customerId);
    if (!客) 客户们.set(p.customerId, (客 = { 名: p.customer.name, 份: [], 平台: [], 平台取消: false, 没算进: new Set(), 单: [] }));
    const 票 = 合额(票of(p.id).flatMap((t) => (t.amount == null ? [] : [{ 币种: t.currency, 分: 分(t.amount) }])));
    const 出: 总览单 = { id: p.id, 名: p.name, 订单号: f?.salesOrderNo ?? "", 能填单号: true, 应收: null, 算不出: false, 已收: [], 余额: [], 已开票: 票, 老: null, 缺汇率: [], 平台: null, 段: [] };
    const 老 = 旧款单.has(p.id) || 预.老单(p.id);
    const 进 = 在批.get(p.id);
    if (f?.platformOrder || 进) {
      const 订单金额 = f?.orderAmount != null && f.orderCurrency ? { 币种: f.orderCurrency, 金额: f.orderAmount } : 进?.i.orderAmount != null ? { 币种: 进.b.currency, 金额: 进.i.orderAmount } : null;
      const 已核 = f?.cancelStatus === "已核";
      const 留下 = 已核 && f.cancelKeepAmount != null ? { 币种: f.cancelKeepCurrency || 订单金额?.币种 || 合同格币种(p), 金额: f.cancelKeepAmount } : null;
      出.平台 = { 订单金额, 批: 进 ? (进.b.status === "已结清" ? "已结清" : "未结清") : null, ...(已核 ? { 取消: { 留下 } } : {}) };
      const 列 = 已核 ? (留下?.金额 ? 留下 : null) : 订单金额;
      if (列) 客.平台.push({ 币种: 列.币种, 分: 分(列.金额) });
      else if (已核) 客.平台取消 = true;
      // 进了批次的整批算；没进批的新单进「平台待结算」；没进批的老单照老单走下面，落在历史未核
      if (进 || !老) {
        if (!进) {
          if (订单金额) 没进批.push({ 平台: null, 币种: 订单金额.币种, 订单分: 分(订单金额.金额), 退货分: 0, 退货已确认: false, ...(已核 ? { 已取消: true, 留下分: f.cancelKeepAmount == null ? null : 分(f.cancelKeepAmount) } : {}) });
          else if (!已核) { 没填单.add(p.id); 客.没算进.add(p.id); }
        }
        客.单.push(出);
        continue;
      }
    }
    const 汇们 = await 预.db.entProjectFx.findMany(本项);
    const 赢单汇率 = Object.fromEntries(汇们.map((x) => [x.currency, x.rate]));
    const 款们 = await 预.db.entProjectPayment.findMany(本项);
    const 退们 = (await 预.db.entRefund.findMany(本项)).filter((r) => r.status === "已确认");
    const 原到: 到账[] = 款们.map((r) => ({ id: r.id, 金额分: 分(r.amount), 币种: r.currency, 汇率: r.fxRate, 已确认: !!r.confirmedAt, 时刻: r.paidAt.getTime(), 归: r.part === "新加的" ? "新加的" : "原来的", 转抵分: 分(r.offsetAmount ?? 0), ...(r.bankFee ? { 费分: 分(r.bankFee) } : {}) }));
    const 原退: 退款[] = 退们.map((r) => ({ paymentId: r.paymentId, 金额分: 分(r.amount), 币种: r.currency, 已确认: true }));
    const { 到账们, 退款们 } = 老 ? 拆转抵(原到, 原退) : { 到账们: 原到, 退款们: 原退 };
    const 读到 = f?.platformOrder ? null : await 读钱(预.db, p.id, 老);
    // 走到这里的平台单只有没进批次的老单：取消核过认留下金额，否则认订单金额
    const 订单 = 出.平台?.订单金额;
    const 应 = 读到 ? { 行们: 读到.应收?.行们 ?? null, 来源: 读到.应收?.来源 } : 应收of({
      取消: f?.cancelStatus ? { 已核: f.cancelStatus === "已核", 留下分: f.cancelKeepAmount == null ? null : 分(f.cancelKeepAmount), 币种: f.cancelKeepCurrency || 合同格币种(p) } : null,
      平台单: 订单 ? { 订单分: 分(订单.金额), 币种: 订单.币种, 减去分: 0 } : null,
    });
    出.算不出 = !!读到?.混;
    const 段行 = await 预.db.entPaymentStage.findMany({ where: { projectId: p.id, voidedAt: null } });
    let 本单: 一份结果[], 分份 = false;
    if (老 && !出.算不出) {
      const 变更们 = (await 预.db.entContractChange.findMany({ where: { projectId: p.id, status: "已生效" } })).flatMap((c) => [
        ...(c.newAmount == null ? [] : [{ 币种: c.newCurrency!, 分: 分(c.newAmount) }]),
        ...(c.oldAmount == null ? [] : [{ 币种: c.oldCurrency!, 分: -分(c.oldAmount) }]),
      ]);
      const 份 = 拆老单({ 应收: 应.行们, 来源: 应.来源, 原来没填: 变更们.length > 0 && !变更们.some((r) => r.分 < 0), 变更们, 到账们, 退款们, 已取消: 应.来源 === "取消", 赢单汇率 });
      const 后 = 算一份({ ...份.启用后, 赢单汇率 }), 史 = 算一份({ ...份.历史未核, 赢单汇率 });
      后份.push(后); 史份.push(史); 本单 = [后, 史];
      出.老 = { 启用后: 合额(份.启用后.应收), 历史未核: 份.历史未核.应收 === null ? null : 合额(份.历史未核.应收) };
      出.应收 = 份.历史未核.应收 === null && !出.老.启用后.length ? null : 合额([...份.启用后.应收, ...(份.历史未核.应收 ?? [])]);
      分份 = 份.段应收.some((r) => r.分 > 0) || 份.缺汇率.length > 0 || 原到.some((r) => r.归 === "新加的") || 段行.some((s) => s.part === "新加的");
    } else {
      const 一 = 算一份({ 应收: 应.行们, 到账们, 退款们, 赢单汇率 });
      后份.push(一); 本单 = [一];
      出.应收 = 应.行们 ? 应.行们.map((r) => ({ 币种: r.币种, 金额: 元(r.分) })) : null;
    }
    客.份.push(...本单);
    const 币行 = 本单.flatMap((x) => x.按币);
    按币.push(...币行);
    出.已收 = 合额(币行.map((r) => ({ 币种: r.币种, 分: r.已收 })));
    出.余额 = 合额(币行.map((r) => ({ 币种: r.币种, 分: r.余额 })));
    const 费 = 合额(本单.flatMap((x) => x.手续费 ?? []));
    if (费.length) 出.手续费 = 费;
    出.缺汇率 = [...new Set(本单.flatMap((x) => x.缺汇率))];
    // 要点收齐（到账币种合同里没有等）：按币的余额没有意义（money.ts），看人民币那份；缺汇率折不出就不写（T-1611）
    if (本单.some((x) => x.要点收齐)) {
      for (const r of 币行) 跨币币种.add(r.币种);
      if (本单.every((x) => x.人民币)) {
        出.余额 = [{ 币种: 人民币, 金额: 元(本单.reduce((n, x) => n + x.人民币!.余额, 0)) }];
        出.余额折人民币 = true;
      } else { 出.余额 = []; 出.余额算不出 = true; }
    }
    if (出.缺汇率.length) { 缺汇率单.add(p.id); 客.没算进.add(p.id); }
    if (出.算不出) { 算不出单.add(p.id); 客.没算进.add(p.id); }
    else if (本单.some((x) => x.没填)) { 没填单.add(p.id); 客.没算进.add(p.id); }

    if (段行.length) {
      const 手改 = (await 预.db.entPaymentAlloc.findMany({ where: { projectId: p.id, manual: true } })).map((a) => ({ paymentId: a.paymentId, stageId: a.stageId, 金额分: 分(a.amount) }));
      const 换 = (s: (typeof 段行)[number]): 阶段 => ({ id: s.id, 序: s.sort, 金额分: 分(s.amount ?? 0), 币种: s.currency, 发货前要收: s.beforeShip, 质保金: s.retention });
      const 归 = (s: { part: string | null }) => (s.part === "新加的" ? "新加的" : "原来的");
      const 组们 = 分份 ? (["原来的", "新加的"] as const).map((g) => ({ 段: 段行.filter((s) => 归(s) === g), 到: 到账们.filter((x) => x.归 === g) })) : [{ 段: 段行, 到: 到账们 }];
      const 费段 = new Map<string, number>();
      const 已冲 = new Map(组们.flatMap((g) => [...new Set(g.段.map((s) => s.currency))].flatMap((币) => { const 阶 = g.段.filter((s) => s.currency === 币).map(换), 款 = g.到.filter((x) => x.币种 === 币); const 真 = 冲抵(阶, 款, 退款们, 手改).每段, 抵后 = 手续费抵(阶, 真, 款, 退款们); for (const [id, n] of 抵后) if (n > (真.get(id) ?? 0)) 费段.set(id, n - (真.get(id) ?? 0)); return [...抵后]; })));
      // 库里没记哪张发票对哪一段：整单开满 / 一张没开时各段才说得准
      const 全开 = !!出.应收?.length && 出.应收.every((r) => (票.find((x) => x.币种 === r.币种)?.金额 ?? 0) >= r.金额);
      出.段 = 段行.map((s) => {
        // 合同全作废、还没重签：各段照列，不算欠款（同项目页「合同已作废」）
        const 废 = !!读到?.应收?.合同全废, 额分 = 分(s.amount ?? 0), 冲 = 已冲.get(s.id) ?? 0, 欠 = 废 ? 0 : Math.max(0, 额分 - 冲);
        const 率 = s.currency === 人民币 ? 1 : 赢单汇率[s.currency] ?? 0;
        if (s.retention) 质保 += Math.round(欠 * 率);
        else if (!s.beforeShip) 尾款 += Math.round(欠 * 率);
        return {
          id: s.id, 名: s.name, 归: 分份 && 归(s) === "原来的" ? "原来的" : null, 币种: s.currency, 金额: s.amount, 百分比: s.percent,
          应收日: s.dueAt ? beijingDay(s.dueAt) : s.triggerEvent && s.days != null ? `${起算叫法(s.triggerEvent, s.shipBatch)}后 ${s.days} ${s.dayKind === "工作日" ? "个工作日" : "天"}` : "—",
          到账: s.amount != null && 冲 >= 额分 ? "已到" : 冲 > 0 ? "部分" : 废 ? 阶段话.合同已作废 : "未到", 已冲: 元(冲), ...(费段.has(s.id) ? { 手续费: 元(费段.get(s.id)!) } : {}),
          开票: 废 ? null : 全开 ? "已开" : 票.length ? null : "未开",
        };
      });
    }
    客.单.push(出);
  }

  const 平台行 = 平台合计(批.入, 没进批);
  const 平台元 = 平台行.filter((r) => r.币种 === 人民币);
  const 后 = 合计们(后份), 史 = 合计们(史份), 全 = 合计们([...后份, ...史份]);
  // 外币的平台单也在这里列全：结清收齐了待结算是 0，应收、已收还要看得到
  const 币行们 = [...按币, ...平台行.filter((r) => r.应收 || r.已收)];
  const 原币 = [...new Set(币行们.map((r) => r.币种))].filter((c) => c !== 人民币).map((币种) => {
    const 行 = 币行们.filter((r) => r.币种 === 币种), 和 = (k: "应收" | "已收" | "余额") => 行.reduce((n, r) => n + r[k], 0);
    return { 币种, ...三({ 应收: 和("应收"), 已收: 和("已收"), 余额: 和("余额") }), ...(跨币币种.has(币种) ? { 跨币: true } : {}) };
  });
  const 客户 = [...客户们].map(([id, c]): 总览客户 => ({ id, 名: c.名, ...三(合计们(c.份)), 平台订单: 合额(c.平台), 平台取消: c.平台取消, 没算进: c.没算进.size, 单: c.单 }))
    .sort((a, b) => b.余额 - a.余额);
  return {
    启用后: 三({ 应收: 后.应收 + 平台元.reduce((n, r) => n + r.应收, 0), 已收: 后.已收 + 平台元.reduce((n, r) => n + r.已收, 0), 余额: 后.余额 }),
    历史未核: 三(史),
    尾款未收: 元(尾款), 质保金未收: 元(质保), 预收: 元(全.预收), 汇率差: 元(全.汇率差),
    平台待结算: 合额(平台行.map((r) => ({ 币种: r.币种, 分: r.待结算 }))),
    原币, 缺汇率单数: 缺汇率单.size, 没填单数: 没填单.size, 算不出单数: 算不出单.size, 客户,
  };
}
