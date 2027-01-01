/**
 * E-490 B（P-全局-12 / 13）：操作日志、必填拦截记录对销售管理开放，只看自己和下属；不放导出；系统管理员照旧。
 *   - 日志范围of：系统管理员 = 全部；销售管理 = 自己 + 下属（组织范围of 那一圈，同看板）；销售 / 市场管理 / 管理员 = 没有；没有业务角色 = 没有
 *   - 读操作日志：销管看得到自己和下属的、看不到别组的；系统管理员全看；没权限的人空
 *   - 读必填拦截记录：同上；
 *   - 导出：销管调 导出必填拦截Action 被拒、也不记导出日志；设置页「导出记录」仍只给可进（系统管理员）
 *   - 页面（SettingsBody / SettingsView）接线：只个人的销管多「操作日志」「必填拦截记录」两栏；别的只个人身份目录不变
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFile } from "node:fs/promises";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "QA", email: "qa-e490b-log", role: "SALES", title: "", avatar: null } as { id: string; name: string; email: string; role: string; title: string; avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 建组织 } from "@/lib/project-core/org-core";
import { 日志范围of } from "@/lib/enterprise/log-scope";
import { 读操作日志, 读必填拦截记录 } from "@/lib/enterprise/log-read";
import { 导出必填拦截Action } from "@/app/(app)/settings/required-block-actions";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";

const m = (userId: string, bizRole: string, managerId: string | null = null) => ({ userId, deptId: null, bizRole, line: null, managerId, dottedManagerId: null });
const org = 建组织(
  ["总", "销管", "下属", "孙", "销管2", "别组", "销", "市"].map((id) => ({ id, role: "SALES", active: true })),
  [m("总", "director"), m("销管", "sales_mgr"), m("下属", "sales", "销管"), m("孙", "sales", "下属"), m("销管2", "sales_mgr"), m("别组", "sales", "销管2"), m("销", "sales"), m("市", "marketing_mgr")],
  [],
);

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("日志范围of", () => {
  it("系统管理员全部；销管 = 自己 + 下属整条链；别组不在；销售、市场管理、没业务角色 = 没有", () => {
    expect(日志范围of({ id: "总" }, org, true)).toEqual({ 全部: true });
    const 销管 = 日志范围of({ id: "销管" }, org, false);
    expect(销管).toMatchObject({ 全部: false });
    expect((销管 as { 人们: string[] }).人们.sort()).toEqual(["下属", "孙", "销管"]);
    expect((销管 as { 人们: string[] }).人们).not.toContain("别组");
    expect(日志范围of({ id: "销" }, org, false)).toBeNull();
    expect(日志范围of({ id: "市" }, org, false)).toBeNull();
    expect(日志范围of({ id: "不认识" }, org, false)).toBeNull();
    expect(日志范围of({ id: "销管" }, null, false)).toBeNull();
  });
  it.each(["sales_mgr,coach", "sales_mgr,sales,coach", "sales_mgr,admin"])("销管兼看得到全部的角色（%s）：还是自己 + 下属，不多不少", (bizRole) => {
    const 兼 = 建组织(
      ["兼", "下属", "孙", "别组"].map((id) => ({ id, role: "SALES", active: true })),
      [m("兼", bizRole), m("下属", "sales", "兼"), m("孙", "sales", "下属"), m("别组", "sales")],
      [],
    );
    expect((日志范围of({ id: "兼" }, 兼, false) as { 人们: string[] }).人们.sort()).toEqual(["下属", "兼", "孙"].sort());
  });
});

describe("读操作日志 / 读必填拦截记录", () => {
  const 记日志 = (userId: string, summary: string) => prisma.auditLog.create({ data: { userId, userName: userId, action: "update", entity: "Project", summary } });
  let 号 = 0;
  const 记拦截 = async (userId: string, 项目名: string) => {
    const c = await prisma.customer.create({ data: { name: `客户-${项目名}`, phone: `1380000${String(++号).padStart(4, "0")}`, salesOwnerId: userId } });
    const p = await prisma.project.create({ data: { name: 项目名, customerId: c.id, ownerId: userId, creatorId: userId, phase: "线索", node: "潜客培育" } });
    await prisma.entRequiredBlock.create({ data: { userId, projectId: p.id, phase: "线索", node: "潜客培育", kind: "节点必填", missing: JSON.stringify(["预算"]), entry: "完成节点" } });
  };
  beforeEach(async () => {
    for (const id of ["销管", "下属", "别组", "总"]) await prisma.user.create({ data: { id, email: id, name: id, title: "", role: "SALES", password: "x" } });
    await 记日志("销管", "销管自己的"); await 记日志("下属", "下属的"); await 记日志("别组", "别组的"); await 记日志("总", "总管理的");
    await 记拦截("销管", "销管项目"); await 记拦截("下属", "下属项目"); await 记拦截("别组", "别组项目");
  });

  it("客户在公海：必填拦截记录里号码样的项目名打码，不在公海照写（T-1602）", async () => {
    await 记拦截("下属", "13900001234");
    const 名 = async () => (await 读必填拦截记录({ 全部: true } as never)).map((r) => r.项目);
    expect(await 名()).toContain("13900001234");
    const p = await prisma.project.findFirstOrThrow({ where: { name: "13900001234" } });
    await prisma.customerPool.create({ data: { customerId: p.customerId } });
    const 后 = await 名();
    expect(后.some((x) => x.includes("13900001234"))).toBe(false);
    expect(后).toContain("下属项目");
  });
  it("销管：只有自己和下属的日志；别组的、总管理的看不到", async () => {
    const 范围 = 日志范围of({ id: "销管" }, org, false);
    expect((await 读操作日志(范围)).map((l) => l.summary).sort()).toEqual(["下属的", "销管自己的"]);
  });
  it("系统管理员：全部日志；没权限的人：空", async () => {
    expect(await 读操作日志({ 全部: true })).toHaveLength(4);
    expect(await 读操作日志(null)).toEqual([]);
  });
  it("必填拦截记录：销管只看到自己和下属被拦的，带操作人名、项目名、缺哪几项；别组的看不到", async () => {
    const 行 = await 读必填拦截记录(日志范围of({ id: "销管" }, org, false));
    expect(行.map((r) => r.项目).sort()).toEqual(["下属项目", "销管项目"]);
    expect(行[0]).toMatchObject({ 节点: "线索·潜客培育", 拦法: "节点必填", 缺: "预算", 入口: "完成节点" });
    expect((await 读必填拦截记录({ 全部: true })).length).toBe(3);
    expect(await 读必填拦截记录(null)).toEqual([]);
  });
});

describe("销管不能导出", () => {
  it("导出必填拦截Action：销管被拒、不记导出日志；总管理仍能导", async () => {
    const 销管 = await prisma.user.create({ data: { email: "e490b-sm", name: "销管", title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: 销管.id, bizRole: "sales_mgr" } });
    const 老板 = await prisma.user.create({ data: { email: "e490b-bo", name: "老板", title: "", role: "ADMIN", password: "x" } });
    await prisma.entMember.create({ data: { userId: 老板.id, bizRole: "director" } });
    mocks.user = { ...mocks.user, id: 销管.id, role: "SALES" };
    const r = await 导出必填拦截Action(30);
    expect(r.ok).toBe(false);
    expect(await prisma.auditLog.count({ where: { action: "export" } })).toBe(0);
    mocks.user = { ...mocks.user, id: 老板.id, role: "ADMIN" };
    expect((await 导出必填拦截Action(30)).ok).toBe(true);
  });
  it("页面接线：导出记录只给可进；必填拦截那张导出卡只在 能导入 时给；销管的两栏单独算", async () => {
    const body = await readFile("src/app/(app)/settings/SettingsBody.tsx", "utf8");
    expect(body).toContain('const 导出日志读 = 可进 ? prisma.auditLog.findMany({ where: { action: "export" }');
    expect(body).toContain('导出拦截: 有规矩("设置") && 能导入 ? 导出必填拦截Action : undefined');
    expect(body).toContain('const 销管看日志 = 有规矩("设置") && 只个人 && !!日志范围;');
    expect(body).toContain("const 拦截记录读 = 销管看日志 ? 读必填拦截记录(日志范围) : null;");
    const view = await readFile("src/app/(app)/settings/SettingsView.tsx", "utf8");
    expect(view).toContain('(销管看日志 && (x.key === "audit" || x.key === "blocks"))');
    const tab = await readFile("src/app/(app)/settings/RequiredBlockTab.tsx", "utf8");
    expect(tab).not.toMatch(/Button|download|xlsx/);
  });
});
