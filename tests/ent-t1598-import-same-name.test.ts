/** 归档导入：两位同名成员，概况带登录名、下拉分得清；不选人时报告说清可能是同名（T-1598） */
import { expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ user: { id: "", name: "总管", email: "dir@x", role: "ADMIN", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, requireAdmin: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 试跑 } from "@/lib/enterprise-import/report";
import { 企业版导入概况 } from "@/app/(app)/settings/enterprise-import-actions";
import { 成员选项 } from "@/lib/utils";

it("同名两位：选项带登录名，不同名的只写名字；报告写明没有这个人或有同名的", async () => {
  await resetDb(); 忘掉企业版范围();
  const 建 = async (email: string, name: string, bizRole: string) => {
    const u = await prisma.user.create({ data: { email, name, title: "", role: bizRole === "admin" ? "ADMIN" : "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole } });
    return u.id;
  };
  mocks.user.id = await 建("dir@x", "总管", "director");
  await 建("a@x", "编造同名", "sales"); await 建("b@x", "编造同名", "sales"); await 建("c@x", "编造单名", "sales");
  const 概况 = await 企业版导入概况();
  if (!("成员们" in 概况)) throw new Error("概况没读到");
  const 字 = 成员选项(概况.成员们).map((x) => x.label);
  expect(字.filter((x) => x.startsWith("编造同名"))).toHaveLength(2);
  expect(new Set(字).size).toBe(字.length);
  expect(字).toContain("编造单名");
  const r = await 试跑({ 来源: "excel", 用户Id: mocks.user.id, 建议器: null, 表: [{ 名: "客户.xlsx", 实体: "customer", 表头: ["记录ID", "客户名称", "手机号码", "客户负责人"], 行: [["r1", "编造公司", "13900000011", "编造同名"]], 行号: [2], 提醒: [] }] });
  expect(JSON.stringify(r)).toContain("没有这个人，或有同名的");
});
