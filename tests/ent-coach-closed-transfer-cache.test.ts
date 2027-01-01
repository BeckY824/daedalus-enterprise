/**
 * T-0550：已结项转手（coach-scope-closed.ts）读得轻、缓存、只读名单相关。拷出来的一份库、显式单连接；时钟注入，不写日历日期。
 * 1) 新读法和原来的整批嵌套读（下面 旧读 原样抄）在名单相关项目上条目一致（多出来的中间经手人条目不影响判断），教练结项修正 / 教练名单内项目 结果一致；
 * 2) 缓存：窗内不碰库、窗外只查轻指纹、留痕新增 / 项目重开后重读且结果更新、名单空不读；条数有上限。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
process.env.CRM_CROSS_REQ_CACHE = "0";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-coach-closed-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: raw, defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 读已结项转手, 取已结项转手, 忘掉已结项转手缓存, 转手缓存上限, 转手指纹复查毫秒 } from "@/lib/enterprise/coach-scope-closed";
import { 教练结项修正, 教练名单内项目, 填教练范围 } from "@/lib/enterprise/coach-scope";
import { 建组织 } from "@/lib/project-core/org-core";

const 人 = ["u1", "u2", "u3", "u4", "u5"];
const 时 = (n: number) => new Date(n * 1000);

/** 改前的读法（整批嵌套 findMany，原样抄）：新旧对比用 */
async function 旧读() {
  const 行们 = await raw.project.findMany({
    where: { closedAt: { not: null }, logs: { some: { kind: { in: ["transfer", "pool-release"] } } } },
    select: { id: true, ownerId: true, closedAt: true, logs: { where: { kind: { in: ["transfer", "pool-release"] } }, orderBy: { at: "asc" }, select: { at: true, fromOwnerId: true } } },
  });
  const 出 = new Map<string, { 现: string; 结束时: string }>();
  for (const p of 行们) {
    if (!p.closedAt) continue;
    const 之后 = p.logs.find((l) => l.at.getTime() >= p.closedAt!.getTime());
    const 结束时 = 之后?.fromOwnerId ?? p.ownerId;
    if (结束时 !== p.ownerId) 出.set(p.id, { 现: p.ownerId, 结束时 });
  }
  return 出;
}

let 客户id = "";
const 建项目 = async (名: string, 现: string, 结束: number | null, 留痕: { at: number; from: string; kind?: string }[]) => {
  const p = await raw.project.create({ data: { name: 名, customerId: 客户id, ownerId: 现, creatorId: 现, phase: "订单", node: "交付", closedAt: 结束 === null ? null : 时(结束) } });
  for (const l of 留痕) await raw.projectNodeLog.create({ data: { projectId: p.id, userId: 现, at: 时(l.at), kind: l.kind ?? "transfer", fromOwnerId: l.from, toOwnerId: 现, toPhase: "订单", toNode: "交付" } });
  return p.id;
};

async function 建() {
  for (const t of ["ProjectNodeLog", "ProjectMember", "FollowUpProject", "Project", "Setting", "FollowUp", "Contact", "CustomerPool", "CustomerClaim", "CustomerCreator", "EntMember"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  await raw.$executeRawUnsafe('DELETE FROM "Customer"');
  await raw.$executeRawUnsafe('DELETE FROM "Channel"');
  await raw.$executeRawUnsafe('DELETE FROM "User"');
  for (const id of 人) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES", active: true } });
  客户id = (await raw.customer.create({ data: { name: "c", phone: "", salesOwnerId: "u1", contacts: { create: { name: "c联系人", phone: "", isPrimary: true } } } })).id;
  // 结束后转手：u1 结束转 u3；u2 结束转 u1（u2→u1）；u4 结束转 u5；放回公海留痕 u2；结束前的转让（不算）；没结束的；没转过手的
  await 建项目("a", "u3", 100, [{ at: 200, from: "u1" }]);
  await 建项目("b", "u1", 100, [{ at: 150, from: "u2" }]);
  await 建项目("c", "u5", 100, [{ at: 300, from: "u4" }]);
  await 建项目("d", "u3", 100, [{ at: 120, from: "u2", kind: "pool-release" }]);
  await 建项目("e", "u3", 500, [{ at: 200, from: "u1" }]);
  await 建项目("f", "u3", null, [{ at: 200, from: "u1" }]);
  await 建项目("g", "u2", 100, []);
  // 形态：多次转手（u1→u3→u5，结束时 u1）；放回公海后被领（结束时 u2）；名单里的人只是中间经手人（u3→u4→u5）；重开后再结束（只认新 closedAt 之后的第一条）
  await 建项目("h", "u5", 100, [{ at: 200, from: "u1" }, { at: 250, from: "u3" }]);
  await 建项目("i", "u4", 100, [{ at: 160, from: "u2", kind: "pool-release" }]);
  await 建项目("j", "u5", 100, [{ at: 200, from: "u3" }, { at: 210, from: "u4" }]);
  await 建项目("k", "u3", 400, [{ at: 200, from: "u1" }, { at: 450, from: "u2" }]);
  忘掉已结项转手缓存();
}

beforeAll(() => { process.env.CRM_ENTERPRISE = "1"; }, 60_000);
beforeEach(async () => { await 建(); });
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

const 造org = (名单: string[], 表: Map<string, { 现: string; 结束时: string }>) => { const o = 填教练范围(建组织([], [], []), true, JSON.stringify({ c: 名单 })); o.已结项转手 = 表; return o; };
/** 新表和整批旧读在「教练结项修正 / 教练名单内项目」上给出同样结果（中间经手人这类多出来但不影响判断的条目不比） */
const 比结果 = async (名单: string[], 新: Map<string, { 现: string; 结束时: string }>) => {
  const 旧org = 造org(名单, await 旧读());
  const 新org = 造org(名单, 新);
  expect(教练结项修正(新org, 名单)).toEqual(教练结项修正(旧org, 名单));
  for (const p of await raw.project.findMany({ select: { id: true, ownerId: true } })) expect(教练名单内项目(新org, "c", p)).toBe(教练名单内项目(旧org, "c", p));
};
const 名单们 = [["u1"], ["u3"], ["u1", "u3"], ["u2"], ["u4"], ["u5", "u4"], ["u1", "u2", "u3", "u4", "u5"]];

describe("新读法 = 旧读法（名单相关的项目），范围结果完全一致", () => {
  it("每种名单（含多次转手 / 放回公海再被领 / 中间经手人 / 重开后再结束）：教练结项修正 与 教练名单内项目 在新旧表上给出同样结果", async () => {
    expect((await 旧读()).size).toBeGreaterThan(6);
    for (const 名单 of 名单们) await 比结果(名单, await 读已结项转手(raw, 名单));
    // 抽查几条结束时的归属
    const 新 = await 读已结项转手(raw, ["u1", "u2"]);
    const 名 = async (n: string) => (await raw.project.findFirstOrThrow({ where: { name: n } })).id;
    expect(新.get(await 名("h"))).toEqual({ 现: "u5", 结束时: "u1" });
    expect(新.get(await 名("i"))).toEqual({ 现: "u4", 结束时: "u2" });
    expect(新.get(await 名("k"))).toEqual({ 现: "u3", 结束时: "u2" });
    expect(新.has(await 名("j"))).toBe(false); // u3→u4→u5：名单只有 u1 / u2，不相关
  });
  it("名单空 = 不读库", async () => {
    const spy = vi.spyOn(raw.project, "findMany");
    expect((await 读已结项转手(raw, [])).size).toBe(0);
    expect((await 取已结项转手(raw, [])).size).toBe(0);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("缓存：按留痕 / 结束状态的轻指纹失效，不按全库写入", () => {
  it("库指纹变了（刚提交过转手）：不信 3 秒窗，拿到新表；库指纹不变才跳过轻指纹；拿不到库指纹每次都查（模拟组织缓存叠节流不留旧表）", async () => {
    const 查指纹 = vi.spyOn(raw.projectNodeLog, "aggregate");
    const 现 = 7_000_000;
    let 库: string | null = "库1";
    const 取 = () => 库;
    const g = await raw.project.findFirstOrThrow({ where: { name: "g" } });
    const 表1 = await 取已结项转手(raw, ["u2", "u3"], () => 现, 取);
    expect(表1.has(g.id)).toBe(false);
    // 提交一笔转手：g 由 u2 转给 u3
    await raw.project.update({ where: { id: g.id }, data: { ownerId: "u3" } });
    await raw.projectNodeLog.create({ data: { projectId: g.id, userId: "u3", at: 时(400), kind: "transfer", fromOwnerId: "u2", toOwnerId: "u3", toPhase: "订单", toNode: "交付" } });
    // 库指纹没变（对照：没提交过就不该走到这里；这里只验「没变就不查」）
    expect(await 取已结项转手(raw, ["u2", "u3"], () => 现 + 1, 取)).toBe(表1);
    expect(查指纹).toHaveBeenCalledTimes(1);
    // 库指纹变了：窗内（1 毫秒后）重建组织也拿到新表
    库 = "库2";
    const 表2 = await 取已结项转手(raw, ["u2", "u3"], () => 现 + 2, 取);
    expect(表2).not.toBe(表1);
    expect(表2.get(g.id)).toEqual({ 现: "u3", 结束时: "u2" });
    // 拿不到库指纹（null）：窗内也每次查轻指纹
    库 = null;
    const 前 = 查指纹.mock.calls.length;
    await 取已结项转手(raw, ["u2", "u3"], () => 现 + 3, 取);
    await 取已结项转手(raw, ["u2", "u3"], () => 现 + 4, 取);
    expect(查指纹.mock.calls.length).toBe(前 + 2);
    查指纹.mockRestore();
  });
  it("复查窗内不碰库；窗外指纹没变不重读；别的表写入不触发重读；新增留痕后重读且结果更新", async () => {
    const 重读 = vi.spyOn(raw.project, "findMany");
    const 查指纹 = vi.spyOn(raw.projectNodeLog, "aggregate");
    let 现 = 5_000_000;
    const 库 = () => "库指纹-不变"; // 注入：窗内库指纹没变
    const 第一 = await 取已结项转手(raw, ["u1", "u3"], () => 现, 库);
    expect(重读).toHaveBeenCalledTimes(1);
    expect(查指纹).toHaveBeenCalledTimes(1);
    // 窗内：零次读库
    现 += 转手指纹复查毫秒 - 1;
    expect(await 取已结项转手(raw, ["u3", "u1"], () => 现, 库)).toBe(第一); // 同名单换顺序也是同一份
    expect(重读).toHaveBeenCalledTimes(1);
    expect(查指纹).toHaveBeenCalledTimes(1);
    // 窗外：只查指纹；先做一笔别的写入（不是留痕 / 结束项目），不触发重读
    await raw.customer.create({ data: { name: "别的写入", phone: "", salesOwnerId: "u1" } });
    现 += 转手指纹复查毫秒 * 2;
    expect(await 取已结项转手(raw, ["u1", "u3"], () => 现, 库)).toBe(第一);
    expect(重读).toHaveBeenCalledTimes(1);
    expect(查指纹).toHaveBeenCalledTimes(2);
    // 新增一条结束后转手的留痕（项目 b 结束后又转了一次：现在 u1 → 之前是 u2；这里把 g 转给 u3，原负责人 u2）
    const g = await raw.project.findFirstOrThrow({ where: { name: "g" } });
    await raw.project.update({ where: { id: g.id }, data: { ownerId: "u3" } });
    await raw.projectNodeLog.create({ data: { projectId: g.id, userId: "u3", at: 时(400), kind: "transfer", fromOwnerId: "u2", toOwnerId: "u3", toPhase: "订单", toNode: "交付" } });
    现 += 转手指纹复查毫秒 * 2;
    const 新 = await 取已结项转手(raw, ["u1", "u3"], () => 现, 库);
    expect(重读).toHaveBeenCalledTimes(2);
    expect(新).not.toBe(第一);
    expect(新.get(g.id)).toEqual({ 现: "u3", 结束时: "u2" });
    expect(第一.has(g.id)).toBe(false);
    await 比结果(["u1", "u3"], 新);
    重读.mockRestore();
    查指纹.mockRestore();
  });
  it("项目重开（closedAt 清掉）后重读：条目消失", async () => {
    let 现 = 9_000_000;
    const a = await raw.project.findFirstOrThrow({ where: { name: "a" } });
    expect((await 取已结项转手(raw, ["u1"], () => 现)).has(a.id)).toBe(true);
    await raw.project.update({ where: { id: a.id }, data: { closedAt: null } });
    现 += 转手指纹复查毫秒 * 2;
    expect((await 取已结项转手(raw, ["u1"], () => 现)).has(a.id)).toBe(false);
  });
  it("条数有上限：不同名单超过上限后丢最老的", async () => {
    const 重读 = vi.spyOn(raw.project, "findMany");
    for (let i = 0; i < 转手缓存上限 + 3; i++) await 取已结项转手(raw, [`x${i}`], () => 1);
    expect(重读).toHaveBeenCalledTimes(转手缓存上限 + 3);
    await 取已结项转手(raw, ["x0"], () => 1); // 最老的已被丢，要重读
    expect(重读).toHaveBeenCalledTimes(转手缓存上限 + 4);
    await 取已结项转手(raw, [`x${转手缓存上限 + 2}`], () => 1); // 最新的还在
    expect(重读).toHaveBeenCalledTimes(转手缓存上限 + 4);
    重读.mockRestore();
  });
});

describe("T-0556 在途共用：缓存未命中时并发读者共用一份指纹判断 + 重读", () => {
  afterEach(() => { vi.restoreAllMocks(); });
  const 库 = () => "库指纹-不变";
  /** 包一层 db：轻指纹的留痕那句被拦住，由测试放行；模拟指纹 / 重读在途 */
  const 拦指纹 = () => {
    let 放: () => void = () => {};
    const 闸 = new Promise<void>((r) => { 放 = r; });
    const 库们 = { project: raw.project, projectNodeLog: { aggregate: (a: never) => 闸.then(() => raw.projectNodeLog.aggregate(a)), findMany: (a: never) => raw.projectNodeLog.findMany(a) }, $queryRawUnsafe: (q: string) => raw.$queryRawUnsafe(q) } as unknown as Parameters<typeof 取已结项转手>[0];
    return { db: 库们, 放 };
  };
  it("5 个读者并发冷读：指纹只算 1 份（留痕那句 1 次）、整批重读只 1 次，拿到同一份表", async () => {
    const 重读 = vi.spyOn(raw.project, "findMany");
    const 查指纹 = vi.spyOn(raw.projectNodeLog, "aggregate");
    const 表们 = await Promise.all([1, 2, 3, 4, 5].map(() => 取已结项转手(raw, ["u1", "u3"], () => 1_000_000, 库)));
    expect(查指纹, `指纹留痕句期望 1 次，实际 ${查指纹.mock.calls.length}`).toHaveBeenCalledTimes(1);
    expect(重读, `整批重读 findMany 期望 1 次，实际 ${重读.mock.calls.length}`).toHaveBeenCalledTimes(1);
    for (const t of 表们) expect(t).toBe(表们[0]);
    重读.mockRestore();
    查指纹.mockRestore();
  });
  it("在途中 忘掉已结项转手缓存：下一次读不复用旧在途结果，另起一份重读", async () => {
    const 重读 = vi.spyOn(raw.project, "findMany");
    const { db, 放 } = 拦指纹();
    const 旧 = 取已结项转手(db, ["u1", "u3"], () => 2_000_000, 库);
    忘掉已结项转手缓存();
    const 新 = 取已结项转手(db, ["u1", "u3"], () => 2_000_000, 库);
    放();
    const [旧表, 新表] = await Promise.all([旧, 新]);
    expect(新表).not.toBe(旧表);
    expect(重读, `期望旧、新各读 1 次共 2 次，实际 ${重读.mock.calls.length}`).toHaveBeenCalledTimes(2);
    重读.mockRestore();
  });
  it("在途失败：并发读者都收到失败，缓存里不留失败的 Promise，下一次能重试", async () => {
    const 重读 = vi.spyOn(raw.project, "findMany").mockRejectedValueOnce(new Error("读挂了") as never);
    const 结果 = await Promise.allSettled([1, 2, 3].map(() => 取已结项转手(raw, ["u1", "u3"], () => 3_000_000, 库)));
    expect(结果.map((r) => r.status)).toEqual(["rejected", "rejected", "rejected"]);
    expect(重读).toHaveBeenCalledTimes(1);
    const 好 = await 取已结项转手(raw, ["u1", "u3"], () => 3_000_001, 库);
    expect(好.size, "重试应读到数据").toBeGreaterThan(0);
    expect(重读).toHaveBeenCalledTimes(2);
    重读.mockRestore();
  });
  it("不同 key（[u1] 与 [u3]）同时冷读：两份表互不串，各等于单独读的结果", async () => {
    const [a, b] = await Promise.all([取已结项转手(raw, ["u1"], () => 4_000_000, 库), 取已结项转手(raw, ["u3"], () => 4_000_000, 库)]);
    expect(a).not.toBe(b);
    expect([...a]).toEqual([...(await 读已结项转手(raw, ["u1"]))]);
    expect([...b]).toEqual([...(await 读已结项转手(raw, ["u3"]))]);
  });
  it("库指纹注入 null 时并发读：每个读者拿到的表与单独读一次一致", async () => {
    const 空 = () => null;
    const 期望 = [...(await 读已结项转手(raw, ["u1", "u3"]))];
    const 表们 = await Promise.all([1, 2, 3, 4].map(() => 取已结项转手(raw, ["u1", "u3"], () => 5_000_000, 空)));
    for (const t of 表们) expect([...t]).toEqual(期望);
  });
  it("不同 db（事务客户端 vs 全局）：在途不互相共用，各读各的", async () => {
    const 重读 = vi.spyOn(raw.project, "findMany");
    const A = 拦指纹();
    const B = 拦指纹();
    const 甲 = 取已结项转手(A.db, ["u1", "u3"], () => 6_000_000, 库);
    const 乙 = 取已结项转手(B.db, ["u1", "u3"], () => 6_000_000, 库);
    A.放();
    B.放();
    const [甲表, 乙表] = await Promise.all([甲, 乙]);
    expect(乙表).not.toBe(甲表);
    expect(重读, `不同 db 应各读 1 次共 2 次，实际 ${重读.mock.calls.length}`).toHaveBeenCalledTimes(2);
  });
});
