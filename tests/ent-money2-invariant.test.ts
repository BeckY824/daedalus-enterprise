/**
 * 底层规则随机核对（T-1407）：丢单和取消的退款、开票作废红字、提成固定。固定种子随机做动作，每步后核账；
 * 红了按打出来的种子和步骤复现。MONEY2_GROUPS / MONEY2_STEPS 可放大。数据都是编的；时间用注入的固定毫秒数。
 * 动作都走产品入口；被产品拒绝的算正常，跳过。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", async (原) => ({ ...(await 原<object>()), useRouter: () => ({ refresh() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 确认回款, 列发票 } from "@/packs/finance/lib/proof-db";
import { 记回款 } from "@/packs/finance/lib/payment-db";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import { 读应收 } from "@/packs/finance/lib/board/stage-receivable";
import { 填结算, 确认结算, 撤销确认结算 } from "@/packs/finance/lib/settle-write";
import { 提成范围of } from "@/packs/finance/lib/commission";
import { 存提成分配, 改提成比例 } from "@/packs/finance/ui/projects/commission-actions";
import * as 退动 from "@/packs/finance/ui/projects/id/finance/refund-actions";
import { 建发票Action, 作废发票Action } from "@/packs/finance/ui/projects/id/proof-actions";
import { 改项目节点 } from "@/app/(app)/projects/actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人, 同事: 人, 客户id = "";
const T0 = 1_900_000_000_000;
const 组数 = Number(process.env.MONEY2_GROUPS) || 30, 步数 = Number(process.env.MONEY2_STEPS) || 12;
const 合同 = 10000;
const 次: Record<string, number> = {};
const 记 = (k: string) => { 次[k] = (次[k] ?? 0) + 1; };
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };

beforeAll(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director"); 销售 = await 造人("s1", "SALES", "sales"); 财务 = await 造人("fin", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  await prisma.projectExceptionCategory.upsert({ where: { id: "dispute-cancel" }, update: {}, create: { id: "dispute-cancel", name: "编造取消类" } });
  同事 = await 造人("s2", "SALES", "sales");
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } })).id;
  忘掉企业版范围();
  for (const k of ["finance-mgmt", "finance-board", "finance-proof", "multi-contract", "invoice-by-amount"]) await 写能力开关(k as "finance-mgmt", true);
  invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0);
  await 记启用时间(new Date(0));
  invalidateSettingsCache();
});
afterAll(async () => { vi.useRealTimers(); 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); await prisma.$disconnect(); });

/** mulberry32 */
function 随机(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const 分 = (n: number) => Math.round(n * 100);
const 和 = <T,>(行: readonly T[], f: (x: T) => number) => 行.reduce((n, x) => n + f(x), 0);

/* ---------- 每条规则一个核对函数：返回错话，空串 = 对 ---------- */
const 查退款不超多收 = (退: number, 到: number, 应: number) => (退 <= Math.max(0, 到 - 应) ? "" : `确认退款 ${退} > 到账 ${到} − 应付 ${应}`);
const 查核过才能退 = (取消了: boolean, 核过: boolean, 登记成了: boolean) => (取消了 && !核过 && 登记成了 ? "没核留下多少就登记进了退款" : "");
const 查已开票 = (产品: number | null, 票: { amount: number | null; voidedAt: Date | null }[]) => {
  if (!票.length) return ""; // 从没录过票 = 手填数
  const 合 = 和(票.filter((i) => !i.voidedAt), (i) => 分(i.amount ?? 0));
  return 产品 != null && 分(产品) === 合 ? "" : `已开票 ${产品}，有效蓝字加红字合计 ${合 / 100}`;
};
const 查红字只减一次 = (重号: boolean, 前: number, 后: number) => (重号 && 前 !== 后 ? `同号红字又减了一次 ${前}→${后}` : "");
const 查提成不变 = (固定: string | null, 现: string) => (固定 != null && 固定 !== 现 ? `固定的提成变了 ${固定} → ${现}` : "");
const 查改回 = (核: { cancelStatus: string | null; cancelKeepAmount: number | null } | null, 应收: number | undefined, 应: number) =>
  (核?.cancelStatus || 核?.cancelKeepAmount != null ? "改回后核定数还在" : 应收 !== 分(应) ? `改回后应收 ${应收}，合同 ${分(应)}` : "");
const 查留痕 = (前: number, 后: number) => (后 > 前 ? "" : "动作成功但日志没加");

it("每个核对函数喂坏数都会红", () => {
  const 票 = [{ amount: 100, voidedAt: null }, { amount: -30, voidedAt: null }, { amount: 50, voidedAt: new Date(T0) }];
  expect([查退款不超多收(100, 100, 0), 查核过才能退(true, true, true), 查已开票(70, 票), 查红字只减一次(true, 70, 70), 查提成不变("a", "a"), 查改回(null, 100, 1), 查留痕(1, 2)]).toEqual(Array(7).fill(""));
  for (const 话 of [查退款不超多收(101, 100, 0), 查核过才能退(true, false, true), 查已开票(120, 票), 查红字只减一次(true, 70, 40), 查提成不变("a", "b"), 查改回({ cancelStatus: "已核", cancelKeepAmount: 1 }, 100, 1), 查改回(null, 0, 1), 查留痕(2, 2)]) expect(话).not.toBe("");
});

type 果 = { ok: boolean; error?: string };
const 位置 = (订单: boolean) => (订单 ? ({ phase: "订单", node: "生产备货" } as const) : ({ phase: "商机", node: "首款到账" } as const));
async function 建单(seed: number): Promise<string> {
  vi.setSystemTime(T0 + seed * 1_000_000);
  const id = (await prisma.project.create({ data: { name: `编造订单${seed}`, customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, ...位置(seed % 2 === 0), contractAmount: 合同, contractCurrency: "CNY" } })).id;
  await prisma.projectMember.create({ data: { projectId: id, userId: 同事.id, inviteStatus: "JOINED" } });
  忘掉企业版范围();
  return id;
}
const 丢或取消 = (id: string, 订单: boolean) => (订单
  ? 以(销售, () => 改项目节点(id, { ...位置(订单), result: "异常状态" }, { categoryId: "dispute-cancel", 备注: "编造原因" }))
  : 以(销售, () => 改项目节点(id, { ...位置(订单), result: "丢单" }, { 备注: "编造原因" })));
const 核 = (id: string, keep: number) => 以(财务, () => 退动.确认取消Action(id, keep === 0 ? { keep, 清掉: true } : { keep }));
async function 应付(id: string): Promise<number> {
  const p = await prisma.project.findUniqueOrThrow({ where: { id } }), f = await prisma.entProjectFinance.findUnique({ where: { projectId: id } });
  const 结 = p.settleStatus === "已确认" ? p.settleAmount! : 合同;
  return p.result && f?.cancelStatus === "已核" ? f.cancelKeepAmount ?? 结 : 结;
}
/** 财务确认退款成功那一刻核账 */
async function 查这次退款(id: string): Promise<string> {
  const 退 = await prisma.entRefund.findMany({ where: { projectId: id, status: "已确认" } });
  const 款 = await prisma.entProjectPayment.findMany({ where: { projectId: id, confirmedAt: { not: null } } });
  return 查退款不超多收(和(退, (x) => 分(x.amount)), 和(款, (x) => 分(x.amount)), 分(await 应付(id)));
}
async function 跑一组(seed: number): Promise<string[]> {
  const r = 随机(seed), 挑 = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const 订单 = seed % 2 === 0;
  const 位 = 位置(订单);
  const id = await 建单(seed);
  const 项目 = () => prisma.project.findUniqueOrThrow({ where: { id } });
  const 财 = () => prisma.entProjectFinance.findUnique({ where: { projectId: id } });
  const 票们 = () => prisma.entProjectInvoice.findMany({ where: { projectId: id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  const 有效合 = async () => 和((await 票们()).filter((i) => !i.voidedAt), (i) => 分(i.amount ?? 0));
  const 日志数 = async () => (await prisma.auditLog.count()) + (await prisma.projectNodeLog.count({ where: { projectId: id } }));
  const 提成 = async () => { const c = await prisma.entCommission.findUnique({ where: { projectId: id } }); return JSON.stringify(c && [c.fixedAt, c.fixedDeal, c.fixedBase, c.fixedTotal, c.fixedRateBase, c.fixedRatePremium]); }; // 固定数；组员分配固定后仍可改，不算在内
  const 取消了 = async () => !!(await 项目()).result;
  const 步: string[] = [], 错: string[] = [];
  let 固定: string | null = null, 序 = 0, 票号 = 0;

  const 做们: Record<string, () => Promise<果 | null>> = {
    收款: async () => {
      const n = 挑([1000, 3000, 6000, 10000]) + seed + 序 / 100; // 错开金额，免得被当成记重了
      const a = await 以(销售, () => 记回款(销售, id, { paidAt: 北京日(new Date(T0)), currency: "CNY", amount: n }));
      if (!a.ok || !a.id) return a;
      return 以(财务, () => 确认回款(财务, a.id!, new Date(), "cash"));
    },
    丢单或取消: async () => ((await 取消了()) ? null : 丢或取消(id, 订单)),
    改回: async () => {
      if (!(await 取消了())) return null;
      const a = await 以(销售, () => 改项目节点(id, { ...位, result: null }));
      if (a.ok) {
        const p = await 项目();
        const 收 = await 以(财务, () => 读应收(prisma as never, id));
        错.push(查改回(await 财(), 收 && 收 !== "平台单" ? 收.行们?.[0]?.分 : undefined, p.settleStatus === "已确认" ? p.settleAmount! : 合同));
        记("断言:改回");
      }
      return a;
    },
    核留下: async () => 核(id, 挑([0, 0, 1000])),
    登记退款: async () => {
      const 款 = await prisma.entProjectPayment.findMany({ where: { projectId: id, confirmedAt: { not: null } }, orderBy: { id: "asc" } });
      if (!款.length) return null;
      const x = 挑(款), 消 = await 取消了(), 核过 = (await 财())?.cancelStatus === "已核";
      const a = await 以(销售, () => 退动.发起退款Action(id, { paymentId: x.id, amount: 挑([500, 1000, x.amount]), currency: "CNY", reason: "编造原因" }));
      错.push(查核过才能退(消, 核过, a.ok));
      if (消 && !核过) 记("断言:核过才能退");
      return a;
    },
    确认退款: async () => {
      const 单 = await prisma.entRefund.findFirst({ where: { projectId: id, status: "待确认" }, orderBy: { id: "asc" } });
      if (!单) return null;
      const a = await 以(财务, () => 退动.确认退款(单.id));
      if (a.ok) { 错.push(await 查这次退款(id)); 记("断言:退款不超多收"); }
      return a;
    },
    录发票: async () => 以(财务, () => 建发票Action(id, { amount: 挑([500, 1000, 3000]), currency: "CNY", invoiceDate: new Date(T0).toISOString(), invoiceNo: `B${seed}-${++票号}` } as never)),
    作废: async () => {
      const 有 = (await 票们()).filter((i) => !i.voidedAt);
      return 有.length ? 以(财务, () => 作废发票Action(挑(有).id, "开错了", r() < 0.5)) : null;
    },
    录红字: async () => {
      const 蓝 = (await 票们()).filter((i) => (i.amount ?? 0) > 0);
      if (!蓝.length) return null;
      const 红 = (await 票们()).filter((i) => (i.amount ?? 0) < 0 && !i.voidedAt);
      const 原 = 红.length && r() < 0.5 ? 挑(红) : null;
      const 前 = await 有效合();
      const a = await 以(财务, () => 建发票Action(id, { amount: 原 ? 原.amount! : -挑(蓝).amount!, currency: "CNY", invoiceDate: new Date(T0).toISOString(), invoiceNo: 原 ? 原.invoiceNo! : `R${seed}-${++票号}`, red: true, redChecked: r() < 0.5 } as never));
      错.push(查红字只减一次(!!原, 前, await 有效合()));
      if (原) 记("断言:同号红字");
      return a;
    },
    确认结算: async () => {
      if ((await 项目()).settleStatus === "已确认") return null;
      const n = 挑([8000, 10000, 12000]);
      const 填 = await 以(财务, () => 填结算(财务, id, { 结算金额: n, 币种: "CNY", 底价: 5000 }, new Date()));
      const c = await prisma.entCommission.findUnique({ where: { projectId: id } });
      const a = await 以(财务, () => 确认结算(财务, id, { 结算金额: n, 币种: "CNY", 底价: c?.basePrice ?? null, 底价币种: c?.basePriceCurrency ?? null }, new Date()));
      if (a.ok && (await prisma.entCommission.findUnique({ where: { projectId: id } }))?.fixedAt) { 固定 = await 提成(); 记("提成固定了"); }
      return a.ok ? a : 填.ok ? 填 : a; // 只填成、确认被拒也算动过
    },
    撤销结算: async () => {
      const p = await 项目();
      if (p.settleStatus !== "已确认") return null;
      const a = await 以(管, () => 撤销确认结算(管, id, "编造原因", p.settleConfirmedAt!.getTime(), new Date()));
      if (a.ok) 固定 = null;
      return a;
    },
    改比例: async () => 以(管, () => 改提成比例({ [提成范围of(null)]: { 底价比例: 挑([1, 2, 3]), 溢价比例: 挑([10, 20, 30]) } })) as Promise<果>,
    改分配: async () => 以(管, () => 存提成分配(id, { [同事.id]: 挑([10, 30, 60]) })) as Promise<果>,
  };
  // 退款要先收款、丢单或取消、核过，这几步加大权重，不然很少走到
  const 权: Record<string, number> = { 收款: 2, 丢单或取消: 2, 核留下: 3, 登记退款: 4, 确认退款: 4, 录红字: 2 };
  const 名 = Object.keys(做们).flatMap((k) => Array<string>(权[k] ?? 1).fill(k));

  for (let i = 0; i < 步数; i++) {
    const k = 挑(名);
    vi.setSystemTime(T0 + seed * 1_000_000 + ++序 * 1000);
    const 前日志 = await 日志数();
    错.length = 0;
    const a = await 做们[k]();
    if (!a) continue;
    if (!a.ok) 记(`拒:${k}:${(a.error ?? "").slice(0, 16)}`);
    步.push(`${k}${a.ok ? "" : `(拒:${a.error})`}`);
    if (a.ok) {
      记(k);
      // 比例、分配填的和现在一样 = 没变、不留痕
      if ((a as { 变了?: boolean }).变了 !== false) 错.push(查留痕(前日志, await 日志数()));
    }
    // 丢单、取消、改回会按结局清 / 补提成，不在「固定后不变」里：重新记
    if (固定 != null && (k === "丢单或取消" || k === "改回") && a.ok) 固定 = null;
    错.push(查提成不变(固定, await 提成()));
    if (固定 != null) 记("断言:提成不变");
    const 列 = await 以(财务, () => 列发票(财务, id));
    if (列.ok) { 错.push(查已开票(列.合计.数, await 票们())); 记("断言:已开票"); }
    const 坏 = 错.filter(Boolean);
    if (坏.length) return [`种子 ${seed}（${订单 ? "订单阶段取消" : "商机丢单"}）：${坏.join("；")}\n步骤：${步.join(" → ")}`];
  }
  return [];
}

/**
 * 短序列：建合同、多收、丢单或取消、核留下、财务确认退、改回、再退。单数组第一次只退多收的一部分，改回后再退剩下的多收；
 * 双数对组第一次把能退的退光，改回后再退必须进不来。返回错话和这一组核了几次「退款不超多收」。
 */
async function 跑短序列(n: number): Promise<{ 错: string[]; 核了: number; 再退成: boolean; 再退拒: boolean }> {
  const seed = 1000 + n, 订单 = seed % 2 === 0, 退光 = n % 4 < 2, 超 = 2000 + n * 2, keep = n % 3 === 0 ? 1000 : 0;
  const id = await 建单(seed);
  const 出 = { 错: [] as string[], 核了: 0, 再退成: false, 再退拒: false };
  let 序 = 0;
  const 走 = async <T extends 果>(名: string, fn: () => Promise<T>): Promise<T> => {
    vi.setSystemTime(T0 + seed * 1_000_000 + ++序 * 1000);
    const a = await fn();
    if (!a.ok) 出.错.push(`短序列 ${n}：${名}被拒：${a.error}`);
    return a;
  };
  const 收 = await 走("收款", () => 以(销售, () => 记回款(销售, id, { paidAt: 北京日(new Date(T0)), currency: "CNY", amount: 合同 + 超 })));
  if (!收.ok || !收.id) return 出;
  await 走("确认到账", () => 以(财务, () => 确认回款(财务, 收.id!, new Date(), "cash")));
  await 走("丢单或取消", () => 丢或取消(id, 订单));
  await 走("核留下", () => 核(id, keep));
  const 款 = await prisma.entProjectPayment.findFirstOrThrow({ where: { projectId: id, confirmedAt: { not: null } } });
  const 登记 = (amount: number) => 以(销售, () => 退动.发起退款Action(id, { paymentId: 款.id, amount, currency: "CNY", reason: "编造原因" }));
  const 确认 = async () => {
    const 单 = await prisma.entRefund.findFirstOrThrow({ where: { projectId: id, status: "待确认" } });
    if (!(await 走("确认退款", () => 以(财务, () => 退动.确认退款(单.id)))).ok) return false;
    出.错.push(await 查这次退款(id));
    出.核了++;
    return true;
  };
  const 头笔 = 退光 ? 合同 + 超 - keep : 超 / 2 - 1;
  await 走("登记退款", () => 登记(头笔));
  await 确认();
  await 走("改回", () => 以(销售, () => 改项目节点(id, { ...位置(订单), result: null })));
  if (退光) {
    出.再退拒 = !(await 登记(500)).ok;
    if (!出.再退拒) await 确认(); // 进得来就让核账说话
  } else {
    await 走("再登记退款", () => 登记(超 / 2 + 1));
    出.再退成 = await 确认();
  }
  出.错 = 出.错.filter(Boolean);
  return 出;
}

describe("丢单和取消的退款、开票作废红字、提成固定（T-1407）", () => {
  it("短序列：多收后丢单或取消、退、改回、再退，「退款不超多收」至少核 20 次", async () => {
    const 果们 = [];
    for (let n = 1; n <= 24; n++) 果们.push(await 跑短序列(n));
    expect(果们.flatMap((x) => x.错).join("\n")).toBe("");
    const 核了 = 和(果们, (x) => x.核了);
    console.log("T-1407 短序列", JSON.stringify({ 核了, 再退成: 果们.filter((x) => x.再退成).length, 再退拒: 果们.filter((x) => x.再退拒).length }));
    expect(核了).toBeGreaterThanOrEqual(20);
    expect(果们.filter((x) => x.再退成).length).toBe(12);
    expect(果们.filter((x) => x.再退拒).length).toBe(12);
  }, 120_000);

  it(`随机 ${组数} 组、每组 ${步数} 步，每步后规则都成立`, async () => {
    const 坏: string[] = [];
    for (let seed = 1; seed <= 组数; seed++) 坏.push(...(await 跑一组(seed)));
    console.log("T-1407 次数", JSON.stringify(次));
    expect(坏.join("\n\n")).toBe("");
  }, Math.max(120_000, 组数 * 4000));
});
