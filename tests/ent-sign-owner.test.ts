/** 签约负责人（T-1487）：进订单写当时的负责人，之后转手不动，划出清空；订单并不了。数据都是编的 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 改项目节点 } from "@/lib/project/node-write";
import { 建项目, 项目快照, 建回项目 } from "@/lib/enterprise-import/project-target";
import { 执行项目合并 } from "@/lib/enterprise/project-merge";
import { 签约归谁, 签约归谁条件 } from "@/lib/project-core/sign-owner";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 北京时刻 } from "./helpers/beijing-date";

let 甲 = "", 乙 = "", 占位 = "", 客 = "";
const 商机 = { phase: "商机", node: "签订合同", result: null }, 订单 = { phase: "订单", node: "生产备货", result: null };
const 造 = async (d: Record<string, unknown> = {}) =>
  (await prisma.project.create({ data: { name: "编的项目", customerId: 客, ownerId: 甲, creatorId: 甲, bizLine: "内贸", phase: "商机", node: "签订合同", ...d } as never })).id;
const 推 = (id: string, 从: { phase: string; node: string; result: string | null }, 到: typeof 从) => prisma.$transaction((tx) => 改项目节点(tx, {
  projectId: id, 从, 到, 操作人: { id: 甲 }, 另写: {}, 留痕: { userId: 甲 }, 不登记汇率: true, 不建发货单: true, 不提醒点评人: true,
}));
const 读 = async (id: string) => (await prisma.project.findUniqueOrThrow({ where: { id } })).signOwnerId;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const 人 = async (name: string, email: string) => (await prisma.user.create({ data: { email, name, title: "销售", role: "SALES", password: "x" } })).id;
  [甲, 乙, 占位] = [await 人("甲", "a@x"), await 人("乙", "b@x"), await 人("占", 无负责人占位邮箱)];
  for (const userId of [甲, 乙]) await prisma.entMember.create({ data: { userId, bizRole: "sales" } });
  客 = (await prisma.customer.create({ data: { name: "编的客户", phone: "", salesOwnerId: 甲 } })).id;
});
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

describe("签约负责人", () => {
  it("进订单写当时的负责人；转手、进公海再领、丢单改回、改签约日期都不动", async () => {
    const id = await 造();
    expect(await 读(id)).toBeNull();
    await 推(id, 商机, 订单);
    expect(await 读(id)).toBe(甲);
    for (const data of [{ ownerId: 乙 }, { ownerId: "", pooledAt: 北京时刻("2000-01-01") }, { ownerId: 乙, pooledAt: null }, { signDate: 北京时刻("2000-01-01") }]) {
      await prisma.project.update({ where: { id }, data });
      expect(await 读(id)).toBe(甲);
    }
    await 推(id, 订单, { ...订单, result: "异常状态" });
    await 推(id, { ...订单, result: "异常状态" }, 订单);
    expect(await 读(id)).toBe(甲);
  });
  it("划出订单清空，再进写新的负责人", async () => {
    const id = await 造();
    await 推(id, 商机, 订单);
    await prisma.project.update({ where: { id }, data: { ownerId: 乙 } });
    await 推(id, 订单, 商机);
    expect(await 读(id)).toBeNull();
    await 推(id, 商机, 订单);
    expect(await 读(id)).toBe(乙);
  });
  it("公海里、挂占位账号的进订单不记", async () => {
    for (const d of [{ ownerId: "", pooledAt: 北京时刻("2000-01-01") }, { ownerId: 占位 }]) {
      const id = await 造(d);
      await 推(id, 商机, 订单);
      expect(await 读(id)).toBeNull();
    }
  });
  it("导入直接建成订单写负责人，没负责人的、建在商机的不写；删了建回照原值", async () => {
    const 建 = (阶: { phase: string; node: string }, ownerId: string | null) => prisma.$transaction((tx) =>
      建项目(tx, { name: "编的导入", customerId: 客, ownerId, amount: 1, stage: 阶.node, status: null } as never, 北京时刻("2000-01-01").toISOString(), "内贸", 甲));
    const id = await 建(订单, 乙);
    expect(await 读(id)).toBe(乙);
    expect(await 读(await 建(订单, null))).toBeNull();
    expect(await 读(await 建(商机, 乙))).toBeNull();
    await prisma.project.update({ where: { id }, data: { ownerId: 甲 } });
    await prisma.$transaction(async (tx) => { const 快 = await 项目快照(tx, id); await tx.project.delete({ where: { id } }); await 建回项目(tx, 快!); });
    expect(await 读(id)).toBe(乙);
  });
  it("合并只收线索阶段的项目（这一列恒空），订单并不进来，所以合并不用接、撤回不用还", async () => {
    const A = await 造({ ...订单, signOwnerId: 甲 }), B = await 造({ ...订单, signOwnerId: 乙 });
    expect(await 执行项目合并(prisma, A, B, { id: 甲, name: "甲", role: "SALES" } as never, { 已核未开票: true })).toMatchObject({ ok: false, error: expect.stringContaining("只有线索阶段的项目能合并") });
    expect([await 读(A), await 读(B)]).toEqual([甲, 乙]);
  });
  it("读法：有签约负责人用它，空的用现在的负责人；筛选同口径", async () => {
    const 记了 = await 造({ ownerId: 乙, signOwnerId: 甲 }), 没记 = await 造({ ownerId: 乙 });
    expect([签约归谁({ ownerId: 乙, signOwnerId: 甲 }), 签约归谁({ ownerId: 乙, signOwnerId: null })]).toEqual([甲, 乙]);
    const 查 = async (人: string[]) => (await prisma.project.findMany({ where: 签约归谁条件(人) })).map((p) => p.id).sort();
    expect(await 查([甲])).toEqual([记了]);
    expect(await 查([乙])).toEqual([没记]);
    expect(await 查([])).toEqual([]);
  });
});
