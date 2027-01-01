/**
 * 项目详情的编辑项目、项目组，设置里的两个上级（projects/actions.ts）。
 * 钉的是：开关关着一律拦、一行不写；写成了留一条操作记录；没改动不留记录。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "甲", email: "a@x", role: "ADMIN", title: "管理员", avatar: null },
  开: true,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: mocks.开 }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 种消息, 读了 } from "./helpers/notice-wiring";
import { 改组织规则, 预览超时回收 } from "@/actions/project-rule-actions";
import { 加项目组员, 换项目组员角色, 移出项目组员, 回项目邀请 } from "@/actions/project-member-actions";
import { 编辑项目 } from "@/actions/project-edit-actions";
import { 记项目沟通Action } from "@/actions/project-followup-actions";
import { 角色字典 } from "@/lib/project/db";
import { 读组织规则 } from "@/lib/project-core/org-rules-store";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 默认组织规则 } from "@/lib/project-core/org-rules";

let 甲: string;
let 乙: string;
let 项目id: string;
let 客户id: string;

const 记录 = () => prisma.auditLog.findMany({ orderBy: { at: "asc" }, select: { entity: true, entityId: true, summary: true } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  mocks.开 = true;
  甲 = (await prisma.user.create({ data: { email: "jia", name: "甲", title: "", role: "ADMIN", password: "x" } })).id;
  乙 = (await prisma.user.create({ data: { email: "yi", name: "乙", title: "", role: "SALES", password: "x" } })).id;
  // 11-01 权限只认业务角色：甲 = 总管理（改组织规则），乙 = 销售
  await prisma.entMember.createMany({ data: [{ userId: 甲, bizRole: "director" }, { userId: 乙 }] });
  mocks.user = { ...mocks.user, id: 甲, role: "ADMIN" };
  const c = await prisma.customer.create({ data: { name: "客户", phone: "13800000001", salesOwnerId: 甲 } });
  客户id = c.id;
  项目id = (await prisma.project.create({ data: { name: "一期", customerId: c.id, ownerId: 甲, creatorId: 甲 } })).id;
});

describe("开关关着", () => {
  it("编辑项目、加人、换角色、移出都拦，一行不写", async () => {
    const [r] = await 角色字典();
    const m = await prisma.projectMember.create({ data: { projectId: 项目id, userId: 甲, inviteStatus: "JOINED" } });
    mocks.开 = false;
    for (const x of [
      await 编辑项目(项目id, { name: "二期" }),
      await 加项目组员(项目id, 乙, r.id),
      await 换项目组员角色(m.id, r.id),
      await 移出项目组员(m.id),
    ]) expect(x).toMatchObject({ ok: false, error: expect.stringContaining("没开") });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })).name).toBe("一期");
    expect(await prisma.projectMember.findMany({ select: { userId: true, roleId: true } })).toEqual([{ userId: 甲, roleId: null }]);
    expect(await 记录()).toEqual([]);
  });
});

describe("操作记录", () => {
  it("编辑项目记改了哪几样；没改动不记", async () => {
    expect(await 编辑项目(项目id, { name: "二期", amount: 100 })).toEqual({ ok: true });
    expect(await 编辑项目(项目id, { name: "二期", amount: 100 })).toEqual({ ok: true });
    expect(await 记录()).toEqual([{ entity: "Project", entityId: 项目id, summary: "编辑项目「二期」：改了名称、金额" }]);
  });

  it("项目组加人、换角色、移出各记一条，挂在项目上", async () => {
    const [r] = await 角色字典();
    expect(await 加项目组员(项目id, 乙, null)).toEqual({ ok: true });
    const m = await prisma.projectMember.findFirstOrThrow();
    expect(await 换项目组员角色(m.id, r.id)).toEqual({ ok: true });
    expect(await 换项目组员角色(m.id, r.id)).toEqual({ ok: true });
    expect(await 移出项目组员(m.id)).toEqual({ ok: true });
    expect(await 记录()).toEqual([
      { entity: "ProjectMember", entityId: 项目id, summary: "加进项目「一期」的项目组：乙" },
      { entity: "ProjectMember", entityId: 项目id, summary: `项目「一期」的项目组：乙 角色改成「${r.name}」` },
      { entity: "ProjectMember", entityId: 项目id, summary: "移出项目「一期」的项目组：乙" },
    ]);
  });

});

describe("改组织规则（企业版持有上限）", () => {
  beforeEach(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); });
  afterEach(() => { vi.unstubAllEnvs(); });

  it("不是企业版：老板也改不了，一行不写", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    expect(await 改组织规则({ 公海: { 持有上限开: true } })).toMatchObject({ ok: false, error: expect.stringContaining("企业版") });
    expect((await 读组织规则()).公海.持有上限开).toBe(false);
    expect(await 预览超时回收({ 超时回收: { 开: true } })).toMatchObject({ ok: false, error: expect.stringContaining("企业版") });
    // 在项目上记沟通也是企业版的：拦下，一条跟进不写（照原来去客户页记）
    expect(await 记项目沟通Action(项目id, { type: "PHONE", content: "聊了", occurredAt: "2026-10-20 10:00" })).toMatchObject({ ok: false, error: expect.stringContaining("企业版") });
    expect(await prisma.followUp.count()).toBe(0);
    expect(await 记录()).toEqual([]);
  });

  it("老板开、设默认和单独上限，存下并留记录；再关", async () => {
    expect(await 改组织规则({ 公海: { 持有上限开: true } })).toEqual({ ok: true, 收回: 0 });
    expect(await 改组织规则({ 公海: { 默认上限: 8, 每人上限: { [乙]: 3 } } })).toEqual({ ok: true, 收回: 0 });
    expect((await 读组织规则()).公海).toEqual({ 持有上限开: true, 默认上限: 8, 每人上限: { [乙]: 3 }, 多项目客户: "客户可转让" });
    expect(await 改组织规则({ 公海: { 持有上限开: false } })).toEqual({ ok: true, 收回: 0 });
    expect((await 读组织规则()).公海).toMatchObject({ 持有上限开: false, 默认上限: 8 });
    expect((await 记录()).map((r) => r.summary)).toEqual([
      "组织规则：项目持有上限：关 → 开",
      "组织规则：项目持有上限默认：30 个 → 8 个；项目持有上限单设：0 人 → 1 人",
      "组织规则：项目持有上限：开 → 关",
    ]);
  });

  it("超时回收：保存前先看会收回几个，保存后当场收回、返回个数", async () => {
    const p = await prisma.project.update({ where: { id: 项目id }, data: { createdAt: new Date(Date.now() - 10 * 86400_000) } });
    const 改 = { 超时回收: { 开: true, 起算日: null, 节点天数: { [p.node]: 3 } } };
    // 起算日改前的值显式存进去（代码里没有默认起算日，12-05）
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: "2026-11-01" } });
    invalidateSettingsCache();
    expect(await 预览超时回收(改)).toEqual({ ok: true, 个数: 1, 团队: false });
    expect((await 读组织规则()).超时回收.开).toBe(false);
    expect(await 改组织规则(改)).toEqual({ ok: true, 收回: 1 });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })).pooledAt).not.toBeNull();
    expect((await 记录()).map((r) => r.summary)).toContain(`组织规则：超时回收：关 → 开；超时回收处理时长：${p.node} 默认 7 天 → 3 天；超时计时起算日：2026-11-01 → 不设`);
    mocks.user = { ...mocks.user, id: 乙, role: "SALES" };
    // 11-01 权限只认业务角色：企业版报错不再说老板
    expect(await 预览超时回收(改)).toMatchObject({ ok: false, error: expect.stringContaining("只有系统管理员") });
  });

  it("超时回收关着时：预览恒为 0、能改节点天数保存且不触发回收（T-0180）", async () => {
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 开: false, 起算日: null } });
    invalidateSettingsCache();
    await prisma.project.update({ where: { id: 项目id }, data: { createdAt: new Date(0) } });
    const 改 = { 超时回收: { 节点天数: { 潜客培育: 3 } } };
    expect(await 预览超时回收(改)).toEqual({ ok: true, 个数: 0, 团队: false });
    expect(await 改组织规则(改)).toEqual({ ok: true, 收回: 0 });
    expect((await 读组织规则()).超时回收).toMatchObject({ 开: false, 节点天数: { 潜客培育: 3 } });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })).pooledAt).toBeNull();
  });

  it("节点推进：老板配必填、开关，存下并留记录；配不能配的节点拦", async () => {
    expect(await 改组织规则({ 节点推进: { 开: true, 必填: { 潜客培育: ["联系方式", "来源"], 线索验证: [] } } })).toEqual({ ok: true, 收回: 0 });
    // 11-19 第 25 题：第一次打开记下生效时刻（只管这之后新建的项目），和开关存在同一份组织规则里
    const 第一次 = (await 读组织规则()).节点推进;
    expect(第一次).toEqual({ 开: true, 必填: { 潜客培育: ["联系方式", "来源"] }, 生效于: expect.any(String), 范围: "全部" });
    expect(await 改组织规则({ 节点推进: { 开: false } })).toEqual({ ok: true, 收回: 0 });
    expect((await 读组织规则()).节点推进.生效于).toBe(第一次.生效于);
    expect(await 改组织规则({ 节点推进: { 必填: { 尾款结算: ["金额"] } } })).toMatchObject({ ok: false, error: expect.stringContaining("不能配必填") });
    // 关了再开：生效时刻保留第一次的，不刷新（范围是「新建」时才用它）
    expect(await 改组织规则({ 节点推进: { 开: true } })).toEqual({ ok: true, 收回: 0 });
    expect((await 读组织规则()).节点推进).toMatchObject({ 开: true, 生效于: 第一次.生效于 });
    // 客户 11-19：默认存量、新建都管；改成只管开启之后新建的，日志写上从哪一刻起
    expect(await 改组织规则({ 节点推进: { 范围: "新建" } })).toEqual({ ok: true, 收回: 0 });
    expect((await 读组织规则()).节点推进).toMatchObject({ 开: true, 范围: "新建", 生效于: 第一次.生效于 });
    expect(await 改组织规则({ 节点推进: { 范围: "乱写" as never } })).toMatchObject({ ok: false, error: expect.stringContaining("管哪些项目") });
    // 摘要写哪项从什么变成什么（设置开关 N9）
    expect((await 记录()).map((r) => r.summary)).toEqual([
      "组织规则：节点推进：关 → 开；节点推进必填：潜客培育 没配 → 联系方式、来源（现在 1 个进程配了必填）",
      "组织规则：节点推进：开 → 关",
      "组织规则：节点推进：关 → 开",
      "组织规则：节点推进管哪些项目：全部项目 → 开启之后新建的",
    ]);
  });

  it("业务员改不了；开关关着拦；填错拦，都不写", async () => {
    mocks.user = { ...mocks.user, id: 乙, role: "SALES" };
    // 11-01 权限只认业务角色：企业版报错不再说老板
    expect(await 改组织规则({ 公海: { 持有上限开: true } })).toMatchObject({ ok: false, error: expect.stringContaining("只有系统管理员") });
    mocks.user = { ...mocks.user, id: 甲, role: "ADMIN" };
    expect(await 改组织规则({ 公海: { 默认上限: 0 } })).toMatchObject({ ok: false, error: expect.stringContaining("1–999") });
    mocks.开 = false;
    expect(await 改组织规则({ 公海: { 持有上限开: true } })).toMatchObject({ ok: false, error: expect.stringContaining("没开") });
    expect((await 读组织规则()).公海.持有上限开).toBe(false);
    expect(await 记录()).toEqual([]);
  });
});

describe("企业版项目组邀请（10-26）", () => {
  afterEach(() => { vi.unstubAllEnvs(); });

  it("邀请记「邀请进」，同意 / 拒绝各记一条；别人替他回不行", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    // 11-01 权限只认业务角色：加组员是项目内容，只有负责人（销售）能做；甲在这条里当负责人的销售
    await prisma.entMember.update({ where: { userId: 甲 }, data: { bizRole: "sales" } });
    expect(await 加项目组员(项目id, 乙, null)).toEqual({ ok: true });
    const m = await prisma.projectMember.findFirstOrThrow({ where: { userId: 乙 } });
    expect(m.inviteStatus).toBe("INVITED");
    // 消息联动：没回成不标；回成了只标本项目这条邀请
    const 键 = [`invite:${项目id}:${乙}:联动`, `invite:别的项目:${乙}:联动`];
    await 种消息(乙, ...键);
    expect(await 回项目邀请(m.id, true)).toMatchObject({ ok: false });
    expect(await 读了(...键)).toEqual([false, false]);
    mocks.user = { ...mocks.user, id: 乙, role: "SALES" };
    expect(await 回项目邀请(m.id, false, "信息不实")).toEqual({ ok: true });
    expect(await 读了(...键)).toEqual([true, false]);
    mocks.user = { ...mocks.user, id: 甲, role: "ADMIN" };
    expect(await 加项目组员(项目id, 乙, null)).toEqual({ ok: true });
    mocks.user = { ...mocks.user, id: 乙, role: "SALES" };
    // 同意了带上打开项目的最终地址（跳转优化 PR-A：项目页会跳客户页的直接给客户页）
    // 组员看得到客户（限定层按项目组放行）→ 项目页会跳客户页：直接给客户页地址，钉死整份回包（漏了 去 就会经过重定向那段空白）
    expect(await 回项目邀请(m.id, true)).toEqual({ ok: true, 去: `/customers/${客户id}?project=${项目id}` });
    expect((await 记录()).map((r) => r.summary)).toEqual([
      expect.stringContaining("邀请进"), expect.stringContaining("拒绝加入"),
      expect.stringContaining("邀请进"), expect.stringContaining("同意加入"),
    ]);
  });

  it("开关关着：回邀请直接拦、一行不写；加人照旧「加进」直接进组", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    expect(await 加项目组员(项目id, 乙, null)).toEqual({ ok: true });
    const m = await prisma.projectMember.findFirstOrThrow({ where: { userId: 乙 } });
    expect(m.inviteStatus).toBe("JOINED");
    mocks.user = { ...mocks.user, id: 乙, role: "SALES" };
    expect(await 回项目邀请(m.id, false)).toMatchObject({ ok: false, error: expect.stringContaining("企业版") });
    expect((await prisma.projectMember.findUniqueOrThrow({ where: { id: m.id } })).inviteStatus).toBe("JOINED");
    expect((await 记录()).map((r) => r.summary)).toEqual([expect.stringContaining("加进")]);
  });
});
