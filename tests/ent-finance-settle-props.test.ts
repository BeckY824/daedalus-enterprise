/**
 * 减款只用合同里的币种（T-1112）的五条性质，固定种子随机推演，和实现分开写：
 *   a 次序无关、b 汇率无关、c 减了再加回、d 多收正好等于差数、e 从不混变成混一律被拒。
 * 期望值都在本文件里按口径算（分币种相加、到账按先后冲段、超出应收的才是多收），不抄产品算法。
 * 「混」= 生效合同分币种合计里有的是正、有的是负。测试数据都是编的；时间是固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
const 注错 = vi.hoisted(() => ({ 开: false }));
// 只为注入「调平时出错」：开关关着原样走
vi.mock("@/lib/project/finance-board/money", async (原) => {
  const m = await 原<typeof import("@/lib/project/finance-board/money")>();
  const 炸 = <A extends unknown[], R>(f: (...a: A) => R) => (...a: A): R => { if (注错.开) throw new Error("编造的调平出错"); return f(...a); };
  return { ...m, 按底调到应收: 炸(m.按底调到应收), 按减款前调到应收: 炸(m.按减款前调到应收) };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 确认回款 } from "@/lib/project/proof-db";
import { 改冲抵 } from "@/lib/project/finance-board/stage-db";
import { 记启用时间 } from "@/lib/project/finance-board/settings";
import { 存付款阶段, 调平付款阶段 } from "@/lib/project/finance-board/stage-db";
import { 付款情况 } from "@/lib/project/finance-board/stage-view-db";
import { 录赢单汇率 } from "@/lib/project/order-fx-db";
import { 建合同, 改合同, 作废合同 } from "@/lib/project/contracts-db";
import { 发起变更, 审变更, 传签好件 } from "@/lib/project/finance-board/contract-change-db";
import { 算一份, 一份多收, 冲抵, 整单款齐of, 按底调到应收, type 到账, type 退款, type 阶段 } from "@/lib/project/finance-board/money";

// ---------------------------------------------------------------- 造数和口径

type 币 = "CNY" | "USD" | "EUR";
/** 币种 → 分 */
type 账 = Partial<Record<币, number>>;
const T0 = 1_900_000_000_000, 天 = 86_400_000;
const 种 = (s: number) => { let a = (s * 2654435761) >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
type 骰 = () => number;
const 取 = <T,>(r: 骰, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
/** lo..hi 之间的整十元 */
const 整十 = (r: 骰, lo: number, hi: number) => (lo + Math.floor(r() * ((hi - lo) / 10 + 1)) * 10);
const 洗 = <T,>(r: 骰, xs: readonly T[]): T[] => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const 和 = (ns: readonly number[]) => ns.reduce((a, b) => a + b, 0);
const 记账 = (m: 账, c: 币, n: number): 账 => ({ ...m, [c]: (m[c] ?? 0) + n });
const 混 = (m: 账) => Object.values(m).some((n) => n! > 0) && Object.values(m).some((n) => n! < 0);
/** 按先后把净到账冲到各段，回每段冲到多少 */
const 顺冲 = (段: readonly number[], 净: number) => 段.map((n) => { const 得 = Math.max(0, Math.min(n, 净)); 净 -= 得; return 得; });
/** 各种违例只留头三条给人看，外带总数 */
const 查清 = (违例: unknown[]) => expect({ 违例数: 违例.length, 头三条: 违例.slice(0, 3) }).toEqual({ 违例数: 0, 头三条: [] });

// ---------------------------------------------------------------- 纯函数：b、c、d、a（组数大）

type 纯单 = {
  应收: 账;
  段: 阶段[];
  款: 到账[];
  退: 退款[];
  赢: Record<string, number>;
};
const 率们 = [6.5, 7, 7.3, 8];
/**
 * 一份账：单币种或两种正币种；到账只用本币。齐 = 每种币正好收清（b 用）；
 * 否则两种币时一律「都不少」或「都不多」（跨币互顶走折人民币，不在本文件的断言里）
 */
function 造纯单(r: 骰, 齐: boolean, 单币: boolean, 前缀 = ""): 纯单 {
  const 币们: 币[] = 单币 ? [取(r, ["CNY", "USD"] as const)] : ["CNY", "USD"];
  const 向 = r() < 0.5 ? 1 : -1;
  const x: 纯单 = { 应收: {}, 段: [], 款: [], 退: [], 赢: { USD: 取(r, 率们) } };
  let n = 0;
  for (const c of 币们) {
    const 应 = 整十(r, 100, 3000) * 100;
    x.应收[c] = 应;
    // 录段：多半录全，有时少录（没录全）
    const 录 = r() < 0.2 ? 应 - 1000 : 应;
    const 首 = Math.floor(录 / 3000) * 1000;
    for (const [i, 额] of [首, 录 - 首].entries()) x.段.push({ id: `${前缀}${c}${i}`, 序: x.段.length + 1, 金额分: 额, 币种: c, 发货前要收: r() < 0.8, 质保金: r() < 0.1 });
    const 偏 = 齐 ? 0 : r() < 0.25 ? 0 : 整十(r, 10, 单币 ? 1500 : 90) * 100;
    const 净 = Math.max(0, 应 + (单币 ? (r() < 0.5 ? 1 : -1) : 向) * 偏);
    const 多收几笔 = 1 + Math.floor(r() * 3);
    const 退额 = 净 > 0 && r() < 0.2 ? 1000 : 0;
    let 剩 = 净 + 退额;
    for (let i = 0; i < 多收几笔 && 剩 > 0; i++) {
      const 额 = i === 多收几笔 - 1 ? 剩 : Math.max(1000, Math.floor(剩 / 2000) * 1000);
      剩 -= 额;
      x.款.push({ id: `${前缀}p${c}${n++}`, 金额分: 额, 币种: c, 汇率: c === "CNY" ? null : r() < 0.2 ? null : 取(r, 率们), 已确认: true, 时刻: T0 + n * 天 });
    }
    if (退额) { const p = x.款.find((q) => q.币种 === c && q.金额分 >= 退额); if (p) x.退.push({ paymentId: p.id, 金额分: 退额, 币种: c, 已确认: true }); }
  }
  return x;
}
const 净收 = (x: 纯单, c: string) => 和(x.款.filter((p) => p.已确认 && p.币种 === c).map((p) => p.金额分)) - 和(x.退.filter((t) => t.已确认 && t.币种 === c).map((t) => t.金额分));
/** 照口径算：各段冲到多少、每种币多收多少、这一份收没收够 */
function 应当(x: 纯单) {
  const 段冲: Record<string, number> = {}, 多收: 账 = {}, 按币: Record<string, { 应收: number; 已收: number; 余额: number; 预收: number }> = {};
  for (const [c, 应] of Object.entries(x.应收) as [币, number][]) {
    const 段 = x.段.filter((s) => s.币种 === c), 净 = 净收(x, c);
    顺冲(段.map((s) => s.金额分), 净).forEach((n, i) => { 段冲[段[i].id] = n; });
    多收[c] = Math.max(0, 净 - 应);
    按币[c] = { 应收: 应, 已收: 净, 余额: Math.max(0, 应 - 净), 预收: Math.max(0, 净 - 应) };
  }
  return { 段冲, 多收, 按币, 收够: Object.values(按币).every((b) => b.余额 === 0) };
}
/** 款齐：发货前的段没到账 = false；少录了段、或发货前没有要收的又没整单收够 = null */
function 应当款齐(份们: readonly 纯单[]): boolean | null {
  const 要 = 份们.flatMap((x) => x.段.filter((s) => s.发货前要收 && !s.质保金).map((s) => ({ 应: s.金额分, 得: 应当(x).段冲[s.id] })));
  if (要.some((s) => s.得 < s.应)) return false;
  if (份们.some((x) => (Object.entries(x.应收) as [币, number][]).some(([c, n]) => n - 和(x.段.filter((s) => s.币种 === c).map((s) => s.金额分)) > 1))) return null;
  return 和(要.map((s) => s.应)) > 0 || 份们.every((x) => 应当(x).收够) ? true : null;
}
const 应收行 = (m: 账) => Object.entries(m).map(([币种, 分]) => ({ 币种, 分: 分! }));
/** 调产品的纯函数，归成和「应当」一样的形状 */
function 实际(x: 纯单) {
  const 段冲: Record<string, number> = {};
  for (const c of Object.keys(x.应收)) for (const [id, n] of 冲抵(x.段.filter((s) => s.币种 === c), x.款.filter((p) => p.币种 === c), x.退).每段) 段冲[id] = n;
  const 一 = 算一份({ 应收: 应收行(x.应收), 到账们: x.款, 退款们: x.退, 赢单汇率: x.赢 });
  const 多 = 一份多收({ 应收: 应收行(x.应收), 到账们: x.款, 退款们: x.退, 结币: null, 赢单汇率: x.赢 });
  const 多收: 账 = {}, 按币: Record<string, { 应收: number; 已收: number; 余额: number; 预收: number }> = {};
  for (const c of Object.keys(x.应收) as 币[]) 多收[c] = 和(多.分到.filter((y) => y.币种 === c).map((y) => y.分));
  for (const b of 一.按币) 按币[b.币种] = { 应收: b.应收, 已收: b.已收, 余额: b.余额, 预收: b.预收 };
  return { 段冲, 多收, 按币, 人民币: 一.人民币, 要点收齐: 一.要点收齐, 收够: 一.人民币 ? 一.人民币.余额 === 0 : 一.按币.every((b) => b.余额 === 0) };
}
const 款齐实际 = (份们: readonly 纯单[]) => 整单款齐of(
  份们.map((x) => ({ 应收: 应收行(x.应收), 阶段们: x.段, 收够: 实际(x).收够 })),
  { 每段: new Map(份们.flatMap((x) => Object.entries(实际(x).段冲))) },
);

describe("性质（纯函数）", () => {
  it("d 多收正好等于超出应收的数（3000 组，含两种正币种、退过款、没录全）", () => {
    const 违例: unknown[] = [];
    for (let g = 0; g < 3000; g++) {
      const r = 种(10_000 + g), x = 造纯单(r, false, r() < 0.5);
      const 得 = 实际(x), 要 = 应当(x);
      const 比 = (v: { 段冲: unknown; 多收: unknown; 按币: unknown }) => ({ 段冲: v.段冲, 多收: v.多收, 按币: v.按币 });
      try { expect(比(得)).toEqual(比(要)); expect(款齐实际([x])).toBe(应当款齐([x])); } catch { 违例.push({ g, x, 得: 比(得), 要: 比(要) }); }
    }
    查清(违例);
  });

  it("b 单币种（含老单两份）或两种币都正好收清：改赢单汇率、到账汇率，只有汇率差变（3000 组）", () => {
    const 违例: unknown[] = [];
    let 差变过 = 0;
    for (let g = 0; g < 3000; g++) {
      const r = 种(20_000 + g), 单币 = r() < 0.5, 齐 = !单币;
      // 老单两份：原来的、新加的各一份账，款齐合着判
      const 份们 = r() < 0.3 ? [造纯单(r, 齐, 单币, "旧"), 造纯单(r, 齐, 单币, "新")] : [造纯单(r, 齐, 单币)];
      const 换 = 份们.map((x) => ({ ...x, 赢: { USD: 取(r, 率们) }, 款: x.款.map((p) => (p.币种 === "CNY" ? p : { ...p, 汇率: r() < 0.2 ? null : 取(r, 率们) })) }));
      for (const 版 of [份们, 换]) {
        for (const x of 版) {
          const 得 = 实际(x), 要 = 应当(x), 率 = (c: string) => (c === "CNY" ? 1 : (x.赢 as Record<string, number>)[c]);
          const 缺 = x.款.some((p) => p.币种 !== "CNY" && !p.汇率 && p.金额分 > 和(x.退.filter((t) => t.paymentId === p.id).map((t) => t.金额分)));
          const 应 = 和(应收行(x.应收).map((y) => y.分 * 率(y.币种)));
          const 收 = 和(x.款.map((p) => (p.金额分 - 和(x.退.filter((t) => t.paymentId === p.id).map((t) => t.金额分))) * (p.币种 === "CNY" ? 1 : p.汇率 ?? 0)));
          const 余 = 和(Object.entries(要.按币).map(([c, b]) => b.余额 * 率(c))), 预 = 和(Object.entries(要.按币).map(([c, b]) => b.预收 * 率(c)));
          // 汇率、金额都取得整，乘出来没有零头；round 只为抹掉浮点尾巴
          const 要钱 = 缺 ? null : { 应收: Math.round(应), 已收: Math.round(收), 余额: Math.round(余), 预收: Math.round(预), 汇率差: Math.round(应 - 收 - 余 + 预) };
          try { expect({ 段冲: 得.段冲, 多收: 得.多收, 按币: 得.按币, 人民币: 得.人民币 }).toEqual({ 段冲: 要.段冲, 多收: 要.多收, 按币: 要.按币, 人民币: 要钱 }); } catch { 违例.push({ g, x, 得, 要, 要钱 }); }
        }
        if (款齐实际(版) !== 应当款齐(版)) 违例.push({ g, 版, 款齐: 款齐实际(版), 要: 应当款齐(版) });
      }
      if (JSON.stringify(份们.map((x) => 实际(x).人民币?.汇率差)) !== JSON.stringify(换.map((x) => 实际(x).人民币?.汇率差))) 差变过++;
    }
    查清(违例);
    expect(差变过).toBeGreaterThan(100); // 造数真的碰到了汇率差在变
  });

  it("c 段减了再加回（录的数不动）：各段回原样、不新开段（2000 组）", () => {
    const 违例: unknown[] = [];
    for (let g = 0; g < 2000; g++) {
      const r = 种(30_000 + g), x = 造纯单(r, false, true);
      const c = Object.keys(x.应收)[0];
      const 段 = x.段.map((s) => ({ ...s, 底分: s.金额分 }));
      const 全 = 和(段.map((s) => s.金额分)), 减 = 整十(r, 10, 全 / 100) * 100;
      const 款 = x.款.filter((p) => p.币种 === c);
      const 中 = 按底调到应收(段, 全 - 减, 款, x.退);
      const 回 = 按底调到应收(段.map((s) => ({ ...s, 金额分: 中.段们.find((y) => y.id === s.id)!.金额分 })), 全, 款, x.退);
      const 形 = (v: readonly 阶段[]) => v.map((s) => [s.id, s.金额分]);
      if (和(中.段们.map((s) => s.金额分)) !== 全 - 减 || 中.还要加 || 回.还要加 || JSON.stringify(形(回.段们)) !== JSON.stringify(形(段))) 违例.push({ g, 段, 减, 中, 回 });
    }
    查清(违例);
  });

  // T-1112：直接算的样子 = 从录的数走一步到应收；之后任意减、加回、再走到同一个应收，段数和每段金额都不变
  it("c 任意减、作废、加回以后和直接算的一致（含先加后收、多收、退款，3000 组）", () => {
    const 违例: unknown[] = [];
    let 走过 = 0;
    for (let g = 0; g < 3000; g++) {
      const r = 种(40_000 + g), n = 1 + Math.floor(r() * 3);
      const 录 = Array.from({ length: n }, (_, i) => ({ id: `s${i}`, 序: i, 金额分: 整十(r, 100, 900) * 100, 币种: "CNY", 发货前要收: i === 0 || r() < 0.5, 质保金: false }));
      const 全 = 和(录.map((s) => s.金额分));
      const 款 = (数: number, i: number) => ({ id: `p${i}`, 金额分: 数, 币种: "CNY", 汇率: null, 已确认: true, 时刻: i });
      const 早 = r() < 0.5 ? [] : [款(整十(r, 10, (全 / 100) * 1.5) * 100, 0)];
      const 到 = r() < 0.7 ? [...早, 款(整十(r, 10, 全 / 100) * 100, 1)] : 早;
      const 退 = 到.length && r() < 0.3 ? [{ paymentId: 到[0].id, 金额分: Math.min(到[0].金额分, 整十(r, 10, 300) * 100), 币种: "CNY", 已确认: true }] : [];
      const 净 = 和(到.map((p) => p.金额分)) - 和(退.map((x) => x.金额分));
      // 收的正好等于录的数：直接算就分不清原来加在哪段，见 按底调到应收 的已知缺口
      if (净 === 全) continue;
      走过++;
      let 段: (阶段 & { 底分: number })[] = 录.map((s) => ({ ...s, 底分: s.金额分 }));
      const 调 = (目: number, 款们: typeof 到, 退们: typeof 退) => {
        const x = 按底调到应收(段, 目, 款们, 退们);
        段 = 段.map((s) => ({ ...s, 金额分: x.段们.find((y) => y.id === s.id)!.金额分 }));
        if (x.还要加) 段.push({ id: `追${段.length}`, 序: 段.length, 金额分: x.还要加, 底分: 0, 币种: "CNY", 发货前要收: false, 质保金: false });
      };
      const 目 = 全 + 整十(r, 10, 600) * 100;
      调(目, 早, []);
      调(目, 到, 退);
      const 形 = () => 段.map((s) => [s.id, s.金额分, s.发货前要收]);
      const 直 = 形(), 序列: number[] = [];
      for (let i = 0, m = 1 + Math.floor(r() * 5); i < m; i++) {
        const t = 目 - 整十(r, 10, 目 / 100) * 100 + (r() < 0.2 ? 整十(r, 10, 300) * 100 : 0);
        // 已知缺口：收的够录的数时，超出部分被减没了、或正好减到已收的数，原样没处查
        if (净 < 全 || (t > 全 && t !== 净)) 序列.push(t);
      }
      for (const t of [...序列, 目]) 调(Math.max(0, t), 到, 退);
      if (JSON.stringify(形()) !== JSON.stringify(直)) 违例.push({ 种子: 40_000 + g, 录: 录.map((s) => s.金额分), 早, 到, 退, 目, 序列, 直, 回: 形() });
    }
    expect(走过).toBeGreaterThan(2500);
    查清(违例);
  });

  it("a 到账、退款、应收行打乱先后：应收、已收、多收、各段都一样（2000 组）", () => {
    const 违例: unknown[] = [];
    for (let g = 0; g < 2000; g++) {
      const r = 种(40_000 + g), x = 造纯单(r, false, r() < 0.5);
      const y: 纯单 = { ...x, 应收: Object.fromEntries(洗(r, Object.entries(x.应收))), 款: 洗(r, x.款), 退: 洗(r, x.退) };
      const a = 实际(x), b = 实际(y);
      try { expect(b).toEqual(a); expect(款齐实际([y])).toBe(款齐实际([x])); } catch { 违例.push({ g, x, y }); }
    }
    查清(违例);
  });
});

// ---------------------------------------------------------------- 走产品入口（库）

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 财务: 人, 项目id = "", 钟 = 0;
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
/** 每做一步固定钟往后走一秒，合同的先后不靠运气 */
const 走钟 = () => vi.setSystemTime(T0 + ++钟 * 1000);
const 以 = <V,>(u: 人, fn: () => Promise<V>): Promise<V> => { 走钟(); mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 改项目 = (data: object) => prisma.project.update({ where: { id: 项目id }, data });
const 合同行们 = () => prisma.entProjectContract.findMany({ where: { projectId: 项目id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
const 合同账 = async (): Promise<账> => (await 合同行们()).filter((c) => c.status === "生效").reduce((m, c) => 记账(m, c.currency as 币, Math.round(c.amount * 100)), {} as 账);
/** 直接落一份合同（造底子，不经入口） */
const 底合同 = async (amount: number, currency: 币 = "CNY", kind = "主合同") => (await prisma.entProjectContract.create({ data: { projectId: 项目id, kind, amount, currency, createdAt: (走钟(), new Date()) } })).id;

/** 清掉上一组的钱和合同，项目回到没签完合同的 1000 元 */
async function 清单() {
  for (const t of [prisma.entPaymentAlloc, prisma.entRefund, prisma.entPaymentStage, prisma.entProjectPayment, prisma.attachment, prisma.entContractChange, prisma.entProjectContract, prisma.entProjectFx, prisma.entProjectFinance, prisma.auditLog, prisma.entNotice] as unknown as { deleteMany: (a: object) => Promise<unknown> }[]) await t.deleteMany({});
  await prisma.projectNodeLog.deleteMany({ where: { projectId: 项目id } });
  await 改项目({ contractAmount: 1000, contractCurrency: "CNY", phase: "商机", node: "签订合同", settleStatus: null, settleAmount: null, settleCurrency: null });
  忘掉企业版范围();
}

const 建 = (amount: number, currency: 币, kind = "补充协议") => 以(销售, async () => {
  const r = await 建合同(销售, 项目id, { kind, amount, currency });
  // 随机单常碰出同额的两份：先问那一下等于人点「照录」（T-1392）
  return !r.ok && "同款" in r && r.同款 ? 建合同(销售, 项目id, { kind, amount, currency }, r.同款.ids) : r;
});
const 废 = (id: string) => 以(销售, () => 作废合同(销售, id));
const 存段 = async (行: { name: string; amount: number; currency: 币; beforeShip?: boolean }[]) => expect(await 以(销售, () => 存付款阶段(销售, 项目id, 行, { 现在: new Date(T0) }))).toEqual({ ok: true });
const 到账入 = async (c: 币, amount: number, fx: number | null, i: number, part: string | null = null) => {
  const id = (await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(T0 + i * 天), currency: c, amount, fxRate: c === "CNY" ? null : fx, part, userId: 销售.id } })).id;
  expect(await 以(财务, () => 确认回款(财务, id, new Date(T0), "cash"))).toMatchObject({ ok: true });
};
const 汇率位 = () => prisma.entProjectFx.create({ data: { projectId: 项目id, currency: "USD", day: 北京日(new Date(T0)) } });
const 录率 = async (rate: number) => expect(await 以(财务, () => 录赢单汇率(财务, 项目id, "USD", rate, new Date(T0), { 原因: "编造" }))).toMatchObject({ ok: true });

async function 看账() {
  const 情 = (await 以(财务, () => 付款情况(财务, 项目id)))!;
  const 段 = await prisma.entPaymentStage.findMany({ where: { projectId: 项目id, voidedAt: null }, orderBy: [{ sort: "asc" }, { id: "asc" }] });
  const 按币: Record<string, { 应收: number; 已收: number; 多收: number; 段合计: number }> = {};
  for (const b of 情.按币) 按币[b.币种] = { 应收: Math.round((b.合同总额 ?? 0) * 100), 已收: Math.round(b.已收 * 100), 多收: Math.round((b.多收?.金额 ?? 0) * 100), 段合计: 和(段.filter((s) => s.currency === b.币种).map((s) => Math.round((s.amount ?? 0) * 100))) };
  return { 按币, 段: 段.map((s) => `${s.part ?? ""} ${s.name} ${s.currency} ${s.amount}${s.beforeShip ? " 发货前" : ""}`), 款齐: 情.款齐 };
}
/** d 每组都查：几种币要么都不少、要么都不多时，多收 = 超出应收的数（跨币互顶不在这里断言） */
function 多收不对(账面: Awaited<ReturnType<typeof 看账>>) {
  const 们 = Object.entries(账面.按币);
  if (!们.every(([, b]) => b.已收 >= b.应收) && !们.every(([, b]) => b.已收 <= b.应收)) return [];
  return 们.filter(([, b]) => b.多收 !== Math.max(0, b.已收 - b.应收)).map(([c, b]) => ({ 币: c, ...b }));
}

describe("性质（走产品入口）", () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    钟 = 0; vi.setSystemTime(T0);
    await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
    销售 = await 造人("s1", "SALES", "sales"); 财务 = await 造人("fin", "SALES", "admin");
    开票列表财务.add(财务.id);
    await setSetting("business", { projectMode: true });
    await setSetting(可标已开票键, [财务.id]);
    const 客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
    项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "商机", node: "签订合同", contractAmount: 1000, contractCurrency: "CNY", createdAt: new Date(0) } })).id;
    忘掉企业版范围();
    for (const k of ["finance-mgmt", "finance-board", "finance-proof", "invoice-by-amount", "payment-fx", 能力表.多合同] as const) await 写能力开关(k, true);
    invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
    // 启用时间放到最早：建合同落库的时间是真实时钟，不能让它早于启用时间（会被当老单）。
    // 项目建在启用之前，所以 phase 订单、没进订单记录算老单；打开后才建的单一律是新单
    await 记启用时间(new Date(天));
    invalidateSettingsCache();
  });
  afterEach(() => { vi.useRealTimers(); 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
  afterAll(async () => { await prisma.$disconnect(); });

  it("e 建、改、作废合同：从不混变成混一律拒且什么都不写，其余照收；原来就混的不拦（80 组，每组最多 6 步）", { timeout: 60_000 }, async () => {
    const 违例: unknown[] = [];
    const 数 = { 该拒: 0, 该收: 0, 旧混: 0 };
    for (let g = 0; g < 80; g++) {
      await 清单();
      const r = 种(50_000 + g);
      await 底合同(整十(r, 200, 1000), 取(r, ["CNY", "USD"] as const));
      // 每 5 组造一组原来就混着的旧数据（绕过入口直接落库）
      if (g % 5 === 4) { await 底合同(-整十(r, 10, 100), "EUR", "补充协议"); 数.旧混++; }
      for (let 步 = 0; 步 < 6; 步++) {
        const 行 = await 合同行们(), 生 = 行.filter((c) => c.status === "生效"), 前 = await 合同账();
        const 做 = 生.length ? 取(r, ["建", "建", "改", "废"] as const) : "建";
        const c = 做 === "建" ? null : 取(r, 生);
        const 币 = 取(r, ["CNY", "USD", "EUR"] as const);
        const 额 = c?.kind === "主合同" || r() < 0.4 ? 整十(r, 10, 500) : -整十(r, 10, 500);
        let 后 = { ...前 };
        if (c) 后 = 记账(后, c.currency as 币, -Math.round(c.amount * 100));
        if (做 !== "废") 后 = 记账(后, 币, 额 * 100);
        const 该拒 = !混(前) && 混(后);
        数[该拒 ? "该拒" : "该收"]++;
        const 果 = 做 === "建" ? await 建(额, 币) : 做 === "废" ? await 废(c!.id) : await 以(销售, () => 改合同(销售, c!.id, { kind: c!.kind, amount: 额, currency: 币 }));
        const 现 = await 合同行们();
        const 没动 = JSON.stringify(现) === JSON.stringify(行);
        if (果.ok === 该拒 || (该拒 && (!没动 || !(果 as { error: string }).error.includes("币种")))) { 违例.push({ g, 步, 做, 前, 后, 该拒, 果: 果.ok ? "收了" : (果 as { error: string }).error }); break; }
      }
    }
    查清(违例);
    expect(数.该拒).toBeGreaterThan(30);
    expect(数.该收).toBeGreaterThan(100);
    expect(数.旧混).toBe(16);
  });

  it("e 发起变更、传签好件：改完会混的拒，变更状态和合同都不动（36 组）", { timeout: 60_000 }, async () => {
    const 违例: unknown[] = [];
    const 件 = { name: "signed.pdf", mime: "application/pdf", 字节: new Uint8Array([1, 2, 3]) };
    for (let g = 0; g < 36; g++) {
      await 清单();
      const r = 种(60_000 + g), 主币 = 取(r, ["CNY", "USD"] as const), 别币 = 主币 === "CNY" ? "USD" : "CNY";
      await 改项目({ phase: "订单", node: "生产备货" });
      忘掉企业版范围();
      await 底合同(整十(r, 500, 1000), 主币);
      const 减 = 整十(r, 10, 200);
      const 发 = (currency: 币) => 以(销售, () => 发起变更(销售, 项目id, { kind: "补充协议", amount: -减, currency, reason: "编造减量" }, new Date(T0)));
      const 坏 = await 发(g % 2 ? 别币 : "EUR");
      if (坏.ok || (await prisma.entContractChange.count())) { 违例.push({ g, 步: "发起别的币种", 坏 }); continue; }
      const 好 = await 发(主币);
      if (!好.ok) { 违例.push({ g, 步: "发起合同币种", 好 }); continue; }
      expect(await 以(财务, () => 审变更(财务, 好.id, { 同意: true, 看到的: "待审" }, new Date(T0)))).toMatchObject({ ok: true });
      const 前 = await 合同行们();
      const 签 = (currency: 币) => 以(销售, () => 传签好件(销售, 好.id, { amount: -减, currency, 文件: 件 }, new Date(T0)));
      const 换 = await 签(别币);
      const 态 = (await prisma.entContractChange.findUnique({ where: { id: 好.id } }))!.status;
      if (换.ok || 态 !== "已同意" || (await prisma.attachment.count()) || JSON.stringify(await 合同行们()) !== JSON.stringify(前)) { 违例.push({ g, 步: "签好件换了币种", 换, 态 }); continue; }
      const 照 = await 签(主币);
      if (!照.ok || 混(await 合同账())) 违例.push({ g, 步: "照审过的传", 照 });
    }
    查清(违例);
  });

  type 事 = { 名: string; 账?: [币, number]; 做: () => Promise<unknown>; 依?: string };

  it("a 合同增减、到账、汇率打乱先后：应收、已收、多收、各段合计一样；没到账时各段逐段一样（36 组，每组 2 个次序）", { timeout: 60_000 }, async () => {
    const 违例: unknown[] = [];
    let 比过 = 0, 没收钱的 = 0;
    for (let g = 0; g < 36; g++) {
      const r = 种(70_000 + g), 两币 = r() < 0.6, 无款 = g % 3 === 0;
      const 事们: 事[] = [];
      const 协议号 = new Map<string, string>();
      const 加事 = (名: string, c: 币, n: number) => 事们.push({ 名, 账: [c, n * 100], 做: async () => { const x = await 建(n, c); expect(x).toMatchObject({ ok: true }); 协议号.set(名, (x as { id: string }).id); } });
      加事("加元", "CNY", 整十(r, 10, 300));
      加事("减元", "CNY", -整十(r, 10, 300));
      if (两币) { 加事("加美", "USD", 整十(r, 200, 400)); 加事("减美", "USD", -整十(r, 10, 150)); }
      if (r() < 0.5) { const n = 整十(r, 10, 200); 加事("临时加", "CNY", n); 事们.push({ 名: "废临时加", 账: ["CNY", -n * 100], 依: "临时加", 做: async () => expect(await 废(协议号.get("临时加")!)).toMatchObject({ ok: true }) }); }
      if (!无款) {
        for (let i = 0; i < 2; i++) { const c: 币 = 两币 && r() < 0.5 ? "USD" : "CNY", n = 整十(r, 100, c === "CNY" ? 900 : 300), fx = 取(r, 率们); 事们.push({ 名: `款${i}`, 做: () => 到账入(c, n, fx, i) }); }
      } else 没收钱的++;
      if (两币) { const fx = 取(r, 率们); 事们.push({ 名: "汇率", 做: () => 录率(fx) }); }
      // 只挑中途不会被拒的次序
      const 能走 = (序: 事[]) => { let m: 账 = { CNY: 100_000 }; const 过 = new Set<string>(); for (const e of 序) { if (e.依 && !过.has(e.依)) return false; if (e.账) { m = 记账(m, ...e.账); if (混(m)) return false; } 过.add(e.名); } return true; };
      const 序们: 事[][] = [];
      for (let i = 0; i < 500 && 序们.length < 2; i++) { const 序 = 洗(r, 事们); if (能走(序) && !序们.some((s) => s.map((e) => e.名).join() === 序.map((e) => e.名).join())) 序们.push(序); }
      expect(序们.length).toBe(2);
      const 果: Awaited<ReturnType<typeof 看账>>[] = [];
      for (const 序 of 序们) {
        await 清单();
        if (两币) await 汇率位();
        await 底合同(1000, "CNY");
        await 存段([{ name: "首", amount: 300, currency: "CNY" }, { name: "发货款", amount: 700, currency: "CNY", beforeShip: true }]);
        for (const e of 序) await e.做();
        果.push(await 看账());
      }
      const 要应 = 事们.reduce((m, e) => (e.账 ? 记账(m, ...e.账) : m), { CNY: 100_000 } as 账);
      const 名序 = 序们.map((s) => s.map((e) => e.名).join(">"));
      比过++;
      for (const [i, x] of 果.entries()) {
        const 错应 = Object.entries(要应).filter(([c, n]) => x.按币[c]?.应收 !== n || x.按币[c]?.段合计 !== Math.max(0, n!));
        if (错应.length || 多收不对(x).length) 违例.push({ g, 序: 名序[i], 错应, 多收: 多收不对(x), x });
      }
      const 摘 = (x: (typeof 果)[number]) => ({ 按币: x.按币, 段: 无款 ? [...x.段].sort() : null });
      try { expect(摘(果[1])).toEqual(摘(果[0])); } catch { 违例.push({ g, 名序, 两次: 果.map(摘) }); }
    }
    查清(违例);
    expect(比过).toBe(36);
    expect(没收钱的).toBe(12);
  });

  type 款记 = [币, number, number]; // 币种、金额、到账汇率
  type 景 = { 两币: boolean; 后到: boolean; 录全: boolean; 款们: 款记[]; 早率: number; 晚率: number };
  /** 建单到「到账都进了」为止；对照单走同一套 */
  async function 备单(x: 景) {
    await 清单();
    if (x.两币) { await 汇率位(); if (!x.后到) await 录率(x.早率); }
    await 底合同(1000, "CNY");
    if (x.两币) await 底合同(300, "USD", "补充协议");
    await 存段([{ name: "首", amount: 300, currency: "CNY" }, { name: "发货款", amount: 700, currency: "CNY", beforeShip: true }, ...(x.两币 ? [{ name: "美元款", amount: 300, currency: "USD" as 币, beforeShip: true }] : [])]);
    // 没录全只会出在老单上（原来那份不替人补；新单一改合同就调平到应收）。记一条开通前的进订单记录算老单，phase 不动、合同照直接改；段只能直接落（入口要求合计等于应收）
    if (!x.录全) await prisma.projectNodeLog.create({ data: { projectId: 项目id, userId: 销售.id, at: new Date(0), fromPhase: "商机", toPhase: "订单", toNode: "生产备货" } });
    if (!x.录全) await prisma.entPaymentStage.updateMany({ where: { projectId: 项目id, name: "发货款" }, data: { amount: 600, baseAmount: 600 } });
    for (const [i, [c, n, fx]] of x.款们.entries()) await 到账入(c, n, fx, i);
  }
  const 一多一少 = (账面: Awaited<ReturnType<typeof 看账>>) => Object.values(账面.按币).some((b) => b.已收 > b.应收) && Object.values(账面.按币).some((b) => b.已收 < b.应收);
  /** 减 → （汇率后到）→ 加回。一多一少且汇率后到时减之前算不出多收，改和从没减过款的对照单比 */
  async function 减再加回(x: 景, c: 币, 减: number, 法: "作废" | "补回") {
    await 备单(x);
    const 前 = await 看账();
    const 减果 = await 建(-减, c);
    expect(减果).toMatchObject({ ok: true });
    const 中 = await 看账();
    if (x.后到) await 录率(x.晚率);
    expect(法 === "作废" ? await 废((减果 as { id: string }).id) : await 建(减, c)).toMatchObject({ ok: true });
    const 回 = await 看账();
    const 互顶 = x.后到 && 一多一少(前);
    let 基 = 前;
    if (互顶) { await 备单(x); await 录率(x.晚率); 基 = await 看账(); }
    return { 前, 中, 回, 基, 互顶 };
  }

  it("c 汇率中途才到、一种币多一种币少：和从没减过款的对照单应收、已收、多收、款齐、各段逐项相等（12 组）", { timeout: 60_000 }, async () => {
    const 违例: unknown[] = [];
    let 多收过 = 0;
    for (let g = 0; g < 12; g++) {
      const r = 种(85_000 + g), 元多 = g % 2 === 0;
      const x: 景 = { 两币: true, 后到: true, 录全: true, 早率: 7, 晚率: 取(r, 率们), 款们: [
        // 多的那种多得够顶掉另一种的缺口还有剩
        ["CNY", 元多 ? 整十(r, 2500, 3000) : 整十(r, 500, 900), 1],
        ["USD", 元多 ? 整十(r, 200, 290) : 整十(r, 500, 600), 取(r, 率们)],
      ] };
      const c: 币 = g % 4 < 2 ? "CNY" : "USD", 减 = 整十(r, 10, c === "CNY" ? 500 : 150), 法 = g % 3 === 0 ? "补回" : "作废";
      const { 前, 回, 基, 互顶 } = await 减再加回(x, c, 减, 法);
      expect(互顶, `第 ${g} 组应当一多一少 ${JSON.stringify(前.按币)}`).toBe(true);
      if (Object.values(基.按币).some((b) => b.多收 > 0)) 多收过++;
      try { expect(回).toEqual(基); } catch { 违例.push({ g, 法, c, 减, x, 对照: 基, 回 }); }
    }
    查清(违例);
    expect(多收过).toBeGreaterThan(0); // 汇率到了以后真有算出多收的
  });

  it("c 减了再加回（作废减款或补一份同额的）：各段、款齐、多收和减之前逐项相同（48 组，含汇率后到、两种币、没录全）", { timeout: 60_000 }, async () => {
    const 违例: unknown[] = [];
    for (let g = 0; g < 48; g++) {
      const r = 种(80_000 + g), 两币 = r() < 0.5, 后到 = 两币 && r() < 0.5, 早率 = 取(r, 率们), 晚率 = 取(r, 率们), 录全 = r() < 0.75;
      const 款们: 款记[] = [];
      for (let i = 0, n = Math.floor(r() * 3); i < n; i++) { const c: 币 = 两币 && r() < 0.5 ? "USD" : "CNY"; 款们.push([c, 整十(r, 100, c === "CNY" ? 900 : 300), 取(r, 率们)]); }
      const c: 币 = 两币 && r() < 0.5 ? "USD" : "CNY", 减 = 整十(r, 10, c === "CNY" ? (录全 ? 1000 : 900) : 300);
      const 法 = r() < 0.5 ? "作废" : "补回";
      const { 前, 中, 回, 基 } = await 减再加回({ 两币, 后到, 录全, 款们, 早率, 晚率 }, c, 减, 法);
      if (录全 && 中.按币[c].段合计 !== 中.按币[c].应收) 违例.push({ g, 步: "减后段合计", 中 });
      if (多收不对(前).length || 多收不对(中).length || 多收不对(回).length) 违例.push({ g, 步: "多收", 前, 中, 回 });
      try { expect(回).toEqual(基); } catch { 违例.push({ g, 法, c, 减, 录全, 基, 回 }); }
    }
    查清(违例);
  });

  // c 的最小例子：段里收的钱比减后的段额多，加回时开了一段不勾「发货前要收」的追加款，原段回不到原数
  it("c 最小例子：应收 1300（发货前）收了 1200，减 200 再作废减款，各段和款齐回原样", async () => {
    await 清单();
    await 底合同(1000, "CNY");
    await 存段([{ name: "原款", amount: 1000, currency: "CNY", beforeShip: true }]);
    expect(await 建(300, "CNY")).toMatchObject({ ok: true });
    await 到账入("CNY", 1200, null, 0);
    const 前 = await 看账();
    const 减 = await 建(-200, "CNY");
    expect(减).toMatchObject({ ok: true });
    expect(await 废((减 as { id: string }).id)).toMatchObject({ ok: true });
    const 回 = await 看账();
    expect({ 段: 回.段, 款齐: 回.款齐 }).toEqual({ 段: 前.段, 款齐: 前.款齐 });
  });

  // T-1112 总规矩：减款再作废，款齐不会从否变成是，发货前还差的钱不少于减之前
  const 发货前账 = async () => {
    const 段 = await prisma.entPaymentStage.findMany({ where: { projectId: 项目id, voidedAt: null, beforeShip: true, retention: false } });
    const 冲 = await prisma.entPaymentAlloc.findMany({ where: { projectId: 项目id, stageId: { in: 段.map((s) => s.id) } } });
    return { 还差: Math.round((和(段.map((s) => s.amount ?? 0)) - 和(冲.map((a) => a.amount))) * 100), 款齐: (await 看账()).款齐 };
  };
  const 变松 = (前: { 还差: number; 款齐: unknown }, 回: { 还差: number; 款齐: unknown }) => 回.还差 < 前.还差 || (回.款齐 === true && 前.款齐 !== true);
  const 改合同流程作废 = async (contractId: string) => {
    await 改项目({ phase: "订单", node: "生产备货" });
    忘掉企业版范围();
    const 发 = await 以(销售, () => 发起变更(销售, 项目id, { kind: "作废", contractId, reason: "编造" }, new Date(T0)));
    expect(发).toMatchObject({ ok: true });
    const id = (发 as { id: string }).id;
    expect(await 以(财务, () => 审变更(财务, id, { 同意: true, 看到的: "待审" }, new Date(T0)))).toMatchObject({ ok: true });
    expect(await 以(销售, () => 传签好件(销售, id, { 文件: { name: "signed.pdf", mime: "application/pdf", 字节: new Uint8Array([1, 2, 3]) } }, new Date(T0)))).toMatchObject({ ok: true, status: "已生效" });
  };

  it.each(["合同卡作废", "改合同流程作废"])("c 收的正好等于录的数：加款并进原款后减掉再作废，款齐不变松（%s）", async (法) => {
    await 清单();
    await 底合同(1000, "CNY");
    await 存段([{ name: "原款", amount: 1000, currency: "CNY", beforeShip: true }]);
    expect(await 建(300, "CNY")).toMatchObject({ ok: true });
    await 到账入("CNY", 1000, null, 0);
    const 前 = await 发货前账();
    expect(前).toEqual({ 还差: 30000, 款齐: false });
    const 减 = await 建(-300, "CNY");
    expect(减).toMatchObject({ ok: true });
    const id = (减 as { id: string }).id;
    if (法 === "合同卡作废") expect(await 废(id)).toMatchObject({ ok: true });
    else await 改合同流程作废(id);
    expect(await 发货前账()).toEqual(前);
  });

  it("c 总规矩：随机单减款再作废，款齐不会从否变是，发货前还差不少于减之前（60 组）", { timeout: 90_000 }, async () => {
    const 违例: unknown[] = [];
    for (let g = 0; g < 60; g++) {
      await 清单();
      const r = 种(70_000 + g), 一 = 整十(r, 200, 800), 二 = r() < 0.5 ? 0 : 整十(r, 100, 500), 总 = 一 + 二;
      await 底合同(总, "CNY");
      await 改项目({ contractAmount: 总 });
      await 存段([{ name: "原款", amount: 一, currency: "CNY", beforeShip: true }, ...(二 ? [{ name: "尾款", amount: 二, currency: "CNY" as const, beforeShip: r() < 0.3 }] : [])]);
      const 加 = r() < 0.7 ? 整十(r, 100, 400) : 0;
      const 早 = r() < 0.4 ? 整十(r, 100, 总) : 0;
      if (早) await 到账入("CNY", 早, null, 0);
      if (加) expect(await 建(加, "CNY")).toMatchObject({ ok: true });
      // 一半的单收的正好等于录的数或减后的数，专撞没记录可查的那一类
      const 减 = 整十(r, 10, 总 + 加), 晚 = 取(r, [总, 总 + 加 - 减, 整十(r, 100, 总 + 加), 0]) - 早;
      if (晚 > 0) await 到账入("CNY", 晚, null, 1);
      const 前 = await 发货前账();
      const 单 = await 建(-减, "CNY");
      expect(单).toMatchObject({ ok: true });
      expect(await 废((单 as { id: string }).id)).toMatchObject({ ok: true });
      const 回 = await 发货前账();
      // 有记录的单照原段还：发货前还差、款齐一分不差，不另开勾着的追加款
      if (变松(前, 回) || 回.还差 !== 前.还差 || 回.款齐 !== 前.款齐 || (await prisma.entPaymentStage.count({ where: { projectId: 项目id, name: "追加款", beforeShip: true } }))) 违例.push({ 种子: 70_000 + g, 一, 二, 加, 早, 晚, 减, 前, 回 });
    }
    查清(违例);
  });

  it("c 老单两份：启用后加过钱，再减再加回，两份各段、款齐、多收回原样（16 组）", { timeout: 60_000 }, async () => {
    const 违例: unknown[] = [];
    const 变 = async (从: number, 到: number) => {
      await prisma.entContractChange.create({ data: { projectId: 项目id, kind: "改金额", status: "已生效", oldAmount: 从, oldCurrency: "CNY", newAmount: 到, newCurrency: "CNY", reason: "编造", byUserId: 销售.id } });
      await 改项目({ contractAmount: 到 });
      await 以(销售, () => 调平付款阶段(销售, 项目id));
    };
    for (let g = 0; g < 16; g++) {
      await 清单();
      const r = 种(90_000 + g), 加 = 整十(r, 200, 500);
      await 改项目({ phase: "订单", node: "生产备货" });
      忘掉企业版范围();
      await 存段([{ name: "原款", amount: 1000, currency: "CNY", beforeShip: true }]);
      await 变(1000, 1000 + 加);
      for (let i = 0, n = Math.floor(r() * 3); i < n; i++) await 到账入("CNY", 整十(r, 50, 600), null, i, 取(r, ["新加的", "原来的"] as const));
      const 减 = 整十(r, 10, 加 - 10);
      const 前 = await 看账();
      await 变(1000 + 加, 1000 + 加 - 减);
      const 中 = await 看账();
      await 变(1000 + 加 - 减, 1000 + 加);
      const 回 = await 看账();
      if (中.按币.CNY.段合计 !== (1000 + 加 - 减) * 100) 违例.push({ g, 步: "减后段合计", 中 });
      try { expect(回).toEqual(前); } catch { 违例.push({ g, 加, 减, 前, 回 }); }
    }
    查清(违例);
  });

  it("b 老单按人民币结算、美元赢单汇率后录：录上当场自己调平，新加那份 = 加的美元按这个汇率折（12 组）", { timeout: 60_000 }, async () => {
    const 违例: unknown[] = [];
    const 新加 = async () => 和((await prisma.entPaymentStage.findMany({ where: { projectId: 项目id, voidedAt: null, part: "新加的", currency: "CNY" } })).map((x) => Math.round((x.amount ?? 0) * 100)));
    for (let g = 0; g < 12; g++) {
      await 清单();
      const r = 种(95_000 + g), 加 = 整十(r, 10, 200), 率 = 取(r, 率们);
      await 汇率位();
      await 底合同(1000, "CNY");
      await 改项目({ phase: "订单", node: "生产备货" });
      忘掉企业版范围();
      await 存段([{ name: "原款", amount: 1000, currency: "CNY", beforeShip: true }]);
      await 底合同(加, "USD", "补充协议");
      await prisma.entContractChange.create({ data: { projectId: 项目id, kind: "补充协议", status: "已生效", newAmount: 加, newCurrency: "USD", reason: "编造", byUserId: 销售.id } });
      await 以(销售, () => 调平付款阶段(销售, 项目id));
      await 改项目({ settleStatus: "已确认", settleAmount: 2500, settleCurrency: "CNY" });
      await 以(销售, () => 调平付款阶段(销售, 项目id));
      const 前 = await 新加();
      await 录率(率);
      const 后 = await 新加();
      if (前 !== 0 || 后 !== Math.round(加 * 率 * 100)) 违例.push({ g, 加, 率, 前, 后 });
    }
    查清(违例);
  });

  /** 冲抵表对到账和阶段：每笔冲出去的不超过这笔钱、每段收的不超过段额 */
  async function 查冲抵() {
    const [款, 段, 冲] = await Promise.all([
      prisma.entProjectPayment.findMany({ where: { projectId: 项目id } }),
      prisma.entPaymentStage.findMany({ where: { projectId: 项目id, voidedAt: null } }),
      prisma.entPaymentAlloc.findMany({ where: { projectId: 项目id } }),
    ]);
    const 分of = (n: number | null) => Math.round((n ?? 0) * 100);
    const 超 = [
      ...款.filter((p) => 和(冲.filter((a) => a.paymentId === p.id).map((a) => 分of(a.amount))) > (p.confirmedAt ? 分of(p.amount) : 0)).map((p) => ({ 款: p.amount, 冲: 冲.filter((a) => a.paymentId === p.id).map((a) => a.amount) })),
      ...段.filter((x) => 和(冲.filter((a) => a.stageId === x.id).map((a) => 分of(a.amount))) > 分of(x.amount)).map((x) => ({ 段: x.name, 额: x.amount })),
    ];
    return { 超, 冲出: 和(冲.map((a) => 分of(a.amount))), 到账: 和(款.filter((p) => p.confirmedAt).map((p) => 分of(p.amount))), 段额: 和(段.map((x) => 分of(x.amount))) };
  }

  it("老单新旧两份钱并存、减款混币后确认回款：同一笔钱不冲两次（含分着冲过再并、转抵、手改、重复确认，24 组）", { timeout: 60_000 }, async () => {
    const 违例: unknown[] = [];
    let 有转抵 = 0, 有手改 = 0, 跨份 = 0;
    for (let g = 0; g < 24; g++) {
      await 清单();
      const r = 种(97_000 + g), 加 = 整十(r, 200, 500), 转抵 = g % 3 === 1, 手改 = g % 3 === 2;
      await 改项目({ phase: "订单", node: "生产备货" });
      忘掉企业版范围();
      await 底合同(1000, "CNY");
      await 存段([{ name: "原款", amount: 1000, currency: "CNY", beforeShip: true }]);
      await 底合同(加, "CNY", "补充协议");
      await prisma.entContractChange.create({ data: { projectId: 项目id, kind: "补充协议", status: "已生效", newAmount: 加, newCurrency: "CNY", reason: "编造", byUserId: 销售.id } });
      await 以(销售, () => 调平付款阶段(销售, 项目id));
      expect(await prisma.entPaymentStage.count({ where: { projectId: 项目id, voidedAt: null, part: "新加的" } })).toBe(1);
      const 记 = async (i: number, part: string | null) => (await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(T0 + i * 天), currency: "CNY", amount: 整十(r, 100, 900), part, offsetAmount: 转抵 && part === "新加的" ? 100 : null, userId: 销售.id } })).id;
      const 号 = [await 记(0, "新加的"), await 记(1, "原来的"), await 记(2, g % 2 ? "新加的" : null), await 记(3, "原来的")];
      const 确 = async (id: string, 步: string) => {
        const 果 = await 以(财务, () => 确认回款(财务, id, new Date(T0), "cash"));
        const 账面 = await 查冲抵();
        if (!果.ok || 账面.超.length) 违例.push({ g, 步, 果, 账面 });
        return 账面;
      };
      // 头两笔在混之前确认（分着冲），后两笔混了以后确认（两份并成一组冲）
      await 确(号[0], "混前一"); await 确(号[1], "混前二");
      if (转抵) 有转抵++;
      if (手改) {
        const 首 = await prisma.entPaymentStage.findFirstOrThrow({ where: { projectId: 项目id, voidedAt: null, part: "新加的" } });
        expect(await 以(财务, () => 改冲抵(财务, 号[0], [{ stageId: 首.id, amount: 100 }], new Date(T0)))).toMatchObject({ ok: true });
        有手改++;
      }
      await 底合同(-整十(r, 10, 100), "EUR", "补充协议");
      expect(混(await 合同账())).toBe(true);
      await 确(号[2], "混后一");
      const 末 = await 确(号[3], "混后二");
      // 并成一组后：钱冲满段或段冲完钱，一分不多一分不丢
      if (!手改 && 末.冲出 !== Math.min(末.到账, 末.段额)) 违例.push({ g, 步: "合计", 末 });
      const 原段号 = (await prisma.entPaymentStage.findFirstOrThrow({ where: { projectId: 项目id, voidedAt: null, name: "原款" } })).id;
      跨份 += await prisma.entPaymentAlloc.count({ where: { stageId: 原段号, paymentId: { in: (await prisma.entProjectPayment.findMany({ where: { projectId: 项目id, part: "新加的" }, select: { id: true } })).map((p) => p.id) } } });
      const 行 = async () => (await prisma.entPaymentAlloc.findMany({ where: { projectId: 项目id } })).map((a) => `${a.paymentId}|${a.stageId}|${a.amount}|${a.manual}`).sort();
      const 前行 = await 行();
      await 确(号[3], "重复确认");
      if (JSON.stringify(await 行()) !== JSON.stringify(前行)) 违例.push({ g, 步: "重复确认变了" });
      const 情 = (await 以(财务, () => 付款情况(财务, 项目id)))!;
      const 已收 = Math.round(和(情.按币.map((b) => b.已收)) * 100);
      if (已收 !== 末.到账) 违例.push({ g, 步: "页面已收", 已收, 末 });
    }
    查清(违例);
    expect([有转抵, 有手改]).toEqual([8, 8]);
    expect(跨份).toBeGreaterThan(0); // 真的走到了两份并成一组冲
  });

  // ------------------------------------------------ 减款记下钱原来在哪一段：和「从没减过这笔」的对照单比

  /** 走合同变更整条链：发起、财务同意、传签好件 */
  const 走变更 = async (x: { kind: string; contractId?: string; amount?: number }) => {
    const 发 = await 以(销售, () => 发起变更(销售, 项目id, { ...x, currency: "CNY", reason: "编造" }, new Date(T0)));
    expect(发).toMatchObject({ ok: true });
    const id = (发 as { id: string }).id;
    expect(await 以(财务, () => 审变更(财务, id, { 同意: true, 看到的: "待审" }, new Date(T0)))).toMatchObject({ ok: true });
    expect(await 以(销售, () => 传签好件(销售, id, { ...(x.amount == null ? {} : { amount: x.amount, currency: "CNY" }), 文件: { name: "signed.pdf", mime: "application/pdf", 字节: new Uint8Array([1, 2, 3]) } }, new Date(T0)))).toMatchObject({ ok: true, status: "已生效" });
  };
  const 建号 = async (amount: number) => { const r = await 建(amount, "CNY"); expect(r).toMatchObject({ ok: true }); return (r as { id: string }).id; };
  const 改额 = async (id: string, amount: number) => expect(await 以(销售, () => 改合同(销售, id, { kind: "补充协议", amount, currency: "CNY" }))).toMatchObject({ ok: true });
  /** 有钱的段（金额、勾没勾）和款齐、发货前还差 */
  const 齐账 = async () => ({
    ...(await 发货前账()),
    段: (await prisma.entPaymentStage.findMany({ where: { projectId: 项目id, voidedAt: null }, orderBy: [{ sort: "asc" }, { id: "asc" }] })).filter((s) => s.amount).map((s) => `${s.part ?? ""} ${s.amount}${s.beforeShip ? " 发货前" : ""}`),
  });
  /** 起点：合同 1000 发货前要收，签 +300，到账 1000 */
  const 起点 = async () => {
    await 清单();
    await 底合同(1000, "CNY");
    await 存段([{ name: "原款", amount: 1000, currency: "CNY", beforeShip: true }]);
    await 建号(300);
    await 到账入("CNY", 1000, null, 0);
  };

  it.each([["合同卡改小", -10], ["合同卡改成正数", 10], ["发起变更改金额改成正数", 10]] as const)("c 减款改小或改成正数和从没减过一样（%s）", async (法, 到) => {
    await 起点();
    await 建号(到);
    const 对照 = await 齐账();
    await 起点();
    const id = await 建号(-300);
    if (法 === "发起变更改金额改成正数") {
      await 改项目({ phase: "订单", node: "生产备货" });
      忘掉企业版范围();
      await 走变更({ kind: "改金额", contractId: id, amount: 到 });
    } else await 改额(id, 到);
    const 回 = await 齐账();
    expect(回.款齐).toBe(false);
    // 走变更的那一种是老单：改出来的数按老规矩记在「新加的」那一份，段的分法和对照单不同，款齐和还差一样
    if (法 === "发起变更改金额改成正数") expect({ 还差: 回.还差, 款齐: 回.款齐 }).toEqual({ 还差: 对照.还差, 款齐: 对照.款齐 });
    else expect(回).toEqual(对照);
  });

  it("c 减款之后又签了加款，再作废减款：加回的照原段，款齐不由否变是", async () => {
    await 起点();
    await 建号(300);
    const 对照 = await 齐账();
    await 起点();
    const id = await 建号(-300);
    await 建号(300);
    expect(await 废(id)).toMatchObject({ ok: true });
    expect(await 齐账()).toEqual(对照);
    expect(对照.款齐).toBe(false);
  });

  it.each([["先废前一笔", 0, 1], ["先废后一笔", 1, 0]] as const)("c 连续两笔减款都作废，和没减过一样（%s）", async (_, 甲, 乙) => {
    await 起点();
    const 对照 = await 齐账();
    await 起点();
    const 们 = [await 建号(-200), await 建号(-500)];
    expect(await 废(们[甲])).toMatchObject({ ok: true });
    expect(await 废(们[乙])).toMatchObject({ ok: true });
    expect(await 齐账()).toEqual(对照);
  });

  it("c 作废那一步调平没跑成：下一次重算照记下的还原", async () => {
    await 起点();
    const 对照 = await 齐账();
    const id = await 建号(-300);
    await prisma.entProjectContract.update({ where: { id }, data: { status: "作废" } });
    await 以(销售, () => 调平付款阶段(销售, 项目id));
    expect(await 齐账()).toEqual(对照);
  });

  it("c 没有记录的旧减款（减完才录的段）作废：偏严，加回的钱勾发货前", async () => {
    await 起点();
    const id = await 建号(-300);
    await 建号(300);
    await prisma.entPaymentStage.updateMany({ where: { projectId: 项目id }, data: { preCutAmount: null } });
    expect(await 废(id)).toMatchObject({ ok: true });
    expect((await 齐账()).款齐).toBe(false);
  });

  it.each([300, 500, 100])("c 老单：减款后又签加款 %i，再作废减款，和没减过一样、不勾发货前", async (加) => {
    const 走 = async (减: boolean) => {
      await 清单();
      await 底合同(1000, "CNY");
      await 改项目({ phase: "订单", node: "生产备货" });
      忘掉企业版范围();
      await 存段([{ name: "原款", amount: 1000, currency: "CNY", beforeShip: true }]);
      await 到账入("CNY", 1000, null, 0, "原来的");
      const 前 = new Set((await 合同行们()).map((c) => c.id));
      if (减) await 走变更({ kind: "补充协议", amount: -300 });
      const id = (await 合同行们()).find((c) => !前.has(c.id))?.id;
      await 走变更({ kind: "补充协议", amount: 加 });
      if (减) await 走变更({ kind: "作废", contractId: id });
      return 齐账();
    };
    const 对照 = await 走(false);
    expect(await 走(true)).toEqual(对照);
    expect(对照.款齐).toBe(true);
  });

  it("c 老单没记录的旧减款：新加的那份本来有勾着的段，作废后仍勾发货前", async () => {
    await 清单();
    await 底合同(1000, "CNY");
    await 改项目({ phase: "订单", node: "生产备货" });
    忘掉企业版范围();
    await 存段([{ name: "原款", amount: 1000, currency: "CNY", beforeShip: true }]);
    await 走变更({ kind: "补充协议", amount: 500 });
    await prisma.entPaymentStage.updateMany({ where: { projectId: 项目id, part: "新加的" }, data: { beforeShip: true } });
    const 前 = new Set((await 合同行们()).map((c) => c.id));
    await 走变更({ kind: "补充协议", amount: -300 });
    const id = (await 合同行们()).find((c) => !前.has(c.id))!.id;
    // 当成上线前就减过的：没有记录，录的数就是减后的数
    for (const s of await prisma.entPaymentStage.findMany({ where: { projectId: 项目id } })) await prisma.entPaymentStage.update({ where: { id: s.id }, data: { preCutAmount: null, baseAmount: s.amount } });
    await 到账入("CNY", 1000, null, 0, "原来的");
    await 到账入("CNY", 200, null, 1, "新加的");
    await 走变更({ kind: "作废", contractId: id });
    expect((await 齐账()).款齐).toBe(false);
  });

  const 待核们 = () => prisma.entNotice.findMany({ where: { title: { contains: "付款阶段没调好" } } });
  it.each([["没有记录", true, 1], ["有记录（下次重算能还原）", false, 0]] as const)("c 作废减款时调平出错：%s", async (_, 清记录, 条) => {
    await 起点();
    const id = await 建号(-300);
    if (清记录) await prisma.entPaymentStage.updateMany({ where: { projectId: 项目id }, data: { preCutAmount: null } });
    const 记 = vi.spyOn(console, "error").mockImplementation(() => {});
    注错.开 = true;
    try { expect(await 废(id)).toMatchObject({ ok: true }); } finally { 注错.开 = false; }
    expect(记).toHaveBeenCalled();
    expect(记.mock.calls.flat().map(String).join()).not.toContain("编造客户");
    记.mockRestore();
    const 们 = await 待核们();
    expect(们.map((n) => ({ 人: n.userId, 类: n.kind, 链: n.link }))).toEqual(条 ? [{ 人: 财务.id, 类: "财务待办", 链: `/projects/${项目id}?card=project-stages#project-stages` }] : []);
  });

  type 步 = { 类: "加"; 额: number } | { 类: "款"; 额: number; 归: string | null } | { 类: "减"; 号: number; 额: number } | { 类: "撤"; 号: number; 法: "废" | "小" | "正"; 额: number };
  /** 随机单：前头录段，后面加款、到账、减款、撤减款穿插，最后多半把减款撤干净 */
  function 造步(r: 骰, 老: boolean) {
    const 步们: 步[] = [], 在: { 号: number; 额: number }[] = [];
    let 号 = 0;
    const 撤 = () => {
      const [x] = 在.splice(Math.floor(r() * 在.length), 1);
      const 法 = 取(r, 老 ? (["废", "废", "正"] as const) : (["废", "废", "小", "正"] as const));
      // 改小只能改到比原来小的减款；老单走发起变更，不收负数
      const 做法 = 法 === "小" && x.额 <= 10 ? "废" : 法;
      步们.push({ 类: "撤", 号: x.号, 法: 做法, 额: 做法 === "小" ? 整十(r, 10, x.额 - 10) : 整十(r, 10, 100) });
    };
    for (let i = 0, n = 4 + Math.floor(r() * 4); i < n; i++) {
      const k = r();
      if (k < 0.2) 步们.push({ 类: "加", 额: 整十(r, 100, 400) });
      else if (k < 0.45) 步们.push({ 类: "款", 额: 取(r, [300, 700, 1000, 整十(r, 50, 600)]), 归: 老 ? 取(r, ["新加的", "原来的"]) : null });
      else if (k < 0.75 && 号 < 2) { const 额 = 整十(r, 10, 400); 步们.push({ 类: "减", 号, 额 }); 在.push({ 号: 号++, 额 }); }
      else if (在.length) 撤();
      else 步们.push({ 类: "加", 额: 300 });
    }
    if (!号) { 步们.push({ 类: "减", 号, 额: 300 }); 在.push({ 号, 额: 300 }); 步们.push({ 类: "加", 额: 300 }); }
    while (在.length) 撤();
    return 步们;
  }
  /** 对照单：撤掉的减款当从没减过（改小的从头就是小数，改成正数的在撤那一步才签加款） */
  const 对照步 = (步们: 步[]): 步[] => {
    const 撤的 = new Map(步们.flatMap((s) => (s.类 === "撤" ? [[s.号, s] as const] : [])));
    return 步们.flatMap((s): 步[] => {
      if (s.类 === "减") { const c = 撤的.get(s.号); return !c ? [s] : c.法 === "小" ? [{ ...s, 额: c.额 }] : []; }
      if (s.类 === "撤") return s.法 === "正" ? [{ 类: "加", 额: s.额 }] : [];
      return [s];
    });
  };
  async function 走步(步们: 步[], 老: boolean, 首: number) {
    await 清单();
    await 底合同(1000, "CNY");
    if (老) { await 改项目({ phase: "订单", node: "生产备货" }); 忘掉企业版范围(); }
    await 存段([{ name: "首款", amount: 首, currency: "CNY", beforeShip: true }, ...(首 < 1000 ? [{ name: "尾款", amount: 1000 - 首, currency: "CNY" as const }] : [])]);
    const 号们 = new Map<number, string>();
    let i = 0;
    for (const s of 步们) {
      if (s.类 === "款") await 到账入("CNY", s.额, null, i++, s.归);
      else if (s.类 === "加") { if (老) await 走变更({ kind: "补充协议", amount: s.额 }); else await 建号(s.额); }
      else if (s.类 === "减") {
        if (老) {
          const 前 = new Set((await 合同行们()).map((c) => c.id));
          await 走变更({ kind: "补充协议", amount: -s.额 });
          号们.set(s.号, (await 合同行们()).find((c) => !前.has(c.id))!.id);
        } else 号们.set(s.号, await 建号(-s.额));
      } else {
        const id = 号们.get(s.号)!;
        if (s.法 === "废") { if (老) await 走变更({ kind: "作废", contractId: id }); else expect(await 废(id)).toMatchObject({ ok: true }); }
        else if (老) await 走变更({ kind: "改金额", contractId: id, amount: s.额 });
        else await 改额(id, s.法 === "小" ? -s.额 : s.额);
      }
    }
    return 齐账();
  }

  it.each([["新单", false, 30, 40_000, false], ["老单两份", true, 14, 45_000, false], ["老单，先减款、签加款、再作废", true, 14, 47_000, true]] as const)("c 随机单：减款撤掉后和没减过的对照单款齐一致（两个方向，%s）", { timeout: 150_000 }, async (_, 老, 组数, 基种, 先夹加款) => {
    const 违例: unknown[] = [];
    let 不齐 = 0, 齐过 = 0;
    for (let g = 0; g < 组数; g++) {
      const r = 种(基种 + g), 首 = 取(r, [1000, 300, 700]);
      const 头: 步[] = 先夹加款 ? [{ 类: "款", 额: 取(r, [1000, 700]), 归: "原来的" }, { 类: "减", 号: 9, 额: 整十(r, 100, 400) }, { 类: "加", 额: 整十(r, 100, 500) }, { 类: "撤", 号: 9, 法: "废", 额: 10 }] : [];
      const 步们 = [...头, ...造步(r, 老)];
      const 回 = await 走步(步们, 老, 首);
      const 对照 = await 走步(对照步(步们), 老, 首);
      if (对照.款齐 === true) 齐过++; else 不齐++;
      if (回.款齐 !== 对照.款齐 || 回.还差 !== 对照.还差) 违例.push({ 种子: 基种 + g, 首, 步们, 对照, 回 });
    }
    查清(违例);
    expect(不齐).toBeGreaterThan(0);
    expect(齐过).toBeGreaterThan(0);
  });
});
