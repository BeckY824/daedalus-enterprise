/** T-1426：项目页记沟通带提交号，服务端只记一条、卡点只发一次（服务端逻辑沿用 T-1218） */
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
import { 记项目沟通Action } from "@/app/(app)/projects/actions";

let 客户: string, 项目: string;
const 时 = () => "2008-03-08T02:00:00.000Z";
const 份数 = async () => [await prisma.followUp.count(), await prisma.entBlocker.count()];

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  const 我 = (await prisma.user.create({ data: { email: "s1", name: "小王", title: "", role: "SALES", password: "x" } })).id;
  mocks.user = { ...mocks.user, id: 我 };
  await prisma.entMember.create({ data: { userId: 我, bizRole: "sales" } });
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 我, contacts: { create: { name: "联系人甲" } } } })).id;
  项目 = (await prisma.project.create({ data: { name: "项目", customerId: 客户, ownerId: 我, creatorId: 我, phase: "商机", node: "明确需求" } })).id;
});

const 记 = (提交号: string, content = "聊了报价和交期") => 记项目沟通Action(项目, { 提交号, type: "PHONE", content, occurredAt: 时(), 下一步: "发报价", 阶段: "商机" },
  { type: "重要卡点", impact: "项目暂停", reasons: ["blkr-0"] });

it("同一提交号先后两次：沟通一条、卡点只发一次；换号记第二条", async () => {
  expect(await 记("abcdefgh-a")).toMatchObject({ ok: true });
  expect(await 记("abcdefgh-a")).toMatchObject({ ok: true, 已认回: true });
  expect(await 份数()).toEqual([1, 1]);
  expect(await 记("abcdefgh-b", "改过的内容")).toMatchObject({ ok: true });
  expect((await 份数())[0]).toBe(2);
});

it("同一提交号同时到两次（连点）：沟通一条、卡点一次", async () => {
  const 回 = await Promise.all([记("abcdefgh-c"), 记("abcdefgh-c")]);
  // 后到的那次要么认回，要么回「还在办」，不会记第二条
  expect(回.filter((r) => r.ok).length).toBeGreaterThanOrEqual(1);
  for (const r of 回) if (!r.ok) expect(r).toMatchObject({ error: expect.stringContaining("还在处理") });
  expect(await 份数()).toEqual([1, 1]);
});
