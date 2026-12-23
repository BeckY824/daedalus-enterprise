/**
 * E-805 离职交接「平均移交」+ 客户级别列：
 *   - 分配纯函数：7 位客户 3 人 → 3/2/2，先按级别从高到低、再轮流发，高级别交错；同级保持列表顺序
 *   - 发起：一人一笔「客户」待确认交接（不换负责人）、每笔留痕 + 通知；整批一个事务
 *   - 候选 0 / 1 人：1 人 = 全部交给；非候选（停用 / 只读 / 没角色）服务端拒、一笔不发
 *   - 已单独指定（排除）的、已在等确认的客户不参与；已有「全部交给」在等 = 整批不发
 *   - 事务中途失败整批回滚
 *   - 看板读出来的客户带级别（没填没有这个字段）
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { deactivateUser } from "@/app/(app)/settings/actions";
import { 交接平均, 交接客户, 交接全部 } from "@/app/(app)/projects/handover/actions";
import { 平均分配 } from "@/lib/enterprise/handover-average";
import { 读离职交接 } from "@/lib/enterprise/offboard-handover";

let 系统: string, 上级: string, 离职: string, 甲: string, 乙: string, 丙: string, 只读: string, 没角色: string;
let 号 = 0;
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role, name: id }; };
const 建人 = async (email: string, bizRole: string | null, managerId: string | null = null, role = "SALES") => {
  const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
  if (bizRole) await prisma.entMember.create({ data: { userId: id, bizRole, managerId } });
  return id;
};
const 建客户 = async (owner: string, level?: string) => {
  const c = await prisma.customer.create({ data: { name: `客户${String(++号).padStart(2, "0")}`, phone: `1390000${String(号).padStart(4, "0")}`, salesOwnerId: owner, followStatus: "待跟进" } });
  if (level) await prisma.customerExtra.create({ data: { customerId: c.id, level } });
  return c;
};
const 归谁 = async (id: string) => (await prisma.customer.findUniqueOrThrow({ where: { id } })).salesOwnerId;
const 待确认们 = () => prisma.entHandover.findMany({ where: { kind: "离职", status: "待确认" }, orderBy: { createdAt: "asc" } });
const 停 = async () => { 当(系统, "ADMIN"); await deactivateUser(离职, ""); };
const ids = (s: string) => JSON.parse(s) as string[];

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  号 = 0;
  系统 = await 建人("sys", "director", null, "ADMIN");
  上级 = await 建人("mgr", "sales_mgr");
  离职 = await 建人("leaver", "sales", 上级);
  甲 = await 建人("a", "sales", 上级);
  乙 = await 建人("b", "sales", 上级);
  丙 = await 建人("c", "sales", 上级);
  只读 = await 建人("ro", "admin", null, "ADMIN");
  没角色 = await 建人("norole", null);
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("平均分配（纯函数）", () => {
  it("7 位客户 3 人 → 3/2/2，级别交错，同级保持传入顺序", () => {
    const 客户 = [
      { id: "c1", 级别: "C" }, { id: "c2", 级别: "S" }, { id: "c3", 级别: null }, { id: "c4", 级别: "S" },
      { id: "c5", 级别: "A" }, { id: "c6", 级别: "A" }, { id: "c7", 级别: "C" },
    ];
    const r = 平均分配(客户, ["x", "y", "z"]);
    // 排序后：c2 S, c4 S, c5 A, c6 A, c1 C, c7 C, c3 空 → 轮流 x y z x y z x
    expect(r.get("x")).toEqual(["c2", "c6", "c3"]);
    expect(r.get("y")).toEqual(["c4", "c1"]);
    expect(r.get("z")).toEqual(["c5", "c7"]);
    expect([...r.values()].map((v) => v.length).sort()).toEqual([2, 2, 3]);
  });
  it("没有接手人返回空表；客户比人少时多的人拿 0", () => {
    expect(平均分配([{ id: "c1" }], []).size).toBe(0);
    const r = 平均分配([{ id: "c1" }], ["x", "y"]);
    expect(r.get("x")).toEqual(["c1"]);
    expect(r.get("y")).toEqual([]);
  });
});

describe("平均移交：发起", () => {
  it("7 位客户 3 人 → 3/2/2，各发一笔待确认、负责人不换、留痕和通知", async () => {
    const 级别 = ["S", "A", "B", "C", undefined, "S", "A"];
    const cs = [];
    for (const l of 级别) cs.push(await 建客户(离职, l));
    await 停();
    当(上级);
    const r = await 交接平均(离职, [甲, 乙, 丙]);
    expect(r).toMatchObject({ ok: true });
    const 行 = await 待确认们();
    expect(行).toHaveLength(3);
    expect(行.map((h) => ids(h.customerIds).length).sort()).toEqual([2, 2, 3]);
    expect(new Set(行.flatMap((h) => ids(h.customerIds))).size).toBe(7);
    expect(行.every((h) => h.way === "客户" && h.fromUserId === 离职 && h.byUserId === 上级)).toBe(true);
    // 级别交错：两个 S 不会落在同一个人手里
    const 级别of = new Map(cs.map((c, i) => [c.id, 级别[i]]));
    for (const h of 行) expect(ids(h.customerIds).filter((id) => 级别of.get(id) === "S").length).toBeLessThanOrEqual(1);
    for (const c of cs) expect(await 归谁(c.id)).toBe(离职);
    expect(await prisma.auditLog.count({ where: { action: "handover", entityId: 离职 } })).toBe(3);
    expect(await prisma.entNotice.count({ where: { userId: { in: [甲, 乙, 丙] } } })).toBe(3);
  });

  it("候选 1 人 = 全部交给：发一笔「全部」", async () => {
    await 建客户(离职); await 建客户(离职);
    await 停();
    当(上级);
    expect(await 交接平均(离职, [甲])).toMatchObject({ ok: true });
    const 行 = await 待确认们();
    expect(行).toHaveLength(1);
    expect(行[0].way).toBe("全部");
    expect(行[0].toUserId).toBe(甲);
  });

  it("T-0877 线索去哪：勾 1 位跟着整包走；勾 1 位但有单条在等、勾 2 位、勾 3 位都只发客户类（线索留下）", async () => {
    const cs = [];
    for (let i = 0; i < 4; i++) cs.push(await 建客户(离职));
    await prisma.lead.create({ data: { name: "虚构线索", ownerId: 离职 } });
    await 停();
    当(上级);
    const 发 = async (接手: string[]) => {
      expect(await 交接平均(离职, 接手)).toMatchObject({ ok: true });
      const 行 = (await 待确认们()).filter((h) => 接手.includes(h.toUserId));
      await prisma.entHandover.deleteMany({ where: { id: { in: 行.map((h) => h.id) } } });
      return 行.map((h) => [h.way, (JSON.parse(h.counts) as { 线索?: number }).线索 ?? 0]);
    };
    expect(await 发([甲])).toEqual([["全部", 1]]);
    expect(await 发([甲, 乙])).toEqual([["客户", 0], ["客户", 0]]);
    expect(await 发([甲, 乙, 丙])).toEqual([["客户", 0], ["客户", 0], ["客户", 0]]);
    expect(await 交接客户(离职, cs[0].id, 丙)).toMatchObject({ ok: true });
    expect(await 发([甲])).toEqual([["客户", 0]]);
  });

  it("候选 0 人 / 空名单：不发", async () => {
    await 建客户(离职);
    await 停();
    当(上级);
    expect(await 交接平均(离职, [])).toMatchObject({ ok: false });
    expect(await 待确认们()).toHaveLength(0);
  });

  it("非候选接手人（停用、只读、没业务角色、离职者自己）：服务端整批拒，一笔不发", async () => {
    await 建客户(离职); await 建客户(离职);
    await 停();
    当(上级);
    for (const 坏 of [只读, 没角色, 离职]) {
      expect(await 交接平均(离职, [甲, 坏])).toMatchObject({ ok: false });
    }
    await prisma.user.update({ where: { id: 乙 }, data: { active: false } });
    expect(await 交接平均(离职, [甲, 乙])).toMatchObject({ ok: false });
    expect(await 待确认们()).toHaveLength(0);
  });

  it("没资格的人办不了：别的销售 / 只读 FORBIDDEN", async () => {
    await 建客户(离职);
    await 停();
    for (const [id, role] of [[丙, "SALES"], [只读, "ADMIN"]] as const) {
      当(id, role);
      await expect(交接平均(离职, [甲, 乙])).rejects.toThrow("FORBIDDEN");
    }
  });

  it("已单独指定（排除）的、已在等确认的客户不参与", async () => {
    const cs = [];
    for (let i = 0; i < 6; i++) cs.push(await 建客户(离职, "A"));
    await 停();
    当(上级);
    expect(await 交接客户(离职, cs[0].id, 丙)).toMatchObject({ ok: true }); // 已经在等确认
    const r = await 交接平均(离职, [甲, 乙], [cs[1].id]); // 前端说 cs[1] 单独指定
    expect(r).toMatchObject({ ok: true });
    const 行 = (await 待确认们()).filter((h) => [甲, 乙].includes(h.toUserId));
    const 分到 = 行.flatMap((h) => ids(h.customerIds));
    expect(分到.sort()).toEqual([cs[2].id, cs[3].id, cs[4].id, cs[5].id].sort());
    expect(行.map((h) => ids(h.customerIds).length)).toEqual([2, 2]);
  });

  it("已有「全部交给」在等：整批不发", async () => {
    await 建客户(离职); await 建客户(离职);
    await 停();
    当(上级);
    expect(await 交接全部(离职, 丙)).toMatchObject({ ok: true });
    const 前 = (await 待确认们()).length;
    expect(await 交接平均(离职, [甲, 乙])).toMatchObject({ ok: false });
    expect(await 待确认们()).toHaveLength(前);
  });

  it("事务中途失败：整批回滚，一笔不留", async () => {
    for (let i = 0; i < 4; i++) await 建客户(离职);
    await 停();
    当(上级);
    // 用库里的触发器让给「丙」的那一笔写不进去（前两笔已写）：整批要回滚
    await prisma.$executeRawUnsafe(`CREATE TRIGGER e805_boom BEFORE INSERT ON EntHandover WHEN NEW.toUserId = '${丙}' BEGIN SELECT RAISE(ABORT, 'boom'); END`);
    try {
      await expect(交接平均(离职, [甲, 乙, 丙])).rejects.toThrow();
    } finally {
      await prisma.$executeRawUnsafe("DROP TRIGGER IF EXISTS e805_boom");
    }
    expect(await 待确认们()).toHaveLength(0);
  });
});

describe("看板：客户级别", () => {
  it("读出来的客户带级别，没填没有这个字段", async () => {
    const a = await 建客户(离职, "S");
    const b = await 建客户(离职);
    await 停();
    当(上级);
    const 们 = await 读离职交接({ id: 上级, role: "SALES" });
    const 客 = 们.find((p) => p.id === 离职)!.客户;
    expect(客.find((c) => c.id === a.id)?.级别).toBe("S");
    expect(客.find((c) => c.id === b.id)).not.toHaveProperty("级别");
  });
});
