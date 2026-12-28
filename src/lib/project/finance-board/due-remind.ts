/**
 * 财务板块的到期提醒（T-1056，方案二-10），和财务提醒的发送（「没人处理」waiting.ts 出的条也从这里发）。
 *   - 付款阶段：应收日前 N 天（可设，默认 7）、当天、逾期每周；负责人和财务都收；付清的那段不发
 *   - 发货后 N 天（可设，默认 15）还没填验收日期：提醒负责人，之后每周一次
 *   - 款没到同意先发：到了说好付款那天还没收齐，提醒「谁追」和财务，之后每周一次，不写金额
 *   - 预计发货日前 2 天：提醒生产和发运名单，每张发货单每个预计日一次，不写金额；财务不同意的先不催
 *   - 过了预计发货日还没发：之后第一个工作日再提醒一次该办的人（生产、财务或发运，看停在哪步）和负责人，不天天催；上这条之前就该发的旧单不补
 *   - 发出满 7 天还没签收：提醒负责人一次（赶上休息日顺到下个工作日），同样不补旧单
 *   - 丢单、取消的停；取消时约定留下的金额照常提醒
 *   - 合同全作废、还没重签的先不催（作废到重签中间那几天没有应收）；重签生效后自动接着催
 *   - 负责人停用还没换人：发给直属上级和系统管理员
 * 每条只发一次：落成记号行（铃铛不算它），铃铛里每人每天并成 1 行（E-1508）；飞书进钟上那一轮，照现有推送开关走。
 * 只从夜扫的钟上触发，北京 09:00 起。总开关关着一句库都不查。
 */
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { getSetting, setSetting } from "@/lib/settings";
import { 项目不在公海 } from "@/lib/project/pool-cond";
import { 视图中跳过 } from "@/lib/enterprise/view-as";
import { 读组织 } from "@/lib/enterprise/org";
import { 是系统管理员of, 负责人和上级, type 组织 } from "@/lib/enterprise/org-core";
import { 能办, 指定人们 } from "@/lib/enterprise/finance-people";
import { 北京日, 下一天, 是工作日, 刷新公司自定日 } from "@/lib/enterprise/cn-workday";
import { 在一轮里, type 汇总种 } from "@/lib/enterprise/digest-round";
import { 记夜扫结果, 记夜扫没跑 } from "@/lib/telemetry/job-error";
import { 到期记号键前缀, 清空已读时刻 } from "@/lib/enterprise/notify";
import { 通知文字打码 } from "@/lib/enterprise/notice-mask";
import { 多合同开着 } from "../contracts-switch";
import { 财务板块开着 } from "./switch";
import { 发货卡落点 } from "./states";
import { 发货停了 } from "./shipment-gate";
import { 分, 元, 冲抵, type 到账, type 退款 } from "./money";
import { 等处理条们 } from "./waiting";
import { 能看的财务 } from "./finance-send";
import { 放行摆数们 } from "./shipment-amounts";
import { 打得开项目 } from "./visible";
import { 停用话 } from "./owner-notify";

export const 到期提前天数键 = "enterprise.finance_due_ahead_days";
export const 催验收天数键 = "enterprise.finance_accept_days";
const 默认提前 = 7, 默认催验收 = 15;
const 天数 = async (键: string, 默认: number): Promise<number> => {
  const v = await getSetting<unknown>(键);
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 365 ? v : 默认;
};
/** 权限（只给系统管理员）和操作日志由调用方做 */
export const 设提醒天数 = (键: typeof 到期提前天数键 | typeof 催验收天数键, n: number): Promise<void> => setSetting(键, n);

/** 一条提醒：同一人同一 key 只发一次 */
export type 提醒条 = { 人们: readonly string[]; key: string; 标题: string; 正文: string; link: string; /** 负责人停用时据此注明 */ projectId?: string };

export const 在职管理员们 = (org: 组织): string[] => [...org.成员.keys()].filter((id) => 是系统管理员of(org, id));
/** 财务名单里办得了事的人；一个都没有 = 空，调用方改发系统管理员 */
export const 在职财务们 = (org: 组织): string[] => 指定人们("财务", org).filter((id) => 能办("财务", { id, role: "" }, org));
/** 跟着当前负责人走；负责人停用还没换人 = 直属上级和系统管理员 */
const 跟单人们 = (org: 组织, ownerId: string): string[] =>
  org.成员.has(ownerId) ? [ownerId] : [...new Set([...负责人和上级(org, ownerId), ...在职管理员们(org)])];

const 天 = 86_400_000;
const 日数 = (d: string): number => Date.parse(`${d}T00:00:00Z`);
export const 隔几天 = (从: string, 到: string): number => Math.round((日数(到) - 日数(从)) / 天);

const 项目列 = {
  id: true, name: true, ownerId: true, phase: true, pooledAt: true, result: true, exceptionCategoryId: true, acceptancePassed: true, settleStatus: true,
} as const;
type 项目 = { id: string; name: string; ownerId: string; phase: string; pooledAt: Date | null; result: string | null; exceptionCategoryId: string | null; acceptancePassed: boolean; settleStatus: string | null };
type 钱行 = { platformOrder: boolean; cancelStatus: string | null; cancelKeepAmount: number | null; actualSettledAt: Date | null };

/** 丢单、取消的停；取消金额核过且约定留下钱的照常；「项目停滞」这类不算取消 */
function 停了(p: 项目, f: 钱行 | undefined): boolean {
  // 丢单、流失一律不催，核过留下多少也不催
  if (p.result === "丢单" || p.result === "线索流失") return true;
  if (f?.cancelStatus) return !(f.cancelStatus === "已核" && (f.cancelKeepAmount ?? 0) > 0);
  // 转了纠纷取消 / 作废、财务还没核取消金额：确认前停提醒。类别 id 同 project/db.ts 默认异常类别id
  return p.result === "异常状态" && (p.exceptionCategoryId === "dispute-cancel" || p.exceptionCategoryId === "void");
}

/** 付款阶段到期的提醒条 */
async function 阶段条们(org: 组织, 今: string): Promise<提醒条[]> {
  const 提前 = await 天数(到期提前天数键, 默认提前);
  const 界 = new Date(日数(今) + (提前 + 2) * 天);
  const 到期段 = await prisma.entPaymentStage.findMany({
    where: { voidedAt: null, dueAt: { not: null, lt: 界 }, project: { deletedAt: null } }, select: { projectId: true },
  });
  const ids = [...new Set(到期段.map((s) => s.projectId))];
  if (!ids.length) return [];
  const [项目们, 段们, 到们, 退们, 手们, 钱们, 合同们] = await Promise.all([
    分段查(ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: 项目列 })),
    分段查(ids, (段) => prisma.entPaymentStage.findMany({ where: { projectId: { in: 段 }, voidedAt: null }, orderBy: [{ sort: "asc" }, { id: "asc" }] })),
    分段查(ids, (段) => prisma.entProjectPayment.findMany({ where: { projectId: { in: 段 } }, orderBy: [{ paidAt: "asc" }, { createdAt: "asc" }, { id: "asc" }] })),
    分段查(ids, (段) => prisma.entRefund.findMany({ where: { projectId: { in: 段 } } })),
    分段查(ids, (段) => prisma.entPaymentAlloc.findMany({ where: { projectId: { in: 段 }, manual: true } })),
    分段查(ids, (段) => prisma.entProjectFinance.findMany({ where: { projectId: { in: 段 } } })),
    多合同开着() ? 分段查(ids, (段) => prisma.entProjectContract.findMany({ where: { projectId: { in: 段 } }, select: { projectId: true, status: true } })) : [],
  ]);
  const 有作废 = new Set(合同们.filter((c) => c.status === "作废").map((c) => c.projectId)), 还有效 = new Set(合同们.filter((c) => c.status !== "作废").map((c) => c.projectId));
  const 财务 = 在职财务们(org), 管 = 在职管理员们(org);
  const 出: 提醒条[] = [];
  for (const p of 项目们) {
    const f = 钱们.find((x) => x.projectId === p.id);
    if (f?.platformOrder || f?.actualSettledAt || 停了(p, f)) continue;
    // 取消已核（约定留下的）、结算已确认的，应收不看合同，照催
    if (有作废.has(p.id) && !还有效.has(p.id) && f?.cancelStatus !== "已核" && p.settleStatus !== "已确认") continue;
    const 段 = 段们.filter((s) => s.projectId === p.id);
    // 登记了就算收过，不拿付过的钱去催人；打开后登记、还没确认的由「到账等确认」提醒财务（「财务确认」关着时也不会误催）
    const 款: (到账 & { 归: "新加的" | "原来的" })[] = 到们.filter((r) => r.projectId === p.id).map((r) => ({ id: r.id, 金额分: 分(r.amount), 币种: r.currency, 汇率: r.fxRate, 已确认: true, 时刻: r.paidAt.getTime(), 归: r.part === "新加的" ? "新加的" : "原来的" }));
    const 退: 退款[] = 退们.filter((r) => r.projectId === p.id).map((r) => ({ paymentId: r.paymentId, 金额分: 分(r.amount), 币种: r.currency, 已确认: r.status === "已确认" }));
    const 手 = 手们.filter((a) => a.projectId === p.id).map((a) => ({ paymentId: a.paymentId, stageId: a.stageId, 金额分: 分(a.amount) }));
    // 老单分两份的（有「新加的」段）：原来的、新加的各冲各的，同 stage-db 分组
    const 分份 = 段.some((s) => s.part === "新加的");
    const 已冲 = new Map<string, number>();
    for (const 归 of 分份 ? (["原来的", "新加的"] as const) : [null]) {
      const 本 = 归 ? 段.filter((s) => (s.part === "新加的" ? "新加的" : "原来的") === 归) : 段;
      for (const 币 of new Set(本.map((s) => s.currency))) {
        const 阶 = 本.filter((s) => s.currency === 币).map((s) => ({ id: s.id, 序: s.sort, 金额分: 分(s.amount ?? 0), 币种: s.currency, 发货前要收: s.beforeShip, 质保金: s.retention }));
        for (const [id, 数] of 冲抵(阶, 归 ? 款.filter((x) => x.归 === 归) : 款, 退, 手).每段) 已冲.set(id, 数);
      }
    }
    // 客户拿别的币种付过：这里冲不出欠多少，不写数，让财务核
    const 异币 = 款.some((x) => !段.some((s) => s.currency === x.币种));
    const 单 = p.pooledAt ? [] : 跟单人们(org, p.ownerId);
    const 财 = await 能看的财务(org, 财务, p.id);
    const 收 = [...new Set([...单, ...(财.length ? 财 : 管)])];
    // 金额只给财务、负责人本人和系统管理员；代收的直属上级不带
    const 带钱 = (u: string) => u === p.ownerId || 财.includes(u) || 管.includes(u);
    for (const s of 段) {
      if (!s.dueAt) continue;
      const 欠 = 分(s.amount ?? 0) - (已冲.get(s.id) ?? 0);
      if (欠 <= 0) continue;
      const 到期日 = 北京日(s.dueAt), d = 隔几天(到期日, 今);
      if (d < -提前) continue;
      const 点 = d < 0 ? "前" : d < 7 ? "当" : `周${Math.floor(d / 7)}`;
      const 差话 = d < 0 ? `还有 ${-d} 天到期` : d === 0 ? "今天到期" : `已逾期 ${d} 天`;
      const 基 = { key: `due:${s.id}:${到期日}:${点}`, 标题: `款项${差话}：${p.name}`, link: `/projects/${encodeURIComponent(p.id)}`, projectId: p.id };
      const 正文 = `${s.name} · 应收日 ${到期日}`;
      const 钱话 = 异币 ? "（有别的币种到账，欠多少请财务核）" : ` · 还欠 ${元(欠).toLocaleString("zh-CN", { maximumFractionDigits: 2 })} ${s.currency}`;
      出.push({ ...基, 人们: 收.filter(带钱), 正文: 正文 + 钱话 }, { ...基, 人们: 收.filter((u) => !带钱(u)), 正文 });
    }
  }
  return 出;
}

/** 发货后 N 天还没填验收日期。「填了」= 勾了验收通过、传了验收报告，或付款阶段记到了验收事件 */
async function 验收条们(org: 组织, 今: string): Promise<提醒条[]> {
  const 过 = await 天数(催验收天数键, 默认催验收);
  const 发货们 = await prisma.entShipment.findMany({
    where: { shippedAt: { not: null }, project: { deletedAt: null, acceptancePassed: false, ...项目不在公海 } }, select: { projectId: true, shippedAt: true },
  });
  // 一单分几次发的按最后一次算
  const 末 = new Map<string, Date>();
  for (const x of 发货们) if (!末.has(x.projectId) || 末.get(x.projectId)! < x.shippedAt!) 末.set(x.projectId, x.shippedAt!);
  const ids = [...末].filter(([, t]) => 隔几天(北京日(t), 今) >= 过).map(([id]) => id);
  if (!ids.length) return [];
  const [项目们, 报告, 验过, 钱们] = await Promise.all([
    分段查(ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: 项目列 })),
    分段查(ids, (段) => prisma.attachment.findMany({ where: { projectId: { in: 段 }, tag: "验收报告", priceLogId: null }, select: { projectId: true } })),
    分段查(ids, (段) => prisma.entPaymentStage.findMany({ where: { projectId: { in: 段 }, voidedAt: null, triggerEvent: "验收", eventAt: { not: null } }, select: { projectId: true } })),
    分段查(ids, (段) => prisma.entProjectFinance.findMany({ where: { projectId: { in: 段 } } })),
  ]);
  const 填了 = new Set([...报告, ...验过].map((x) => x.projectId));
  // 催验收：取消的一律停（留下的金额只放行付款到期那条）
  return 项目们.filter((p) => { const f = 钱们.find((x) => x.projectId === p.id); return !填了.has(p.id) && !f?.cancelStatus && !停了(p, f); }).map((p) => {
    const 发货日 = 北京日(末.get(p.id)!), d = 隔几天(发货日, 今);
    return {
      人们: 跟单人们(org, p.ownerId), key: `accept:${p.id}:${发货日}:${Math.floor((d - 过) / 7)}`,
      标题: `验收日期还没填：${p.name}`, 正文: `发货已 ${d} 天（发货日 ${发货日}），勾上验收通过，或传验收报告`, link: `/projects/${encodeURIComponent(p.id)}`, projectId: p.id,
    };
  });
}

/** 款没到同意先发：到了说好付款那天起提醒「谁追」和财务，每周一次；通知不写金额，点开到发货卡 */
async function 先发条们(org: 组织, 今: string): Promise<提醒条[]> {
  const 单们 = await prisma.entShipment.findMany({
    // 撤回放行会清掉结论和日期，这里自然查不到
    where: { verdict: "先发", promisedPayAt: { not: null }, status: { not: "已取消" }, project: { deletedAt: null } },
    orderBy: { seq: "asc" }, select: { id: true, projectId: true, promisedPayAt: true, chasedById: true },
  });
  // 一个项目认最后那张先发单的日子
  const 到日 = [...new Map(单们.map((s) => [s.projectId, s])).values()].filter((s) => 北京日(s.promisedPayAt!) <= 今);
  if (!到日.length) return [];
  const ids = 到日.map((s) => s.projectId);
  const [项目们, 钱们] = await Promise.all([
    分段查(ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: 项目列 })),
    分段查(ids, (段) => prisma.entProjectFinance.findMany({ where: { projectId: { in: 段 } } })),
  ]);
  const 财务 = 在职财务们(org), 管 = 在职管理员们(org);
  const 走着 = 到日.filter((s) => !停了(项目们.find((p) => p.id === s.projectId)!, 钱们.find((f) => f.projectId === s.projectId)));
  // 收没收够只认放行时那套「款齐」；夜扫没有登录人，借一位办得了财务的人的身份算
  const 代看 = 财务[0] ?? 管[0];
  const 摆数 = 代看 ? await 放行摆数们({ id: 代看, role: "" }, 走着.map((s) => s.projectId)) : null;
  const 条们 = 走着.filter((s) => 摆数?.get(s.projectId)?.款齐 !== true).map((s) => {
    const 判不了 = 摆数?.get(s.projectId)?.款齐 !== false;
    const p = 项目们.find((x) => x.id === s.projectId)!;
    const 日 = 北京日(s.promisedPayAt!), d = 隔几天(日, 今);
    return {
      // 「谁追」离职了改通知项目负责人（负责人也停用的照 跟单人们）
      人们: [...new Set([...(s.chasedById && org.成员.has(s.chasedById) ? [s.chasedById] : p.pooledAt ? [] : 跟单人们(org, p.ownerId)), ...(财务.length ? 财务 : 管)])],
      key: `promise:${s.id}:${日}:${Math.floor(d / 7)}`,
      标题: `${d === 0 ? "说好付款的日子到了" : `说好付款日已过 ${d} 天`}：${p.name}`,
      正文: `约定付款日 ${日}，${判不了 ? "款收没收齐系统判不了，请看一下" : "款还没收齐"}`,
      link: `/projects/${encodeURIComponent(p.id)}?card=${发货卡落点}#${发货卡落点}`,
      projectId: p.id,
    };
  });
  // 打不开这个项目的人不通知
  const 人号 = [...new Set(条们.flatMap((t) => t.人们))];
  const 角色 = new Map((await 分段查(人号, (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, role: true } }))).map((u) => [u.id, u.role]));
  return Promise.all(条们.map(async (t) => {
    const 能 = await Promise.all(t.人们.map((id) => 打得开项目({ id, role: 角色.get(id) ?? "" }, org, t.projectId)));
    return { ...t, 人们: t.人们.filter((_, i) => 能[i]) };
  }));
}

/** 预计发货日前 2 天（含当天）提醒生产和发运，不写金额；键里带日子，改了预计日重新算 */
async function 发货条们(org: 组织, 今: string): Promise<提醒条[]> {
  const 人们 = [...new Set((["生产", "发运"] as const).flatMap((岗) => 指定人们(岗, org).filter((id) => 能办(岗, { id, role: "" }, org))))];
  if (!人们.length) return [];
  const 单们 = (await prisma.entShipment.findMany({
    where: { expectedAt: { not: null }, shippedAt: null, status: { notIn: ["不同意", "已发货", "已签收", "已取消"] }, project: { deletedAt: null, ...项目不在公海 } },
    orderBy: { seq: "asc" }, select: { id: true, projectId: true, expectedAt: true },
  })).filter((s) => { const d = 隔几天(今, 北京日(s.expectedAt!)); return d >= 0 && d <= 2; });
  const ids = [...new Set(单们.map((s) => s.projectId))];
  if (!ids.length) return [];
  const [项目们, 钱们] = await Promise.all([
    分段查(ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: 项目列 })),
    分段查(ids, (段) => prisma.entProjectFinance.findMany({ where: { projectId: { in: 段 } } })),
  ]);
  return 单们.flatMap((s) => {
    const p = 项目们.find((x) => x.id === s.projectId), f = 钱们.find((x) => x.projectId === s.projectId);
    // 发货的事：取消的一律停（留下的金额只放行付款到期那条）；退回商机、标了异常的和发货页同一个判断，点开没有这单就不催
    if (!p || f?.cancelStatus || 停了(p, f) || 发货停了(p)) return [];
    const 日 = 北京日(s.expectedAt!), d = 隔几天(今, 日);
    return [{ 人们, key: `ship-due:${s.id}:${日}`, 标题: `${d === 0 ? "今天要发货" : `还有 ${d} 天发货`}：${p.name}`, 正文: `预计发货日 ${日}`, link: "/shipping" }];
  });
}

/** 过期提醒从哪天起算：第一次扫到时记下，该提醒的日子在它之前的旧单不补。直接读库：走设置缓存会读到记之前的空值 */
export const 发货过期起算键 = "enterprise.ship_late_since";
async function 过期起算日(今: string): Promise<string> {
  const 行 = await prisma.setting.upsert({ where: { key: 发货过期起算键 }, create: { key: 发货过期起算键, value: JSON.stringify(今) }, update: {} });
  return JSON.parse(行.value) as string;
}
const 起的工作日 = (日: string): string => (是工作日(日) ? 日 : 起的工作日(下一天(日)));

/** 过了预计发货日还没发：之后第一个工作日提醒该办的人和负责人，各一次；不写金额 */
async function 过期条们(org: 组织, 今: string): Promise<提醒条[]> {
  const 起 = await 过期起算日(今);
  if (!是工作日(今)) return [];
  const 单们 = (await prisma.entShipment.findMany({
    where: { expectedAt: { not: null }, shippedAt: null, status: { notIn: ["不同意", "已发货", "已签收", "已取消"] }, project: { deletedAt: null, ...项目不在公海 } },
    orderBy: { seq: "asc" }, select: { id: true, projectId: true, expectedAt: true, status: true },
  })).filter((s) => { const 日 = 北京日(s.expectedAt!); return 日 < 今 && 起的工作日(下一天(日)) >= 起; });
  const 项目们 = await 在走的项目(单们.map((s) => s.projectId));
  const 出: 提醒条[] = [];
  for (const s of 单们) {
    const p = 项目们.get(s.projectId);
    if (!p) continue;
    // 停在哪步找哪步的人：待备货找生产，待放行找财务，已备好等负责人提，放行以后找发运
    const 岗 = s.status === "待备货" ? "生产" : s.status === "已放行" || s.status === "已安排" ? "发运" : null;
    const 卡 = `/projects/${encodeURIComponent(p.id)}?card=${发货卡落点}#${发货卡落点}`;
    const 办 = 岗 ? 指定人们(岗, org).filter((id) => 能办(岗, { id, role: "" }, org)) : s.status === "待放行" ? await 能看的财务(org, 在职财务们(org), p.id) : [];
    const 日 = 北京日(s.expectedAt!);
    const 基 = { key: `ship-late:${s.id}:${日}`, 标题: `过了预计发货日还没发：${p.name}`, 正文: `预计发货日 ${日}，现在是「${s.status}」`, projectId: p.id };
    出.push(
      { ...基, 人们: 办, link: 岗 ? "/shipping" : 卡 },
      { ...基, 人们: 跟单人们(org, p.ownerId).filter((u) => !办.includes(u)), link: 卡 },
    );
  }
  return 出;
}

const 催签收天数 = 7;
/** 发出满 7 天还没点「已签收」：提醒负责人一次 */
async function 签收条们(org: 组织, 今: string): Promise<提醒条[]> {
  const 起 = await 过期起算日(今);
  if (!是工作日(今)) return [];
  const 单们 = (await prisma.entShipment.findMany({
    where: { status: "已发货", shippedAt: { not: null }, signedAt: null, project: { deletedAt: null, ...项目不在公海 } },
    orderBy: { seq: "asc" }, select: { id: true, projectId: true, shippedAt: true },
  })).filter((s) => {
    const 满日 = 北京日(new Date(s.shippedAt!.getTime() + 催签收天数 * 天));
    return 满日 <= 今 && 起的工作日(满日) >= 起;
  });
  const 项目们 = await 在走的项目(单们.map((s) => s.projectId));
  return 单们.flatMap((s) => {
    const p = 项目们.get(s.projectId);
    if (!p) return [];
    const 日 = 北京日(s.shippedAt!);
    return [{
      人们: 跟单人们(org, p.ownerId), key: `sign-late:${s.id}:${日}`, 标题: `发货 ${隔几天(日, 今)} 天还没签收：${p.name}`,
      正文: `发货日 ${日}，货到了请点「已签收」`, link: `/projects/${encodeURIComponent(p.id)}?card=${发货卡落点}#${发货卡落点}`, projectId: p.id,
    }];
  });
}

/** 发货的事还在走的项目。取消的一律停；退回商机、标了异常的和发货页同一个判断，点开办不了就不催 */
async function 在走的项目(全: readonly string[]): Promise<Map<string, 项目>> {
  const ids = [...new Set(全)];
  const [项目们, 钱们] = await Promise.all([
    分段查(ids, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: 项目列 })),
    分段查(ids, (段) => prisma.entProjectFinance.findMany({ where: { projectId: { in: 段 } } })),
  ]);
  return new Map(项目们.filter((p) => { const f = 钱们.find((x) => x.projectId === p.id); return !f?.cancelStatus && !停了(p, f) && !发货停了(p); }).map((p) => [p.id, p]));
}

// ---------------------------------------------------------------- 发

const 记号前缀 = `${到期记号键前缀}fin:`;
export const 财务合并键前缀 = "fin-remind:";
const 汇总列几个 = 10;

export function 合并文(行们: readonly { 标题: string; 正文: string }[]): { 标题: string; 正文: string } {
  if (行们.length === 1) return 行们[0];
  return {
    标题: `今天有 ${行们.length} 条财务提醒`,
    正文: [...行们.slice(0, 汇总列几个).map((x, i) => `${i + 1}. ${x.标题}（${x.正文}）`), ...(行们.length > 汇总列几个 ? [`等 ${行们.length} 条`] : [])].join("\n"),
  };
}

const 财务种: 汇总种 = {
  种: "财务提醒", 类名: "财务提醒", kind: "财务提醒", 称: "财务提醒",
  文: (条们) => ({ ...合并文(条们.map((x) => x.附 as { 标题: string; 正文: string })), 链接: (条们[0].附 as { link: string }).link }),
};

/** 铃铛里每人每天 1 行：按今天全部记号行重算；有新的并进来就重标未读。还催 = 这一遍付款到期还该催的（人\n键），不在里面的到期条（作废、收齐、取消、删段）不列；null = 这一遍没扫成，照旧全列 */
async function 合并铃铛行(今: string, 还催: ReadonlySet<string> | null): Promise<void> {
  const 零点 = new Date(`${今}T00:00:00+08:00`);
  const 记号们 = await prisma.entNotice.findMany({
    where: { dedupeKey: { startsWith: 记号前缀 }, createdAt: { gte: 零点, lt: new Date(零点.getTime() + 天) } },
    orderBy: [{ createdAt: "asc" }, { dedupeKey: "asc" }], select: { userId: true, dedupeKey: true, title: true, body: true, link: true, createdAt: true },
  });
  const 按人 = new Map<string, typeof 记号们>();
  for (const r of 记号们) 按人.set(r.userId, [...(按人.get(r.userId) ?? []), r]);
  const 键 = `${财务合并键前缀}${今}`;
  for (const [userId, 全] of 按人) {
    const 行 = 全.filter((r) => !还催 || !r.dedupeKey.startsWith(`${记号前缀}due:`) || 还催.has(`${userId}\n${r.dedupeKey}`));
    // 一条不剩：标已读，不留一行未读催着已经没有的事（同 due-notice.ts）；人读过的也改记成清空，回来时照样重标未读
    if (!行.length) { await prisma.entNotice.updateMany({ where: { userId, dedupeKey: 键, createdAt: { lte: 全[全.length - 1].createdAt } }, data: { readAt: 清空已读时刻 } }); continue; }
    const 文 = 合并文(行.map((r) => ({ 标题: r.title, 正文: r.body })));
    const title = 通知文字打码(文.标题).slice(0, 200), body = 通知文字打码(文.正文).slice(0, 2000), link = 行[0].link;
    const 最新 = 行[行.length - 1].createdAt, id = randomUUID();
    const r = await prisma.entNotice.upsert({
      where: { userId_dedupeKey: { userId, dedupeKey: 键 } },
      create: { id, userId, kind: "财务提醒", title, body, link, dedupeKey: 键, createdAt: 最新, feishuStatus: "没推", feishuError: "站内合并行不推（飞书走汇总）" },
      update: {},
      select: { id: true, createdAt: true, title: true, body: true, readAt: true },
    });
    if (r.id === id) continue;
    // 清空过又有内容了（到账误记删掉等）：重标未读。这一遍到期没扫成（还催 = null）时列的可能是已了结的，不翻
    const 回来了 = !!还催 && r.readAt?.getTime() === 清空已读时刻.getTime();
    if (最新 > r.createdAt) await prisma.entNotice.update({ where: { id: r.id }, data: { title, body, link, readAt: null, createdAt: 最新 } });
    // 两边同时扫、先扫的后写完，会少几条：文字不同就改回来，不重标未读
    else if (回来了 || r.title !== title || r.body !== body) await prisma.entNotice.update({ where: { id: r.id }, data: { title, body, link, ...(回来了 ? { readAt: null } : {}) } });
  }
}

/** 发一批：记过的不再发。回新记了几条 */
async function 发(条们: readonly 提醒条[], 现在: Date, 还催: ReadonlySet<string> | null): Promise<number> {
  let 数 = 0;
  await 在一轮里(async (轮) => {
    for (const t of 条们) {
      for (const u of t.人们) {
        数 += await 轮.记([u], 财务种, t.标题, { kind: "财务提醒", title: t.标题, body: t.正文, link: t.link, key: `${记号前缀}${t.key}`, 记号时刻: 现在 }, 1,
          { 标题: t.标题, 正文: t.正文, link: t.link });
      }
    }
  });
  await 合并铃铛行(北京日(现在), 还催);
  return 数;
}

/** 项目负责人账号停用了的那些条，正文前面写明（T-1215）；收的人照 跟单人们，不动 */
async function 注停用(条们: readonly 提醒条[]): Promise<提醒条[]> {
  const 项目们 = await 分段查([...new Set(条们.flatMap((t) => t.projectId ?? []))], (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, ownerId: true } }));
  const 话 = new Map<string, string>();
  for (const id of new Set(项目们.map((p) => p.ownerId))) if (id) 话.set(id, await 停用话(id));
  return 条们.map((t) => ({ ...t, 正文: `${话.get(项目们.find((p) => p.id === t.projectId)?.ownerId ?? "") ?? ""}${t.正文}` }));
}

/** 扫一遍，回新记了几条。总开关关着、不是企业版、没到北京 09:00 直接回 0。一处出错不拦别处，从不抛 */
export async function 财务提醒扫一遍(现在: Date = new Date()): Promise<number> {
  if (!财务板块开着() || new Date(现在.getTime() + 8 * 3_600_000).getUTCHours() < 9) { 记夜扫没跑("财务提醒"); return 0; }
  try {
    if (await 视图中跳过()) { 记夜扫没跑("财务提醒"); return 0; }
    await 刷新公司自定日();
    const org = await 读组织(), 今 = 北京日(现在);
    const 条们: 提醒条[] = [];
    let 还催: Set<string> | null = null;
    for (const [名, 取] of [["付款到期", 阶段条们], ["催验收", 验收条们], ["先发到日", 先发条们], ["发货临近", 发货条们], ["发货过期", 过期条们], ["催签收", 签收条们]] as const) {
      try {
        const 本 = await 看全部(() => 取(org, 今));
        条们.push(...本);
        if (名 === "付款到期") 还催 = new Set(本.flatMap((t) => t.人们.map((u) => `${u}\n${记号前缀}${t.key}`)));
      } catch (e) {
        console.error(`[财务提醒] ${名}没扫成，下一遍再试`, e);
        记夜扫结果("财务提醒", { e }, 0);
      }
    }
    try {
      const 人 = { 财务: 在职财务们(org), 管: 在职管理员们(org) };
      条们.push(...(await 看全部(() => 等处理条们(人, org, 现在))));
    } catch (e) {
      console.error("[财务提醒] 没人处理没扫成，下一遍再试", e);
      记夜扫结果("财务提醒", { e }, 0);
    }
    return await 发(await 看全部(() => 注停用(条们)), 现在, 还催);
  } catch (e) {
    console.error("[财务提醒] 这一遍没扫成，下一遍再试", e);
    记夜扫结果("财务提醒", { e }, 0);
    return 0;
  }
}

const g = globalThis as unknown as { __entFinanceRemindAt?: number };
/** 钟每分钟来一次，隔 5 分钟才真扫 */
export async function 钟上财务提醒(现在: Date = new Date()): Promise<number> {
  if (!财务板块开着()) { 记夜扫没跑("财务提醒"); return 0; }
  const 隔 = g.__entFinanceRemindAt === undefined ? null : 现在.getTime() - g.__entFinanceRemindAt;
  if (隔 !== null && 隔 >= 0 && 隔 < 5 * 60_000) { 记夜扫没跑("财务提醒"); return 0; }
  g.__entFinanceRemindAt = 现在.getTime();
  return 财务提醒扫一遍(现在);
}
export function 忘掉财务提醒节流(): void {
  g.__entFinanceRemindAt = undefined;
}
