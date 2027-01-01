/**
 * 财务页「待办」页签的读法（T-1056，定稿二-11）：不看项目阶段，有事就列。取数条件对齐 waiting.ts 的 待办取数。
 * 看得到 = 财务板块开着 + 财务名单里的人或系统管理员；别人回 null。按钮标志在这里定，服务端动作照拦。
 * 打开前登记的回款不进待办（老单不补资料，在总览「历史未核」，项目页照样能确认）。
 * 只读，不记启用时间（没记下就当全是打开前的：回款、打开后结清的单都不列）。
 */
import { 读项目, 读附件, 读人员 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 照限定, 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 读组织 } from "@/lib/biz-core/org";
import { 能办 } from "@/lib/enterprise/finance-people";
import { 北京日 } from "@/lib/biz-core/cn-workday";
import type { SessionUser } from "@/lib/auth";
import { 凭证开着 } from "@/lib/project-core/proof-switch";
import { 汇率待补 } from "@/packs/finance/lib/payment-fx";
import { 回款汇率开着 } from "@/lib/project-core/payment-fx-switch";
import { 启用时间 } from "@/packs/finance/lib/board/settings";
import { 待核取消们 } from "@/packs/finance/lib/board/cancel-pending";
import { 平台单卡链, 平台待核取消们, 待确认退货们, 填退货时间 } from "@/packs/finance/lib/board/platform-todo";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 发货停了 } from "@/packs/finance/lib/board/shipment-gate";
import { 丢了 } from "@/packs/finance/lib/board/change-guard";
import { 读老订单提成待定, type 老订单提成 } from "@/packs/finance/lib/board/pending-judge";
import { 放行摆数们, type 放行数 } from "@/packs/finance/lib/board/shipment-db";
import { 内容版本 } from "@/packs/finance/lib/board/content-version";
import { 待填底价们 } from "@/packs/finance/lib/board/price-ask";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 改直达链接们 } from "@/lib/project/customer-detail-direct"; import { 打得开项目的 } from "@/lib/biz-core/project-links";
import { 能填参考底价 } from "@/packs/finance/lib/board/price-rules";
import { 合同格列, 合同格币种, type 项目合同格 } from "@/lib/project/order-amount";
import { 取项目合同金额 } from "@/lib/project-core/contracts";
import { 读待开申请们, type 待开行 } from "@/packs/finance/lib/board/invoice-ask-db";
import { 已取消项目, 变更状态们, 退款状态们, 发货状态们, 发货卡落点, type 变更状态 } from "@/lib/project/finance-board/states";
import { 变更卡落点 } from "@/lib/project/contract-card";
import { 到账落点, 退款卡落点, 金额总览落点 } from "@/lib/biz-core/proof-card";

const prisma = 包库("财务");

/** 打开以后点了结清、结算还没确认的；清单和面板共用 */
export const 待结算条件 = (打开: Date) => ({ deletedAt: null, result: { in: ["交付结清", "成功交付"] }, closedAt: { gte: 打开 }, OR: [{ settleStatus: null }, { settleStatus: { not: "已确认" } }] });

export const 待办类们 = ["放行", "底价", "到账", "退款", "合同", "开票", "取消", "退货", "结算"] as const;
export type 待办类 = (typeof 待办类们)[number];

export type 待办行 = {
  /** 只在项目页平台单卡上办，面板里不办 */
  平台单?: boolean;
  id: string;
  /** 平台批款没有单个项目 */
  projectId: string | null;
  客户: string | null;
  项目: string;
  金额: number | null;
  币种: string | null;
  /** 改合同：原金额 */
  原金额?: number | null;
  原币种?: string | null;
  提人: string | null;
  /** 等了几个自然日（北京日期） */
  天: number;
  链: string;
  附注?: string | null;
  /** 能不能在行里办 */
  能办: boolean;
  /** 退货行：结算批次号（面板里确认要用） */
  批?: string;
};
export type 放行行 = 待办行 & { projectId: string; 版本: string; 期望日: string | null; 数: 放行数 | null; 默认追款人: string; 默认币: string };
export type 到账行 = 待办行 & { 付款方: string | null; 到账日: string; 凭证: { id: string; name: string }[]; 凭证退回过: boolean; 平台单: boolean; 汇率待补?: boolean; 补汇率链?: string };
/** 申请金额 / 申请币种：只有待重审（金额 是签回的数）且存了原申请数才带 */
export type 合同行 = 待办行 & { projectId: string; 看到的: 变更状态; 自己提: boolean; 只能拒?: string; 种类?: string; 申请金额?: number | null; 申请币种?: string | null };

export type 财务待办数据 = {
  放行: 放行行[];
  底价: 待办行[];
  到账: 到账行[];
  退款: 待办行[];
  合同: 合同行[];
  开票: 待开行[];
  取消: 待办行[];
  /** 平台单本单退货等确认（T-1442）；id = 结算明细行 */
  退货: 待办行[];
  结算: 待办行[];
  /** 单列一组（T-1488）：只带第一页，总数另给；不能判待判定的人是 null。待办总数要加它的 总数 */
  老订单?: 老订单提成 | null;
  追款人们: { id: string; name: string }[];
};

const 项目选 = { select: { name: true, ownerId: true, pooledAt: true, currency: true, ...合同格列, customer: { select: { name: true } } } } as const;
const 活着 = { project: { deletedAt: null } } as const;
const 项目页 = (id: string) => `/projects/${encodeURIComponent(id)}`;
const 天数 = (起: Date, 现在: Date) => Math.max(0, Math.round((Date.parse(北京日(现在)) - Date.parse(北京日(起))) / 86_400_000));
const 早的在前 = <T extends { 起: number }>(a: T[]) => a.sort((x, y) => x.起 - y.起);
type 项目 = { name: string; ownerId: string; pooledAt: Date | null; currency: string; customer: { name: string } | null } & 项目合同格;
/** 落：「打开」进项目页后滚到要办的那张卡（不给就停在页顶） */
const 头 = (projectId: string, p: 项目, 落?: string) => ({ projectId, 客户: p.customer?.name ?? null, 项目: p.name, 链: 项目页(projectId) + (落 ? `?card=${落}#${落}` : "") });
const 合同钱 = (p: 项目) => ({ 金额: 取项目合同金额(p).数, 币种: 合同格币种(p) });

export async function 读财务待办(me: SessionUser, 现在: Date = new Date()): Promise<财务待办数据 | null> {
  if (!财务板块开着() || !能办("财务", me, await 读组织())) return null;
  return 看全部(async () => {
    const 打开 = await 启用时间();
    const org = (await 读组织())!;
    const 缺 = await 待填底价们(me, org);
    // 带 #project-price 的链接换成直达地址：经项目页服务端跳转会丢锚点。看不看得到客户按本人范围判，看不到的留在项目页
    const 直达 = await 照限定(() => 改直达链接们(me, 缺.map((p) => p.链)));
    const 缺价 = 缺.map((p, i) => ({ ...p, 链: 直达[i] }));
    const [发货们, 回款们, 批款们, 退款们, 变更们, 取消们, 结清们, 开票, 平台取消号, 退货们] = await Promise.all([
      prisma.entShipment.findMany({
        where: { status: 发货状态们[2], ...活着 },
        include: { project: { select: { ...项目选.select, phase: true, result: true } } },
        orderBy: [{ expectedAt: { sort: "asc", nulls: "last" } }, { id: "asc" }],
      }),
      // 「财务确认」没开就没人能点确认
      凭证开着() && 打开 ? prisma.entProjectPayment.findMany({ where: { confirmedAt: null, createdAt: { gte: 打开 }, ...活着 }, include: { project: 项目选 } }) : [],
      prisma.entPlatformReceipt.findMany({ where: { confirmedAt: null, voidedAt: null, settle: { voidedAt: null } }, include: { settle: { select: { platform: true, batchNo: true } } } }),
      prisma.entRefund.findMany({ where: { status: 退款状态们[0], ...活着 }, include: { project: 项目选 } }),
      prisma.entContractChange.findMany({ where: { status: { in: [变更状态们[0], 变更状态们[2]] }, ...活着 }, include: { project: { select: { ...项目选.select, result: true, exceptionCategoryId: true } } } }),
      Promise.all([待核取消们(), 平台待核取消们()]).then((两) => 两.flat()).then((ids) => 分段查(ids, (段) => 读项目("财务").project.findMany({ where: { id: { in: 段 } }, select: { id: true, ...项目选.select, closedAt: true } }))),
      // 打开以后点了结清、结算还没确认的（不分新老单）；打开前就结清的不列
      打开
        ? 读项目("财务").project.findMany({
          where: 待结算条件(打开),
          select: { id: true, ...项目选.select, closedAt: true, settleStatus: true, settleAmount: true, settleCurrency: true, settleById: true },
        })
        : [],
      读待开申请们(me),
      平台待核取消们().then((ids) => new Set(ids)),
      待确认退货们(),
    ]);
    const 退货项目 = new Map((await 分段查([...new Set(退货们.map((r) => r.projectId))], (段) => 读项目("财务").project.findMany({ where: { id: { in: 段 }, deletedAt: null }, select: { id: true, ...项目选.select } }))).map((p) => [p.id, p]));
    const 退货时 = await 填退货时间([...退货项目.keys()]);
    const 放着 = 发货们.filter((r) => !发货停了(r.project));
    const 回款号 = 回款们.map((r) => r.id);
    const [凭证们, 财务们] = await Promise.all([
      分段查(回款号, (段) => 读附件("财务").attachment.findMany({ where: { paymentId: { in: 段 } }, select: { id: true, name: true, paymentId: true, returnedAt: true }, orderBy: { createdAt: "asc" } })),
      分段查(回款们.map((r) => r.projectId), (段) => prisma.entProjectFinance.findMany({ where: { projectId: { in: 段 }, platformOrder: true }, select: { projectId: true } })),
    ]);
    const 平台单 = new Set(财务们.map((x) => x.projectId));
    const 人号 = [
      ...放着.map((r) => r.requestedById), ...回款们.map((r) => r.userId), ...批款们.map((r) => r.createdById), ...退款们.map((r) => r.byUserId),
      ...变更们.map((r) => r.byUserId), ...取消们.map((p) => p.ownerId), ...退货们.map((r) => r.returnById), ...结清们.map((r) => r.settleById ?? r.ownerId), ...缺价.map((r) => r.ownerId),
    ].filter((x): x is string => !!x);
    const 名 = new Map((await 分段查([...new Set(人号)], (段) => 读人员("财务").user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
    const 谁提 = (id: string | null) => (id ? (名.get(id) ?? null) : null);

    const 放行: 放行行[] = [];
    const 数们 = await 放行摆数们(me, 放着.map((r) => r.projectId));
    for (const r of 放着) {
      const 提 = r.requestedAt ?? r.updatedAt;
      放行.push({
        id: r.id, ...头(r.projectId, r.project, 发货卡落点), ...合同钱(r.project), 提人: 谁提(r.requestedById),
        // 先提后备好的，备好那一刻财务才拿到
        天: 天数(r.readyAt && r.readyAt > 提 ? r.readyAt : 提, 现在),
        版本: 内容版本(r), 期望日: r.expectedAt ? 北京日(r.expectedAt) : null, 数: 数们.get(r.projectId) ?? null,
        默认追款人: r.project.ownerId, 默认币: r.project.contractCurrency ?? r.project.currency, 能办: true,
      });
    }

    const 底价 = 早的在前(缺价.map((p) => ({
      起: p.起.getTime(), id: p.id, projectId: p.id, 客户: p.客户, 项目: p.name, 链: p.链, 金额: null, 币种: null, 提人: 谁提(p.ownerId), 天: 天数(p.起, 现在), 能办: 能填参考底价(me, org),
    }))).map(({ 起: _, ...r }): 待办行 => r);

    // 外币没汇率（确认会被拒）：打得开项目的给去回款卡补的链接，打不开的只写字
    const 缺率 = 回款汇率开着() ? 回款们.filter((r) => 汇率待补(r)) : [];
    const 能去补: typeof 缺率 = [];
    for (const r of 缺率) if (!r.project.pooledAt && (await 照限定(() => 打得开项目的([me.id], r.projectId))).has(me.id)) 能去补.push(r);
    const 补链 = await 照限定(() => 改直达链接们(me, 能去补.map((r) => `${项目页(r.projectId)}#project-payments-fold`)));
    const 补链of = new Map(能去补.map((r, i) => [r.id, 补链[i]]));
    const 缺率号 = new Set(缺率.map((r) => r.id));

    const 到账 = 早的在前([
      ...回款们.map((r) => {
        const 证 = 凭证们.filter((a) => a.paymentId === r.id);
        const 有效 = 证.filter((a) => !a.returnedAt).map((a) => ({ id: a.id, name: a.name }));
        return {
          起: r.createdAt.getTime(), id: r.id, ...头(r.projectId, r.project, 到账落点), 金额: r.amount, 币种: r.currency, 提人: 谁提(r.userId), 天: 天数(r.createdAt, 现在),
          付款方: r.payerName, 到账日: 北京日(r.paidAt), 凭证: 有效, 凭证退回过: !有效.length && 证.length > 0, 平台单: 平台单.has(r.projectId), 能办: !r.project.pooledAt,
          ...(缺率号.has(r.id) && { 汇率待补: true, 补汇率链: 补链of.get(r.id) }),
        };
      }),
      ...批款们.map((r) => ({
        起: r.createdAt.getTime(), id: r.id, projectId: null, 客户: r.settle.platform, 项目: r.settle.batchNo || "平台批次", 链: "/invoicing?tab=批次",
        金额: r.amount, 币种: r.currency, 提人: 谁提(r.createdById), 天: 天数(r.createdAt, 现在), 付款方: null, 到账日: 北京日(r.paidAt), 凭证: [], 凭证退回过: false, 平台单: true, 能办: false,
      })),
    ]).map(({ 起: _, ...r }): 到账行 => r);

    const 退款 = 早的在前(退款们.map((r) => ({
      起: r.createdAt.getTime(), id: r.id, ...头(r.projectId, r.project, 退款卡落点), 金额: r.amount, 币种: r.currency, 提人: 谁提(r.byUserId), 天: 天数(r.createdAt, 现在),
      附注: [r.kind, r.reason].filter(Boolean).join(" · "), 能办: true,
    }))).map(({ 起: _, ...r }): 待办行 => r);

    const 合同 = 早的在前(变更们.map((r) => {
      const 重审 = r.status === 变更状态们[2];
      // 待重审从签回金额对不上那一刻算
      const 起 = 重审 ? r.updatedAt : r.createdAt;
      return {
        起: 起.getTime(), id: r.id, ...头(r.projectId, r.project, 变更卡落点), projectId: r.projectId,
        金额: 重审 ? r.signedAmount : r.newAmount, 币种: (重审 ? r.signedCurrency : r.newCurrency) ?? r.oldCurrency, 原金额: r.oldAmount, 原币种: r.oldCurrency,
        ...(重审 && r.askedAmount !== null && { 申请金额: r.askedAmount, 申请币种: r.askedCurrency ?? r.oldCurrency }),
        提人: 谁提(r.byUserId), 天: 天数(起, 现在), 附注: [重审 ? "签回金额不同" : r.kind, r.reason].filter(Boolean).join(" · "),
        看到的: r.status as 变更状态, 能办: r.byUserId !== me.id, 自己提: r.byUserId === me.id, 种类: r.kind,
        ...(丢了(r.project) ? { 只能拒: "项目已丢单，只能不同意" } : 已取消项目(r.project) ? { 只能拒: "订单已取消，只能不同意" } : {}),
      };
    })).map(({ 起: _, ...r }): 合同行 => r);

    // 打不开项目的不摆「打开」；办这一单走面板（公海单办不了）
    const 开得了 = new Set<string>();
    for (const p of 取消们) if ((await 照限定(() => 打得开项目的([me.id], p.id))).has(me.id)) 开得了.add(p.id);
    const 取消 = 早的在前(取消们.map((p) => {
      const 起 = p.closedAt ?? 现在;
      const 平台 = 平台取消号.has(p.id);
      return { 起: 起.getTime(), id: p.id, ...头(p.id, p, 退款卡落点), ...(平台 && { 链: 平台单卡链(p.id), 平台单: true as const }), ...(!开得了.has(p.id) && { 链: "" }), ...合同钱(p), 提人: 谁提(p.ownerId), 天: 天数(起, 现在), 能办: !p.pooledAt };
    })).map(({ 起: _, ...r }): 待办行 => r);

    // 打得开的照旧能从项目页平台单卡确认；面板里也能办（打不开项目的只有这一处）
    const 退货开得了 = new Set<string>();
    for (const id of 退货项目.keys()) if ((await 照限定(() => 打得开项目的([me.id], id))).has(me.id)) 退货开得了.add(id);
    const 退货 = 早的在前(退货们.flatMap((r) => {
      const p = 退货项目.get(r.projectId);
      if (!p) return [];
      const 起 = 退货时.get(r.projectId) ?? r.createdAt;
      return [{ 起: 起.getTime(), id: r.id, ...头(r.projectId, p), 链: 退货开得了.has(r.projectId) ? 平台单卡链(r.projectId) : "", 金额: r.returnAmount, 币种: r.settle.currency, 提人: 谁提(r.returnById), 天: 天数(起, 现在), 批: r.settleId, 能办: true, 平台单: true as const }];
    })).map(({ 起: _, ...r }): 待办行 => r);

    // 带锚点的换直达地址（同缺底价那段）
    const 要换 = [...取消, ...退货].filter((r) => r.平台单 && r.链);
    const 换好 = await 照限定(() => 改直达链接们(me, 要换.map((r) => r.链)));
    要换.forEach((r, i) => { r.链 = 换好[i]; });

    // 都在面板里办（E-1686）；打得开项目的另留「打开」链
    const 能开 = new Set<string>();
    for (const p of 结清们) if ((await 照限定(() => 打得开项目的([me.id], p.id))).has(me.id)) 能开.add(p.id);
    const 结算 = 早的在前(结清们.map((p) => ({
      起: p.closedAt!.getTime(), id: p.id, ...头(p.id, p, 金额总览落点),
      ...(p.settleAmount != null ? { 金额: p.settleAmount, 币种: p.settleCurrency ?? p.currency } : 合同钱(p)),
      提人: 谁提(p.settleById ?? p.ownerId), 天: 天数(p.closedAt!, 现在), 附注: p.settleStatus === "待确认" ? "结算等确认" : "还没填结算金额",
      ...(!能开.has(p.id) && { 链: "" }), 能办: !p.pooledAt && 结算开着(),
    }))).map(({ 起: _, ...r }): 待办行 => r);

    return {
      放行, 底价, 到账, 退款, 合同, 开票: 开票 ?? [], 取消, 退货, 结算, 老订单: await 读老订单提成待定(me, 现在),
      追款人们: 放行.length ? await 读人员("财务").user.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }) : [],
    };
  });
}
