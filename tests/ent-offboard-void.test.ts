/**
 * T-1220：停用成员时没确认的客户转让一起了结，该知道的人收到通知。
 * 离职交接发起时同一客户旧的待确认转让先了结；停用后直属上级（停用了往上找一级，都没有 = 系统管理员）收一条。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

// 确认交接读完那一行之后、进事务之前插一脚：模拟两个人同时点
const 插 = vi.hoisted(() => ({ 做: null as null | (() => Promise<unknown>) }));
vi.mock("@/lib/project-core/org-rules-store", async (原) => {
  const m = await 原<typeof import("@/lib/project-core/org-rules-store")>();
  return { ...m, 生效组织规则: async (...a: Parameters<typeof m.生效组织规则>) => { const f = 插.做; 插.做 = null; if (f) await f(); return m.生效组织规则(...a); } };
});
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { deactivateUser } from "@/app/(app)/settings/actions";
import { 停用清点 } from "@/app/(app)/settings/member-status-actions";
import { 发起交一位客户, 读离职交接 } from "@/lib/enterprise/offboard-handover";
import { 离职交接等谁 } from "@/lib/enterprise/handover-waiting";
import { 挂移交 } from "@/lib/enterprise/transfer-recheck";
import { 了结 } from "@/lib/enterprise/handover-db";
import { 确认交接, 拒收交接, 待确认的交接 } from "@/app/(app)/customers/handover-actions";

let 系统: string, 总上级: string, 上级: string, 离职: string, 接手: string;
let 号 = 0;
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role, name: id }; };
const 建人 = async (email: string, bizRole: string, managerId: string | null = null, role = "SALES") => {
  const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole, managerId } });
  return id;
};
const 建客户 = (salesOwnerId: string) =>
  prisma.customer.create({ data: { name: `客户${++号}`, phone: `1390000${String(号).padStart(4, "0")}`, salesOwnerId, followStatus: "待跟进" } });
const 挂 = async (from: string, to: string, ids: string[]) =>
  (await prisma.entHandover.create({ data: { kind: "转让", fromUserId: from, toUserId: to, byUserId: from, customerIds: JSON.stringify(ids), counts: JSON.stringify({ 客户: ids.length }) } })).id;
const 状态 = async (id: string) => (await prisma.entHandover.findUniqueOrThrow({ where: { id } })).status;
const 通知 = async (userId: string) => (await prisma.entNotice.findMany({ where: { userId }, orderBy: { createdAt: "asc" } })).map((n) => ({ title: n.title, link: n.link }));
const 停 = async (id: string) => { 当(系统, "ADMIN"); return deactivateUser(id, ""); };

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  号 = 0;
  系统 = await 建人("sys", "director", null, "ADMIN");
  总上级 = await 建人("boss", "sales_mgr");
  上级 = await 建人("mgr", "sales_mgr", 总上级);
  离职 = await 建人("leaver", "sales", 上级);
  接手 = await 建人("taker", "sales", 上级);
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("停用时没确认的转让", () => {
  it("转给 TA 的：作废、客户仍归原负责人、发起人收到通知；确认框数得出笔数", async () => {
    const c = await 建客户(接手);
    const h = await 挂(接手, 离职, [c.id]);
    当(系统, "ADMIN");
    expect(await 停用清点(离职)).toMatchObject({ ok: true, 作废转让: [h] });
    expect(await 停(离职)).toEqual({ ok: true });
    expect(await 状态(h)).toBe("已作废");
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: c.id } })).salesOwnerId).toBe(接手);
    expect((await 通知(接手)).map((n) => n.title)).toEqual(["leaver已停用，这笔转让已作废，请另选接手人"]);
  });

  it("TA 名下正转给别人的：作废、接手人的卡消失，交接页那一行带出原接手人", async () => {
    const c = await 建客户(离职);
    const h = await 挂(离职, 接手, [c.id]);
    当(接手);
    expect((await 待确认的交接()).等我确认).toHaveLength(1);
    await 停(离职);
    当(接手);
    expect((await 待确认的交接()).等我确认).toEqual([]);
    expect(await 状态(h)).toBe("已作废");
    expect(await prisma.entHandover.count({ where: { status: "待确认" } })).toBe(0);
    expect((await 通知(接手)).map((n) => n.title)).toEqual(["leaver已停用，发给你的转让已作废"]);
    当(上级);
    const 看板 = await 读离职交接({ id: 上级, role: "SALES" });
    expect(看板[0].客户).toMatchObject([{ id: c.id, 原接手: 接手 }]);
  });

  it("离职交接发起时同一客户还有旧转让：先了结旧的，只剩一笔待确认，余下的客户照旧等确认", async () => {
    const c = await 建客户(离职), d = await 建客户(离职);
    await prisma.user.update({ where: { id: 离职 }, data: { active: false } }); // 历史上已挂着的旧转让
    const 旧 = await 挂(离职, 接手, [c.id, d.id]);
    当(上级);
    expect(await 发起交一位客户({ id: 上级, role: "SALES" }, 离职, c.id, 接手)).toMatchObject({ ok: true });
    const 待 = await prisma.entHandover.findMany({ where: { status: "待确认" }, select: { kind: true, customerIds: true } });
    expect(待.sort((a, b) => a.kind.localeCompare(b.kind))).toEqual([
      { kind: "离职", customerIds: JSON.stringify([c.id]) },
      { kind: "转让", customerIds: JSON.stringify([d.id]) },
    ].sort((a, b) => a.kind.localeCompare(b.kind)));
    expect(await 状态(旧)).toBe("待确认");
    await 发起交一位客户({ id: 上级, role: "SALES" }, 离职, d.id, 接手);
    expect(await 状态(旧)).toBe("已作废");
  });

  it("旧转让被去掉一位的同时接手人点确认：按当下名单转，去掉的那位不归他", async () => {
    const c = await 建客户(离职), d = await 建客户(离职);
    const 新接手 = await 建人("taker2", "sales", 上级);
    await prisma.user.update({ where: { id: 离职 }, data: { active: false } });
    const 旧 = await 挂(离职, 接手, [c.id, d.id]);
    let 发起了: unknown = null;
    插.做 = async () => { 发起了 = await 发起交一位客户({ id: 上级, role: "SALES" }, 离职, c.id, 新接手); };
    当(接手);
    expect(await 确认交接(旧)).toMatchObject({ ok: true, 客户: 1 });
    expect(发起了).toMatchObject({ ok: true });
    const 归 = async (id: string) => (await prisma.customer.findUniqueOrThrow({ where: { id } })).salesOwnerId;
    expect(await 归(d.id)).toBe(接手);
    expect(await 归(c.id)).toBe(离职);
  });

  it("停用和接手人点确认同时发生：只成一个", async () => {
    const c = await 建客户(接手);
    const h = await 挂(接手, 离职, [c.id]);
    const [, 确认了] = await Promise.all([停(离职), 了结(prisma, h, "已确认", { id: 离职, role: "SALES" })]);
    expect(await 状态(h)).toBe(确认了 ? "已确认" : "已作废");
    expect((await 通知(接手)).filter((n) => n.title.includes("作废"))).toHaveLength(确认了 ? 0 : 1);
  });

  it("接手人刚被停用：新的转让发不出去", async () => {
    const c = await 建客户(接手);
    await 停(离职);
    expect(await 挂移交(接手, [{ id: c.id, salesOwnerId: 接手 }], 离职, null)).toMatchObject({ ok: false });
    expect(await prisma.entHandover.count()).toBe(0);
  });
});

describe("停用后直属上级收一条", () => {
  const 待交接 = { title: "leaver已停用，名下 1 位客户等交接", link: "/projects/handover" };

  it("连点两次、两人同时停用都只有一条", async () => {
    await 建客户(离职);
    await Promise.all([停(离职), 停(离职)]);
    await 停(离职);
    expect(await 通知(上级)).toEqual([待交接]);
    expect(await prisma.auditLog.count({ where: { action: "deactivate" } })).toBe(1);
  });

  /** 收到通知的人，打开交接页（交接页自己的查询）得看得到这位离职成员 */
  const 查得到 = async (id: string) => {
    const u = await prisma.user.findUniqueOrThrow({ where: { id }, select: { role: true } });
    return (await 读离职交接({ id, role: u.role })).some((p) => p.id === 离职);
  };
  const 收到的人 = async () => (await prisma.entNotice.findMany({ where: { title: 待交接.title }, select: { userId: true } })).map((n) => n.userId).sort();
  const 停后核 = async (应收: () => string) => {
    await 建客户(离职);
    await 停(离职);
    expect(await 收到的人()).toEqual([应收()]);
    for (const u of await 收到的人()) expect(await 查得到(u)).toBe(true);
  };
  let 另: string;
  const 另一位管理员 = async () => { 另 = await 建人("sys2", "director", null, "ADMIN"); };

  it("上级在用：只发给直属上级，TA 打开交接页办得了", async () => {
    await 另一位管理员();
    await 停后核(() => 上级);
  });

  it("上级停用：直接给总管理，不发给打开看不到人的隔级上级", async () => {
    await 另一位管理员();
    await prisma.user.update({ where: { id: 上级 }, data: { active: false } });
    await 停后核(() => 另);
    expect(await 查得到(总上级)).toBe(false);
  });

  it("没有上级：给总管理（操作人自己不发）", async () => {
    await 另一位管理员();
    await prisma.entMember.update({ where: { userId: 离职 }, data: { managerId: null } });
    await 停后核(() => 另);
  });

  it("上级在用但没设业务角色（交接页办不了）：给总管理", async () => {
    await 另一位管理员();
    await prisma.entMember.delete({ where: { userId: 上级 } });
    await 停后核(() => 另);
  });
});

describe("先停下属、后停上级（T-1223）", () => {
  const 标题 = "leaver已停用，名下 1 位客户等交接";
  const 条数 = (userId: string) => prisma.entNotice.count({ where: { userId, title: 标题 } });
  let 另: string;
  beforeEach(async () => { 另 = await 建人("sys2", "director", null, "ADMIN"); await 建客户(离职); });

  it("下属那条补给总管理，再走一遍也只有一条", async () => {
    await 停(离职);
    expect(await 条数(另)).toBe(0);
    await 停(上级);
    expect(await 条数(另)).toBe(1);
    await prisma.user.update({ where: { id: 上级 }, data: { active: true } });
    await 停(上级);
    expect(await 条数(另)).toBe(1);
    expect(await 条数(系统)).toBe(0);
    expect(await 条数(总上级)).toBe(0);
  });

  it("总管理当时就收到过的不重发；已经交完的不发", async () => {
    await prisma.entMember.update({ where: { userId: 上级 }, data: { bizRole: "" } }); // 上级办不了：停下属时就给了总管理
    await 停(离职);
    await 停(上级);
    expect(await 条数(另)).toBe(1);
    await prisma.entNotice.deleteMany();
    await prisma.user.update({ where: { id: 上级 }, data: { active: true } });
    await prisma.customer.updateMany({ where: { salesOwnerId: 离职 }, data: { salesOwnerId: 接手 } });
    await 停(上级);
    expect(await 条数(另)).toBe(0);
  });
});

describe("上级停用时的补发：谁来停都发得出（T-1218 修一）", () => {
  const 标题 = "leaver已停用，名下 1 位客户等交接";
  const 条数 = (userId: string) => prisma.entNotice.count({ where: { userId, title: 标题 } });

  it("全公司只有一位总管理、又是本人停的：也发给本人", async () => {
    await 建客户(离职);
    await 停(离职);
    await 停(上级);
    expect(await 条数(系统)).toBe(1);
  });

  it("上级（不是总管理）来停下级主管：那位主管手下的待交接照样补发", async () => {
    const 另 = await 建人("sys2", "director", null, "ADMIN");
    await 建客户(离职);
    await 停(离职);
    当(总上级);
    expect(await deactivateUser(上级, "")).toEqual({ ok: true });
    expect(await 条数(另)).toBe(1);
  });
});

describe("默认接手人只认这次停用作废的（T-1220 可另开单 2）", () => {
  it("恢复后再停用、这次没有转让：不带出上一次的", async () => {
    const c = await 建客户(离职);
    await 挂(离职, 接手, [c.id]);
    await 停(离职);
    await prisma.user.update({ where: { id: 离职 }, data: { active: true } });
    await 停(离职);
    当(上级);
    expect((await 读离职交接({ id: 上级, role: "SALES" }))[0].客户[0].原接手 ?? null).toBeNull();
    当(接手);
    expect((await 待确认的交接()).我发起的).toEqual([]);
  });
});

describe("含几位客户的旧转让里有几位作废了：写到名字（T-1226）", () => {
  it("待确认行的位数和名单是现在真会转的；回执和通知点得出少了哪几位", async () => {
    const c = await 建客户(离职), d = await 建客户(离职), e = await 建客户(离职);
    const 新接手 = await 建人("taker2", "sales", 上级);
    await prisma.user.update({ where: { id: 离职 }, data: { active: false } });
    const 旧 = await 挂(离职, 接手, [c.id, d.id, e.id]);
    当(上级);
    await 发起交一位客户({ id: 上级, role: "SALES" }, 离职, c.id, 新接手);
    await prisma.customer.update({ where: { id: e.id }, data: { salesOwnerId: 上级 } }); // 名单里还有、但已换了负责人
    const 通 = await prisma.entNotice.findFirstOrThrow({ where: { userId: 接手, title: { contains: "已作废" } } });
    expect(通.body).toContain(c.name);
    当(接手);
    const 行 = (await 待确认的交接()).等我确认[0];
    expect([行.客户总数, 行.客户]).toEqual([1, [d.name]]);
    const r = await 确认交接(旧);
    expect(r).toMatchObject({ ok: true, 客户: 1, 现名单: [d.name] });
    const 说 = r.ok ? r.说 : "";
    expect(说).toContain("原来这笔是 3 位客户，少转了 2 位");
    expect(说).toContain(c.name);
    expect(说).toContain(e.name);
    expect(说).not.toContain(d.name);
  });
});

describe("离职交接的几句提示", () => {
  const 看 = async () => (await (当(上级), 读离职交接({ id: 上级, role: "SALES" })))[0];
  const 交 = async (c: string, to: string) => {
    当(上级);
    expect(await 发起交一位客户({ id: 上级, role: "SALES" }, 离职, c, to)).toMatchObject({ ok: true });
    return (await prisma.entHandover.findFirstOrThrow({ where: { kind: "离职", status: "待确认", toUserId: to } })).id;
  };

  it("等确认期间详情页拿得到接手人名字；没在交的客户没有", async () => {
    const [a, b] = [await 建客户(离职), await 建客户(离职)];
    await 停(离职);
    expect(await 离职交接等谁(a.id, 离职)).toBeNull();
    await 交(a.id, 接手);
    expect(await 离职交接等谁(a.id, 离职)).toBe("taker");
    expect(await 离职交接等谁(b.id, 离职)).toBeNull();
  });

  it("原定接手人写在行上；他拒收过就不预填、卡上留「拒收过」，交给别人确认后消失", async () => {
    const [a, b] = [await 建客户(离职), await 建客户(离职)];
    await 挂(离职, 接手, [a.id]);
    await 停(离职);
    let 卡 = await 看();
    expect(卡.拒收过).toBeUndefined();
    expect(卡.客户.find((c) => c.id === a.id)).toMatchObject({ 原接手: 接手, 原定: "taker" });
    expect(卡.客户.find((c) => c.id === b.id)?.原定).toBeUndefined();

    const h = await 交(a.id, 接手);
    当(接手);
    expect(await 拒收交接(h, "手上客户太多")).toMatchObject({ ok: true });
    卡 = await 看();
    expect(卡.拒收过).toEqual(["taker"]);
    const 行 = 卡.客户.find((c) => c.id === a.id)!;
    expect(行.原接手).toBeUndefined();
    expect(行.原定).toBe("taker");

    const h2 = await 交(a.id, 总上级);
    expect((await 看()).拒收过).toEqual(["taker"]); // 重新交出去、还没确认：照旧留着
    当(总上级);
    expect(await 确认交接(h2)).toMatchObject({ ok: true });
    卡 = await 看();
    expect(卡.客户.map((c) => c.id)).toEqual([b.id]);
    expect(卡.拒收过).toBeUndefined();
  });
});
