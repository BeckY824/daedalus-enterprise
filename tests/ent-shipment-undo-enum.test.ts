/**
 * T-1879 撤签收 / 撤发货的固定枚举：长度 3 以内，按库里状态去重逐层走（走过的状态不再展开）。
 * 起点两个（单批已放行；两批：批一已发货、批二已放行）。数据都是编的
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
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
import { 看全部, 系统写 } from "@/lib/team-scope";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import * as 货 from "@/packs/finance/lib/board/shipment-db";
import { 撤销已签收, 撤签话 } from "@/packs/finance/lib/board/shipment-unsign";
import { 撤销已发货 } from "@/packs/finance/lib/board/shipment-unship";
import { 客户退回 } from "@/packs/finance/lib/board/shipment-return";
import { 内容版本 } from "@/packs/finance/lib/board/content-version";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人, 生产: 人, 发运: 人, 项目id: string;
const T0 = new Date(1_700_020_000_000);
const 天 = 86_400_000;

const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = async <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; try { return await 以谁的身份(u.id, fn); } finally { mocks.user = { ...管 }; } };
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); };
const 单 = (id: string) => 看全部(() => prisma.entShipment.findUniqueOrThrow({ where: { id } }));

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  await resetDb(); 刷(); mocks.user = null;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  生产 = await 造人("p1", "测试生产甲", "SALES", "admin");
  发运 = await 造人("y1", "测试发运甲", "SALES", "sales");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  await setSetting(指定人键, { 生产: [生产.id], 发运: [发运.id] });
  const 客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造项目甲", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 10000, currency: "CNY", contractAmount: 10000, contractCurrency: "CNY" } })).id;
  忘掉企业版范围(); mocks.user = { ...管 };
  for (const k of ["finance-mgmt", "invoice-by-amount", "finance-proof", "multi-contract", "finance-board"] as const) await 写能力开关(k, true);
  刷(); await 载入能力开关();
  await prisma.entPaymentStage.create({ data: { projectId: 项目id, sort: 1, name: "尾款", amount: 100, currency: "CNY", triggerEvent: "签收", days: 10, dayKind: "自然日", source: "手填" } });
});
afterEach(() => { vi.useRealTimers(); 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

const 到放行 = async () => {
  const 表单 = { expectedDay: 北京日(T0), method: "叫车", address: "编造地址", receiverName: "收货甲", receiverPhone: "13800000009", content: "设备一套" };
  const r = await 以(销售, () => 货.需要发货(销售, 项目id, 表单, T0));
  if (!r.ok) throw new Error(r.error);
  const 版 = async () => 内容版本(await 单(r.id));
  const v1 = await 版();
  expect((await 以(生产, () => 货.货已备好(生产, r.id, v1, T0))).ok).toBe(true);
  const v2 = await 版();
  expect((await 以(财务, () => 货.放行发货(财务, r.id, { version: v2, confirmUnjudged: true, verdict: "同意" }, T0))).ok).toBe(true);
  return r.id;
};
const 发货 = (id: string, 现在: Date, 单号: string) => 以(发运, () => 货.点已发货(发运, id, { trackingNo: 单号 }, 现在));
/** 枚举里每批一个单号；两批同号的那条见最后一个用例 */
const 号们 = ["编造单号一", "编造单号二"];

// ---------- 库快照：临时表 + 触发器记改过的表，只还原改过的 ----------
const 跑 = (sql: string) => prisma.$executeRawUnsafe(sql);
/** 裸查询默认走只读通道（另一条连接，看不见临时表）：包进事务才在主连接上 */
const 查 = <T = Record<string, unknown>>(sql: string) => prisma.$transaction((tx) => tx.$queryRawUnsafe<T[]>(sql));
type 快照 = { n: number; 表: Set<string> };
let 号 = 0;
const 脏 = async () => (await 查<{ t: string }>("SELECT DISTINCT t FROM temp.dirty")).map((x) => x.t);
async function 开始记() {
  await 跑("PRAGMA foreign_keys=OFF");
  await 跑("CREATE TEMP TABLE dirty(t TEXT)");
  // 全文索引的虚表和它的影子表不能挂触发器，也不在要比的东西里
  const 全部 = await 查<{ name: string; sql: string | null }>("SELECT name, sql FROM main.sqlite_master WHERE type='table'");
  const 虚 = 全部.filter((x) => x.sql?.startsWith("CREATE VIRTUAL")).map((x) => x.name);
  const 表 = 全部.map((x) => x.name).filter((n) => !n.startsWith("sqlite_") && !n.startsWith("_") && !虚.some((v) => n === v || n.startsWith(`${v}_`)));
  for (const t of 表) {
    await 跑(`CREATE TEMP TABLE "base__${t}" AS SELECT * FROM main."${t}"`);
    for (const op of ["INSERT", "UPDATE", "DELETE"]) await 跑(`CREATE TEMP TRIGGER "tr_${op}_${t}" AFTER ${op} ON main."${t}" BEGIN INSERT INTO dirty VALUES ('${t}'); END`);
  }
  return 表;
}
async function 收(表: string[]) {
  for (const t of 表) {
    for (const op of ["INSERT", "UPDATE", "DELETE"]) await 跑(`DROP TRIGGER temp."tr_${op}_${t}"`);
    await 跑(`DROP TABLE temp."base__${t}"`);
  }
  for (const x of await 查<{ name: string }>("SELECT name FROM temp.sqlite_master WHERE type='table'")) await 跑(`DROP TABLE temp."${x.name}"`);
  await 跑("PRAGMA foreign_keys=ON");
}
const 源 = (s: 快照, t: string) => (s.表.has(t) ? `temp."s${s.n}__${t}"` : `temp."base__${t}"`);
/** 当前库 = from 之上又改过记在 dirty 里的表 */
async function 存(from: 快照): Promise<快照> {
  const s = { n: ++号, 表: new Set([...from.表, ...(await 脏())]) };
  for (const t of s.表) await 跑(`CREATE TEMP TABLE "s${s.n}__${t}" AS SELECT * FROM main."${t}"`);
  return s;
}
/** 当前库是 cur 加 dirty，还原成 to */
async function 还原(cur: 快照, to: 快照) {
  const 动 = new Set([...(await 脏()), ...cur.表, ...to.表]);
  for (const t of 动) { await 跑(`DELETE FROM main."${t}"`); await 跑(`INSERT INTO main."${t}" SELECT * FROM ${源(to, t)}`); }
  await 跑("DELETE FROM temp.dirty");
  刷();
  await 载入能力开关();
}
const 变了的表 = async (s: 快照) => {
  const 出: string[] = [];
  for (const t of await 脏()) {
    const [r] = await 查<{ n: bigint }>(`SELECT (SELECT COUNT(*) FROM (SELECT * FROM main."${t}" EXCEPT SELECT * FROM ${源(s, t)})) + (SELECT COUNT(*) FROM (SELECT * FROM ${源(s, t)} EXCEPT SELECT * FROM main."${t}")) + ABS((SELECT COUNT(*) FROM main."${t}") - (SELECT COUNT(*) FROM ${源(s, t)})) AS n`);
    if (Number(r.n)) 出.push(t);
  }
  return 出;
};

// ---------- 读状态 ----------
type 行 = Record<string, unknown>;
const 平 = (v: unknown) => (typeof v === "bigint" ? Number(v) : v instanceof Date ? v.getTime() : v);
const 读表 = async (t: string, 条件 = "") => (await 查<行>(`SELECT * FROM main."${t}" ${条件} ORDER BY rowid`)).map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, 平(v)])));
const 四处 = ["EntShipment", "Project", "EntPaymentStage", "EntNotice"] as const;
const 取四处 = async () => Object.fromEntries(await Promise.all(四处.map(async (t) => [t, await 读表(t)] as const))) as Record<(typeof 四处)[number], 行[]>;
/** 去重键：单号换成批次名，时刻换成先后次序 */
async function 状态键(批: string[]) {
  const 值 = await 取四处();
  const 痕 = await 读表("AuditLog", "WHERE action LIKE 'shipment-%'");
  const 节 = await 读表("ProjectNodeLog");
  const 去 = (rs: 行[]) => rs.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !["createdAt", "updatedAt", "at"].includes(k) && !(k === "id" && !批.includes(r.id as string)))));
  let s = JSON.stringify([...四处.map((t) => 去(值[t])), 去(痕), 去(节)]);
  批.forEach((id, i) => { s = s.split(id).join(`批${i + 1}`); });
  const 时 = [...new Set(s.match(/1[67]\d{11}/g) ?? [])].sort();
  return s.replace(/1[67]\d{11}/g, (x) => `时${时.indexOf(x)}`);
}

// ---------- 动作 ----------
const 名 = ["发货", "签收", "撤签收", "撤发货", "客户退回", "取消第二批"] as const;
type 动作 = { 名: (typeof 名)[number]; 批: number };
const 话 = (a: 动作) => (a.名 === "取消第二批" ? a.名 : `${a.名}批${a.批 + 1}`);
async function 做(a: 动作, id: string, 现在: Date): Promise<{ ok: boolean; error?: string }> {
  vi.setSystemTime(现在);
  switch (a.名) {
    case "发货": return 发货(id, 现在, 号们[a.批]);
    case "签收": return 以(销售, () => 货.签收(销售, id, 现在));
    case "撤签收": return 以(销售, () => 撤销已签收(销售, id, "编造原因"));
    case "撤发货": return 以(发运, () => 撤销已发货(发运, id, 现在));
    case "客户退回": return 以(销售, () => 客户退回(销售, id, "编造原因", 现在));
    case "取消第二批": return 以(销售, () => 货.取消发货(销售, id, "编造原因", 现在));
  }
}
const 做同号 = (id: string, 第几天: number) => { const 现在 = new Date(T0.getTime() + 第几天 * 天); vi.setSystemTime(现在); return 发货(id, 现在, 号们[0]); };
/** 改得动库的前提：点之前这一批的状态 */
const 许: Record<动作["名"], (x: 行) => boolean> = {
  发货: (x) => x.status === "已放行" || x.status === "已安排",
  签收: (x) => x.status === "已发货" && !x.returnedAt,
  撤签收: (x) => x.status === "已签收" && !x.returnedAt,
  撤发货: (x) => x.status === "已发货" && !x.returnedAt,
  客户退回: (x) => (x.status === "已发货" || x.status === "已签收") && !x.returnedAt,
  取消第二批: (x) => x.status === "已放行" || x.status === "已安排",
};

/** 撤回后允许和被撤那步之前不一样的列，每列一条理由；给了条件的只放过那一种变法 */
type 放 = { 理由: string; 只限?: (前: unknown, 后: unknown) => boolean };
const 放过: Record<(typeof 四处)[number], Record<string, 放>> = {
  EntShipment: {
    updatedAt: { 理由: "改过单子就会走" },
    status: { 理由: "撤发货固定回到已安排，已放行直接点发货的也是", 只限: (前, 后) => 前 === "已放行" && 后 === "已安排" },
    trackingNo: { 理由: "发运填过的单号留在单上，重发时带出", 只限: (前, 后) => 前 === null && 号们.includes(后 as string) },
  },
  Project: { updatedAt: { 理由: "改过项目就会走" } },
  EntPaymentStage: { updatedAt: { 理由: "应收日重算会写一遍" } },
  EntNotice: {},
};
/** 撤发货后允许多出的通知：发出去那条（要已经标已读）和「发货撤回了」 */
const 可多 = (r: 行, 撤名: string) => 撤名 === "撤发货" && (String(r.dedupeKey).startsWith("ship-unshipped:") || (String(r.dedupeKey).startsWith("ship-shipped:") && !!r.readAt));
function 差(前: Record<string, 行[]>, 后: Record<string, 行[]>, 撤名: string) {
  const 出: string[] = [];
  for (const t of 四处) {
    const 后表 = new Map(后[t].map((r) => [r.id, r]));
    for (const r of 前[t]) {
      const b = 后表.get(r.id);
      if (!b) { 出.push(`${t} 少了一行`); continue; }
      for (const k of Object.keys(r)) {
        const 放 = 放过[t][k];
        if (r[k] !== b[k] && !(放 && (放.只限?.(r[k], b[k]) ?? true))) 出.push(`${t}.${k}：${r[k]} -> ${b[k]}`);
      }
    }
    const 有 = new Set(前[t].map((r) => r.id));
    for (const r of 后[t]) if (!有.has(r.id) && !(t === "EntNotice" && 可多(r, 撤名))) 出.push(`${t} 多了一行 ${r.title ?? ""}`);
  }
  return 出;
}

describe("撤签收 / 撤发货固定枚举", () => {
  it("长度 3 以内：拒的库不变，撤回和被撤那步之前一样", async () => {
    const 开跑 = performance.now();
    const 计 = { 总: 0, 放行: 0, 拒: 0, 去重: 0, 对撤: 0, 撤被拒: 0 };
    const 错 = new Map<string, string>();
    const 记错 = (k: string, 路: string) => { if (!错.has(k)) 错.set(k, 路); };
    const 起点: [string, () => Promise<string[]>][] = [
      ["单批已放行", async () => [await 到放行()]],
      ["两批：批一已发货、批二已放行", async () => {
        const 一 = await 到放行();
        expect((await 发货(一, T0, 号们[0])).ok).toBe(true);
        return [一, await 到放行()];
      }],
    ];
    const 底 = await 开始记();
    const 空: 快照 = { n: 0, 表: new Set() };
    try {
      for (const [起名, 造] of 起点) {
        await 还原(await 存(空), 空);
        const 批 = await 造();
        const 根 = await 存(空);
        await 跑("DELETE FROM temp.dirty");
        const 动作们: 动作[] = 批.flatMap((_, 批号) => 名.filter((n) => n !== "取消第二批").map((n) => ({ 名: n, 批: 批号 })));
        if (批.length > 1) 动作们.push({ 名: "取消第二批", 批: 1 });
        const 见过 = new Set([await 状态键(批)]);
        let 层: { s: 快照; 路: string[] }[] = [{ s: 根, 路: [] }];
        let 在 = 根;
        for (let 深 = 1; 深 <= 3; 深++) {
          const 下层: typeof 层 = [];
          for (const 节 of 层) {
            for (const a of 动作们) {
              await 还原(在, 节.s); 在 = 节.s;
              const 现在 = new Date(T0.getTime() + 深 * 天);
              const 路 = [起名, ...节.路, 话(a)].join(" → ");
              const 前 = await 取四处();
              const 单前 = 前.EntShipment.find((x) => x.id === 批[a.批])!;
              const r = await 做(a, 批[a.批], 现在);
              计.总++;
              if (!r.ok) {
                计.拒++;
                const 变 = await 变了的表(节.s);
                if (变.length) 记错(`${a.名} 被拒但库变了：${变.join()}`, 路);
                continue;
              }
              计.放行++;
              const 变 = await 变了的表(节.s);
              if (变.length && !许[a.名](单前)) 记错(`${a.名} 在 ${单前.status} 上不该改库`, 路);
              const 键 = await 状态键(批);
              const 新 = !见过.has(键);
              if (新) 见过.add(键); else 计.去重++;
              const s = 新 && 深 < 3 ? await 存(节.s) : null;
              if (s) 下层.push({ s, 路: [...节.路, 话(a)] });
              // 发货、签收成功就紧接着撤一次，和点之前整行比
              if (变.length && (a.名 === "发货" || a.名 === "签收")) {
                const 撤名 = a.名 === "发货" ? "撤发货" : "撤签收";
                const u = await 做({ 名: 撤名, 批: a.批 }, 批[a.批], new Date(现在.getTime() + 1000));
                if (!u.ok) 计.撤被拒++;
                else { 计.对撤++; for (const d of 差(前, await 取四处(), 撤名)) 记错(`${撤名} ${d}`, `${路} → ${撤名}`); }
              }
            }
          }
          层 = 下层;
        }
        await 还原(在, 空);
      }
    } finally {
      await 还原(空, 空);
      await 收(底);
    }
    const 秒 = (performance.now() - 开跑) / 1000;
    console.log(`枚举：总 ${计.总} 条，放行 ${计.放行}，拒 ${计.拒}，去重 ${计.去重}；撤回对比 ${计.对撤}，撤被拒 ${计.撤被拒}；${秒.toFixed(1)} 秒`);
    expect([...错].map(([k, v]) => `${k} ｜ ${v}`)).toEqual([]);
    expect(计.对撤).toBeGreaterThan(0);
  }, 90_000);

  // T-1886：往回找「谁写的」曾跳过还在路上的那批，认成已撤掉的那次发货，一路退到空
  it("两批同一个单号：批二在路上，批一撤了重发再撤，项目还该是运输中", async () => {
    const 一 = await 到放行();
    expect((await 发货(一, T0, 号们[0])).ok).toBe(true);
    const 二 = await 到放行();
    expect((await 做同号(二, 1)).ok).toBe(true);
    expect((await 以(发运, () => 撤销已发货(发运, 一, new Date(T0.getTime() + 2 * 天)))).ok).toBe(true);
    expect((await 做同号(一, 3)).ok).toBe(true);
    expect((await 以(发运, () => 撤销已发货(发运, 一, new Date(T0.getTime() + 4 * 天)))).ok).toBe(true);
    const p = await 看全部(() => prisma.project.findUniqueOrThrow({ where: { id: 项目id }, select: { logisticsStatus: true, trackingNo: true } }));
    expect(p).toEqual({ logisticsStatus: "运输中", trackingNo: 号们[0] });
  });

  it("两批不同单号：批一撤了重发还在路上，批二发了再撤，项目回到批一的号", async () => {
    const 一 = await 到放行();
    expect((await 发货(一, T0, 号们[0])).ok).toBe(true);
    expect((await 以(发运, () => 撤销已发货(发运, 一, new Date(T0.getTime() + 天)))).ok).toBe(true);
    expect((await 发货(一, new Date(T0.getTime() + 2 * 天), 号们[0])).ok).toBe(true);
    const 二 = await 到放行();
    expect((await 发货(二, new Date(T0.getTime() + 3 * 天), 号们[1])).ok).toBe(true);
    expect((await 以(发运, () => 撤销已发货(发运, 二, new Date(T0.getTime() + 4 * 天)))).ok).toBe(true);
    const p = await 看全部(() => prisma.project.findUniqueOrThrow({ where: { id: 项目id }, select: { logisticsStatus: true, trackingNo: true } }));
    expect(p).toEqual({ logisticsStatus: "运输中", trackingNo: 号们[0] });
  });
});
