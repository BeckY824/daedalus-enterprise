/**
 * T-0950：企业版粘贴导入，只有 WhatsApp 用户名的行也导得进，存成联系方式里「WhatsApp 用户名」那一类；
 * 查重和手工新增同一处（contact-dedupe 全公司查号）；没进来的行逐行带行号和原因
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
import { 预览导入, 执行导入, 分段导入, 撤销批次, type 导入方案 } from "@/app/(app)/customers/import-actions";
import { 字段表, 猜列 } from "@/lib/import/fields";
import { getBusiness } from "@/lib/business";
import { 备注里WA用户名 } from "@/lib/enterprise/wa-username";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { 没进清单, 没进明细 } from "@/app/(app)/customers/import-steps";

const 头 = ["客户名称", "联系人", "手机号", "WhatsApp 用户名", "备注"];
const 方案 = async (数据: string[][], 表头 = 头): Promise<导入方案> => ({ 表头, 数据, 映射: 猜列(表头, 字段表(await getBusiness(), true)), 重复行: "跳过" });
async function 导(数据: string[][], 表头 = 头) {
  const p = await 方案(数据, 表头), 看 = await 预览导入(p), 果 = await 执行导入(p, "粘贴的文本");
  if (!看.ok || !果.ok) throw new Error(JSON.stringify([看, 果]));
  // 预览上的数就是导完的数
  expect({ 新建: 看.预览.新建, 跳过: 看.预览.跳过, 进不了: 看.预览.进不了 }).toEqual({ 新建: 果.新建, 跳过: 果.跳过, 进不了: 果.进不了 });
  return 果;
}
const 名们 = async () => (await prisma.contactMethod.findMany({ where: { kind: "wa_username" }, orderBy: { value: "asc" }, select: { value: true, numberKey: true, contactId: true } }));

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

describe("T-0950 WhatsApp 用户名的行", () => {
  it("1 行、只有用户名：导进来，挂在主要联系人上；整批撤得掉", async () => {
    const r = await 导([["示例甲", "测试甲", "", "＠Demo_One", ""]]);
    expect(r).toMatchObject({ 新建: 1, 跳过: 0, 进不了: 0 });
    const [m] = await 名们();
    expect(m).toMatchObject({ value: "@demo_one", numberKey: "demo_one" });
    expect(await prisma.contact.findUnique({ where: { id: m.contactId! } })).toMatchObject({ name: "测试甲", phone: null, isPrimary: true });
    expect(await 撤销批次(r.batchId)).toMatchObject({ ok: true, 删掉: 1 });
  });

  it.each([
    ["电话格", ["客户名称", "手机号"], ["示例甲", "@demo_one"], ""],
    ["电话格和号同写", ["客户名称", "手机号"], ["示例甲", "WA：@demo_one / 13900000101"], "13900000101"],
    ["备注里", ["客户名称", "备注"], ["示例甲", "WhatsApp 用户名 @demo_one"], ""],
  ])("写在%s也认", async (_, 表头, 行, 号) => {
    expect(await 导([行], 表头)).toMatchObject({ 新建: 1, 进不了: 0 });
    expect((await 名们()).map((x) => x.value)).toEqual(["@demo_one"]);
    expect((await prisma.contact.findFirstOrThrow()).phone ?? "").toBe(号);
  });

  it("全是用户名；同批大小写 / 全角 / 去 @ 同名的合成一条", async () => {
    expect(await 导([["示例甲", "", "", "@demo_one", ""], ["示例乙", "", "", "@demo_two", ""], ["示例甲", "", "", "ＤＥＭＯ_ONE", "补一句"]])).toMatchObject({ 新建: 2, 进不了: 0 });
    expect((await 名们()).map((x) => x.value)).toEqual(["@demo_one", "@demo_two"]);
  });

  it("同批两行同名：一行带号就合进去；两行号码不同的后一行跳过、说原因", async () => {
    expect(await 导([["示例甲", "", "", "@demo_one", ""], ["示例甲", "", "13900000101", "Demo_One", ""]])).toMatchObject({ 新建: 1, 跳过: 0 });
    const r = await 导([["示例丙", "", "13900000102", "@demo_two", ""], ["示例丁", "", "13900000103", "@demo_two", ""]]);
    expect(r).toMatchObject({ 新建: 1, 跳过: 1, 撞已有: [{ 行号: 3, 原因: expect.stringContaining("@demo_two") }] });
  });

  it("撞上已有的跳过、写明撞的用户名；在回收站里的不新建", async () => {
    await 导([["示例甲", "", "", "@demo_one", ""]]);
    expect(await 导([["示例乙", "", "13900000101", "DEMO_ONE", ""]])).toMatchObject({ 新建: 0, 跳过: 1, 撞已有: [{ 行号: 2, 原因: expect.stringContaining("@demo_one") }] });
    await prisma.customer.updateMany({ data: { deletedAt: new Date(0) } });
    expect(await 导([["示例丙", "", "", "@demo_one", ""]])).toMatchObject({ 新建: 0, 跳过: 1, 回收站里: 1, 没进: [{ 行号: 2, 原因: expect.stringContaining("回收站") }] });
  });

  it("没进来的行逐行写第几行、什么原因；接着导不重复建", async () => {
    const p = await 方案([["示例甲", "", "", "@demo_one", ""], ["示例乙", "", "", "@a", ""], ["示例丙", "", "", "", ""]]);
    const r = await 分段导入(p, "粘贴的文本", { 起: 0 });
    if (!r.ok) throw new Error(r.error);
    expect(r).toMatchObject({ 新建: 1, 进不了: 2, 没进: [{ 行号: 3, 原因: expect.stringContaining("3–35 位") }, { 行号: 4, 原因: expect.stringContaining("没有") }] });
    expect(await 分段导入(p, "粘贴的文本", { batchId: r.batchId, 起: 0 })).toMatchObject({ 新建: 1, 跳过: 0 });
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

  it("同批同号两行，后一行的用户名在回收站里：合并后不新建、不存这个用户名", async () => {
    await 导([["示例甲", "", "", "@demo_one", ""]]);
    await prisma.customer.updateMany({ data: { deletedAt: new Date(0) } });
    expect(await 导([["示例乙", "", "13900000101", "", ""], ["示例乙", "", "13900000101", "@demo_one", ""]])).toMatchObject({ 新建: 0, 跳过: 1, 回收站里: 1 });
    expect(await 名们()).toEqual([]);
  });

  it("没对上字段的 WhatsApp 列：有没有手机号都收用户名、都查全公司；是号码的照旧进备注", async () => {
    const 表头 = ["客户名称", "手机号", "WhatsApp"];
    expect(await 导([["示例甲", "13900000101", "@demo_one"], ["示例乙", "", "@demo_two"], ["示例丙", "13900000103", "+44 7700 900123"]], 表头)).toMatchObject({ 新建: 3 });
    expect((await 名们()).map((x) => x.value)).toEqual(["@demo_one", "@demo_two"]);
    expect((await prisma.customer.findFirstOrThrow({ where: { name: "示例丙" } })).remark).toContain("+44 7700 900123");
    expect(await 导([["示例丁", "13900000104", "@Demo_One"]], 表头)).toMatchObject({ 新建: 0, 跳过: 1, 撞已有: [{ 行号: 2, 原因: expect.stringContaining("@demo_one") }] });
  });

  it("人选了「没对上的列不要」：那一列的用户名也不收，只有这一格的行进不来", async () => {
    const p: 导入方案 = { ...await 方案([["示例甲", "13900000101", "@demo_one"], ["示例乙", "", "@demo_two"]], ["客户名称", "手机号", "WhatsApp"]), 没对上的列: "丢掉" };
    expect(await 执行导入(p, "粘贴的文本")).toMatchObject({ ok: true, 新建: 1, 进不了: 1 });
    expect(await 名们()).toEqual([]);
  });

  it.each([
    ["WhatsApp @demo_one", "@demo_one"], ["WhatsApp @lisa 跟进", null],
    ["WhatsApp 用户名 @demo_one", "@demo_one"], ["聊过；WhatsApp 用户名：demo_one。", "@demo_one"], ["WA 账号：@demo.one，周末回", "@demo.one"], ["想要报价\nWhatsApp：＠Demo_One", "@demo_one"],
    ["已在 WhatsApp @lisa 跟进", null], ["WhatsApp：@lisa 跟进中", null], ["WhatsApp 用户名还没要到，@lisa 跟进", null], ["WhatsApp 用户名 wait for reply", null], ["WhatsApp 账号：lisa@corp.example", null],
    ["WhatsApp 用户名 @demo-one", null], ["WhatsApp 用户名 unknown", null], ["WhatsApp 用户名：none", null], ["WhatsApp：@null", null],
  ])("备注「%s」认成 %s", (备注, 名) => { expect(备注里WA用户名(备注)).toBe(名); });

  it("用户名列填占位词当空：两个不同客户不合成一条", async () => {
    for (const 词 of ["none", "Unknown", "@null", "无", "没有", "-", "WhatsApp 用户名：无"]) {
      expect(await 导([["示例甲", "", "", 词, ""], ["示例乙", "", "", 词, ""]])).toMatchObject({ 新建: 0, 跳过: 0, 进不了: 2 });
    }
    expect(await 导([["示例甲", "", "13900000101", "none", ""], ["示例乙", "", "13900000102", "none", ""]])).toMatchObject({ 新建: 2 });
    expect(await 名们()).toEqual([]);
  });

  it("和前面一行同用户名，前一行自己没建成：后一行照常建；再接着导不重复", async () => {
    await 导([["示例甲", "", "13900000101", "", ""]]);
    await prisma.customer.updateMany({ data: { deletedAt: new Date(0) } });
    const 数据 = [["示例乙", "", "13900000101", "@demo_one", ""], ["示例丙", "", "13900000102", "@demo_one", ""], ["示例丁", "", "13900000103", "@demo_one", ""]];
    const r = await 导(数据);
    expect(r).toMatchObject({ 新建: 1, 跳过: 2, 回收站里: 1, 撞已有: [{ 行号: 4, 原因: expect.stringContaining("前面的一行重复") }] });
    expect(await 分段导入(await 方案(数据), "粘贴的文本", { batchId: r.batchId, 起: 0 })).toMatchObject({ 新建: 1 });
    expect((await 名们()).map((x) => x.value)).toEqual(["@demo_one"]);
  });

  it("「没进来」清单先列 200 行，其余写总数", () => {
    const 行 = Array.from({ length: 230 }, (_, i) => ({ 行号: i + 2, 原因: "示例原因" }));
    expect(renderToStaticMarkup(createElement(没进清单, { 行 }))).toContain("有 230 行没进来");
    const html = renderToStaticMarkup(createElement(没进明细, { 行 }));
    expect(html.split("示例原因").length - 1).toBe(200);
    expect(html).toContain("还有 30 行没列出来");
  });

  it("不是企业版：字段表里没有这一列，照旧进不来", async () => {
    expect(字段表(await getBusiness()).some((f) => f.名 === "waUsername")).toBe(false);
  });
});
