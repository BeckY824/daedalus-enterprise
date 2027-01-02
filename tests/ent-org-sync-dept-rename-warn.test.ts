/**
 * 通讯录同步改掉线索分配按名兜底在用的部门名（营销企划部 / 义乌档口）：给在职系统管理员发一条站内提醒，同步照旧不拦。
 * 判定复用 assign-line 的 丢掉的兜底键（设置里手动改名同一口径）。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import feishuContacts from "./fixtures/ent-feishu-contacts.json";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 换联网, 连接键 } from "@/lib/enterprise-import/adapter";
import { 同步通讯录, 读通讯录设置, 通讯录键 } from "@/lib/enterprise-import/org-sync";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 假网, type 录制 } from "./helpers/ent-fake-net";

const 飞书录 = feishuContacts as unknown as 录制;
let 管: string;
let 张三: string;
let 停用管: string;

/** 把上游「市场部」(od-mkt) 对到一个现有部门上，同步时它会被改名成「市场部」 */
async function 备部门(现名: string, ext = "od-mkt") {
  const d = await prisma.entDept.create({ data: { name: 现名, parentId: null, sort: 0 } });
  const s = await 读通讯录设置("feishu");
  await setSetting(通讯录键("feishu"), { ...s, 开: true, 部门对照: { ...s.部门对照, [ext]: d.id } });
  invalidateSettingsCache();
  return d.id;
}
const 同步 = async () => {
  const r = await 同步通讯录("feishu", { 用户: { id: 管, name: "系统管理员" } });
  await 等通知推完();
  return r;
};
const 提醒们 = () => prisma.entNotice.findMany({ where: { kind: "部门改名" } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  process.env.CRM_ENTERPRISE = "1";
  const 建人 = async (email: string, name: string, active = true) =>
    (await prisma.user.create({ data: { email, name, title: "", role: "SALES", password: "x", active } })).id;
  管 = await 建人("sys@example.com", "系统管");
  停用管 = await 建人("off@example.com", "已离职管", false);
  张三 = await 建人("zs@example.com", "张三");
  for (const id of [管, 停用管]) await prisma.entMember.create({ data: { userId: id, deptId: null, bizRole: "director", managerId: null } });
  await prisma.entMember.create({ data: { userId: 张三, deptId: null, bizRole: "sales", managerId: null } });
  await setSetting(连接键("feishu"), { appId: "cli_fake", appSecret: "fake-secret" });
  换联网(假网(飞书录).网);
});
afterEach(() => {
  换联网(null);
  delete process.env.CRM_ENTERPRISE;
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe("通讯录同步改掉关键部门名：提醒系统管理员", () => {
  it("营销企划部被同步改成市场部：只给在职系统管理员发 1 条，写 1 条操作日志，同步照常成功", async () => {
    const id = await 备部门("营销企划部");
    const r = await 同步();
    expect(r.结果).toBe("成功");
    expect((await prisma.entDept.findUniqueOrThrow({ where: { id } })).name).toBe("市场部");
    const 们 = await 提醒们();
    expect(们).toHaveLength(1);
    expect(们[0].userId).toBe(管);
    expect(们[0].title).toContain("营销企划部");
    expect(们[0].title).toContain("市场部");
    expect(们[0].body).toContain("设置");
    expect(await prisma.auditLog.count({ where: { entity: "EntOrgSync", summary: { contains: "营销企划部" } } })).toBe(1);
    const 日志 = await prisma.auditLog.findFirstOrThrow({ where: { entity: "EntOrgSync", summary: { contains: "营销企划部" } } });
    expect(JSON.parse(日志.detail ?? "{}")).toEqual({ 部门: "市场部", 旧名: "营销企划部", 新名: "市场部", 提醒人数: 1 });
    expect(日志.detail).not.toContain(id);
  });

  it("无关部门改名不发", async () => {
    await 备部门("内贸一组");
    await 同步();
    expect(await 提醒们()).toHaveLength(0);
    expect(await prisma.auditLog.count({ where: { summary: { contains: "内贸一组" } } })).toBe(0);
  });

  it("再同步一次（名字已经改完）不重发", async () => {
    await 备部门("营销企划部");
    await 同步();
    await 同步();
    expect(await 提醒们()).toHaveLength(1);
  });

  it("两个上游部门对到同一个本地部门：同一部门只发 1 条", async () => {
    const id = await 备部门("营销企划部");
    const s = await 读通讯录设置("feishu");
    await setSetting(通讯录键("feishu"), { ...s, 部门对照: { ...s.部门对照, "od-sales": id } });
    invalidateSettingsCache();
    await 同步();
    expect(await 提醒们()).toHaveLength(1);
  });

  it("边界按现有判定：义乌档口被同步改成市场部发 1 条", async () => {
    await 备部门("义乌档口");
    await 同步();
    expect(await 提醒们()).toHaveLength(1);
  });

  it("义乌档口改成义乌档口二组：不发", async () => {
    // 上游名字是「市场部」，没法直接对出「义乌档口二组」：用判定函数 + 同名认领口径验证边界
    const { 改名兜底提醒 } = await import("@/lib/biz-core/assign-line");
    expect(改名兜底提醒("义乌档口", "义乌档口二组")).toBeNull();
    expect(改名兜底提醒("义乌档口", "档口")).not.toBeNull();
  });

  it("关键名部门上游删了（空部门被删）：也提醒", async () => {
    const id = await 备部门("营销企划部", "od-gone");
    const r = await 同步();
    expect(r.结果).toBe("成功");
    expect(await prisma.entDept.findUnique({ where: { id } })).toBeNull();
    const 们 = await 提醒们();
    expect(们).toHaveLength(1);
    expect(们[0].title).toContain("营销企划部");
    expect(们[0].title).toContain("删");
    const 日志 = await prisma.auditLog.findFirstOrThrow({ where: { entity: "EntOrgSync", summary: { contains: "营销企划部" } } });
    expect(JSON.parse(日志.detail ?? "{}")).toEqual({ 部门: "营销企划部", 旧名: "营销企划部", 新名: "已删除", 提醒人数: 1 });
    expect(日志.detail).not.toContain(id);
  });

  it("关键名部门上游删了但还有人（留着）：名字没丢，不提醒", async () => {
    const id = await 备部门("营销企划部", "od-gone");
    // 不在上游名单里的人（上游的人同步会被挪走），挂在这个部门里
    const 他 = (await prisma.user.create({ data: { email: "other@example.com", name: "编外", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 他, deptId: id, bizRole: "sales", managerId: null } });
    await 同步();
    expect(await 提醒们()).toHaveLength(0);
  });

  it("事务回滚（写组织时抛错）：不发通知、不写日志", async () => {
    await 备部门("营销企划部");
    // 事务最后一步「存设置」抛错（它先 JSON.stringify 设置）：整个事务回滚，变动不该提醒
    let 炸过 = false;
    const 真 = JSON.stringify;
    const spy = vi.spyOn(JSON, "stringify").mockImplementation(((v: unknown, ...rest: unknown[]) => {
      if (v && typeof v === "object" && "上次" in v && "部门对照" in v && "人对照" in v) {
        if (!炸过) { 炸过 = true; throw new Error("存设置炸了"); }
      }
      return (真 as (...a: unknown[]) => string)(v, ...rest);
    }) as never);
    const r = await 同步();
    spy.mockRestore();
    expect(r.结果).toBe("出错");
    expect(await 提醒们()).toHaveLength(0);
    expect(await prisma.auditLog.count({ where: { summary: { contains: "营销企划部" } } })).toBe(0);
  });

  it("勾了「不管设置」的系统管理员不收，没人可收时摘要写明", async () => {
    await prisma.entMember.update({ where: { userId: 管 }, data: { noSettings: true } });
    await 备部门("营销企划部");
    await 同步();
    expect(await 提醒们()).toHaveLength(0);
    const 日志 = await prisma.auditLog.findMany({ where: { entity: "EntOrgSync", summary: { contains: "营销企划部" } } });
    expect(日志).toHaveLength(1);
    expect(日志[0].summary).toContain("没有可提醒的系统管理员");
  });

  it("日志摘要：发出写「已提醒 N 位」，被去重挡掉写「之前已提醒过」", async () => {
    await 备部门("营销企划部");
    await 同步();
    const 第一 = await prisma.auditLog.findMany({ where: { entity: "EntOrgSync", summary: { contains: "营销企划部" } } });
    expect(第一).toHaveLength(1);
    expect(第一[0].summary).toContain("已提醒 1 位系统管理员");
    // 同一键已发过：把部门名改回去再同步一次，同键被去重挡掉
    const d = await prisma.entDept.findFirstOrThrow({ where: { name: "市场部" } });
    await prisma.entDept.update({ where: { id: d.id }, data: { name: "营销企划部" } });
    await 同步();
    const 日志们 = await prisma.auditLog.findMany({ where: { entity: "EntOrgSync", summary: { contains: "营销企划部" } }, orderBy: { at: "asc" } });
    expect(日志们).toHaveLength(2);
    expect(日志们[1].summary).toContain("之前已提醒过");
    expect(await 提醒们()).toHaveLength(1);
  });
});
