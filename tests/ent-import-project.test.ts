/**
 * 企业版只用项目时，飞书 / Excel 导入的「商机」行建成项目（10-26 用户：「把线索，商机，订单都放到项目里，是三大阶段」）。
 *
 *   阶段对照认项目节点：2.0 节点原样、1.0 叫法按旧名表、别的按同义词；结局（流失 / 丢单 / 交付）落成 result
 *   另一列状态说了输单：线索阶段算线索流失，商机阶段算丢单，订单阶段标异常状态、停在原节点（10-27）
 *   跟进挂到父项目当前节点；撤回整批删项目（连节点日志、挂项目那条），恢复照原 id 建回
 *   开关关：照旧建商机
 */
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
import { 沟通客户在公海话 } from "@/lib/enterprise-import/left-text";
import { 撤回一批, 恢复一批, 沟通培育留下话, 沟通培育低价留下话 } from "@/lib/enterprise-import/revert";
import { 定冲突 } from "@/lib/enterprise-import/resolve";
import { 不算补建, 补建创建人, 仅记录用来源 } from "@/lib/project-core/system-created";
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
    ["C1", "杭州云帆科技有限公司", "13800000001", "张伟"],
    ["C2", "宁波海川贸易", "13800000002", "张伟"],
  ]);
const 商机表 = (行: string[][]) => 表("商机.xlsx", "opportunity", ["商机ID", "客户ID", "商机名称", "商机阶段", "商机状态", "商机金额", "预计成交日期", "成交日期"], 行);
const 跟进表 = () =>
  表("跟进记录.xlsx", "followup", ["跟进ID", "客户ID", "商机ID", "跟进方式", "跟进内容", "跟进时间"], [
    ["F1", "C1", "O1", "电话", "聊了方案", "2025-06-01 10:00"],
    ["F2", "C1", "", "拜访", "上门看样", "2025-07-01 15:00"],
  ]);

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
});

afterAll(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await prisma.$disconnect();
});

describe("项目模式", () => {
  // 11-02 用户：「之后导入的会改为手动选择，内贸，外贸还是暂不分配」
  it("业务线：没选不让正式导入、一条不写；选了外贸，新建的客户、项目都落外贸", async () => {
    const { 批次Id, 报告 } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: [客户表(), 商机表([["O1", "C1", "服务器采购", "解决方案", "", "", "", ""]])], 建议器: null });
    expect(报告.映射).toMatchObject({ 项目: true, 业务线: null });
    await expect(只写一批(批次Id, 我)).rejects.toThrow("先选这批的业务线");
    expect((await prisma.entImportBatch.findUniqueOrThrow({ where: { id: 批次Id } })).status).toBe("preview");
    expect(await prisma.customer.count()).toBe(0);
    await expect(定这批业务线(批次Id, "海外")).rejects.toThrow("只能选");
    await 定这批业务线(批次Id, "外贸");
    expect((await 只写一批(批次Id, 我)).完了).toBe(true);
    expect((await prisma.customer.findMany({ select: { bizLine: true } })).map((c) => c.bizLine)).toEqual(["外贸", "外贸"]);
    expect((await 项目("服务器采购")).bizLine).toBe("外贸");
    // 已开始写的批次不能再改线
    await 定这批业务线(批次Id, "内贸");
    expect(JSON.parse((await prisma.entImportBatch.findUniqueOrThrow({ where: { id: 批次Id } })).mapping!).业务线).toBe("外贸");
  });

  it("业务线：再导一遍改已有的客户、项目，不动它们的业务线；同步批次的老映射没选过，新建的落暂不分配", async () => {
    await 导([客户表(), 商机表([["O1", "C1", "服务器采购", "解决方案", "", "", "", ""]])]);
    await prisma.customer.updateMany({ data: { bizLine: "内贸" } });
    await prisma.project.updateMany({ data: { bizLine: "内贸" } });
    const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: [客户表(), 商机表([["O1", "C1", "服务器采购改名", "解决方案", "", "", "", ""], ["O2", "C2", "新单", "解决方案", "", "", "", ""]])], 建议器: null });
    await prisma.entImportBatch.update({ where: { id: 批次Id }, data: { kind: "sync" } });
    expect((await 只写一批(批次Id, 我)).完了).toBe(true);
    expect((await prisma.customer.findMany({ select: { bizLine: true } })).map((c) => c.bizLine)).toEqual(["内贸", "内贸"]);
    expect((await 项目("服务器采购改名")).bizLine).toBe("内贸");
    expect((await 项目("新单")).bizLine).toBe("暂不分配");
  });

  it("商机行建成项目：节点按 2.0 / 新版叫法 / 同义词认，结局落成 result，不建商机", async () => {
    const { 报告 } = await 导([
      客户表(),
      商机表([
        ["O1", "C1", "服务器采购", "解决方案", "", "12万", "2025-09-01", ""],
        ["O2", "C1", "样品单", "签订合同", "", "3万", "", ""],
        ["O3", "C2", "外贸展会", "需求确认", "", "", "", ""],
        ["O4", "C2", "老客户回访", "流失", "", "", "", "2025-03-05"],
        ["O5", "C2", "去年标书", "备货安装", "输单", "", "", "2025-04-01"],
        ["O6", "C1", "交付完的", "已交付", "", "8万", "", "2025-05-01"],
        ["O7", "C1", "商机里输的", "签订合同", "输单", "", "", "2025-06-01"],
      ]),
    ]);
    expect(报告.映射.项目).toBe(true);
    expect(报告.映射.值.filter((v) => v.名 === "阶段").every((v) => v.叫法 === "当前进程")).toBe(true);
    expect(await prisma.opportunity.count()).toBe(0);
    expect(await prisma.project.count()).toBe(7);

    const 一 = await 项目("服务器采购");
    expect([一.phase, 一.node, 一.result, 一.amount]).toEqual(["商机", "方案敲定", null, 120000]);
    expect(一.closedAt).toBeNull();
    // 预计成交日期落项目上（10-27 从客户挪到项目），不再塞备注
    expect(一.expectedDealAt).toEqual(new Date(Date.parse("2025-09-01T00:00:00+08:00")));
    expect(一.remark ?? "").not.toContain("预计成交");
    expect(一.logs).toHaveLength(1);
    expect(一.logs[0]).toMatchObject({ toPhase: "商机", toNode: "方案敲定", toResult: null });
    expect([(await 项目("样品单")).node, (await 项目("外贸展会")).node]).toEqual(["签订合同", "痛点挖掘"]);

    const 流失 = await 项目("老客户回访");
    expect([流失.phase, 流失.node, 流失.result]).toEqual(["线索", "潜客培育", "线索流失"]);
    expect(流失.closedAt).toEqual(new Date(Date.parse("2025-03-05T00:00:00+08:00")));
    // 订单阶段的节点 + 状态列说输单：统一标成异常状态、停在原订单节点，不退回商机；类别留空，导完补
    const 丢 = await 项目("去年标书");
    expect([丢.phase, 丢.node, 丢.result, 丢.exceptionCategoryId]).toEqual(["订单", "生产备货", "异常状态", null]);
    expect(丢.closedAt).toEqual(new Date(Date.parse("2025-04-01T00:00:00+08:00")));
    expect(丢.logs[0]).toMatchObject({ toPhase: "订单", toNode: "生产备货", toResult: "异常状态" });
    expect(报告.问题).toContainEqual(expect.objectContaining({ 外部ID: "O5", 级别: "提醒", 说明: expect.stringContaining("异常类别导完") }));
    // 商机阶段的输单照旧是丢单，停在原节点
    const 商机丢 = await 项目("商机里输的");
    expect([商机丢.phase, 商机丢.node, 商机丢.result]).toEqual(["商机", "签订合同", "丢单"]);
    const 交付 = await 项目("交付完的");
    expect([交付.phase, 交付.node, 交付.result]).toEqual(["订单", "尾款结算", "交付结清"]);
  });

  it("跟进挂父项目当前节点；撤回整批删项目和挂件，恢复照原 id 建回", async () => {
    const { 批次Id } = await 导([客户表(), 商机表([["O1", "C1", "服务器采购", "解决方案", "", "12万", "", ""]]), 跟进表()]);
    const p = await 项目("服务器采购");
    expect(p.followUps).toHaveLength(1);
    expect(p.followUps[0].node).toBe("方案敲定");
    const F1 = await prisma.followUp.findFirstOrThrow({ where: { content: "聊了方案" } });
    expect(F1.opportunityId).toBeNull();
    expect(p.followUps[0].followUpId).toBe(F1.id);

    const r = await 撤回一批(批次Id, 我);
    expect(r.完了).toBe(true);
    expect(r.留下数).toBe(0);
    expect(await prisma.project.count()).toBe(0);
    expect(await prisma.projectNodeLog.count()).toBe(0);
    expect(await prisma.followUpProject.count()).toBe(0);
    expect(await prisma.followUp.count()).toBe(0);

    const 回 = await 恢复一批(批次Id, 我);
    expect(回.完了).toBe(true);
    expect(回.留下数).toBe(0);
    const p2 = await 项目("服务器采购");
    expect(p2.id).toBe(p.id);
    expect([p2.node, p2.logs.length]).toEqual(["方案敲定", 1]);
    expect(p2.followUps.map((f) => f.followUpId)).toEqual([F1.id]);

    // 恢复后还能再撤
    expect((await 撤回一批(批次Id, 我)).留下数).toBe(0);
    expect(await prisma.project.count()).toBe(0);
  });

  // T-0668（E-1473 第 9 条）改了旧口径「没对上项目不导」：给客户建 1 个潜客培育项目挂上
  const 三条 = () =>
    表("跟进记录.xlsx", "followup", ["跟进ID", "客户ID", "商机ID", "跟进方式", "跟进内容", "跟进时间"], [
      ["N1", "C1", "", "电话", "旧沟通一", "2019-01-01 10:00"],
      ["N2", "C1", "", "拜访", "旧沟通二", "2019-02-01 10:00"],
      ["N3", "C1", "", "电话", "旧沟通三", "2019-03-01 10:00"],
    ]);
  const 有别的项目 = () => 商机表([["O1", "C1", "服务器采购", "解决方案", "", "", "", ""]]);
  const 培育 = () => prisma.project.findMany({ where: { name: "杭州云帆科技有限公司" }, include: { followUps: true } });

  it("同客户 3 条无项目沟通只建 1 个项目、挂 3 条（名下有非培育项目也建）；试跑和正式数一致；重复跑不多建", async () => {
    const { 批次Id, 报告 } = await 导([客户表(), 有别的项目(), 三条()]);
    expect(报告.预演?.补建).toEqual({ 项目: 1, 沟通: 3 });
    expect((await 只写一批(批次Id, 我)).补建).toEqual({ 项目: 1, 沟通: 3 });
    const ps = await 培育();
    expect(ps).toHaveLength(1);
    expect(ps[0].followUps).toHaveLength(3);
    expect([ps[0].phase, ps[0].node, ps[0].source, ps[0].creatorId]).toEqual(["线索", "潜客培育", null, 补建创建人]);
    expect(Date.now() - ps[0].createdAt.getTime()).toBeLessThan(60_000); // 回收从补建那天起算
    expect(await prisma.project.count({ where: 不算补建 })).toBe(1); // 只有商机那个算新建
    await 导([客户表(), 有别的项目(), 三条()]);
    expect(await prisma.project.count()).toBe(2);
  });

  it("撤回：没动过的补建项目删掉，本批客户也撤得掉；恢复 3 条挂回（客户有别的项目）；还能再撤干净", async () => {
    const { 批次Id } = await 导([客户表(), 有别的项目(), 三条()]);
    const r = await 撤回一批(批次Id, 我);
    expect([r.完了, r.留下数]).toEqual([true, 0]);
    expect(r.培育撤).toBe(1); // 撤回结果里说得出为这批建的培育项目撤了几个
    expect([await prisma.project.count(), await prisma.customer.count()]).toEqual([0, 0]);
    const 回 = await 恢复一批(批次Id, 我);
    expect([回.完了, 回.留下数]).toEqual([true, 0]);
    expect((await 培育())[0].followUps).toHaveLength(3);
    expect((await 撤回一批(批次Id, 我)).留下数).toBe(0);
    expect(await prisma.project.count()).toBe(0);
  });

  it("恢复时客户还有导入以外的项目：沟通照样建回挂上", async () => {
    await 导([客户表()]);
    const c = await prisma.customer.findFirstOrThrow({ where: { name: "杭州云帆科技有限公司" } });
    await prisma.project.create({ data: { name: "手建项目", customerId: c.id, ownerId: c.salesOwnerId, creatorId: 我.id, phase: "商机", node: "方案敲定" } });
    const { 批次Id } = await 导([客户表(), 三条()]);
    await 撤回一批(批次Id, 我);
    expect(await prisma.project.count()).toBe(1);
    expect((await 恢复一批(批次Id, 我)).留下数).toBe(0);
    expect((await 培育())[0].followUps).toHaveLength(3);
  });

  it("补建项目被人动过：撤回时留下并列出来", async () => {
    const { 批次Id } = await 导([客户表(), 有别的项目(), 三条()]);
    await prisma.projectMember.create({ data: { projectId: (await 培育())[0].id, userId: 我.id } });
    const r = await 撤回一批(批次Id, 我);
    expect(await 培育()).toHaveLength(1);
    expect(r.留下.some((x) => x.原因 === 沟通培育留下话)).toBe(true);
  });

  it("补建项目录过低价成交：撤回时项目、低价记录、导入行都留下，结果里写原因", async () => {
    const { 批次Id } = await 导([客户表(), 有别的项目(), 三条()]);
    const p = (await 培育())[0];
    await prisma.entPriceLog.create({ data: { projectId: p.id, kind: "低价", byUserId: 我.id } });
    const r = await 撤回一批(批次Id, 我);
    expect(r.留下.filter((x) => x.原因 === 沟通培育低价留下话).map((x) => x.名称)).toEqual([p.name]);
    expect(await prisma.project.count({ where: { id: p.id } })).toBe(1);
    expect(await prisma.entPriceLog.count({ where: { projectId: p.id } })).toBe(1);
    expect(await prisma.entImportRow.findMany({ where: { batchId: 批次Id, targetId: p.id, kind: "create" }, select: { undo: true } })).toEqual([{ undo: "留下" }]);
  });

  const 沟通表 = (内容: string, 商机 = "") =>
    表("跟进记录.xlsx", "followup", ["跟进ID", "客户ID", "商机ID", "跟进方式", "跟进内容", "跟进时间"], [["N1", "C1", 商机, "电话", 内容, "2019-01-01 10:00"]]);
  const 这条 = (content: string) => prisma.followUp.findFirstOrThrow({ where: { content }, include: { projectNode: true } });

  it("补建项目上的沟通改了内容再导：仍挂着；原系统后来给了项目才跟着改", async () => {
    await 导([客户表(), 有别的项目(), 沟通表("旧内容")]);
    const 挂在 = (await 这条("旧内容")).projectNode!.projectId;
    await 导([客户表(), 有别的项目(), 沟通表("改过的内容")]);
    expect((await 这条("改过的内容")).projectNode?.projectId).toBe(挂在);
    await 导([客户表(), 有别的项目(), 沟通表("改过的内容", "O1")]);
    expect((await 这条("改过的内容")).projectNode?.projectId).toBe((await 项目("服务器采购")).id);
  });

  it("人把沟通改挂到别的项目后再导：不摘、不记冲突", async () => {
    await 导([客户表(), 有别的项目(), 沟通表("旧内容")]);
    const f = await 这条("旧内容");
    const 别的 = (await 项目("服务器采购")).id;
    await prisma.followUpProject.update({ where: { followUpId: f.id }, data: { projectId: 别的 } });
    await 导([客户表(), 有别的项目(), 沟通表("改过的内容")]);
    expect((await 这条("改过的内容")).projectNode?.projectId).toBe(别的);
    expect(await prisma.entConflict.count()).toBe(0);
  });

  it("内容两边都改了、采用原系统：内容照改，仍挂在原来的项目上", async () => {
    await 导([客户表(), 沟通表("旧内容")]);
    const f = await 这条("旧内容");
    await prisma.followUp.update({ where: { id: f.id }, data: { content: "我们改的" } });
    await 导([客户表(), 沟通表("原系统改的")]);
    const c = await prisma.entConflict.findFirstOrThrow({ where: { status: "待定" } });
    await 定冲突([c.id], "采用原系统", 我);
    expect((await 这条("原系统改的")).projectNode?.projectId).toBe(f.projectNode!.projectId);
  });

  const 客户名下项目 = async (data: { ownerId?: string; source?: string }) => {
    await 导([客户表()]);
    const c = await prisma.customer.findFirstOrThrow({ where: { name: "杭州云帆科技有限公司" } });
    return prisma.project.create({ data: { name: "原有培育", customerId: c.id, ownerId: c.salesOwnerId, creatorId: 我.id, phase: "线索", node: "潜客培育", ...data } });
  };

  it("客户负责人自己名下在推的培育项目：直接挂上，不另建", async () => {
    const p = await 客户名下项目({});
    const { 批次Id, 报告 } = await 导([客户表(), 沟通表("旧内容")]);
    expect((await 这条("旧内容")).projectNode?.projectId).toBe(p.id);
    expect(报告.预演?.补建).toEqual({ 项目: 0, 沟通: 1 });
    expect((await 只写一批(批次Id, 我)).补建).toEqual({ 项目: 0, 沟通: 1 });
  });

  it.each([
    ["归别人的培育项目", { ownerId: 我.id }],
    ["仅记录用的项目", { source: 仅记录用来源 }],
  ])("%s不挂、另建；试跑数和正式数一致", async (_, data) => {
    const p = await 客户名下项目(data);
    const { 批次Id, 报告 } = await 导([客户表(), 沟通表("旧内容")]);
    expect((await 这条("旧内容")).projectNode?.projectId).not.toBe(p.id);
    expect(await prisma.project.count()).toBe(2);
    expect(报告.预演?.补建).toEqual({ 项目: 1, 沟通: 1 });
    expect((await 只写一批(批次Id, 我)).补建).toEqual({ 项目: 1, 沟通: 1 });
  });

  it("补建客户多时整批撤回分段撤：每次调用最多收一段，接着点能撤完", async () => {
    const { 批次Id } = await 导([客户表()]);
    const 主 = (await prisma.customer.findFirstOrThrow()).salesOwnerId;
    const 号 = Array.from({ length: 60 }, (_, i) => i);
    await prisma.customer.createMany({ data: 号.map((i) => ({ id: `c${i}`, name: `虚构客户${i}`, phone: "", salesOwnerId: 主 })) });
    await prisma.project.createMany({ data: 号.map((i) => ({ id: `p${i}`, name: `虚构客户${i}`, customerId: `c${i}`, ownerId: 主, creatorId: "system", phase: "线索", node: "潜客培育" })) });
    await prisma.projectNodeLog.createMany({ data: 号.map((i) => ({ projectId: `p${i}`, userId: 我.id, toPhase: "线索", toNode: "潜客培育" })) });
    await prisma.entImportRow.createMany({ data: 号.map((i) => ({ batchId: 批次Id, entity: "nurture", kind: "create", externalId: `c${i}`, targetId: `p${i}`, written: JSON.stringify({ 沟通: 1, 负责人: 主 }) })) });
    const 剩 = [60];
    let 完了 = false;
    for (let 次 = 0; 次 < 30 && !完了; 次++) {
      完了 = (await 撤回一批(批次Id, 我, { 段长毫秒: 0 })).完了;
      剩.push(await prisma.project.count());
    }
    expect([完了, 剩.at(-1)]).toEqual([true, 0]);
    expect(Math.max(...剩.slice(1).map((n, i) => 剩[i] - n))).toBeLessThanOrEqual(25);
  });

  it("导入后项目被人接着用了（拉了成员）：项目留下，原因记下来；挂在上面的那条跟进照撤", async () => {
    const { 批次Id } = await 导([客户表(), 商机表([["O1", "C1", "服务器采购", "解决方案", "", "", "", ""]]), 跟进表()]);
    const p = await 项目("服务器采购");
    await prisma.projectMember.create({ data: { projectId: p.id, userId: 我.id } });
    const r = await 撤回一批(批次Id, 我);
    expect(await prisma.project.count()).toBe(1);
    expect(r.留下.some((x) => x.原因.includes("成员"))).toBe(true);
    expect(await prisma.followUp.count()).toBe(0);
  });
});

it("开关关：照旧建商机，阶段对照叫「商机阶段」", async () => {
  mocks.开 = false;
  const { 报告 } = await 导([客户表(), 商机表([["O1", "C1", "服务器采购", "需求确认", "", "12万", "", ""]])]);
  expect(报告.映射.项目).toBe(false);
  expect(报告.映射.值.find((v) => v.名 === "阶段")?.叫法).toBe("商机阶段");
  expect(await prisma.project.count()).toBe(0);
  expect(await prisma.opportunity.count()).toBe(1);
});

// ── T-0668 返修 2：沟通换客户 / 项目被撤掉之后，挂的项目仍属于沟通自己的客户 ──
const 沟通表 = (行们: [string, string, string][]) =>
  表("跟进记录.xlsx", "followup", ["跟进ID", "客户ID", "商机ID", "跟进方式", "跟进内容", "跟进时间"], 行们.map(([id, c, o]) => [id, c, o, "电话", `虚构沟通${id}`, "2019-01-01 10:00"]));
const 两商机 = () => 商机表([["O1", "C1", "服务器采购", "解决方案", "", "", "", ""], ["O2", "C2", "备件采购", "解决方案", "", "", "", ""]]);
const 导一条 = (c: string, o = "") => 导([沟通表([["N1", c, o]])]);
const 客户号 = async (name: string) => (await prisma.customer.findFirstOrThrow({ where: { name } })).id;
/** 每条沟通：在哪位客户、挂的项目（在回收站的按没挂算）是不是同一位客户的 */
async function 挂着() {
  const fs = await prisma.followUp.findMany({ orderBy: { content: "asc" }, include: { projectNode: true } });
  const ps = new Map((await prisma.project.findMany({ select: { id: true, name: true, customerId: true } })).map((p) => [p.id, p]));
  return fs.map((f) => {
    const p = f.projectNode ? ps.get(f.projectNode.projectId) : undefined;
    return { 沟通: f.content, 客户: f.customerId, 项目: p?.name ?? null, 项目Id: p?.id ?? null, 挂对: p?.customerId === f.customerId };
  });
}
const 一条 = async () => (await 挂着())[0];

describe("换客户再导，项目跟着沟通的客户走", () => {
  beforeEach(async () => {
    await 导([客户表(), 两商机()]);
  });

  it.each([["一直没给项目", ""], ["原来给过项目、后来清空", "O1"]])("%s：改挂新客户的培育项目；撤回回到原客户原项目，恢复再过去", async (_名, o) => {
    await 导一条("C1", o);
    const 原 = await 一条();
    const b = await 导一条("C2");
    const 后 = await 一条();
    expect(后).toMatchObject({ 客户: await 客户号("宁波海川贸易"), 挂对: true });
    await 撤回一批(b.批次Id, 我);
    expect(await 一条()).toEqual(原);
    await 恢复一批(b.批次Id, 我);
    expect(await 一条()).toMatchObject({ 客户: 后.客户, 挂对: true });
  });

  it("换走再换回、这次又给了原来那个项目：挂回给的项目，不记冲突", async () => {
    await 导一条("C1", "O1");
    await 导一条("C2");
    await 导一条("C1", "O1");
    expect(await 一条()).toMatchObject({ 项目: "服务器采购", 挂对: true });
    expect(await prisma.entConflict.count()).toBe(0);
  });

  it.each([["客户没给项目", ""], ["原系统连项目一起换了", "O2"]])("客户记了冲突（%s），采用原系统：项目跟着过去，撤回还原", async (_名, o) => {
    await 导一条("C1", "O1");
    const C3 = await prisma.customer.create({ data: { name: "虚构第三家", phone: "", salesOwnerId: (await prisma.user.findUniqueOrThrow({ where: { email: "zw@x" } })).id } });
    const P3 = await prisma.project.findFirstOrThrow({ where: { name: "服务器采购" } });
    const 手改 = await prisma.project.create({ data: { name: "虚构第三家项目", customerId: C3.id, ownerId: P3.ownerId, creatorId: P3.creatorId, phase: P3.phase, node: P3.node } });
    const f = await prisma.followUp.findFirstOrThrow();
    await prisma.followUp.update({ where: { id: f.id }, data: { customerId: C3.id } });
    await prisma.followUpProject.update({ where: { followUpId: f.id }, data: { projectId: 手改.id } });
    await 导一条("C2", o);
    expect(await 一条()).toMatchObject({ 客户: C3.id, 项目Id: 手改.id });
    const 冲突 = await prisma.entConflict.findFirstOrThrow({ where: { status: "待定" } });
    const r = await 定冲突([冲突.id], "采用原系统", 我);
    expect(await 一条()).toMatchObject({ 客户: await 客户号("宁波海川贸易"), 挂对: true });
    await 撤回一批(r.批次Id!, 我);
    expect(await 一条()).toMatchObject({ 客户: C3.id, 项目Id: 手改.id });
  });
});

describe("要写回的项目已经不在：改挂这位客户的培育项目", () => {
  async function 两批() {
    await 导([客户表(), 两商机()]);
    const a = await 导一条("C1");
    const b = await 导一条("C1", "O1");
    return { a: a.批次Id, b: b.批次Id };
  }

  it.each([["ab", "ab"], ["ab", "ba"], ["ba", "ab"], ["ba", "ba"]])("撤回顺序 %s、恢复顺序 %s：沟通不少、都挂着自己客户的项目", async (撤序, 复序) => {
    const 批 = await 两批();
    let 改挂 = 0;
    for (const k of 撤序) {
      改挂 += (await 撤回一批(批[k as "a" | "b"], 我)).改挂 ?? 0;
      for (const x of await 挂着()) expect(x.挂对).toBe(true);
    }
    // 只有先撤前一批时，后一批要写回的那个补建项目才已经删了
    expect(改挂).toBe(撤序 === "ab" ? 1 : 0);
    for (const k of 复序) {
      await 恢复一批(批[k as "a" | "b"], 我);
      const 现 = await 挂着();
      expect(现.every((x) => x.挂对)).toBe(true);
    }
    expect(await prisma.followUp.count()).toBe(1);
  });

  it("要写回的项目在回收站：同样改挂，结果里记件数", async () => {
    const 批 = await 两批();
    const 原项目 = (await prisma.followUp.findFirstOrThrow({ include: { projectNode: true } })).projectNode!.projectId;
    await 撤回一批(批.b, 我);
    const 培育 = (await 一条()).项目Id!;
    expect(培育).not.toBe(原项目);
    await 恢复一批(批.b, 我);
    await prisma.project.update({ where: { id: 培育 }, data: { deletedAt: new Date() } });
    const r = await 撤回一批(批.b, 我);
    expect(r.改挂).toBe(1);
    expect(await 一条()).toMatchObject({ 挂对: true });
  });
});

// ── T-0668 返修 3 ──
/** 造一个 T-0767 上线前的批次：同一批改了商机和它下面沟通的客户（项目上挂着的跟着过去）。版本 只为让两格内容每次都变 */
async function 老批次(沟通号: string, 版本: number) {
  const 沟 = await prisma.followUp.findFirstOrThrow({ where: { content: { startsWith: `虚构沟通${沟通号}` } }, include: { projectNode: true } });
  const 项 = await prisma.project.findUniqueOrThrow({ where: { id: 沟.projectNode!.projectId } });
  const 商机号 = 项.name.startsWith("服务器采购") ? "O1" : "O2";
  const 号 = async (entity: "customer" | "opportunity", externalId: string) => (await prisma.entExternalRef.findFirstOrThrow({ where: { entity, externalId } })).targetId;
  const 原客户 = 项.customerId;
  const C号 = 原客户 === (await 号("customer", "C1")) ? "C1" : "C2";
  const 新客户 = await 号("customer", C号 === "C1" ? "C2" : "C1");
  const 名 = 商机号 === "O1" ? "服务器采购" : "备件采购";
  const { 批次Id } = await 导([
    商机表([[商机号, C号, `${名}${版本}`, "解决方案", "", "", "", ""]]),
    表("跟进记录.xlsx", "followup", ["跟进ID", "客户ID", "商机ID", "跟进方式", "跟进内容", "跟进时间"], [[沟通号, C号, 商机号, "电话", `虚构沟通${沟通号}-${版本}`, "2019-01-01 10:00"]]),
  ]);
  const 行们 = await prisma.entImportRow.findMany({ where: { batchId: 批次Id, entity: { in: ["opportunity", "followup"] } } });
  expect(行们.map((r) => [r.entity, r.kind]).sort()).toEqual([["followup", "update"], ["opportunity", "update"]]);
  for (const r of 行们) {
    await prisma.entImportRow.update({ where: { id: r.id }, data: { before: JSON.stringify({ ...JSON.parse(r.before!), customerId: 原客户 }), written: JSON.stringify({ ...JSON.parse(r.written!), customerId: 新客户 }) } });
  }
  await prisma.project.update({ where: { id: 项.id }, data: { customerId: 新客户 } });
  await prisma.followUp.updateMany({ where: { projectNode: { projectId: 项.id } }, data: { customerId: 新客户 } });
  return { 批次Id, 项目Id: 项.id, 原客户, 新客户 };
}
const 进公海 = (customerId: string) => prisma.customerPool.create({ data: { customerId, userId: 我.id } });
const 不带出错 = (r: { 留下: { 原因: string }[] }) => expect(r.留下.filter((x) => x.原因.startsWith("出错"))).toEqual([]);

describe("老批次同时改过商机客户和沟通客户", () => {
  beforeEach(async () => {
    await 导([客户表(), 两商机()]);
    await 导一条("C1", "O1");
  });

  it("撤回：沟通仍挂原项目；恢复再一起过去", async () => {
    const 老 = await 老批次("N1", 1);
    expect((await 撤回一批(老.批次Id, 我)).留下数).toBe(0);
    expect(await 一条()).toMatchObject({ 客户: 老.原客户, 项目Id: 老.项目Id, 挂对: true });
    expect((await 恢复一批(老.批次Id, 我)).留下数).toBe(0);
    expect(await 一条()).toMatchObject({ 客户: 老.新客户, 项目Id: 老.项目Id, 挂对: true });
  });

  it("撤回时项目已删：改挂原客户的培育项目", async () => {
    const 老 = await 老批次("N1", 1);
    await prisma.project.update({ where: { id: 老.项目Id }, data: { deletedAt: new Date() } });
    await 撤回一批(老.批次Id, 我);
    const 现 = await 一条();
    expect(现).toMatchObject({ 客户: 老.原客户, 挂对: true });
    expect(现.项目Id).not.toBe(老.项目Id);
  });

  it("项目那一行撤不动（导入之后又改过）：项目不回去，沟通改挂原客户的项目", async () => {
    const 老 = await 老批次("N1", 1);
    await prisma.project.update({ where: { id: 老.项目Id }, data: { name: "人改过的名字" } });
    expect((await 撤回一批(老.批次Id, 我)).留下数).toBe(1);
    expect(await 一条()).toMatchObject({ 客户: 老.原客户, 挂对: true });
  });
});

describe("沟通要换过去的客户在公海", () => {
  beforeEach(async () => {
    await 导([客户表(), 两商机()]);
  });

  it("撤回、恢复：那一条留下，原因不带「出错」", async () => {
    await 导一条("C1");
    const b = await 导一条("C2");
    const 原客户 = await 客户号("杭州云帆科技有限公司");
    await 进公海(原客户);
    await prisma.project.updateMany({ where: { customerId: 原客户 }, data: { deletedAt: new Date() } });
    const r = await 撤回一批(b.批次Id, 我);
    // 沟通那一条留下；它还挂在新客户的培育项目上，那个补建项目跟着留下
    expect(r.留下.map((x) => x.原因).sort()).toEqual(["这位客户不在了或在客户公海里，沟通没有项目可挂", 沟通培育留下话].sort());
    expect(await 一条()).toMatchObject({ 客户: await 客户号("宁波海川贸易"), 挂对: true });
  });

  it("采用原系统：那一笔记进「没定」、仍待定，不整笔抛错", async () => {
    await 导一条("C1", "O1");
    const 张伟 = await prisma.user.findUniqueOrThrow({ where: { email: "zw@x" } });
    const C3 = await prisma.customer.create({ data: { name: "虚构第三家", phone: "", salesOwnerId: 张伟.id } });
    const P = await prisma.project.findFirstOrThrow({ where: { name: "服务器采购" } });
    const 手改 = await prisma.project.create({ data: { name: "虚构第三家项目", customerId: C3.id, ownerId: P.ownerId, creatorId: P.creatorId, phase: P.phase, node: P.node } });
    const f = await prisma.followUp.findFirstOrThrow();
    await prisma.followUp.update({ where: { id: f.id }, data: { customerId: C3.id } });
    await prisma.followUpProject.update({ where: { followUpId: f.id }, data: { projectId: 手改.id } });
    await 导一条("C2");
    const 冲突 = await prisma.entConflict.findFirstOrThrow({ where: { status: "待定" } });
    await 进公海(await 客户号("宁波海川贸易"));
    const r = await 定冲突([冲突.id], "采用原系统", 我);
    expect(r).toMatchObject({ 定了: 0, 批次Id: null });
    expect(r.没定).toHaveLength(1);
    expect(await prisma.entConflict.findUniqueOrThrow({ where: { id: 冲突.id } })).toMatchObject({ status: "待定", resolveBatchId: null });
    expect(await 一条()).toMatchObject({ 客户: C3.id, 项目Id: 手改.id });
  });
});

describe("随机：导入 / 换客户 / 给清项目 / 撤 / 恢复 / 老批次 / 进出公海任意排列，沟通挂的项目都是自己客户的", () => {
  it.each([1, 7, 42, 2024])("种子 %i", async (种子) => {
    let s = 种子;
    const 抽 = (n: number) => { s = (s * 48271) % 2147483647; return s % n; };
    await 导([客户表(), 两商机()]);
    const 批们: { id: string; 撤了: boolean }[] = [];
    const 序列: string[] = [];
    for (let 步 = 0; 步 < 30; 步++) {
      const 可撤 = 批们.filter((b) => !b.撤了);
      const 可复 = 批们.filter((b) => b.撤了);
      const 做 = 抽(7);
      // 老批次只挑挂在两个导入项目上、那两条对照齐全的沟通
      const 可老 = 做 === 5 ? (await 挂着()).filter((x) => /^(服务器采购|备件采购)/.test(x.项目 ?? "")) : [];
      if (做 === 5 && 可老.length) {
        const 号 = 可老[抽(可老.length)].沟通.slice(4, 6);
        批们.push({ id: (await 老批次(号, 步)).批次Id, 撤了: false });
        序列.push(`老${批们.length - 1}:${号}`);
      } else if (做 === 6) {
        const 名 = 抽(2) ? "杭州云帆科技有限公司" : "宁波海川贸易";
        const id = await 客户号(名);
        const 在 = await prisma.customerPool.findUnique({ where: { customerId: id } });
        if (在) await prisma.customerPool.delete({ where: { customerId: id } });
        else await 进公海(id);
        序列.push(`${在 ? "出" : "进"}公海${名.slice(0, 2)}`);
      } else if (做 === 3 && 可撤.length) {
        const b = 可撤[抽(可撤.length)];
        不带出错(await 撤回一批(b.id, 我));
        b.撤了 = true;
        序列.push(`撤${批们.indexOf(b)}`);
      } else if (做 === 4 && 可复.length) {
        const b = 可复[抽(可复.length)];
        不带出错(await 恢复一批(b.id, 我));
        b.撤了 = false;
        序列.push(`复${批们.indexOf(b)}`);
      } else {
        const 行: [string, string, string][] = ["N1", "N2"].filter(() => 抽(3) > 0).map((id) => {
          const c = 抽(2) + 1;
          return [id, `C${c}`, 抽(2) ? `O${c}` : ""];
        });
        if (!行.length) continue;
        批们.push({ id: (await 导([沟通表(行)])).批次Id, 撤了: false });
        序列.push(`导${批们.length - 1}:${行.map((x) => x.join("/")).join(",")}`);
      }
      const 错 = (await 挂着()).filter((x) => !x.挂对);
      expect(错, `种子 ${种子}：${序列.join(" → ")}`).toEqual([]);
    }
  }, 60_000);
});

describe("试跑写「写不进」要列出是哪几行、为什么", () => {
  // 对不上项目的沟通现在会补建培育项目（T-0668），真写不进的是客户在公海里
  it("没带项目文件、客户在公海：跟进没有项目可挂，提醒里写明行号和原因", async () => {
    await 导([客户表()]);
    await 进公海(await 客户号("杭州云帆科技有限公司"));
    const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: [跟进表()], 建议器: null });
    const 张伟 = await prisma.user.findUniqueOrThrow({ where: { email: "zw@x" } });
    const { 报告 } = await 重新试跑(批次Id, { 默认负责人Id: 张伟.id }, 我.id);
    expect(报告.预演?.合计.失败).toBe(2);
    expect(报告.提醒).toContain(`写不进 2 条（跟进记录.xlsx 第 2 行、跟进记录.xlsx 第 3 行）：${沟通客户在公海话}`);
  });
});
