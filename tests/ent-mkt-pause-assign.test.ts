/**
 * 市场管理也能把销售设成「暂停 / 允许参与自动分配」（客户 11-21 选 A）：
 *   - 市场管理（marketing_mgr）能在允许 ↔ 暂停之间拨，对象是能接线索的人（销售、销售管理，同系统管理员那张表）；
 *   - 「禁止」仍只给系统管理员：市场管理不能设禁止，也不能把已经禁止的人改回允许 / 暂停；
 *   - 销售、销售管理、渠运、设了「只看某人」的市场管理都不能改；系统管理员三态照旧；
 *   - 每次改都留操作记录：谁（userName）、何时（at）、对谁（entityId + 名字）、原 → 新；
 *   - 别的后台设置照旧不给市场管理（规则开关、各条线部门、不设配额、组织架构），设置页只多「线索分配」一栏（settings-scope 只个人不变）。
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));

import { prisma } from "@/lib/prisma";
import { setSetting, getSetting } from "@/lib/settings";
import { resetDb } from "./reset";
import { 设自动分配参与, 本月分配情况, 分配候选人, 设不设配额, 设线部门, 设配额 } from "@/app/(app)/leads/assign-actions";
import { 设规则, 建部门 } from "@/app/(app)/settings/org-actions";
import { 自动分配不参与key, 起算时刻key, 参与改动挡, 参与可选, 不设配额key } from "@/lib/enterprise/lead-assign";
import { 只看某人键 } from "@/lib/project-core/org-core";
import { 读组织 } from "@/lib/enterprise/org";
import { 改权限key } from "@/lib/enterprise/edit-perm-table";
import { 设置范围of } from "@/lib/enterprise/settings-scope";
import { 规则 } from "@/lib/enterprise/rules";

let 外贸市场: string, 老板: string, 市场: string, 市场兼渠运: string, 销管: string, 销售: string, 销售乙: string, 渠运: string, 名字: Record<string, string>;

const 当 = (id: string) => { mocks.user = { ...mocks.user, id, name: 名字[id] }; };
const 存的 = () => getSetting(自动分配不参与key);
const 记录 = (entityId: string) => prisma.auditLog.findMany({ where: { entity: "EntLeadAssign", entityId }, orderBy: { at: "asc" } });

beforeEach(async () => {
  await resetDb();
  名字 = {};
  const 人 = async (email: string, name: string, role = "SALES") => {
    const id = (await prisma.user.create({ data: { email, name, title: "", role, password: "x" } })).id;
    名字[id] = name;
    return id;
  };
  老板 = await 人("boss", "老板", "ADMIN");
  市场 = await 人("mkt", "市场甲");
  市场兼渠运 = await 人("mkt2", "市场乙");
  外贸市场 = await 人("mkt3", "市场丙");
  销管 = await 人("smgr", "销管甲");
  销售 = await 人("s1", "销售甲");
  销售乙 = await 人("s2", "销售乙");
  渠运 = await 人("ops", "渠运甲");
  await prisma.entMember.createMany({
    data: [
      { userId: 老板, bizRole: "director" },
      { userId: 市场, bizRole: "marketing_mgr", line: "内贸" },
      { userId: 外贸市场, bizRole: "marketing_mgr", line: "外贸" },
      { userId: 市场兼渠运, bizRole: "marketing_mgr,channel_ops", line: "内贸" },
      { userId: 销管, bizRole: "sales_mgr", line: "内贸" },
      { userId: 销售, bizRole: "sales", line: "内贸", managerId: 销管 },
      { userId: 销售乙, bizRole: "sales", line: "外贸" },
      { userId: 渠运, bizRole: "channel_ops", line: "内贸" },
    ],
  });
  await setSetting(规则.线索分配.key, true);
  await setSetting(不设配额key, true);
  当(老板);
});

describe("市场管理拨暂停 / 允许", () => {
  it("市场管理能把销售、销售管理暂停、再恢复；恢复时记起算时刻（和系统管理员同一套）", async () => {
    当(市场);
    expect(await 设自动分配参与(销售, "暂停")).toEqual({ ok: true });
    expect(await 设自动分配参与(销管, "暂停")).toEqual({ ok: true });
    expect(await 存的()).toEqual({ [销售]: "暂停", [销管]: "暂停" });
    expect(await 设自动分配参与(销售, "允许")).toEqual({ ok: true });
    expect(await 存的()).toEqual({ [销管]: "暂停" });
    // 内贸销售管理第一次进池另有补记（assign-eta），这里只看销售那一条
    expect(Object.keys((await getSetting<Record<string, string>>(起算时刻key)) ?? {})).toContain(销售);
    // 兼渠运的市场管理按并集（P-判定-01）照样能拨
    当(市场兼渠运);
    expect(await 设自动分配参与(销管, "允许")).toEqual({ ok: true });
    expect(await 存的()).toEqual({});
  });

  it("市场管理不能设禁止；不能动已经禁止的人（改允许、改暂停都拦），存着的不变、不留痕", async () => {
    当(市场);
    expect(await 设自动分配参与(销售, "禁止")).toMatchObject({ ok: false, error: expect.stringContaining("「禁止」只有系统管理员") });
    expect(await 设自动分配参与(销售, false)).toMatchObject({ ok: false, error: expect.stringContaining("「禁止」只有系统管理员") });
    expect(await 存的()).toBeNull();
    当(老板);
    expect(await 设自动分配参与(销售, "禁止")).toEqual({ ok: true });
    当(市场);
    for (const 新 of ["允许", "暂停", true] as const) {
      expect(await 设自动分配参与(销售, 新)).toMatchObject({ ok: false, error: expect.stringContaining("「禁止」只有系统管理员") });
    }
    expect(await 存的()).toEqual({ [销售]: "禁止" });
    expect((await 记录(销售)).map((a) => a.userName)).toEqual(["老板"]);
  });

  it("销售、销售管理、渠运不能改；设了「只看某人」的市场管理也不能", async () => {
    for (const who of [销售, 销管, 渠运]) {
      当(who);
      expect(await 设自动分配参与(销售乙, "暂停")).toMatchObject({ ok: false, error: expect.stringMatching(/^只有系统管理员、市场管理能改/) });
    }
    await setSetting(只看某人键, { [市场]: 销售 });
    当(市场);
    expect(await 设自动分配参与(销售乙, "暂停")).toMatchObject({ ok: false, error: expect.stringMatching(/^只有系统管理员、市场管理能改/) });
    expect(await 存的()).toBeNull();
    expect(await prisma.auditLog.count({ where: { entity: "EntLeadAssign" } })).toBe(0);
  });

  it("系统管理员不受影响：三态都能设，市场管理暂停的人他能改禁止、禁止的能解开", async () => {
    当(市场);
    await 设自动分配参与(销售, "暂停");
    当(老板);
    expect(await 设自动分配参与(销售, "禁止")).toEqual({ ok: true });
    expect(await 设自动分配参与(销售, "允许")).toEqual({ ok: true });
    expect(await 设自动分配参与(销售, "暂停")).toEqual({ ok: true });
    expect(await 存的()).toEqual({ [销售]: "暂停" });
  });

  it("每次改都留操作记录：谁、对谁、原 → 新", async () => {
    当(市场);
    await 设自动分配参与(销售, "暂停");
    await 设自动分配参与(销售, "暂停"); // 没变不重复留
    await 设自动分配参与(销售, "允许");
    const 记 = await 记录(销售);
    expect(记.map((a) => [a.userId, a.userName, a.action, a.summary])).toEqual([
      [市场, "市场甲", "update", "暂停 销售甲 参与自动分配（可随时恢复），原为允许"],
      [市场, "市场甲", "update", "恢复 销售甲 参与自动分配，原为暂停"],
    ]);
    expect(记.map((a) => JSON.parse(a.detail!))).toEqual([
      { 对象: "销售甲", 原: "允许", 参与: "暂停" },
      { 对象: "销售甲", 原: "暂停", 参与: "允许" },
    ]);
    expect(记.every((a) => a.at instanceof Date)).toBe(true);
  });

  it("只收能接线索的人：渠运、停用的不收", async () => {
    当(市场);
    expect(await 设自动分配参与(渠运, "暂停")).toMatchObject({ ok: false, error: expect.stringContaining("不是销售") });
  });
});

describe("E-1128 市场管理只管自己这条业务线", () => {
  it("外贸市场管理看不到、也改不了内贸成员（越权调接口被拒、存的不变、不留痕）；内贸市场管理对外贸同理", async () => {
    当(外贸市场);
    expect((await 本月分配情况())!.map((r) => r.userId)).toEqual([销售乙]);
    for (const 目标 of [销售, 销管]) {
      expect(await 设自动分配参与(目标, "暂停")).toMatchObject({ ok: false, error: expect.stringContaining("只能管自己业务线") });
    }
    expect(await 存的()).toBeNull();
    expect(await 设自动分配参与(销售乙, "暂停")).toEqual({ ok: true });
    当(市场);
    expect(await 设自动分配参与(销售乙, "允许")).toMatchObject({ ok: false, error: expect.stringContaining("只能管自己业务线") });
    expect(await 存的()).toEqual({ [销售乙]: "暂停" });
    expect(await prisma.auditLog.count({ where: { entity: "EntLeadAssign" } })).toBe(1);
  });

  it("没设业务线的市场管理不管任何人（按最严），系统管理员全部都管", async () => {
    const 无线 = (await prisma.user.create({ data: { email: "mkt0", name: "市场丁", title: "", role: "SALES", password: "x" } })).id;
    名字[无线] = "市场丁";
    await prisma.entMember.create({ data: { userId: 无线, bizRole: "marketing_mgr" } });
    当(无线);
    expect((await 本月分配情况())!.length).toBe(0);
    expect(await 设自动分配参与(销售, "暂停")).toMatchObject({ ok: false, error: expect.stringContaining("只能管自己业务线") });
    当(老板);
    expect(await 设自动分配参与(销售, "暂停")).toEqual({ ok: true });
    expect(await 设自动分配参与(销售乙, "暂停")).toEqual({ ok: true });
  });
});

describe("E-1128 后续：设置页接口服务端写死按线收敛，弹窗另走只给候选人字段的接口", () => {
  it("本月分配情况不收参数：多传 false 也读不到别线成员（外贸市场管理只有本线，销管只有本线，系统管理员全部）", async () => {
    const 调 = 本月分配情况 as unknown as (x?: boolean) => ReturnType<typeof 本月分配情况>;
    当(外贸市场);
    expect((await 调(false))!.map((r) => r.userId)).toEqual([销售乙]);
    expect((await 调())!.map((r) => r.userId)).toEqual([销售乙]);
    当(销管);
    expect((await 调(false))!.map((r) => r.userId).sort()).toEqual([销管, 销售].sort());
    当(老板);
    expect((await 调(false))!.map((r) => r.userId).sort()).toEqual([销管, 销售, 销售乙].sort());
  });

  it("分配候选人：市场管理 / 销售管理 / 系统管理员各自可见（分配跨线照旧），只带选人要用的列，没有设配额 / 参与可选 / 持有 / 轮到", async () => {
    for (const [谁, 期望] of [[外贸市场, [销管, 销售, 销售乙]], [市场, [销管, 销售, 销售乙]], [销管, [销管, 销售, 销售乙]], [老板, [销管, 销售, 销售乙]]] as const) {
      当(谁);
      const 行 = (await 分配候选人())!;
      expect(行.map((r) => r.userId).sort()).toEqual([...期望].sort());
      expect(Object.keys(行[0]).sort()).toEqual(["userId", "name", "line", "已分", "配额", "加额", "待补", "另补"].sort());
    }
  });

  it("分配候选人：不是分配的人（销售）、没有设配额权限的人拿不到任何人", async () => {
    当(销售);
    expect(await 分配候选人()).toEqual([]);
    当(销售乙);
    expect(await 分配候选人()).toEqual([]);
  });
});

describe("E-1128 设配额也要同线", () => {
  const 配额行 = (id: string) => prisma.entLeadQuota.findUnique({ where: { userId: id } });
  it("改权限勾了市场管理：外贸市场管理看不到内贸行、行上无按钮；跨线设配额被拒、库不变、不留痕；本线照常", async () => {
    await setSetting(改权限key, { 线索配额: ["市场管理"] });
    当(外贸市场);
    const 行 = (await 本月分配情况())!;
    expect(行.map((r) => r.userId)).toEqual([销售乙]);
    expect(行[0]).toMatchObject({ 能设配额: true });
    expect(await 设配额(销售, 5)).toMatchObject({ ok: false, error: expect.stringContaining("只能管自己业务线") });
    expect(await 设配额(销管, 5)).toMatchObject({ ok: false });
    expect(await prisma.entLeadQuota.count()).toBe(0);
    expect(await prisma.auditLog.count({ where: { entity: "EntLeadQuota" } })).toBe(0);
    expect(await 设配额(销售乙, 5)).toEqual({ ok: true });
    expect((await 配额行(销售乙))?.quota).toBe(5);
  });

  it("外贸条线总管理看不到内贸行、也不能给内贸人设配额；系统管理员全放行", async () => {
    const 外总 = (await prisma.user.create({ data: { email: "dir2", name: "外总", title: "", role: "SALES", password: "x" } })).id;
    名字[外总] = "外总";
    await prisma.entMember.create({ data: { userId: 外总, bizRole: "director", line: "外贸" } });
    当(外总);
    expect((await 本月分配情况())!.map((r) => r.userId)).toEqual([销售乙]);
    expect(await 设配额(销售, 5)).toMatchObject({ ok: false, error: expect.stringContaining("只能管自己业务线") });
    expect(await prisma.entLeadQuota.count()).toBe(0);
    expect(await 设配额(销售乙, 6)).toEqual({ ok: true });
    当(老板);
    expect(await 设配额(销售, 7)).toEqual({ ok: true });
    expect(await 设配额(销售乙, 8)).toEqual({ ok: true });
  });

  it("直属上级跨线设配额照旧放行（不看线）", async () => {
    // 外贸销售乙的直属上级设成内贸销管：跨线的直属关系
    await prisma.entMember.update({ where: { userId: 销售乙 }, data: { managerId: 销管 } });
    当(销管);
    expect(await 设配额(销售乙, 9)).toEqual({ ok: true });
    expect((await 配额行(销售乙))?.quota).toBe(9);
  });
});

describe("设置页数据（本月分配情况）", () => {
  it("市场管理看全部能接的人；每行能选：允许 / 暂停，禁止的那行空；系统管理员三态；销售管理不能改", async () => {
    await 设自动分配参与(销售乙, "禁止");
    当(市场);
    const 行 = (await 本月分配情况())!;
    // E-1128：内贸市场管理只看内贸的行，外贸的销售乙不出现
    expect(行.map((r) => r.userId).sort()).toEqual([销管, 销售].sort());
    expect(行.find((r) => r.userId === 销售)).toMatchObject({ 能改参与: true, 参与可选: ["允许", "暂停"] });
    当(外贸市场);
    expect((await 本月分配情况())!.map((r) => r.userId)).toEqual([销售乙]);
    expect((await 本月分配情况())!.find((r) => r.userId === 销售乙)).toMatchObject({ 参与状态: "禁止", 能改参与: false, 参与可选: [] });
    当(老板);
    expect((await 本月分配情况())!.map((r) => r.userId).sort()).toEqual([销管, 销售, 销售乙].sort());
    expect((await 本月分配情况())!.every((r) => r.参与可选.length === 3)).toBe(true);
    当(销管);
    expect((await 本月分配情况())!.some((r) => r.能改参与)).toBe(false);
  });
});

describe("别的后台设置照旧不给市场管理", () => {
  it("规则开关、不设配额、各条线部门、组织架构都拒；设置页仍是只个人", async () => {
    当(市场);
    expect((await 设不设配额(false)).ok).toBe(false);
    expect((await 设线部门({ 内贸: [], 外贸: [] })).ok).toBe(false);
    expect((await 设规则(false, "线索分配")).ok).toBe(false);
    expect((await 建部门("新部门", null)).ok).toBe(false);
    expect(await getSetting(不设配额key)).toBe(true);
    expect(await prisma.entDept.count()).toBe(0);
    const org = await 读组织();
    expect(设置范围of({ id: 市场, role: "SALES" }, org, true)).toMatchObject({ 可看: false, 可改: false, 只个人: true });
  });
});

describe("参与改动挡 / 参与可选（纯判定）", () => {
  it("系统管理员三态随意；市场管理只允许 ↔ 暂停；别人一律不能", async () => {
    const org = await 读组织();
    const 我 = (id: string) => ({ id, role: "SALES" });
    expect(参与可选(org, 我(老板), "禁止")).toEqual(["允许", "暂停", "禁止"]);
    expect(参与可选(org, 我(市场), "允许")).toEqual(["允许", "暂停"]);
    expect(参与可选(org, 我(市场), "暂停")).toEqual(["允许", "暂停"]);
    expect(参与可选(org, 我(市场), "禁止")).toEqual([]);
    expect(参与可选(org, 我(销管), "允许")).toEqual([]);
    expect(参与改动挡(org, 我(市场), "暂停", "允许")).toBeNull();
    expect(参与改动挡(org, 我(市场), "允许", "禁止")).toContain("「禁止」只有系统管理员");
    expect(参与改动挡(org, 我(市场), "禁止", "允许")).toContain("「禁止」只有系统管理员");
  });
});
