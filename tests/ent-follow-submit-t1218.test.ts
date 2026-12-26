/** T-1218：同一个提交号、同样内容连调两次，沟通 / 待办 / 计划 / 卡点各只有一份；内容变了、同号不冒充成功 */
import { it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "小王", email: "s1", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));
vi.mock("@/lib/business", async (原) => { const m = await 原<typeof import("@/lib/business")>(); return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) }; });
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { saveFollowUp, saveTask, savePlan } from "@/app/(app)/customers/[id]/actions";
import { 记项目沟通Action } from "@/app/(app)/projects/actions";

let 客户: string, 项目: string;
const 时 = () => "2008-03-08T02:00:00.000Z";
const 份数 = async () => [await prisma.followUp.count(), await prisma.task.count(), await prisma.followPlan.count(), await prisma.entBlocker.count()];

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  const 我 = (await prisma.user.create({ data: { email: "s1", name: "小王", title: "", role: "SALES", password: "x" } })).id;
  mocks.user = { ...mocks.user, id: 我 };
  await prisma.entMember.create({ data: { userId: 我, bizRole: "sales" } });
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 我, contacts: { create: { name: "联系人甲" } } } })).id;
  项目 = (await prisma.project.create({ data: { name: "项目", customerId: 客户, ownerId: 我, creatorId: 我, phase: "商机", node: "明确需求" } })).id;
});

it("客户上记沟通带待办和计划：同号两次各一份", async () => {
  const 记 = (content: string) => saveFollowUp({
    提交号: "abcdefgh-1", customerId: 客户, projectId: 项目, type: "PHONE", content, status: "已完成", occurredAt: 时(),
    附带: { tasks: [{ title: "发样品" }], plan: { subject: "回访", plannedAt: 时(), method: "电话沟通" } },
  });
  const 一 = await 记("聊了报价和交期");
  const 二 = await 记("聊了报价和交期");
  expect(一).toMatchObject({ ok: true });
  expect(二).toMatchObject({ ok: true, id: (一 as { id: string }).id, 已认回: true });
  expect(await 份数()).toEqual([1, 1, 1, 0]);
  expect(await 记("改过的内容，同一个号")).toMatchObject({ ok: false });
});

it("待办、计划自己的回应丢了：同号两次各一份；同时到的两次也只一份", async () => {
  const 待办 = () => saveTask({ 提交号: "abcdefgh-t0", customerId: 客户, title: "发样品" });
  const 日 = 时();
  const 计划 = () => savePlan({ 提交号: "abcdefgh-p", customerId: 客户, subject: "回访", plannedAt: 日, method: "电话沟通" });
  for (const 做 of [待办, 计划]) {
    expect(await Promise.all([做(), 做()])).toMatchObject([{ ok: true }, { ok: true }]);
    expect(await 做()).toMatchObject({ ok: true });
  }
  expect(await 份数()).toEqual([0, 1, 1, 0]);
});

it("项目上记沟通带卡点：同号两次沟通、卡点各一份；阶段变了照认", async () => {
  const 记 = (阶段: string) => 记项目沟通Action(项目, { 提交号: "abcdefgh-2", type: "PHONE", content: "聊了报价和交期", occurredAt: 时(), 下一步: "发报价", 阶段 },
    { type: "重要卡点", impact: "项目暂停", reasons: ["blkr-0"] });
  const 一 = await 记("商机");
  expect(一).toMatchObject({ ok: true });
  expect(await 记("线索")).toMatchObject({ ok: true, 已认回: true });
  const [沟通, , , 卡点] = await 份数();
  expect([沟通, 卡点]).toEqual([1, 1]);
});
