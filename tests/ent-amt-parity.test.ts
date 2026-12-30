/**
 * 金额第二刀 随机对拍（1214A amtT1）：同一批编造数据，合同 / 已开票 / 已回款 / 待回款四个数，
 * 在 开票页、结算卡、提成卡、项目详情、客户页、看板、数据页、复盘、首页 AI 上一致。
 * 每一处都调页面真正调用的那个函数（读开票页、读项目详情、客户页项目列表、读项目列表（看板）、项目现在、复盘概况of、TOOLS.list_projects）。
 * 5 个固定种子 x 3 种开关组合：
 *   全关        = 线上（对拍基准 6978551b 的行为：合同取项目那一格、已开票取手填格、已回款只算本位币、不折算）
 *   只开财务管理 = 线上（同上；新能力三开关都没开）
 *   全开        = 多合同 + 去勾选 + 凭证 + 回款汇率都开：合同取合同合计、已开票取发票合计、外币回款折人民币
 * 造数含多币种合同、负数补充协议、作废合同、作废发票、已确认结算、缺汇率的外币回款。
 * 有意不同的（写在对应断言旁）：数据页 / 看板列头 / AI 的金额合计是「展示金额」，已确认结算优先于合同，所以和「合同」列不是同一个数。
 * 数据全是编的，时间用固定毫秒数，不依赖今天的日期。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/enterprise/field-perm", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/field-perm")>();
  return { ...m, 字段权限of: async () => (_: string) => "改" };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 读开票页 } from "@/packs/finance/lib/invoice-list";
import { 读项目列表 } from "@/lib/project/list";
import { 客户页项目列表 } from "@/app/(app)/customers/[id]/project-zone";
import { 项目现在 } from "@/packs/board/ui/overview/project-stats";
import { 复盘概况of } from "@/packs/board/lib/review-extras-db";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

const { 读项目详情 } = await import("@/app/(app)/projects/[id]/load");

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人;
const T0 = 1_900_000_000_000;
const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
const ctx = (u: 人) => ({ userId: u.id, userName: u.name, b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] as never[] });
const 开关们 = async (v: { 财务管理?: boolean; 多合同?: boolean; 去勾选?: boolean; 凭证?: boolean; 回款汇率?: boolean }) => {
  await 写能力开关("finance-mgmt", v.财务管理 ?? false);
  await 写能力开关("multi-contract", v.多合同 ?? false);
  await 写能力开关("invoice-by-amount", v.去勾选 ?? false);
  await 写能力开关("finance-proof", v.凭证 ?? false);
  await 写能力开关("payment-fx", v.回款汇率 ?? false);
  invalidateSettingsCache();
};
type 组合 = { 名: string; 开: Parameters<typeof 开关们>[0]; 新: boolean; 财: boolean };
const 组合们: 组合[] = [
  { 名: "全关（= 线上）", 开: {}, 新: false, 财: false },
  { 名: "只开财务管理（= 线上）", 开: { 财务管理: true }, 新: false, 财: true },
  { 名: "全开", 开: { 财务管理: true, 多合同: true, 去勾选: true, 凭证: true, 回款汇率: true }, 新: true, 财: true },
];
const 种子们 = [101, 202, 303, 404, 505];

/** mulberry32：固定种子的伪随机 */
const 随机of = (seed: number) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

type 合同造 = { kind: string; amount: number; currency: string; status: string };
type 发票造 = { amount: number; currency: string; 作废: boolean };
type 回款造 = { amount: number; currency: string; fxRate: number | null; 确认: boolean };
type 单 = { 名: string; 项目格: number; 手填已开票: number; 合同们: 合同造[]; 发票们: 发票造[]; 回款们: 回款造[]; 结算确认: number | null };

/** 一个种子造 6 个订单；每个订单随机带合同行 / 发票 / 回款 / 结算 */
function 造单们(seed: number): 单[] {
  const r = 随机of(seed);
  const 整 = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  return Array.from({ length: 6 }, (_, i) => {
    const 有结算 = r() < 0.3;
    const 合同们: 合同造[] = [];
    if (r() < 0.75) {
      合同们.push({ kind: "主合同", amount: 整(5, 40) * 100, currency: "CNY", status: "生效" });
      if (r() < 0.6) 合同们.push({ kind: "补充协议", amount: r() < 0.5 ? 整(1, 5) * 100 : -整(1, 4) * 50, currency: "CNY", status: "生效" }); // 负数补充协议（减额）
      if (r() < 0.4) 合同们.push({ kind: "补充协议", amount: 整(1, 9) * 100, currency: "CNY", status: "作废" });
      if (!有结算 && r() < 0.5) 合同们.push({ kind: "主合同", amount: 整(1, 9) * 100, currency: "USD", status: "生效" }); // 有结算的不造美元合同（展示金额里结算优先）
    }
    const 发票们: 发票造[] = [];
    const n票 = r() < 0.6 ? 整(1, 3) : 0;
    for (let k = 0; k < n票; k++) 发票们.push({ amount: 整(1, 20) * 50, currency: "CNY", 作废: r() < 0.3 });
    if (发票们.some((x) => !x.作废) && r() < 0.3) 发票们.push({ amount: 整(1, 5) * 100, currency: "USD", 作废: false }); // 美元发票只在已有人民币有效发票时造
    const 回款们: 回款造[] = [];
    const n回 = 整(0, 3);
    for (let k = 0; k < n回; k++) {
      const 外币 = r() < 0.45;
      回款们.push({ amount: 整(1, 12) * 100, currency: 外币 ? "USD" : "CNY", fxRate: 外币 && r() < 0.65 ? 7 : null, 确认: r() < 0.4 }); // fxRate null = 缺汇率
    }
    return { 名: `编造订单${seed}-${i}`, 项目格: 整(2, 30) * 100, 手填已开票: r() < 0.5 ? 整(1, 10) * 100 : 0, 合同们, 发票们, 回款们, 结算确认: 有结算 ? 整(3, 25) * 100 : null };
  });
}

type 造好 = { 单: 单; id: string; customerId: string };
async function 落库(单们: 单[]): Promise<造好[]> {
  const 出: 造好[] = [];
  let 序 = 0;
  for (const 单 of 单们) {
    序++;
    const c = await prisma.customer.create({ data: { name: `编造客户${单.名}`, phone: `137${String(序 + 单.名.length).padStart(4, "0")}${String(Math.abs(单.项目格)).padStart(4, "0")}`.slice(0, 11), salesOwnerId: 销售.id } });
    const p = await prisma.project.create({
      data: {
        name: 单.名, customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY",
        contractAmount: 单.项目格, contractCurrency: "CNY", invoicedAmount: 单.手填已开票 || null,
        ...(单.结算确认 != null ? { settleAmount: 单.结算确认, settleCurrency: "CNY", settleStatus: "已确认" } : {}),
      },
    });
    for (const x of 单.合同们) await prisma.entProjectContract.create({ data: { projectId: p.id, kind: x.kind, amount: x.amount, currency: x.currency, status: x.status, createdById: 管.id } });
    for (const x of 单.发票们) await prisma.entProjectInvoice.create({ data: { projectId: p.id, amount: x.amount, currency: x.currency, invoiceDate: new Date(T0), createdById: 财务.id, ...(x.作废 ? { voidedAt: new Date(T0), voidedById: 财务.id, voidReason: "编造" } : {}) } });
    for (const x of 单.回款们) await prisma.entProjectPayment.create({ data: { projectId: p.id, paidAt: new Date(T0), currency: x.currency, amount: x.amount, userId: 销售.id, fxRate: x.fxRate, ...(x.确认 ? { confirmedAt: new Date(T0), confirmedById: 管.id } : {}) } });
    出.push({ 单, id: p.id, customerId: c.id });
  }
  return 出;
}

const 圆 = (n: number) => Math.round(n * 100) / 100;
/** 期望值（独立于页面代码，只看造数）：多合同 / 发票合计 / 折算 三件新能力是否生效由组合定 */
function 期望(单: 单, 新: boolean) {
  const 生效 = 单.合同们.filter((x) => x.status === "生效");
  const 合同 = 新 && 单.合同们.length ? 圆(生效.filter((x) => x.currency === "CNY").reduce((s, x) => s + x.amount, 0)) : 单.项目格;
  const 美元合同 = 新 ? 圆(生效.filter((x) => x.currency === "USD").reduce((s, x) => s + x.amount, 0)) : 0;
  const 有效发票 = 单.发票们.filter((x) => !x.作废 && x.currency === "CNY");
  // 录过发票（含全作废的）= 发票合计，全作废是 0、不退回手填数（E-1296 补，1215A-27）；从没录过才是手填数
  const 已开票 = 新 && 单.发票们.length ? 圆(有效发票.reduce((s, x) => s + x.amount, 0)) : 单.手填已开票;
  // 展示金额（数据页 / 看板列头 / AI）：已确认结算优先，再合同合计，美元合同单列
  const 展示人民币 = 单.结算确认 != null ? 单.结算确认 : 合同;
  const 展示美元 = 单.结算确认 != null ? 0 : 美元合同;
  // 已回款 / 待回款（复盘）：外币回款先冲同币种合同，没有该币种合同才折人民币冲主币种，缺汇率的不折、不冲
  const 本币回 = 单.回款们.filter((x) => x.currency === "CNY").reduce((s, x) => s + x.amount, 0);
  let 已回 = 本币回, 冲 = 本币回, 无率 = 0;
  if (新) for (const x of 单.回款们) {
    if (x.currency === "CNY") continue;
    if (x.fxRate != null) { 已回 += x.amount * x.fxRate; if (!(美元合同 > 0)) 冲 += x.amount * x.fxRate; } else 无率++;
  }
  const 待回 = 合同 > 0 ? Math.max(0, 合同 - 冲) : 0;
  return { 合同, 美元合同, 已开票, 展示人民币, 展示美元, 已回: 圆(已回), 待回: 圆(待回), 无率 };
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

type 宽 = { 结算?: { 已开票金额: number | null; 可开票金额: number | null }; 提成?: { 成交金额: number | null } | null; 成交钱?: { contractAmount: number | null } };

for (const 组 of 组合们) {
  describe(`对拍：${组.名}`, () => {
    for (const seed of 种子们) {
      it(`种子 ${seed}：合同 / 已开票 / 已回款 / 待回款 在各页一致`, async () => {
        await 开关们(组.开);
        const 们 = await 落库(造单们(seed));
        const 期 = new Map(们.map((x) => [x.id, 期望(x.单, 组.新)]));
        const 名 = new Map(们.map((x) => [x.id, x.单.名]));
        const 看 = (what: string, id: string) => `${what}｜${名.get(id)}`;

        // 开票页（财务）：合同金额（= 可开票金额的底）、已开票金额
        const 页 = await 以(财务, () => 读开票页(财务, { pageSize: 100 }));
        if (!页.ok) throw new Error("应放行");
        const 页行 = new Map(页.行.map((x) => [x.id, x]));
        for (const { id } of 们) {
          const e = 期.get(id)!;
          const 行 = 页行.get(id)!;
          expect(行.合同金额, 看("开票页 合同", id)).toBe(e.合同);
          if (组.财) expect(行.开票?.已开票金额 ?? 0, 看("开票页 已开票", id)).toBe(e.已开票);
        }

        // 项目详情（结算卡 / 提成卡 / 成交钱卡）：读项目详情 返回的 props
        for (const { id } of 们) {
          const e = 期.get(id)!;
          const 详 = await 以(管, () => 读项目详情({ ...管 } as never, id));
          if (详.种 !== "有") throw new Error("应有");
          const p = (详.props as { p: 宽 }).p;
          expect(p.成交钱?.contractAmount ?? 0, 看("详情 合同", id)).toBe(e.合同);
          if (组.财) {
            expect(p.结算?.已开票金额 ?? 0, 看("结算卡 已开票", id)).toBe(e.已开票);
            // 可开票金额：结算已确认的订单以结算金额为分母（有意不同），其余 = 开票页同一个数
            if (!(页行.get(id)!.可开票金额 == null) && 们.find((x) => x.id === id)!.单.结算确认 == null) expect(p.结算?.可开票金额, 看("结算卡 可开票", id)).toBe(页行.get(id)!.可开票金额);
          }
          if (p.提成?.成交金额 != null && 们.find((x) => x.id === id)!.单.结算确认 == null) expect(p.提成.成交金额, 看("提成卡 成交金额", id)).toBe(e.合同);
        }

        // 客户页（订单金额）
        for (const { id, customerId } of 们) {
          const 行 = (await 以(管, () => 客户页项目列表(管 as never, customerId))).find((x) => x.id === id)!;
          expect(行.contractAmount ?? 0, 看("客户页 订单金额", id)).toBe(期.get(id)!.合同);
        }

        // 看板：每张卡片的合同金额；列头合计是展示金额（已确认结算优先，有意不同）
        const 板 = await 以(管, () => 读项目列表(管 as never, {}, undefined, { 每列: true, 要列表页: false }));
        const 卡 = new Map(Object.values(板.每列 ?? {}).flat().map((c) => [c.id, c]));
        for (const { id } of 们) expect(卡.get(id)?.contractAmount ?? 0, 看("看板 卡片合同", id)).toBe(期.get(id)!.合同);
        const 板合计 = (币: string) => 圆(板.看板合计.filter((g) => g.phase === "订单" && g.currency === 币).reduce((s, g) => s + g.amount, 0));
        const 展示人民币 = 圆([...期.values()].reduce((s, e) => s + e.展示人民币, 0));
        const 展示美元 = 圆([...期.values()].reduce((s, e) => s + e.展示美元, 0));
        // 关着新能力时「展示金额」只有人民币一格；开着多合同时美元合同单列
        const 财展示人民币 = 圆(们.reduce((s, x) => s + (组.财 && x.单.结算确认 != null ? x.单.结算确认 : 期.get(x.id)!.合同), 0));
        const 要人民币 = 组.财 ? 展示人民币 : 财展示人民币;
        expect(板合计("CNY"), "看板列头 订单 CNY").toBe(组.财 ? 展示人民币 : 圆(们.reduce((s, x) => s + x.单.项目格, 0)));
        if (组.新) expect(板合计("USD"), "看板列头 订单 USD").toBe(展示美元);

        // 数据页：项目现在 的订单阶段金额（同一个展示金额）
        const 现 = await 以(管, () => 项目现在("CNY", undefined, null, 管));
        expect(圆(现.阶段.find((x) => x.phase === "订单")?.amount ?? 0), "数据页 订单金额").toBe(组.财 ? 要人民币 : 圆(们.reduce((s, x) => s + x.单.项目格, 0)));

        // 首页 AI：list_projects 的订单金额合计
        const ai = await 以(管, () => TOOLS.find((x) => x.name === "list_projects")!.run({}, ctx(管)));
        const 合 = ((ai.data as { 订单金额合计?: Record<string, number> }).订单金额合计 ?? {});
        expect(圆(合.CNY ?? 0), "AI 订单金额合计 CNY").toBe(板合计("CNY"));
        if (组.新) expect(圆(合.USD ?? 0), "AI 订单金额合计 USD").toBe(展示美元);

        // 复盘：已回款 / 待回款 / 缺汇率笔数
        const 复 = await 以(管, () => 复盘概况of(undefined, 管, "CNY"));
        expect(复.概况.已回款, "复盘 已回款").toBe(圆([...期.values()].reduce((s, e) => s + e.已回, 0)));
        expect(复.概况.待回款, "复盘 待回款").toBe(圆([...期.values()].reduce((s, e) => s + e.待回, 0)));
        if (组.新) expect((复.概况 as { 无率笔数?: number }).无率笔数, "复盘 无率笔数").toBe([...期.values()].reduce((s, e) => s + e.无率, 0));
        else expect((复.概况 as { 回款折算?: true }).回款折算, "复盘 不折算").toBeUndefined();
      }, 120_000);
    }
  });
}
