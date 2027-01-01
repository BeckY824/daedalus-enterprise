/**
 * T-1056 发货单：动作 × 原状态逐格跑真库；表里没有的一律拒且单、项目、通知一处不变；随机走步的不变量。人和数据都是编的
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
/** 插在「查完再写」中间：动作在事务外读完、进财务写段之前跑一次 */
const 写前 = vi.hoisted(() => ({ fn: null as null | (() => Promise<unknown>) }));
vi.mock("@/packs/finance/lib/board/write", async (orig) => {
  const m = await orig<typeof import("@/packs/finance/lib/board/write")>();
  const 先 = async () => { const f = 写前.fn; 写前.fn = null; await f?.(); };
  return { ...m, 按单办: async (...a: Parameters<typeof m.按单办>) => { await 先(); return m.按单办(...a); }, 按身份写: async (...a: Parameters<typeof m.按身份写>) => { const f = 写前.fn; 写前.fn = null; await f?.(); return m.按身份写(...a); } };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`redirect:${u}`); } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, signIn: () => {}, signOut: () => {}, auth: async () => (mocks.user ? { user: mocks.user } : null) }) }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/biz-core/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 可标已开票键 } from "@/lib/biz-core/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/biz-core/permissions";
import { 指定人键 } from "@/lib/biz-core/finance-people-core";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import { 撤销已签收 } from "@/packs/finance/lib/board/shipment-unsign";
import * as 货 from "@/packs/finance/lib/board/shipment-db";
import { 撤销备好 } from "@/packs/finance/lib/board/shipment-unready";
import { 撤销已发货 } from "@/packs/finance/lib/board/shipment-unship";
import { 记备着的货 } from "@/packs/finance/lib/board/shipment-gate";
import { 内容版本 } from "@/packs/finance/lib/board/content-version";

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { 看全部, 系统写 } from "@/lib/team-scope";
import { 改节点 } from "@/lib/project/db"; import { 改项目 } from "@/lib/flows/edit-project";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 别的销售: 人, 主管: 人, 财务: 人, 生产: 人, 发运: 人, 项目id: string, 客户id: string;
const T0 = new Date(1_900_000_000_000);

const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = async <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; try { return await 以谁的身份(u.id, fn); } finally { mocks.user = { ...管 }; } };
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); };
const 开 = async (板块: boolean) => { for (const k of ["finance-mgmt", "invoice-by-amount", "finance-proof", "multi-contract"] as const) await 写能力开关(k, true); await 写能力开关("finance-board", 板块); 刷(); await 载入能力开关(); };

const 表单 = (补: Record<string, unknown> = {}) => ({ expectedDay: 北京日(T0), method: "叫车", address: "编造地址", receiverName: "收货甲", receiverPhone: "13800000009", content: "设备一套", ...补 });
beforeEach(async () => {
  await resetDb(); 刷(); mocks.user = null;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  别的销售 = await 造人("s2", "测试销售乙", "SALES", "sales");
  主管 = await 造人("m1", "测试主管", "SALES", "manager");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  生产 = await 造人("p1", "测试生产甲", "SALES", "admin");
  发运 = await 造人("y1", "测试发运甲", "SALES", "sales");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  await setSetting(指定人键, { 生产: [生产.id], 发运: [发运.id] });
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造项目甲", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 10000, currency: "CNY", contractAmount: 10000, contractCurrency: "CNY" } })).id;
  刷(); 忘掉企业版范围(); mocks.user = { ...管 };
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.restoreAllMocks(); vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

const 过 = (ms: number) => new Date(T0.getTime() + ms);
const 项改 = (data: Record<string, unknown>) => 看全部(() => prisma.project.update({ where: { id: 项目id }, data }));
const 项 = () => 看全部(() => prisma.project.findUniqueOrThrow({ where: { id: 项目id } }));
const 单们 = () => 看全部(() => prisma.entShipment.findMany({ orderBy: { seq: "asc" } }));
const 末单 = async () => (await 单们()).at(-1) ?? null;
const 清场 = () => 看全部(async () => {
  await prisma.entShipment.deleteMany(); await prisma.entNotice.deleteMany(); await prisma.auditLog.deleteMany(); await prisma.entProjectFinance.deleteMany();
});

// ---------------------------------------------------------------- 期望表（照定稿二-9 和第三轮审查另写一份，不从实现里取）
const 原状态们 = ["没提待备货", "待备货", "没提已备好", "已备好", "待放行", "不同意", "已放行", "已安排", "已发货", "已签收", "已取消"] as const;
type 态 = (typeof 原状态们)[number];
type 动 = "需要发货" | "存货" | "再提" | "改货" | "改地址" | "备好" | "撤备好" | "送财务" | "放行" | "不同意" | "撤回放行" | "取消" | "安排" | "填自提时间" | "发货" | "撤发货" | "签收" | "撤签收" | "请代办" | "退回标记";
/** 到 = 办完最新那张单的状态（null = 原样）；退 = 项目退回生产备货、物流和单号清掉；备 = 项目上「已备货」还在不在（null = 原样）；收 = 谁收到通知 */
type 望 = { 到?: string; 退?: true; 备?: false; 收?: string[] };
const 同 = (从: readonly 态[], w: 望 | ((s: 态) => 望)): Partial<Record<态, 望>> => Object.fromEntries(从.map((s) => [s, typeof w === "function" ? w(s) : w]));
const 财 = ["财务", "管理员"];
const 期望: Record<动, Partial<Record<态, 望>>> = {
  需要发货: { 没提待备货: { 到: "待备货", 收: ["生产"] }, 没提已备好: { 到: "待放行", 收: 财 }, 已备好: { 到: "待放行", 收: 财 }, 已发货: { 到: "待备货", 备: false, 收: ["生产"] }, 已签收: { 到: "待备货", 备: false, 收: ["生产"] }, 已取消: { 到: "待放行", 收: 财 } },
  再提: 同(["已备好", "不同意"], { 到: "待放行", 收: 财 }),
  改货: { 待备货: { 收: ["生产"] }, ...同(["已备好", "待放行", "不同意"], { 到: "待备货", 备: false, 收: ["生产"] }) },
  改地址: { ...同(["待备货", "已备好", "待放行", "不同意"], {}), ...同(["已放行", "已安排"], { 收: ["发运"] }) },
  备好: { 没提待备货: { 到: "已备好", 收: ["负责人"] }, 待备货: { 到: "待放行", 收: ["负责人", ...财] } },
  // 生产当场撤销备好（T-1194）
  撤备好: 同(["没提已备好", "已备好", "待放行"], { 到: "待备货", 备: false, 收: ["负责人"] }),
  送财务: { 已备好: { 到: "待放行" } },
  放行: { 待放行: { 到: "已放行", 收: ["负责人", "生产", "发运"] } },
  不同意: { 待放行: { 到: "不同意", 收: ["负责人"] } },
  撤回放行: { 待放行: { 到: "已备好" }, ...同(["已放行", "已安排"], { 到: "已备好", 退: true, 收: ["生产", "发运"] }) },
  取消: {
    ...同(["没提待备货", "待备货", "没提已备好", "已备好"], { 到: "已取消", 收: ["生产", "发运"] }),
    ...同(["待放行", "不同意"], { 到: "已取消", 收: ["生产"] }),
    ...同(["已放行", "已安排"], { 到: "已取消", 退: true, 收: ["生产", "发运"] }),
  },
  安排: 同(["已放行", "已安排"], { 到: "已安排", 收: ["生产", "负责人"] }),
  填自提时间: 同(["已放行", "已安排"], { 到: "已安排", 收: ["生产", "发运"] }),
  发货: 同(["已放行", "已安排"], { 到: "已发货", 收: ["负责人"] }),
  // 签收前撤回已发货（T-1386）
  撤发货: { 已发货: { 到: "已安排", 收: ["负责人"] } },
  签收: { 已发货: { 到: "已签收" } },
  撤签收: { 已签收: { 到: "已发货" } },
  // 现场存的货和单上一样、只换地址：不打扰生产（shipment-db.ts:187-188）
  存货: { 没提待备货: { 到: "待备货" }, 没提已备好: { 到: "已备好" } },
  请代办: 同(["没提待备货", "待备货", "待放行", "已放行", "已安排"], { 收: ["管理员"] }),
  退回标记: {
    ...同(["没提待备货", "待备货"], { 退: true, 备: false, 收: ["负责人"] }),
    // 现场记着「备着的货」：货确实备好了，只退节点、清物流，「已备货」留着（退回开通前已发货）
    ...同(["没提已备好", "已备好", "待放行", "不同意", "已取消"], { 退: true, 收: ["负责人"] }),
    ...同(["已放行", "已安排", "已发货", "已签收"], { 收: ["负责人"] }),
  },
};
const 动作们 = Object.keys(期望) as 动[];
/** 没有在走的单时「存货」另建一张新单（shipment-db.ts:178-184），不查实现里的表，所以不进上面的期望表 */
/** 摆出来的取消单货备过、内容没变：新单直接「已备好」，不清备货、不打扰生产（shipment-gate.ts 还要备货） */
const 取消后存货: 望 = { 到: "已备好" };

/** 摆出「最新一张单在这个状态」的现场 */
async function 摆(s: 态, a: 动) {
  await 清场();
  const 状态 = s.replace("没提", "");
  const 备过 = !["待备货"].includes(状态);
  const 过审 = ["不同意", "已放行", "已安排", "已发货", "已签收", "已取消"].includes(状态);
  const 走过 = ["已放行", "已安排", "已发货", "已签收"].includes(状态);
  const 标 = a === "退回标记";
  await 项改({
    node: 标 ? "安装实施" : 走过 ? "物流运输" : "生产备货", stockStatus: 备过 || 标 ? "已备货" : null,
    logisticsStatus: 标 || 状态 === "已签收" ? "已签收" : 走过 ? "运输中" : null, trackingNo: 走过 ? "T-9" : null,
  });
  if (标) await 看全部(() => prisma.entProjectFinance.create({ data: { projectId: 项目id, preShipped: true, preShippedAt: 过(-1000), preShippedById: 销售.id } }));
  const 单 = await 看全部(() => prisma.entShipment.create({ data: {
    projectId: 项目id, seq: 1, status: 状态, method: a === "填自提时间" ? "自提" : "叫车", content: "设备一套", address: "编造地址", receiverName: "收货甲", receiverPhone: "13800000009",
    expectedAt: new Date(`${北京日(T0)}T00:00:00+08:00`), createdById: 销售.id, createdAt: T0,
    ...(s.startsWith("没提") ? {} : { requestedById: 销售.id, requestedAt: T0 }),
    ...(备过 ? { readyById: 生产.id, readyAt: T0 } : {}),
    ...(状态 === "已发货" ? { shippedById: 发运.id, shippedAt: T0 } : {}),
    ...(过审 ? { verdict: 状态 === "不同意" ? "不同意" : "同意", verdictById: 财务.id, verdictAt: T0 } : {}),
  } }));
  // 备好过、还没发走的：真动作会另记一条「备着的货」，现场也要有
  if (备过 && !["已发货", "已签收"].includes(状态)) await 看全部(() => 记备着的货(prisma, 生产, 项目id, { 货: "设备一套", 单: 单.id }));
}

async function 办(a: 动, 现在 = 过(1000), 补: Record<string, unknown> = {}): Promise<{ ok: boolean; error?: string }> {
  const x = await 末单();
  const id = x?.id ?? "无", version = x ? 内容版本(x) : "";
  const 改表 = (p: Record<string, unknown>) => 表单({ method: x?.method ?? "叫车", ...p });
  const 到车 = { pickupAt: `${北京日(T0)}T09:00` };
  switch (a) {
    case "需要发货": return 以(销售, () => 货.需要发货(销售, 项目id, 改表(补), 现在));
    case "存货": return 以(销售, () => 货.只存货(销售, 项目id, { content: x?.content ?? "设备一套", address: "编造地址二", ...补 }, 现在));
    case "再提": return 以(销售, () => 货.再提发货(销售, id, 现在));
    case "改货": return 以(销售, () => 货.改发货申请(销售, id, 改表({ content: x?.content === "设备两套" ? "设备三套" : "设备两套" }), 现在));
    case "改地址": return 以(销售, () => 货.改发货申请(销售, id, 改表({ content: x?.content ?? "设备一套", address: "编造地址二" }), 现在));
    case "备好": return 以(生产, () => 货.货已备好(生产, id, version, 现在));
    case "撤备好": return 以(生产, () => 撤销备好(生产, id, version, 现在));
    case "送财务": {
      const { 改单 } = await import("@/packs/finance/lib/board/shipment-write");
      return 系统写(() => 看全部(() => prisma.$transaction((tx) => 改单(tx, { 动作: "送财务", id, me: 销售 }))));
    }
    case "放行": return 以(财务, () => 货.放行发货(财务, id, { version, confirmUnjudged: true, verdict: "同意" }, 现在));
    case "不同意": return 以(财务, () => 货.放行发货(财务, id, { version, verdict: "不同意", reason: "缓一缓" }, 现在));
    case "撤回放行": return 以(销售, () => 货.撤回发货(销售, id, "缓一缓", 现在));
    case "取消": return 以(销售, () => 货.取消发货(销售, id, "不发了", 现在));
    case "安排": return 以(发运, () => 货.安排发运(发运, id, { ...到车, trackingNo: "T-1", overwrite: true, 看过安排: x?.arrangedAt?.toISOString() ?? "" }, 现在));
    case "填自提时间": return 以(销售, () => 货.填自提时间(销售, id, 到车, 现在));
    case "发货": return 以(发运, () => 货.点已发货(发运, id, { trackingNo: "T-1" }, 现在));
    case "撤发货": return 以(发运, () => 撤销已发货(发运, id, 现在));
    case "签收": return 以(销售, () => 货.签收(销售, id, 现在));
    case "撤签收": return 以(销售, () => 撤销已签收(销售, id, "编造原因"));
    case "请代办": return 以(销售, () => 货.请代办(销售, id, 现在));
    case "退回标记": return 以(财务, () => 货.退回开通前已发货(财务, 项目id, "其实没发", 现在));
  }
}

const 看 = async () => {
  const p = await 项();
  return { 单: await 单们(), 项: { node: p.node, stockStatus: p.stockStatus, logisticsStatus: p.logisticsStatus, trackingNo: p.trackingNo }, 通知: await prisma.entNotice.count() };
};
const 收到的 = async () => {
  const 谁 = new Map([[销售.id, "负责人"], [生产.id, "生产"], [发运.id, "发运"], [财务.id, "财务"], [管.id, "管理员"]]);
  return [...new Set((await prisma.entNotice.findMany({ select: { userId: true } })).map((n) => 谁.get(n.userId) ?? "别人"))].sort();
};

describe("动作 × 原状态", () => {
  it("实现里的表和期望表格子一一对上", async () => {
    const { 发货表, 发货原状态们 } = await import("@/lib/biz-core/finance-states");
    expect([...发货原状态们]).toEqual([...原状态们]);
    expect(Object.fromEntries(Object.entries(发货表).map(([a, r]) => [a, Object.keys(r).sort()]))).toEqual(Object.fromEntries(动作们.map((a) => [a, Object.keys(期望[a]).sort()])));
    expect(动作们.reduce((n, a) => n + Object.keys(期望[a]).length, 0)).toBe(64);
  });
  for (const a of 动作们) {
    it(`${a}：11 个原状态逐格`, async () => {
      await 开(true);
      const 错: string[] = [];
      for (const s of 原状态们) {
        await 摆(s, a);
        const 前 = await 看();
        const r = await 办(a);
        const 后 = await 看();
        const 望 = a === "存货" && s === "已取消" ? 取消后存货 : 期望[a][s];
        try {
          // 还没备好就撤 = 同一次撤销重发：算成、什么都不动
          if (a === "撤备好" && s.endsWith("待备货")) {
            expect(r).toEqual({ ok: true });
            expect(后).toEqual(前);
            continue;
          }
          // 已安排、没有发货时刻 = 同一次撤回重发：算成、什么都不动
          if (a === "撤发货" && s === "已安排") {
            expect(r).toEqual({ ok: true });
            expect(后).toEqual(前);
            continue;
          }
          if (!望) {
            expect(r.ok, "该拒").toBe(false);
            expect(后).toEqual(前);
            continue;
          }
          expect(r, "该放").toMatchObject({ ok: true });
          const 原单 = 前.单[0];
          expect(后.单.at(-1)!.status).toBe(望.到 ?? 原单.status);
          // 另建新单的（已签收、已取消）旧单原样
          if (后.单.length > 1) expect(后.单[0]).toEqual(原单);
          const 项目 = { ...前.项 };
          if (望.退) Object.assign(项目, { node: "生产备货", logisticsStatus: null, trackingNo: null });
          if (望.备 === false) 项目.stockStatus = null;
          if (a === "备好") 项目.stockStatus = "已备货";
          if (a === "发货") Object.assign(项目, { logisticsStatus: "运输中", trackingNo: "T-1" });
          if (a === "签收") 项目.logisticsStatus = "已签收";
          expect(后.项).toEqual(项目);
          expect(await 收到的()).toEqual([...(望.收 ?? [])].sort());
        } catch (e) {
          错.push(`${s}：${(e as Error).message.split("\n")[0]}`);
        }
      }
      expect(错).toEqual([]);
    }, 60_000);
  }
});

const 老单开 = async () => {
  await 开(true);
  await 记启用时间(T0); 刷(); await 载入能力开关();
  await prisma.entProjectContract.create({ data: { projectId: 项目id, amount: 10000, currency: "CNY", createdAt: new Date(1_000_000_000_000) } as never });
};
const 标记 = (现在: Date) => 以(销售, () => 货.开通前已发货(销售, 项目id, undefined, 现在));
const 退了 = { node: "生产备货", logisticsStatus: null, trackingNo: null, stockStatus: "已备货" };

describe("第三轮审查两条和建议项", () => {
  for (const 收尾 of ["撤回放行", "取消"] as const) {
    it(`标记 → 新单放行 → 退标记 → ${收尾}：退回生产备货，物流和单号清掉，备货留着`, async () => {
      await 老单开();
      expect(await 标记(T0)).toEqual({ ok: true });
      expect((await 办("需要发货")).ok).toBe(true);
      expect((await 办("备好")).ok).toBe(true);
      expect((await 办("放行")).ok).toBe(true);
      expect((await 办("退回标记")).ok).toBe(true);
      expect((await 项()).node).toBe("安装实施");
      expect((await 办(收尾)).ok).toBe(true);
      expect(await 项()).toMatchObject(退了);
    });
  }
  it("放行那一刻节点已经被别人退回：按事务里读到的节点，不记「放行时已过」", async () => {
    await 开(true);
    await 摆("待放行", "放行");
    await 项改({ node: "安装实施" });
    写前.fn = () => 系统写(() => 项改({ node: "生产备货" }));
    expect((await 办("放行")).ok).toBe(true);
    expect(写前.fn).toBeNull();
    await 项改({ node: "物流运输" });
    expect((await 办("撤回放行")).ok).toBe(true);
    expect((await 项()).node).toBe("生产备货");
  });
  it("没到过财务就取消的单不算新单：仍认上一张签收的", async () => {
    await 开(true);
    await 摆("已签收", "需要发货");
    await 项改({ node: "生产备货" });
    expect((await 办("需要发货")).ok).toBe(true);
    expect((await 办("取消")).ok).toBe(true);
    expect(await 以(销售, () => 改节点(销售, 项目id, { phase: "订单", node: "物流运输" }))).toMatchObject({ ok: true });
  });
  it("第二次备好、第二次请代办都再发得出", async () => {
    await 开(true);
    await 摆("待备货", "备好");
    for (const [i, a] of (["备好", "请代办", "撤回放行", "改货", "备好", "请代办"] as const).entries()) expect((await 办(a, 过(2000 + i))).ok, a).toBe(true);
    expect((await prisma.entNotice.findMany({ where: { userId: 销售.id, title: { contains: "的货备好了" } } })).length).toBe(2);
    expect((await prisma.entNotice.findMany({ where: { userId: 管.id, title: { contains: "请您代办（现在：待放行）" } } })).length).toBe(2);
  });
  it("发过货以后「已备货」改不掉；还没发的照改", async () => {
    await 开(true);
    const 改 = () => 以(管, () => 改项目(管, 项目id, { stockStatus: null }));
    await 摆("已放行", "发货");
    expect(await 改()).toMatchObject({ ok: true });
    for (const s of ["已发货", "已签收"] as const) {
      await 摆(s, "签收");
      expect(await 改()).toMatchObject({ ok: false });
      expect((await 项()).stockStatus).toBe("已备货");
    }
  });
  it("给发运的返回：发货相关的必填叫得出名字", async () => {
    await 开(true);
    await setSetting("orgRules", { 节点推进: { 开: true, 必填: { 物流运输: ["已签收", "物流单号"] }, 生效时刻: new Date(1).toISOString(), 范围: "全部" } }); 刷(); await 载入能力开关();
    await 摆("已放行", "发货");
    expect(await 办("发货")).toMatchObject({ ok: true, 还差: ["物流状态（已签收）"] });
  });
  it("批量开通前已发货超过 500 个：多出的逐个回话", async () => {
    await 开(true);
    const r = await 以(销售, () => 货.批量开通前已发货(销售, Array.from({ length: 502 }, (_, i) => `无-${i}`), T0));
    expect(r).toHaveLength(502);
    expect(r.slice(500).map((x) => x.error)).toEqual([货.发货话.分批, 货.发货话.分批]);
  });
});

const 必填开 = async () => { await setSetting("orgRules", { 节点推进: { 开: true, 必填: { 生产备货: ["已备货"], 物流运输: ["已签收", "物流单号"] }, 生效时刻: new Date(1).toISOString(), 范围: "全部" } }); 刷(); await 载入能力开关(); };
const 推 = () => 以(销售, () => 改节点(销售, 项目id, { phase: "订单", node: "物流运输" }));
const 改备 = (stockStatus: string) => 以(销售, () => 改项目(销售, 项目id, { stockStatus }));
const 管改备 = (stockStatus: string) => 以(管, () => 改项目(管, 项目id, { stockStatus }));
/** 「已备货」空着时节点过不去；填回以后过得去 */
async function 补回并推走() {
  await 推();
  expect((await 项()).node).toBe("生产备货");
  expect(await 改备("已备货")).toMatchObject({ ok: true });
  await 推();
  expect(await 项()).toMatchObject({ node: "物流运输", stockStatus: "已备货" });
}

describe("第四轮审查：发过货的单", () => {
  it("签收后误提第二张又取消：「已备货」填得回；再提同样的货仍要重备", async () => {
    await 开(true); await 必填开();
    await 摆("已签收", "需要发货");
    await 项改({ node: "生产备货" });
    expect((await 办("需要发货")).ok).toBe(true);
    expect((await 办("取消", 过(2000))).ok).toBe(true);
    await 补回并推走();
    expect((await 办("需要发货", 过(3000))).ok).toBe(true);
    expect((await 末单())!.status).toBe("待备货");
    expect((await 项()).stockStatus).toBeNull();
  });
  it("开通前已发货之后误提又取消：填回以后再提同样的货也要重备", async () => {
    await 老单开();
    expect(await 标记(T0)).toEqual({ ok: true });
    expect((await 办("需要发货")).ok).toBe(true);
    expect((await 办("取消", 过(2000))).ok).toBe(true);
    expect(await 改备("已备货")).toMatchObject({ ok: true });
    expect((await 办("需要发货", 过(3000))).ok).toBe(true);
    expect((await 末单())!.status).toBe("待备货");
  });
  it("放行前负责人手动改掉备货状态再发货：发出去以后填得回", async () => {
    await 开(true); await 必填开();
    await 摆("待放行", "放行");
    expect(await 管改备("生产中")).toMatchObject({ ok: true });
    expect(await 改备("已备货"), "还没发货，填不回").toMatchObject({ ok: false });
    for (const [i, a] of (["放行", "发货", "签收"] as const).entries()) expect((await 办(a, 过(1000 * (i + 1)))).ok, a).toBe(true);
    await 补回并推走();
  });
  it("第二张待备货标了「生产中」又取消：负责人只能补成「已备货」（T-1756）", async () => {
    await 开(true); await 必填开();
    await 摆("已签收", "需要发货");
    await 项改({ node: "生产备货" });
    expect((await 办("需要发货")).ok).toBe(true);
    expect(await 管改备("生产中")).toMatchObject({ ok: true });
    expect((await 办("取消", 过(2000))).ok).toBe(true);
    expect((await 项()).stockStatus).toBe("生产中");
    const 拒 = await 改备("未生产");
    expect(拒).toMatchObject({ ok: false });
    expect(!拒.ok && 拒.error, "待办里没有这一单，不指过去").not.toContain("发货待办");
    await 补回并推走();
  });
  for (const 收尾 of ["撤回放行", "取消"] as const) {
    it(`标记 → 第二张签收 → 第三张放行 → 退标记 → ${收尾}第三张：项目不退、物流和单号留着`, async () => {
      await 老单开();
      expect(await 标记(T0)).toEqual({ ok: true });
      for (const [i, a] of (["需要发货", "备好", "放行", "发货", "签收", "需要发货", "备好", "放行", "退回标记"] as const).entries()) expect((await 办(a, 过(1000 * (i + 1)))).ok, a).toBe(true);
      const 货位 = async () => { const p = await 项(); return { node: p.node, logisticsStatus: p.logisticsStatus, trackingNo: p.trackingNo }; };
      const 前 = await 货位();
      expect(前).toMatchObject({ logisticsStatus: "已签收", trackingNo: "T-1" });
      expect(前.node).not.toBe("生产备货");
      expect((await 办(收尾, 过(20_000))).ok).toBe(true);
      expect(await 货位()).toEqual(前);
    });
  }
});

describe("随机走步", () => {
  const 步们: (动 | "标记" | "手推" | "手改物流")[] = ["需要发货", "需要发货", "再提", "改货", "改地址", "备好", "备好", "放行", "放行", "不同意", "撤回放行", "撤回放行", "取消", "安排", "填自提时间", "发货", "签收", "签收", "撤签收", "撤签收", "请代办", "退回标记", "退回标记", "标记", "标记", "手推", "手改物流"];
  for (const 种 of [7, 19, 101, 4099]) {
    it(`种子 ${种}：走 200 步，没有放行依据的项目过不了备货、发出去的单不退回`, async () => {
      await 老单开();
      let n = 种;
      const 抽 = (m: number) => { n = (n * 48271) % 2147483647; return n % m; };
      const 发过 = new Set<string>(), 路: string[] = [];
      for (let i = 0; i < 200; i++) {
        const a = 步们[抽(步们.length)], 现在 = 过(10_000 + i * 1000);
        const r = a === "标记" ? await 标记(现在)
          : a === "手推" ? await 以(销售, () => 改节点(销售, 项目id, { phase: "订单", node: "物流运输" }))
          : a === "手改物流" ? await 以(销售, () => 改项目(销售, 项目id, { logisticsStatus: "运输中", trackingNo: "手填" }))
          : await 办(a, 现在, { content: 抽(2) ? "设备一套" : "设备两套" });
        if (r.ok) 路.push(a);
        const 全 = await 单们(), p = await 项();
        const 标 = (await 看全部(() => prisma.entProjectFinance.findUnique({ where: { projectId: 项目id } })))?.preShipped;
        const 在哪 = `第 ${i} 步，走过：${路.slice(-12).join(" → ")}`;
        for (const x of 全) {
          if (发过.has(x.id)) expect(["已发货", "已签收"], 在哪).toContain(x.status);
          if (x.status === "已发货") 发过.add(x.id);
        }
        if (!标 && !全.some((x) => ["已放行", "已安排", "已发货", "已签收"].includes(x.status))) {
          expect({ node: p.node, logisticsStatus: p.logisticsStatus, trackingNo: p.trackingNo }, 在哪).toEqual({ node: "生产备货", logisticsStatus: null, trackingNo: null });
        }
      }
      expect(路.length).toBeGreaterThan(30);
    }, 60_000);
  }
});

describe("静态：改发货单只有一个口", () => {
  const 全部 = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? (p.endsWith("generated") ? [] : 全部(p)) : /\.tsx?$/.test(p) ? [p] : []; });
  const 找 = (re: RegExp) => 全部("src").flatMap((p) => [...readFileSync(p, "utf8").matchAll(re)].map(() => p.split("\\").join("/")));
  it("改（含嵌套写、生 SQL）只在 shipment-write.ts 一处；新建只在三处（第三处是停付费恢复后给漏建的补单，T-1870，只由脚本调）", () => {
    expect([...new Set(找(/entShipment\s*\.\s*(update|updateMany|updateManyAndReturn|upsert)\b|entShipments\s*:\s*\{\s*(update|updateMany|upsert)\b|UPDATE\s+["`]?EntShipment\b/g))]).toEqual(["src/packs/finance/lib/board/shipment-write.ts"]);
    expect([...new Set(找(/entShipment\s*\.\s*(create|createMany|createManyAndReturn)\b/g))].sort()).toEqual(["src/packs/finance/lib/board/resume-shipment.ts", "src/packs/finance/lib/board/shipment-db.ts", "src/packs/finance/lib/board/shipment-enter.ts"]);
  });
});
