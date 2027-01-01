/**
 * 再导一份和上次一模一样的表（11-03 完成度 D7-5、D7-9）：
 * 试跑报告里这些算「没变」，不算会写；正式导入写完什么都没动时不留一个空批次（同 sync 写完）。
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "总管", email: "dir@x", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 只看某人键 } from "@/lib/project-core/org-core";
import { 试跑, 重新试跑 } from "@/lib/enterprise-import/report";
import { 企业版导入概况, 取试跑报告, 正式导入一段 } from "@/app/(app)/settings/enterprise-import-actions";
import { 暂存导入表 } from "@/app/(app)/customers/import-actions";
import { 能导入 } from "@/lib/enterprise/import-perm";
import { 数没写格 } from "@/lib/enterprise-import/cell-skip";
import type { 读出的表 } from "@/lib/enterprise-import/excel";

const 客户表 = (): 读出的表 => ({
  名: "客户.xlsx",
  实体: "customer",
  表头: ["记录ID", "客户名称", "手机号码", "客户负责人"],
  行: [
    ["C1", "云帆科技有限公司", "13800000001", "张伟"],
    ["C2", "海川贸易", "13800000002", "张伟"],
  ],
  行号: [2, 3],
  提醒: [],
});

let 张伟 = "";
async function 跑() {
  const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: mocks.user.id, 表: [客户表()], 建议器: null });
  return 重新试跑(批次Id, { 默认负责人Id: 张伟 }, mocks.user.id);
}
async function 导完(批次Id: string) {
  for (;;) {
    const w = await 正式导入一段(批次Id, "外贸");
    if ("原因" in w) throw new Error(w.原因);
    if (w.完了) return w;
  }
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  mocks.user.id = (await prisma.user.create({ data: { email: "dir", name: "总管", title: "", role: "SALES", password: "x" } })).id;
  张伟 = (await prisma.user.create({ data: { email: "zw@x", name: "张伟", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({ data: [{ userId: mocks.user.id, bizRole: "director" }, { userId: 张伟, bizRole: "sales" }] });
});

describe("再导一份一样的表", () => {
  it("试跑报告里算没变；正式导入什么都没写，不留空批次", async () => {
    const 首 = await 跑();
    const w1 = await 导完(首.批次Id);
    expect(w1).toMatchObject({ 新建: 2 });
    expect(w1.没留批次).toBeUndefined();

    const 再 = await 跑();
    expect(再.报告.按类.customer.没变).toBe(2);
    expect(再.报告.合计.待写 - 再.报告.按类.customer.没变).toBe(0);
    const w2 = await 导完(再.批次Id);
    expect(w2).toMatchObject({ 新建: 0, 更新: 0, 冲突: 0, 失败: 0, 没留批次: true });
    expect(await prisma.entImportBatch.findUnique({ where: { id: 再.批次Id } })).toBeNull();
    expect(await prisma.entImportBatch.count()).toBe(1);
  });
});

describe("有的格没写进去（T-0944）", () => {
  it("现负责人的移交没了结：写完、批次列表、重开的报告同一个数，批次留着能展开看原因", async () => {
    await 导完((await 跑()).批次Id);
    const 李娜 = (await prisma.user.create({ data: { email: "ln@x", name: "李娜", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 李娜, bizRole: "sales" } });
    const 客们 = (await prisma.customer.findMany({ select: { id: true } })).map((c) => c.id);
    await prisma.entHandover.create({ data: { kind: "转让", fromUserId: 张伟, toUserId: 李娜, byUserId: 张伟, customerIds: JSON.stringify(客们), counts: "{}" } });
    const 表 = 客户表();
    表.行 = 表.行.map((r) => [...r.slice(0, 3), "李娜"]);
    const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: mocks.user.id, 表: [表], 建议器: null });
    const w = await 导完(批次Id);
    expect(w).toMatchObject({ 失败: 0, 没写格: { 数: 2, 满: false } });
    expect(w.没留批次).toBeUndefined();
    const 行 = (await 企业版导入概况()).批次们.find((b) => b.id === 批次Id)!;
    expect(行.没写格).toEqual(w.没写格);
    expect(行.失败明细).toHaveLength(2);
    expect((await 取试跑报告(批次Id))!.没写格).toEqual(w.没写格);
  });

  it("失败的行另数；锁定合并的那条按位数算；记满了标出来", () => {
    expect(数没写格([{}, {}, {}], 1, 200)).toEqual({ 数: 2, 满: false });
    expect(数没写格([{ 锁位数: 37 }, {}], 0, 200)).toEqual({ 数: 38, 满: false });
    expect(数没写格([{}, {}], 2, 200)).toEqual({ 数: 0, 满: false });
    expect(数没写格(Array(200).fill({}), 0, 200)).toEqual({ 数: 200, 满: true });
  });

  it("判死合并的那条按实际条数算，前面逐条列过的不重复数（T-0984）", () => {
    const 判死 = { 原因: "阶段和状态没改：编造原因" }, 别的 = { 原因: "别的原因" }, 合并 = { ...判死, 判死数: 40 };
    expect(数没写格([...Array(10).fill(判死), ...Array(190).fill(别的), 合并], 0, 200)).toEqual({ 数: 230, 满: true });
    expect(数没写格([...Array(200).fill(别的), 合并], 5, 200)).toEqual({ 数: 235, 满: true });
    // 失败的比明细记得下的还多：判死的照样数得出
    expect(数没写格([...Array(200).fill(别的), 合并, { 原因: "锁", 锁位数: 7 }], 300, 200)).toEqual({ 数: 47, 满: true });
  });
});

it("首页问不问「要切成客户吗」认的 能导入，和抽屉导入那一步拦不拦一致：总管理能，销售、设了只看某人的总管理不能（T-0944）", async () => {
  const 导 = async () => (await 暂存导入表("t0944", { 起: 0, 数据: [] }, { 表头: ["客户名称"], 共: 0 })) as { ok: boolean; error?: string };
  const 总管 = mocks.user.id;
  expect(await 能导入(mocks.user)).toBe(true);
  expect((await 导()).error ?? "").not.toMatch(/总管理|只看某人/);
  mocks.user.id = 张伟;
  expect(await 能导入(mocks.user)).toBe(false);
  expect(await 导()).toEqual({ ok: false, error: "导入、导出只有总管理能用" });
  mocks.user.id = 总管;
  await setSetting(只看某人键, { [总管]: 张伟 });
  invalidateSettingsCache();
  忘掉企业版范围();
  expect(await 能导入(mocks.user)).toBe(false);
  expect(await 导()).toEqual({ ok: false, error: "你设了「只看某人」，只能看，不能改" });
});
