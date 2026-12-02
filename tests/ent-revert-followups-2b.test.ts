/**
 * 「改回上一版」2-B 补审（opus，12-01）跟进的几条：
 *   - 第 3 条：回退按现在和上一版真不一样的那几块逐块过「谁能改」，不是只看必填字段；超时回收有变时回退后当场扫一遍（同正常保存）
 *   - 第 2 条：节点推进从关变开时，必填清单没变也按上一版整份清单对全部节点试算
 *   - 第 5 条：比较现值和写入在同一个事务里（条件存组织规则），现值被别人换了就不写
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null },
  挡: new Set<string>(),
  收回: vi.fn(async (..._a: unknown[]) => 0),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
// 只让指定的几项「谁能改」报没权限，别的照真的判（真表里这几项现在都只有系统管理员，分不出块，所以用替身）
vi.mock("@/lib/enterprise/edit-perm", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/edit-perm")>();
  return { ...m, 挡改设置: async (me: { id: string; role: string }, 项: Parameters<typeof m.挡改设置>[1], 目标?: string) => (mocks.挡.has(项) ? "只有系统管理员能改" : m.挡改设置(me, 项, 目标)) };
});
vi.mock("@/lib/project/db", async (原) => {
  const m = await 原<typeof import("@/lib/project/db")>();
  return { ...m, 公海超时收回: (...a: unknown[]) => mocks.收回(...a) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 读组织规则, 条件存组织规则 } from "@/lib/project/org-rules-store";
import { 改组织规则 } from "@/app/(app)/projects/actions";
import { 预览回退Action, 回退上一版Action } from "@/app/(app)/settings/revert-trial-actions";

let 系统: string, 销售: string, 客户: string;
const 当 = (id: string) => { mocks.user = { ...mocks.user, id, role: "ADMIN", name: "系统管理员甲" }; };
const 项目 = (补: Record<string, unknown> = {}) =>
  prisma.project.create({ data: { name: "项目", customerId: 客户, ownerId: 销售, creatorId: 销售, phase: "线索", node: "潜客培育", ...补 } });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  mocks.挡.clear();
  mocks.收回.mockClear();
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  const 建 = async (email: string, bizRole: string, role: string) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  系统 = await 建("sys", "director", "ADMIN");
  销售 = await 建("sales", "sales", "SALES");
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 销售, customerNo: 123 } })).id;
  当(系统);
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("第 3 条：回退按涉及的块逐块过门", () => {
  const 造两版 = async () => {
    expect(await 改组织规则({ 节点推进: { 必填: { 潜客培育: ["项目级别"] } } })).toMatchObject({ ok: true });
    const 现 = await 读组织规则();
    // 第二次只动超时回收：现在 / 上一版只有这一块不一样
    expect(await 改组织规则({ 超时回收: { ...现.超时回收, 开: true, 节点天数: { 潜客培育: 3 } } })).toMatchObject({ ok: true });
  };

  it("只动了超时回收的那次：「节点时限」没权限就不能回（预览、执行都拒），必填字段有权限也不行；超时回收没动的那次不看节点时限", async () => {
    await 造两版();
    mocks.挡.add("节点时限");
    expect(await 预览回退Action()).toEqual({ ok: false, error: "只有系统管理员能改回上一版" });
    expect(await 回退上一版Action("x")).toEqual({ ok: false, error: "只有系统管理员能改回上一版" });
    expect((await 读组织规则()).超时回收.开).toBe(true);
  });

  it("只动了必填的那次：只看必填字段，节点时限没权限不挡", async () => {
    expect(await 改组织规则({ 节点推进: { 必填: { 潜客培育: ["项目级别"] } } })).toMatchObject({ ok: true });
    expect(await 改组织规则({ 节点推进: { 必填: { 潜客培育: ["项目级别", "项目标签"] } } })).toMatchObject({ ok: true });
    mocks.挡.add("节点时限");
    expect(await 预览回退Action()).toMatchObject({ ok: true });
    mocks.挡.clear();
    mocks.挡.add("必填字段");
    expect(await 预览回退Action()).toMatchObject({ ok: false });
  });

  it("超时回收有变：回退后跑一遍 公海超时收回，回收个数带回；没变不跑", async () => {
    await 造两版();
    const 预 = await 预览回退Action();
    if (!预.ok) throw new Error(预.error);
    mocks.收回.mockClear();
    mocks.收回.mockResolvedValueOnce(2);
    expect(await 回退上一版Action(预.行id)).toEqual({ ok: true, 收回: 2 });
    expect(mocks.收回).toHaveBeenCalledTimes(1);
    expect((await 读组织规则()).超时回收.开).toBe(false);
  });

  it("超时回收没变的回退：不扫", async () => {
    expect(await 改组织规则({ 节点推进: { 必填: { 潜客培育: ["项目级别"] } } })).toMatchObject({ ok: true });
    expect(await 改组织规则({ 节点推进: { 必填: { 潜客培育: ["项目标签"] } } })).toMatchObject({ ok: true });
    const 预 = await 预览回退Action();
    if (!预.ok) throw new Error(预.error);
    mocks.收回.mockClear();
    expect(await 回退上一版Action(预.行id)).toEqual({ ok: true });
    expect(mocks.收回).not.toHaveBeenCalled();
  });
});

describe("第 2 条：节点推进从关变开，对全部节点试算", () => {
  it("清单没变、只有开关从关变开：试算照样按上一版整份清单数，停在配了必填的节点上还差的项目算进去", async () => {
    await 项目({ name: "缺级别" });
    await 项目({ name: "已填", level: "A" });
    expect(await 改组织规则({ 节点推进: { 开: true, 必填: { 潜客培育: ["项目级别"] } } })).toMatchObject({ ok: true });
    expect(await 改组织规则({ 节点推进: { 开: false, 必填: { 潜客培育: ["项目级别"] } } })).toMatchObject({ ok: true });
    const 预 = await 预览回退Action();
    if (!预.ok) throw new Error(预.error);
    expect(预.节点推进关).toBe(false);
    expect(预.试算?.总数).toBe(1);
    expect(预.试算?.前几条.map((x) => x.名)).toEqual(["缺级别"]);
  });
});

describe("第 5 条：比较和写入同一个事务", () => {
  it("现值还是期望的那份才写；别人换过现值就不写、不覆盖", async () => {
    expect(await 改组织规则({ 节点推进: { 必填: { 潜客培育: ["项目级别"] } } })).toMatchObject({ ok: true });
    const 现 = await 读组织规则();
    const 新 = { ...现, 节点推进: { ...现.节点推进, 必填: { 潜客培育: ["项目标签"] } } };
    // 期望现值对得上
    expect(await prisma.$transaction((tx) => 条件存组织规则(tx, 现, 新))).toBe(true);
    invalidateSettingsCache();
    expect((await 读组织规则()).节点推进.必填).toEqual({ 潜客培育: ["项目标签"] });
    // 现值已经被换成 新：再拿旧的「现」当期望，不写
    const 别的 = { ...现, 节点推进: { ...现.节点推进, 必填: { 潜客培育: ["需求"] } } };
    expect(await prisma.$transaction((tx) => 条件存组织规则(tx, 现, 别的))).toBe(false);
    invalidateSettingsCache();
    expect((await 读组织规则()).节点推进.必填).toEqual({ 潜客培育: ["项目标签"] });
  });

  it("最近一行留痕不是预期的那行：不写", async () => {
    expect(await 改组织规则({ 节点推进: { 必填: { 潜客培育: ["项目级别"] } } })).toMatchObject({ ok: true });
    const 现 = await 读组织规则();
    const 新 = { ...现, 节点推进: { ...现.节点推进, 必填: {} } };
    expect(await prisma.$transaction((tx) => 条件存组织规则(tx, 现, 新, "不是这一行"))).toBe(false);
    invalidateSettingsCache();
    expect((await 读组织规则()).节点推进.必填).toEqual({ 潜客培育: ["项目级别"] });
  });
});
