/** 名单里第二个号以后也认得出、迁移导入空格分开的号拆开（T-1450）：情况表一格一例 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "a@x", role: "ADMIN", title: "", avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, currentUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 执行导入, type 导入方案 } from "@/app/(app)/customers/import-actions";
import { 字段表, 猜列 } from "@/lib/import/fields";
import { getBusiness } from "@/lib/business";
import { 清空暂存 } from "@/lib/import/staging";
import { 读导入查重索引, 读回收站号键 } from "@/lib/enterprise-import/dedup";
import { 备注号 } from "@/lib/enterprise-import/remark-phone";
import { 清洗, 归档号键 } from "@/lib/enterprise-import/clean";
import type { 映射 } from "@/lib/enterprise-import/types";

const 号 = (n: number) => `139000000${String(n).padStart(2, "0")}`;
let 甲: string;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: Math.floor(Date.now() / 86_400_000) * 86_400_000 + 4 * 3_600_000 });
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  清空暂存();
  invalidateSettingsCache();
  忘掉企业版范围();
  const 人 = async (email: string, bizRole: string) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "MEMBER", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  甲 = await 人("jia", "sales_domestic");
  mocks.user = { ...mocks.user, id: await 人("boss", "director"), role: "ADMIN" };
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function 导(数据: string[][], 表头 = ["客户名称", "手机号"]) {
  const 方案: 导入方案 = { 表头, 数据, 映射: 猜列(表头, 字段表(await getBusiness())), 重复行: "跳过" };
  if (表头[1] !== "手机号") 方案.映射[1] = "phone";
  const r = await 执行导入(方案, "a.xlsx");
  if (!r.ok) throw new Error(r.error);
  return r;
}
const 客数 = () => prisma.customer.count({ where: { deletedAt: null } });
const 老客 = (remark: string, 更多: object = {}) => prisma.customer.create({ data: { name: "老客", phone: "", salesOwnerId: 甲, remark, ...更多 } });

describe("第一次导两个号、下次只写第二个号（T-1450）", () => {
  it.each([["斜杠", "/", "手机号"], ["换行", "\n", "手机号"], ["认不出的表头", "/", "客户手机"]])("%s", async (_, 隔, 头) => {
    await 导([["来人", `${号(1)}${隔}${号(2)}`]], ["客户名称", 头]);
    await 导([["另一个名", 号(2)]]);
    expect(await 客数()).toBe(1);
  });
});

describe("两列各写一个号（T-1450 审查）", () => {
  const 两列 = (头: string) => 导([["来人", 号(1), 号(2)]], ["客户名称", "手机号", 头]);
  it.each(["联系电话", "备用电话", "座机", "手机号2", "电话"])("第二列叫「%s」：下次只写第二个号，不再建", async (头) => {
    await 两列(头);
    await 导([["另一个名", 号(2)]]);
    expect(await 客数()).toBe(1);
  });
  it.each(["介绍人电话", "前台电话", "公司电话", "办公电话"])("第二列叫「%s」：那是别人的号，照常新建", async (头) => {
    await 两列(头);
    await 导([["另一个名", 号(2)]]);
    expect(await 客数()).toBe(2);
  });
});

describe("一格里夹着字（T-1450 二审）", () => {
  it.each([
    ["他朋友", `${号(1)}，他朋友 ${号(2)}`, 2], ["前台", `${号(1)}；前台 ${号(2)}`, 2], ["介绍人", `${号(1)}（本人） 介绍人张 ${号(2)}`, 2],
    ["微信同号", `${号(1)}（微信同号）/${号(2)}`, 1],
  ])("%s", async (_, 格, 几位) => {
    await 导([["来人", 格]]);
    await 导([["另一个名", 号(2)]]);
    expect(await 客数()).toBe(几位);
  });
});

describe("备注里的号算不算", () => {
  const 撞 = async (n = 2) => (await 读导入查重索引()).归档号!.has(归档号键(号(n)));
  it.each([
    ["系统写的另一个号", `另一个电话：${号(2)}`, true],
    ["系统句后面又加了字", `另一个电话：${号(2)}（已停机）`, true],
    ["销售随手写的别家号", `他朋友电话 ${号(2)}`, false],
    ["只记了一个号的手机号句", `手机号：${号(2)}`, false],
    ["两个号并列", `电话：${号(1)}/${号(2)}`, true],
    ["两个号之间夹着字", `电话：${号(1)}，他朋友 ${号(2)}`, false],
    ["占位假号", "另一个电话：11111111111", false],
  ])("%s", async (_, remark, 应) => {
    await 老客(remark);
    expect(await 撞()).toBe(应);
    if (remark.includes("11111111111")) expect(备注号(remark)).toEqual([]);
  });
  it("公海、同事名下：算撞，不新建", async () => {
    await 老客(`另一个电话：${号(2)}`, { pool: { create: {} } });
    await 导([["来人", 号(2)]]);
    expect(await 客数()).toBe(1);
  });
  it("回收站：记回收站号，不新建", async () => {
    await 老客(`另一个电话：${号(2)}`, { deletedAt: new Date() });
    expect((await 读回收站号键()).has(归档号键(号(2)))).toBe(true);
    await 导([["来人", 号(2)]]);
    expect(await 客数()).toBe(0);
  });
});

describe("迁移导入：一格几个号", () => {
  const 出 = (归档: boolean, 格: string) => {
    const 列: Record<string, string> = { 外部: "id", 名称: "name", 负责人: "owner", ...(归档 ? { 全部电话: "phone", 归档档位: "archiveTier" } : { 电话: "phone" }) };
    const 映: 映射 = { 列: { customer: 列 }, 负责人: { 示例销售: "u-1" }, 值: { 阶段: {}, 线索状态: {}, 跟进类型: {}, 跟进状态: {} }, 默认负责人Id: "u-1" };
    const 字段 = { 负责人: "示例销售", 名称: "示例", ...(归档 ? { 全部电话: 格, 归档档位: "A1" } : { 电话: 格 }) };
    return JSON.stringify(清洗([{ 实体: "customer", 外部ID: "P1", 字段, 行号: 2, 出处: "示例.xlsx" }], 映));
  };
  it.each([[false], [true]])("归档=%s：空格、斜杠、换行都认得出第二个号", (归档) => {
    for (const 隔 of [" ", "/", "\n", "　"]) expect(出(归档, `${号(1)}${隔}${号(2)}`)).toContain(`另一个电话：${号(2)}`);
  });
  it.each([[false], [true]])("归档=%s：座机带分机、国外号带空格不拆", (归档) => {
    for (const 格 of ["010-12345678 转 801", "+1 415 555 0132", "138 0000 0101"]) expect(出(归档, 格)).not.toContain("另一个电话");
  });
});
