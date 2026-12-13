/**
 * 企业版只用项目时，导入的线索行要在「新线索」页（= 项目的线索阶段）看得见（10-28）。
 *
 *   线索行照旧建 Lead 行作锚点，另外建一个线索阶段的项目（来源线索 id 记在项目上）：
 *   有唯一同号客户就挂上去，没有就新建客户 + 主要联系人；已转化 / 已放弃的不建项目
 *   整批撤回：线索、多建的客户 / 联系人 / 项目一起退掉
 *   开关关：照旧只建 Lead
 *   唯一同号客户在客户公海里：有负责人的这条不导，记成没写进去并写原因（P-公海-08，同单条转项目）；
 *   没负责人的照挂（项目也进项目公海，不会出现「项目有人、客户在公海」）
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
import { 试跑 } from "@/lib/enterprise-import/report";
import { 写一批 as 只写一批, 定这批业务线 } from "@/lib/enterprise-import/apply";
import { 撤回一批 } from "@/lib/enterprise-import/revert";
import type { 读出的表 } from "@/lib/enterprise-import/excel";

// 11-02 起企业版正式导入前必选业务线：老用例一律先定外贸
const 写一批: typeof 只写一批 = async (id, ...r) => {
  await 定这批业务线(id, "外贸");
  return 只写一批(id, ...r);
};

const 我 = { id: "tester-id", name: "测试员" };

function 线索表(行: string[][]): 读出的表 {
  return { 名: "线索.xlsx", 实体: "lead", 表头: ["线索ID", "线索名称", "联系人", "电话", "负责人", "线索状态"], 行, 行号: 行.map((_, i) => i + 2), 提醒: [] };
}
async function 导(表们: 读出的表[]) {
  const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: 表们, 建议器: null });
  const r = await 写一批(批次Id, 我);
  expect(r.完了).toBe(true);
  return 批次Id;
}
let 李娜 = "";

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  mocks.开 = true;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await prisma.user.create({ data: { id: 我.id, email: "t@x", name: 我.name, title: "管理员", role: "ADMIN", password: "x" } });
  李娜 = (await prisma.user.create({ data: { email: "ln@x", name: "李娜", title: "销售", role: "SALES", password: "x" } })).id;
  // 企业版没业务角色的人当不了负责人（11-03 完成度 C3-1）
  await prisma.entMember.create({ data: { userId: 李娜, bizRole: "sales" } });
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await prisma.$disconnect();
});

describe("企业版只用项目：导入线索建线索阶段的项目", () => {
  it("新号：建客户 + 主要联系人 + 线索阶段项目，没有跟进、没有下一步时间", async () => {
    await 导([线索表([["L1", "温州小厂", "陈总", "13600000001", "李娜", "待跟进"]])]);
    const 线索 = await prisma.lead.findFirstOrThrow({ where: { name: "温州小厂" } });
    const 项目 = await prisma.project.findFirstOrThrow({ include: { followUps: true, logs: true } });
    expect(项目).toMatchObject({ name: "温州小厂", phase: "线索", sourceLeadId: 线索.id, ownerId: 李娜, nextStepAt: null });
    expect(项目.followUps).toHaveLength(0);
    expect(项目.logs).toHaveLength(1);
    const 客户 = await prisma.customer.findUniqueOrThrow({ where: { id: 项目.customerId } });
    // 企业版客户没有电话（E-260）：号在主要联系人上
    expect(客户).toMatchObject({ name: "温州小厂", phone: "", salesOwnerId: 李娜 });
    const 联系人 = await prisma.contact.findFirstOrThrow({ where: { customerId: 客户.id } });
    expect(联系人).toMatchObject({ name: "陈总", phone: "13600000001", isPrimary: true });
    expect(项目.contactId).toBe(联系人.id);
    expect(await prisma.followUp.count()).toBe(0);
  });

  it("线索没写联系人：号落一位主要联系人，姓名按线索名拆（E-260 客户没有电话），项目挂上他", async () => {
    await 导([线索表([["L1", "陈经理｜外贸", "", "13600000001", "李娜", "待跟进"]])]);
    const 项目 = await prisma.project.findFirstOrThrow();
    const 客户 = await prisma.customer.findUniqueOrThrow({ where: { id: 项目.customerId } });
    expect(客户.phone).toBe("");
    const 联系人 = await prisma.contact.findFirstOrThrow({ where: { customerId: 客户.id } });
    expect(联系人).toMatchObject({ name: "陈经理", phone: "13600000001", isPrimary: true });
    expect(项目.contactId).toBe(联系人.id);
    expect(await prisma.contactMethod.findMany({ where: { customerId: 客户.id }, select: { contactId: true, value: true } })).toEqual([{ contactId: 联系人.id, value: "13600000001" }]);
  });

  it("有唯一同号客户：挂到已有客户上，不新建客户 / 联系人", async () => {
    // 企业版客户没有电话（E-260）：认同号按联系人号码
    const 老 = await prisma.customer.create({ data: { name: "已有客户", phone: "", salesOwnerId: 我.id } });
    await prisma.contact.create({ data: { name: "老联系人", phone: "13600000001", isPrimary: true, customerId: 老.id } });
    await 导([线索表([["L1", "温州小厂", "陈总", "13600000001", "李娜", ""]])]);
    expect(await prisma.customer.count()).toBe(1);
    expect(await prisma.contact.count()).toBe(1);
    expect((await prisma.project.findFirstOrThrow()).customerId).toBe(老.id);
  });

  it("拆分项目创建人（E-1107 第 18 题）：连上的同号客户有创建人，项目创建人取客户的创建人，不取负责人；客户没记创建人照旧取负责人", async () => {
    const 建档人 = (await prisma.user.create({ data: { email: "jd@x", name: "建档人", title: "销售", role: "SALES", password: "x" } })).id;
    const 老 = await prisma.customer.create({ data: { name: "已有客户", phone: "", salesOwnerId: 我.id } });
    await prisma.contact.create({ data: { name: "老联系人", phone: "13600000001", isPrimary: true, customerId: 老.id } });
    await prisma.customerCreator.create({ data: { customerId: 老.id, userId: 建档人 } });
    const 无 = await prisma.customer.create({ data: { name: "没记创建人", phone: "", salesOwnerId: 我.id } });
    await prisma.contact.create({ data: { name: "老联系人二", phone: "13600000002", isPrimary: true, customerId: 无.id } });
    await 导([线索表([["L1", "温州小厂", "陈总", "13600000001", "李娜", ""], ["L2", "宁波小厂", "王总", "13600000002", "李娜", ""]])]);
    expect((await prisma.project.findFirstOrThrow({ where: { customerId: 老.id } })).creatorId).toBe(建档人);
    expect((await prisma.project.findFirstOrThrow({ where: { customerId: 无.id } })).creatorId).toBe(李娜);
    // 节点日志首行记录人不跟创建人走：仍是负责人（李娜）
    const 老项目 = await prisma.project.findFirstOrThrow({ where: { customerId: 老.id } });
    const 日志 = await prisma.projectNodeLog.findMany({ where: { projectId: 老项目.id } });
    expect(日志).toHaveLength(1);
    expect(日志[0].userId).toBe(李娜);
    expect(日志[0].userId).not.toBe(建档人);
  });

  it("E-1194：连上的同号客户创建人是历史创建人账号（停用、former-…@placeholder.local）：项目创建人不记它，照旧记负责人；在职创建人不受影响", async () => {
    const 前 = (await prisma.user.create({ data: { id: "former" + "b".repeat(22), email: "former-0123456789ab@placeholder.local", name: "原创建人", title: "离职人员", role: "SALES", password: "!former", active: false } })).id;
    const 老 = await prisma.customer.create({ data: { name: "挂着历史创建人", phone: "", salesOwnerId: 我.id } });
    await prisma.contact.create({ data: { name: "老联系人", phone: "13600000001", isPrimary: true, customerId: 老.id } });
    await prisma.customerCreator.create({ data: { customerId: 老.id, userId: 前 } });
    await 导([线索表([["L1", "温州小厂", "陈总", "13600000001", "李娜", ""]])]);
    const 项目 = await prisma.project.findFirstOrThrow({ where: { customerId: 老.id } });
    expect(项目.creatorId).toBe(李娜);
    expect(项目.creatorId).not.toBe(前);
    // 客户那边的创建人不动
    expect((await prisma.customerCreator.findUniqueOrThrow({ where: { customerId: 老.id } })).userId).toBe(前);
  });

  it("同一批的客户行刚建、号还记着待补（E-260 审查单 A-1）：后面同号的线索挂到它上面，不另建客户 / 联系人", async () => {
    const 客户表: 读出的表 = { 名: "客户.xlsx", 实体: "customer", 表头: ["记录ID", "客户名称", "手机号码", "客户负责人"], 行: [["C1", "虚构远帆科技", "13600000009", "李娜"]], 行号: [2], 提醒: [] };
    await 导([客户表, 线索表([["L1", "虚构远帆线索", "", "136 0000 0009", "李娜", ""]])]);
    const 客户们 = await prisma.customer.findMany();
    expect(客户们.map((c) => c.name)).toEqual(["虚构远帆科技"]);
    expect((await prisma.project.findFirstOrThrow()).customerId).toBe(客户们[0].id);
    // 收尾落号：客户行的号落到一位主联系人，线索没另建联系人
    expect(await prisma.contact.findMany({ select: { phone: true, customerId: true } })).toEqual([{ phone: "13600000009", customerId: 客户们[0].id }]);
  });

  it("同号客户在客户公海里：有负责人的这条不导、记原因，别的照写；没负责人的照挂进公海", async () => {
    const 公海客户 = await prisma.customer.create({ data: { name: "公海里的客户", phone: "", salesOwnerId: 我.id } });
    await prisma.contact.create({ data: { name: "公海联系人", phone: "13600000001", isPrimary: true, customerId: 公海客户.id } });
    await prisma.customerPool.create({ data: { customerId: 公海客户.id, userId: 我.id } });
    const { 批次Id } = await 试跑({
      来源: "excel",
      用户Id: 我.id,
      表: [
        线索表([
          ["L1", "撞公海的", "陈总", "13600000001", "李娜", ""],
          ["L2", "正常的", "王总", "13600000002", "李娜", ""],
          ["L3", "无主撞公海的", "赵总", "13600000001", "", ""],
        ]),
      ],
      建议器: null,
    });
    const r = await 写一批(批次Id, 我);
    expect(r).toMatchObject({ 完了: true, 失败: 1 });
    const note = JSON.parse((await prisma.entImportBatch.findUniqueOrThrow({ where: { id: 批次Id } })).note!);
    expect(note).toEqual([expect.objectContaining({ 实体: "lead", 外部ID: "L1", 原因: "同号客户「公海里的客户」在公海里，先领取再导这条线索" })]);
    // 撞公海的那条整条没写：没有 Lead 行、没有项目
    expect((await prisma.lead.findMany()).map((l) => l.name).sort()).toEqual(["无主撞公海的", "正常的"].sort());
    const 项目们 = await prisma.project.findMany();
    expect(项目们.map((p) => p.name).sort()).toEqual(["无主撞公海的", "正常的"].sort());
    const 无主 = 项目们.find((p) => p.name === "无主撞公海的")!;
    expect(无主.customerId).toBe(公海客户.id);
    expect(无主.pooledAt).not.toBeNull();
    expect(项目们.find((p) => p.name === "正常的")!.ownerId).toBe(李娜);
  });

  it("业务线：线索建的客户、项目落这批选的线；挂到已有客户的不改客户的线", async () => {
    const 老 = await prisma.customer.create({ data: { name: "已有客户", phone: "13600000002", salesOwnerId: 我.id, bizLine: "内贸" } });
    const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: [线索表([["L1", "温州小厂", "陈总", "13600000001", "李娜", ""], ["L2", "同号的", "王总", "13600000002", "李娜", ""]])], 建议器: null });
    await expect(只写一批(批次Id, 我)).rejects.toThrow("先选这批的业务线");
    await 定这批业务线(批次Id, "暂不分配");
    expect((await 只写一批(批次Id, 我)).完了).toBe(true);
    const 新 = await prisma.project.findFirstOrThrow({ where: { name: "温州小厂" }, include: { customer: true } });
    expect([新.bizLine, 新.customer.bizLine]).toEqual(["暂不分配", "暂不分配"]);
    expect((await prisma.project.findFirstOrThrow({ where: { name: "同号的" } })).bizLine).toBe("暂不分配");
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 老.id } })).bizLine).toBe("内贸");
  });

  it("已转化 / 已放弃的线索不建项目", async () => {
    await 导([
      线索表([
        ["L1", "转化过的", "陈总", "13600000001", "李娜", "已转化"],
        ["L2", "放弃了的", "王总", "13600000002", "李娜", "已放弃"],
        ["L3", "还在跟的", "赵总", "13600000003", "李娜", "跟进中"],
      ]),
    ]);
    expect(await prisma.lead.count()).toBe(3);
    expect((await prisma.project.findMany()).map((p) => p.name)).toEqual(["还在跟的"]);
  });

  it("整批撤回：线索、客户、联系人、项目都退干净", async () => {
    const 批 = await 导([线索表([["L1", "温州小厂", "陈总", "13600000001", "李娜", ""]])]);
    expect(await prisma.project.count()).toBe(1);
    const 撤 = await 撤回一批(批, 我);
    expect(撤).toMatchObject({ 状态: "reverted", 留下数: 0 });
    expect(await prisma.lead.count()).toBe(0);
    expect(await prisma.customer.count()).toBe(0);
    expect(await prisma.contact.count()).toBe(0);
    expect(await prisma.project.count()).toBe(0);
  });

  it("开关关：照旧只建 Lead，不建项目 / 客户", async () => {
    mocks.开 = false;
    await 导([线索表([["L1", "温州小厂", "陈总", "13600000001", "李娜", ""]])]);
    expect(await prisma.lead.count()).toBe(1);
    expect(await prisma.project.count()).toBe(0);
    expect(await prisma.customer.count()).toBe(0);
  });

  it("不是企业版：照旧只建 Lead", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    await 导([线索表([["L1", "温州小厂", "陈总", "13600000001", "李娜", ""]])]);
    expect(await prisma.lead.count()).toBe(1);
    expect(await prisma.project.count()).toBe(0);
  });
});
