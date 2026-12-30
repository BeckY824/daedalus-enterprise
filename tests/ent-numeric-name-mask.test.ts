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
import { 号码型名打码 } from "@/lib/pool-phone-mask";
import ContactsPage from "@/app/(app)/contacts/page";
import { 复盘沟通of } from "@/packs/board/lib/review-tabs-db";
import { 关键词分页 } from "@/app/(app)/customers/query";
import { 项目写工具 } from "@/lib/agent/project-tools";
import { 搜项目联系人 } from "@/app/(app)/projects/relate-actions";
import { 搜客户, 取客户选项, 取客户近况 } from "@/app/(app)/customers/[id]/pick";

const 池名 = "10000000001";
const 自名 = "10000000002";
const 项名 = "10000000003";
const 常名 = "海客甲";
const 码 = (s: string) => 号码型名打码(s) as string;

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
  const 项 = await raw.project.create({ data: { name: 项名, customerId: "e772pool", ownerId: 销售.id, creatorId: 销售.id, phase: "线索" } });
  const 沟通 = await raw.followUp.create({ data: { type: "OTHER", title: "池上沟通", content: "池上聊", customerId: "e772pool", ownerId: 销售.id } });
  await raw.followUpProject.create({ data: { followUpId: 沟通.id, projectId: 项.id, node: "潜客培育" } });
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
    const 项目表 = await 以谁的身份(总管.id, () => TOOL_MAP.get("query_records")!.run({ 表: "项目", 条件: [{ 字段: "项目名称", 运算: "包含", 值: 项名 }] }, ctx(总管)));
    const 项目片 = await 以谁的身份(总管.id, () => TOOL_MAP.get("query_records")!.run({ 表: "项目", 条件: [{ 字段: "项目名称", 运算: "包含", 值: "1000" }] }, ctx(总管)));
    const 名下表 = await 以谁的身份(销售.id, () => TOOL_MAP.get("query_records")!.run({ 表: "客户", 条件: [{ 字段: "姓名", 运算: "包含", 值: "1000" }] }, ctx(销售)));
    const 列项 = await 以谁的身份(总管.id, () => TOOL_MAP.get("list_projects")!.run({ keyword: 项名 }, ctx(总管)));
    const 找池 = await 以谁的身份(总管.id, () => 找人详("10000000009", (p) => p, (v) => v, 总管.id));
    const 找自 = await 以谁的身份(销售.id, () => 找人详("10000000008", (p) => p, (v) => v, 销售.id));
    const 结果文 = (r: { data?: { 结果?: unknown } }) => JSON.stringify(r.data?.结果 ?? []);
    const 搜文 = JSON.stringify((搜 as { data?: { customers?: unknown } }).data?.customers ?? []);
    const 档文 = 全文(档);
    const 项目文 = 结果文(项目表 as { data?: { 结果?: unknown } });
    const 片段文 = 结果文(项目片 as { data?: { 结果?: unknown } });
    const 名下文 = 结果文(名下表 as { data?: { 结果?: unknown } });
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
    expect(片段文).not.toContain(项名);
    expect(片段文).not.toContain(码(项名));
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

  it("公海号码型名字只认整号；分组和漏掉的入口也打码", async () => {
    当(总管);
    const 片 = "1000";
    const 公海片 = await 以谁的身份(总管.id, () => 读公海页(总管, { keyword: 片 }, 1, 20));
    expect(公海片.行.some((r) => r.customerId === "e772pool")).toBe(false);
    const 公海整 = await 以谁的身份(总管.id, () => 读公海页(总管, { keyword: 池名 }, 1, 20));
    expect(公海整.行.some((r) => r.customerId === "e772pool")).toBe(true);
    const 正常 = await 以谁的身份(总管.id, () => 读公海页(总管, { keyword: "海客" }, 1, 20));
    expect(正常.行.some((r) => r.customerId === "e772plain")).toBe(true);

    const 列表片 = await 以谁的身份(总管.id, () => 关键词分页({ pool: "1", keyword: 片 }, 1, 20));
    expect(列表片?.ids ?? []).not.toContain("e772pool");
    const 列表整 = await 以谁的身份(总管.id, () => 关键词分页({ pool: "1", keyword: 池名 }, 1, 20));
    expect(列表整?.ids ?? []).toContain("e772pool");
    const 名下片 = await 以谁的身份(销售.id, () => 关键词分页({ keyword: 片 }, 1, 20));
    expect(名下片?.ids ?? []).toContain("e772own");
    expect(名下片?.ids ?? []).not.toContain("e772pool");

    const 全局片 = await 以谁的身份(总管.id, () => 全局搜索(片));
    expect(全局片.客户.some((c) => c.id === "e772pool")).toBe(false);
    expect(JSON.stringify(全局片.项目)).not.toContain(项名);
    expect(JSON.stringify(全局片.项目)).not.toContain(码(项名));
    const 全局整 = await 以谁的身份(总管.id, () => 全局搜索(池名));
    expect(全局整.客户.some((c) => c.id === "e772pool")).toBe(true);

    const 客文 = (r: { data?: { customers?: unknown } }) => JSON.stringify(r.data?.customers ?? []);
    const 搜片 = await 以谁的身份(总管.id, () => TOOL_MAP.get("search_customers")!.run({ query: 片, scope: "pool" }, ctx(总管)));
    expect(客文(搜片 as { data?: { customers?: unknown } })).not.toContain("e772pool");
    const 搜整 = await 以谁的身份(总管.id, () => TOOL_MAP.get("search_customers")!.run({ query: 池名, scope: "pool" }, ctx(总管)));
    const 整文 = 客文(搜整 as { data?: { customers?: unknown } });
    expect(整文).toContain(码(池名));
    expect(整文).not.toContain(池名);

    const 分组 = await 以谁的身份(总管.id, () => TOOL_MAP.get("query_records")!.run({ 表: "项目", 分组: "项目名称" }, ctx(总管)));
    const 分组文 = JSON.stringify((分组 as { data?: { 分组?: unknown } }).data?.分组 ?? []);
    expect(分组文).toContain(码(项名));
    expect(分组文).not.toContain(项名);
    const 组文 = (r: { data?: { 分组?: unknown } }) => JSON.stringify(r.data?.分组 ?? []);
    const 组客 = await 以谁的身份(销售.id, () => TOOL_MAP.get("query_records")!.run({ 表: "客户", 分组: "姓名", 条件: [{ 字段: "姓名", 运算: "包含", 值: 片 }] }, ctx(销售)));
    const 组客文 = 组文(组客 as { data?: { 分组?: unknown } });
    expect(组客文).toContain(自名);
    expect(组客文).not.toContain(码(自名));
    const 组池 = await 以谁的身份(总管.id, () => TOOL_MAP.get("query_records")!.run({ 表: "客户", 分组: "姓名" }, { ...ctx(总管), 页面筛选: { pool: "1" } }));
    const 组池文 = 组文(组池 as { data?: { 分组?: unknown } });
    expect(组池文).toContain(码(池名));
    expect(组池文).toContain(常名);
    expect(组池文).not.toContain(池名);

    const 页 = await 以谁的身份(总管.id, () => ContactsPage({ searchParams: Promise.resolve({}) }));
    const 行 = (页 as unknown as { props: { rows: { customerId: string; customerName: string }[] } }).props.rows;
    expect(行.find((r) => r.customerId === "e772pool")?.customerName).toBe(码(池名));
    expect(行.find((r) => r.customerId === "e772own")?.customerName).toBe(自名);

    const 复盘 = await 以谁的身份(总管.id, () => 复盘沟通of(undefined, { 段: "all" }));
    const 池沟通 = 复盘.行.find((r) => r.客户 === 码(池名) || r.客户 === 池名);
    expect(池沟通?.客户).toBe(码(池名));
    expect(池沟通?.项目).toBe(码(项名));
  });

  it("先领取提示：只在公海才回名字，回的是打码", async () => {
    const 池 = await 公海客户要先领取(prisma, "e772pool");
    const 自 = await 公海客户要先领取(prisma, "e772own");
    expect(池).toEqual({ 客户名: 码(池名) });
    expect(自).toBeNull();
  });

  it("get_customer 按名：公海号码名片段不中，整号命中且回话打码", async () => {
    const 号 = "13812345678";
    const id = "e772m";
    await raw.customer.create({ data: { id, name: 号, phone: "", salesOwnerId: 销售.id, followStatus: "待跟进", bizLine: "内贸", school: "甲校" } });
    await raw.customerPool.create({ data: { customerId: id, reason: "手动", at: new Date(Date.UTC(2026, 9, 3)) } });
    try {
      // 原负责人回避看不到自己放进公海的这位；换一位销售来查
      当(接手);
      const 片 = await 以谁的身份(接手.id, () => TOOL_MAP.get("get_customer")!.run({ name: "1381" }, ctx(接手)));
      const 片文 = 全文(片);
      expect(片文).not.toContain(号);
      expect(片文).not.toContain(id);
      const 整 = await 以谁的身份(接手.id, () => TOOL_MAP.get("get_customer")!.run({ name: 号 }, ctx(接手)));
      const 整文 = 全文(整);
      expect(整文).toContain(id);
      expect(整文).toContain(码(号));
      expect(整文).not.toContain(号);
    } finally {
      await raw.customerPool.deleteMany({ where: { customerId: id } });
      await raw.customer.deleteMany({ where: { id } });
    }
  });

  it("公海客户改档案或改状态不出卡，回话里没有原号", async () => {
    const 号 = "13812345678";
    const id = "e772m";
    await raw.customer.create({ data: { id, name: 号, phone: "", salesOwnerId: 销售.id, followStatus: "待跟进", bizLine: "内贸", school: "甲校" } });
    await raw.customerPool.create({ data: { customerId: id, reason: "手动", at: new Date(Date.UTC(2026, 9, 3)) } });
    try {
      当(接手);
      const 改上下文 = ctx(接手);
      const 改 = await 以谁的身份(接手.id, () => TOOL_MAP.get("propose_customer_update")!.run({ id, changes: { school: "乙校" }, reason: "人说的" }, 改上下文));
      const 改文 = 全文(改);
      expect(改上下文.proposals).toHaveLength(0);
      expect(改文).toContain("先领取");
      expect(改文).not.toContain(号);
      const 态上下文 = ctx(接手);
      const 态 = await 以谁的身份(接手.id, () => TOOL_MAP.get("propose_status_change")!.run({ id, to: "意向较高", reason: "人说的" }, 态上下文));
      const 态文 = 全文(态);
      expect(态上下文.proposals).toHaveLength(0);
      expect(态文).toContain("先领取");
      expect(态文).not.toContain(号);
      const 自上下文 = ctx(销售);
      const 自 = await 以谁的身份(销售.id, () => TOOL_MAP.get("propose_customer_update")!.run({ id: "e772own", changes: { school: "乙校" }, reason: "人说的" }, 自上下文));
      expect(自上下文.proposals).toHaveLength(1);
      expect(全文(自)).toContain(自名);
    } finally {
      await raw.customerPool.deleteMany({ where: { customerId: id } });
      await raw.customer.deleteMany({ where: { id } });
    }
  });

  it("片段搜不中公海号码名，整号才中，回话和候选都打码", async () => {
    // 总管看得到公海（原负责人回避挡的是名下那位销售，不是这道打码）
    当(总管);
    const 片 = "1000";
    const 尾片 = "0001";
    const 写 = new Map(项目写工具.map((t) => [t.name, t]));
    const 跑 = (名: string, a: Record<string, unknown>) => 以谁的身份(总管.id, () => 写.get(名)!.run(a, ctx(总管)));
    const 联系行 = async (keyword: string) => {
      const 页 = await 以谁的身份(总管.id, () => ContactsPage({ searchParams: Promise.resolve({ keyword }) }));
      return (页 as unknown as { props: { rows: { customerId: string; customerName: string }[] } }).props.rows;
    };

    const 片行 = await 联系行(尾片);
    expect(片行.some((r) => r.customerId === "e772pool")).toBe(false);
    expect(片行.map((r) => r.customerName).join("\n")).not.toContain(池名);
    const 整行 = await 联系行(池名);
    expect(整行.find((r) => r.customerId === "e772pool")?.customerName).toBe(码(池名));
    const 名下行 = await 联系行(片);
    expect(名下行.some((r) => r.customerId === "e772own")).toBe(true);
    expect(名下行.some((r) => r.customerId === "e772pool")).toBe(false);

    const 项 = await raw.project.findFirst({ where: { customerId: "e772pool" }, select: { id: true } });
    const 片人 = await 以谁的身份(总管.id, () => 搜项目联系人(项!.id, 片));
    expect(片人.some((r) => r.名.includes("联系甲"))).toBe(false);
    expect(JSON.stringify(片人)).not.toContain(池名);
    const 整人 = await 以谁的身份(总管.id, () => 搜项目联系人(项!.id, 池名));
    expect(整人.some((r) => r.名.startsWith(码(池名)))).toBe(true);
    expect(JSON.stringify(整人)).not.toContain(池名);
    const 空人 = await 以谁的身份(总管.id, () => 搜项目联系人(项!.id, ""));
    expect(空人.some((r) => r.名.startsWith(码(池名)))).toBe(true);
    expect(JSON.stringify(空人)).not.toContain(池名);

    const 校 = await 以谁的身份(总管.id, () => 搜客户("甲校"));
    expect(校.find((c) => c.id === "e772pool")?.name).toBe(码(池名));
    expect(JSON.stringify(校)).not.toContain(池名);
    expect((await 以谁的身份(总管.id, () => 取客户选项("e772pool")))?.name).toBe(码(池名));
    expect((await 以谁的身份(总管.id, () => 取客户选项("e772own")))?.name).toBe(自名);
    const 近 = await 以谁的身份(总管.id, () => 取客户近况("e772pool"));
    expect(近?.name).toBe(码(池名));
    expect(JSON.stringify(近)).not.toContain(池名);

    const 跟片 = await 跑("propose_project_followup", { project: 片, content: "电话聊了排期", 下一步: "下周再报价", reason: "人说的" });
    expect(全文(跟片 as { summary: string; data: unknown })).not.toContain(池名);
    expect(全文(跟片 as { summary: string; data: unknown })).not.toContain(项名);
    const 跟项 = await 跑("propose_project_followup", { project: 项名, content: "电话聊了排期", 下一步: "下周再报价", reason: "人说的" });
    const 跟项文 = 全文(跟项 as { summary: string; data: unknown });
    expect(跟项文).toContain(码(项名));
    expect(跟项文).not.toContain(项名);
    expect(跟项文).not.toContain(池名);
    const 跟客 = await 跑("propose_project_followup", { project: 池名, content: "电话聊了排期", 下一步: "下周再报价", reason: "人说的" });
    const 跟客文 = 全文(跟客 as { summary: string; data: unknown });
    expect(跟客文).toContain(码(项名));
    expect(跟客文).not.toContain(池名);
    expect(跟客文).not.toContain(项名);

    const 删片 = await 跑("propose_customer_delete", { customer: 片, reason: "人说的" });
    const 删片文 = 全文(删片 as { summary: string; data: unknown });
    expect(删片文).not.toContain(池名);
    expect(删片文).not.toContain("e772pool");
    const 删整 = await 跑("propose_customer_delete", { customer: 池名, reason: "人说的" });
    const 删整文 = 全文(删整 as { summary: string; data: unknown });
    expect(删整文).toContain(码(池名));
    expect(删整文).not.toContain(池名);

    const 改片 = await 跑("propose_contact_update", { contact: "联系甲", customer: 片, 改: [{ field: "职位", value: "顾问" }], reason: "人说的" });
    expect(全文(改片 as { summary: string; data: unknown })).not.toContain(池名);
    const 改自 = await 跑("propose_contact_update", { contact: "联系乙", customer: 片, 改: [{ field: "职位", value: "顾问" }], reason: "人说的" });
    const 改自文 = 全文(改自 as { summary: string; data: unknown });
    expect(改自文).toContain("联系乙");
    expect(改自文).not.toContain(池名);
    const 改整 = await 跑("propose_contact_update", { contact: "联系甲", customer: 池名, 改: [{ field: "职位", value: "顾问" }], reason: "人说的" });
    const 改整文 = 全文(改整 as { summary: string; data: unknown });
    expect(改整文).toContain("联系甲");
    expect(改整文).not.toContain(池名);
  });
});
