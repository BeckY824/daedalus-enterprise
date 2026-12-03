/**
 * 公海里名字整串是号码的，按手机规则打码；领回（不在公海）的原样。
 * 每条都是「公海打码、负责人名下原样」。号码是编的。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "x", email: "x@local", role: "SALES", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 读公海页 } from "@/lib/enterprise/unified-pool-db";
import { 客户行字段, 成列表行 } from "@/app/(app)/customers/query";
import { 读取完整导出批次 } from "@/app/(app)/customers/export-action";
import { 全局搜索 } from "@/app/(app)/global-search";
import { 我的异议 } from "@/lib/enterprise/objection";
import { 待我裁定 } from "@/lib/enterprise/objection-judge";
import { 合并预览 } from "@/lib/enterprise/customer-merge";
import { 公海客户要先领取 } from "@/lib/enterprise/pool-customer-guard";
import { TOOL_MAP, type ToolContext } from "@/lib/agent/tools";
import { 找人详 } from "@/lib/agent/find-name";

const 池名 = "10000000001";
const 自名 = "10000000002";
const 项名 = "10000000003";
const 常名 = "海客甲";
const 码 = (s: string) => `${s.slice(0, 3)}****${s.slice(-4)}`;

type 人 = { id: string; name: string; role: string };
async function 造人(key: string, 业务: { bizRole: string; managerId?: string; line?: string }): Promise<人> {
  const u = await raw.user.create({ data: { email: `${key}@e772.test`, name: key, title: "", role: "SALES", password: "x", active: true } });
  await raw.entMember.create({ data: { userId: u.id, ...业务 } });
  return { id: u.id, name: key, role: "SALES" };
}
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; };
const ctx = (u: 人): ToolContext => ({
  userId: u.id, userName: u.name, recordOffset: 0, proposals: [],
  b: { customer: "客户", brief: "", statusLabels: {}, 术语: {}, projectMode: true } as never,
});
const 全文 = (r: { summary: string; data: unknown }) => `${r.summary}\n${JSON.stringify(r.data)}`;

let 总管: 人, 线总管: 人, 组长: 人, 销售: 人, 接手: 人;

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await prisma.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  总管 = await 造人("boss772", { bizRole: "director" });
  线总管 = await 造人("line772", { bizRole: "director", line: "内贸" });
  组长 = await 造人("lead772", { bizRole: "sales_mgr", line: "内贸" });
  销售 = await 造人("sales772", { bizRole: "sales", managerId: 组长.id, line: "内贸" });
  接手 = await 造人("take772", { bizRole: "sales", managerId: 组长.id, line: "内贸" });
  await raw.customer.create({ data: { id: "e772pool", name: 池名, phone: "", salesOwnerId: 销售.id, followStatus: "待跟进", bizLine: "内贸", school: "甲校" } });
  await raw.customerPool.create({ data: { customerId: "e772pool", reason: "手动", at: new Date(Date.UTC(2026, 9, 1)) } });
  await raw.customer.create({ data: { id: "e772own", name: 自名, phone: "", salesOwnerId: 销售.id, followStatus: "待跟进", bizLine: "内贸", school: "乙校" } });
  await raw.customer.create({ data: { id: "e772plain", name: 常名, phone: "", salesOwnerId: 销售.id, followStatus: "待跟进", bizLine: "内贸" } });
  await raw.customerPool.create({ data: { customerId: "e772plain", reason: "手动", at: new Date(Date.UTC(2026, 9, 2)) } });
  await raw.project.create({ data: { name: 项名, customerId: "e772pool", ownerId: 销售.id, creatorId: 销售.id, phase: "线索" } });
  await raw.contact.create({ data: { name: "联系甲", phone: "10000000009", customerId: "e772pool", isPrimary: true } });
  await raw.contact.create({ data: { name: "联系乙", phone: "10000000008", customerId: "e772own", isPrimary: true } });
  const 截止 = new Date("2027-06-01T00:00:00Z");
  await raw.entTransferObjection.create({
    data: {
      ownerLogId: "e772-log-pool", customerId: "e772pool", kind: "客户", targetKey: "customer", targetName: 池名,
      objectorUserId: 销售.id, operatorUserId: 组长.id, toOwnerId: 接手.id, status: "待裁定", expiresAt: 截止, reason: "在跟", submittedAt: new Date(),
    },
  });
  await raw.entTransferObjection.create({
    data: {
      ownerLogId: "e772-log-own", customerId: "e772own", kind: "客户", targetKey: "customer", targetName: 自名,
      objectorUserId: 销售.id, operatorUserId: 组长.id, toOwnerId: 销售.id, status: "待裁定", expiresAt: 截止, reason: "在跟", submittedAt: new Date(),
    },
  });
  await raw.followUp.create({ data: { type: "OTHER", title: "回访", content: "聊过", customerId: "e772pool", ownerId: 销售.id } });
  await raw.followUp.create({ data: { type: "OTHER", title: "回访", content: "聊过", customerId: "e772own", ownerId: 销售.id } });
  忘掉企业版范围();
}, 120_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  忘掉企业版范围();
  await prisma.$disconnect();
});

async function 列表行(id: string) {
  const r = await raw.customer.findUniqueOrThrow({ where: { id }, select: 客户行字段 });
  return 成列表行(r, (p) => p);
}

describe("公海号码型客户名", () => {
  it("公海列表：公海打码，正常名字不动；用原号仍搜得到，搜出来仍是打码", async () => {
    当(总管);
    const d = await 以谁的身份(总管.id, () => 读公海页(总管, {}, 1, 50));
    const 池 = d.行.find((r) => r.customerId === "e772pool")!;
    const 常 = d.行.find((r) => r.customerId === "e772plain")!;
    expect(池.客户名).toBe(码(池名));
    expect(池.项目名).toBe(码(项名));
    expect(常.客户名).toBe(常名);
    expect(JSON.stringify(d)).not.toContain(池名);
    expect(JSON.stringify(d)).not.toContain(项名);
    const 搜 = await 以谁的身份(总管.id, () => 读公海页(总管, { keyword: 池名 }, 1, 20));
    expect(搜.行.some((r) => r.customerId === "e772pool")).toBe(true);
    expect(JSON.stringify(搜.行)).not.toContain(池名);
    expect(JSON.stringify(搜.行)).toContain(码(池名));
  });

  it("客户列表和导出：公海打码，自己名下原样", async () => {
    const 池 = await 列表行("e772pool");
    const 自 = await 列表行("e772own");
    expect(池.name).toBe(码(池名));
    expect(自.name).toBe(自名);
    当(总管);
    const 截止 = new Date().toISOString();
    const 公海客户 = await 以谁的身份(总管.id, () => 读取完整导出批次({ pool: "1" }, 截止, "客户"));
    const 名下客户 = await 以谁的身份(总管.id, () => 读取完整导出批次({}, 截止, "客户"));
    const 公海跟进 = await 以谁的身份(总管.id, () => 读取完整导出批次({ pool: "1" }, 截止, "跟进"));
    const 名下跟进 = await 以谁的身份(总管.id, () => 读取完整导出批次({}, 截止, "跟进"));
    const 公海客户文 = JSON.stringify(公海客户);
    const 名下客户文 = JSON.stringify(名下客户);
    const 公海跟进文 = JSON.stringify(公海跟进);
    const 名下跟进文 = JSON.stringify(名下跟进);
    expect(公海客户文).toContain(码(池名));
    expect(公海客户文).toContain(常名);
    expect(公海客户文).not.toContain(池名);
    expect(名下客户文).toContain(自名);
    expect(名下客户文).not.toContain(池名);
    expect(公海跟进文).toContain(码(池名));
    expect(公海跟进文).not.toContain(池名);
    expect(名下跟进文).toContain(自名);
    expect(名下跟进文).not.toContain(池名);
  });

  it("异议页和裁定列表：公海对象打码，自己名下原样", async () => {
    const 我的 = await 以谁的身份(销售.id, () => 我的异议(销售.id));
    const 已提 = 我的.已提;
    expect(已提.find((r) => r.对象 === 码(池名) || r.对象 === 池名)?.对象).toBe(码(池名));
    expect(已提.some((r) => r.对象 === 自名)).toBe(true);
    expect(JSON.stringify(已提)).not.toContain(池名);
    当(线总管);
    const 待裁 = await 以谁的身份(线总管.id, () => 待我裁定(线总管.id));
    const 文 = JSON.stringify(待裁);
    expect(待裁.some((r) => r.对象 === 码(池名) && r.客户名 === 码(池名))).toBe(true);
    expect(待裁.some((r) => r.对象 === 自名 && r.客户名 === 自名)).toBe(true);
    expect(文).not.toContain(池名);
  });

  it("合并预览：在公海的那一侧打码，不在公海的原样", async () => {
    当(总管);
    const 预览 = await 以谁的身份(总管.id, () => 合并预览(prisma, "e772pool", "e772own", 总管));
    const 名称 = 预览.并排.find((g) => g.格 === "客户名称")!;
    expect(名称.留下).toBe(码(池名));
    expect(名称.并掉).toBe(自名);
  });

  it("全局搜索：公海名字打码，自己名下原样", async () => {
    当(总管);
    const 池 = await 以谁的身份(总管.id, () => 全局搜索(池名));
    const 自 = await 以谁的身份(总管.id, () => 全局搜索(自名));
    expect(池.客户.some((c) => c.id === "e772pool" && c.name === 码(池名))).toBe(true);
    expect(JSON.stringify(池)).not.toContain(池名);
    expect(自.客户.some((c) => c.id === "e772own" && c.name === 自名)).toBe(true);
  });

  it("AI 查公海：公海打码，自己名下原样", async () => {
    当(总管);
    const 搜 = await 以谁的身份(总管.id, () => TOOL_MAP.get("search_customers")!.run({ query: "甲校", scope: "pool" }, ctx(总管)));
    const 档 = await 以谁的身份(总管.id, () => TOOL_MAP.get("get_customer")!.run({ id: "e772pool" }, ctx(总管)));
    const 自档 = await 以谁的身份(销售.id, () => TOOL_MAP.get("get_customer")!.run({ id: "e772own" }, ctx(销售)));
    const 项目表 = await 以谁的身份(总管.id, () => TOOL_MAP.get("query_records")!.run({ 表: "项目", 条件: [{ 字段: "项目名称", 运算: "包含", 值: "1000" }] }, ctx(总管)));
    const 名下表 = await 以谁的身份(销售.id, () => TOOL_MAP.get("query_records")!.run({ 表: "客户", 条件: [{ 字段: "姓名", 运算: "包含", 值: "1000" }] }, ctx(销售)));
    const 列项 = await 以谁的身份(总管.id, () => TOOL_MAP.get("list_projects")!.run({ keyword: 项名 }, ctx(总管)));
    const 找池 = await 以谁的身份(总管.id, () => 找人详("10000000009", (p) => p, (v) => v, 总管.id));
    const 找自 = await 以谁的身份(销售.id, () => 找人详("10000000008", (p) => p, (v) => v, 销售.id));
    const 搜文 = 全文(搜);
    const 档文 = 全文(档);
    const 项目文 = 全文(项目表);
    const 名下文 = 全文(名下表);
    const 列文 = JSON.stringify((列项 as { data?: { 项目?: unknown } }).data?.项目 ?? 列项);
    expect(搜文).toContain(码(池名));
    expect(搜文).not.toContain(池名);
    expect(档文).toContain(码(池名));
    expect(档文).toContain(码(项名));
    expect(档文).not.toContain(池名);
    expect(档文).not.toContain(项名);
    expect(全文(自档)).toContain(自名);
    expect(项目文).toContain(码(池名));
    expect(项目文).toContain(码(项名));
    expect(项目文).not.toContain(池名);
    expect(项目文).not.toContain(项名);
    expect(名下文).toContain(自名);
    expect(名下文).not.toContain(池名);
    expect(列文).toContain(码(池名));
    expect(列文).toContain(码(项名));
    expect(列文).not.toContain(池名);
    expect(列文).not.toContain(项名);
    expect(JSON.stringify(找池)).toContain(码(池名));
    expect(JSON.stringify(找池)).not.toContain(池名);
    expect(JSON.stringify(找自)).toContain(自名);
  });

  it("先领取提示：只在公海才回名字，回的是打码", async () => {
    const 池 = await 公海客户要先领取(prisma, "e772pool");
    const 自 = await 公海客户要先领取(prisma, "e772own");
    expect(池).toEqual({ 客户名: 码(池名) });
    expect(自).toBeNull();
  });
});
