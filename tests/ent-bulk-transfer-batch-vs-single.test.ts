import { afterAll, beforeAll, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath() {}, revalidateTag() {} }));
const 当前 = vi.hoisted(() => ({ 我: { id: "bv-boss", name: "总管理", role: "ADMIN" } as { id: string; name: string; role: string } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 当前.我, getCurrentUser: async () => 当前.我 }));
const 记 = vi.hoisted(() => ({ 开: false, 句: [] as string[], 们: new Set<{ $queryRawUnsafe: (sql: string) => Promise<unknown> }>() }));
vi.mock("@/generated/prisma", async (原) => {
  const m = await 原<typeof import("@/generated/prisma")>();
  class 记数Client extends m.PrismaClient {
    async $disconnect() {
      记.们.delete(this as never);
      return super.$disconnect();
    }
    constructor(o: ConstructorParameters<typeof m.PrismaClient>[0] = {}) {
      super({ ...o, log: [{ emit: "event", level: "query" }, ...((o?.log as never[]) ?? [])] } as never);
      (this as unknown as { $on: (e: string, f: (x: { query: string }) => void) => void }).$on("query", (e) => { if (记.开) 记.句.push(e.query); });
      记.们.add(this as never);
    }
  }
  return { ...m, PrismaClient: 记数Client };
});
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { resetDb } from "./reset";
import { 都等齐 } from "./query-log";
import { 带走并记下在事务里, 转项目 } from "@/lib/enterprise/carry-over-db";
import { 权限组织 } from "@/lib/enterprise/org";
import { 看全部 } from "@/lib/team-scope";
import { 将回收提醒头 } from "@/lib/project-core/timeout";
import { 分片 } from "@/lib/sql-chunk";

/*
  批量转让整批化的「两条路当场互比」（1214A xfer）：同一批造数，一次逐位调 带走并记下在事务里（每次只传 1 位 = 原来逐位的写法），
  一次整批调（带走一批），转完整库（逐表，只把随机 id 和时刻归一；操作日志两张表也比）和返回值必须一字不差。
  tests/ent-bulk-transfer-batch-equiv.test.ts 是和改前存下的固定基线比，这份是防「改一边忘另一边」：带走一位 / 带走一批 / 离职带走一批客户 改一处要改三处。
  造数固定种子、时刻只取相对「现在」的偏移（不写日历日期、不依赖今天是周几）。覆盖：订单项目（分到人补底价提醒）、三态归零（开 / 关各一份）、
  公海项目（历史负责人、冷却、线索公海）、有结局 / 已删的项目、同名项目、旧节点名、将回收提醒（项目名与提醒标题只差英文大小写）、混市场转客户、别线项目、
  跨 400 位分段（430 位）、挂靠申请、卡点认领行，转完再调一次 转项目（离职那条用的）。
*/
beforeAll(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); });
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

const N = 430;
const T0 = 1_800_000_000_000; // 固定时刻，只当造数的基准，不参与判断
const 前 = (d: number) => new Date(T0 - d * 86400000);
function 随机数(种子: number) {
  let s = 种子;
  return () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

async function 造数(种子: number, 三态开: boolean, 怪名: boolean) {
  await resetDb();
  const r = 随机数(种子), 挑 = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)], 概率 = (x: number) => r() < x;
  const U = [["bv-boss", "director", null], ["bv-nw", "sales", "内贸"], ["bv-s1", "sales", "内贸"], ["bv-s3", "sales", "内贸"], ["bv-s4", "sales", "内贸"], ["bv-f1", "sales", "外贸"], ["bv-mk", "marketing_mgr", "内贸"], ["bv-off", "sales", "内贸"], ["bv-ph", null, null]] as const;
  await prisma.user.createMany({ data: U.map(([id]) => ({ id, name: "名" + id, email: id === "bv-ph" ? "no-owner@placeholder.local" : id + "@local", password: "x", role: id === "bv-boss" ? "ADMIN" : "SALES", active: id !== "bv-off" })) });
  await prisma.entMember.createMany({ data: U.filter((u) => u[1]).map(([userId, bizRole, line]) => ({ userId, bizRole: bizRole!, line })) });
  await prisma.setting.createMany({ data: [{ key: "business", value: JSON.stringify({ projectMode: true }) }, { key: "orgRules", value: JSON.stringify({ 三态: { 开: 三态开 } }) }] });
  const C: Prisma.CustomerCreateManyInput[] = [], P: Prisma.ProjectCreateManyInput[] = [], T: Prisma.TaskCreateManyInput[] = [], F: Prisma.FollowPlanCreateManyInput[] = [];
  const B: Prisma.EntBlockerCreateManyInput[] = [], K: Prisma.EntBlockerClaimCreateManyInput[] = [], L: Prisma.CustomerOwnerLogCreateManyInput[] = [], PL: Prisma.ProjectNodeLogCreateManyInput[] = [], H: Prisma.EntDupeHitCreateManyInput[] = [];
  const 节点 = ["潜客培育", "线索验证", "痛点挖掘", "明确需求", "方案敲定", "共识方案", "方案确认", "首款到账", "首款支付"]; // 含旧节点名
  for (let i = 0; i < N; i++) {
    const c = `bv-c${String(i).padStart(4, "0")}`, 主 = 挑(["bv-s1", "bv-s1", "bv-s1", "bv-s3", "bv-mk", "bv-f1", "bv-off"]);
    C.push({ id: c, name: "客" + i, phone: "", salesOwnerId: 主, custStatus: 挑([null, "潜在", "成交"]), bizLine: 挑([null, "内贸"]) });
    let 实 = 主;
    if (概率(0.15)) { // 进公海前负责人是别人（含两次进公海）
      实 = 挑(["bv-s3", "bv-s4", "bv-nw"]);
      L.push({ id: `bv-l${i}a`, customerId: c, userId: "bv-boss", fromOwnerId: 实, toOwnerId: 主, kind: "pool-release", at: 前(30) });
      if (概率(0.4)) L.push({ id: `bv-l${i}b`, customerId: c, userId: "bv-boss", fromOwnerId: "bv-s4", toOwnerId: 主, kind: "pool-release", at: 前(50) });
    }
    for (let k = 0; k < 3; k++) if (概率(0.3)) L.push({ id: `bv-l${i}t${k}`, customerId: c, userId: "bv-boss", fromOwnerId: 挑(["bv-s3", "bv-s4"]), toOwnerId: 挑(["bv-s1", "bv-s4"]), kind: 挑(["assign", "deactivate", "claim"]), at: 前(60 + k * 9) });
    const 名们: [string, string, string][] = [];
    const np = i < 3 ? 150 : Math.floor(r() * 5); // 前 3 位各挂 150 个项目（跨段内的大客户）
    for (let j = 0; j < np; j++) {
      const id = `bv-p${i}_${j}`, 同 = 概率(0.2) && 名们.length > 0;
      let name = 同 ? 名们[0][1] : `项${i}甲${j}`;
      if (怪名 && !同) name = 挑([`AbC${i}`, `aBc${i}`, name]);
      const phase = 挑(["线索", "线索", "商机", "订单"]), node = 挑(节点), 池 = 概率(0.2);
      const own = 池 ? 挑(["", "", "bv-s1"]) : 挑([主, 主, 主, 实, 实, "bv-s4", "bv-nw", "bv-f1", "bv-off", ""]);
      P.push({ id, name, customerId: c, ownerId: own, creatorId: "bv-s1", phase, node, result: 概率(0.15) ? 挑(["线索流失", "丢单", "交付结清", "异常状态"]) : null, bizLine: 挑([null, null, "内贸", "内贸", "外贸"]), awaitAssignAt: 概率(0.25) ? 前(2) : null, pooledAt: 池 ? 前(5) : null, deletedAt: 概率(0.05) ? 前(1) : null, nextStepText: 概率(0.3) ? "下" : null, nextStepAt: 概率(0.3) ? 前(1) : null });
      名们.push([id, name, node]);
      if (池 && 概率(0.8)) PL.push({ id: `bv-pl${id}`, projectId: id, userId: "bv-boss", kind: "pool-release", toPhase: phase, toNode: node, fromOwnerId: 挑(["bv-s1", "bv-s3", "bv-f1", "bv-nw"]), toOwnerId: null, at: 前(5), reason: 概率(0.3) ? "超时" : null });
      for (let b = 0; b < 2; b++) if (概率(0.3)) {
        const bid = `bv-b${id}_${b}`;
        B.push({ id: bid, code: bid, title: "卡", projectId: id, customerId: c, phase: "线索", type: "资源", impact: "高", obstacle: "无", description: "d", dueDays: 3, dueAt: 前(1), creatorId: "bv-s1", status: 挑(["处理中", "处理中", "已解决"]) });
        for (const u of ["bv-s1", "bv-s3", "bv-s4", "bv-nw"]) if (概率(0.5)) { const d = 概率(0.4); K.push({ id: `bv-k${bid}${u}`, blockerId: bid, userId: u, done: d, doneAt: d ? 前(1) : null }); }
      }
    }
    const nt = i === 7 ? 150 : Math.floor(r() * 5);
    for (let j = 0; j < nt; j++) {
      const q = 名们.length ? 挑(名们) : null, owner = 挑([主, 主, 实, "bv-s4", "bv-nw"]);
      let title = 挑(["普通", "X 已回到线索公海", "X 已回到项目公海", "某 重复，请及时核对", "项目「不在」在「潜客培育」再不跟进，x"]);
      if (q && 概率(0.6)) title = 概率(0.6) ? 将回收提醒头(怪名 && 概率(0.5) ? 小写(q[1]) : q[1], 概率(0.7) ? q[2] : 挑(节点)) + "某日 会自动回到线索公海" : `跟进「${q[1]}」`;
      T.push({ id: `bv-t${i}_${j}`, title, customerId: c, ownerId: owner, done: 概率(0.2), carriedFrom: 概率(0.2) ? "名s4" : null });
      const q2 = 名们.length ? 挑(名们) : null;
      F.push({ id: `bv-f${i}_${j}`, subject: q2 && 概率(0.3) ? `聊「${q2[1]}」` : "回访", plannedAt: 前(-1), customerId: c, ownerId: 挑([主, 主, 实, "bv-s4"]), done: 概率(0.2), projectId: q2 && 概率(0.4) ? q2[0] : null, afterSaleProjectId: q2 && 概率(0.1) ? 挑(名们)[0] : null, carriedFrom: 概率(0.2) ? "名s4" : null });
    }
    if (概率(0.2)) H.push({ id: `bv-h${i}`, userId: "bv-s4", keyType: "phone", keyValue: "k" + i, customerId: c, action: "申请挂靠", status: 挑(["待处理", "已批准"]), escalatedAt: 概率(0.3) ? 前(1) : null });
  }
  // 手造 8 位：进公海前负责人（丙）和现在的负责人（甲）不同，甲名下只有 1 个项目、项目名带大写，甲名下的将回收提醒标题里的项目名全小写。
  // 一个项目走 LIKE（英文不分大小写）、多个项目走内存比，两条路要认同一条提醒（怪名份用小写标题，正常份用原样标题）
  for (let i = 0; i < 8; i++) {
    const c = `bv-cx${i}`, 名 = `AbX${i}`, 标题名 = 怪名 ? 小写(名) : 名;
    C.push({ id: c, name: "手造" + i, phone: "", salesOwnerId: "bv-s1" });
    L.push({ id: `bv-lx${i}`, customerId: c, userId: "bv-boss", fromOwnerId: "bv-s3", toOwnerId: "bv-s1", kind: "pool-release", at: 前(30) });
    P.push({ id: `bv-px${i}`, name: 名, customerId: c, ownerId: "bv-s1", creatorId: "bv-s1", phase: "线索", node: 节点[0] });
    T.push({ id: `bv-tx${i}`, title: 将回收提醒头(标题名, 节点[0]) + "某日 会自动回到线索公海", customerId: c, ownerId: "bv-s1" });
  }
  const 灌 = async (m: { createMany: (a: { data: never[] }) => Promise<unknown> }, rows: unknown[]) => { for (const s of 分片(rows, 300)) await m.createMany({ data: s as never[] }); };
  await 灌(prisma.customer, C); await 灌(prisma.project, P); await 灌(prisma.task, T); await 灌(prisma.followPlan, F); await 灌(prisma.customerOwnerLog, L);
  await 灌(prisma.projectNodeLog, PL); await 灌(prisma.entBlocker, B); await 灌(prisma.entBlockerClaim, K); await 灌(prisma.entDupeHit, H);
  return C;
}

/** 只折叠英文大小写（SQLite LIKE 的写法）；下划线 / 百分号当通配那条老写法的副作用不学，项目名不造这两个字符 */
const 小写 = (s: string) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
const 随机id = /^(c[a-z0-9]{24}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
async function 取状态() {
  const 出: Record<string, string[]> = {};
  const 表们 = (await prisma.$queryRawUnsafe<{ name: string }[]>(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%Search%' ORDER BY name`)).map((x) => x.name);
  for (const 表 of 表们) {
    const 列 = await prisma.$queryRawUnsafe<{ name: string; type: string }[]>(`PRAGMA table_info("${表}")`);
    const 时刻列 = new Set(列.filter((c) => /DATETIME|TIMESTAMP/i.test(c.type)).map((c) => c.name));
    const 行 = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(`SELECT ${列.map((c) => (/BLOB/i.test(c.type) ? `hex("${c.name}")` : `CAST("${c.name}" AS TEXT)`) + ` AS "${c.name}"`).join(",")} FROM "${表}"`);
    if (!行.length) continue;
    出[表] = 行.map((r) => JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, v]) => {
      if (v == null) return [k, null];
      if (时刻列.has(k)) return [k, "T"];
      if (k === "dedupeKey" && typeof v === "string") return [k, v.replace(/:\d{6,}$/, ":时间段")];
      return [k, 随机id.test(String(v)) ? "ID" : v];
    })))).sort();
  }
  return 出;
}

/** 把逐位调回来的一堆结果并成一份（数字相加、数组拼接、对象按键并），再整体排序，和整批的一份比 */
function 并(a: unknown, b: unknown): unknown {
  if (a === undefined) return b;
  if (typeof a === "number" && typeof b === "number") return a + b;
  if (Array.isArray(a) && Array.isArray(b)) return [...a, ...b];
  if (a && b && typeof a === "object" && typeof b === "object") {
    const o: Record<string, unknown> = { ...(a as object) };
    for (const [k, v] of Object.entries(b as object)) o[k] = 并(o[k], v);
    return o;
  }
  return b;
}
function 排序深(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(排序深).map((x) => JSON.stringify(x)).sort();
  if (v && typeof v === "object" && !(v instanceof Date)) return Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, 排序深(x)]));
  return v;
}

async function 跑(路: "逐位" | "整批", C: Prisma.CustomerCreateManyInput[], 项目转给: boolean) {
  const org = await 权限组织();
  const 换 = C.map((c, i) => ({ customerId: c.id!, 旧: c.salesOwnerId! , i }));
  const 留痕 = new Map(换.map((x) => [x.customerId, { 原因: "R" + x.i, 最近跟进: null, 重复咨询: x.i }]));
  const 组 = 路 === "逐位" ? 换.map((x) => [x]) : [换];
  let 合: unknown;
  记.句 = []; 记.开 = true; await 都等齐(记.们, 记.句); 记.句.length = 0;
  await 看全部(() => prisma.$transaction(async (tx) => {
    for (const s of 分片(换, 400)) await tx.customer.updateMany({ where: { id: { in: s.map((x) => x.customerId) } }, data: { salesOwnerId: "bv-nw" } });
    for (const g of 组) 合 = 并(合, await 带走并记下在事务里(tx, g.map(({ customerId, 旧 }) => ({ customerId, 旧 })), "bv-nw", "bv-boss", "assign", org, { 留痕 }));
  }, { timeout: 200_000, maxWait: 10_000 }));
  await 都等齐(记.们, 记.句); 记.开 = false;
  const 句数 = 记.句.length;
  const 转后 = await 取状态();
  // 离职那条用的 转项目：多个原负责人、卡点跟着开 / 关
  await 看全部(() => prisma.$transaction(async (tx) => { await 转项目(tx, { ownerId: { in: ["bv-s4", "bv-f1", "bv-nw"] }, pooledAt: null, id: { startsWith: "bv-p1" } }, "bv-s3", "bv-boss", 项目转给, "离"); }, { timeout: 200_000 }));
  return { 句数, 回: 排序深(合), 转后, 项目转后: await 取状态() };
}

// 三态开 + 正常项目名；三态关 + 怪项目名（只差英文大小写）。两份各用一个固定种子
for (const [种子, 三态开, 怪名] of [[11, true, false], [23, false, true]] as const) {
  it(`逐位和整批两条路当场互比（种子 ${种子}，三态${三态开 ? "开" : "关"}，${怪名 ? "怪" : "正常"}项目名，${N} 位跨分段）`, async () => {
    const C = await 造数(种子, 三态开, 怪名);
    const 逐 = await 跑("逐位", C, 种子 % 2 === 1);
    await 造数(种子, 三态开, 怪名);
    const 批 = await 跑("整批", C, 种子 % 2 === 1);
    // 造数真覆盖到了（不是空转）
    expect(Object.keys(批.转后).length).toBeGreaterThan(10);
    expect((批.回 as { 记下: { 项目: string[] } }).记下.项目.length).toBeGreaterThan(300);
    expect((批.转后.EntNotice ?? []).length).toBeGreaterThan(0); // 订单项目补底价提醒
    expect((批.转后.ProjectNodeLog ?? []).some((x) => x.includes("pool-claim"))).toBe(true); // 公海项目领走
    expect((批.转后.CustomerOwnerLog ?? []).some((x) => x.includes('"kind":"assign"'))).toBe(true);
    console.log(`xfer-vs-single 种子 ${种子} 句数：逐位 ${逐.句数}，整批 ${批.句数}`);
    for (const 表 of new Set([...Object.keys(逐.转后), ...Object.keys(批.转后)])) expect({ 表, 行: 批.转后[表] ?? [] }).toEqual({ 表, 行: 逐.转后[表] ?? [] });
    expect(批.回).toEqual(逐.回);
    for (const 表 of new Set([...Object.keys(逐.项目转后), ...Object.keys(批.项目转后)])) expect({ 表, 行: 批.项目转后[表] ?? [] }).toEqual({ 表, 行: 逐.项目转后[表] ?? [] });
    expect(批.句数).toBeLessThan(逐.句数 / 3);
  }, 120_000);
}
