/** T-1752 甲四：带不了确认的入口（编辑页、就地改、AI 卡、撤销、旧转让单）。数据全是编的，不依赖今天 */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath() {}, revalidateTag() {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
const 当前 = vi.hoisted(() => ({ 我: { id: "sys", name: "sys", role: "SALES" } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 当前.我, getCurrentUser: async () => 当前.我 }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { patchCustomer, saveCustomer, assignSalesOwner, 撤销改负责人, 条线撤回转让 } from "@/app/(app)/customers/actions";
import { 确认交接, 改接手人 } from "@/app/(app)/customers/handover-actions";

const 人们: [string, string, string | null, string | null][] = [
  ["sys", "director", null, null], ["mgr", "sales_mgr", null, null],
  ["n1", "sales", "内贸", "mgr"], ["n2", "sales", "内贸", "mgr"], ["w1", "sales", "外贸", "mgr"],
  ["n3", "sales", "内贸", "mgr"], ["w2", "sales", "外贸", "mgr"],
];
beforeAll(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); });
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  await prisma.user.createMany({ data: 人们.map(([id]) => ({ id, name: id, email: `${id}@x`, password: "x", role: "SALES" })) });
  await prisma.entMember.createMany({ data: 人们.map(([userId, bizRole, line, managerId]) => ({ userId, bizRole, line, managerId })) });
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
}, 60_000);

const 客 = async (id: string, ownerId: string, bizLine: string) => { await prisma.customer.create({ data: { id, name: `名-${id}`, phone: "", salesOwnerId: ownerId, bizLine } }); };
const 负责人 = async (id: string) => (await prisma.customer.findUniqueOrThrow({ where: { id } })).salesOwnerId;
const 做 = <T,>(我: string, f: () => Promise<T>) => { 当前.我 = { id: 我, name: 我, role: "SALES" }; 忘掉企业版范围(); return 以谁的身份(我, f); };

const 编辑换人 = (id: string, 到: string) => 做("sys", () => saveCustomer({
  id, name: `名-${id}`, phone: "", school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
  salesOwnerId: 到, channelId: null, referrerCustomerId: null, 企业资料: { bizLine: "内贸" },
} as Parameters<typeof saveCustomer>[0]));

// 企业版这两个入口本来就不许换负责人（跨线、同线都一样），这里钉住
it.each([["跨线", "w1"], ["同线", "n2"]])("编辑页、就地改：%s 换负责人都拒，引到转让", async (_, 到) => {
  await 客("c", "n1", "内贸");
  for (const r of [await 编辑换人("c", 到), await 做("sys", () => patchCustomer("c", "salesOwnerId", 到))]) expect(r).toMatchObject({ ok: false, error: expect.stringContaining("转让") });
  expect(await 负责人("c")).toBe("n1");
});

const 转后撤 = async (改线: boolean) => {
  await 客("c", "n1", "内贸");
  const r = await 做("sys", () => assignSalesOwner(["c"], "n2", null, undefined, { 说明: "客户要求换人对接" }));
  expect(r.ok).toBe(true);
  if (改线) await prisma.customer.update({ where: { id: "c" }, data: { bizLine: "外贸" } });
  return 做("sys", () => 撤销改负责人([{ id: "c", 值: "n1" }], "n2", r.ok ? r.带过来 : undefined));
};
it("撤销：转完改了线，拒，要改回请再转一次", async () => {
  expect(await 转后撤(true)).toMatchObject({ ok: false, error: expect.stringContaining("再转一次") });
  expect(await 负责人("c")).toBe("n2");
});
it("撤销：没改线照常撤", async () => {
  expect(await 转后撤(false)).toMatchObject({ ok: true, updated: 1 });
  expect(await 负责人("c")).toBe("n1");
});

// 旧转让单：直接落库（发起那一侧还不写 lineConfirm）
const 单 = (from: string, to: string, lineConfirm: string | null = null, kind = "转让", by = "sys") => prisma.entHandover.create({ data: { id: "h", kind, way: kind === "离职" ? "客户" : null, fromUserId: from, toUserId: to, byUserId: by, customerIds: '["c"]', lineConfirm } });
const 项 = (ownerId: string, bizLine: string) => prisma.project.create({ data: { id: "p", name: "p", customerId: "c", ownerId, creatorId: ownerId, bizLine, phase: "商机", node: "痛点挖掘" } });
const 状态 = async () => (await prisma.entHandover.findUniqueOrThrow({ where: { id: "h" } })).status;

it("旧转让单带内贸项目：确认时拒，通知发起人撤回、请上级重转", async () => {
  await 客("c", "w1", "外贸");
  await 项("w1", "内贸");
  await 单("w1", "w2");
  expect(await 做("w2", () => 确认交接("h"))).toMatchObject({ ok: false, error: expect.stringContaining("请上级重转") });
  expect([await 负责人("c"), await 状态()]).toEqual(["w1", "待确认"]);
  expect(await prisma.entNotice.findFirst({ where: { userId: "sys", title: { contains: "重新转让" } } })).not.toBeNull();
});
it("单上有 lineConfirm：照常确认，写确认的线", async () => {
  await 客("c", "w1", "外贸");
  await 项("w1", "内贸");
  await 单("w1", "w2", JSON.stringify([{ 种: "客户", id: "c", 原负责人: "w1", 原线: "外贸", 新线: "外贸" }, { 种: "项目", id: "p", 原负责人: "w1", 原线: "内贸", 新线: "外贸" }]));
  expect(await 做("w2", () => 确认交接("h"))).toMatchObject({ ok: true });
  expect(await 负责人("c")).toBe("w2");
  expect((await prisma.project.findUniqueOrThrow({ where: { id: "p" } })).bizLine).toBe("外贸");
});
it("改接手人后变跨线：拒", async () => {
  await 客("c", "n1", "内贸");
  await 单("n1", "n2", null, "转让", "n1");
  expect(await 做("n1", () => 改接手人("h", "w1"))).toMatchObject({ ok: false, error: expect.stringContaining("重新转让") });
  expect((await prisma.entHandover.findUniqueOrThrow({ where: { id: "h" } })).toUserId).toBe("n2");
});
it("同线改接手人照旧", async () => {
  await 客("c", "n1", "内贸");
  await 单("n1", "n2", null, "转让", "n1");
  expect(await 做("n1", () => 改接手人("h", "n3"))).toMatchObject({ ok: true });
});
// 停用账号顺带交接落的也是离职单，走同一条确认路
it("离职单照旧守卫：别线项目不要确认业务线", async () => {
  await 客("c", "n1", "内贸");
  await 项("n1", "外贸");
  await prisma.user.update({ where: { id: "n1" }, data: { active: false } });
  await 单("n1", "n2", null, "离职");
  expect(await 做("n2", () => 确认交接("h"))).toMatchObject({ ok: true });
  expect(await 负责人("c")).toBe("n2");
});

const 经理转后条线撤 = async (改线: boolean) => {
  await prisma.user.createMany({ data: ["zd", "mn"].map((id) => ({ id, name: id, email: `${id}@x`, password: "x", role: "SALES" })) });
  await prisma.entMember.createMany({ data: [{ userId: "zd", bizRole: "director", line: "内贸" }, { userId: "mn", bizRole: "sales_mgr", line: "内贸" }] });
  await prisma.entMember.updateMany({ where: { userId: { in: ["n1", "n2"] } }, data: { managerId: "mn" } });
  await 客("c", "n1", "内贸");
  expect(await 做("mn", () => assignSalesOwner(["c"], "n2", null, undefined, { 说明: "客户要求换人对接" }))).toMatchObject({ ok: true });
  if (改线) await prisma.customer.update({ where: { id: "c" }, data: { bizLine: "外贸" } });
  return 做("zd", () => 条线撤回转让("c", "转错了"));
};
it("条线撤回：转完改了线，拒，要改回请再转一次", async () => {
  expect(await 经理转后条线撤(true)).toMatchObject({ ok: false, error: expect.stringContaining("再转一次") });
  expect(await 负责人("c")).toBe("n2");
});
it("条线撤回：没改线照常撤", async () => {
  expect(await 经理转后条线撤(false)).toMatchObject({ ok: true });
  expect(await 负责人("c")).toBe("n1");
});
