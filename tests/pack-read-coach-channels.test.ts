/** 人员、项目、附件三个读取口（T-1808）：拒的两种、带不带范围；教练、渠道两包守门。数据全是编造的 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultClient, prisma } from "@/lib/prisma";
import { 读人员, 读项目, 读附件 } from "@/lib/pack-read";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 包要看 } from "@/packs/needs";
import { resetDb } from "./reset";
import { 数全仓 } from "../scripts/pack-read-audit.mjs";

beforeEach(async () => {
  await resetDb();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await prisma.setting.create({ data: { key: 规则.按组织看客户.key, value: "true" } });
  for (const id of ["r_a", "r_b"]) {
    await prisma.user.create({ data: { id, name: `名${id}`, email: `${id}@t`, password: "x", title: "" } });
    await prisma.entMember.create({ data: { userId: id, bizRole: "sales" } });
    await prisma.customer.create({ data: { id: `c_${id}`, name: `客户${id}`, phone: id === "r_a" ? "13800000001" : "13800000002", salesOwnerId: id } });
    await prisma.project.create({ data: { id: `p_${id}`, name: `项目${id}`, customerId: `c_${id}`, ownerId: id, creatorId: id } });
  }
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

const 项目ids = async (查: Promise<{ id: string }[]>) => (await 查).map((r) => r.id).sort();

it("默认带范围，和直接查 prisma 一样；不限范围和直接查 defaultClient 一样", async () => {
  await 以谁的身份("r_a", async () => {
    const 带 = await 项目ids(读项目("渠道").project.findMany({ select: { id: true } }));
    expect(带).toEqual(await 项目ids(prisma.project.findMany({ select: { id: true } })));
    expect(带).toEqual(["p_r_a"]);
    const 不限 = await 项目ids(读项目("渠道", "不限范围").project.findMany({ select: { id: true } }));
    expect(不限).toEqual(await 项目ids(defaultClient.project.findMany({ select: { id: true } })));
    expect(不限).toEqual(["p_r_a", "p_r_b"]);
  });
});

describe.each([["人员", 读人员], ["项目", 读项目], ["附件", 读附件]] as const)("%s", (类, 口) => {
  it("声明了、装了：给读", () => expect(() => 口("教练")).not.toThrow());
  it("没声明：拒，带不带范围都拒", () => {
    const 原 = 包要看.教练;
    包要看.教练 = [];
    try {
      expect(() => 口("教练")).toThrow(`教练包没声明要看${类}`);
      expect(() => 口("教练", "不限范围")).toThrow(`教练包没声明要看${类}`);
    } finally {
      包要看.教练 = 原;
    }
  });
  it("包没装：拒", () => {
    vi.stubEnv("CRM_PACKS_OFF", "教练");
    expect(() => 口("教练")).toThrow(`教练包没装，不能读${类}`);
  });
});

it.each(["渠道", "教练"] as const)("守门：%s的人员、项目、附件都走读取口", (包) => {
  expect(数全仓()[包].filter((x) => ["人员", "项目", "附件"].includes(x.类)).map((x) => `${x.文件}:${x.行} ${x.表}`)).toEqual([]);
});
