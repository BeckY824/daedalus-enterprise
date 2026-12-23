/**
 * 企业版粘贴 / 表格导入：WhatsApp 用户名不当联系方式（用户 12-23，Even）——那一格不写进去、也不进备注，
 * 同一行另有号码照导，没有的列进「没进来」；没进来的行逐行带行号和原因（T-0950）
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; role: string; email: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, currentUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 预览导入, 执行导入, 分段导入, type 导入方案 } from "@/app/(app)/customers/import-actions";
import { 字段表, 猜列 } from "@/lib/import/fields";
import { getBusiness } from "@/lib/business";
import { 要手机号话 } from "@/lib/import/at-name";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { 没进清单, 没进明细 } from "@/app/(app)/customers/import-not-in";

const 头 = ["客户名称", "联系人", "手机号", "WhatsApp 用户名", "备注"];
const 方案 = async (数据: string[][], 表头 = 头): Promise<导入方案> => ({ 表头, 数据, 映射: 猜列(表头, 字段表(await getBusiness(), true)), 重复行: "跳过" });
async function 导(数据: string[][], 表头 = 头) {
  const p = await 方案(数据, 表头), 看 = await 预览导入(p), 果 = await 执行导入(p, "粘贴的文本");
  if (!看.ok || !果.ok) throw new Error(JSON.stringify([看, 果]));
  // 预览上的数就是导完的数
  expect({ 新建: 看.预览.新建, 跳过: 看.预览.跳过, 进不了: 看.预览.进不了 }).toEqual({ 新建: 果.新建, 跳过: 果.跳过, 进不了: 果.进不了 });
  return 果;
}
/** 用户名哪儿都没存：客户、联系人、联系方式 */
const 没存名 = async () => {
  const 全 = JSON.stringify([await prisma.customer.findMany(), await prisma.contact.findMany(), await prisma.contactMethod.findMany()]);
  expect(全.toLowerCase()).not.toContain("demo_");
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true } as never);
  const u = await prisma.user.create({ data: { id: "boss1", email: "boss1@x.test", name: "总管", title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "director" } });
  mocks.user = { id: u.id, name: u.name, email: u.email, role: "SALES" };
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("WhatsApp 用户名不当联系方式", () => {
  it.each([
    ["用户名列", 头, ["示例甲", "", "", "@demo_one", ""]],
    ["用户名列、没带 @", 头, ["示例甲", "", "", "Demo_One", ""]],
    ["电话格", ["客户名称", "手机号"], ["示例甲", "＠demo_one"]],
    ["电话格、带叫法", ["客户名称", "手机号"], ["示例甲", "WhatsApp 用户名：demo_one"]],
    ["WhatsApp 列", ["客户名称", "手机号", "WhatsApp"], ["示例甲", "", "@demo_one"]],
  ])("只有用户名、写在%s：不建客户，列进没进来、说清原因", async (_, 表头, 行) => {
    expect(await 导([行], 表头)).toMatchObject({ 新建: 0, 跳过: 0, 进不了: 1, 没进: [{ 行号: 2, 原因: 要手机号话 }] });
    expect(await prisma.customer.count()).toBe(0);
  });

  it.each([
    ["用户名列", 头, ["示例甲", "", "13900000101", "@demo_one", ""]],
    ["同一格", ["客户名称", "手机号"], ["示例甲", "WA：@demo_one / 13900000101"]],
    ["同一格、带着字", ["客户名称", "手机号"], ["示例甲", "13900000101（微信同号）/ @demo_one"]],
    ["WhatsApp 列", ["客户名称", "手机号", "WhatsApp"], ["示例甲", "13900000101", "@demo_one"]],
  ])("另有号码、用户名写在%s：照导，用户名不存、不进备注", async (_, 表头, 行) => {
    expect(await 导([行], 表头)).toMatchObject({ 新建: 1, 进不了: 0 });
    expect((await prisma.contact.findFirstOrThrow()).phone).toBe("13900000101");
    await 没存名();
  });

  it("预览里那一格说没写进去；WhatsApp 列是号码的照旧进备注", async () => {
    const 表头 = ["客户名称", "手机号", "WhatsApp"];
    const 看 = await 预览导入(await 方案([["示例甲", "13900000101", "@demo_one"]], 表头));
    expect(看).toMatchObject({ ok: true, 预览: { 待复核: [{ 列: 2, 严重: "留空", 说法: expect.stringContaining(要手机号话) }] } });
    // 同一格里有号码（T-0981）：标签不能说「按原样导入」，只导号码
    const 连 = await 预览导入(await 方案([["示例乙", "@demo_one / 13900000102"]], ["客户名称", "手机号"]));
    expect(连).toMatchObject({ ok: true, 预览: { 待复核: [{ 列: 1, 严重: "照收", 标: "只导号码" }] } });
    await 导([["示例丙", "13900000103", "+44 7700 900123"]], 表头);
    expect((await prisma.customer.findFirstOrThrow({ where: { name: "示例丙" } })).remark).toContain("+44 7700 900123");
  });

  it("字段表里没有用户名这一项", async () => {
    expect(字段表(await getBusiness(), true).some((f) => f.label.includes("用户名"))).toBe(false);
  });
});

describe("没进来的行逐行写原因", () => {
  it("第几行、什么原因；回收站里的也写；接着导不重复建", async () => {
    await 导([["示例丁", "", "13900000104", "", ""]]);
    await prisma.customer.updateMany({ data: { deletedAt: new Date(0) } });
    const p = await 方案([["示例甲", "", "13900000101", "", ""], ["示例乙", "", "", "@demo_two", ""], ["示例丙", "", "", "", ""], ["示例丁", "", "13900000104", "", ""]]);
    const r = await 分段导入(p, "粘贴的文本", { 起: 0 });
    if (!r.ok) throw new Error(r.error);
    expect(r).toMatchObject({ 新建: 1, 进不了: 2, 跳过: 1, 回收站里: 1, 没进: [{ 行号: 3, 原因: 要手机号话 }, { 行号: 4, 原因: "这一行没有手机号" }, { 行号: 5, 原因: expect.stringContaining("回收站") }] });
    // 「没进来」和上面那句「M 条没进来」同一个数，回收站的另写
    expect(renderToStaticMarkup(createElement(没进清单, { 行: r.没进, 回收站里: r.回收站里 }))).toContain("有 2 行没进来，另有 1 行号码在回收站、没有新建");
    expect(await 分段导入(p, "粘贴的文本", { batchId: r.batchId, 起: 0 })).toMatchObject({ 新建: 1 });
    expect(await prisma.customer.count({ where: { deletedAt: null } })).toBe(1);
  });

  it("不是企业版：结果里不带「没进」，一趟导和分段导都不带", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    const 表头 = ["姓名", "手机号"];
    const p: 导入方案 = { 表头, 数据: [["测试甲", "13900000101"], ["测试乙", ""]], 映射: 猜列(表头, 字段表(await getBusiness())), 重复行: "跳过" };
    for (const r of [await 执行导入(p, "表.xlsx"), await 分段导入(p, "表.xlsx", { 起: 0 })]) {
      expect(r).toMatchObject({ ok: true, 进不了: 1 });
      expect(r).not.toHaveProperty("没进");
    }
  });

  it("「没进来」清单先列 200 行，其余写总数", () => {
    const 行 = Array.from({ length: 230 }, (_, i) => ({ 行号: i + 2, 原因: "示例原因" }));
    expect(renderToStaticMarkup(createElement(没进清单, { 行 }))).toContain("有 230 行没进来");
    const 全在回收站 = renderToStaticMarkup(createElement(没进清单, { 行: 行.slice(0, 3), 回收站里: 3 }));
    expect(全在回收站).toContain("有 3 行号码在回收站、没有新建");
    expect(全在回收站).not.toContain("行没进来");
    const html = renderToStaticMarkup(createElement(没进明细, { 行 }));
    expect(html.split("示例原因").length - 1).toBe(200);
    expect(html).toContain("还有 30 行没列出来");
  });
});
