/**
 * T-1755：成员「两边都做」单独存一格（EntMember.bothLines），和「业务线没设」分开。
 * 只钉存、读、保存、操作记录和组织同步不冲掉；分配、公海、交接的判断不在这里。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "a@x", role: "ADMIN", title: "", avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));

import feishuContacts from "./fixtures/ent-feishu-contacts.json";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 换联网, 连接键 } from "@/lib/enterprise-import/adapter";
import { 同步通讯录 } from "@/lib/enterprise/org-sync";
import { 设成员 } from "@/app/(app)/settings/org-actions";
import { 读组织 } from "@/lib/enterprise/org";
import { 建组织, 是系统管理员of } from "@/lib/project-core/org-core";
import { 假网, type 录制 } from "./helpers/ent-fake-net";

let 老板: string;
let 总管: string;
let 销售: string;

const 行 = (userId: string) => prisma.entMember.findUniqueOrThrow({ where: { userId } });
const 读出 = async (userId: string) => (await 读组织()).成员.get(userId)!;
const 末条记录 = async () => (await prisma.auditLog.findMany({ orderBy: { at: "asc" } })).at(-1)!.summary;
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role }; };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  const 建人 = async (email: string, name: string, role: string) => (await prisma.user.create({ data: { email, name, title: "", role, password: "x" } })).id;
  老板 = await 建人("boss@example.com", "老板", "ADMIN");
  总管 = await 建人("dir@example.com", "总管", "SALES");
  销售 = await 建人("zs@example.com", "张三", "SALES");
  await prisma.entMember.createMany({ data: [{ userId: 老板, bizRole: "director" }, { userId: 总管, bizRole: "director" }, { userId: 销售, bizRole: "sales" }] });
  当(老板, "ADMIN");
});

afterEach(() => { 换联网(null); });

describe("两边都做单独存", () => {
  it("设成两边都做：存 true、line 空、读出来 两边=true；只传 bothLines 也会清掉原线", async () => {
    await 设成员(销售, { line: "内贸" });
    expect(await 设成员(销售, { bothLines: true })).toMatchObject({ ok: true });
    expect(await 行(销售)).toMatchObject({ line: null, bothLines: true });
    expect(await 读出(销售)).toMatchObject({ line: null, 两边: true });
    expect(await 末条记录()).toBe("组织架构：张三 业务线 → 两边都做");
  });

  it("原来两边，改成内贸 / 外贸：false；同时传 true 和一条线，按线算", async () => {
    await 设成员(销售, { line: null, bothLines: true });
    await 设成员(销售, { line: "内贸" });
    expect(await 行(销售)).toMatchObject({ line: "内贸", bothLines: false });
    expect(await 读出(销售)).toMatchObject({ 两边: false });
    expect(await 末条记录()).toBe("组织架构：张三 业务线 → 内贸");
    await 设成员(销售, { line: "外贸", bothLines: true });
    expect(await 行(销售)).toMatchObject({ line: "外贸", bothLines: false });
  });

  it("清空业务线：false、line 空，记「没设」；只传 bothLines:false 不动原线", async () => {
    await 设成员(销售, { line: null, bothLines: true });
    await 设成员(销售, { line: null });
    expect(await 行(销售)).toMatchObject({ line: null, bothLines: false });
    expect(await 末条记录()).toBe("组织架构：张三 业务线 → 没设");
    await 设成员(销售, { line: "内贸" });
    await 设成员(销售, { bothLines: false });
    expect(await 行(销售)).toMatchObject({ line: "内贸", bothLines: false });
  });

  it("只改别的字段：这一列不动", async () => {
    await 设成员(销售, { line: null, bothLines: true });
    await 设成员(销售, { managerId: 总管 });
    expect(await 行(销售)).toMatchObject({ bothLines: true, managerId: 总管 });
    expect(await 末条记录()).not.toContain("业务线");
  });

  it("总管理设成两边：仍是系统管理员；bothLines 不是布尔值拒掉", async () => {
    const 前 = 是系统管理员of(await 读组织(), 总管);
    expect(await 设成员(总管, { line: null, bothLines: true })).toMatchObject({ ok: true });
    expect(前).toBe(true);
    expect(是系统管理员of(await 读组织(), 总管)).toBe(前);
    expect(await 设成员(销售, { bothLines: "是" as unknown as boolean })).toMatchObject({ ok: false });
    expect(await 行(销售)).toMatchObject({ bothLines: false });
  });

  it("老数据没带这一列按 false；line 有效时即使带着 true 也按 false", () => {
    const 组 = (extra: { line: string | null; bothLines?: boolean }) =>
      建组织([{ id: "u", role: "SALES", active: true }], [{ userId: "u", deptId: null, bizRole: "sales", managerId: null, dottedManagerId: null, ...extra }], []).成员.get("u")!.两边;
    expect(组({ line: null })).toBe(false);
    expect(组({ line: "内贸", bothLines: true })).toBe(false);
    expect(组({ line: null, bothLines: true })).toBe(true);
  });

  it("没权限的人来改：照旧拒，一行不写", async () => {
    当(销售);
    expect(await 设成员(销售, { bothLines: true })).toMatchObject({ ok: false, error: "只有总管理能改组织架构" });
    expect(await 行(销售)).toMatchObject({ bothLines: false });
  });

  it("组织同步跑一遍：已设的还在（同步确实改写了这一行）；新同步来的人 false", async () => {
    await setSetting(连接键("feishu"), { appId: "cli_fake", appSecret: "fake-secret" });
    const 录 = feishuContacts as unknown as 录制;
    换联网(假网(录).网);
    const 跑 = () => 同步通讯录("feishu", { 用户: { id: 老板, name: "老板" } });
    expect((await 跑()).结果).toBe("成功");
    const 新人 = (await prisma.entMember.findMany()).filter((m) => ![老板, 总管, 销售].includes(m.userId));
    expect(新人.length).toBeGreaterThan(0);
    expect(新人.every((m) => m.bothLines === false)).toBe(true);
    const 原部门 = (await 行(销售)).deptId;
    expect(原部门).not.toBeNull();
    // 挪出部门，让下一次同步走 upsert 的更新支路
    await prisma.entMember.update({ where: { userId: 销售 }, data: { bothLines: true, deptId: null } });
    expect((await 跑()).结果).toBe("成功");
    expect(await 行(销售)).toMatchObject({ deptId: 原部门, bothLines: true });
  });
});
