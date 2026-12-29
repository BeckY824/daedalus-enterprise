/** 设置 → 导入撞上老客户（T-1554）：报告写清撞的是哪位、归谁；手动上传的导完给负责人发一条。情况表一格一例 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "总管", email: "dir@x", role: "SALES", title: "", avatar: null }, 发错: false }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));
vi.mock("@/lib/enterprise/notify", async (原) => {
  const 真 = await 原<typeof import("@/lib/enterprise/notify")>();
  return { ...真, notify: async (...a: Parameters<typeof 真.notify>) => { if (mocks.发错) throw new Error("发不出"); return 真.notify(...a); } };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 试跑, 重新试跑 } from "@/lib/enterprise-import/report";
import { 写一批 } from "@/lib/enterprise-import/apply";
import { 正式导入一段, 撤回一段 } from "@/app/(app)/settings/enterprise-import-actions";
import { 导入撞客户通知种类 } from "@/lib/enterprise-import/tell-owner";
import type { 读出的表 } from "@/lib/enterprise-import/excel";

let 甲 = "", 乙 = "", 停 = "", 上级 = "";
const 号 = (n: number) => `1390000${String(n).padStart(4, "0")}`;
type 行 = [string, string, string]; // 记录ID、客户名称、手机号码
const 表 = (行们: 行[]): 读出的表 => ({ 名: "客户.xlsx", 实体: "customer", 表头: ["记录ID", "客户名称", "手机号码", "客户负责人"], 行: 行们.map((r) => [...r, "甲销售"]), 行号: 行们.map((_, i) => i + 2), 提醒: [] });

async function 人(name: string, bizRole: string, 更多: { active?: boolean; managerId?: string } = {}) {
  const u = await prisma.user.create({ data: { email: `${name}@x`, name, title: "", role: "SALES", password: "x", active: 更多.active ?? true } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(更多.managerId ? { managerId: 更多.managerId } : {}) } });
  return u.id;
}
const 客 = (name: string, n: number, salesOwnerId: string, 公海 = false) =>
  prisma.customer.create({ data: { name, phone: "", salesOwnerId, ...(公海 ? { pool: { create: {} } } : {}), contacts: { create: { name: "联系人", phone: 号(n) } } } });

async function 试(行们: 行[]) {
  const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: mocks.user.id, 表: [表(行们)], 建议器: null });
  return 重新试跑(批次Id, { 默认负责人Id: 甲 }, mocks.user.id);
}
async function 导完(批次Id: string) {
  for (let 段 = 1; 段 < 50; 段++) {
    const w = await 正式导入一段(批次Id, "外贸");
    if ("原因" in w) throw new Error(w.原因);
    if (w.完了) return { ...w, 段 };
  }
  throw new Error("没导完");
}
const 导 = async (行们: 行[]) => 导完((await 试(行们)).批次Id);
const 通知 = () => prisma.entNotice.findMany({ where: { kind: 导入撞客户通知种类 } });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); // 钟停住：同一例里不跨天
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  mocks.发错 = false;
  mocks.user.id = await 人("总管", "director");
  上级 = await 人("上级", "sales");
  甲 = await 人("甲销售", "sales");
  乙 = await 人("乙销售", "sales");
  停 = await 人("停用的", "sales", { active: false, managerId: 上级 });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("设置页导入撞上老客户（T-1554）", () => {
  it("只试跑不发，报告写清是哪位、归谁、能点过去；导完发一条，再点一次、同天再导一遍都不重发", async () => {
    const c = await 客("云帆测试公司", 1, 甲);
    const 行们: 行[] = [["C1", "新来的一家", 号(1)], ["C2", "没撞的一家", 号(90)]];
    const r = await 试(行们);
    const p = r.报告.问题.find((x) => x.类别 === "重名")!;
    expect(p.说明).toContain("（客户「云帆测试公司」，负责人甲销售）");
    expect(p.链接).toEqual([{ 名: "云帆测试公司", 客户Id: c.id }]);
    expect(p).not.toHaveProperty("撞");
    expect(await 通知()).toHaveLength(0);

    expect(await 导完(r.批次Id)).toMatchObject({ 新建: 1 });
    const n = await 通知();
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({ userId: 甲, title: "导入名单里又出现了你的客户「云帆测试公司」", link: `/customers/${c.id}` });
    expect(n[0].body).toContain("号码一样");
    await 导完(r.批次Id);
    await 导(行们);
    expect(await 通知()).toHaveLength(1);

    // 整批撤回：通知维持
    for (let i = 0; i < 50; i++) {
      const w = await 撤回一段(r.批次Id);
      if ("原因" in w) throw new Error(w.原因);
      if (w.完了) break;
    }
    expect(await 通知()).toHaveLength(1);
  });

  it("整份都撞上、批次被删掉：照样发", async () => {
    await 客("云帆测试公司", 1, 甲);
    expect(await 导([["C1", "新来的一家", 号(1)]])).toMatchObject({ 没留批次: true });
    expect(await 通知()).toHaveLength(1);
  });

  it("一位负责人被撞 12 位：合成一条，正文列 10 位", async () => {
    for (let i = 1; i <= 12; i++) await 客(`测试公司${"甲乙丙丁戊己庚辛壬癸子丑"[i - 1]}`, i, 甲);
    await 导(Array.from({ length: 12 }, (_, i): 行 => [`C${i}`, `新名${"甲乙丙丁戊己庚辛壬癸子丑"[i]}`, 号(i + 1)]));
    const n = await 通知();
    expect(n).toHaveLength(1);
    expect(n[0].title).toContain("共 12 位");
    expect(n[0].body!.match(/「/g)).toHaveLength(10);
  });

  it("一行撞上四位：报告写三位并说一共几位，每位的负责人都收；停用的给上级，导入人自己的不发", async () => {
    await 客("共号一", 1, 甲);
    await 客("共号二", 1, 乙);
    await 客("共号三", 1, 停);
    await 客("共号四", 1, mocks.user.id);
    const r = await 试([["C1", "新来的一家", 号(1)]]);
    const p = r.报告.问题.find((x) => x.类别 === "重名")!;
    expect(p.链接).toHaveLength(3);
    expect(p.说明).toContain("一共 4 位");
    await 导完(r.批次Id);
    expect((await 通知()).map((x) => x.userId).sort()).toEqual([甲, 乙, 上级].sort());
  });

  it("公海里的、试跑后进了回收站的：不发；公海的报告里写在客户公海", async () => {
    await 客("公海测试公司", 1, 甲, true);
    const 删 = await 客("要删的测试公司", 2, 甲);
    const r = await 试([["C1", "新来的一家", 号(1)], ["C2", "新来的二家", 号(2)]]);
    expect(r.报告.问题.some((x) => x.说明.includes("（客户「公海测试公司」，在客户公海）"))).toBe(true);
    await prisma.customer.update({ where: { id: 删.id }, data: { deletedAt: 删.createdAt } });
    await 导完(r.批次Id);
    expect(await 通知()).toHaveLength(0);
  });

  it("试跑之后、写之前才冒出来的同号客户：也发", async () => {
    const r = await 试([["C1", "新来的一家", 号(1)], ["C2", "没撞的一家", 号(90)]]);
    await 客("后来建的公司", 1, 乙);
    expect(await 导完(r.批次Id)).toMatchObject({ 新建: 1 });
    expect((await 通知()).map((x) => [x.userId, x.title])).toEqual([[乙, "导入名单里又出现了你的客户「后来建的公司」"]]);
  });

  it("分几段写完：整次只发一回", async () => {
    vi.stubEnv("ENT_IMPORT_SEGMENT_MS", "-1");
    await 客("云帆测试公司", 1, 甲);
    const w = await 导([["C0", "撞的一家", 号(1)], ...Array.from({ length: 60 }, (_, i): 行 => [`D${i}`, `分段公司${i}号`, 号(1000 + i)])]);
    expect(w.段).toBeGreaterThan(1);
    expect(await 通知()).toHaveLength(1);
  });

  it("系统 ID 对得上的（自家导出的表导回来）：报告写是哪位，不提醒", async () => {
    const c = await 客("云帆测试公司", 1, 甲);
    const r = await 试([[c.id, "云帆测试公司", 号(1)]]);
    expect(r.报告.问题.some((x) => x.说明.includes("（客户「云帆测试公司」，负责人甲销售）"))).toBe(true);
    await 导完(r.批次Id);
    expect(await 通知()).toHaveLength(0);
  });

  it("客户名是一串号码：报告和通知都不露整号", async () => {
    await 客(号(77), 1, 甲);
    const r = await 试([["C1", "新来的一家", 号(1)]]);
    const p = r.报告.问题.find((x) => x.类别 === "重名")!;
    expect(p.链接).toHaveLength(1);
    expect(p.说明 + p.链接![0].名).not.toContain(号(77));
    await 导完(r.批次Id);
    const n = await 通知();
    expect(n).toHaveLength(1);
    expect(n[0].title + n[0].body).not.toContain(号(77));
  });

  it("发通知出错：导入照样算成", async () => {
    await 客("云帆测试公司", 1, 甲);
    mocks.发错 = true;
    expect(await 导([["C1", "新来的一家", 号(1)], ["C2", "没撞的一家", 号(90)]])).toMatchObject({ 完了: true, 新建: 1 });
    expect(await 通知()).toHaveLength(0);
  });

  it("从接口拉来的记录点确认、同步直接写：都不发", async () => {
    await 客("云帆测试公司", 1, 甲);
    const 记录 = [{ 实体: "customer" as const, 外部ID: "C1", 字段: { 客户名称: "新来的一家", 手机号码: 号(1) } }];
    const a = await 试跑({ 来源: "dingtalk", 用户Id: mocks.user.id, 记录, 建议器: null });
    expect(a.报告.问题.some((x) => x.说明.includes("客户「云帆测试公司」"))).toBe(true);
    await 导完(a.批次Id);
    const b = await 试跑({ 来源: "dingtalk", 用户Id: mocks.user.id, 记录, 建议器: null, 类型: "sync" });
    await 写一批(b.批次Id, { id: mocks.user.id, name: "总管" });
    expect(await 通知()).toHaveLength(0);
  });
});
