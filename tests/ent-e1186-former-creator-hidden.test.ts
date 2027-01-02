/**
 * E-1186：历史创建人账号（former-…@placeholder.local，停用，只用来在客户 / 项目「创建人」处显示姓名）不是成员：
 * 不进任何成员列表、不能恢复启用 / 编辑、不能登录（服务端挡，不只藏按钮）；创建人姓名照常显示。
 * 入口：设置成员页、离职交接看板与能否交接、停用同事分拣、首页 AI（找同事、列成员）、恢复启用、编辑成员、登录。
 * 负责人 / 协作人 / 转让 / 交接对象 / @提及 / 筛选下拉 / 首页 AI 选人 这些选人入口读的都是在职且有业务角色的人（active = true + EntMember），
 * 停用账号本来进不去，这里各用一条用例钉死「建成 former 账号后仍不在候选里」。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "boss", role: "ADMIN", title: "", avatar: null as string | null },
  建了会话: [] as string[],
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/auth", async (原) => ({
  ...(await 原<object>()),
  requireUser: async () => mocks.user,
  createSession: async (id: string) => { mocks.建了会话.push(id); },
}));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 是历史创建人账号, 非历史创建人账号, 无负责人占位邮箱 } from "@/lib/pool";
import { saveUser } from "@/actions/member-admin-actions";
import { reactivateUser } from "@/actions/member-status-actions";
import { login } from "@/app/login/actions";
import { 哈希密码 } from "@/lib/password";
import { 停用的同事 } from "@/lib/biz-core/offboard-db";
import { 读离职交接, 能交接, 待交接人数 } from "@/lib/enterprise/offboard-handover";
import { 负责人候选 } from "@/lib/biz-core/owner-candidates";
import { 编译, 校验规格 } from "@/lib/agent/query";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

const 老板邮箱 = "boss";
const 前邮箱 = "former-0123456789ab@placeholder.local";
let 老板id: string, 前id: string, 真离职id: string;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.stubEnv("CRM_READ_POOL", "0");
  mocks.建了会话 = [];
  老板id = (await prisma.user.create({ data: { email: 老板邮箱, name: "老板", title: "", role: "ADMIN", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 老板id, bizRole: "director" } });
  // 历史创建人：脚本的写法（停用、'!former'、无 EntMember）；真离职：停用但是正经成员
  前id = (await prisma.user.create({ data: { id: "former" + "a".repeat(22), email: 前邮箱, name: "张三", title: "离职人员", role: "SALES", password: "!former", active: false } })).id;
  真离职id = (await prisma.user.create({ data: { email: "left@x", name: "李四", title: "", role: "SALES", password: "x", active: false } })).id;
  await prisma.entMember.create({ data: { userId: 真离职id, bizRole: "sales" } });
  mocks.user = { ...mocks.user, id: 老板id, name: "老板", email: 老板邮箱 };
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("判定函数", () => {
  it("former-…@placeholder.local 才算；别的占位 / 普通邮箱 / 空不算", () => {
    expect(是历史创建人账号(前邮箱)).toBe(true);
    expect(是历史创建人账号("former-x@placeholder.local")).toBe(true);
    expect(是历史创建人账号(无负责人占位邮箱)).toBe(false);
    expect(是历史创建人账号("Former-X@Placeholder.Local")).toBe(true);
    expect(是历史创建人账号("former-x@corp.com")).toBe(false);
    expect(是历史创建人账号("xformer-x@placeholder.local")).toBe(false);
    expect(是历史创建人账号("left@x")).toBe(false);
    expect(是历史创建人账号(null)).toBe(false);
  });
  it("where 形态和函数一致：只滤掉 former 账号，别的（含无邮箱占位、真离职）都留", async () => {
    const 邮箱们 = (await prisma.user.findMany({ where: { ...非历史创建人账号 }, select: { email: true } })).map((u) => u.email).sort();
    expect(邮箱们).toEqual([老板邮箱, "left@x"].sort());
  });
});

describe("成员列表类入口不列它", () => {
  it("设置成员页（SettingsBody）、首页 AI 找同事、列成员：查库条件都带 非历史创建人账号", () => {
    for (const f of ["src/app/(app)/settings/SettingsBody.tsx", "src/lib/agent/find-name.ts", "src/lib/agent/tools.ts"]) {
      expect(readFileSync(f, "utf8"), f).toContain("...非历史创建人账号");
    }
  });
  it("首页 AI query_records「同事」表（取行 / 计数 / 带条件）：真查库，不含历史创建人，真离职照旧在", async () => {
    const 查同事 = async (条件: unknown[] = []) => {
      const { where } = 编译(校验规格({ 表: "同事", 条件, 取: 50 }));
      const 行 = await prisma.user.findMany({ where: where as never, select: { id: true, name: true } });
      const 数 = await prisma.user.count({ where: where as never });
      return { ids: 行.map((u) => u.id), 数 };
    };
    const 全部 = await 查同事();
    expect(全部.ids).not.toContain(前id);
    expect(全部.ids).toContain(真离职id);
    expect(全部.数).toBe(全部.ids.length);
    const 停用 = await 查同事([{ 字段: "在职", 运算: "等于", 值: false }]);
    expect(停用.ids).toEqual([真离职id]);
    // 按名字直接点它（历史创建人叫张三）也查不到
    expect((await 查同事([{ 字段: "姓名", 运算: "包含", 值: "张三" }])).ids).toEqual([]);
  });
  it("离职交接看板：只列真离职的，不列历史创建人；也不能对它发起交接", async () => {
    const 板 = await 读离职交接(mocks.user as never);
    expect(板.map((p) => p.id)).not.toContain(前id);
    expect(await 能交接(mocks.user as never, 前id)).toBe(false);
    expect(await 能交接(mocks.user as never, 真离职id)).toBe(true);
    expect(await 待交接人数(mocks.user as never)).toBeDefined();
  });
  it("停用同事分拣（离职转项目 / 交接）：不含历史创建人", async () => {
    const ids = await 停用的同事(prisma, []);
    expect(ids).toContain(真离职id);
    expect(ids).not.toContain(前id);
  });
  it("负责人 / 协作人 / 转让 / 交接对象 / @提及 / 筛选 / AI 选人用的候选：只含在职有业务角色的人，历史创建人不在", async () => {
    // 即使有人误给它设了业务角色，停用账号也进不了候选（候选口径 active = true）
    await prisma.entMember.create({ data: { userId: 前id, bizRole: "sales" } });
    const ids = (await 负责人候选()).map((u) => u.id);
    expect(ids).not.toContain(前id);
  });
});

describe("服务端挡启用 / 编辑 / 登录", () => {
  it("恢复启用：拒绝，账号仍停用", async () => {
    const r = await reactivateUser(前id);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("不是成员") });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: 前id } })).active).toBe(false);
  });
  it("编辑成员框改成启用：拒绝，账号仍停用、密码串不变", async () => {
    const r = await saveUser({ id: 前id, name: "张三", email: 前邮箱, title: "销售", role: "SALES", active: true, password: "NewPass#12345" });
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("不是成员") });
    const u = await prisma.user.findUniqueOrThrow({ where: { id: 前id } });
    expect(u.active).toBe(false);
    expect(u.password).toBe("!former");
  });
  it("新建成员时不许用 former-…@placeholder.local 这种登录名", async () => {
    const r = await saveUser({ name: "王五", email: "former-ffffffffffff@placeholder.local", title: "", role: "SALES", active: true, password: "NewPass#12345", force: true });
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("不是成员") });
    expect(await prisma.user.count({ where: { email: "former-ffffffffffff@placeholder.local" } })).toBe(0);
  });
  it("登录：停用的拒绝；就算有人把它改成 active 又知道密码也拒绝（不建会话）", async () => {
    expect(await login(前邮箱, "!former")).toMatchObject({ ok: false });
    await prisma.user.update({ where: { id: 前id }, data: { active: true, password: await 哈希密码("Right#Pass123") } });
    expect(await login(前邮箱, "Right#Pass123")).toMatchObject({ ok: false });
    expect(mocks.建了会话).toEqual([]);
  });
  it("对照：真离职成员照旧能恢复启用（没误伤）", async () => {
    expect(await reactivateUser(真离职id)).toMatchObject({ ok: true });
  });
});

describe("创建人姓名照常显示", () => {
  it("customerCreator 挂着历史创建人：按 id 取名不受影响（显示处都是 id → name，不带过滤）", async () => {
    const 客 = await prisma.customer.create({ data: { name: "客户一", phone: "13900000001", salesOwnerId: 老板id } });
    await prisma.customerCreator.create({ data: { customerId: 客.id, userId: 前id } });
    const 行 = await prisma.customerCreator.findUniqueOrThrow({ where: { customerId: 客.id } });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: 行.userId }, select: { name: true } })).name).toBe("张三");
  });
});

describe("首页 AI query_records 按人名换 id（E-1194：同名的历史创建人不抢在职同事，按创建人筛仍对得上历史创建人）", () => {
  const 查项目 = async (条件: unknown[]) => {
    const r = await TOOLS.find((t) => t.name === "query_records")!.run(
      { 表: "项目", 条件, 取: 20 },
      { userId: 老板id, userName: "老板", b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] } as never,
    );
    return (r.data as { 结果?: { 项目名称: string }[]; error?: string }).结果?.map((x) => x.项目名称).sort() ?? ((r.data as { error?: string }).error ?? "无结果");
  };
  beforeEach(async () => {
    // 在职「张三（市场）」+ 历史创建人「张三」（beforeEach 里已建，邮箱 former-…）
    const 在职 = await prisma.user.create({ data: { email: "zs@x", name: "张三（市场）", title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: 在职.id, bizRole: "sales" } });
    const 客 = await prisma.customer.create({ data: { name: "客户二", phone: "13900000002", salesOwnerId: 老板id } });
    await prisma.project.create({ data: { customerId: 客.id, name: "在职张三负责", phase: "线索", ownerId: 在职.id, creatorId: 老板id } });
    await prisma.project.create({ data: { customerId: 客.id, name: "历史张三建的", phase: "线索", ownerId: 老板id, creatorId: 前id } });
  });
  it("问张三负责的项目：答在职那位（全名相同的只有历史创建人，被排掉后再按包含找到「张三（市场）」）", async () => {
    expect(await 查项目([{ 字段: "负责人", 运算: "等于", 值: "张三" }])).toEqual(["在职张三负责"]);
  });
  it("按创建人筛「张三」：仍对得上历史创建人建的项目（创建人条件不能排历史创建人）", async () => {
    expect(await 查项目([{ 字段: "创建人", 运算: "等于", 值: "张三" }])).toEqual(["历史张三建的"]);
  });
  it("同一问里负责人、创建人都写张三：两头各认各的", async () => {
    expect(await 查项目([{ 字段: "负责人", 运算: "等于", 值: "张三" }, { 字段: "创建人", 运算: "等于", 值: "张三" }])).toEqual([]);
    expect(await 查项目([{ 字段: "创建人", 运算: "等于", 值: "张三" }, { 字段: "阶段", 运算: "等于", 值: "线索" }])).toEqual(["历史张三建的"]);
  });
});
