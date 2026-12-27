import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 公海按线开关key } from "@/lib/enterprise/pool-by-line-switch";
import { 读公海页, 读公海页先出行 } from "@/lib/enterprise/unified-pool-db";
import { 数已排除历史导入 } from "@/lib/enterprise/history-hide";
import { 测试里开公海分组缓存, 公海分组缓存统计 } from "@/lib/enterprise/pool-count-cache";
import { 领取 } from "@/app/(app)/customers/pool-actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const g = globalThis as unknown as { __公海分组缓存测试?: boolean };
const 钟0 = 1_700_000_000_000; // 注入的固定时钟
const 天 = 86400_000;
let 们: 人[] = []; let 占位 = "";
const 造人 = async (key: string, role: string, bizRole: string, line: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 随机 = (seed: number) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(钟0));
  await resetDb(); invalidateSettingsCache(); vi.stubEnv("CRM_ENTERPRISE", "1");
  们 = [await 造人("总管", "ADMIN", "director", null), await 造人("内管", "SALES", "sales_mgr", "内贸"), await 造人("外总", "SALES", "director", "外贸"), await 造人("内销", "SALES", "sales", "内贸"), await 造人("外销", "SALES", "sales", "外贸"), await 造人("无线", "SALES", "sales", null)];
  占位 = await 无负责人占位Id(prisma);
  await setSetting("business", { projectMode: true }); await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache(); 忘掉企业版范围(); 测试里开公海分组缓存(true);
});
afterEach(() => { 测试里开公海分组缓存(false); vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); 忘掉企业版范围(); });

const 稳 = async (d: unknown) => { const x = { ...(d as Record<string, unknown>) }; if (x.计数) x.计数 = await (x.计数 as Promise<unknown>); return JSON.parse(JSON.stringify(x)); };
async function 比(u: 人, sp: Record<string, string>, 页: number, 先: boolean, 话: string) {
  const 读 = () => 以(u, async () => 稳(await (先 ? 读公海页先出行 : 读公海页)(u, sp as never, 页, 10, undefined, { 数号码不全: true, 看小标: u.name === "总管" || u.name === "内管" })));
  g.__公海分组缓存测试 = true; const 带 = [await 读(), await 数已排除历史导入()];
  g.__公海分组缓存测试 = false; const 不带 = [await 读(), await 数已排除历史导入()];
  g.__公海分组缓存测试 = true;
  expect(带, 话).toEqual(不带);
}
let 序 = 0;
async function 跑(seed: number, 步: number) {
  const r = 随机(seed), 选 = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)], 有 = (p: number) => r() < p;
  const 客: string[] = [], 项: string[] = [];
  const 刻 = () => new Date(钟0 - Math.floor(r() * 40 + 1) * 天);
  const 项目数据 = (customerId: string) => ({ name: `项目${++序}`, customerId, ownerId: "", creatorId: 占位, phase: 选(["线索", "商机", "订单"]), pooledAt: 有(0.7) ? 刻() : null, historyHideAt: 有(0.3) ? new Date(钟0) : null });
  const 建客 = async () => { const c = await prisma.customer.create({ data: { name: `客${++序}`, phone: `139${String(序).padStart(8, "0")}`, salesOwnerId: 占位, bizLine: 选(["内贸", "外贸", "暂不分配", null]), lastFollowAt: 有(0.4) ? 刻() : null } }); 客.push(c.id); if (有(0.85)) await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动", at: 刻() } }); if (有(0.5)) 项.push((await prisma.project.create({ data: 项目数据(c.id) })).id); return c.id; };
  for (let i = 0; i < 25; i++) await 建客();
  const 写: [string, () => Promise<unknown>][] = [
    ["建客户", 建客],
    ["客户换线", () => prisma.customer.updateMany({ where: { id: 选(客) }, data: { bizLine: 选(["内贸", "外贸", null]) } })],
    ["客户跟进时刻", () => prisma.customer.updateMany({ where: { id: 选(客) }, data: { lastFollowAt: 选([null, new Date(钟0 + 天), 刻()]) } })],
    ["客户改名", () => prisma.customer.updateMany({ where: { id: 选(客) }, data: { name: `改${++序}` } })],
    ["客户原负责人", () => prisma.customer.updateMany({ where: { id: 选(客) }, data: { poolPrevOwnerId: 选(们).id } })],
    ["客户软删 / 还原", () => raw.customer.findUnique({ where: { id: 选(客) } }).then((c) => c && prisma.$transaction((tx) => tx.$executeRawUnsafe(`UPDATE "Customer" SET "deletedAt" = ? WHERE id = ?`, c.deletedAt ? null : new Date(钟0), c.id)))],
    ["进公海", () => { const id = 选(客); return prisma.customerPool.upsert({ where: { customerId: id }, update: { phoneIncomplete: 有(0.5) }, create: { customerId: id, reason: "手动", at: 刻() } }); }],
    ["出公海", () => prisma.customerPool.deleteMany({ where: { customerId: 选(客) } })],
    ["建项目", async () => { 项.push((await prisma.project.create({ data: 项目数据(选(客)) })).id); }],
    ["改项目", () => prisma.project.updateMany({ where: { id: 选(项) }, data: { phase: 选(["线索", "商机", "订单"]), pooledAt: 选([null, 刻()]), historyHideAt: 选([null, new Date(钟0)]) } })],
    ["项目小标", () => { const t = 刻(); return prisma.project.updateMany({ where: { id: 选(项) }, data: { pooledAt: t, poolTagAt: t } }); }],
    ["删项目", () => prisma.project.deleteMany({ where: { id: 选(项) } })],
    ["组员进出", async () => { const p = await raw.project.findFirst({ where: { id: 选(项) } }); if (!p) return; const u = 选(们).id; const m = await raw.projectMember.findFirst({ where: { projectId: p.id, userId: u } }); return m ? prisma.projectMember.delete({ where: { id: m.id } }) : prisma.projectMember.create({ data: { projectId: p.id, userId: u, inviteStatus: 选(["JOINED", "INVITED"]) } }); }],
    ["客户留痕", async () => { const u = 选(们).id; const id = 选(客); if (await raw.customer.findUnique({ where: { id } })) return prisma.customerOwnerLog.create({ data: { customerId: id, userId: u, fromOwnerId: u, toOwnerId: 占位, kind: 选(["pool-release", "assign"]), at: 刻() } }); }],
    ["按线开关", async () => { await setSetting(公海按线开关key, 有(0.7)); invalidateSettingsCache(); }],
    ["成员换线 / 角色", async () => { const u = 选(们.slice(1)); await prisma.entMember.update({ where: { userId: u.id }, data: { line: 选(["内贸", "外贸", null]) } }); 忘掉企业版范围(); }],
    ["交互事务", () => prisma.$transaction(async (tx) => { const id = 选(客); await tx.customerPool.deleteMany({ where: { customerId: id } }); await tx.project.updateMany({ where: { customerId: id }, data: { pooledAt: null } }); })],
    ["不相干", () => prisma.auditLog.create({ data: { userId: 们[0].id, userName: "x", action: "x", entity: "x", summary: "x" } as never })],
    ["批次汇总", () => prisma.auditLog.create({ data: { userId: 们[0].id, userName: "x", action: "x", entity: "Project", summary: "x", detail: JSON.stringify({ 类: "写入", 批次: `e62k-${++序}`, 计划: 序 }) } as never })],
    ["领取", async () => { const u = 选(们.slice(3)); const p = 选(await raw.customerPool.findMany({ select: { customerId: true }, orderBy: { customerId: "asc" } })); if (!p) return; const 前数 = 计.领; const x = await 以(u, () => 领取([p.customerId])); if ((x as { ok?: boolean }).ok && !(await raw.customerPool.findUnique({ where: { customerId: p.customerId } }))) { 计.领 = 前数 + 1; const d = await 以(u, () => 读公海页(u, {}, 1, 100)); expect(d.行.some((y) => y.customerId === p.customerId && y.种 === "客户")).toBe(false); } }],
  ];
  const 迹: string[] = [];
  for (let i = 0; i < 步; i++) {
    const [名, 做] = 选(写); const u = 选(们);
    const sp: Record<string, string> = {};
    if (有(0.3)) sp.属性 = 选(["线索池", "商机池", "订单池"]); if (有(0.2)) sp.排序 = 选(["follow", "created"]); if (有(0.3)) sp.显示历史导入 = "1"; if (有(0.15)) sp.keyword = 选(["客", "改", "项目1"]); if (有(0.1)) sp.号码不全 = "1"; if (有(0.1)) sp.导入未沟通 = "1";
    const 并 = 有(0.3);
    // 预热：写之前别人先读，缓存里留一份；三成和写同时发
    const 热 = 以(u, async () => 稳(await 读公海页(u, sp as never, 1, 10)));
    if (!并) await 热;
    await 做(); 计[名] = (计[名] ?? 0) + 1; await 热;
    迹.push(`${i}:${名}${并 ? "并" : ""}`);
    const 话 = `seed ${seed} ${u.name} ${JSON.stringify(sp)} ${迹.slice(-4).join(" → ")}`;
    await 比(u, sp, 1, 有(0.5), 话);
    await 比(选(们), sp, 选([1, 2]), 有(0.5), `换人 ${话}`);
  }
}
const 计: Record<string, number> = { 领: 0 };
describe("83 随机顺序：带缓存 = 不带缓存（钟不走，一条旧数都不许）", () => {
  for (const s of (process.env.SEEDS ?? "1,2,3,4,5").split(",").map(Number)) it(`种子 ${s}`, async () => { await 跑(s, Number(process.env.STEPS ?? 80)); if (process.env.ZZ_OUT) (await import("node:fs")).appendFileSync(process.env.ZZ_OUT, `种子 ${s} ${JSON.stringify(计)} ${JSON.stringify(公海分组缓存统计())}\n`); }, 300_000);
  it("另一进程直接写库：15 秒后一定是新的", async () => {
    const u = 们[0];
    const c = await prisma.customer.create({ data: { name: "外写", phone: "13900000000", salesOwnerId: 占位 } });
    await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动", at: new Date(钟0 - 天) } });
    const 数 = async () => (await 以(u, () => 读公海页(u, {}, 1, 10))).总数;
    expect(await 数()).toBe(1);
    await raw.customerPool.delete({ where: { customerId: c.id } });
    const 旧 = await 数();
    vi.setSystemTime(new Date(钟0 + 15_001));
    expect([旧, await 数()]).toEqual([1, 0]);
  });
  it("定向：组员进出、客户留痕改变本线 / 别线数，立刻是新的（带缓存 = 不带缓存）", async () => {
    await setSetting(公海按线开关key, true); invalidateSettingsCache();
    const 内 = 们[3], 外 = 们[4];
    const 造 = async (线: string | null) => { const c = await prisma.customer.create({ data: { name: `定${++序}`, phone: `138${String(序).padStart(8, "0")}`, salesOwnerId: 占位, bizLine: 线 } }); await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动", at: new Date(钟0 - 天) } }); return { c: c.id, p: (await prisma.project.create({ data: { name: `定项${序}`, customerId: c.id, ownerId: "", creatorId: 占位, phase: "线索" } })).id }; };
    const 甲 = await 造("外贸"), 乙 = await 造("外贸"), 丙 = await 造(null);
    await prisma.projectMember.create({ data: { projectId: 甲.p, userId: 内.id, inviteStatus: "JOINED" } });
    const 数 = async () => { const d = await 以(内, () => 读公海页(内, {}, 1, 10)) as { 本线数?: number; 别线数?: number }; return [d.本线数, d.别线数]; };
    expect(await 数()).toEqual([2, 0]); // 甲（组员）+ 丙（没标签算内贸）；乙是别线、不出（1218，别线数恒 0）
    await prisma.projectMember.create({ data: { projectId: 乙.p, userId: 内.id, inviteStatus: "JOINED" } });
    expect(await 数(), "组员进").toEqual([3, 0]);
    await prisma.customerOwnerLog.create({ data: { customerId: 丙.c, userId: 外.id, fromOwnerId: 外.id, toOwnerId: 占位, kind: "pool-release", at: new Date(钟0 - 天) } });
    expect(await 数(), "外贸放回的留痕").toEqual([2, 0]);
    await prisma.customer.updateMany({ where: { id: 丙.c }, data: { bizLine: "内贸" } });
    expect(await 数(), "客户换线").toEqual([3, 0]);
  });
  it("定向：销售领取后本人和别人立刻看到新的行和数", async () => {
    const 内 = 们[3], 总 = 们[0]; const ids: string[] = [];
    for (let i = 0; i < 3; i++) { const c = await prisma.customer.create({ data: { name: `领${++序}`, phone: `136${String(序).padStart(8, "0")}`, salesOwnerId: 占位, bizLine: "内贸" } }); await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动", at: new Date(钟0 - 天) } }); ids.push(c.id); }
    const 看 = async (u: 人) => { const d = await 以(u, () => 读公海页(u, {}, 1, 10)); return [d.总数, d.行.some((r) => r.customerId === ids[0])]; };
    expect([await 看(内), await 看(总)]).toEqual([[3, true], [3, true]]);
    expect(await 以(内, () => 领取([ids[0]]))).toMatchObject({ ok: true });
    expect([await 看(内), await 看(总)]).toEqual([[2, false], [2, false]]);
  });
});
