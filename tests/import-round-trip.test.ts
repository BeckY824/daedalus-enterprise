/**
 * T-1751：「导出 → 人动过表（打乱顺序、删一行、改一格）→ 导回」整条走一遍，行对行核对，认错行就红。
 * 渠道页没有「导出渠道表」的入口，渠道导入（scripts/import-channels.ts）也只建新的、不改旧的：
 * 这里按导入认的表头自己拼一张当导出件，核它排出来的计划；客户这一路走真的导出表和企业版导入，核落库结果。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { 解析CSV带行号 } from "@/lib/import/parse";
import { 排导入 } from "@/packs/channels/lib/channel-import";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 客户导出表, 系统ID列, type 导出行 } from "@/app/(app)/customers/export-table";
import { 写xlsx } from "@/lib/xlsx-write";
import { 读文件们 } from "@/lib/enterprise-import/excel";
import { 试跑 } from "@/lib/enterprise-import/report";
import { 写一批, 定这批业务线 } from "@/lib/enterprise-import/apply";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

const 员工们 = [
  { id: "u1", name: "王一", active: true },
  { id: "u2", name: "李二", active: true },
];
const 表头 = ["渠道属性", "渠道名称", "来源名称", "渠道状态", "结束日期", "负责人", "创建人"];
const 渠道们 = [
  ["公域引流", "虚构甲台", "一号", "启用", "", "王一", "李二"],
  ["客户介绍", "虚构乙台", "二号", "停用", "", "李二", "王一"],
  ["人脉引荐", "虚构丙台", "三号", "启用", "", "王一", "王一"],
  ["分销合作", "虚构丁台", "四号", "启用", "", "李二", "李二"],
  ["公域引流", "虚构戊台", "五号", "停用", "", "王一", "李二"],
];
const 全称 = (r: string[]) => `${r[1]}|${r[2]}`;
/** 倒序、删掉打乱后的第 2 条数据行 */
const 打乱 = <T>(行: T[]): T[] => [...行].reverse().filter((_, i) => i !== 1);
const 排 = (行: string[][], 已有全称: string[]) => {
  // 表头后面留一行空行：行号要按原表数，不能按读出来的下标数
  const csv = [表头, ...(行.length ? [表头.map(() => ""), ...行] : [])].map((r) => r.join(",")).join("\n");
  const 表 = 解析CSV带行号(csv);
  return 排导入(表.rows, {
    行号: 表.行号, 员工们, 已有全称, 字典属性: ["公域引流", "客户介绍", "人脉引荐", "分销合作"], 兜底负责人: { id: "boss", name: "兜底" },
  });
};

describe("渠道表导出再导回", () => {
  const 库里 = 渠道们.map(全称);

  it("倒序、删一行、改第 4 行的来源名称：只有改的那条要建，其余按打乱后的行号逐条认成库里已有", () => {
    const 表 = 打乱(渠道们.map((r) => [...r]));
    表[3][2] = "改过";
    const 计划 = 排(表, 库里);
    // 打乱后：戊、丙、乙、甲；第 1 行表头、第 2 行空
    expect(计划.要建).toEqual([
      { 行号: 6, name: "虚构甲台|改过", attr: "公域引流", platform: "虚构甲台", active: true, endDate: null, channelOwnerId: "u1", createdById: "u2" },
    ]);
    expect(计划.重复).toEqual([
      { 行号: 3, 全称: "虚构戊台|五号", 和: "库里已有" },
      { 行号: 4, 全称: "虚构丙台|三号", 和: "库里已有" },
      { 行号: 5, 全称: "虚构乙台|二号", 和: "库里已有" },
    ]);
    expect([计划.拦下, 计划.提示, 计划.表头提示]).toEqual([[], [], []]);
  });

  it("错一行：拦下的行号是打乱后那张表里的行号", () => {
    const 表 = 打乱(渠道们.map((r) => [...r]));
    表[2][1] = "";
    const 计划 = 排(表, 库里);
    expect(计划.拦下).toEqual([{ 行号: 5, 原因: "渠道名称没填" }]);
    expect(计划.重复.map((x) => x.行号)).toEqual([3, 4, 6]);
    expect(计划.要建).toEqual([]);
  });
});

describe("客户表导出再导回（企业版数据导入）", () => {
  const 我 = { id: "dir-1", name: "总管甲" };
  const 现在 = 1_700_020_000_000;
  const 客户们 = [
    ["c1", "虚构甲公司", "13800000001", "备注一"],
    ["c2", "虚构乙公司", "13800000002", "备注二"],
    ["c3", "虚构丙公司", "13900000001", "备注三"],
    ["c4", "虚构丁公司", "13800138000", ""],
    // 号码只许用那四个：第 5 位不留号码
    ["c5", "虚构戊公司", "", "备注五"],
  ];
  const 库里 = () => prisma.customer.findMany({ orderBy: { id: "asc" } });
  const 掉时间 = <T extends { updatedAt: Date }>(行: T[]) => 行.map(({ updatedAt: _, ...r }) => r);

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: 现在 });
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    invalidateSettingsCache();
    await prisma.user.create({ data: { id: 我.id, email: "dir@x", name: 我.name, role: "ADMIN", password: "x" } });
    await prisma.entMember.create({ data: { userId: 我.id, bizRole: "director" } });
    for (const [id, name, phone, remark] of 客户们) {
      await prisma.customer.create({ data: { id, name, phone, remark: remark || null, salesOwnerId: 我.id } });
    }
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  /** 和 export.worker.ts 一样：导出表后面补「系统 ID」一列，写成 xlsx */
  async function 导出() {
    const rows = await 库里();
    const { head, body } = 客户导出表(rows.map((c): 导出行 => ({
      name: c.name, phone: c.phone, school: c.school, major: c.major, grade: c.grade, channelName: null, attributionName: null,
      followStatus: c.followStatus, decisionStatus: c.decisionStatus, expectedSignAt: null, signedAmount: 0,
      salesOwnerName: 我.name, remark: c.remark, createdAt: c.createdAt.toISOString(),
    })), DEFAULT_BUSINESS);
    return { head: [...head, 系统ID列], body: body.map((r, i) => [...r, rows[i].id]) };
  }
  async function 导回(head: string[], body: string[][]) {
    const 表 = 读文件们({ 名: "客户.xlsx", bytes: 写xlsx([{ 名: "客户", 表头: head, 行: body }]), 实体: "customer" });
    const { 批次Id, 报告 } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表, 建议器: null });
    await 定这批业务线(批次Id, "内贸");
    await 写一批(批次Id, 我);
    return 报告;
  }

  /** 报告里这几行：[行号, 认到的客户] */
  const 认成 = (问题: { 行号?: number; 外部ID: string; 说明: string }[]) =>
    问题.map((q) => [q.行号, q.外部ID]).sort((a, b) => Number(a[0]) - Number(b[0]));

  it("倒序、删一行、给第 4 行填专业：每行认回自己那一位；系统 ID 对得上的不更新并说明，库里一字不差、没多出人", async () => {
    const 前 = await 库里();
    const { head, body } = await 导出();
    const 表 = 打乱(body);
    // 打乱后：戊、丙、乙、甲（删掉的是丁）
    表[3][head.indexOf(DEFAULT_BUSINESS.fields.major)] = "改过的专业";
    const 报告 = await 导回(head, 表);
    expect(认成(报告.问题)).toEqual([[2, "c5"], [3, "c3"], [4, "c2"], [5, "c1"]]);
    expect(报告.问题.find((q) => q.外部ID === "c1")!.说明).toContain("表里改过的内容不会更新进来");
    expect(报告.问题.find((q) => q.外部ID === "c1")!.说明).toContain("虚构甲公司");
    expect(掉时间(await 库里())).toEqual(掉时间(前));
  });

  it("打乱后的表里插一行没姓名的新客户：提示的行号就是它在这张表里的行号", async () => {
    const 前 = await 库里();
    const { head, body } = await 导出();
    const 表 = 打乱(body);
    const 坏行 = head.map(() => "");
    坏行[head.indexOf(DEFAULT_BUSINESS.fields.major)] = "只填了专业";
    表.splice(2, 0, 坏行);
    const 报告 = await 导回(head, 表);
    const 坏 = 报告.问题.find((q) => q.类别 === "缺必填")!;
    expect([坏.行号, 坏.出处]).toEqual([4, "客户.xlsx"]);
    expect(坏.说明).toContain("认不出是哪家客户");
    expect(认成(报告.问题.filter((q) => q !== 坏))).toEqual([[2, "c5"], [3, "c3"], [5, "c2"], [6, "c1"]]);
    expect(掉时间(await 库里())).toEqual(掉时间(前));
  });
});
