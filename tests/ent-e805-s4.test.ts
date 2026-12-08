/**
 * E-805 审查必改（s4）：
 *   - 平均移交的接手人 = 离职者直属上级名下具备承接资格的成员（上级办 = 他的下属；系统管理员代办 = 离职者原直属上级的下属），服务端按同一份核，名单外的拒
 *   - 只有 1 位接手人：有排除名单或筛选就照平均那一笔发（预览和实际一致）；没排除没筛选才是整包「全部」
 *   - 一笔 500 位客户的「客户」交接，接手人确认在事务上限内完成（批量转，不逐位 带走一位）；持有上限超了整笔回滚
 *   - 读名单按 name、id 排（同名客户顺序稳定）
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { deactivateUser } from "@/app/(app)/settings/actions";
import { 交接平均 } from "@/app/(app)/projects/handover/actions";
import { 确认交接 } from "@/app/(app)/customers/handover-actions";
import { 平均接手人们, 读离职交接 } from "@/lib/enterprise/offboard-handover";
import { 存回收上限, 记回收 } from "@/lib/enterprise/recycle-cap";

let 系统: string, 上级: string, 另一上级: string, 离职: string, 甲: string, 乙: string, 外人: string, 只读: string;
let 号 = 0;
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role, name: id }; };
const 建人 = async (email: string, bizRole: string | null, managerId: string | null = null, role = "SALES") => {
  const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
  if (bizRole) await prisma.entMember.create({ data: { userId: id, bizRole, managerId } });
  return id;
};
const 建客户 = async (owner: string, level?: string) => {
  const c = await prisma.customer.create({ data: { name: `客户${String(++号).padStart(4, "0")}`, phone: `1390${String(号).padStart(7, "0")}`, salesOwnerId: owner, followStatus: "待跟进" } });
  if (level) await prisma.customerExtra.create({ data: { customerId: c.id, level } });
  return c;
};
const 待确认们 = () => prisma.entHandover.findMany({ where: { kind: "离职", status: "待确认" }, orderBy: { createdAt: "asc" } });
const 停 = async () => { 当(系统, "ADMIN"); await deactivateUser(离职, ""); };
const ids = (s: string) => JSON.parse(s) as string[];
const 名们 = (xs: { name: string }[]) => xs.map((x) => x.name);

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  号 = 0;
  系统 = await 建人("sys", "director", null, "ADMIN");
  上级 = await 建人("mgr", "sales_mgr");
  另一上级 = await 建人("mgr2", "sales_mgr");
  离职 = await 建人("leaver", "sales", 上级);
  甲 = await 建人("a", "sales", 上级);
  乙 = await 建人("b", "sales", 上级);
  await 建人("c", "sales", 上级);
  外人 = await 建人("outsider", "sales", 另一上级);
  只读 = await 建人("ro", "admin", 上级, "ADMIN");
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("平均移交的接手人范围", () => {
  it("上级办：只有 TA 的下属里能当负责人的（不含离职者自己、上级自己、别的团队、只读、没业务角色、停用的）", async () => {
    await 建人("norole", null);
    await 停();
    当(上级);
    expect(名们((await 平均接手人们({ id: 上级, role: "SALES" }, [离职])).get(离职)!)).toEqual(["a", "b", "c"]);
    await prisma.user.update({ where: { id: 乙 }, data: { active: false } });
    invalidateSettingsCache();
    expect(名们((await 平均接手人们({ id: 上级, role: "SALES" }, [离职])).get(离职)!)).toEqual(["a", "c"]);
  });

  it("被回收暂停的同组成员不在结果里（E-926）：上级办、系统管理员代办都一样；确认恢复后又在", async () => {
    await 停();
    const 现在 = new Date();
    await 存回收上限({ 超时: 1, 沉睡: null, 能自领公海: false }, new Date(现在.getTime() - 24 * 3600e3));
    await 记回收(乙, "超时", "cap-regress", 现在);
    当(上级);
    expect(名们((await 平均接手人们({ id: 上级, role: "SALES" }, [离职])).get(离职)!)).toEqual(["a", "c"]);
    expect(名们((await 平均接手人们({ id: 系统, role: "ADMIN" }, [离职])).get(离职)!)).toEqual(["a", "c"]);
  });

  it("系统管理员代办：按离职者原直属上级的下属算；没填上级 = 空；不相干的人拿不到", async () => {
    const 无上级 = await 建人("orphan", "sales", null);
    await prisma.user.update({ where: { id: 离职 }, data: { active: false } });
    await prisma.user.update({ where: { id: 无上级 }, data: { active: false } });
    invalidateSettingsCache();
    const 管 = await 平均接手人们({ id: 系统, role: "ADMIN" }, [离职, 无上级]);
    expect(名们(管.get(离职)!)).toEqual(["a", "b", "c"]);
    expect(管.get(无上级)).toEqual([]);
    expect((await 平均接手人们({ id: 另一上级, role: "SALES" }, [离职])).get(离职)).toEqual([]);
    expect((await 平均接手人们({ id: 只读, role: "ADMIN" }, [离职])).get(离职)).toEqual([]);
  });

  it("服务端核名单：接手人在名单外（别的团队的销售）整批拒、一笔不发；单个名单外也拒；系统管理员代办名单内能发", async () => {
    for (let i = 0; i < 4; i++) await 建客户(离职);
    await 停();
    当(上级);
    expect(await 交接平均(离职, [甲, 外人])).toMatchObject({ ok: false, error: expect.stringContaining("直属上级名下") });
    expect(await 交接平均(离职, [外人])).toMatchObject({ ok: false });
    expect(await 待确认们()).toHaveLength(0);
    当(系统, "ADMIN");
    expect(await 交接平均(离职, [甲, 乙])).toMatchObject({ ok: true });
    expect((await 待确认们()).map((h) => ids(h.customerIds).length)).toEqual([2, 2]);
  });

  it("读离职交接：同名客户按 id 排（第二排序键）", async () => {
    const 同名 = [];
    for (let i = 0; i < 4; i++) 同名.push(await prisma.customer.create({ data: { name: "同名公司", phone: `1380000000${i}`, salesOwnerId: 离职, followStatus: "待跟进" } }));
    await 停();
    当(上级);
    const 客 = (await 读离职交接({ id: 上级, role: "SALES" })).find((p) => p.id === 离职)!.客户.filter((c) => c.name === "同名公司").map((c) => c.id);
    expect(客).toEqual(同名.map((c) => c.id).sort());
  });
});

describe("只有 1 位接手人", () => {
  it("有排除名单：只发一笔「客户」，不含已单独指定的；没排除没筛选才是整包「全部」", async () => {
    const cs = [];
    for (let i = 0; i < 5; i++) cs.push(await 建客户(离职));
    await prisma.lead.create({ data: { name: "线索甲", ownerId: 离职 } });
    await 停();
    当(上级);
    expect(await 交接平均(离职, [甲], [cs[0].id])).toMatchObject({ ok: true });
    let 行 = await 待确认们();
    expect(行).toHaveLength(1);
    expect(行[0]).toMatchObject({ way: "客户", toUserId: 甲 });
    expect(ids(行[0].customerIds).sort()).toEqual(cs.slice(1).map((c) => c.id).sort());
    expect(await prisma.lead.count({ where: { ownerId: 离职 } })).toBe(1);
    await prisma.entHandover.deleteMany({});
    expect(await 交接平均(离职, [甲])).toMatchObject({ ok: true });
    行 = await 待确认们();
    expect(行.map((h) => h.way)).toEqual(["全部"]);
  });

  it("有筛选：只交筛出的（客户那一种）", async () => {
    const s = await 建客户(离职, "S");
    await 建客户(离职, "B"); await 建客户(离职);
    await 停();
    当(上级);
    expect(await 交接平均(离职, [甲], [], { 级别: ["S"] })).toMatchObject({ ok: true });
    const 行 = await 待确认们();
    expect(行).toHaveLength(1);
    expect([行[0].way, ids(行[0].customerIds)]).toEqual(["客户", [s.id]]);
  });
});

describe("大批量「客户」交接确认（500 位）", () => {
  const 摆 = async (总: number) => {
    const 排: string[] = [];
    await prisma.customer.createMany({ data: Array.from({ length: 总 }, (_, i) => ({ name: `批量客户${String(i).padStart(4, "0")}`, phone: `1370${String(i).padStart(7, "0")}`, salesOwnerId: 离职, followStatus: "待跟进" })) });
    const cs = await prisma.customer.findMany({ where: { salesOwnerId: 离职 }, select: { id: true }, orderBy: { name: "asc" } });
    // 一部分带项目（线索阶段，算持有）、待办
    for (const c of cs.slice(0, 20)) await prisma.project.create({ data: { name: `项目${c.id.slice(-4)}`, customerId: c.id, ownerId: 离职, creatorId: 离职, phase: "线索" } });
    await prisma.task.createMany({ data: cs.slice(0, 120).map((c, i) => ({ title: `回电${i}`, customerId: c.id, ownerId: 离职 })) });
    排.push(...cs.map((c) => c.id));
    return 排;
  };

  it("一笔 500 位：持有上限超了整笔回滚、交接仍待确认；放宽后在事务上限内确认完，项目、待办、备注、历史负责人都到位", async () => {
    const 全 = await 摆(501);
    await 停();
    当(上级);
    // 1 位接手人 + 1 位排除 = 一笔 500 位的「客户」交接
    expect(await 交接平均(离职, [甲], [全[500]])).toMatchObject({ ok: true });
    const [h] = await 待确认们();
    expect([h.way, ids(h.customerIds).length]).toEqual(["客户", 500]);

    await setSetting("orgRules", { ...默认组织规则, 公海: { ...默认组织规则.公海, 持有上限开: true, 默认上限: 5 } });
    invalidateSettingsCache();
    当(甲);
    const 超 = await 确认交接(h.id);
    expect(超.ok).toBe(false);
    expect((超 as { error: string }).error).toContain("持有上限");
    expect(await prisma.customer.count({ where: { salesOwnerId: 离职 } })).toBe(501);
    expect((await prisma.entHandover.findUniqueOrThrow({ where: { id: h.id } })).status).toBe("待确认");
    expect(await prisma.customerOwnerLog.count()).toBe(0);

    await setSetting("orgRules", { ...默认组织规则, 公海: { ...默认组织规则.公海, 持有上限开: true, 默认上限: 100 } });
    invalidateSettingsCache();
    const t0 = Date.now();
    const r = await 确认交接(h.id);
    const 耗时 = Date.now() - t0;
    console.log(`E805-500 确认耗时 ${耗时}ms`);
    expect(r).toMatchObject({ ok: true, 客户: 500 });
    expect(耗时).toBeLessThan(15_000);
    expect(await prisma.customer.count({ where: { salesOwnerId: 甲 } })).toBe(500);
    expect(await prisma.customer.count({ where: { salesOwnerId: 离职 } })).toBe(1);
    expect(await prisma.project.count({ where: { ownerId: 甲 } })).toBe(20);
    expect(await prisma.task.count({ where: { ownerId: 甲, carriedFrom: { not: null } } })).toBe(120);
    expect(await prisma.customerOwnerLog.count({ where: { kind: "deactivate", toOwnerId: 甲 } })).toBe(500);
    expect(await prisma.customer.count({ where: { salesOwnerId: 甲, remark: { contains: "离职交接" } } })).toBe(500);
    expect((await prisma.entHandover.findUniqueOrThrow({ where: { id: h.id } })).status).toBe("已确认");
  }, 180_000);
});
