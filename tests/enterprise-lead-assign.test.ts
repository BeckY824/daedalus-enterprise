/**
 * 企业版线索分配（lib/enterprise/lead-assign.ts + leads/assign-actions.ts）。
 * 钉的是：规则关着一律拒；老板 / 总管理员 / 市场管理能分，别人不能；只能分给销售、业务线要对得上；
 * 配额按月数、满了分不进去、不算数的不占配额；自动分配只挑填了配额（不是 0）的人，没填的手动分不限；直属 / 虚线上级能设配额，别人不能；
 * 分出去以后原负责人仍能看到转化情况；营销企划算不算数走 Setting 留的口子。
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "a@x", role: "ADMIN", title: "", avatar: null },
  企业版: true,
}));
// 这份测的是老线索表（Lead）的规则：企业版那一道「老线索入口一进门拦」（审核 11-18 权限 P1-9）在这里放开，只测后面的逻辑
vi.mock("@/lib/enterprise/project-only", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/project-only")>();
  return { ...m, 只用项目挡老入口: async (类: Parameters<typeof m.只用项目挡老入口>[0]) => (类 === "线索" ? null : m.只用项目挡老入口(类)) };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => mocks.企业版 }));

import { prisma } from "@/lib/prisma";
import { setSetting } from "@/lib/settings";
import { resetDb } from "./reset";
import { 改权限key } from "@/lib/enterprise/edit-perm-table";
import { 分配线索, 设配额, 我分出去的线索, 本月分配情况, 自动分配线索, 批量自动分配, 设自动分配参与, 读不设配额, 设不设配额, 项目分配线, 设线部门, 读线部门设置 } from "@/app/(app)/leads/assign-actions";
import { 线部门key } from "@/lib/enterprise/assign-line";
import { getSetting } from "@/lib/settings";
import { 企划线索计数key, 月份, 月初of, 计不计数, 满了, 有配额, 挑接手人, 挑的理由, 自动分配不参与key, 认参与状态, 不设配额key, 自动候选人们 } from "@/lib/enterprise/lead-assign";
import { 建组织 } from "@/lib/project-core/org-core";
import { 规则 } from "@/lib/enterprise/rules";
import { saveLead } from "@/app/(app)/leads/actions";
import { 改项目 } from "@/lib/project/db";
import { 进公海关待办尾 } from "@/lib/project-core/pool-rules";
import { 存组织规则 } from "@/lib/project-core/org-rules-store";
import { 合上改动, 默认组织规则 } from "@/lib/project-core/org-rules";

/** 这个人收到的「待分配」站内提醒（铃铛 + 飞书，11-21 起不再写 Setting 快照） */
const 读满额提醒 = (userId: string) => prisma.entNotice.findMany({ where: { userId, kind: "待分配" }, orderBy: { createdAt: "desc" }, select: { title: true, body: true } });
let 老板: string, 总管: string, 市场: string, 销售经理: string, 内贸: string, 外贸: string, 两边: string, 虚线经理: string, 渠道: string;

const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role }; };
const 开 = (on = true) => setSetting(规则.线索分配.key, on);
const 建线索 = async (name: string, ownerId: string | null = 市场) => (await prisma.lead.create({ data: { name, ownerId } })).id;
const 负责人 = async (id: string) => (await prisma.lead.findUniqueOrThrow({ where: { id } })).ownerId;
/** 直接写配额（null = 清空），不走权限 */
const 配 = (userId: string, quota: number | null) =>
  quota === null
    ? prisma.entLeadQuota.deleteMany({ where: { userId } })
    : prisma.entLeadQuota.upsert({ where: { userId }, create: { userId, quota, setById: 老板 }, update: { quota } });

beforeEach(async () => {
  await resetDb();
  mocks.企业版 = true;
  const 人 = async (email: string, name: string, role = "SALES") => (await prisma.user.create({ data: { email, name, title: "", role, password: "x" } })).id;
  老板 = await 人("boss", "老板", "ADMIN");
  总管 = await 人("dir", "总管");
  市场 = await 人("mkt", "市场小李");
  销售经理 = await 人("smgr", "销售经理");
  虚线经理 = await 人("dmgr", "虚线经理");
  内贸 = await 人("in", "内贸小王");
  外贸 = await 人("out", "外贸小张");
  两边 = await 人("both", "两边小赵");
  渠道 = await 人("cs", "渠道");
  await prisma.entMember.createMany({
    data: [
      // 11-01：权限只认业务角色，老板也要设成总管理（账号是管理员不算）
      { userId: 老板, bizRole: "director" },
      { userId: 总管, bizRole: "director" },
      { userId: 市场, bizRole: "marketing_mgr" },
      { userId: 销售经理, bizRole: "sales_mgr" },
      { userId: 虚线经理, bizRole: "sales_mgr" },
      { userId: 内贸, bizRole: "sales", line: "内贸", managerId: 销售经理 },
      { userId: 外贸, bizRole: "sales", line: "外贸", managerId: 销售经理, dottedManagerId: 虚线经理 },
      { userId: 两边, bizRole: "sales" },
      { userId: 渠道, bizRole: "channel_ops" },
    ],
  });
  当(老板, "ADMIN");
  // 11-01 起「不设配额」没存 = 开（A10 / A11）。这个文件大半钉的是按配额分的老规矩，先显式关上；默认开着的样子见「不设配额」那两组
  await setSetting(不设配额key, false);
  // 1212A-70h：不统一补内贸线（会把专测「没设线」的「两边」和管理补错）；要线的人在上面显式给
});

describe("纯函数", () => {
  it("月份按业务钟、补零：本机版看本机时间，企业版看北京时间（不看服务器 TZ）", () => {
    expect(月份(new Date(2026, 0, 31, 23, 59))).toBe("2026-01");
    expect(月份(new Date(2026, 1, 1, 0, 0))).toBe("2026-02");
    const 原 = process.env.CRM_ENTERPRISE;
    process.env.CRM_ENTERPRISE = "1";
    try {
      // 北京 2 月 1 日 00:30 = UTC 1 月 31 日 16:30；北京 1 月 31 日 23:59 = UTC 15:59
      expect(月份(new Date("2026-01-31T16:30:00Z"))).toBe("2026-02");
      expect(月份(new Date("2026-01-31T15:59:00Z"))).toBe("2026-01");
    } finally {
      if (原 === undefined) delete process.env.CRM_ENTERPRISE;
      else process.env.CRM_ENTERPRISE = 原;
    }
  });

  it("跨年：北京 12-31 23:59 → 01-01 00:01，月份年份进位、月初跟着换格；月初of 传「YYYY-MM」= 那一格的北京月初", () => {
    const 原 = process.env.CRM_ENTERPRISE;
    process.env.CRM_ENTERPRISE = "1";
    try {
      const 前 = new Date("2026-12-31T23:59:00+08:00");
      const 后 = new Date("2027-01-01T00:01:00+08:00");
      expect(月份(前)).toBe("2026-12");
      expect(月份(后)).toBe("2027-01");
      expect(月初of(前).toISOString()).toBe("2026-11-30T16:00:00.000Z");
      expect(月初of(后).toISOString()).toBe("2026-12-31T16:00:00.000Z");
      // 传格子：和 月份(后) 同一格，不看 new Date()
      expect(月初of(月份(后)).getTime()).toBe(月初of(后).getTime());
      expect(月初of("2026-12").toISOString()).toBe("2026-11-30T16:00:00.000Z");
    } finally {
      if (原 === undefined) delete process.env.CRM_ENTERPRISE;
      else process.env.CRM_ENTERPRISE = 原;
    }
  });
  it("营销企划算不算数：没设 = 算，设了听设置；营销线索总算", () => {
    expect(计不计数("营销企划", null)).toBe(true);
    expect(计不计数("营销企划", false)).toBe(false);
    expect(计不计数("营销", false)).toBe(true);
  });
  it("手动分：配额 null = 不限", () => {
    expect(满了(999, null)).toBe(false);
    expect(满了(3, 3)).toBe(true);
    expect(满了(2, 3)).toBe(false);
  });
  it("自动分配：没填、0 都不算有配额（10-25 没填的不参与）", () => {
    expect(有配额(null)).toBe(false);
    expect(有配额(0)).toBe(false);
    expect(有配额(1)).toBe(true);
  });
});

describe("挑接手人（自动分配）", () => {
  const 时 = (n: number) => new Date(2026, 0, n);
  const 候 = [
    { userId: "b", 已分: 1, 配额: 5, 进池: 时(1) },
    { userId: "c", 已分: 0, 配额: 5, 进池: 时(3) },
    { userId: "a", 已分: 0, 配额: 5, 进池: 时(2) },
    { userId: "f", 已分: 0, 配额: 1, 进池: 时(1) },
  ];
  it("本月已分 / 配额比例最低的；比例一样给最早进池的", () => {
    expect(挑接手人(候, new Set(), true)).toBe("f");
    expect(挑接手人(候, new Set(["f"]), true)).toBe("a");
  });
  it("不参与的、分满的跳过；这一条不算数时不看满没满", () => {
    const 满 = [{ userId: "m", 已分: 3, 配额: 3, 进池: 时(1) }, { userId: "n", 已分: 4, 配额: 5, 进池: 时(2) }];
    expect(挑接手人(候, new Set(["a", "f"]), true)).toBe("c");
    expect(挑接手人(满, new Set(), true)).toBe("n");
    // 不算数：满了的也能挑，但比例 3/3 高过 4/5，只剩他一个时才轮到
    expect(挑接手人(满, new Set(), false)).toBe("n");
    expect(挑接手人(满, new Set(["n"]), false)).toBe("m");
  });
  it("比的是比例不是条数：2/10 比 1/2 先；3/9 和 1/3 算一样，按进池", () => {
    expect(挑接手人([{ userId: "q", 已分: 1, 配额: 2, 进池: 时(1) }, { userId: "p", 已分: 2, 配额: 10, 进池: 时(2) }], new Set(), true)).toBe("p");
    expect(挑接手人([{ userId: "s", 已分: 3, 配额: 9, 进池: 时(2) }, { userId: "t", 已分: 1, 配额: 3, 进池: 时(1) }], new Set(), true)).toBe("t");
  });
  it("没填配额、配额 0 的不挑，这一条不算数也不挑", () => {
    const 没额 = [
      { userId: "x", 已分: 0, 配额: null, 进池: 时(1) },
      { userId: "y", 已分: 0, 配额: 0, 进池: 时(1) },
      { userId: "z", 已分: 3, 配额: 9, 进池: 时(5) },
    ];
    expect(挑接手人(没额, new Set(), true)).toBe("z");
    expect(挑接手人(没额, new Set(), false)).toBe("z");
    expect(挑接手人(没额.slice(0, 2), new Set(), false)).toBeNull();
  });
  it("进池时间也一样按 id；没人可挑 = null", () => {
    expect(挑接手人([{ userId: "y", 已分: 0, 配额: 2, 进池: 时(1) }, { userId: "x", 已分: 0, 配额: 2, 进池: 时(1) }], new Set(), true)).toBe("x");
    expect(挑接手人(候, new Set(["a", "b", "c", "f"]), true)).toBeNull();
  });
});

describe("自动分配线索", () => {
  beforeEach(async () => {
    await 开();
    // 进池先后：销售经理、虚线经理、内贸、外贸、两边
    for (const [i, id] of [销售经理, 虚线经理, 内贸, 外贸, 两边].entries()) await prisma.user.update({ where: { id }, data: { createdAt: new Date(2026, 0, i + 1) } });
    await setSetting(自动分配不参与key, [销售经理, 虚线经理]);
    // 没填配额的不参与自动分配：默认每人填 10 条，各条用例再改
    for (const id of [销售经理, 虚线经理, 内贸, 外贸, 两边]) await 配(id, 10);
    当(市场);
  });

  it("挑本月已分最少的、业务线对得上的；走正常分配留记录", async () => {
    await 分配线索({ leadId: await 建线索("先给内贸"), toUserId: 内贸 });
    const L = await 建线索("L");
    const r = await 自动分配线索(L);
    // 内贸已分 1；外贸、两边都是 0，外贸进池早
    expect(r).toMatchObject({ ok: true, toUserId: 外贸, 接手人: "外贸小张", 已分: 1, 配额: 10 });
    expect(r.ok && r.为什么).toMatch(/本月已分 \/ 配额比例最低（0\/10，和 1 人并列/);
    expect(await 负责人(L)).toBe(外贸);
    expect(await prisma.entLeadAssign.count({ where: { leadId: L, toUserId: 外贸, byUserId: 市场, counted: true } })).toBe(1);
    // 分配方式（10-27）：自动分的记「自动分配」，手动分的记「指定分配」；叫法跟着字典改名走
    expect((await prisma.entLeadAssign.findFirstOrThrow({ where: { leadId: L } })).way).toBe("自动分配");
    expect((await prisma.entLeadAssign.findFirstOrThrow({ where: { toUserId: 内贸 } })).way).toBe("指定分配");
    await prisma.entDictItem.update({ where: { id: "dict-assign-1" }, data: { name: "系统派单" } });
    // 走内贸线：外贸对不上，两边 0 条
    expect(await 自动分配线索(await 建线索("M"), { line: "内贸" })).toMatchObject({ ok: true, toUserId: 两边 });
    expect((await prisma.entLeadAssign.findFirstOrThrow({ where: { toUserId: 两边 } })).way).toBe("系统派单");
  });

  it("分满的跳过；都满了报没人能接，线索不动", async () => {
    await 配(内贸, 0);
    await 配(外贸, 0);
    await 配(两边, 1);
    expect(await 自动分配线索(await 建线索("L"))).toMatchObject({ ok: true, toUserId: 两边 });
    const N = await 建线索("N");
    expect(await 自动分配线索(N)).toMatchObject({ ok: false, error: expect.stringMatching(/^都已满额/) });
    expect(await 负责人(N)).toBe(市场);
    // 营销企划设成不算数：不看满没满，但配额 0 的照样不挑
    await setSetting(企划线索计数key, false);
    const 企划 = await 自动分配线索(N, { kind: "营销企划" });
    expect(企划).toMatchObject({ ok: true, toUserId: 两边, 已分: 1, 配额: 1 });
    expect(企划.ok && 企划.为什么).toMatch(/不占配额/);
  });

  it("都不参与：说清不是满额", async () => {
    await setSetting(自动分配不参与key, [销售经理, 虚线经理, 内贸, 外贸, 两边]);
    expect(await 自动分配线索(await 建线索("L"))).toMatchObject({ ok: false, error: expect.stringMatching(/^没有能接的人：都不参与/) });
  });

  it("三种配额：没填不参与、0 不分、填了数字分到数字为止；手动分不受影响", async () => {
    await 配(内贸, null); // 没填
    await 配(外贸, 0);
    await 配(两边, 2);
    const 分到 = [];
    for (const n of ["一", "二"]) {
      const r = await 自动分配线索(await 建线索(n));
      分到.push(r.ok ? r.toUserId : r.error);
    }
    expect(分到).toEqual([两边, 两边]);
    // 两边满了：外贸填了 0，算填了配额 →「都已满额」
    const 三 = await 建线索("三");
    expect(await 自动分配线索(三)).toMatchObject({ ok: false, error: expect.stringMatching(/^都已满额/) });
    expect(await 负责人(三)).toBe(市场);
    expect(await prisma.entLeadAssign.count({ where: { toUserId: { in: [内贸, 外贸] } } })).toBe(0);
    // 没填配额的手动分不限
    expect(await 分配线索({ leadId: 三, toUserId: 内贸 })).toEqual({ ok: true });
  });

  it("参与的人都没填配额：说清是没填配额，不是满额", async () => {
    for (const id of [内贸, 外贸, 两边]) await 配(id, null);
    const L = await 建线索("L");
    expect(await 自动分配线索(L)).toMatchObject({ ok: false, error: expect.stringMatching(/^没有能接的人：没填配额，不参与自动分配/) });
    expect(await 批量自动分配([L])).toMatchObject({ ok: true, 结果: [{ ok: false, error: expect.stringContaining("没填配额") }] });
    expect(await 负责人(L)).toBe(市场);
    // 有人填了数字，就分给他
    await 配(外贸, 1);
    expect(await 自动分配线索(L)).toMatchObject({ ok: true, toUserId: 外贸, 配额: 1 });
  });

  it("结果带接手人、分完后的本月已分 / 配额；已转化的不分", async () => {
    await 配(外贸, 3);
    await 分配线索({ leadId: await 建线索("先给内贸"), toUserId: 内贸 });
    await 分配线索({ leadId: await 建线索("先给两边"), toUserId: 两边 });
    expect(await 自动分配线索(await 建线索("L"))).toMatchObject({ ok: true, toUserId: 外贸, 接手人: "外贸小张", 已分: 1, 配额: 3, 为什么: "本月已分 / 配额比例最低（0/3）" });
    const 转了 = await 建线索("转了");
    await prisma.lead.update({ where: { id: 转了 }, data: { status: "已转化" } });
    expect(await 自动分配线索(转了)).toMatchObject({ ok: false, error: expect.stringContaining("已转化") });
  });

  it("批量：一条一条分、轮着给，每条成没成都列出来；空的、超 200 条、不能分配的拒", async () => {
    const ids = [await 建线索("一"), await 建线索("二"), await 建线索("三"), await 建线索("四")];
    await prisma.lead.update({ where: { id: ids[3] }, data: { status: "已转化" } });
    const r = await 批量自动分配([...ids, ids[0], "不存在"]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // 去重；按勾选顺序；内贸、外贸、两边都是 0 条，按进池先后轮一遍
    expect(r.结果.map((x) => [x.name, x.ok ? x.toUserId : x.error.slice(0, 5)])).toEqual([
      ["一", 内贸], ["二", 外贸], ["三", 两边], ["四", "已转化的线"], ["（看不到这条）", "这条线索已"],
    ]);
    expect(r.结果[1]).toMatchObject({ 接手人: "外贸小张", 已分: 1, 配额: 10 });
    expect(await 负责人(ids[2])).toBe(两边);
    expect(await 批量自动分配([])).toMatchObject({ ok: false, error: "先勾选要分的线索" });
    expect(await 批量自动分配(Array.from({ length: 201 }, (_, i) => `x${i}`))).toMatchObject({ ok: false, error: expect.stringContaining("最多") });
    当(内贸);
    expect(await 批量自动分配([ids[0]])).toMatchObject({ ok: false, error: expect.stringMatching(/^只有总管理员、市场管理、销售管理/) });
  });

  it("批量按营销线索分：企划设成不算数时照样看配额、记成营销", async () => {
    await setSetting(企划线索计数key, false);
    for (const id of [内贸, 外贸, 两边]) await 配(id, 0);
    const L = await 建线索("L");
    const r = await 批量自动分配([L]);
    expect(r.ok && r.结果[0]).toMatchObject({ ok: false, error: expect.stringMatching(/^都已满额/) });
    await prisma.entLeadQuota.update({ where: { userId: 两边 }, data: { quota: 1 } });
    expect(await 批量自动分配([L])).toMatchObject({ ok: true, 结果: [{ ok: true, toUserId: 两边 }] });
    expect(await prisma.entLeadAssign.findFirstOrThrow({ where: { leadId: L } })).toMatchObject({ kind: "营销", counted: true });
  });

  it("暂停、禁止的都不再挑；恢复为允许后照常挑；老格式名单里的人读成禁止", async () => {
    当(老板, "ADMIN");
    expect(await 设自动分配参与(内贸, "暂停")).toEqual({ ok: true });
    expect(await 设自动分配参与(外贸, "禁止")).toEqual({ ok: true });
    // 老格式名单（销售经理、虚线经理）改第一下就换成新格式，原来的人照旧禁止
    expect(await getSetting(自动分配不参与key)).toEqual({ [销售经理]: "禁止", [虚线经理]: "禁止", [内贸]: "暂停", [外贸]: "禁止" });
    当(市场);
    expect(await 自动分配线索(await 建线索("L"))).toMatchObject({ toUserId: 两边 });
    当(老板, "ADMIN");
    expect(await 设自动分配参与(内贸, "允许")).toEqual({ ok: true });
    当(市场);
    expect(await 自动分配线索(await 建线索("M"))).toMatchObject({ toUserId: 内贸 });
    // 外贸还是禁止：他 0 条也不挑。内贸暂停期间两边分了 1 条，内贸恢复时按 1 条起算（11-18 第 3 题 B）：
    // M 给内贸（都 1，内贸进池早），N 轮到两边，不会连给内贸
    expect(await 自动分配线索(await 建线索("N"))).toMatchObject({ toUserId: 两边 });
    // 手动分配不受参与状态影响
    expect(await 分配线索({ leadId: await 建线索("手动"), toUserId: 外贸 })).toMatchObject({ ok: true });
  });


  it("两条同时自动分配、都挑中同一个只剩一个名额的人：后到的顺延给下一个，不超配额", async () => {
    await 配(内贸, 1);
    const [A, B] = [await 建线索("A"), await 建线索("B")];
    const rs = await Promise.all([自动分配线索(A), 自动分配线索(B)]);
    // 内贸进池最早、两边都先挑中他；名额只有 1，另一条顺延给外贸
    expect(rs.map((r) => (r.ok ? r.toUserId : r.error)).sort()).toEqual([内贸, 外贸].sort());
    expect(await prisma.entLeadAssign.count({ where: { toUserId: 内贸 } })).toBe(1);
  });

  it("两个人同时手动分给同一个只剩一个名额的人：只进一条，另一条报分满、线索不动", async () => {
    await 配(两边, 1);
    const [A, B] = [await 建线索("A"), await 建线索("B")];
    const rs = await Promise.all([分配线索({ leadId: A, toUserId: 两边 }), 分配线索({ leadId: B, toUserId: 两边 })]);
    expect(rs.filter((r) => r.ok)).toHaveLength(1);
    expect(rs.find((r) => !r.ok)).toMatchObject({ error: expect.stringContaining("分满了") });
    expect(rs.find((r) => !r.ok)).not.toHaveProperty("满");
    expect(await prisma.entLeadAssign.count({ where: { toUserId: 两边 } })).toBe(1);
    expect([await 负责人(A), await 负责人(B)].sort()).toEqual([两边, 市场].sort());
  });

  it("现在的负责人不再分给自己；没设不参与名单 = 人人参与（销售管理除外，11-02 自动分配只给销售）", async () => {
    await setSetting(自动分配不参与key, null);
    const L = await 建线索("L", 销售经理);
    expect(await 自动分配线索(L)).toMatchObject({ ok: true, toUserId: 内贸 });
  });

  it("不能分配的人、规则关着都拒", async () => {
    当(内贸);
    expect(await 自动分配线索(await 建线索("L"))).toMatchObject({ ok: false, error: expect.stringMatching(/^只有总管理员、市场管理、销售管理/) });
    // 11-01 起只认业务角色：销售管理能分（手动指派、自动分配都行）
    当(销售经理);
    expect(await 自动分配线索(await 建线索("销售管理分的"))).toMatchObject({ ok: true });
    当(市场);
    await 开(false);
    expect((await 自动分配线索(await 建线索("M"))).ok).toBe(false);
  });
});

describe("参与自动分配（允许 / 暂停 / 禁止）", () => {
  beforeEach(() => 开());

  it("三态只有总管理员能改（11-01 A9）；销售管理、销售都不能（市场管理只拨暂停 / 允许，见 ent-mkt-pause-assign）；只收能接线索的人、只收三种状态", async () => {
    for (const [who, role] of [[老板, "ADMIN"], [总管, "SALES"]] as const) {
      当(who, role);
      expect(await 设自动分配参与(两边, "暂停")).toEqual({ ok: true });
      expect(await getSetting(自动分配不参与key)).toEqual({ [两边]: "暂停" });
      expect(await 设自动分配参与(两边, "禁止")).toEqual({ ok: true });
      expect(await getSetting(自动分配不参与key)).toEqual({ [两边]: "禁止" });
      expect(await 设自动分配参与(两边, "允许")).toEqual({ ok: true });
      expect(await getSetting(自动分配不参与key)).toEqual({});
    }
    for (const who of [销售经理, 虚线经理, 内贸]) {
      当(who);
      expect(await 设自动分配参与(两边, "暂停")).toMatchObject({ ok: false, error: expect.stringMatching(/^只有系统管理员、市场管理能改销售的参与状态/) });
    }
    当(市场);
    expect(await 设自动分配参与(两边, "禁止")).toMatchObject({ ok: false, error: expect.stringContaining("「禁止」只有系统管理员") });
    当(老板, "ADMIN");
    expect(await getSetting(自动分配不参与key)).toEqual({});
    当(老板, "ADMIN");
    expect(await 设自动分配参与(渠道, "禁止")).toMatchObject({ ok: false, error: expect.stringContaining("不是销售") });
    expect(await 设自动分配参与(两边, "否" as never)).toMatchObject({ ok: false, error: "参与只能是允许、暂停或禁止" });
    expect(await getSetting(自动分配不参与key)).toEqual({});
  });

  it("老的 true / false 照收：true = 允许、false = 禁止", async () => {
    当(老板, "ADMIN");
    expect(await 设自动分配参与(内贸, false)).toEqual({ ok: true });
    expect(await getSetting(自动分配不参与key)).toEqual({ [内贸]: "禁止" });
    expect((await 本月分配情况())!.find((r) => r.userId === 内贸)).toMatchObject({ 参与: false, 参与状态: "禁止" });
    expect(await 设自动分配参与(内贸, true)).toEqual({ ok: true });
    expect((await 本月分配情况())!.find((r) => r.userId === 内贸)).toMatchObject({ 参与: true, 参与状态: "允许" });
  });

  it("老格式（数组、对象里存 true / false）读得懂；存坏了当人人允许", () => {
    expect(认参与状态(["a", "", 3, "b"])).toEqual({ a: "禁止", b: "禁止" });
    expect(认参与状态({ a: true, b: false, c: "暂停", d: "禁止", e: "随便", f: 1 })).toEqual({ b: "禁止", c: "暂停", d: "禁止" });
    for (const 坏 of [null, undefined, "x", 3]) expect(认参与状态(坏)).toEqual({});
  });

  it("暂停的一键恢复为允许；本月分配情况带三态，暂停的参与 = false", async () => {
    当(老板, "ADMIN");
    await 设自动分配参与(内贸, "暂停");
    await 设自动分配参与(外贸, "禁止");
    const 看 = (await 本月分配情况())!;
    expect(看.find((r) => r.userId === 内贸)).toMatchObject({ 参与: false, 参与状态: "暂停" });
    expect(看.find((r) => r.userId === 外贸)).toMatchObject({ 参与: false, 参与状态: "禁止" });
    expect(看.find((r) => r.userId === 两边)).toMatchObject({ 参与: true, 参与状态: "允许" });
    expect(await 设自动分配参与(内贸, "允许")).toEqual({ ok: true });
    expect(await getSetting(自动分配不参与key)).toEqual({ [外贸]: "禁止" });
  });

  it("改了留操作记录、暂停写明可随时恢复；没变不重复留；老格式只换格式不留痕", async () => {
    await 设自动分配参与(内贸, "暂停");
    await 设自动分配参与(内贸, "暂停");
    await 设自动分配参与(内贸, "禁止");
    await 设自动分配参与(内贸, "允许");
    const 记 = await prisma.auditLog.findMany({ where: { entity: "EntLeadAssign", entityId: 内贸 } });
    expect(记.map((a) => a.summary).sort()).toEqual(["暂停 内贸小王 参与自动分配（可随时恢复），原为允许", "禁止 内贸小王 参与自动分配，原为暂停", "恢复 内贸小王 参与自动分配，原为禁止"].sort());
    // 允许本来就没存：不写、不留痕
    await 设自动分配参与(两边, "允许");
    expect(await prisma.auditLog.count({ where: { entity: "EntLeadAssign", entityId: 两边 } })).toBe(0);
    // 老格式里已经是禁止的人再设禁止：换成新格式，但不留痕
    await setSetting(自动分配不参与key, [外贸]);
    await 设自动分配参与(外贸, "禁止");
    expect(await getSetting(自动分配不参与key)).toEqual({ [外贸]: "禁止" });
    expect(await prisma.auditLog.count({ where: { entity: "EntLeadAssign", entityId: 外贸 } })).toBe(0);
  });

  it("同时改两个人都留下", async () => {
    await Promise.all([设自动分配参与(内贸, "暂停"), 设自动分配参与(外贸, "禁止")]);
    expect(await getSetting(自动分配不参与key)).toEqual(expect.objectContaining({ [内贸]: "暂停", [外贸]: "禁止" }));
  });

  it("规则关着、不是企业版都拒，存着的不动", async () => {
    await setSetting(自动分配不参与key, { [内贸]: "暂停" });
    mocks.企业版 = false;
    expect((await 设自动分配参与(内贸, "允许")).ok).toBe(false);
    expect((await 设自动分配参与(外贸, true)).ok).toBe(false);
    expect(await 本月分配情况()).toBeNull();
    mocks.企业版 = true;
    // 规则关着放最后：设置缓存跟着关，不带到下一组
    await 开(false);
    expect((await 设自动分配参与(内贸, "允许")).ok).toBe(false);
    expect((await 设自动分配参与(外贸, "禁止")).ok).toBe(false);
    expect(await getSetting(自动分配不参与key)).toEqual({ [内贸]: "暂停" });
    expect(await prisma.auditLog.count({ where: { entity: "EntLeadAssign" } })).toBe(0);
  });
});

describe("挑的理由", () => {
  const 时 = (d: number) => new Date(2026, 0, d);
  const 候 = [
    { userId: "a", 已分: 2, 配额: 2, 进池: 时(1) },
    { userId: "b", 已分: 1, 配额: 5, 进池: 时(2) },
    { userId: "c", 已分: 1, 配额: 5, 进池: 时(3) },
  ];
  it("并列要说；不算数的说不占配额；不在可挑的人里给空", () => {
    expect(挑的理由(候, new Set(), true, "b")).toBe("本月已分 / 配额比例最低（1/5，和 1 人并列，先给最早进分配池的）");
    expect(挑的理由(候, new Set(["c"]), true, "b")).toBe("本月已分 / 配额比例最低（1/5）");
    expect(挑的理由(候, new Set(["b", "c"]), false, "a")).toBe("本月已分 / 配额比例最低（2/2）；这条不算数，不占配额");
    expect(挑的理由(候, new Set(), true, "a")).toBe("");
  });
  it("有人夜间 / 休息日接过：名称改「本月白天已分」，数是剔除后的（夜里收 5 条仍显示 0）", () => {
    const 夜 = [
      { userId: "a", 已分: 5, 非日常: 5, 配额: 9, 进池: 时(1) },
      { userId: "b", 已分: 1, 配额: 9, 进池: 时(2) },
    ];
    expect(挑的理由(夜, new Set(), true, "a")).toBe("本月白天已分 / 配额比例最低（0/9）");
    expect(挑的理由(夜, new Set(), true, "a", true)).toBe("本月白天已分最少（0 条）；不设配额，不限额");
    expect(挑的理由(夜, new Set(["a"]), true, "b")).toBe("本月已分 / 配额比例最低（1/9）"); // 夜里接过的人不在可挑里：可挑的人都没有非日常，文案保持原样
  });
});

describe("规则关着", () => {
  it("一律拒，一行不写", async () => {
    const id = await 建线索("A");
    expect(await 分配线索({ leadId: id, toUserId: 内贸 })).toMatchObject({ ok: false, error: expect.stringContaining("没开") });
    expect(await 设配额(内贸, 5)).toMatchObject({ ok: false });
    expect(await 我分出去的线索()).toBeNull();
    expect(await 本月分配情况()).toBeNull();
    expect(await 负责人(id)).toBe(市场);
    expect(await prisma.entLeadAssign.count()).toBe(0);
  });
  it("不是企业版时开关打开也不生效", async () => {
    await 开();
    mocks.企业版 = false;
    expect(await 分配线索({ leadId: await 建线索("A"), toUserId: 内贸 })).toMatchObject({ ok: false });
  });
});

describe("分配", () => {
  beforeEach(() => 开());

  it("市场管理能把线索分给内贸、外贸销售，记一行、留操作记录", async () => {
    当(市场);
    const a = await 建线索("A");
    const b = await 建线索("B");
    expect(await 分配线索({ leadId: a, toUserId: 内贸, line: "内贸" })).toEqual({ ok: true });
    expect(await 分配线索({ leadId: b, toUserId: 外贸, line: "外贸" })).toEqual({ ok: true });
    expect(await 负责人(a)).toBe(内贸);
    expect(await 负责人(b)).toBe(外贸);
    const r = await prisma.entLeadAssign.findFirstOrThrow({ where: { leadId: a } });
    expect(r).toMatchObject({ toUserId: 内贸, fromUserId: 市场, byUserId: 市场, line: "内贸", kind: "营销", counted: true, month: 月份() });
    const 记录 = await prisma.auditLog.findMany({ where: { entity: "Lead" }, select: { summary: true } });
    expect(记录.map((x) => x.summary)).toContain("分配线索「A」给 内贸小王（内贸）");
  });

  it("总管理（老板设成总管理）、销售管理能分；销售、渠道不能（11-01：线索分配给市场管理、销售管理、总管理）", async () => {
    for (const [id, role] of [[老板, "ADMIN"], [总管, "SALES"], [销售经理, "SALES"]] as const) {
      当(id, role);
      expect(await 分配线索({ leadId: await 建线索(`L${id}`), toUserId: 两边 })).toEqual({ ok: true });
    }
    for (const id of [内贸, 渠道]) {
      当(id);
      expect(await 分配线索({ leadId: await 建线索(`X${id}`), toUserId: 两边 })).toMatchObject({ ok: false, error: expect.stringContaining("只有总管理员、市场管理、销售管理") });
    }
  });

  it("只能分给销售 / 销售管理；业务线对不上拒；没填业务线的两边都能接", async () => {
    当(市场);
    const id = await 建线索("A");
    expect(await 分配线索({ leadId: id, toUserId: 渠道 })).toMatchObject({ ok: false, error: "线索只能分给销售或销售管理" });
    expect(await 分配线索({ leadId: id, toUserId: 内贸, line: "外贸" })).toMatchObject({ ok: false, error: "他是内贸销售，这条线索走外贸" });
    expect(await 分配线索({ leadId: id, toUserId: "nobody" })).toMatchObject({ ok: false, error: expect.stringContaining("不在组织里") });
    expect(await 分配线索({ leadId: id, toUserId: 两边, line: "外贸" })).toEqual({ ok: true });
    expect(await 分配线索({ leadId: await 建线索("B"), toUserId: 销售经理 })).toEqual({ ok: true });
  });

  it("接口直调塞乱值拒；已转化的、已经在他名下的、不存在的线索拒", async () => {
    当(市场);
    const id = await 建线索("A");
    expect(await 分配线索({ leadId: id, toUserId: 两边, line: "国际" as never })).toMatchObject({ ok: false, error: expect.stringContaining("业务线") });
    expect(await 分配线索({ leadId: id, toUserId: 两边, kind: "随便" as never })).toMatchObject({ ok: false, error: expect.stringContaining("线索种类") });
    expect(await 分配线索({ leadId: "nope", toUserId: 两边 })).toMatchObject({ ok: false, error: expect.stringContaining("不在了") });
    const 转了 = (await prisma.lead.create({ data: { name: "C", ownerId: 市场, status: "已转化" } })).id;
    expect(await 分配线索({ leadId: 转了, toUserId: 两边 })).toMatchObject({ ok: false, error: expect.stringContaining("已转化") });
    const 他的 = await 建线索("D", 两边);
    expect(await 分配线索({ leadId: 他的, toUserId: 两边 })).toMatchObject({ ok: false, error: expect.stringContaining("已经在他名下") });
    expect(await prisma.entLeadAssign.count()).toBe(0);
  });
});

describe("配额", () => {
  beforeEach(() => 开());

  it("直属上级、虚线上级能设；别的经理、销售本人不能", async () => {
    当(销售经理);
    expect(await 设配额(外贸, 3)).toEqual({ ok: true });
    当(虚线经理);
    expect(await 设配额(外贸, 4)).toEqual({ ok: true });
    expect((await prisma.entLeadQuota.findUniqueOrThrow({ where: { userId: 外贸 } })).quota).toBe(4);
    expect(await 设配额(内贸, 4)).toMatchObject({ ok: false, error: expect.stringContaining("直属上级") });
    当(外贸);
    expect(await 设配额(外贸, 99)).toMatchObject({ ok: false });
    // 11-01：总管理能进设置、改后台设置（没勾「不管设置」），配额也能设；勾了「不管设置」就不能
    当(总管);
    expect(await 设配额(内贸, 1)).toEqual({ ok: true });
    await prisma.entMember.update({ where: { userId: 总管 }, data: { noSettings: true } });
    expect(await 设配额(内贸, 1)).toMatchObject({ ok: false, error: "线索配额只有总管理员、直属上级、虚线上级能改" });
    await setSetting(改权限key, { 线索配额: ["直属上级", "总管理员"] });
    // 去掉虚线上级：虚线经理就设不了了，直属上级照常
    当(虚线经理);
    expect(await 设配额(外贸, 5)).toMatchObject({ ok: false, error: "线索配额只有总管理员、直属上级能改" });
    当(销售经理);
    expect(await 设配额(外贸, 5)).toEqual({ ok: true });
  });

  it("配额只收 0–10000 的整数；null = 取消，不限", async () => {
    expect(await 设配额(内贸, -1)).toMatchObject({ ok: false });
    expect(await 设配额(内贸, 1.5)).toMatchObject({ ok: false });
    expect(await 设配额(内贸, 2)).toEqual({ ok: true });
    expect(await 设配额(内贸, null)).toEqual({ ok: true });
    expect(await prisma.entLeadQuota.count()).toBe(0);
  });

  it("分满了分不进去；上月的不算；销售自己拓的不算", async () => {
    await 设配额(内贸, 2);
    await 建线索("自拓", 内贸); // 自己拓的：没有分配记录
    await prisma.entLeadAssign.create({ data: { leadId: "old", toUserId: 内贸, byUserId: 老板, month: "2000-01" } });
    当(市场);
    expect(await 分配线索({ leadId: await 建线索("A"), toUserId: 内贸 })).toEqual({ ok: true });
    expect(await 分配线索({ leadId: await 建线索("B"), toUserId: 内贸 })).toEqual({ ok: true });
    const c = await 建线索("C");
    expect(await 分配线索({ leadId: c, toUserId: 内贸 })).toMatchObject({ ok: false, error: expect.stringContaining("分满了") });
    expect(await 负责人(c)).toBe(市场);
  });

  it("营销企划线索：设成不算数就不占配额（留的口子）", async () => {
    await 设配额(内贸, 0);
    当(市场);
    expect(await 分配线索({ leadId: await 建线索("A"), toUserId: 内贸, kind: "营销企划" })).toMatchObject({ ok: false, error: expect.stringContaining("分满了") });
    await setSetting(企划线索计数key, false);
    expect(await 分配线索({ leadId: await 建线索("B"), toUserId: 内贸, kind: "营销企划" })).toEqual({ ok: true });
    expect((await prisma.entLeadAssign.findFirstOrThrow()).counted).toBe(false);
  });

  it("本月分配情况带部门路径（定稿 3c 名单列）：带上级；没部门的不带", async () => {
    当(老板, "ADMIN");
    const 上 = (await prisma.entDept.create({ data: { name: "外贸事业部" } })).id;
    const 下 = (await prisma.entDept.create({ data: { name: "一战队", parentId: 上 } })).id;
    await prisma.entMember.update({ where: { userId: 外贸 }, data: { deptId: 下 } });
    const 看 = (await 本月分配情况())!;
    expect(看.find((r) => r.userId === 外贸)!.部门路径).toBe("外贸事业部 / 一战队");
    expect(看.find((r) => r.userId === 内贸)).not.toHaveProperty("部门路径");
  });

  it("本月分配情况：分配的人、销售管理看全部能接的人，别的上级只看自己能设配额的；带持有和参与", async () => {
    await 设配额(外贸, 5);
    当(市场);
    // 企业版项目模式锁开（10-28），持有数的是线索阶段的项目
    const 客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13812000000", salesOwnerId: 市场, bizLine: "暂不分配" } })).id;
    const 项目 = async (name: string, data: Partial<{ ownerId: string; phase: string; node: string; result: string | null; pooledAt: Date | null; bizLine: string }> = {}) =>
      (await prisma.project.create({ data: { name, customerId: 客户, ownerId: 市场, creatorId: 市场, ...data } })).id;
    // 手动指派按项目业务线过滤（11-01）：外贸项目才能指给外贸
    expect(await 分配线索({ projectId: await 项目("A", { bizLine: "外贸" }), toUserId: 外贸 })).toEqual({ ok: true });
    // E-1128：这一屏只到操作人自己的业务线：没设线的市场管理看不到人，设了外贸线只有外贸那一行；系统管理员看全部
    expect(((await 本月分配情况())!).length).toBe(0);
    当(老板, "ADMIN");
    expect(((await 本月分配情况())!).map((r) => r.userId).sort()).toEqual([销售经理, 虚线经理, 内贸, 外贸, 两边].sort());
    await prisma.entMember.update({ where: { userId: 市场 }, data: { line: "外贸" } });
    当(市场);
    const 全 = (await 本月分配情况())!;
    expect(全.map((r) => r.userId)).toEqual([外贸]);
    expect(全.find((r) => r.userId === 外贸)).toMatchObject({ 已分: 1, 配额: 5, line: "外贸", 持有: 1, 参与: true, 能设配额: false, 能改参与: true, 参与可选: ["允许", "暂停"] });
    // 持有只数线索阶段、没结局、不在公海的
    await 项目("流失", { ownerId: 外贸, result: "线索流失" });
    await 项目("转了", { ownerId: 外贸, phase: "商机", node: "需求确认" });
    await 项目("公海", { ownerId: 外贸, pooledAt: new Date() });
    await 项目("跟进", { ownerId: 外贸 });
    当(老板, "ADMIN");
    await 设自动分配参与(内贸, false);
    const 老板看 = (await 本月分配情况())!;
    expect(老板看.find((r) => r.userId === 外贸)).toMatchObject({ 持有: 2, 能设配额: true, 能改参与: true, 参与可选: ["允许", "暂停", "禁止"] });
    expect(老板看.find((r) => r.userId === 内贸)).toMatchObject({ 参与: false });
    // 销售管理能分配（手动指派），E-1128 起只看本线；参与状态只有总管理员能改（11-01 A9）；配额只能设自己下属的
    await prisma.entMember.update({ where: { userId: 虚线经理 }, data: { line: "外贸" } });
    当(虚线经理);
    const 经理看 = (await 本月分配情况())!;
    expect(经理看.map((r) => r.userId).sort()).toEqual([虚线经理, 外贸].sort()); // 本线：他自己（销售管理）+ 外贸销售
    expect(经理看.filter((r) => r.能设配额).map((r) => r.userId)).toEqual([外贸]);
    expect(经理看.some((r) => r.能改参与)).toBe(false);
    // 按进池先后排（和自动分配挑人的先后一样；系统管理员看全部）
    当(老板, "ADMIN");
    for (const [i, id] of [两边, 外贸, 内贸, 虚线经理, 销售经理].entries()) await prisma.user.update({ where: { id }, data: { createdAt: new Date(2026, 0, i + 1) } });
    expect((await 本月分配情况())!.map((r) => r.userId)).toEqual([两边, 外贸, 内贸, 虚线经理, 销售经理]);
    当(内贸);
    expect(await 本月分配情况()).toEqual([]);
  });
});

describe("分出去以后原负责人仍能看到转化情况", () => {
  beforeEach(() => 开());

  it("我分出去的线索带当前状态、接手人；同一条分几次只留最近一次；删了的跳过", async () => {
    当(市场);
    const a = await 建线索("A");
    const b = await 建线索("B");
    await 分配线索({ leadId: a, toUserId: 内贸 });
    await 分配线索({ leadId: b, toUserId: 外贸 });
    当(老板, "ADMIN");
    await 分配线索({ leadId: a, toUserId: 两边 }); // 老板再转一次：from = 内贸
    await prisma.lead.update({ where: { id: a }, data: { status: "已转化", convertedAt: new Date() } });
    当(市场);
    const 我的 = (await 我分出去的线索())!;
    expect(我的.map((x) => x.name).sort()).toEqual(["A", "B"]);
    const A = 我的.find((x) => x.leadId === a)!;
    // 市场人员的那条记录是 A → 内贸；最近一次（老板转的）不是他分的，所以他看到的接手人是内贸，当前负责人是两边
    expect(A).toMatchObject({ status: "已转化", 接手人: "内贸小王", 当前负责人: "两边小赵" });
    expect(A.convertedAt).not.toBeNull();
    expect(A).not.toHaveProperty("phone");
    await prisma.lead.delete({ where: { id: b } });
    expect((await 我分出去的线索())!.map((x) => x.name)).toEqual(["A"]);
  });
});

describe("规则开着时编辑 / 新建不能随手换负责人（F2，10-25 实测 D1 1.5 / 1.7 / 1.8）", () => {
  beforeEach(() => 开());
  const 存 = (o: { id?: string; ownerId?: string | null; name?: string }) =>
    saveLead({ name: o.name ?? "L", source: "其他", status: "待跟进", ...o });

  it("能分配的人编辑时改负责人：拒，指去「分配」；负责人、分配记录都不动", async () => {
    当(市场);
    const L = await 建线索("L3");
    expect(await 存({ id: L, name: "L3", ownerId: 内贸 })).toMatchObject({ ok: false, error: expect.stringMatching(/分配/) });
    expect(await 负责人(L)).toBe(市场);
    expect(await prisma.entLeadAssign.count()).toBe(0);
  });
  it("分给不是销售的人、分满的人也一样拒（不会绕过角色和配额）", async () => {
    当(市场);
    await 配(内贸, 0);
    const L = await 建线索("L5");
    expect((await 存({ id: L, ownerId: 渠道 })).ok).toBe(false);
    expect((await 存({ id: L, ownerId: 内贸 })).ok).toBe(false);
    expect(await 负责人(L)).toBe(市场);
  });
  it("不能分配的人新建给别人：拒，说只有总管理、销售管理、市场管理能分配；建给自己照常", async () => {
    当(渠道);
    expect(await 存({ name: "L6", ownerId: 外贸 })).toMatchObject({ ok: false, error: expect.stringMatching(/只有总管理、销售管理、市场管理/) });
    expect(await prisma.lead.count({ where: { name: "L6" } })).toBe(0);
    expect((await 存({ name: "L6", ownerId: 渠道 })).ok).toBe(true);
    expect((await 存({ name: "L7" })).ok).toBe(true);
  });
  it("负责人没变照常能改别的；没人管的线索自己认领照常", async () => {
    当(市场);
    const L = await 建线索("L");
    expect((await 存({ id: L, name: "改个名", ownerId: 市场 })).ok).toBe(true);
    const 空 = await 建线索("空", null);
    expect((await 存({ id: 空, name: "空" })).ok).toBe(true);
    expect(await 负责人(空)).toBe(市场);
  });
  it("规则关着、不是企业版：照旧能改负责人", async () => {
    当(市场);
    const L = await 建线索("L");
    await 开(false);
    expect((await 存({ id: L, ownerId: 内贸 })).ok).toBe(true);
    await 开(true);
    mocks.企业版 = false;
    expect((await 存({ id: L, ownerId: 两边 })).ok).toBe(true);
    expect(await 负责人(L)).toBe(两边);
  });
});

describe("分配弹框不让线索页首帧对不上（10-25 #191 E2E：#418、modal-focus、线索转客户）", () => {
  it("分配弹框不预渲染、只在能分配时挂上：关着的 Modal 不许 forceRender，否则客户端首帧多一个隐藏的 .ant-modal-root，服务端没有，水合报 #418", async () => {
    const { readFile } = await import("node:fs/promises");
    const 弹框 = await readFile("src/app/(app)/leads/AssignLead.tsx", "utf8");
    const 列表 = await readFile("src/app/(app)/leads/LeadsView.tsx", "utf8");
    expect(弹框).not.toMatch(/\bforceRender\b/);
    expect(列表).toMatch(/\{能自动分配 && <AssignLeadModal\b/);
    expect(列表.match(/<AssignLeadModal\b/g)).toHaveLength(1);
  });
});

describe("企业版「新线索」= 项目的线索阶段：分配、自动分配分的是项目（10-26 三大阶段）", () => {
  let 客户: string;
  // 没给 bizLine 的项目：负责人（市场）没设业务线 → 按内贸（项目业务线）
  const 建项目 = async (name: string, data: Partial<{ customerId: string; ownerId: string; phase: string; node: string; result: string | null; pooledAt: Date | null; bizLine: string | null }> = {}) =>
    (await prisma.project.create({ data: { name, customerId: 客户, ownerId: 市场, creatorId: 市场, ...data } })).id;
  const 项目 = (id: string) => prisma.project.findUniqueOrThrow({ where: { id } });

  beforeEach(async () => {
    await 开();
    客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13812000000", salesOwnerId: 市场, bizLine: "暂不分配" } })).id;
    for (const [i, id] of [销售经理, 虚线经理, 内贸, 外贸, 两边].entries()) await prisma.user.update({ where: { id }, data: { createdAt: new Date(2026, 0, i + 1) } });
    await setSetting(自动分配不参与key, [销售经理, 虚线经理]);
    for (const id of [销售经理, 虚线经理, 内贸, 外贸, 两边]) await 配(id, 10);
    当(市场);
  });

  it("手动分：换负责人、下一步跟着项目走（11-03 A2-3）、记分配和转让痕、配额照算", async () => {
    const P = await 建项目("P");
    const 下一步 = new Date();
    await prisma.project.update({ where: { id: P }, data: { nextStepAt: 下一步, nextStepText: "约客户看样" } });
    expect(await 分配线索({ projectId: P, toUserId: 内贸, line: "内贸" })).toEqual({ ok: true });
    expect(await 项目(P)).toMatchObject({ ownerId: 内贸, nextStepAt: 下一步, nextStepText: "约客户看样", pooledAt: null });
    expect(await prisma.entLeadAssign.findFirstOrThrow({ where: { projectId: P } })).toMatchObject({ leadId: "", toUserId: 内贸, fromUserId: 市场, byUserId: 市场, counted: true });
    expect(await prisma.projectNodeLog.count({ where: { projectId: P, kind: "transfer", fromOwnerId: 市场, toOwnerId: 内贸 } })).toBe(1);
    expect(await prisma.projectNodeLog.findFirstOrThrow({ where: { projectId: P, kind: "transfer" } })).toMatchObject({ reason: "分配方式：指定分配" }); // 客户在市场手里 = 转客户（X-18）：待办不带（P-转-10），不留「带过来」这句；C-06 的默认勾在客户负责人是销售时才算
    expect((await prisma.entLeadAssign.findFirstOrThrow({ where: { projectId: P } })).way).toBe("指定分配");
    await 配(外贸, 1);
    expect(await 分配线索({ projectId: await 建项目("Q", { bizLine: "外贸" }), toUserId: 外贸 })).toEqual({ ok: true });
    const R = await 建项目("R", { bizLine: "外贸" });
    expect(await 分配线索({ projectId: R, toUserId: 外贸 })).toMatchObject({ ok: false, error: expect.stringContaining("分满了") });
    expect((await 项目(R)).ownerId).toBe(市场);
  });

  it("手动分带待办（C-06、P-转-53）：项目不在公海一律搬、不看勾；自动分配同一把尺（E-597 四.3），搬过去的标从谁接手带来", async () => {
    // 客户和项目归一位销售（不是市场首次分给销售，那条见下一个用例）：只分项目，客户负责人不动（P-转-03）
    await prisma.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 两边 } });
    const 待办 = (title: string) => prisma.task.create({ data: { title, customerId: 客户, ownerId: 两边, dueOn: "2026-11-20" } });
    const 看 = (id: string) => prisma.task.findUniqueOrThrow({ where: { id } });
    当(老板, "ADMIN");
    // 客户归原负责人：只算标题点了项目名的
    await 建项目("占位", { ownerId: 两边 });
    const P = await 建项目("P", { ownerId: 两边 });
    const 这个 = await 待办("「P」回电话");
    const 客户上的 = await 待办("回个电话");
    expect(await 分配线索({ projectId: P, toUserId: 内贸, 带待办: true })).toEqual({ ok: true });
    expect(await 看(这个.id)).toMatchObject({ ownerId: 内贸, done: false, title: "「P」回电话", dueOn: "2026-11-20", carriedFrom: "两边小赵" });
    expect(await 看(客户上的.id)).toMatchObject({ ownerId: 两边, carriedFrom: null });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 客户 } })).salesOwnerId).toBe(两边);
    expect((await prisma.projectNodeLog.findFirstOrThrow({ where: { projectId: P, kind: "transfer" } })).reason).toBe("分配方式：指定分配；原负责人没做完的待办、跟进计划带过来 1 条");

    const Q = await 建项目("Q", { ownerId: 两边 });
    const 那个 = await 待办("「Q」回电话");
    const 那计划 = await prisma.followPlan.create({ data: { subject: "「Q」回访", customerId: 客户, ownerId: 两边, plannedAt: new Date("2026-12-01T02:00:00Z") } });
    expect(await 分配线索({ projectId: Q, toUserId: 内贸, 带待办: false })).toEqual({ ok: true });
    // 项目不在公海：传了不勾也一律搬（P-转-53）
    expect(await 看(那个.id)).toMatchObject({ ownerId: 内贸, done: false, title: "「Q」回电话", carriedFrom: "两边小赵" });
    expect(await prisma.followPlan.findUniqueOrThrow({ where: { id: 那计划.id } })).toMatchObject({ ownerId: 内贸, done: false, subject: "「Q」回访", carriedFrom: "两边小赵" });
    expect((await prisma.projectNodeLog.findFirstOrThrow({ where: { projectId: Q, kind: "transfer" } })).reason).toBe("分配方式：指定分配；原负责人没做完的待办、跟进计划带过来 2 条");

    const R = await 建项目("R", { ownerId: 两边 });
    const 自动的 = await 待办("「R」回电话");
    const 自动 = await 自动分配线索(R, { 项目: true });
    expect(自动).toMatchObject({ ok: true });
    // 自动分配换人也搬（E-597 四.3，和手动同一把尺），搬过去的标原负责人
    expect(await 看(自动的.id)).toMatchObject({ ownerId: (自动 as { toUserId: string }).toUserId, done: false, carriedFrom: "两边小赵" });
  });

  it("项目在公海里分出去（出公海）仍按勾：不勾，进公海时关掉的那条照旧关着", async () => {
    await prisma.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 两边 } });
    const P = await 建项目("S", { ownerId: 两边, pooledAt: new Date() });
    const 关着 = await prisma.task.create({ data: { title: `「S」回电话${进公海关待办尾}`, customerId: 客户, ownerId: 两边, dueOn: "2026-11-20", done: true, doneAt: new Date() } });
    当(销售经理);
    expect(await 分配线索({ projectId: P, toUserId: 内贸, 带待办: false })).toEqual({ ok: true });
    expect(await prisma.task.findUniqueOrThrow({ where: { id: 关着.id } })).toMatchObject({ ownerId: 两边, done: true });
  });

  it("出公海的自动分配没传勾：按「带待办默认勾」走（同转让一把尺，E-597 四.3）", async () => {
    await prisma.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 两边 } });
    const 放时 = new Date("2026-11-20T08:00:00.000Z");
    const P = await 建项目("T", { ownerId: 两边, pooledAt: 放时 });
    await prisma.projectNodeLog.create({ data: { projectId: P, kind: "pool-release", userId: 两边, fromOwnerId: 两边, at: 放时, fromNode: "初次接触", toPhase: "线索", toNode: "初次接触" } });
    const 关着 = await prisma.task.create({ data: { title: `「T」回电话${进公海关待办尾}`, customerId: 客户, ownerId: 两边, dueOn: "2026-11-20", done: true, doneAt: 放时 } });
    当(销售经理);
    const r = await 自动分配线索(P, { 项目: true });
    expect(r).toMatchObject({ ok: true });
    expect(await prisma.task.findUniqueOrThrow({ where: { id: 关着.id } })).toMatchObject({ ownerId: (r as { toUserId: string }).toUserId, done: false, title: "「T」回电话", carriedFrom: "两边小赵" });
  });

  it("客户归市场、首次分给销售：客户整体交过去，名下别的项目跟着客户走，客户上的待办还归原负责人（第五节问题 1 + P-转-07 + P-转-10）", async () => {
    const 别的 = await 建项目("别的项目");
    const P = await 建项目("P");
    const 客户上的 = await prisma.task.create({ data: { title: "回个电话", customerId: 客户, ownerId: 市场, dueOn: "2026-11-20" } });
    expect(await 分配线索({ projectId: P, toUserId: 内贸, 带待办: true })).toEqual({ ok: true });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 客户 } })).salesOwnerId).toBe(内贸);
    expect((await 项目(P)).ownerId).toBe(内贸);
    expect((await 项目(别的)).ownerId).toBe(内贸);
    expect(await prisma.task.findUniqueOrThrow({ where: { id: 客户上的.id } })).toMatchObject({ ownerId: 市场, done: false }); // 勾选伪造也不搬
  });

  it("转了商机的、线索流失的不分；已在他名下的不重复分", async () => {
    const 商机 = await 建项目("商机", { phase: "商机", node: "需求确认" });
    const 流失 = await 建项目("流失", { result: "线索流失" });
    expect(await 分配线索({ projectId: 商机, toUserId: 内贸 })).toMatchObject({ ok: false, error: expect.stringContaining("已经转了商机") });
    expect(await 分配线索({ projectId: 流失, toUserId: 内贸 })).toMatchObject({ ok: false, error: expect.stringContaining("线索流失") });
    expect(await 自动分配线索(商机, { 项目: true })).toMatchObject({ ok: false, error: expect.stringContaining("已经转了商机") });
    expect(await 自动分配线索(流失, { 项目: true })).toMatchObject({ ok: false, error: expect.stringContaining("线索流失") });
    const 他的 = await 建项目("他的", { ownerId: 内贸 });
    expect(await 分配线索({ projectId: 他的, toUserId: 内贸 })).toMatchObject({ ok: false, error: expect.stringContaining("已经在他名下") });
    expect(await prisma.entLeadAssign.count()).toBe(0);
  });

  it("公海里的分出去：出公海、原负责人也能接", async () => {
    const P = await 建项目("公海的", { ownerId: 内贸, pooledAt: new Date() });
    // 11-18：线索公海里的项目按公海页判（能管公海），市场管理不能分（ent-assign-lead-pool-guard），这里由销售管理分
    当(销售经理);
    expect(await 分配线索({ projectId: P, toUserId: 内贸 })).toEqual({ ok: true });
    expect(await 项目(P)).toMatchObject({ ownerId: 内贸, pooledAt: null });
  });

  it("持有上限：到上限的人手动分不进；自动分配不看持有上限（11-01 A10 / A11）", async () => {
    const 规则们 = 合上改动(默认组织规则, { 公海: { 持有上限开: true, 默认上限: 1 } });
    if ("error" in 规则们) throw new Error(规则们.error);
    await 存组织规则(规则们);
    // 内贸手上已有一个线索阶段的项目（不是分来的，不占配额）：按配额比例本该先挑他
    await 建项目("内贸自己的", { ownerId: 内贸 });
    const P = await 建项目("P");
    expect(await 分配线索({ projectId: P, toUserId: 内贸 })).toMatchObject({ ok: false, error: expect.stringContaining("持有上限") });
    // 内贸项目：候选只有内贸这条线的人（内贸、没标线的两边）；不看持有上限，按配额比例内贸、两边都 0/10，内贸进池早
    expect(await 自动分配线索(P, { 项目: true })).toMatchObject({ ok: true, toUserId: 内贸 });
    expect((await 项目(P)).ownerId).toBe(内贸);
  });

  it("批量自动分配：同一市场客户下的线索按客户算一份，结果按项目名列出", async () => {
    const A = await 建项目("A");
    const B = await 建项目("B");
    const 流失 = await 建项目("流失", { result: "线索流失" });
    const r = await 批量自动分配([A, B, 流失], { 项目: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.结果.map((x) => [x.name, x.ok])).toEqual([["A", true], ["B", true], ["流失", false]]);
    expect(new Set([(await 项目(A)).ownerId, (await 项目(B)).ownerId]).size).toBe(1);
    expect(r.结果[1]).toMatchObject({ ok: true, 随客户: true });
  });

  it("批量自动分配：不同客户仍轮流分", async () => {
    // 1212A-70：不跨线当负责人，没设线的人进不了自动候选；「两边」这里补成内贸，和内贸那位轮流
    await prisma.entMember.update({ where: { userId: 两边 }, data: { line: "内贸" } });
    const 另一位 = (await prisma.customer.create({ data: { name: "客户乙", phone: "13900009999", salesOwnerId: 市场 } })).id;
    const A = await 建项目("A");
    const B = await 建项目("B", { customerId: 另一位 });
    const r = await 批量自动分配([A, B], { 项目: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.结果.map((x) => [x.name, x.ok])).toEqual([["A", true], ["B", true]]);
    expect(new Set([(await 项目(A)).ownerId, (await 项目(B)).ownerId]).size).toBe(2);
    await prisma.entMember.update({ where: { userId: 两边 }, data: { line: null } });
  });

  it("我分出去的：项目行带当前阶段节点和负责人，进了公海写「公海」", async () => {
    const P = await 建项目("P");
    const Q = await 建项目("Q", { bizLine: "外贸" });
    expect(await 分配线索({ projectId: P, toUserId: 内贸 })).toEqual({ ok: true });
    expect(await 分配线索({ projectId: Q, toUserId: 外贸 })).toEqual({ ok: true });
    await prisma.project.update({ where: { id: P }, data: { node: "线索验证" } });
    await prisma.project.update({ where: { id: Q }, data: { pooledAt: new Date() } });
    const 行 = await 我分出去的线索();
    expect(行?.find((x) => x.projectId === P)).toMatchObject({ leadId: null, name: "P", status: "线索 · 线索验证", 当前负责人: "内贸小王" });
    expect(行?.find((x) => x.projectId === Q)).toMatchObject({ 当前负责人: "公海" });
  });
});

describe("不设配额（人人参与、不限额，10-30）：纯函数", () => {
  const 时 = (n: number) => new Date(2026, 0, n);
  const 候 = [
    { userId: "a", 已分: 3, 配额: 3, 进池: 时(1) }, // 按配额早满了
    { userId: "b", 已分: 1, 配额: null, 进池: 时(4) }, // 没填配额
    { userId: "c", 已分: 1, 配额: 0, 进池: 时(2) }, // 配额 0
    { userId: "d", 已分: 2, 配额: 100, 进池: 时(1) },
  ];
  it("不看配额：没填、0、满了的都能挑；挑本月已分最少的，一样多给最早进池的，再一样按 id", () => {
    expect(挑接手人(候, new Set(), true, true)).toBe("c");
    expect(挑接手人(候, new Set(["c"]), true, true)).toBe("b");
    expect(挑接手人(候, new Set(["b", "c"]), true, true)).toBe("d");
    expect(挑接手人(候, new Set(["b", "c", "d"]), true, true)).toBe("a");
    expect(挑接手人([{ userId: "y", 已分: 0, 配额: null, 进池: 时(1) }, { userId: "x", 已分: 0, 配额: null, 进池: 时(1) }], new Set(), true, true)).toBe("x");
  });
  it("比的是条数不是比例：已分 2 / 配额 100 也排在已分 1 / 没填后面", () => {
    expect(挑接手人(候.slice(1), new Set(), true, true)).toBe("c");
    // 关着照旧：没填、0 不挑，2/100 比例最低
    expect(挑接手人(候, new Set(), true)).toBe("d");
    expect(挑接手人(候, new Set(), true, false)).toBe("d");
  });
  it("不参与的照样不挑；都不参与 = null", () => {
    expect(挑接手人(候, new Set(["a", "b", "c", "d"]), true, true)).toBeNull();
  });
  it("理由写本月已分最少、不设配额；并列要说", () => {
    expect(挑的理由(候, new Set(), true, "c", true)).toBe("本月已分最少（1 条，和 1 人并列，先给最早进分配池的）；不设配额，不限额");
    expect(挑的理由(候, new Set(["b"]), true, "c", true)).toBe("本月已分最少（1 条）；不设配额，不限额");
    expect(挑的理由(候, new Set(["a"]), true, "a", true)).toBe("");
  });
  it("候选人只从在职的人里出：停用（离职）的不进；现在的负责人、不能接的也不进", () => {
    const 成员行 = (userId: string, bizRole: string, line: string | null = null) => ({ userId, deptId: null, bizRole, line, managerId: null, dottedManagerId: null });
    const org = 建组织(
      [
        { id: "在职", role: "SALES", active: true },
        { id: "离职", role: "SALES", active: false },
        { id: "负责人", role: "SALES", active: true },
        { id: "外贸的", role: "SALES", active: true },
        { id: "渠道", role: "SALES", active: true },
      ],
      [成员行("在职", "sales"), 成员行("离职", "sales"), 成员行("负责人", "sales"), 成员行("外贸的", "sales", "外贸"), 成员行("渠道", "channel_ops")],
      [],
    );
    expect(自动候选人们(org, "负责人", null).sort()).toEqual(["在职", "外贸的"]);
    expect(自动候选人们(org, null, "内贸").sort()).toEqual(["负责人", "在职"].sort());
  });
});

describe("不设配额（人人参与、不限额，10-30）", () => {
  beforeEach(async () => {
    await 开();
    for (const [i, id] of [销售经理, 虚线经理, 内贸, 外贸, 两边].entries()) await prisma.user.update({ where: { id }, data: { createdAt: new Date(2026, 0, i + 1) } });
    await setSetting(自动分配不参与key, [销售经理, 虚线经理]);
    // 一个配额都没填：关着时谁都不自动分
    当(老板, "ADMIN");
  });

  it("总管理能拨，别人不能；改了留痕，没变不重复留；规则关着读成 null", async () => {
    expect(await 读不设配额()).toBe(false);
    for (const [id, role] of [[市场, "SALES"], [销售经理, "SALES"], [内贸, "SALES"]] as const) {
      当(id, role);
      expect(await 设不设配额(true)).toMatchObject({ ok: false, error: "只有总管理能改这个选项" });
    }
    expect(await getSetting(不设配额key)).toBe(false);
    当(总管, "SALES");
    expect(await 设不设配额(true)).toEqual({ ok: true });
    expect(await 读不设配额()).toBe(true);
    expect(await 设不设配额(true)).toEqual({ ok: true });
    当(老板, "ADMIN");
    expect(await 设不设配额(false)).toEqual({ ok: true });
    expect(await 读不设配额()).toBe(false);
    expect(await prisma.auditLog.count({ where: { entity: "Setting", entityId: 不设配额key } })).toBe(2);
    await 开(false);
    expect(await 读不设配额()).toBeNull();
    expect(await 设不设配额(true)).toMatchObject({ ok: false });
    expect(await getSetting(不设配额key)).toBe(false);
  });

  it("开着：没填配额的人也参与，挑本月已分最少的；结果配额是 null、理由写不设配额", async () => {
    当(市场);
    const L = await 建线索("L");
    expect(await 自动分配线索(L)).toMatchObject({ ok: false, error: expect.stringContaining("没填配额") });
    await setSetting(不设配额key, true);
    // 内贸、外贸、两边都 0 条：内贸进池最早
    expect(await 自动分配线索(L)).toMatchObject({ ok: true, toUserId: 内贸, 已分: 1, 配额: null, 为什么: "本月已分最少（0 条，和 2 人并列，先给最早进分配池的）；不设配额，不限额" });
    const 分到 = [];
    for (const n of ["二", "三", "四", "五"]) {
      const r = await 自动分配线索(await 建线索(n));
      分到.push(r.ok ? r.toUserId : r.error);
    }
    // 轮着给：外贸、两边各 0 条先补上，再回到内贸
    expect(分到).toEqual([外贸, 两边, 内贸, 外贸]);
  });

  it("开着：配额 0、配额满了的照样挑、手动分也不查满额；关掉照旧按配额", async () => {
    await 配(内贸, 0);
    await 配(外贸, 1);
    await 配(两边, 1);
    当(市场);
    await 分配线索({ leadId: await 建线索("先给外贸"), toUserId: 外贸 });
    const 满了的 = await 建线索("满了的");
    expect(await 分配线索({ leadId: 满了的, toUserId: 外贸 })).toMatchObject({ ok: false, error: expect.stringContaining("分满了") });
    await setSetting(不设配额key, true);
    expect(await 分配线索({ leadId: 满了的, toUserId: 外贸 })).toEqual({ ok: true });
    // 内贸配额 0、已分 0 → 先挑他
    expect(await 自动分配线索(await 建线索("L"))).toMatchObject({ ok: true, toUserId: 内贸 });
    // 设过的配额留着：关掉后外贸照旧满额、内贸 0 不分
    await setSetting(不设配额key, false);
    expect(await 分配线索({ leadId: await 建线索("关了"), toUserId: 外贸 })).toMatchObject({ ok: false, error: expect.stringContaining("分满了") });
    expect(await 自动分配线索(await 建线索("M"))).toMatchObject({ ok: true, toUserId: 两边, 配额: 1 });
    expect(await prisma.entLeadQuota.count()).toBe(3);
  });

  it("开着：停用（离职）的、暂停 / 禁止的都不挑；都不参与时说清", async () => {
    await setSetting(不设配额key, true);
    await prisma.user.update({ where: { id: 内贸 }, data: { active: false } });
    当(老板, "ADMIN");
    expect(await 设自动分配参与(外贸, "暂停")).toEqual({ ok: true });
    当(市场);
    const 分到 = [];
    for (const n of ["一", "二"]) {
      const r = await 自动分配线索(await 建线索(n));
      分到.push(r.ok ? r.toUserId : r.error);
    }
    expect(分到).toEqual([两边, 两边]);
    当(老板, "ADMIN");
    expect(await 设自动分配参与(两边, "禁止")).toEqual({ ok: true });
    当(市场);
    const L = await 建线索("L");
    expect(await 自动分配线索(L)).toMatchObject({ ok: false, error: expect.stringMatching(/^没有能接的人：这条线的人都暂停或禁止了自动分配/) });
    expect(await 负责人(L)).toBe(市场);
    expect(await prisma.entLeadAssign.count({ where: { toUserId: { in: [内贸, 外贸] } } })).toBe(0);
  });

  it("本月分配情况：开着时生效配额是 null（不限），设的配额照样带出来", async () => {
    await 配(外贸, 5);
    await setSetting(不设配额key, true);
    const 表 = await 本月分配情况();
    expect(表?.find((r) => r.userId === 外贸)).toMatchObject({ 配额: null, 设的配额: 5 });
    await setSetting(不设配额key, false);
    expect((await 本月分配情况())?.find((r) => r.userId === 外贸)).toMatchObject({ 配额: 5, 设的配额: 5 });
  });

  it("项目（新线索）也一样：开着时手动分不查满额、持有上限照样管", async () => {
    const 客户 = (await prisma.customer.create({ data: { name: "客户乙", phone: "13912000000", salesOwnerId: 市场, bizLine: "暂不分配" } })).id;
    const 建项目 = async (name: string, bizLine: string | null = "外贸") => (await prisma.project.create({ data: { name, customerId: 客户, ownerId: 市场, creatorId: 市场, bizLine } })).id;
    await 配(外贸, 0);
    当(市场);
    expect(await 分配线索({ projectId: await 建项目("P"), toUserId: 外贸 })).toMatchObject({ ok: false, error: expect.stringContaining("分满了") });
    await setSetting(不设配额key, true);
    expect(await 分配线索({ projectId: await 建项目("Q"), toUserId: 外贸 })).toEqual({ ok: true });
    const 规则们 = 合上改动(默认组织规则, { 公海: { 持有上限开: true, 默认上限: 1 } });
    if ("error" in 规则们) throw new Error(规则们.error);
    await 存组织规则(规则们);
    expect(await 分配线索({ projectId: await 建项目("R"), toUserId: 外贸 })).toMatchObject({ ok: false, error: expect.stringContaining("持有上限") });
    // 自动分配：内贸项目只在内贸这条线挑（内贸、两边都 0 条，内贸进池早），不看持有上限。按项目业务线挑是非市场成员发起的口径（P-转-26）
    当(总管, "SALES");
    expect(await 自动分配线索(await 建项目("S", "内贸"), { 项目: true })).toMatchObject({ ok: true, toUserId: 内贸, 配额: null });
    // 外贸项目：只在外贸这条线挑（外贸、没标线的两边），不会给内贸；两边禁止后只剩外贸，他到了持有上限照样分（自动分配不看持有上限）
    await setSetting(自动分配不参与key, { [销售经理]: "禁止", [虚线经理]: "禁止", [两边]: "禁止" });
    expect(await 自动分配线索(await 建项目("T"), { 项目: true })).toMatchObject({ ok: true, toUserId: 外贸 });
  });
});

describe("新线索按项目业务线分、并发不覆盖（11-01 QA #4 / #5、A4 / A9）", () => {
  let 客户: string;
  const 建项目 = async (name: string, data: Partial<{ ownerId: string; bizLine: string | null; awaitAssignAt: Date | null; pooledAt: Date | null }> = {}) =>
    (await prisma.project.create({ data: { name, customerId: 客户, ownerId: 市场, creatorId: 市场, ...data } })).id;
  const 项目 = (id: string) => prisma.project.findUniqueOrThrow({ where: { id } });

  beforeEach(async () => {
    await 开();
    客户 = (await prisma.customer.create({ data: { name: "客户乙", phone: "13912000000", salesOwnerId: 市场, bizLine: "暂不分配" } })).id;
    for (const [i, id] of [销售经理, 虚线经理, 内贸, 外贸, 两边].entries()) await prisma.user.update({ where: { id }, data: { createdAt: new Date(2026, 0, i + 1) } });
    await setSetting(自动分配不参与key, [销售经理, 虚线经理]);
    // 这一组按默认的不设配额（不限额）走
    await setSetting(不设配额key, true);
    当(市场);
  });

  it("QA #4 并发：两个人同时把同一条分给不同的人，只有一个成，另一个回「已被分配」，不覆盖", async () => {
    const P = await 建项目("并发", { bizLine: "内贸" });
    await prisma.entMember.update({ where: { userId: 两边 }, data: { line: "内贸" } }); // 1212A-70：接手人没设线会被拒，补成内贸（用完还原）
    const [a, b] = await Promise.all([
      分配线索({ projectId: P, toUserId: 内贸, 原负责人: 市场 }),
      分配线索({ projectId: P, toUserId: 两边, 原负责人: 市场 }),
    ]);
    const 成的 = [a, b].filter((r) => r.ok);
    const 败的 = [a, b].filter((r) => !r.ok);
    expect(成的).toHaveLength(1);
    expect(败的).toHaveLength(1);
    expect(败的[0]).toMatchObject({ ok: false, 已被分配: true, error: expect.stringContaining("已被分配") });
    const 赢家 = a.ok ? 内贸 : 两边;
    expect((await 项目(P)).ownerId).toBe(赢家);
    expect(await prisma.entLeadAssign.count({ where: { projectId: P } })).toBe(1);
    expect(await prisma.projectNodeLog.count({ where: { projectId: P, kind: "transfer" } })).toBe(1);
    await prisma.entMember.update({ where: { userId: 两边 }, data: { line: null } });
  });

  it("QA #4 公海里清了负责人的（ownerId 空串，C-01）：界面交「没人」照样能分，不误报「已被分配」", async () => {
    const P = await 建项目("公海的", { bizLine: "内贸", ownerId: "", pooledAt: new Date() });
    // 11-18：线索公海里的项目只有能管公海的人能分（市场管理不能，ent-assign-lead-pool-guard）
    当(销售经理);
    expect(await 分配线索({ projectId: P, toUserId: 内贸, 原负责人: "" })).toEqual({ ok: true });
    expect((await 项目(P)).ownerId).toBe(内贸);
    const Q = await 建项目("公海的二", { bizLine: "外贸", ownerId: "", pooledAt: new Date() });
    expect(await 自动分配线索(Q, { 项目: true, 原负责人: null })).toMatchObject({ ok: true });
    expect([外贸, 两边]).toContain((await 项目(Q)).ownerId);
  });

  it("QA #4 并发：手动指派和自动分配同时点，只分一次", async () => {
    const P = await 建项目("并发二", { bizLine: "外贸" });
    const [a, b] = await Promise.all([
      分配线索({ projectId: P, toUserId: 外贸, 原负责人: 市场 }),
      自动分配线索(P, { 项目: true, 原负责人: 市场 }),
    ]);
    expect([a, b].filter((r) => r.ok)).toHaveLength(1);
    expect([a, b].find((r) => !r.ok)).toMatchObject({ 已被分配: true });
    expect(await prisma.entLeadAssign.count({ where: { projectId: P } })).toBe(1);
  });

  it("X-77 验证中（等复核、等销售）的线索不能分配、不能改负责人：手动、自动、批量、改项目都拦，负责人不动、不留分配行", async () => {
    const 等复核 = await 建项目("验甲", { bizLine: "内贸" });
    await prisma.entLeadVerify.create({ data: { projectId: 等复核, verdict: "初验无效", pending: "市场复核" } });
    const 客户丁 = (await prisma.customer.create({ data: { name: "客户丁", phone: "13900000002", salesOwnerId: 市场 } })).id;
    const 等销售 = (await prisma.project.create({ data: { name: "验乙", customerId: 客户丁, ownerId: 市场, creatorId: 市场, bizLine: "内贸" } })).id;
    await prisma.entLeadVerify.create({ data: { projectId: 等销售, verdict: "初验无效", pending: "销售终验" } });
    expect(await 分配线索({ projectId: 等复核, toUserId: 内贸 })).toMatchObject({ ok: false, error: expect.stringContaining("验证中") });
    expect(await 自动分配线索(等销售, { 项目: true })).toMatchObject({ ok: false, error: expect.stringContaining("验证中") });
    const r = await 批量自动分配([等复核, 等销售], { 项目: true });
    expect(r.ok && r.结果.map((x) => x.ok)).toEqual([false, false]);
    expect(await 改项目({ id: 市场, role: "SALES" }, 等销售, { ownerId: 内贸 })).toMatchObject({ ok: false, error: expect.stringContaining("验证中") });
    for (const id of [等复核, 等销售]) expect((await 项目(id)).ownerId).toBe(市场);
    expect(await prisma.entLeadAssign.count()).toBe(0);
    // 挑不到人才标待分配：验证中被拦的不标
    expect((await 项目(等复核)).awaitAssignAt).toBeNull();
    // 验证走完（pending 清空）照常能分
    await prisma.entLeadVerify.update({ where: { projectId: 等复核 }, data: { pending: null } });
    expect(await 分配线索({ projectId: 等复核, toUserId: 内贸 })).toEqual({ ok: true });
  });

  it("X-89 批量自动分配带每行看到的负责人：哪行被别人先分走就只那行回「已被分配」，其余照分", async () => {
    const 甲 = await 建项目("批甲", { bizLine: "内贸" });
    // 乙另一位客户：分乙时客户连名下项目转给销售（X-18），不能把甲也带走
    const 客户丙 = (await prisma.customer.create({ data: { name: "客户丙", phone: "13900000001", salesOwnerId: 市场 } })).id;
    const 乙 = (await prisma.project.create({ data: { name: "批乙", customerId: 客户丙, ownerId: 市场, creatorId: 市场, bizLine: "内贸" } })).id;
    // 乙在界面上看到的是市场，点之前被别人手动分给了内贸
    expect(await 分配线索({ projectId: 乙, toUserId: 内贸, 原负责人: 市场 })).toEqual({ ok: true });
    const r = await 批量自动分配([甲, 乙], { 项目: true, 原负责人们: { [甲]: 市场, [乙]: 市场 } });
    if (!r.ok) throw new Error(r.error);
    expect(r.结果[0]).toMatchObject({ leadId: 甲, ok: true });
    expect(r.结果[1]).toMatchObject({ leadId: 乙, ok: false, 已被分配: true });
    expect((await 项目(乙)).ownerId).toBe(内贸);
    expect(await prisma.entLeadAssign.count({ where: { projectId: 乙 } })).toBe(1);
    // 老线索表同样；没交的行（老页面）照常按刚读到的分
    const L = await 建线索("批老", 市场);
    expect(await 分配线索({ leadId: L, toUserId: 内贸, 原负责人: 市场 })).toEqual({ ok: true });
    const r2 = await 批量自动分配([L], { 原负责人们: { [L]: 市场 } });
    expect(r2.ok && r2.结果[0]).toMatchObject({ ok: false, 已被分配: true });
    expect(await 负责人(L)).toBe(内贸);
    // 公海里清了负责人的（ownerId 空串）：交空串 = 没人，照常分
    const 丙 = await 建项目("批丙", { bizLine: "外贸", ownerId: "", pooledAt: new Date() });
    当(销售经理); // 线索公海里的由能管公海的人分（11-18）
    const r3 = await 批量自动分配([丙], { 项目: true, 原负责人们: { [丙]: "" } });
    expect(r3.ok && r3.结果[0]).toMatchObject({ ok: true });
  });

  it("QA #4 界面上看到的负责人过时了（别人刚分走）：手动、自动都回「已被分配」，负责人不动", async () => {
    // 1212A-70h：「两边」没设业务线，按新规则接不了有线的项目；这条测的是「已被分配」不是线，给他设成内贸
    await prisma.entMember.update({ where: { userId: 两边 }, data: { line: "内贸" } });
    const P = await 建项目("过时", { bizLine: "内贸" });
    expect(await 分配线索({ projectId: P, toUserId: 内贸, 原负责人: 市场 })).toEqual({ ok: true });
    expect(await 分配线索({ projectId: P, toUserId: 两边, 原负责人: 市场 })).toMatchObject({ ok: false, 已被分配: true });
    expect(await 自动分配线索(P, { 项目: true, 原负责人: 市场 })).toMatchObject({ ok: false, 已被分配: true });
    expect((await 项目(P)).ownerId).toBe(内贸);
    expect(await prisma.entLeadAssign.count({ where: { projectId: P } })).toBe(1);
    // 老线索表同样
    const L = await 建线索("老线索", 市场);
    expect(await 分配线索({ leadId: L, toUserId: 内贸, 原负责人: 市场 })).toEqual({ ok: true });
    expect(await 分配线索({ leadId: L, toUserId: 外贸, 原负责人: 市场 })).toMatchObject({ ok: false, 已被分配: true });
    expect(await 自动分配线索(L, { 原负责人: 市场 })).toMatchObject({ ok: false, 已被分配: true });
    expect(await 负责人(L)).toBe(内贸);
    // 没交看到的负责人（老页面）：照常分
    expect(await 分配线索({ projectId: P, toUserId: 两边 })).toEqual({ ok: true });
    expect((await 项目(P)).ownerId).toBe(两边);
  });

  it("1214A 界面看到的是待分配、现在已被分好（接手人没变也算）：回「已被分配」写清现在在谁名下，不覆盖；没带这个标的照旧", async () => {
    await prisma.entMember.update({ where: { userId: 两边 }, data: { line: "内贸" } });
    const 现在 = new Date(0); // 只用来标「待分配」，不参与判断
    const P = await 建项目("先分好", { bizLine: "内贸", ownerId: 内贸 });
    // 库里已不是待分配（awaitAssignAt 空）、负责人 = 内贸；界面还以为是待分配、负责人也是内贸
    const 名 = (await prisma.user.findUniqueOrThrow({ where: { id: 内贸 }, select: { name: true } })).name;
    expect(await 分配线索({ projectId: P, toUserId: 两边, 原负责人: 内贸, 原待分配: true })).toMatchObject({ ok: false, 已被分配: true, error: expect.stringContaining(名) });
    expect((await 项目(P)).ownerId).toBe(内贸);
    // 真的还是待分配：照分
    await prisma.project.update({ where: { id: P }, data: { awaitAssignAt: 现在 } });
    expect(await 分配线索({ projectId: P, toUserId: 两边, 原负责人: 内贸, 原待分配: true })).toEqual({ ok: true });
    expect((await 项目(P)).ownerId).toBe(两边);
    // 不带这个标（改派、老页面）：不受影响
    expect(await 分配线索({ projectId: P, toUserId: 内贸, 原负责人: 两边 })).toEqual({ ok: true });
  });

  it("QA #5 自动分配按项目业务线挑人：内贸项目只给内贸线的人，外贸项目只给外贸线的人", async () => {
    // 按项目业务线挑人是非市场成员发起的口径；市场成员（市场管理、渠运）发起按客户区域定（P-转-26，ent-full-assign 那组）
    当(总管, "SALES");
    const 内们 = new Set<string>(), 外们 = new Set<string>();
    for (let i = 0; i < 4; i++) {
      const r1 = await 自动分配线索(await 建项目(`内${i}`, { bizLine: "内贸" }), { 项目: true });
      const r2 = await 自动分配线索(await 建项目(`外${i}`, { bizLine: "外贸" }), { 项目: true });
      if (!r1.ok || !r2.ok) throw new Error(JSON.stringify([r1, r2]));
      内们.add(r1.toUserId);
      外们.add(r2.toUserId);
    }
    // 1212A-70h：旧断言内贸项目的候选是 [内贸, 两边]、外贸是 [外贸, 两边]（没设线的「两边」两条线都进）；
    // 新规则（E-1246：接手人没设线也拒）下「两边」没设线，哪条线都不进 → 内贸只剩内贸、外贸只剩外贸
    expect([...内们].sort()).toEqual([内贸]);
    expect([...外们].sort()).toEqual([外贸]);
    // 界面传来的线不算数：内贸项目传外贸也只在内贸线挑
    const r = await 自动分配线索(await 建项目("传错线", { bizLine: "内贸" }), { 项目: true, line: "外贸" });
    expect(r.ok && r.toUserId === 内贸).toBe(true);
  });

  it("QA #5「暂不分配」的项目不进自动分配，负责人不动；批量也一样", async () => {
    // 按项目业务线挑人是非市场成员发起的口径；市场成员（市场管理、渠运）发起按客户区域定（P-转-26，ent-full-assign 那组）
    当(总管, "SALES");
    const P = await 建项目("暂不", { bizLine: "暂不分配", awaitAssignAt: new Date() });
    expect(await 自动分配线索(P, { 项目: true })).toMatchObject({ ok: false, 暂不分配: true, error: expect.stringContaining("暂不分配") });
    const r = await 批量自动分配([P], { 项目: true });
    expect(r.ok && r.结果[0]).toMatchObject({ ok: false, 暂不分配: true });
    expect(await 项目(P)).toMatchObject({ ownerId: 市场, awaitAssignAt: expect.any(Date) });
    expect(await prisma.entLeadAssign.count()).toBe(0);
  });

  it("QA #5 这条线没人能接：不抛错，回 待分配，留在新线索（待分配的仍待分配）", async () => {
    // 按项目业务线挑人是非市场成员发起的口径；市场成员（市场管理、渠运）发起按客户区域定（P-转-26，ent-full-assign 那组）
    当(总管, "SALES");
    await setSetting(自动分配不参与key, { [销售经理]: "禁止", [虚线经理]: "禁止", [外贸]: "暂停", [两边]: "禁止" });
    const 待 = await 建项目("待分配的", { bizLine: "外贸", awaitAssignAt: new Date() });
    const r = await 自动分配线索(待, { 项目: true });
    expect(r).toMatchObject({ ok: false, 待分配: true, error: expect.stringContaining("已留在新线索待分配") });
    expect(await 项目(待)).toMatchObject({ ownerId: 市场, awaitAssignAt: expect.any(Date), pooledAt: null });
    // 已经待分配的：不再提醒
    expect(await 读满额提醒(总管)).toEqual([]);
    // X-85（A10）：还没待分配的挑不到人 = 标成待分配，提醒能分配的人（总管理、市场管理、销售管理）
    const 普通 = await 建项目("普通的", { bizLine: "外贸" });
    expect(await 自动分配线索(普通, { 项目: true })).toMatchObject({ ok: false, 待分配: true, error: expect.stringContaining("已标成待分配") });
    expect(await 项目(普通)).toMatchObject({ ownerId: 市场, awaitAssignAt: expect.any(Date), pooledAt: null });
    for (const 谁 of [总管, 市场, 销售经理]) expect(await 读满额提醒(谁)).toMatchObject([{ title: "待分配：1 条新线索没自动分出去", body: expect.stringContaining("普通的") }]);
    expect(await 读满额提醒(内贸)).toEqual([]);
    // 内贸这条线还有人：照常分给内贸
    expect(await 自动分配线索(await 建项目("内贸的", { bizLine: "内贸" }), { 项目: true })).toMatchObject({ ok: true, toUserId: 内贸 });
    // 按配额分时都满额，也一样不抛错
    await setSetting(不设配额key, false);
    await setSetting(自动分配不参与key, [销售经理, 虚线经理]);
    for (const id of [外贸, 两边]) await 配(id, 0);
    expect(await 自动分配线索(普通, { 项目: true })).toMatchObject({ ok: false, 待分配: true });
    expect(await prisma.entLeadAssign.count({ where: { projectId: { in: [待, 普通] } } })).toBe(0);
  });

  it("X-85 批量：挑不到人的几条都标成待分配，合成一条待分配提醒；已待分配的不重复提醒，也不另发满额", async () => {
    // 按项目业务线挑人是非市场成员发起的口径；市场成员（市场管理、渠运）发起按客户区域定（P-转-26，ent-full-assign 那组）
    当(总管, "SALES");
    await setSetting(自动分配不参与key, { [销售经理]: "禁止", [虚线经理]: "禁止", [外贸]: "暂停", [两边]: "禁止" });
    const 甲 = await 建项目("甲", { bizLine: "外贸" });
    const 乙 = await 建项目("乙", { bizLine: "外贸" });
    const 早 = await 建项目("早就待分配", { bizLine: "外贸", awaitAssignAt: new Date(2026, 0, 1) });
    const r = await 批量自动分配([甲, 乙, 早], { 项目: true });
    expect(r.ok && r.结果.map((x) => [x.ok, !x.ok && x.待分配])).toEqual([[false, true], [false, true], [false, true]]);
    for (const id of [甲, 乙]) expect((await 项目(id)).awaitAssignAt).toEqual(expect.any(Date));
    expect((await 项目(早)).awaitAssignAt).toEqual(new Date(2026, 0, 1));
    const 提醒 = await 读满额提醒(总管);
    expect(提醒).toHaveLength(1);
    expect(提醒[0]).toMatchObject({ title: "待分配：2 条新线索没自动分出去", body: expect.stringMatching(/^甲、乙（/) });
  });

  it("老项目没填业务线：按负责人的线（负责人没设 = 内贸）", async () => {
    // 按项目业务线挑人是非市场成员发起的口径；市场成员（市场管理、渠运）发起按客户区域定（P-转-26，ent-full-assign 那组）
    当(总管, "SALES");
    const 外的 = await 建项目("外贸人建的", { ownerId: 外贸, bizLine: null });
    const r = await 自动分配线索(外的, { 项目: true });
    // 外贸自己是现负责人跳过；旧断言「只剩两边」，新规则下两边没设线接不了 → 回待分配；另一位外贸线的销售进来才有人接
    expect(r).toMatchObject({ ok: false, 待分配: true });
    const 外二 = (await prisma.user.create({ data: { email: "out2", name: "外贸小钱", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 外二, bizRole: "sales", line: "外贸", managerId: 销售经理 } });
    const 外的二 = await 建项目("外贸人建的二", { ownerId: 外贸, bizLine: null });
    expect(await 自动分配线索(外的二, { 项目: true })).toMatchObject({ ok: true, toUserId: 外二 });
    expect(await 项目分配线(await 建项目("市场建的", { bizLine: null }))).toMatchObject({ 线: "内贸" });
  });

  it("A9 手动指派可选的人按项目业务线过滤，去掉暂停 / 禁止的；名单外的指派不进", async () => {
    await setSetting(自动分配不参与key, { [销售经理]: "禁止", [虚线经理]: "禁止", [两边]: "暂停" });
    const 内 = await 建项目("内", { bizLine: "内贸" });
    const 外 = await 建项目("外", { bizLine: "外贸" });
    const 暂 = await 建项目("暂", { bizLine: "暂不分配" });
    expect(await 项目分配线(内)).toEqual({ 线: "内贸", 可选: [内贸], 市场转客户: true, 原是市场成员: true, 在公海: false });
    expect(await 项目分配线(外)).toEqual({ 线: "外贸", 可选: [外贸], 市场转客户: true, 原是市场成员: true, 在公海: false });
    const 暂的 = await 项目分配线(暂);
    expect(暂的?.线).toBe("暂不分配");
    expect([...(暂的?.可选 ?? [])].sort()).toEqual([内贸, 外贸].sort());
    // 名单外：线对不上、暂停了、禁止的、不是销售
    for (const [p, 谁] of [[内, 外贸], [外, 内贸], [内, 两边], [外, 销售经理], [暂, 渠道]] as const) {
      expect(await 分配线索({ projectId: p, toUserId: 谁 })).toMatchObject({ ok: false });
    }
    expect(await 分配线索({ projectId: 内, toUserId: 外贸 })).toMatchObject({ error: expect.stringContaining("只能指派给正常参与自动分配") });
    expect(await prisma.entLeadAssign.count()).toBe(0);
    // 暂不分配的项目可以手动指派给任一条线正常参与的人
    expect(await 分配线索({ projectId: 暂, toUserId: 外贸 })).toEqual({ ok: true });
    // 销售经理、总管理员同样能指派；销售、渠道看不到名单
    当(销售经理);
    expect(await 项目分配线(内)).toMatchObject({ 线: "内贸" });
    当(总管);
    expect(await 分配线索({ projectId: 内, toUserId: 内贸 })).toEqual({ ok: true });
    for (const 谁 of [内贸, 渠道]) {
      当(谁);
      expect(await 项目分配线(外)).toBeNull();
    }
  });

  it("A4 / A5 各条线勾部门：只有总管理员能设；勾了按部门（连下级）挑，两层（部门 + 个人参与）都满足才挑", async () => {
    const 一组 = (await prisma.entDept.create({ data: { name: "一组" } })).id;
    const 一组下 = (await prisma.entDept.create({ data: { name: "一组下", parentId: 一组 } })).id;
    const 二组 = (await prisma.entDept.create({ data: { name: "二组" } })).id;
    await prisma.entMember.update({ where: { userId: 外贸 }, data: { deptId: 一组下 } }); // 标的外贸，部门在内贸勾的组里
    await prisma.entMember.update({ where: { userId: 内贸 }, data: { deptId: 二组 } });
    // 1212A-70h：「两边」没设线按新规则接不了任何有线的项目；这条测部门勾选，给他设成内贸（和他所在的内贸勾选组一致）
    await prisma.entMember.update({ where: { userId: 两边 }, data: { deptId: 一组, line: "内贸" } });

    for (const 谁 of [市场, 销售经理, 内贸]) {
      当(谁);
      expect(await 设线部门({ 内贸: [一组], 外贸: [] })).toMatchObject({ ok: false, error: expect.stringContaining("只有总管理员") });
      expect((await 读线部门设置())?.能改).toBe(false);
    }
    expect(await getSetting(线部门key)).toBeNull();
    当(总管);
    expect(await 设线部门({ 内贸: ["不存在的"], 外贸: [] })).toMatchObject({ ok: false, error: expect.stringContaining("不在了") });
    当(老板, "ADMIN");
    expect(await 设线部门({ 内贸: [一组], 外贸: [] })).toEqual({ ok: true });
    expect(await 读线部门设置()).toEqual({ 设的: { 内贸: [一组], 外贸: [] }, 还没勾: ["外贸"], 能改: true });

    当(市场);
    // 内贸线手动指派：一组连下级 = 外贸、两边；内贸本人在二组没勾，但他本人事业部（业务线标记）是内贸，也能被指定
    // （11-18 第 8 题 B：部门没勾只是不进自动分配，正常参与的照样能指定）；自动分配仍只在勾的部门里挑（下面）
    expect([...((await 项目分配线(await 建项目("内看", { bizLine: "内贸" })))?.可选 ?? [])].sort()).toEqual([两边, 内贸].sort()); // 1212A-70h：旧断言含外贸（部门在内贸勾的组里）；新规则下标外贸的人不能接内贸项目，不进名单
    const 拿到 = new Set<string>();
    for (let i = 0; i < 3; i++) {
      const r = await 自动分配线索(await 建项目(`内${i}`, { bizLine: "内贸" }), { 项目: true });
      if (!r.ok) throw new Error(r.error);
      拿到.add(r.toUserId);
    }
    // 旧断言 [外贸, 两边]（标外贸的人因为部门在内贸勾的组里也进内贸候选）；新规则（E-1246）下标外贸的人不能接内贸项目 → 只剩两边（已设内贸线）
    expect([...拿到].sort()).toEqual([两边]);
    // 部门勾着、个人暂停了：不挑；内贸线再没有别人能接 → 回待分配（旧断言：挑到外贸）
    await setSetting(自动分配不参与key, { [销售经理]: "禁止", [虚线经理]: "禁止", [两边]: "暂停" });
    for (let i = 0; i < 2; i++) expect(await 自动分配线索(await 建项目(`停${i}`, { bizLine: "内贸" }), { 项目: true })).toMatchObject({ ok: false, 待分配: true });
    // 外贸线没勾：退回成员标记（外贸线的人；两边暂停）
    expect(await 自动分配线索(await 建项目("外看", { bizLine: "外贸" }), { 项目: true })).toMatchObject({ ok: true, toUserId: 外贸 });
  });
});
