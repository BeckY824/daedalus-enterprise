/** 订单取消 / 丢单后告诉该办的人（T-1432）：生产、发运先停；开票比留下的多告诉财务；要退的钱告诉负责人。通知只发站内（飞书单条推送不发） */
import { 事务里读, 读项目 } from "@/lib/pack-read";
import { 到卡, 提成落点 } from "@/lib/project/proof-card";
import { 还没发出 } from "@/lib/project/finance-board/states";
import { 分段查 } from "@/lib/sql-chunk";
import { 包库, type 包库型 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 发通知, 收起通知, 改一条通知, 查通知, 有通知 } from "@/lib/pack-write/notice";
import { 指定人们 } from "@/lib/enterprise/finance-people";
import { 读组织, 读组织于 } from "@/lib/enterprise/org";
import { notify } from "@/lib/enterprise/notify";
import { 通知文字打码 } from "@/lib/enterprise/notice-mask";
import { 发货待办通知种类 } from "@/lib/enterprise/notice-kinds";
import { 标这些已读 } from "@/lib/enterprise/notice-settle";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 财务收件, 财务收件于 } from "@/packs/finance/lib/board/finance-send";
import { 岗位人 } from "@/packs/finance/lib/board/shipment-notify";
import { 发项目通知, 停用话 } from "@/packs/finance/lib/board/owner-notify";
import { 已取消项目 } from "@/packs/finance/lib/board/refund-new";
import { 分 } from "@/packs/finance/lib/board/money";
import { 财务名单们 } from "@/packs/finance/lib/finance-required-db";
import { 看得到金额 } from "@/packs/finance/lib/fee-values";

const prisma = 包库("财务");

/**
 * 项目这一下变成取消 / 丢单：还在走的发货单（已发货、已签收、已取消的不算）单子不动，生产、发运里收过这张单通知的人发一条先停下，原来没读的标已读。
 * 已发货没签收、客户也没退回的批次：告诉发货的人和发运岗货还在路上（T-1880）。键和「先停下」同一种，待办页、改回进行中怎么收都照它。
 * 改项目节点里调：事务里，只用 tx。原来就取消着的（丢单转取消之类）发过就不再发；改回进行中、或停在项目停滞这类再取消，能再收到。
 */
export async function 取消叫停发货(tx: 包库型<"财务">, projectId: string, 原已取消: boolean, 现在: Date = new Date()): Promise<void> {
  if (!财务板块开着()) return;
  await 看全部(async () => {
    const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId }, select: { name: true, result: true, exceptionCategoryId: true } });
    if (!p || !已取消项目(p)) return;
    const 单们 = await tx.entShipment.findMany({ where: { projectId, status: 还没发出 }, select: { id: true } });
    const 路上 = await tx.entShipment.findMany({ where: { projectId, status: "已发货", returnedAt: null }, select: { id: true, shippedById: true } });
    if (!单们.length && !路上.length) return;
    const org = await 读组织于(tx);
    const 发过 = async (id: string) => 原已取消 && (await 有通知("财务", tx, { dedupeKey: { startsWith: `ship-stop:${id}:` } }));
    const 发给 = async (id: string, 人们: string[], title: string) => {
      const 在职 = await 分段查([...new Set(人们)], (段) => 事务里读("财务", "人员", tx).user.findMany({ where: { id: { in: 段 }, active: true }, select: { id: true } }));
      for (const { id: userId } of 在职) {
        await 发通知("财务", tx, { userId, dedupeKey: `ship-stop:${id}:${现在.getTime()}`, kind: 发货待办通知种类, title, body: "", link: "/shipping", feishuStatus: "没推", feishuError: "只发站内", createdAt: 现在 });
      }
    };
    // 收过通知后转成教练、设了「只看某人」的也要告诉停下，所以名单原样也算上（T-1527）
    const 岗 = [...new Set((["生产", "发运"] as const).flatMap((k) => [...指定人们(k, org), ...岗位人(k, org)]))];
    const title = 通知文字打码(`项目「${p.name}」取消了，先停下，不用再备货、叫车`);
    for (const { id } of 单们) {
      const 本单 = { AND: [{ dedupeKey: { startsWith: "ship-" } }, { dedupeKey: { contains: `:${id}` } }] };
      if (await 发过(id)) continue;
      const 收过 = await 分段查(岗, (段) => 查通知("财务", tx, { where: { userId: { in: 段 }, ...本单 }, select: { userId: true }, distinct: ["userId"] }));
      await 收起通知("财务", tx, 本单, 现在);
      await 发给(id, 收过.map((x) => x.userId), title);
    }
    const 路上话 = 通知文字打码(`项目「${p.name}」取消了，货已经发出、还在路上，请和项目负责人定要不要追回`);
    for (const { id, shippedById } of 路上) {
      if (await 发过(id)) continue;
      await 收起通知("财务", tx, { dedupeKey: { startsWith: `ship-stop:${id}:` } }, 现在); // 中间改过项目停滞的，旧的那条还在
      await 发给(id, [...岗位人("发运", org), ...(shippedById ? [shippedById] : [])], 路上话);
    }
  });
}

type 提成前 = { 算定于: Date | null; 线下结清于: Date | null };

/** 改节点事务里、「节点变了的提成」之前读：这一下同时退出订单阶段的会把算定清掉 */
export async function 取消前提成(tx: 包库型<"财务">, projectId: string): Promise<提成前> {
  if (!财务板块开着()) return { 算定于: null, 线下结清于: null };
  return 看全部(async () => ({
    算定于: (await tx.entCommission.findUnique({ where: { projectId }, select: { fixedAt: true } }))?.fixedAt ?? null,
    线下结清于: (await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId }, select: { commissionOfflineSettledAt: true } }))?.commissionOfflineSettledAt ?? null,
  }));
}

/**
 * 提成算定或线下结清过的单取消 / 丢单：告诉财务（T-1435）。不写金额、不动提成的数。改回不算取消的，原来那条标已读。
 * 改项目节点里调：事务里，只用 tx。原来就结束着的发过就不再发；改回进行中再取消，能再收到。
 */
export async function 取消提醒提成(tx: 包库型<"财务">, projectId: string, 原结局: string | null, 前: 提成前, 现在: Date = new Date()): Promise<void> {
  if (!财务板块开着()) return;
  await 看全部(async () => {
    const p = await 事务里读("财务", "项目", tx).project.findUnique({ where: { id: projectId }, select: { name: true, result: true, exceptionCategoryId: true } });
    if (!p) return;
    const 头 = `commission-cancel:${projectId}:`;
    if (!已取消项目(p)) { await 收起通知("财务", tx, { dedupeKey: { startsWith: 头 } }, 现在); return; }
    if (!前.算定于 && !前.线下结清于) return;
    if (原结局 && (await 有通知("财务", tx, { dedupeKey: { startsWith: 头 } }))) return;
    const org = await 读组织于(tx);
    const 财 = await 财务收件于(tx, org, (await 财务名单们(tx, org)).map((u) => u.id), projectId, 现在);
    const title = 通知文字打码(`项目「${p.name}」取消了，${前.线下结清于 ? "提成已在线下结清，请处理" : "提成已经算定；如果已经发过，请处理"}`);
    const dedupeKey = `${头}${现在.getTime()}`;
    for (const userId of 财) {
      await 发通知("财务", tx, { userId, dedupeKey, kind: "财务待办", title, body: "", link: 到卡(projectId, 提成落点), feishuStatus: "没推", feishuError: "只发站内", createdAt: 现在 });
    }
  });
}

const 钱 = (分数: number, 币: string) => `${币 === "CNY" ? "¥" : `${币} `}${(分数 / 100).toLocaleString("zh-CN", { maximumFractionDigits: 2 })}`;
const 按币加 = (行们: readonly { currency: string; amount: number | null }[], 到: Map<string, number> = new Map(), 号 = 1) => {
  for (const x of 行们) 到.set(x.currency, (到.get(x.currency) ?? 0) + 号 * 分(x.amount ?? 0));
  return 到;
};

/** 超出留下金额的部分（按币种，分）：留下的钱只算在它那个币种上 */
const 超出 = (合: Map<string, number>, 留下: number, 留币: string | null) =>
  [...合].map(([币, n]) => [币, n - (币 === 留币 ? 分(留下) : 0)] as const).filter(([, n]) => n > 0);

/**
 * 取消核过、约定了留下多少，没作废的发票按币种合计超过留下的钱：超 = 各币种超出多少（分），张 = 超出币种里没作废的张数。
 * 给财务的通知和项目页退款卡用同一份。
 */
export function 发票超留下(
  p: { result: string | null; exceptionCategoryId: string | null },
  f: { cancelStatus: string | null; cancelKeepAmount: number | null; cancelKeepCurrency: string | null } | null,
  票们: readonly { currency: string; amount: number | null }[],
) {
  if (!已取消项目(p) || f?.cancelStatus !== "已核" || f.cancelKeepAmount == null) return { 超: [], 张: 0 };
  const 超 = 超出(按币加(票们), f.cancelKeepAmount, f.cancelKeepCurrency);
  return { 超, 张: 票们.filter((x) => 超.some(([币]) => 币 === x.currency)).length };
}

/**
 * 事务提交后调。取消核过留下多少（没约定的不比）以后，按币种分开比，不换算；留下的钱只算在它那个币种上。
 * 有效票比留下的多给财务发；到账减已退比留下的多给负责人发。对不上现在差额的旧条标已读。
 * 键带这次取消的时刻：同一次取消内同样差额只发一次，下一次取消重新发。从不抛。
 */
export async function 取消后对一下(projectId: string, 现在: Date = new Date()): Promise<void> {
  if (!财务板块开着()) return;
  try {
    await 看全部(async () => {
      const p = await 读项目("财务").project.findUnique({ where: { id: projectId }, select: { name: true, ownerId: true, deletedAt: true, result: true, exceptionCategoryId: true } });
      const f = await prisma.entProjectFinance.findUnique({ where: { projectId }, select: { platformOrder: true, cancelStatus: true, cancelKeepAmount: true, cancelKeepCurrency: true, cancelAt: true } });
      if (!p || p.deletedAt || !已取消项目(p) || f?.cancelStatus !== "已核") return;
      if (f.cancelKeepAmount == null) { await 旧的标读(`cancel-invoice:${projectId}:`, [], 现在); await 旧的标读(`cancel-refund:${projectId}:`, [], 现在); return; }
      const link = `/projects/${projectId}`;
      const 次 = f.cancelAt?.getTime() ?? 0;

      const 票头 = `cancel-invoice:${projectId}:`;
      const { 超: 票超 } = 发票超留下(p, f, await prisma.entProjectInvoice.findMany({ where: { projectId, voidedAt: null }, select: { currency: true, amount: true } }));
      await 旧的标读(票头, 票超.map(([币, n]) => `${票头}${次}:${币}:${n}`), 现在);
      if (票超.length) {
        const org = await 读组织();
        const 财 = await 财务收件(org, (await 财务名单们(prisma, org)).map((u) => u.id), projectId, 现在);
        for (const [币, n] of 票超) await notify(财, { kind: "财务待办", title: 通知文字打码(`项目「${p.name}」已开票比留下的多 ${钱(n, 币)}，请作废或开红字`), body: "", link, key: `${票头}${次}:${币}:${n}`, 不推飞书: true });
      }

      // 平台单登记不了退款
      if (f.platformOrder) return;
      const 退头 = `cancel-refund:${projectId}:`;
      const 合 = 按币加(await prisma.entProjectPayment.findMany({ where: { projectId, confirmedAt: { not: null } }, select: { currency: true, amount: true } }));
      const 退们 = await prisma.entRefund.findMany({ where: { projectId, status: { in: ["待确认", "已确认"] } }, select: { currency: true, amount: true, status: true } });
      按币加(退们.filter((x) => x.status === "已确认"), 合, -1);
      const 待 = 按币加(退们.filter((x) => x.status === "待确认"));
      // 还要登记的 = 多出的减掉已经登记、等确认的
      const 退超 = 超出(合, f.cancelKeepAmount, f.cancelKeepCurrency).map(([币, n]) => [币, n - (待.get(币) ?? 0)] as const).filter(([, n]) => n > 0);
      await 旧的标读(退头, 退超.map(([币, n]) => `${退头}${次}:${币}:${n}`), 现在);
      if (退超.length && p.ownerId) {
        const org = await 读组织();
        const 看得到 = !!(await 看得到金额({ id: p.ownerId, role: "" }, org, projectId));
        const 话 = await 停用话(p.ownerId);
        for (const [币, n] of 退超) await 发项目通知({ id: projectId, ownerId: p.ownerId }, [p.ownerId], { kind: "财务待办", title: 通知文字打码(`项目「${p.name}」${看得到 || 话 ? `还有 ${钱(n, 币)} 要退` : "还有钱要退"}，请登记退款`), body: "", link, key: `${退头}${次}:${币}:${n}`, 不推飞书: true });
      }
    });
  } catch (e) {
    console.warn("[取消后提醒] 没做成：", e instanceof Error ? e.message : e);
  }
}

/** 这一类里和现在的差额对不上的，标已读 */
async function 旧的标读(头: string, 现: string[], 现在: Date): Promise<void> {
  const 现有 = new Set(现); // 现 可能过 999 个，取出来在内存里剔
  const 旧 = (await 查通知("财务", prisma, { where: { dedupeKey: { startsWith: 头 }, NOT: { dedupeKey: { contains: ":过:" } } }, select: { id: true, dedupeKey: true, readAt: true } })).filter((x) => !现有.has(x.dedupeKey!));
  // 键让出来：差额再回到这个数时能重新发
  for (const x of 旧) await 改一条通知("财务", prisma, x.id, { dedupeKey: `${x.dedupeKey}:过:${x.id}`, readAt: x.readAt ?? 现在 });
}
