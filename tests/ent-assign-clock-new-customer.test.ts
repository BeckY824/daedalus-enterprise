/**
 * T-0837：市场成员在「新增客户」里选「指定分配」给销售，建出的线索要走首次跟进 30 / 60 / 90 分钟（P-转-41、P-转-28）。
 * 原来自带的潜客培育先建在市场名下、再当成「随客户转走」给销售，超时转不认这种留痕，一直不计时。
 * 老留痕（库里已写成「随客户转走」的）不补计时、不追发提醒。名字、号码全是编造的
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null } as { id: string; name: string; email: string; role: string; title: string; avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 超时转扫一遍, 超时转生效key } from "@/lib/enterprise/reply-overdue";
import { saveCustomer } from "@/app/(app)/customers/actions";
import { 建档只建客户 } from "@/app/(app)/projects/actions";

// 北京工作日上午 10:00
const 起 = new Date(1_700_013_600_000);
const 过 = (分: number) => new Date(起.getTime() + 分 * 60_000);
let 市场: string, 乙: string, 号 = 0;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 起 });
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  const 人 = async (email: string, bizRole: string, line: string | null = null) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole, line } });
    return id;
  };
  const 老板 = await 人("boss", "director");
  市场 = await 人("mkt", "channel_ops");
  乙 = await 人("yi", "sales", "内贸");
  await 人("bing", "sales", "内贸");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(自动分配不参与key, { [老板]: "禁止" });
  await setSetting(超时转生效key, 过(-24 * 60).toISOString());
  invalidateSettingsCache();
  mocks.user = { ...mocks.user, id: 市场, name: "mkt" };
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(() => prisma.$disconnect());

const 客户格 = () => {
  号++;
  return {
    name: `新客户${号}`, phone: `1370000${String(号).padStart(4, "0")}`, school: null, grade: null, major: null,
    followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
    salesOwnerId: 乙, channelId: null, referrerCustomerId: null, touchpoint: "公司资源", 企业资料: { bizLine: "内贸" }, 项目分配: { 分配方式: 0 },
  };
};
const 新建页 = async () => {
  const r = await saveCustomer(客户格() as Parameters<typeof saveCustomer>[0]);
  if (!r.ok) throw new Error(r.error);
  return prisma.project.findFirstOrThrow({ where: { customerId: r.id! } });
};
const 弹窗 = async () => {
  const r = await 建档只建客户({
    客户: 客户格(), 联系人: { name: "王经理", position: "采购", phone: "" },
    跟进: { type: "PHONE", content: "电话聊了需求", occurredAt: new Date(起.getTime() + 8 * 3_600_000).toISOString().slice(0, 16).replace("T", " ") },
  } as never);
  if (!r.ok) throw new Error((r as { error: string }).error);
  return prisma.project.findFirstOrThrow({ where: { customerId: r.customerId } });
};
/** 留痕、分配、建档的时刻是数据库引擎按真实时钟写的（假时钟管不到）：这位客户的几张表统一挪到 起 */
const 钉到起 = async (projectId: string) => {
  const { customerId } = await prisma.project.update({ where: { id: projectId }, data: { createdAt: 起 } });
  await prisma.projectNodeLog.updateMany({ where: { projectId }, data: { at: 起 } });
  await prisma.entLeadAssign.updateMany({ where: { projectId }, data: { createdAt: 起 } });
  await prisma.customerOwnerLog.updateMany({ where: { customerId }, data: { at: 起 } });
  await prisma.followUp.updateMany({ where: { customerId }, data: { createdAt: 起 } });
};
const 换人痕 = (projectId: string) => prisma.projectNodeLog.findMany({ where: { projectId, kind: { in: ["transfer", "pool-claim"] } } });

describe("市场在新增客户里指定分配给销售：首次跟进计时", () => {
  it.each([["新建客户页", 新建页], ["新建弹窗只建客户（带市场记的首条沟通）", 弹窗]] as const)("%s：30 提醒、60 再提醒、90 转给下一位；分配记录只有一条", async (_, 建) => {
    const p = await 建();
    expect([p.ownerId, p.node, p.assignMode]).toEqual([乙, "线索验证", "指定分配"]);
    expect(await 换人痕(p.id)).toMatchObject([{ kind: "transfer", userId: 市场, fromOwnerId: 市场, toOwnerId: 乙, reason: "分配方式：指定分配" }]);
    expect(await prisma.entLeadAssign.findMany({ where: { projectId: p.id } })).toMatchObject([{ toUserId: 乙, byUserId: 市场, counted: true }]);
    await 钉到起(p.id);
    expect(await 超时转扫一遍(过(29))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await 超时转扫一遍(过(31))).toMatchObject({ 提醒: 1, 转出: 0 });
    expect(await 超时转扫一遍(过(62))).toMatchObject({ 提醒: 1, 转出: 0 });
    expect(await 超时转扫一遍(过(93))).toMatchObject({ 转出: 1 });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).ownerId).not.toBe(乙);
  });

  it("上线前已写成「随客户转走」的老行：有分配记录也不补计时、不发提醒、不转", async () => {
    const p = await 新建页();
    await prisma.projectNodeLog.updateMany({ where: { projectId: p.id, kind: "transfer" }, data: { reason: "随客户转走" } });
    await 钉到起(p.id);
    for (const 分 of [31, 62, 93, 24 * 60]) expect(await 超时转扫一遍(过(分))).toMatchObject({ 提醒: 0, 转出: 0 });
    expect(await prisma.entReplyOverdue.count()).toBe(0);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).ownerId).toBe(乙);
  });

  it("客户名下别的项目（跟着客户走的）留痕仍是「随客户转走」，不计时", async () => {
    // 先由市场自己留着建一位，再把整位客户转给销售
    const r = await saveCustomer({ ...客户格(), salesOwnerId: 市场, 项目分配: { 分配方式: 3 } } as Parameters<typeof saveCustomer>[0]);
    if (!r.ok) throw new Error(r.error);
    const { 市场转一位 } = await import("@/lib/enterprise/market-transfer");
    await prisma.customer.update({ where: { id: r.id! }, data: { salesOwnerId: 乙 } });
    await prisma.$transaction((tx) => 市场转一位(tx, r.id!, 市场, 乙, 市场, "指定分配"));
    const p = await prisma.project.findFirstOrThrow({ where: { customerId: r.id! } });
    expect(p.ownerId).toBe(乙);
    expect(await 换人痕(p.id)).toMatchObject([{ reason: "随客户转走" }]);
    await 钉到起(p.id);
    expect(await 超时转扫一遍(过(31))).toMatchObject({ 提醒: 0, 转出: 0 });
  });
});

describe("客户业务线选「暂不分配」：自带线索的业务线跟接手人", () => {
  const 销售 = async (email: string, line: string | null, deptId: string | null = null) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole: "sales", line, deptId } });
    忘掉企业版范围();
    return id;
  };
  const 建给 = async (接手人: string, 客户线: string) => {
    const r = await saveCustomer({ ...客户格(), salesOwnerId: 接手人, 企业资料: { bizLine: 客户线 } } as Parameters<typeof saveCustomer>[0]);
    if (!r.ok) throw new Error(r.error);
    return 看(r.id!);
  };
  const 看 = async (customerId: string) => {
    const p = await prisma.project.findFirstOrThrow({ where: { customerId } });
    const c = await prisma.customer.findUniqueOrThrow({ where: { id: customerId } });
    return { id: p.id, customerId, 线索: [p.ownerId, p.bizLine, p.flowLine], 客户: [c.salesOwnerId, c.bizLine, c.flowLine] };
  };
  const 分配线 = async (projectId: string) => (await prisma.entLeadAssign.findMany({ where: { projectId } })).map((x) => x.line);
  const 扫到转出 = async (projectId: string) => {
    await 钉到起(projectId);
    await 超时转扫一遍(过(31));
    await 超时转扫一遍(过(62));
    expect(await 超时转扫一遍(过(93))).toMatchObject({ 转出: 1 });
  };

  it("市场没设线、指定给外贸销售：线索和流转线都是外贸，超时转给另一位外贸销售，客户不落到内贸", async () => {
    const 外甲 = await 销售("wai1", "外贸"), 外乙 = await 销售("wai2", "外贸");
    const x = await 建给(外甲, "暂不分配");
    expect(x).toMatchObject({ 线索: [外甲, "外贸", "外贸"], 客户: [外甲, "暂不分配", "外贸"] });
    expect(await 分配线(x.id)).toEqual(["外贸"]);
    await 扫到转出(x.id);
    expect(await 看(x.customerId)).toMatchObject({ 线索: [外乙, "外贸", "外贸"], 客户: [外乙, "暂不分配", "外贸"] });
  });

  it("反方向，市场是外贸线、指定给内贸销售：线索和流转线都是内贸，超时转给另一位内贸销售", async () => {
    await prisma.entMember.update({ where: { userId: 市场 }, data: { line: "外贸" } });
    忘掉企业版范围();
    await 销售("wai1", "外贸");
    const 丙 = (await prisma.user.findFirstOrThrow({ where: { email: "bing" } })).id;
    const x = await 建给(乙, "暂不分配");
    expect(x).toMatchObject({ 线索: [乙, "内贸", "内贸"], 客户: [乙, "暂不分配", "内贸"] });
    expect(await 分配线(x.id)).toEqual(["内贸"]);
    await 扫到转出(x.id);
    expect(await 看(x.customerId)).toMatchObject({ 线索: [丙, "内贸", "内贸"], 客户: [丙, "暂不分配", "内贸"] });
  });

  it("接手人自己没设线、部门是外贸：按部门算外贸", async () => {
    const 部 = (await prisma.entDept.create({ data: { name: "外贸一部" } })).id;
    const 外甲 = await 销售("wai1", null, 部);
    expect(await 建给(外甲, "暂不分配")).toMatchObject({ 线索: [外甲, "外贸", "外贸"], 客户: [外甲, "暂不分配", "外贸"] });
  });

  it("接手人判不出线：线索照旧留按建的人推的线，照常建成、归他", async () => {
    const 无线 = await 销售("wu", null);
    const x = await 建给(无线, "暂不分配");
    expect([x.线索[0], x.线索[1], x.客户[0], x.客户[1]]).toEqual([无线, "内贸", 无线, "暂不分配"]);
  });

  it("客户已标外贸：线索跟客户的线，不受影响", async () => {
    const 外甲 = await 销售("wai1", "外贸");
    expect(await 建给(外甲, "外贸")).toMatchObject({ 线索: [外甲, "外贸", "外贸"], 客户: [外甲, "外贸", "外贸"] });
  });
});
