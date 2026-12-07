/**
 * 客户转给新负责人后，同事留下的不挂项目的待办 / 计划对客户负责人藏起——除客户页外的几处出口也同口径（审后必改）：
 * 签约弹窗（listContractLinks）、AI 通用查数「任务」表、AI 简报 prompt、客户页待办行的「可操作」；saveContract 兜底过滤要说一句。
 * 真库、真组织架构；时间 = Date.now() 基准 + 偏移，不写死日期。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({
  user: null as unknown as { id: string; name: string; email: string; role: string; title: string; avatar: null },
  prompts: [] as string[],
}));
const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-todo-hide-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: () => { throw new Error("REDIRECT"); } }));
vi.mock("@/lib/llm", async (orig) => ({
  ...(await orig<typeof import("@/lib/llm")>()),
  llmEnabled: async () => true,
  chatJSON: async (prompt: string) => { mocks.prompts.push(prompt); return { story: "x", current: "y", talkingPoints: ["z"], risks: [] }; },
}));
// 企业版只用项目下 saveContract 整个被「老入口」挡住；兜底过滤要单独验，这里只放开这一道挡，其余（企业版只用项目 / 同事待办挡）用真的
vi.mock("@/lib/enterprise/project-only", async (orig) => ({ ...(await orig<typeof import("@/lib/enterprise/project-only")>()), 只用项目挡老入口: async () => null }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 跨客户待办可见条件 } from "@/lib/enterprise/customer-follow-feed";
import { listContractLinks, saveContract } from "@/app/(app)/customers/actions";
import { generateBrief } from "@/app/(app)/customers/[id]/ai";

const 销售A = "thd_a";
const 销售B = "thd_b";
const 销管 = "thd_mgr";
const 总管 = "thd_boss";
const 角色: Record<string, string> = { [销售A]: "SALES", [销售B]: "SALES", [销管]: "SALES", [总管]: "ADMIN" };
let 甲: string;
let A待办: string;
let B待办: string;
const 基准 = Date.now();

const 以 = <T,>(id: string, fn: () => Promise<T>): Promise<T> => {
  mocks.user = { id, name: id, email: `${id}@x.com`, role: 角色[id], title: "", avatar: null };
  忘掉企业版范围();
  return 以谁的身份(id, fn);
};

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntFollowUpMeta", "EntBlocker", "FollowUpProject", "ProjectMember", "ProjectContact", "ProjectCustomer", "ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractMoney", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of Object.keys(角色)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: 角色[id] } });
  await raw.entMember.createMany({ data: [
    { userId: 销管, bizRole: "sales_mgr" },
    { userId: 销售A, bizRole: "sales", managerId: 销管 },
    { userId: 销售B, bizRole: "sales", managerId: 销管 },
    { userId: 总管, bizRole: "director" },
  ] });
  甲 = (await raw.customer.create({ data: { name: "QA-待办同藏客户甲", phone: "13800002704", salesOwnerId: 销售A } })).id;
  A待办 = (await raw.task.create({ data: { customerId: 甲, ownerId: 销售A, title: "标题-A自己的待办", dueAt: new Date(基准 + 864e5) } })).id;
  B待办 = (await raw.task.create({ data: { customerId: 甲, ownerId: 销售B, title: "标题-同事B的待办", dueAt: new Date(基准 + 864e5) } })).id;
  await raw.followPlan.create({ data: { customerId: 甲, ownerId: 销售A, subject: "标题-A自己的计划", method: "PHONE", plannedAt: new Date(基准 + 864e5) } });
  await raw.followPlan.create({ data: { customerId: 甲, ownerId: 销售B, subject: "标题-同事B的计划", method: "PHONE", plannedAt: new Date(基准 + 2 * 864e5) } });
  await raw.followUp.create({ data: { customerId: 甲, ownerId: 销售A, type: "PHONE", title: "聊过", content: "聊过一次", occurredAt: new Date(基准 - 864e5) } });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  忘掉企业版范围();
});
beforeEach(() => {
  process.env.CRM_ENTERPRISE = "1";
  忘掉企业版范围();
});
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("签约弹窗 listContractLinks", () => {
  it("客户负责人 A：只列自己的待办 / 计划，同事 B 的不出现；列出的待办都能真正完成", async () => {
    const r = await 以(销售A, () => listContractLinks(甲));
    expect(r.待办.map((t) => t.title)).toEqual(["标题-A自己的待办"]);
    expect(r.计划.map((p) => p.subject)).toEqual(["标题-A自己的计划"]);
    const { 同事待办挡 } = await import("@/lib/enterprise/plan-project-guard");
    for (const t of r.待办) expect(await 以(销售A, () => 同事待办挡({ id: 销售A, role: "SALES" }, t.id))).toBeNull();
  });
  it("总管理（系统管理员）放行：待办计划全列", async () => {
    const r = await 以(总管, () => listContractLinks(甲));
    expect(r.待办.map((t) => t.title).sort()).toEqual(["标题-A自己的待办", "标题-同事B的待办"]);
    expect(r.计划).toHaveLength(2);
  });
  it("同事 B（不是客户负责人）：待办只列自己的", async () => {
    const r = await 以(销售B, () => listContractLinks(甲));
    expect(r.待办.map((t) => t.title)).toEqual(["标题-同事B的待办"]);
  });
  it("saveContract 兜底：硬塞同事待办 id 不动它，返回里说「没动 1 条」", async () => {
    const r = await 以(销售A, () => saveContract({ customerId: 甲, amount: 1234, signedAt: new Date(基准), remark: null, 联动: { 赢单: [], 完成计划: [], 完成待办: [A待办, B待办] } }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.联动).toMatchObject({ 完成待办: 1, 未动待办: 1 });
    expect((await raw.task.findUnique({ where: { id: B待办 } }))?.done).toBe(false);
    expect((await raw.task.findUnique({ where: { id: A待办 } }))?.done).toBe(true);
    await raw.task.update({ where: { id: A待办 }, data: { done: false, doneAt: null } });
  });
  it("saveContract 兜底：勾同事计划，库里仍未完成、返回 未动计划=1；自己的计划照完成", async () => {
    const A计划 = (await raw.followPlan.findFirstOrThrow({ where: { customerId: 甲, ownerId: 销售A } })).id;
    const B计划 = (await raw.followPlan.findFirstOrThrow({ where: { customerId: 甲, ownerId: 销售B } })).id;
    const r = await 以(销售A, () => saveContract({ customerId: 甲, amount: 2345, signedAt: new Date(基准), remark: null, 联动: { 赢单: [], 完成计划: [A计划, B计划], 完成待办: [] } }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.联动).toMatchObject({ 完成计划: 1, 未动计划: 1 });
    expect((await raw.followPlan.findUnique({ where: { id: B计划 } }))?.done).toBe(false);
    expect((await raw.followPlan.findUnique({ where: { id: A计划 } }))?.done).toBe(true);
    expect(await raw.auditLog.count({ where: { entity: "FollowPlan", entityId: B计划 } })).toBe(0);
    await raw.followPlan.update({ where: { id: A计划 }, data: { done: false, doneAt: null } });
  });
  it("saveContract 兜底：系统管理员放行同事计划", async () => {
    const B计划 = (await raw.followPlan.findFirstOrThrow({ where: { customerId: 甲, ownerId: 销售B } })).id;
    const r = await 以(总管, () => saveContract({ customerId: 甲, amount: 3456, signedAt: new Date(基准), remark: null, 联动: { 赢单: [], 完成计划: [B计划], 完成待办: [] } }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.联动?.未动计划).toBeUndefined();
    expect((await raw.followPlan.findUnique({ where: { id: B计划 } }))?.done).toBe(true);
    await raw.followPlan.update({ where: { id: B计划 }, data: { done: false, doneAt: null } });
  });
});

describe("AI 通用查数「任务」表", () => {
  const 查 = async (id: string) => {
    const 条件 = await 以(id, () => 跨客户待办可见条件({ id, role: 角色[id] }));
    const 行 = await raw.task.findMany({ where: { customerId: 甲, ...(条件 ? { AND: [条件] } : {}) } });
    return 行.map((t) => t.title);
  };
  it("客户负责人 A 查不到同事待办标题；系统管理员全给", async () => {
    expect(await 查(销售A)).toEqual(["标题-A自己的待办"]);
    expect((await 查(总管)).sort()).toEqual(["标题-A自己的待办", "标题-同事B的待办"]);
  });
  it("接线：工具对「任务」表套同一条件，计数 / 分组 / 取行共用 where", () => {
    const src = fs.readFileSync(path.resolve(__dirname, "../src/lib/agent/tools.ts"), "utf8");
    expect(src).toContain('规格.表 === "任务"');
    expect(src).toContain("跨客户待办可见条件(await 读我(ctx.userId))");
  });
});

describe("AI 简报 prompt", () => {
  it("客户负责人 A 生成简报：prompt 里没有同事 B 的待办 / 计划标题，自己的有", async () => {
    mocks.prompts.length = 0;
    await 以(销售A, () => generateBrief({ customerId: 甲 }));
    expect(mocks.prompts).toHaveLength(1);
    const p = mocks.prompts[0];
    expect(p).toContain("标题-A自己的待办");
    expect(p).not.toContain("标题-同事B的待办");
    expect(p).not.toContain("标题-同事B的计划");
  });
  it("总管理（系统管理员）不藏：同事待办照进 prompt", async () => {
    mocks.prompts.length = 0;
    await 以(总管, () => generateBrief({ customerId: 甲 }));
    expect(mocks.prompts[0]).toContain("标题-同事B的待办");
  });
});

describe("客户页待办行「可操作」", () => {
  it("page 给别人的待办标 可操作（本人 / 系统管理员可操作）；RecordView 勾选框禁用、删除收起", () => {
    const dir = path.resolve(__dirname, "../src/app/(app)/customers/[id]");
    expect(fs.readFileSync(path.join(dir, "page.tsx"), "utf8")).toContain("{ 他人: true, 可操作: 我是系统管理员 }");
    const rv = fs.readFileSync(path.join(dir, "RecordView.tsx"), "utf8");
    expect(rv).toContain("disabled={只读 || t.可操作 === false}");
    expect(rv).toContain("{!只读 && t.可操作 !== false && (");
  });
});
