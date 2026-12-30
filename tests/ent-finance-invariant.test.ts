/**
 * 财务板块不变量（T-1074）：固定种子随机做 加、减、作废、结算、撤销结算、收款、确认、撤销确认、转抵、建退款、确认退款、撤销退款确认，每步后核账。
 * 红了按打出来的种子和步骤复现。测试数据都是编的。
 * 每个动作都走产品的入口（不直接写库改账、不直接调 调平）。新单 / 老单靠首份合同建在启用时间之后 / 之前分，时刻都按现在往前推。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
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
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 确认回款, 撤销回款确认 } from "@/packs/finance/lib/proof-db";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import { 建合同 } from "@/lib/project/contracts-db";
import { 发起变更, 审变更, 传签好件, 先撤结算话 } from "@/packs/finance/lib/board/contract-change-db";
import { 填结算, 确认结算, 撤销确认结算 } from "@/packs/finance/lib/settle-write";
import { 记回款, 删回款 } from "@/packs/finance/lib/payment-db";
import { 存付款阶段 } from "@/packs/finance/lib/board/stage-db";
import { 付款情况, 转抵多收, 退多收 } from "@/packs/finance/lib/board/stage-view-db";
import { 确认退款, 撤销退款确认 } from "@/packs/finance/ui/projects/id/finance/refund-actions";
import { 退款话 } from "@/packs/finance/lib/board/refund-db";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人, 客户id = "";
const T0 = 1_900_000_000_000, 天 = 86_400_000;
const 组数 = 200;
// 固定的过去时刻：新单的合同录入时刻是库里写的当下，一定晚于它
const 启用 = 1_000_000_000_000;
const 件 = { name: "signed.pdf", mime: "application/pdf", 字节: new Uint8Array([1, 2, 3]) };
/** 各类动作、各条规矩在随机组里实际发生 / 断言到几次 */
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
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  for (const k of ["finance-mgmt", "finance-board", "finance-proof", "multi-contract", "invoice-by-amount"]) await 写能力开关(k as "finance-mgmt", true);
  invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
  await 记启用时间(new Date(启用));
  invalidateSettingsCache();
});
afterAll(async () => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); await prisma.$disconnect(); });

/** mulberry32 */
function 随机(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const 分 = (n: number) => Math.round(n * 100);
const 币们 = ["CNY", "USD"] as const;
const 率: Record<string, number> = { CNY: 1, USD: 7 };
const 和 = <T,>(行: readonly T[], f: (x: T) => number) => 行.reduce((n, x) => n + f(x), 0);

const 尾 = "|转抵";
const 本号 = (pid: string) => (pid.endsWith(尾) ? pid.slice(0, -尾.length) : pid);
type 退行 = { paymentId: string; amount: number; currency: string; status: string };

/** 这一单现在每一份的应收（分）。自己从库里的原始行算 */
async function 读账(id: string, 老: boolean) {
  const [p, 合同, 变, 段, 款] = await Promise.all([
    prisma.project.findUniqueOrThrow({ where: { id } }),
    prisma.entProjectContract.findMany({ where: { projectId: id, status: "生效" } }),
    prisma.entContractChange.findMany({ where: { projectId: id, status: "已生效" } }),
    prisma.entPaymentStage.findMany({ where: { projectId: id, voidedAt: null } }),
    prisma.entProjectPayment.findMany({ where: { projectId: id }, orderBy: { paidAt: "desc" } }),
  ]);
  const 结 = p.settleStatus === "已确认";
  const 应收 = (币: string) => (结 ? (币 === p.settleCurrency ? 分(p.settleAmount!) : 0) : 和(合同.filter((c) => c.currency === 币), (c) => 分(c.amount)));
  // 启用后 = 打开以后的净增加，不超过整单应收；结算成一种币时别的币按赢单汇率折过来
  const 净增 = (币: string) => 和(变.filter((c) => c.newCurrency === 币), (c) => 分(c.newAmount ?? 0)) - 和(变.filter((c) => c.oldCurrency === 币), (c) => 分(c.oldAmount ?? 0));
  const 启用后 = (币: string) => {
    if (!老) return 0;
    const 异 = 结 && 币们.some((c) => c !== p.settleCurrency && 净增(c) !== 0);
    const 增 = !异 ? 净增(币) : 币 === p.settleCurrency ? Math.round(和(币们, (c) => 净增(c) * 率[c]) / 率[币]) : 0;
    return Math.max(0, Math.min(增, 应收(币)));
  };
  const 分份 = 老 && (币们.some((c) => 启用后(c) > 0) || 款.some((x) => x.part === "新加的") || 段.some((s) => s.part === "新加的"));
  const 份们: string[] = 分份 ? ["原来的", "新加的"] : ["全部"];
  const 应 = (份: string, 币: string) => (份 === "全部" ? 应收(币) : 份 === "新加的" ? 启用后(币) : 应收(币) - 启用后(币));
  /** 这一份确认过的每笔到账现在剩多少（转抵走的单拆一笔、编号带记号）；加占 = 等确认里要先扣的 */
  const 笔 = (份: string, 退: 退行[], 加占: 退行[] = []) => 款.filter((x) => x.confirmedAt).flatMap((x) => {
    const 退了 = (pid: string) => 和(退.filter((r) => r.paymentId === pid && r.status === "已确认"), (r) => 分(r.amount));
    const 占了 = (pid: string) => 和(加占.filter((r) => r.paymentId === pid), (r) => 分(r.amount));
    const 本分 = x.part === "新加的" ? "新加的" : "原来的", 转 = 分份 && 本分 === "新加的" ? 分(x.offsetAmount ?? 0) : 0;
    const 剩 = 分(x.amount) - 转, 从剩 = Math.min(剩, 退了(x.id));
    const 行 = [{ id: x.id, 归: 本分, 币: x.currency, 净: Math.max(0, 剩 - 从剩 - 占了(x.id)) }];
    if (转) 行.push({ id: x.id + 尾, 归: "原来的", 币: x.currency, 净: Math.max(0, 转 - (退了(x.id) - 从剩) - 退了(x.id + 尾) - 占了(x.id + 尾)) });
    return 行.filter((y) => 份 === "全部" || y.归 === 份);
  });
  /** 这一份多收：每币多少原币分、每笔到账最多能退多少 */
  const 多收 = (份: string, 退: 退行[], 加占: 退行[] = []) => {
    const 行 = 笔(份, 退, 加占), 收 = (币: string) => 和(行.filter((x) => x.币 === 币), (x) => x.净);
    const 币多: Record<string, number> = { CNY: 0, USD: 0 }, 上限 = new Map<string, number>();
    const 放 = (币: string, 多: number) => { 币多[币] = Math.min(多, 收(币)); for (const x of 行.filter((y) => y.币 === 币)) 上限.set(x.id, Math.min(x.净, 多)); };
    let 折过 = 0;
    if (币们.every((c) => 应(份, c) <= 0)) for (const c of 币们) 放(c, 收(c));
    else if (结) {
      const E = Math.max(0, Math.round(收("CNY") - 应(份, "CNY") + 收("USD") * 率.USD));
      放("CNY", Math.max(0, Math.min(E, 收("CNY") - 应(份, "CNY"))));
      for (const x of 行.filter((y) => y.币 === "CNY")) 上限.set(x.id, Math.min(x.净, E));
      let 剩 = E - 币多.CNY;
      for (const x of 行.filter((y) => y.币 === "USD")) {
        const 占 = Math.min(剩, x.净 * 率.USD), 数 = Math.min(x.净, Math.floor(占 / 率.USD));
        剩 -= 占; 币多.USD += 数; 折过 += 数 ? 1 : 0;
        上限.set(x.id, Math.min(x.净, Math.floor(E / 率.USD + 1e-6)));
      }
    } else for (const c of 币们) {
      const 别 = c === "CNY" ? "USD" : "CNY", 欠别 = 应(份, 别) > 0 ? Math.max(0, 应(份, 别) - 收(别)) * 率[别] : 0;
      if (应(份, c) > 0) 放(c, Math.max(0, Math.round(收(c) - 应(份, c) - 欠别 / 率[c])));
      else if (!欠别) 放(c, 收(c));
      else {
        // 应收里没有的币种：折人民币先顶别币欠的，超出的按笔从后往前折回
        const E = Math.max(0, 收(c) * 率[c] - 欠别);
        let 剩 = E;
        for (const x of 行.filter((y) => y.币 === c)) {
          const 占 = Math.min(剩, x.净 * 率[c]), 数 = Math.floor(占 / 率[c] + 1e-6);
          剩 -= 占; 币多[c] += 数; 折过 += 数 ? 1 : 0;
          上限.set(x.id, Math.min(x.净, Math.floor(E / 率[c] + 1e-6)));
        }
      }
    }
    return { 币多, 上限, 折过 };
  };
  return { p, 合同, 变, 段, 款, 结, 应收, 净增, 启用后, 分份, 份们, 应, 笔, 多收 };
}

/** 撤销回款确认、结算确认以后：待确认的单按登记先后占多收，盖得住的一张不许作废，盖不住的一张不许留 */
async function 查作废(id: string, 老: boolean, 前待: (退行 & { id: string })[], 撤的?: string): Promise<string[]> {
  const 账 = await 读账(id, 老);
  const 退 = await prisma.entRefund.findMany({ where: { projectId: id } });
  const 占: 退行[] = [], 错: string[] = [];
  for (const r of 前待) {
    const 现 = 退.find((x) => x.id === r.id)!.status;
    if (本号(r.paymentId) === 撤的) { if (现 !== "已撤回") 错.push("撤销确认的回款名下还挂着待退单"); continue; }
    const 够 = 账.份们.some((份) => 分(r.amount) <= (账.多收(份, 退, 占).上限.get(r.paymentId) ?? 0));
    if (够) { 占.push(r); 记("断言:盖得住的待退单不作废"); }
    if (现 !== (够 ? "待确认" : "已撤回")) 错.push(`待退 ${r.amount} ${r.currency}：${够 ? "还盖得住却作废了" : "盖不住还挂着"}`);
  }
  return 错;
}

/** 账上现在的样子对不对；不对的每一条写一句。这里自己从库里的原始行算，不借产品的算钱函数 */
async function 查账(id: string, 老: boolean, 偏过: Set<string>): Promise<string[]> {
  const [账, 退, 冲] = await Promise.all([
    读账(id, 老),
    prisma.entRefund.findMany({ where: { projectId: id } }),
    prisma.entPaymentAlloc.findMany({ where: { projectId: id } }),
  ]);
  const { p, 段, 款, 应收, 启用后, 分份 } = 账;
  const 错: string[] = [];
  const 已确认退 = (pid: string) => 和(退.filter((r) => 本号(r.paymentId) === pid && r.status === "已确认"), (r) => 分(r.amount));
  for (const s of 段) if (分(s.amount ?? 0) < 0) 错.push(`段「${s.name}」是负数 ${s.amount}`);
  for (const a of 冲) if (分(a.amount) <= 0) 错.push(`冲抵行不是正数 ${a.amount}`);
  for (const x of 款) {
    if (已确认退(x.id) > 分(x.amount)) 错.push("一笔回款退的比到账多");
    if (分(x.offsetAmount ?? 0) < 0 || 分(x.offsetAmount ?? 0) > 分(x.amount)) 错.push(`转抵数不对 ${x.offsetAmount}`);
    if (x.offsetAmount && !x.confirmedAt) 错.push("没确认的回款记着转抵");
    const 冲了 = 和(冲.filter((a) => a.paymentId === x.id), (a) => 分(a.amount));
    if (冲了 > (x.confirmedAt ? 分(x.amount) - 已确认退(x.id) : 0)) 错.push(`一笔回款分到各段 ${冲了}，超过它确认过的净额`);
  }
  const 情 = await 以(财务, () => 付款情况(财务, id));
  const 销情 = await 以(销售, () => 付款情况(销售, id));
  for (const b of 情?.按币 ?? []) if (销情?.按币.find((x) => x.币种 === b.币种)?.合同总额 !== b.合同总额) 错.push(`${b.币种} 销售和财务看到的合同总额不一样`);
  if (账.结 && 段.length) {
    const 合 = Math.round(和(段, (s) => 分(s.amount ?? 0) * 率[s.currency]) / 率[p.settleCurrency!]);
    if (合 !== 分(p.settleAmount!)) 错.push(`结算后各段合计 ${合}，应收 ${分(p.settleAmount!)}`);
    else 记("断言:结算后合计=应收");
  }
  for (const 币 of 币们) {
    const 同 = 段.filter((s) => s.currency === 币);
    const 份们 = 分份 ? (["原来的", "新加的"] as const) : (["全部"] as const);
    for (const 份 of 份们) {
      const 本 = 份 === "全部" ? 同 : 同.filter((s) => (s.part === "新加的" ? "新加的" : "原来的") === 份);
      const 段合 = 和(本, (s) => 分(s.amount ?? 0));
      // A 各段合计 = 应收（老单：新加的 = 启用后；原来的最多补到录的数）
      if (段.length) {
        // 结算超过结算前同一币种合同合计的部分，老单原来那份也要补到段上
        const 录 = 和(本, (s) => 分(s.baseAmount ?? s.amount ?? 0)), 原应 = Math.max(0, 应收(币) - 启用后(币));
        let 超 = 0, 录折 = 录;
        if (老 && 账.结 && 份 !== "新加的" && 币 === p.settleCurrency) {
          const 合同和 = (c: string) => 和(账.合同.filter((k) => k.currency === c), (k) => 分(k.amount));
          const 前 = Math.round(和(币们, (c) => (合同和(c) - Math.max(0, Math.min(账.净增(c), 合同和(c)))) * 率[c]) / 率[币]);
          录折 = Math.round(和(段.filter((s) => s.part !== "新加的"), (s) => 分(s.baseAmount ?? s.amount ?? 0) * 率[s.currency]) / 率[币]);
          超 = Math.max(0, 原应 - 前);
        }
        const 应 = !老 ? 应收(币) : 份 === "新加的" ? 启用后(币) : Math.min(录折, 原应 - 超) + 超;
        if (超 && 老) 记("断言:老单结算超原额");
        // 老单还没分份时只有原来的段
        if (段合 !== 应) 错.push(`${币} ${份}：各段合计 ${段合}，应是 ${应}；页面的合同总额 ${情?.按币.find((b) => b.币种 === 币)?.合同总额}，项目上 ${p.settleStatus} ${p.settleAmount}`);
        记("断言:各段合计=应收");
        // 减了再加回：合计回到录的数，每一段都要回到录的数
        if (本.length) {
          const 键 = `${币} ${份}`;
          if (段合 === 和(本, (s) => 分(s.baseAmount ?? s.amount ?? 0))) {
            for (const s of 本) if (分(s.amount ?? 0) !== 分(s.baseAmount ?? s.amount ?? 0)) 错.push(`${键} 合计回到录的数了，段「${s.name}」是 ${s.amount}、录的是 ${s.baseAmount}`);
            if (偏过.delete(键)) 记("断言:改动后回到录的数，各段恢复原样");
          } else 偏过.add(键);
        }
      }
      // B 分到各段的钱 = 这一份确认过的净到账，装满为止
      const 净 = 和(账.笔(份, 退).filter((x) => x.币 === 币), (x) => x.净);
      if (份 !== "全部" && 净 > 0 && 段合 > 0) 记(`断言:${份}的各冲各的`);
      if (净 > 0) 记("断言:分到各段=净到账");
      if (本.some((s) => 分(s.amount ?? 0) % 100 !== 0)) 记("断言:带分的金额一分不丢");
      const 到段 = 和(冲.filter((a) => 本.some((s) => s.id === a.stageId)), (a) => 分(a.amount));
      if (净 < 0) 错.push(`${币} ${份}：净到账是负数 ${净}`);
      if (到段 !== Math.min(段合, 净)) 错.push(`${币} ${份}：分到各段 ${到段}，段合计 ${段合}、净到账 ${净}`);
      for (const s of 本) if (和(冲.filter((a) => a.stageId === s.id), (a) => 分(a.amount)) > 分(s.amount ?? 0)) 错.push(`${币} 段「${s.name}」收的比应收多`);
    }
  }
  // C 哪一份多收了都要列出来（新单、原来的、新加的各算各的，不互相抵），等确认的退款先扣掉
  const 在途 = 退.filter((r) => r.status === "待确认");
  const 多们 = 账.份们.map((份) => ({ 份, ...账.多收(份, 退, 在途) }));
  for (const 币 of 币们) {
    const 多 = 和(多们, (x) => x.币多[币]), 看 = 分(情?.按币.find((b) => b.币种 === 币)?.多收?.金额 ?? 0);
    // 别的币种折回原币是逐笔往下取，差几分算对
    if (Math.abs(多 - 看) > 和(多们, (x) => (币 === "USD" ? x.折过 : 0))) 错.push(`${币} 多收应是 ${多}，页面给 ${看}`);
    if (多 > 0) 记("断言:多收单列");
    for (const x of 多们) if (x.币多[币] > 0) 记(`断言:${x.份}的多收列得出来`);
    if (账.结 && 币 !== p.settleCurrency && 多 > 0) 记("断言:结算后别的币种折过来多收单列");
  }
  return 错;
}

async function 跑一组(seed: number): Promise<{ 错: string[]; 步: string[] }> {
  const r = 随机(seed), 整 = (a: number, b: number) => a + Math.floor(r() * (b - a + 1)), 挑 = <T,>(xs: readonly T[]) => xs[整(0, xs.length - 1)];
  /** 带分的金额，单位元 */
  const 钱 = (a: number, b: number) => 整(a * 100, b * 100) / 100;
  const 老 = seed % 2 === 0;
  const id = (await prisma.project.create({ data: { name: `编造订单${seed}`, customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "商机", node: "签订合同", contractCurrency: "CNY" } })).id;
  忘掉企业版范围();
  await prisma.entProjectFx.create({ data: { projectId: id, currency: "USD", rate: 率.USD, day: "d" } });
  expect(await 以(销售, () => 建合同(销售, id, { kind: "主合同", amount: 1000, currency: "CNY" }))).toMatchObject({ ok: true });
  if (老) await prisma.entProjectContract.updateMany({ where: { projectId: id }, data: { createdAt: new Date(启用 - 天) } });
  // 签完进订单阶段（结算只认订单阶段）。进订单那条节点记录要有，不然产品按「早就在订单里」算老单
  await prisma.projectNodeLog.create({ data: { projectId: id, userId: 销售.id, at: new Date(老 ? 启用 - 天 : 启用 + 天), fromPhase: "商机", toPhase: "订单", toNode: "生产备货" } });
  await prisma.project.update({ where: { id }, data: { phase: "订单", node: "生产备货" } });
  忘掉企业版范围();
  const 首 = 钱(100, 900);
  expect(await 以(销售, () => 存付款阶段(销售, id, [{ name: "首款", amount: 首, beforeShip: true }, { name: "尾款", amount: Math.round((1000 - 首) * 100) / 100 }], { 现在: new Date(T0) }))).toEqual({ ok: true });
  const 步: string[] = [`${老 ? "老单" : "新单"}，主合同 1000，首款 ${首}`];
  const 合同们 = () => prisma.entProjectContract.findMany({ where: { projectId: id, status: "生效" }, orderBy: { createdAt: "asc" } });
  const 项目 = () => prisma.project.findUniqueOrThrow({ where: { id }, select: { settleStatus: true, settleConfirmedAt: true } });
  /** 改合同走产品那条路：负责人发起 → 财务同意 → 负责人传签好件生效。结算确认着的时候发起要被拒 */
  const 变更 = async (x: { kind: string; contractId?: string; amount?: number; currency?: string }): Promise<boolean> => {
    const 起 = await 以(销售, () => 发起变更(销售, id, { ...x, reason: "编造原因" }));
    if ((await 项目()).settleStatus === "已确认") { expect(起).toEqual({ ok: false, error: 先撤结算话 }); 记("结算后改合同被拒"); return false; }
    if (!起.ok) throw new Error(`发起变更被拒：${起.error}`);
    expect(await 以(财务, () => 审变更(财务, 起.id, { 同意: true, 看到的: "待审" }))).toMatchObject({ ok: true });
    expect(await 以(销售, () => 传签好件(销售, 起.id, { amount: x.amount, currency: x.currency, 文件: 件 }))).toMatchObject({ ok: true, status: "已生效" });
    return true;
  };
  let 撤的: string | undefined;
  /** 结算前各段和冲抵的样子；结算以后动过钱 = 冲抵按现在的重冲，只比各段 */
  let 结前: { 段: string; 冲: string } | null = null, 动过钱 = false;
  const 样 = async () => ({
    段: JSON.stringify((await prisma.entPaymentStage.findMany({ where: { projectId: id, voidedAt: null }, orderBy: [{ sort: "asc" }, { id: "asc" }] })).map((s) => [s.id, s.sort, s.amount, s.percent, s.currency, s.part, s.beforeShip])),
    冲: JSON.stringify((await prisma.entPaymentAlloc.findMany({ where: { projectId: id }, orderBy: [{ stageId: "asc" }, { paymentId: "asc" }] })).map((a) => [a.stageId, a.paymentId, a.amount, a.manual])),
  });
  /** 减过的合同原来是多少，「改回」用 */
  const 减过: { id: string; amount: number; currency: string }[] = [];
  let 序 = 0;
  const 做们: Record<string, () => Promise<string | null>> = {
    加: async () => { const 新 = { amount: 钱(100, 500), currency: r() < 0.75 ? "CNY" : "USD" }; return (await 变更({ kind: "补充协议", ...新 })) ? `加 ${新.amount} ${新.currency}` : null; },
    减: async () => { const 们 = (await 合同们()).filter((c) => c.amount > 100); if (!们.length) return null; const c = 挑(们), 新 = 钱(50, Math.floor(c.amount) - 1); if (!(await 变更({ kind: "改金额", contractId: c.id, amount: 新, currency: c.currency }))) return null; 减过.push({ id: c.id, amount: c.amount, currency: c.currency }); return `减 ${c.currency} ${c.amount}→${新}`; },
    改回: async () => { const 们 = await 合同们(), x = 减过.pop(), c = x && 们.find((k) => k.id === x.id); if (!x || !c || c.amount === x.amount || !(await 变更({ kind: "改金额", contractId: c.id, amount: x.amount, currency: x.currency }))) return null; return `改回 ${c.amount}→${x.amount} ${x.currency}`; },
    作废: async () => { const 们 = (await 合同们()).filter((c) => c.kind === "补充协议"); if (!们.length) return null; const c = 挑(们); return (await 变更({ kind: "作废", contractId: c.id })) ? `作废补充协议 ${c.amount} ${c.currency}` : null; },
    结算: async () => {
      if ((await 项目()).settleStatus === "已确认") return null;
      const n = 钱(100, 2000);
      结前 = await 样(); 动过钱 = false;
      expect(await 以(财务, () => 填结算(财务, id, { 结算金额: n, 币种: "CNY" }, new Date(T0)))).toMatchObject({ ok: true });
      expect(await 以(财务, () => 确认结算(财务, id, { 结算金额: n, 币种: "CNY", 底价: null }, new Date(T0 + ++序)))).toMatchObject({ ok: true });
      return `结算确认 ${n}`;
    },
    撤销结算: async () => { const p = await 项目(); if (p.settleStatus !== "已确认") return null; expect(await 以(管, () => 撤销确认结算(管, id, "编造原因", p.settleConfirmedAt!.getTime(), new Date(T0)))).toMatchObject({ ok: true });
      const 后样 = await 样();
      // 逐段和结算前比：结算前就有的 0 元段照旧在，新多出来的才算错
      const 原有 = new Set((JSON.parse(结前!.段) as [string][]).map((x) => x[0]));
      expect((JSON.parse(后样.段) as [string, number, number][]).filter((x) => !原有.has(x[0]) && !x[2]), `种子 ${seed} 撤销结算后多出 0 元段：${步.join(" → ")}`).toEqual([]);
      记("断言:撤销结算不多出 0 元段");
      expect(后样.段, `种子 ${seed} 撤销结算后各段没回原样：${步.join(" → ")}`).toBe(结前!.段);
      记("断言:结算往返各段原样");
      if (!动过钱) { expect(后样.冲, `种子 ${seed} 撤销结算后冲抵没回原样：${步.join(" → ")}`).toBe(结前!.冲); 记("断言:结算往返冲抵原样"); }
      return "撤销结算";
    },
    收款: async () => {
      const 币 = r() < 0.8 ? "CNY" : "USD", n = 钱(50, 600), part = 老 ? (r() < 0.6 ? "新加的" : "原来的") : undefined;
      const 果 = await 以(销售, () => 记回款(销售, id, { paidAt: 北京日(new Date(启用 + ++序 * 天)), currency: 币, amount: n, part }));
      if (!果.ok) throw new Error(`记回款被拒（种子 ${seed}）：${果.error}`);
      // 这里没开回款汇率开关，外币的到账日汇率直接补上
      await prisma.entProjectPayment.updateMany({ where: { projectId: id, currency: "USD", fxRate: null }, data: { fxRate: 率.USD } });
      return `收款 ${n} ${币}${果.ok && 果.归 ? `（${果.归}）` : ""}`;
    },
    删回款: async () => { const 们 = await prisma.entProjectPayment.findMany({ where: { projectId: id }, orderBy: { paidAt: "asc" } }); if (!们.length) return null; const x = 挑(们); const 果 = await 以(销售, () => 删回款(销售, x.id)); expect(果.ok).toBe(!x.confirmedAt); if (x.confirmedAt) 记("断言:已确认回款删不掉"); return `删回款 ${x.amount} ${x.currency}${果.ok ? "" : "（拒）"}`; },
    确认: async () => { const 们 = await prisma.entProjectPayment.findMany({ where: { projectId: id, confirmedAt: null }, orderBy: { paidAt: "asc" } }); if (!们.length) return null; const x = 挑(们); expect(await 以(财务, () => 确认回款(财务, x.id, new Date(T0), "cash"))).toMatchObject({ ok: true }); return `确认 ${x.amount} ${x.currency}`; },
    撤销确认: async () => {
      const 们 = await prisma.entProjectPayment.findMany({ where: { projectId: id, confirmedAt: { not: null } }, orderBy: { paidAt: "asc" } });
      if (!们.length) return null;
      const x = 挑(们), 退过 = await prisma.entRefund.count({ where: { paymentId: { in: [x.id, x.id + 尾] }, status: "已确认" } });
      撤的 = x.id;
      const 果 = await 以(管, () => 撤销回款确认(管, x.id, "编造原因", new Date(T0)));
      // 名下有已确认退款的撤不了；别的都撤得了，名下待确认的单跟着作废
      if (退过) { expect(果).toEqual({ ok: false, error: 退款话.已退过 }); 记("断言:退过款的回款撤不了确认"); return null; }
      expect(果).toMatchObject({ ok: true });
      expect(await prisma.entRefund.count({ where: { paymentId: { in: [x.id, x.id + 尾] }, status: "待确认" } })).toBe(0);
      return `撤销确认 ${x.amount} ${x.currency}`;
    },
    确认退款: async () => {
      const 们 = await prisma.entRefund.findMany({ where: { projectId: id, status: "待确认" }, orderBy: [{ createdAt: "asc" }, { paymentId: "asc" }] });
      if (!们.length) return null;
      const x = 挑(们), 果 = await 以(财务, () => 确认退款(x.id));
      if (!果.ok) { expect(果.error).toBe(退款话.不够); 记("断言:多收不够时确认退款被拒"); return null; }
      return `确认退款 ${x.amount} ${x.currency}`;
    },
    撤销退款确认: async () => {
      const 们 = await prisma.entRefund.findMany({ where: { projectId: id, status: "已确认" }, orderBy: [{ createdAt: "asc" }, { paymentId: "asc" }] });
      if (!们.length) return null;
      const x = 挑(们);
      expect(await 以(管, () => 撤销退款确认(x.id, "编造原因"))).toMatchObject({ ok: true });
      return `撤销退款确认 ${x.amount} ${x.currency}`;
    },
    转抵: async () => { const 币 = 挑(币们); const 果 = await 以(财务, () => 转抵多收(财务, id, 币, new Date(T0))); return 果.ok ? `转抵 ${币}` : null; },
    建退款: async () => { const 币 = 挑(币们); const 果 = await 以(财务, () => 退多收(财务, id, 币, new Date(T0))); return 果.ok ? `建退款 ${币}` : null; },
  };
  /** 动钱的记录：退款单、转抵数、回款行 */
  const 账面 = async () => ({
    退: (await prisma.entRefund.findMany({ where: { projectId: id }, orderBy: { id: "asc" } })).map((x) => `${x.id} ${x.status} ${x.amount}`),
    款: await prisma.entProjectPayment.findMany({ where: { projectId: id }, orderBy: { id: "asc" }, select: { id: true, amount: true, currency: true, part: true, offsetAmount: true, confirmedAt: true } }),
  });
  // 收款、确认多给几份，账上才常有钱
  const 签 = [...Object.keys(做们), "加", "减", "改回", "改回", "收款", "收款", "确认", "确认", "确认", "转抵", "建退款", "建退款", "确认退款", "确认退款", "撤销退款确认"];
  const 步数 = 整(5, 15), 偏过 = new Set<string>();
  /** 随机步走完还挂着待确认退款单的组，再接着走这三步：确认退款 → 撤回款确认（退过的要被拒）→ 撤销退款确认。只在后面追加，前面抽到的步不变 */
  let 收尾步: string[] | null = null;
  for (let i = 0, 试 = 0; ; 试++) {
    const 随 = i < 步数 && 试 < 200;
    if (!随) 收尾步 ??= (await prisma.entRefund.count({ where: { projectId: id, status: "待确认" } })) ? ["确认退款", "撤销确认", "撤销退款确认"] : [];
    const 名 = 随 ? 挑(签) : 收尾步!.shift();
    if (!名) break;
    const 前 = await 账面(), 前待 = await prisma.entRefund.findMany({ where: { projectId: id, status: "待确认" }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    撤的 = undefined;
    const 话 = await 做们[名]();
    if (!话) continue;
    i++; 步.push(话); 记(名);
    if (["确认", "撤销确认", "转抵", "确认退款", "撤销退款确认"].includes(名)) 动过钱 = true;
    const 后 = await 账面();
    const 错 = await 查账(id, 老, 偏过);
    if (名 === "撤销确认" || 名 === "结算") 错.push(...await 查作废(id, 老, 前待, 撤的));
    // 系统不自动动钱：退款单只按对应动作该有的那种变法变，转抵数只有对应的动作能动
    const 状态 = (行: string[]) => new Map(行.map((x) => [x.split(" ")[0], x.split(" ").slice(1) as [string, string]]));
    const 旧退 = 状态(前.退), 新退 = 状态(后.退);
    const 变了 = [...旧退].flatMap(([k, [s, 额]]) => { const n = 新退.get(k); return n && n[0] === s && n[1] === 额 ? [] : [n && n[1] === 额 ? `${s}>${n[0]}` : "改坏"]; });
    const 多出 = [...新退.keys()].filter((k) => !旧退.has(k)).length;
    const 该 = 名 === "确认退款" ? 变了.join() === "待确认>已确认" : 名 === "撤销退款确认" ? 变了.join() === "已确认>待确认" : 名 === "撤销确认" || 名 === "结算" ? 变了.every((v) => v === "待确认>已撤回") : 名 === "撤销结算" ? 变了.every((v) => v === "已撤回>待确认") : !变了.length;
    if (!该 || (名 === "建退款" ? !多出 : 多出)) 错.push(`「${名}」动了退款单：${变了.join()}，多出 ${多出} 张`);
    else if (前.退.length && !变了.length) 记("断言:别的动作不动退款单");
    for (const x of 前.款) {
      const y = 后.款.find((k) => k.id === x.id);
      if (名 !== "转抵" && 名 !== "撤销确认" && y && x.offsetAmount !== y.offsetAmount) 错.push(`「${名}」动了转抵数`);
      // 已确认回款锁归属、金额、币种
      if (x.confirmedAt && 名 !== "撤销确认") {
        记("断言:已确认回款锁归属");
        if (!y || y.part !== x.part || y.amount !== x.amount || y.currency !== x.currency || !y.confirmedAt) 错.push(`「${名}」动了已确认的回款`);
      }
    }
    if (错.length) return { 错, 步 };
  }
  return { 错: [], 步 };
}

describe("财务不变量", () => {
  it(`固定种子 ${组数} 组，每步后账都对得上`, async () => {
    const 坏: { seed: number; 错: string[]; 步: string[] }[] = [];
    for (let seed = 1; seed <= 组数; seed++) {
      const 果 = await 跑一组(seed);
      if (果.错.length) 坏.push({ seed, ...果 });
    }
    // 打步数最少的几组，当最短复现
    坏.sort((a, b) => a.步.length - b.步.length);
    for (const x of 坏.slice(0, 4)) console.log(`种子 ${x.seed}：${x.步.join(" → ")}\n  ${x.错.join("\n  ")}`);
    console.log(`动作和断言次数 ${JSON.stringify(次)}`);
    expect(坏.map((x) => x.seed)).toEqual([]);
    for (const k of ["加", "减", "改回", "作废", "结算", "撤销结算", "收款", "删回款", "确认", "撤销确认", "转抵", "建退款", "确认退款", "撤销退款确认", "结算后改合同被拒", "断言:退过款的回款撤不了确认", "断言:盖得住的待退单不作废",
      "断言:各段合计=应收", "断言:结算往返各段原样", "断言:撤销结算不多出 0 元段", "断言:结算往返冲抵原样", "断言:结算后合计=应收", "断言:改动后回到录的数，各段恢复原样", "断言:原来的的各冲各的", "断言:新加的的各冲各的", "断言:分到各段=净到账", "断言:带分的金额一分不丢",
      "断言:多收单列", "断言:结算后别的币种折过来多收单列", "断言:全部的多收列得出来", "断言:原来的的多收列得出来", "断言:新加的的多收列得出来", "断言:别的动作不动退款单", "断言:已确认回款锁归属", "断言:已确认回款删不掉"]) expect(次[k] ?? 0, k).toBeGreaterThan(0);
  }, 900_000);
});
