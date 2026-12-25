/**
 * T-1153 第 11 条：限线的人问客户 / 项目，X³ 答案末尾固定说别线公海没算进来；按名字没查到说「你看得到的范围里没有」。
 * 只看问法和这个人限不限线，别线到底有没有这位，回的话一字不差。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t1153n-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => 登录.user, requireUser: async () => 登录.user }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

const model = vi.hoisted(() => ({ calls: [] as { name: string; args: unknown }[], answer: "", n: 0 }));
vi.mock("@/lib/llm", () => ({
  buildSystemPrompt: () => "只基于数据回答",
  chatMessagesJSON: async () => ({ final: true }),
  chatTools: async () => {
    model.n += 1;
    const next = model.calls.shift();
    return { text: "", toolCalls: next ? [{ id: `c${model.n}`, function: { name: next.name, arguments: JSON.stringify(next.args) } }] : [] };
  },
  chatTextStream: async (_m: unknown, _o: unknown, token: (t: string) => void) => { token(model.answer); return model.answer; },
}));

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { TOOL_MAP, type ToolContext } from "@/lib/agent/tools";
import { runAgent } from "@/lib/agent/run";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 按名字对上 } from "@/lib/agent/pool-line-note";
// 写字面值，不从实现里引：旧代码上跑得出真红
const 别线公海没算句 = "别的业务线在公海的项目没有算进来。", 别线客户没算句 = "别的业务线在公海的客户没有算进来。";
const 别线客户项目没算句 = "别的业务线在公海的客户和项目没有算进来。", 别线没找到句 = "你看得到的范围里没有；别的业务线公海里的不在内。";

const 老板 = "t1153n_boss", 内销 = "t1153n_in";
const b = { ...DEFAULT_BUSINESS, projectMode: true };
const ctx = (id: string): ToolContext => ({ userId: id, userName: id, b, recordOffset: 0, proposals: [], 问题: "帮我看看" });
const 设开关 = async (on: boolean | null) => {
  const { setSetting, invalidateSettingsCache } = await import("@/lib/settings");
  if (on === null) await raw.setting.deleteMany({ where: { key: "enterprise.pool_by_line.on" } });
  else await setSetting("enterprise.pool_by_line.on", on);
  invalidateSettingsCache();
};
const 跑 = (id: string, 工具: string, args: Record<string, unknown>) => { 登录.user = { ...登录.user, id }; return 以谁的身份(id, () => TOOL_MAP.get(工具)!.run(args, ctx(id))); };
async function 问(id: string, 调: { name: string; args: unknown }[], answer = "一共 1 个。") {
  model.calls = [...调]; model.answer = answer; 登录.user = { ...登录.user, id };
  return (await 以谁的身份(id, () => runAgent({ question: "帮我看看", 原话: "帮我看看", user: { id, name: id }, b }))).text;
}
const 尾句们 = [别线公海没算句, 别线客户没算句, 别线客户项目没算句, 别线没找到句];
const 出现 = (s: string) => 尾句们.map((x) => s.split(x).length - 1).reduce((a, c) => a + c, 0);
let 别线: string;

async function 建(name: string, bizLine: string, school: string) {
  const c = await raw.customer.create({ data: { name, phone: "", bizLine, school, followStatus: "已试听", salesOwnerId: 老板 } });
  await raw.customerPool.create({ data: { customerId: c.id } });
  await raw.project.create({ data: { name: `${name}项目`, customerId: c.id, ownerId: 老板, creatorId: 老板, phase: "线索", node: "潜客培育", pooledAt: new Date() } });
  return c.id;
}
const 删别线 = async () => {
  await raw.project.deleteMany({ where: { customerId: 别线 } });
  await raw.customerPool.deleteMany({ where: { customerId: 别线 } });
  await raw.customer.delete({ where: { id: 别线 } });
};

const 基 = new Date("2000-05-20T04:00:00Z");
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(基);
  process.env.CRM_ENTERPRISE = "1"; process.env.AGENT_INTENTS = "0";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["ProjectNodeLog", "ProjectMember", "Project", "FollowUp", "Contract", "CustomerPool", "AuditLog", "EntMember"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.user.create({ data: { id: 内销, email: `${内销}@x.com`, name: 内销, password: "x", role: "SALES" } });
  await raw.user.create({ data: { id: 老板, email: `${老板}@x.com`, name: 老板, password: "x", role: "ADMIN" } });
  await raw.entMember.createMany({ data: [{ userId: 内销, line: "内贸" }, { userId: 老板, bizRole: "director" }] });
  await 建("测乙本线", "内贸", "本线学校");
});
beforeEach(async () => {
  process.env.CRM_ENTERPRISE = "1"; await 设开关(true);
  if (!(await raw.customer.findFirst({ where: { name: "测甲别线" } }))) 别线 = await 建("测甲别线", "外贸", "别线学校ZZ");
  忘掉企业版范围();
});
afterAll(async () => { vi.useRealTimers(); await 设开关(null); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });

const 问法 = [
  ["客户·问数", { name: "query_metric", args: { metric: "customers_count" } }, 别线客户没算句],
  ["客户·列公海带条件", { name: "search_customers", args: { scope: "pool", followStatus: "已试听" } }, 别线客户没算句],
  ["客户·公海表", { name: "query_records", args: { 表: "公海", 只计数: true } }, 别线客户没算句],
  ["客户·按名字 search_customers", { name: "search_customers", args: { scope: "pool", query: "查无此名" } }, 别线没找到句],
  ["客户·按名字 默认只查我的", { name: "search_customers", args: { query: "查无此名" } }, 别线没找到句],
  ["客户·按名字 find_person", { name: "find_person", args: { name: "查无此名" } }, 别线没找到句],
  ["客户·按名字 get_customer", { name: "get_customer", args: { name: "查无此名" } }, 别线没找到句],
  ["客户·按名字 query_records", { name: "query_records", args: { 表: "客户", 条件: [{ 字段: "姓名", 运算: "包含", 值: "查无此名" }] } }, 别线没找到句],
  ["项目·问数", { name: "query_metric", args: { metric: "contract_count" } }, 别线公海没算句],
  ["项目·列表", { name: "list_projects", args: { pooled: true, phase: "线索" } }, 别线公海没算句],
  ["项目·项目表", { name: "query_records", args: { 表: "项目", 只计数: true } }, 别线公海没算句],
  ["项目·按名字 list_projects", { name: "list_projects", args: { keyword: "查无此名" } }, 别线没找到句],
  ["项目·按名字 公海", { name: "list_projects", args: { keyword: "查无此名", pooled: true } }, 别线没找到句],
  ["项目·按名字 项目表", { name: "query_records", args: { 表: "项目", 条件: [{ 字段: "项目名", 运算: "包含", 值: "查无此名" }] } }, 别线没找到句],
] as const;

describe("T-1153 第 11 条：别线公海没算进来的固定句", () => {
  it.each(问法)("限线的人 %s：末尾固定一句", async (_n, 调, 句) => {
    const 答 = await 问(内销, [调]);
    expect(答).toContain(句);
    expect(出现(答)).toBe(1);
  });
  it.each(问法)("看全部的人 %s：不加", async (_n, 调) => {
    expect(出现(await 问(老板, [调]))).toBe(0);
    expect(JSON.stringify((await 跑(老板, 调.name, 调.args)).data)).not.toMatch(/别线客户说明|别线没找到/);
  });
  it.each(问法)("开关关着 %s：不加", async (_n, 调) => {
    await 设开关(false); 忘掉企业版范围();
    expect(出现(await 问(内销, [调]))).toBe(0);
    expect(JSON.stringify((await 跑(内销, 调.name, 调.args)).data)).not.toMatch(/别线客户说明|别线没找到|别线说明/);
  });
  it("一轮里客户、项目都问到，只说一句；名字找到了不加", async () => {
    const 答 = await 问(内销, [{ name: "query_metric", args: { metric: "customers_count" } }, { name: "query_metric", args: { metric: "contract_count" } }]);
    expect(答).toContain(别线客户项目没算句);
    expect(出现(答)).toBe(1);
    expect(出现(await 问(内销, [{ name: "search_customers", args: { scope: "pool", query: "测乙" } }]))).toBe(0);
    expect(出现(await 问(内销, [{ name: "search_customers", args: { query: "测乙" } }]))).toBe(0); // 我名下没有、本线公海有：不是查无
  });
  it("别线有没有这位，工具结果和回的话一字不差", async () => {
    const 调们 = [
      ...问法.map(([, 调]) => 调),
      { name: "search_customers", args: { scope: "pool", query: "别线学校ZZ" } },
      { name: "find_person", args: { name: "别线学校ZZ" } },
    ];
    const 取 = async () => {
      const 出: string[] = [];
      for (const 调 of 调们) 出.push(JSON.stringify((await 跑(内销, 调.name, 调.args)).data), await 问(内销, [调]));
      return 出;
    };
    const 有 = await 取();
    await 删别线(); 忘掉企业版范围();
    expect(await 取()).toEqual(有);
  });
});

describe("按名字对上：名称 / 简称 / 客户编号", () => {
  const 行 = { name: "测试全称", shortName: null, customerNo: 12 };
  it.each([["全称", true], ["NO.00012", true], ["12", true], ["测试 12", true], ["13", false], ["某学校", false]] as const)("%s → %s", (q, 对) => {
    expect(按名字对上(行, q)).toBe(对);
  });
});
