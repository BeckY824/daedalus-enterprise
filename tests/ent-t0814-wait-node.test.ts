/**
 * T-0814：等模型的时候项目节点被动过（往前、退回都算），自动填只填字段、不推进。走真的推进逻辑，数据全是编的。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "销售甲", email: "jia", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => true, chatJSON: async () => { await 等模型时(); return { 建议: [{ 键: "priceSense", 值: "价格认可", 来源: "价格也能接受" }] }; } }));
let 等模型时: () => Promise<void> = async () => {};

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 as 开关 } from "@/lib/enterprise/rules";
import { saveFollowUp } from "@/app/(app)/customers/[id]/actions";
import { 记项目沟通 } from "@/lib/project/db";
import { POST } from "@/app/api/profile-suggest/route";

const 内容 = "电话聊了预算，价格也能接受";
let 客户 = "", 项目 = "";

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(1_700_000_000_000);
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true });
  await setSetting(开关.按组织看客户.key, true);
  await setSetting("orgRules", { ...默认组织规则, 节点推进: { 开: true, 必填: { 痛点挖掘: ["预算能力"], 方案敲定: ["价格感知"] } } });
  const u = await prisma.user.create({ data: { email: "jia@x", name: "销售甲", title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
  mocks.user = { ...mocks.user, id: u.id };
  忘掉企业版范围();
  客户 = (await prisma.customer.create({ data: { name: "编的客户", phone: "", salesOwnerId: u.id, contacts: { create: { name: "编的联系人" } } } })).id;
  项目 = (await prisma.project.create({ data: { name: "编的项目", customerId: 客户, ownerId: u.id, creatorId: u.id, phase: "商机", node: "痛点挖掘", budgetLevel: "预算充足" } })).id;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });

const 读 = () => prisma.project.findUniqueOrThrow({ where: { id: 项目 }, select: { node: true, priceSense: true } });
const 推记号数 = () => prisma.auditLog.count({ where: { entity: "FollowUp", action: "ai_profile_push" } });
const 项目页记 = () => 以谁的身份(mocks.user.id, () => 记项目沟通({ id: mocks.user.id, role: "SALES" }, 项目, { type: "PHONE", content: 内容, occurredAt: new Date().toISOString(), 阶段: "商机" }));
const 客户页记 = () => 以谁的身份(mocks.user.id, () => saveFollowUp({ customerId: 客户, projectId: 项目, type: "PHONE", title: "", content: 内容, status: "已完成", occurredAt: new Date().toISOString() }));
const 自动填 = async (followUpId: string) => {
  const res = await 以谁的身份(mocks.user.id, () => POST(new Request("http://x/api/profile-suggest", { method: "POST", body: JSON.stringify({ projectId: 项目, followUpId }) })));
  return (await res.json()) as { 已填?: { 项目名: string; 可撤: boolean; 推进?: string; 节点变了?: true } };
};

it("等模型时本人点了完成节点：只填不推，回执可撤", async () => {
  await prisma.project.update({ where: { id: 项目 }, data: { budgetLevel: null } });
  const r = (await 项目页记()) as unknown as { followUpId: string };
  等模型时 = async () => { await prisma.project.update({ where: { id: 项目 }, data: { node: "方案敲定" } }); };
  const 填 = await 自动填(r.followUpId);
  expect(await 读()).toEqual({ node: "方案敲定", priceSense: "价格认可" });
  expect(填.已填).toMatchObject({ 可撤: true, 节点变了: true });
  expect(填.已填?.推进).toBeUndefined();
});

it("等模型时节点退回了一步：只填不推", async () => {
  await prisma.project.update({ where: { id: 项目 }, data: { node: "方案敲定" } });
  const r = (await 项目页记()) as unknown as { followUpId: string };
  expect((await 读()).node).toBe("方案敲定");
  等模型时 = async () => { await prisma.project.update({ where: { id: 项目 }, data: { node: "痛点挖掘" } }); };
  const 填 = await 自动填(r.followUpId);
  expect(await 读()).toEqual({ node: "痛点挖掘", priceSense: "价格认可" });
  expect(填.已填).toMatchObject({ 可撤: true, 节点变了: true });
});
