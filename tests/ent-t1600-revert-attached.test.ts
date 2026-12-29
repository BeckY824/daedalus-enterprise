/**
 * T-1600 乙：撤回归档导入，客户、联系人、项目、沟通、线索上后来有人在别的表补过东西（抬头、关联、背调、附件……）的留下、写原因；
 * 没人动过、只有系统自动记过的照旧撤净。公司名、人名、号码都是虚构的
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 试跑, 重新试跑 } from "@/lib/enterprise-import/report";
import { 写一批, 定这批业务线 } from "@/lib/enterprise-import/apply";
import { 撤回一批, 恢复一批 } from "@/lib/enterprise-import/revert";
import { 别处补过 } from "@/lib/enterprise-import/revert-attached";
import type { 读出的表 } from "@/lib/enterprise-import/excel";
import type { 实体 } from "@/lib/enterprise-import/types";

const 表 = (名: string, 实体: 实体, 表头: string[], 行: string[][]): 读出的表 => ({ 名, 实体, 表头, 行, 行号: 行.map((_, i) => i + 2), 提醒: [] });
const 我 = { id: "tester-id", name: "测试员" };
const 甲名 = "虚构远帆科技有限公司";

/** 整批：一位客户、一位联系人、一个项目、项目下一条沟通 */
async function 导整批() {
  const { 批次Id } = await 试跑({
    来源: "excel", 用户Id: 我.id, 建议器: null,
    表: [
      表("客户.xlsx", "customer", ["记录ID", "客户名称", "手机号码", "客户负责人"], [["C1", 甲名, "", "张伟"]]),
      表("联系人.xlsx", "contact", ["联系人ID", "客户ID", "姓名", "手机", "邮箱", "微信"], [["P1", "C1", "虚构王经理", "13900000011", "", ""]]),
      表("商机.xlsx", "opportunity", ["商机ID", "客户ID", "商机名称", "商机阶段", "商机状态", "商机金额", "预计成交日期", "成交日期"], [["O1", "C1", "虚构扩建项目", "需求确认", "", "", "", ""]]),
      表("跟进记录.xlsx", "followup", ["跟进ID", "客户ID", "商机ID", "跟进方式", "跟进内容", "跟进时间"], [["F1", "C1", "O1", "电话", "聊了方案", "2019-01-01 10:00"]]),
    ],
  });
  const 张伟 = await prisma.user.findUniqueOrThrow({ where: { email: "zw@x" } });
  await 重新试跑(批次Id, { 默认负责人Id: 张伟.id }, 我.id);
  await 定这批业务线(批次Id, "外贸");
  expect((await 写一批(批次Id, 我)).完了).toBe(true);
  const [客, 人, 项, 沟] = [await prisma.customer.findFirstOrThrow(), await prisma.contact.findFirstOrThrow(), await prisma.project.findFirstOrThrow(), await prisma.followUp.findFirstOrThrow()];
  return { 批次Id, 客, 人, 项, 沟 };
}
type 批 = Awaited<ReturnType<typeof 导整批>>;
const 数 = async () => [await prisma.customer.count(), await prisma.contact.count(), await prisma.project.count(), await prisma.followUp.count()];
const 别家 = () => prisma.customer.create({ data: { name: "虚构海川贸易", phone: "", salesOwnerId: 我.id } });
const 别家项目 = async () => prisma.project.create({ data: { name: "虚构别家项目", customerId: (await 别家()).id, ownerId: 我.id, creatorId: 我.id } });
const 附件 = (挂: object) => prisma.attachment.create({ data: { name: "虚构.png", mime: "image/png", size: 1, sha256: "x", userId: 我.id, ...挂 } });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await prisma.user.create({ data: { id: 我.id, email: "t@x", name: 我.name, title: "管理员", role: "ADMIN", password: "x" } });
  const 张伟 = await prisma.user.create({ data: { email: "zw@x", name: "张伟", title: "销售", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: 张伟.id, bizRole: "sales" } });
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await prisma.$disconnect();
});

/** 名、留下的那一类、原因、怎么补、补的东西还剩几条 */
const 补法: [string, 实体, string, (x: 批) => Promise<unknown>, () => Promise<number>][] = [
  ["开票抬头", "customer", "导入之后填过开票抬头", (x) => prisma.entCustomerBilling.create({ data: { customerId: x.客.id, kind: "公司", name: 甲名 } }), () => prisma.entCustomerBilling.count()],
  ["客户关联（这位在前）", "customer", "导入之后和别的客户做了关联", async (x) => prisma.entCustomerLink.create({ data: { customerId: x.客.id, otherId: (await 别家()).id, userId: 我.id } }), () => prisma.entCustomerLink.count()],
  ["客户关联（这位在后）", "customer", "导入之后和别的客户做了关联", async (x) => prisma.entCustomerLink.create({ data: { customerId: (await 别家()).id, otherId: x.客.id, userId: 我.id } }), () => prisma.entCustomerLink.count()],
  ["背调", "customer", "导入之后做过背调", (x) => prisma.entCustomerResearch.create({ data: { customerId: x.客.id, state: "ok", report: "{}", createdById: 我.id, createdByName: 我.name } }), () => prisma.entCustomerResearch.count()],
  ["别家联系人挂过来", "customer", "导入之后有别的客户的联系人挂到了他名下", async (x) => {
    const p = await prisma.contact.create({ data: { name: "虚构李经理", phone: "13900000022", customerId: (await 别家()).id } });
    await prisma.contactCustomer.create({ data: { contactId: p.id, customerId: x.客.id } });
  }, () => prisma.contactCustomer.count({ where: { contact: { name: "虚构李经理" } } })],
  ["别的项目关联这位客户", "customer", "导入之后有别的项目关联了他", async (x) => prisma.projectCustomer.create({ data: { projectId: (await 别家项目()).id, customerId: x.客.id } }), () => prisma.projectCustomer.count()],
  ["联系人名片", "contact", "导入之后给他传过名片或照片", (x) => 附件({ contactId: x.人.id }), () => prisma.attachment.count({ where: { contactId: { not: null } } })],
  ["当了别的项目的中间人", "contact", "有项目把他设成了中间人", async (x) => prisma.project.update({ where: { id: (await 别家项目()).id }, data: { brokerContactId: x.人.id } }), () => prisma.project.count({ where: { brokerContactId: { not: null } } })],
  ["项目附件", "opportunity", "导入之后传过附件", (x) => 附件({ projectId: x.项.id }), () => prisma.attachment.count({ where: { projectId: { not: null } } })],
  ["项目关联联系人", "opportunity", "导入之后给项目关联过联系人", (x) => prisma.projectContact.create({ data: { projectId: x.项.id, contactId: x.人.id } }), () => prisma.projectContact.count()],
  ["项目关联客户", "opportunity", "导入之后给项目关联过客户", async (x) => prisma.projectCustomer.create({ data: { projectId: x.项.id, customerId: (await 别家()).id } }), () => prisma.projectCustomer.count()],
  ["项目费用", "opportunity", "导入之后填过项目费用", async (x) => {
    const f = await prisma.entCustomFeeField.create({ data: { name: "虚构费用", fillRoles: "[]" } });
    await prisma.entProjectFeeValue.create({ data: { fieldId: f.id, projectId: x.项.id, amount: 10 } });
  }, () => prisma.entProjectFeeValue.count()],
  ["卡点", "opportunity", "导入之后提过卡点", (x) => prisma.entBlocker.create({ data: { code: "K1", projectId: x.项.id, customerId: x.客.id, phase: "商机", type: "虚构", impact: "虚构", obstacle: "虚构", description: "虚构", dueDays: 1, dueAt: x.项.createdAt, creatorId: 我.id } }), () => prisma.entBlocker.count()],
  ["教练点评", "opportunity", "导入之后有教练点评", (x) => prisma.entCoachTopic.create({ data: { projectId: x.项.id, node: "虚构", title: "虚构", body: "虚构", authorId: 我.id } }), () => prisma.entCoachTopic.count()],
  ["线索初判", "opportunity", "导入之后判过这条线索", (x) => prisma.entLeadVerify.create({ data: { projectId: x.项.id, verdict: "暂未判定", verifiedById: 我.id } }), () => prisma.entLeadVerify.count()],
  ["项目底价", "opportunity", "导入之后填过底价", (x) => prisma.entCommission.create({ data: { projectId: x.项.id, basePrice: 100, updatedById: 我.id } }), () => prisma.entCommission.count()],
  ["提成已固定", "opportunity", "导入之后已经固定了提成", (x) => prisma.entCommission.create({ data: { projectId: x.项.id, fixedAt: x.项.createdAt, fixedTotal: 5 } }), () => prisma.entCommission.count()],
  ["提成分配", "opportunity", "导入之后改过提成分配", (x) => prisma.entCommissionSplit.create({ data: { projectId: x.项.id, userId: 我.id, percent: 20, setById: 我.id } }), () => prisma.entCommissionSplit.count()],
  ["手录汇率", "opportunity", "导入之后填过或确认过汇率", (x) => prisma.entProjectFx.create({ data: { projectId: x.项.id, currency: "USD", rate: 7, day: "", source: "manual", manualReason: "虚构" } }), () => prisma.entProjectFx.count()],
  ["确认过自动取的汇率", "opportunity", "导入之后填过或确认过汇率", (x) => prisma.entProjectFx.create({ data: { projectId: x.项.id, currency: "USD", rate: 7, day: "", confirmedById: 我.id } }), () => prisma.entProjectFx.count()],
  ["沟通截图", "followup", "导入之后传过附件", (x) => 附件({ followUpId: x.沟.id }), () => prisma.attachment.count({ where: { followUpId: { not: null } } })],
  ["沟通录音", "followup", "导入之后录过音", (x) => prisma.entCoachRecording.create({ data: { projectId: "", followUpId: x.沟.id, authorId: 我.id, sourceKind: "上传", purpose: "沟通" } }), () => prisma.entCoachRecording.count()],
];

describe("有人补过东西的留下", () => {
  it.each(补法)("%s", async (_名, 类, 原因, 补, 剩几条) => {
    const x = await 导整批();
    await 补(x);
    const r = await 撤回一批(x.批次Id, 我);
    expect(r.完了).toBe(true);
    expect(r.留下.find((l) => l.实体 === 类)?.原因).toBe(原因);
    expect(r.留下.some((l) => l.实体 === "customer")).toBe(true);
    expect(await prisma.customer.count({ where: { id: x.客.id } })).toBe(1);
    expect(await 剩几条()).toBe(1);
  });
});

describe("没人动过的撤净", () => {
  it("整批撤回 → 恢复 → 再撤回，条数对得上", async () => {
    const { 批次Id } = await 导整批();
    expect(await 数()).toEqual([1, 1, 1, 1]);
    expect(await 撤回一批(批次Id, 我)).toMatchObject({ 完了: true, 删掉: 4, 留下数: 0 });
    expect(await 数()).toEqual([0, 0, 0, 0]);
    expect(await 恢复一批(批次Id, 我)).toMatchObject({ 完了: true, 留下数: 0 });
    expect(await 数()).toEqual([1, 1, 1, 1]);
    expect(await 撤回一批(批次Id, 我)).toMatchObject({ 完了: true, 留下数: 0 });
    expect(await 数()).toEqual([0, 0, 0, 0]);
  });

  it("只加了星标、系统记了状态变化：不算补过", async () => {
    const { 批次Id, 客 } = await 导整批();
    await prisma.customerStar.create({ data: { customerId: 客.id, userId: 我.id } });
    expect(await 撤回一批(批次Id, 我)).toMatchObject({ 完了: true, 删掉: 4, 留下数: 0 });
  });

  it("系统自动建的初判行、没填底价的提成行、自动取的汇率：不算补过", async () => {
    const { 批次Id, 项 } = await 导整批();
    await prisma.entLeadVerify.create({ data: { projectId: 项.id } });
    await prisma.entCommission.create({ data: { projectId: 项.id } });
    await prisma.entProjectFx.create({ data: { projectId: 项.id, currency: "USD", rate: 7, day: "" } });
    expect(await 撤回一批(批次Id, 我)).toMatchObject({ 完了: true, 删掉: 4, 留下数: 0 });
    expect(await 数()).toEqual([0, 0, 0, 0]);
  });
});

it("线索传过附件：认得出；没传过不拦", async () => {
  expect(await 别处补过(prisma, "lead", "虚构线索")).toBeNull();
  await 附件({ leadId: "虚构线索" });
  expect(await 别处补过(prisma, "lead", "虚构线索")).toBe("导入之后传过附件");
});

/* ── 守卫：挂在这四张主表上、会跟着删的表，每张都要登记 ── */
const 查了 = {
  "revert.ts 还挂着": ["Contract", "Contact", "Opportunity", "FollowUp", "Task", "FollowPlan", "Project", "CustomerClaim", "FollowUpSource", "FollowUpProject"],
  "revert-contact.ts": ["ContactMethod"],
  "revert-attached.ts": ["EntCustomerBilling", "EntCustomerLink", "EntCustomerResearch", "ContactCustomer", "ProjectCustomer", "ProjectContact", "EntProjectFeeValue", "EntBlocker", "EntCoachTopic", "EntLeadVerify", "EntCommission", "EntCommissionSplit", "EntProjectFx"],
  "project-target.ts 项目挂件": ["ProjectMember", "EntProjectNote", "EntProjectContract", "EntProjectInvoice", "EntProjectPayment"],
  "has-records.ts 有财务记录": ["EntProjectFinance", "EntPriceLog", "EntRefund", "EntContractChange", "EntPaymentStage", "EntInvoiceRequest", "EntPlatformSettleItem", "EntShipment"],
};
const 不用查: Record<string, string> = {
  CustomerExtra: "外贸档案，读现值时和写进去的比过",
  CustomerCreator: "建档时自动记的录入人", CustomerOwnerLog: "换负责人自动留痕，负责人本身比过",
  CustomerPool: "公海那一格，随快照存", CustomerPoolRating: "系统算的评级", CustomerPoolRatingClaim: "领取、分配时系统记的评级",
  CustomerStar: "个人收藏，不是客户资料", EntCustomerStartShift: "计时起算后挪，不是客户资料",
  EntCustomerClock: "系统算的状态和时钟", EntCustomerStateLog: "系统记的状态变化",
  ProjectNodeLog: "节点变化自动留痕，随快照存", EntProjectCold: "系统算的冷项目钟", EntReplyOverdue: "系统记的超时提醒",
  EntShareConfirm: "只挂在别人名下新建的待确认项目上，导入不建", EntLeadVerifyLog: "判定留痕，跟着 EntLeadVerify 走",
  EntPaymentAlloc: "回款拆分，跟着回款走",
  EntFollowUpMeta: "沟通编号，自动记", EntFollowUpFirstValid: "系统判定", EntFollowUpInvalid: "系统判定", EntFollowJudgeNote: "系统判定",
  EntFollowAiJudge: "系统判定", EntFollowUpP2Pending: "系统判定", EntFollowUpDup: "系统判定",
};

it("守卫：挂在客户、联系人、项目、沟通上会跟着删的表都登记过", () => {
  const 表们 = new Set<string>();
  let 当前 = "";
  for (const 行 of readFileSync("prisma/schema.prisma", "utf8").split("\n")) {
    当前 = /^model (\w+)/.exec(行)?.[1] ?? 当前;
    if (/^\s*\w+\s+(Customer|Contact|Project|FollowUp)\??\s+@relation\(.*onDelete:\s*Cascade/.test(行)) 表们.add(当前);
  }
  const 登记 = [...Object.values(查了).flat(), ...Object.keys(不用查)];
  expect(表们.size).toBeGreaterThan(40);
  expect([...表们].filter((t) => !登记.includes(t)), "新表：在 revert-attached.ts 里查，或在 不用查 里写理由").toEqual([]);
  expect(登记.filter((t) => !表们.has(t)), "名单里有、库里没有了").toEqual([]);
  const 源 = readFileSync("src/lib/enterprise-import/revert-attached.ts", "utf8");
  expect(查了["revert-attached.ts"].filter((t) => !源.includes(`"${t}"`))).toEqual([]);
});
