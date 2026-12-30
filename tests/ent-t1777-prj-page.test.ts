/**
 * T-1777 ③界面乙：项目页单独转让的几句话、菜单灰法、「正在移交」那一行的取数和谁能撤。数据全是编的，时钟固定注入。
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 读组织于 } from "@/lib/enterprise/org";
import { 项目移交中 } from "@/lib/enterprise/project-handover-page";
import { 要移交话, 送出话, 移交中灰话, 等审核话, type 项目移交行 } from "@/lib/enterprise/project-handover-text";
import { 项目菜单项们, 能项目转让, 项目转让灰话 } from "@/app/(app)/projects/[id]/project-menu";

describe("几句话", () => {
  it("要移交话", () => {
    expect(要移交话("先审核")).toBe("先由直属上级审核，通过后接手人确认才生效；生效前可以撤回");
    expect(要移交话("直接确认")).toBe("接手人确认才生效；生效前可以撤回");
  });
  it("送出话", () => {
    expect(送出话("待审核", "乙某")).toBe("已送直属上级审核");
    expect(送出话("待确认", "乙某")).toBe("已发给 乙某，等对方确认");
  });
  it("移交中灰话", () => {
    expect(移交中灰话({ 给: "乙某", 审核中: true })).toBe("移交给「乙某」还在等审核，要改先撤回");
    expect(移交中灰话({ 给: "乙某" })).toBe("移交给「乙某」还在等确认，要改先撤回");
  });
  it("等审核话：0、1、2、3 人", () => {
    expect(等审核话()).toBe("等审核");
    expect(等审核话([])).toBe("等审核");
    expect(等审核话(["甲"])).toBe("等甲审核");
    expect(等审核话(["甲", "乙"])).toBe("等甲、乙审核");
    expect(等审核话(["甲", "乙", "丙"])).toBe("等甲、乙 等 3 人审核");
  });
});

describe("项目菜单 · 移交中", () => {
  type 参 = Parameters<typeof 项目菜单项们>[0];
  const 候选 = [{ id: "me", name: "me" }, { id: "you", name: "you" }] as unknown as 参["候选"];
  const 行: 项目移交行 = { id: "h", 给: "乙某", 位数: 1, 审核中: true, 能撤: true };
  const 原因 = "移交给「乙某」还在等审核，要改先撤回";
  const p = (改: object) => ({ 企业版: true, pooled: false, ownerId: "me", 能转让: true, 能放公海: true, 能删: true, ...改 }) as unknown as 参["p"];
  const 项 = (改: object) => Object.fromEntries(项目菜单项们({ p: p(改), 候选 }).map((x) => [x.key, x.灰 ?? "可点"]));

  it("没在移交：转让、退公海、删除照常", () => {
    expect(项({ 转让要: "先审核" })).toEqual({ transfer: "可点", pool: "可点", delete: "可点" });
    expect(能项目转让(p({ 转让要: "先审核" }), 候选)).toBe(true);
    expect(项目转让灰话(p({ 转让要: "先审核" }))).toBeNull();
  });
  it("本人转且在移交：转让灰着写先撤回，退公海、删除也灰着写原因", () => {
    const 改 = { 转让要: "先审核", 移交中: 行 };
    expect(项(改)).toEqual({ transfer: 原因, pool: 原因, delete: 原因 });
    expect(能项目转让(p(改), 候选)).toBe(false);
    expect(项目转让灰话(p(改))).toBe(原因);
  });
  it("上级看且在移交：转让不灰，退公海、删除灰着", () => {
    const 改 = { 移交中: 行 };
    expect(项(改)).toEqual({ transfer: "可点", pool: 原因, delete: 原因 });
    expect(能项目转让(p(改), 候选)).toBe(true);
    expect(项目转让灰话(p(改))).toBeNull();
  });
});

describe("正在移交那一行（项目移交中）", () => {
  const 时 = new Date(1_700_000_000_000);
  const 人们: [string, string, string | null, string | null][] = [
    ["sys", "director", null, null], ["mgr", "sales_mgr", null, "sys"],
    ["n1", "sales", "内贸", "mgr"], ["n2", "sales", "内贸", "mgr"],
  ];
  beforeAll(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); });
  afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });
  beforeEach(async () => {
    await resetDb();
    await prisma.user.createMany({ data: 人们.map(([id]) => ({ id, name: `名-${id}`, email: `${id}@x`, password: "x", role: id === "sys" ? "ADMIN" as const : "SALES" as const })) });
    await prisma.entMember.createMany({ data: 人们.map(([userId, bizRole, line, managerId]) => ({ userId, bizRole, line, managerId })) });
  }, 60_000);

  const 单 = (改: object = {}) => prisma.entHandover.create({ data: { id: "h1", kind: "转让", fromUserId: "n1", byUserId: "n1", toUserId: "n2", reviewerId: "mgr", customerIds: "[]", projectIds: JSON.stringify(["p1", "p2"]), status: "待审核", createdAt: 时, ...改 } });
  const 取 = async (我 = "n1", 项目 = "p1") => 项目移交中(项目, 我, await 读组织于(prisma));

  it("待审核：带审核人名、个数", async () => {
    await 单();
    expect(await 取()).toEqual({ id: "h1", 给: "名-n2", 位数: 2, 能撤: true, 审核中: true, 审核人: ["名-mgr"] });
  });
  it("待确认：没有审核中、审核人", async () => {
    await 单({ status: "待确认" });
    expect(await 取()).toEqual({ id: "h1", 给: "名-n2", 位数: 2, 能撤: true });
  });
  it("别的项目、已了结、客户那种单：都是 null", async () => {
    await 单();
    expect(await 取("n1", "p3")).toBeNull();
    for (const status of ["已确认", "已撤回", "已拒收", "已作废", "已驳回"]) {
      await prisma.entHandover.update({ where: { id: "h1" }, data: { status } });
      expect(await 取()).toBeNull();
    }
    await prisma.entHandover.update({ where: { id: "h1" }, data: { status: "待确认", customerIds: JSON.stringify(["c1"]) } });
    expect(await 取()).toBeNull();
  });
  it("能撤：发起人、系统管理员能，上级不能（在等谁都看得到）", async () => {
    await 单();
    expect([(await 取("n1"))?.能撤, (await 取("sys"))?.能撤, (await 取("mgr"))?.能撤]).toEqual([true, true, false]);
  });
});
