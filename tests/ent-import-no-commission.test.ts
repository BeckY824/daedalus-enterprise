/** 导入单不计提成（T-1143，E-726）。测试数据都是编的，手机号用 1390000 开头。 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ 开: true }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: mocks.开 }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 试跑, 重新试跑 } from "@/lib/enterprise-import/report";
import { 写一批 as 只写一批, 定这批业务线 } from "@/lib/enterprise-import/apply";
import { 撤回一批 } from "@/lib/enterprise-import/revert";
import { 读组织 } from "@/lib/enterprise/org";
import { 改项目节点 } from "@/lib/project/node-write";
import { 改节点 } from "@/lib/project/db";
import { 固定实际提成, 读底价提示, 读项目提成, 补底价键 } from "@/packs/finance/lib/commission-db";
import type { 读出的表 } from "@/lib/enterprise-import/excel";
import type { 实体 } from "@/lib/enterprise-import/types";

// 11-02 起企业版正式导入前必选业务线：老用例一律先定外贸
const 写一批: typeof 只写一批 = async (id, ...r) => {
  await 定这批业务线(id, "外贸");
  return 只写一批(id, ...r);
};

function 表(名: string, 实体: 实体, 表头: string[], 行: string[][]): 读出的表 {
  return { 名, 实体, 表头, 行, 行号: 行.map((_, i) => i + 2), 提醒: [] };
}
const 客户表 = () =>
  表("客户.xlsx", "customer", ["记录ID", "客户名称", "手机号码", "客户负责人"], [
    ["C1", "杭州云帆科技有限公司", "13900000001", "张伟"],
    ["C2", "宁波海川贸易", "13900000002", "张伟"],
  ]);
const 商机表 = (行: string[][]) => 表("商机.xlsx", "opportunity", ["商机ID", "客户ID", "商机名称", "商机阶段", "商机状态", "商机金额", "预计成交日期", "成交日期"], 行);
const 我 = { id: "tester-id", name: "测试员" };

async function 导(表们: 读出的表[]) {
  const { 批次Id, 报告 } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: 表们, 建议器: null });
  // 商机表没有负责人列：指定默认负责人，这个文件测的是建项目；没指定进公海那条路在 ent-import-apply.test.ts（11-02）
  const 张伟 = await prisma.user.findUniqueOrThrow({ where: { email: "zw@x" } });
  await 重新试跑(批次Id, { 默认负责人Id: 张伟.id }, 我.id);
  const r = await 写一批(批次Id, 我);
  expect(r.完了).toBe(true);
  return { 批次Id, 报告 };
}
const 项目 = (name: string) => prisma.project.findFirstOrThrow({ where: { name }, include: { logs: true, followUps: true } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  mocks.开 = true;
  vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true }); // 注入时钟，从注入时刻往后走（按建时间排序的地方不撞在一起）
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await prisma.user.create({ data: { id: 我.id, email: "t@x", name: 我.name, title: "管理员", role: "ADMIN", password: "x" } });
  const 张伟 = await prisma.user.create({ data: { email: "zw@x", name: "张伟", title: "销售", role: "SALES", password: "x" } });
  // 11-03 起企业版负责人只认业务角色（D3-9）
  await prisma.entMember.create({ data: { userId: 张伟.id, bizRole: "sales" } });
  await prisma.entMember.create({ data: { userId: 我.id, bizRole: "admin" } }); // 提成卡要看得到
});

afterAll(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await prisma.$disconnect();
});

const 行 = (阶段: string, 金额 = "12万") => [客户表(), 商机表([["O1", "C1", "服务器采购", 阶段, "", 金额, "", ""]])];
/** 撤回导入要带回订单得有签约日期（T-0219），用注入时钟的此刻 */
const 签约 = async () => { await prisma.project.update({ where: { id: (await 现()).id }, data: { signDate: new Date() } }); };
const 现 = () => 项目("服务器采购");
const 提成行 = (id: string) => prisma.entCommission.findUnique({ where: { projectId: id } });
const 填底价 = async () => { const p = await 现(); await prisma.entCommission.create({ data: { projectId: p.id, basePrice: 100000, basePriceCurrency: p.currency } }); };
const 看 = async () => {
  const p = await 现(), org = await 读组织(), me = { id: 我.id, role: "ADMIN" };
  return { 卡: (await 读项目提成(me as never, p, [], org, (u) => u, prisma))!, 头: await 读底价提示(me as never, p, org, prisma), 催: await prisma.entNotice.count({ where: { dedupeKey: 补底价键(p.id) } }) };
};
/** 页面上手动改节点走的收口 */
async function 手动(phase: string, node: string) {
  const p = await 现();
  await prisma.$transaction((tx) => 改项目节点(tx, { projectId: p.id, 从: { phase: p.phase, node: p.node, result: p.result }, 到: { phase, node, result: null }, 另写: {}, 操作人: 我, 留痕: { userId: 我.id, at: new Date() } }));
}
const 往后 = () => vi.advanceTimersByTime(60_000);
const 不计 = async () => {
  const p = await 现();
  expect(p.phase).toBe("订单");
  expect((await 提成行(p.id))?.fixedAt ?? null).toBeNull();
  expect(await prisma.$transaction((tx) => 固定实际提成(tx, p.id))).toBe(false);
  const { 卡, 头, 催 } = await 看();
  expect([卡.导入不计, 卡.预估, 卡.实际, 卡.每人, 卡.待补底价 ?? false]).toEqual([true, null, null, [], false]);
  expect([头, 催]).toEqual([null, 0]);
};
const 照固定 = async () => {
  const p = await 现();
  expect((await 提成行(p.id))?.fixedAt).toBeTruthy();
  const { 卡 } = await 看();
  expect(卡.导入不计).toBeUndefined();
  expect(卡.实际).not.toBeNull();
};

describe("导入单不计提成", () => {
  it("导入把项目改进订单：有底价也不固定、不出预估、不催", async () => {
    await 导(行("解决方案")); await 填底价(); 往后();
    await 导(行("备货安装"));
    await 不计();
  });
  it("导入直接建在订单：没填底价也不催", async () => {
    await 导(行("备货安装"));
    await 不计();
  });
  it("手动改进订单：照旧固定", async () => {
    await 导(行("解决方案")); await 填底价(); 往后();
    await 手动("订单", "生产备货");
    await 照固定();
  });
  it("导入后再改别的字段：仍不固定", async () => {
    await 导(行("解决方案")); await 填底价(); 往后();
    await 导(行("备货安装")); 往后();
    await 导(行("备货安装", "15万"));
    expect((await 现()).amount).toBe(150000);
    await 不计();
  });
  it("改出订单后手动再进：照常固定", async () => {
    await 导(行("备货安装")); await 填底价(); 往后();
    await 手动("商机", "签订合同"); 往后();
    await 手动("订单", "生产备货");
    await 照固定();
  });
  it("导入前已经固定过：不动", async () => {
    await 导(行("解决方案")); await 填底价(); 往后();
    await 手动("订单", "生产备货");
    const 前 = await 提成行((await 现()).id); 往后();
    await 导(行("备货安装", "15万"));
    expect(await 提成行((await 现()).id)).toEqual(前);
    await 照固定();
  });
  it.each([["手动进的", true], ["导入进的", false]] as const)("撤回导入带回订单（原来是%s）：按那一次的记录", async (_名, 是手动) => {
    await 导(行("解决方案")); await 填底价(); 往后();
    if (是手动) { await 手动("订单", "生产备货"); 往后(); }
    // 手动那格再导一次同一阶段：让导入认这个位置是它写过的，下一步才改得动
    await 导(行("备货安装")); await 签约(); 往后();
    const { 批次Id } = await 导(行("签订合同")); 往后();
    expect((await 现()).phase).toBe("商机");
    await 撤回一批(批次Id, 我);
    if (是手动) await 照固定();
    else await 不计();
  });
  it("导入单在订单里标异常再改回：照记录判，仍不催", async () => {
    await 导(行("备货安装")); 往后();
    for (const result of ["异常状态", null]) {
      const p = await 现();
      await prisma.$transaction((tx) => 改项目节点(tx, { projectId: p.id, 从: { phase: p.phase, node: p.node, result: p.result }, 到: { phase: p.phase, node: p.node, result }, 另写: {}, 操作人: 我, 留痕: { userId: 我.id, at: new Date() } }));
      往后();
    }
    await 不计();
  });
  it("看不到提成的人（不在项目里的销售）：导入单也不出卡", async () => {
    await 导(行("备货安装"));
    const 别人 = await prisma.user.create({ data: { email: "ls@x", name: "李四", title: "销售", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: 别人.id, bizRole: "sales" } });
    expect(await 读项目提成({ id: 别人.id, role: "SALES" } as never, await 现(), [], await 读组织(), (u) => u, prisma)).toBeNull();
  });
  it("提成开关（企业版）关着：和现在一样，没有提成卡、不固定", async () => {
    await 导(行("解决方案")); await 填底价(); 往后();
    await 导(行("备货安装"));
    vi.stubEnv("CRM_ENTERPRISE", "");
    const { 卡, 头 } = await 看();
    expect([卡, 头, (await 提成行((await 现()).id))?.fixedAt ?? null]).toEqual([null, null, null]);
    vi.stubEnv("CRM_ENTERPRISE", "1");
  });
});

it("进了订单页面上改不回商机：没有「点错改出再撤销」这条路（T-1143）", async () => {
  await 导(行("备货安装"));
  const { id, ownerId } = await 现();
  const r = await 改节点({ id: ownerId, role: "SALES" } as never, id, { phase: "商机", node: "签订合同", result: null });
  expect(r).toEqual({ ok: false, error: "项目已经进了订单阶段，不能退回商机阶段" });
});
