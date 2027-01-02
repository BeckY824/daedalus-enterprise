/**
 * E-855 / E-857（Even 12-04）：创建人读自己建的项目只给市场成员；市场成员创建人本人放回公海也只读可见、领回照旧被回避拦；
 * 销售等非市场成员创建人转出后看不到、进公海没有创建人例外；兼销售的市场成员按销售算。
 * 3c（E-858）：「市场的人」按业务角色认，兼销售管理的市场管理不在名单里，纯渠道运营 / 市场管理在。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围, 市场的人 } from "@/lib/biz-core/visibility";
import { 建组织 } from "@/lib/project-core/org-core";
import { 规则 } from "@/lib/biz-core/rules";
import { 原负责人挡着 } from "@/lib/biz-core/pool-owner";
import { 改项目 } from "@/lib/flows/edit-project"; import { 记项目沟通 } from "@/lib/flows/project-follow";
import { 读公海页 } from "@/lib/enterprise/unified-pool-db";

type 人 = { id: string; name: string };
const 人们: Record<string, 人> = {};
let 客户id: string;

async function 造人(key: string, bizRole: string, managerId?: string) {
  const u = await prisma.user.create({ data: { email: key, name: key, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  人们[key] = { id: u.id, name: u.name };
}
const 看得到 = (谁: string, 项目id: string) =>
  以谁的身份(人们[谁].id, async () => !!(await prisma.project.findFirst({ where: { id: 项目id }, select: { id: true } })));
const 建 = (名: string, 创: string, 负责: string, 公海: boolean) =>
  prisma.project.create({
    data: {
      name: 名, customerId: 客户id, creatorId: 人们[创].id, ownerId: 公海 ? "" : 人们[负责].id, phase: "线索", node: "潜客培育",
      ...(公海 ? { pooledAt: new Date(), poolPrevOwnerId: 人们[创].id } : {}),
    } as never,
  });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await 造人("管", "director");
  await 造人("经理", "sales_mgr");
  await 造人("乙", "sales", 人们["经理"].id);
  await 造人("市场", "marketing_mgr");
  await 造人("渠运", "channel_ops");
  await 造人("销售丙", "sales", 人们["经理"].id);
  await 造人("市场兼销", "marketing_mgr,sales");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
  客户id = (await prisma.customer.create({ data: { name: "客户一", phone: "13900000002", salesOwnerId: 人们["乙"].id } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("E-857 创建人只读：只给市场成员", () => {
  it("市场管理 / 渠道运营建的、转给乙：创建人还能看；销售创建人转出后看不到", async () => {
    const 甲 = await 建("市场建的", "市场", "乙", false);
    const 乙项 = await 建("渠运建的", "渠运", "乙", false);
    const 丙 = await 建("销售建的", "销售丙", "乙", false);
    expect(await 看得到("市场", 甲.id)).toBe(true);
    expect(await 看得到("渠运", 乙项.id)).toBe(true);
    expect(await 看得到("销售丙", 丙.id)).toBe(false);
    expect(await 看得到("乙", 丙.id)).toBe(true); // 负责人照常
  });

  it("项目进公海：市场成员创建人（含本人放回）只读可见、领回照旧被回避拦；销售创建人放回的看不到、领也拦", async () => {
    const 市 = await 建("市场放回", "市场", "乙", true);
    const 销 = await 建("销售放回", "销售丙", "乙", true);
    expect(await 看得到("市场", 市.id)).toBe(true);
    expect(await 看得到("销售丙", 销.id)).toBe(false);
    // 领：回避照旧
    expect(await 原负责人挡着(prisma, { id: 人们["市场"].id, role: "SALES" } as never, { id: 市.id, pooledAt: 市.pooledAt })).toBe(true);
    expect(await 原负责人挡着(prisma, { id: 人们["销售丙"].id, role: "SALES" } as never, { id: 销.id, pooledAt: 销.pooledAt })).toBe(true);
    // 别人（公海谁都看得到）
    expect(await 看得到("乙", 市.id)).toBe(true);
  });
});

describe("E-857 统一公海页：回避只拦领、不拦看（市场成员创建人本人放回的列得出来），销售放回的仍被回避过滤", () => {
  it("公海页列表", async () => {
    const 市 = await 建("市场放回三", "市场", "乙", true);
    const 销 = await 建("销售放回三", "销售丙", "乙", true);
    const 页 = (谁: string) => 以谁的身份(人们[谁].id, () => 读公海页({ id: 人们[谁].id, name: 谁, role: "SALES" }, {}, 1, 100));
    const 市页 = JSON.stringify((await 页("市场")).行);
    expect(市页).toContain(市.id);
    const 销页 = JSON.stringify((await 页("销售丙")).行);
    expect(销页).not.toContain(销.id);
    expect(JSON.stringify((await 页("乙")).行)).toContain(销.id);
  });
});

describe("E-857 市场成员对自己放回公海的项目：只能看，改字段 / 记沟通被拒（数据层写范围带回避豁免，靠 action 层兜底）", () => {
  it("改项目、记沟通都拒；项目内容不变、没有沟通", async () => {
    const 市 = await 建("市场放回二", "市场", "乙", true);
    const me = { id: 人们["市场"].id, role: "SALES", name: "市场" } as never;
    expect(await 以谁的身份(人们["市场"].id, () => 改项目(me, 市.id, { remark: "偷改" } as never))).toMatchObject({ ok: false });
    expect(await 以谁的身份(人们["市场"].id, () => 记项目沟通(me, 市.id, { type: "PHONE", content: "偷记一条沟通", occurredAt: new Date().toISOString().slice(0, 16).replace("T", " "), 阶段: "线索", 明确回复: true } as never))).toMatchObject({ ok: false });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 市.id } })).remark ?? null).not.toBe("偷改");
    expect(await prisma.followUp.count({ where: { content: "偷记一条沟通" } })).toBe(0);
  });
});

describe("E-858 市场的人按业务角色认", () => {
  const org = 建组织(
    ["a", "b", "c", "d"].map((id) => ({ id, role: "SALES", active: true })),
    [
      { userId: "a", deptId: null, bizRole: "marketing_mgr", line: null, managerId: null, dottedManagerId: null, noSettings: false },
      { userId: "b", deptId: null, bizRole: "marketing_mgr,sales_mgr", line: null, managerId: null, dottedManagerId: null, noSettings: false },
      { userId: "c", deptId: null, bizRole: "channel_ops", line: null, managerId: "a", dottedManagerId: null, noSettings: false },
      { userId: "d", deptId: null, bizRole: "channel_ops,sales", line: null, managerId: "a", dottedManagerId: null, noSettings: false },
    ],
    [],
  );
  it("纯市场管理 / 纯渠道运营在；兼销售管理的市场管理、兼销售的渠道运营不在（设置里的市场部门不再起作用）", () => {
    expect(市场的人(org, "a", false, undefined)).toEqual(["a"]);
    expect(市场的人(org, "b", false, undefined)).toEqual([]);
    expect(市场的人(org, "c", false, undefined)).toEqual(["c"]);
    expect(市场的人(org, "d", false, undefined)).toEqual([]);
    expect(市场的人(org, "a", true, JSON.stringify(["不存在的部门"]), JSON.stringify(["d"])).sort()).toEqual(["a", "c"]);
  });
});
