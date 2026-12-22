/**
 * T-0803 统一出口：别线账号拿任何项目条件去问 AI 工具，别线公海项目的情况变不变、在不在，答案都一个样。
 * 办法：同一问在「项目是 A 样」「项目改成 B 样」「项目没了」三种底下各跑一遍，逐字相等。
 * 另查：先排再取（自己更早写的不被挤掉）、都不显示时说实话、本线和系统管理员看到的不变。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t0803g-"));
  for (const 尾 of ["", "-wal"]) { const f = path.resolve(__dirname, `../prisma/test.db${尾}`); if (fs.existsSync(f)) fs.copyFileSync(f, path.join(dir, `A.db${尾}`)); }
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
const 提示词 = vi.hoisted(() => [] as string[]);
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => 登录.user, requireUser: async () => 登录.user }));
vi.mock("@/lib/llm", async (原) => ({ ...(await 原<object>()), llmEnabled: async () => true, chatJSON: async (p: string) => { 提示词.push(p); throw new Error("测试不出网"); } }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 注入授权读取, 注入开关读取 } from "@/lib/capability";
import { TOOL_MAP, type ToolContext } from "@/lib/agent/tools";
import { 查询表, 关联们, type 表名 } from "@/lib/agent/query";
import { 用到别的项目列 } from "@/lib/enterprise/pool-line-gate";
import { generateBrief } from "@/app/(app)/customers/[id]/ai";
import { 生成战前速览 } from "@/lib/agent/prebrief";
import { resetAiQuota } from "@/lib/ai-quota";

const 此刻 = new Date(1_700_000_000_000); // 注入的固定时钟
const 前 = (分: number) => new Date(此刻.getTime() - 分 * 60_000);
const 老板 = "t0803g_boss", 总管 = "t0803g_dir", 内管 = "t0803g_mgr", 内销 = "t0803g_in", 外销 = "t0803g_out";
const 以 = <T,>(id: string, f: () => Promise<T>) => { 登录.user = { ...登录.user, id, name: id, email: `${id}@x.com`, role: id === 老板 ? "ADMIN" : "SALES" }; return 以谁的身份(id, f); };
const ctx = (id: string): ToolContext => ({ userId: id, userName: id, b: { customer: "客户", brief: "", statusLabels: {}, 术语: {}, projectMode: true } as never, recordOffset: 0, proposals: [] });
type 问 = [工具: string, 参数: Record<string, unknown>];
const 答 = (id: string, [名, 参数]: 问) => 以(id, async () => JSON.stringify(await TOOL_MAP.get(名)!.run(参数, ctx(id))));
const 设开关 = async (on: boolean) => { await setSetting("enterprise.pool_by_line.on", on); await setSetting("enterprise.rule.org_scope", true); invalidateSettingsCache(); 忘掉企业版范围(); };

let 甲: string, 丁: string, 戊: string, 己: string, 池项: string;

const A样 = { phase: "订单", node: "合同签订", result: null, amount: 510001, contractAmount: 510001, currency: "CNY", signDate: 前(60), nextStepAt: 前(90), nextStepText: "下一步WWW", painPoints: "痛点PPP", remark: "备注RRR", expectedDealAt: 前(30), level: "KA级别", ownerId: 外销, updatedAt: 前(20) };
const B样 = { phase: "线索", node: "需求确认", result: "线索流失", amount: 3, contractAmount: null, currency: "USD", signDate: null, nextStepAt: null, nextStepText: null, painPoints: null, remark: null, expectedDealAt: null, level: null, ownerId: 老板, updatedAt: 前(90 * 1440) };
const 变 = async (data: object) => { await raw.project.update({ where: { id: 池项 }, data }); 忘掉企业版范围(); };

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 此刻 });
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: ["*"], 签发时间: 此刻.toISOString() } }) as never);
  注入开关读取(() => true);
  for (const t of ["ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "ProjectMember", "ProjectCustomer", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of [老板, 总管, 内管, 内销, 外销]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: id === 老板 ? "ADMIN" : "SALES" } });
  await raw.entMember.createMany({ data: [
    { userId: 老板, bizRole: "director" }, { userId: 总管, bizRole: "director" }, { userId: 内管, bizRole: "sales_mgr", line: "内贸" },
    { userId: 内销, bizRole: "sales", line: "内贸", managerId: 内管 }, { userId: 外销, bizRole: "sales", line: "外贸" },
  ] });
  const 建客 = async (name: string) => (await raw.customer.create({ data: { name, bizLine: "内贸", phone: "", salesOwnerId: 内销, lastFollowAt: 此刻 } })).id;
  甲 = await 建客("探-甲"); 丁 = await 建客("探-丁"); 戊 = await 建客("探-戊"); 己 = await 建客("探-己");
  const 建项 = async (name: string, customerId: string, ownerId: string, bizLine: string, x: object = {}) => (await raw.project.create({ data: { name, customerId, ownerId, creatorId: ownerId, phase: "商机", node: "需求确认", bizLine, ...x } })).id;
  池项 = await 建项("探-池项", 甲, 外销, "外贸", { pooledAt: 前(10), ...A样 });
  await 建项("探-我项", 甲, 内销, "内贸", { amount: 7 });
  const 本池 = await 建项("探-本池", 甲, 内销, "内贸", { pooledAt: 前(10), ...A样, amount: 510002, contractAmount: 510002, ownerId: 内销 });
  const 丁池 = await 建项("探-丁池", 丁, 外销, "外贸", { pooledAt: 前(10) }), 戊池 = await 建项("探-戊池", 戊, 外销, "外贸", { pooledAt: 前(10) });
  const 记 = async (customerId: string, projectId: string, ownerId: string, content: string, 分: number) => {
    const f = await raw.followUp.create({ data: { customerId, ownerId, type: "PHONE", title: "跟进", content, occurredAt: 前(分) } });
    await raw.followUpProject.create({ data: { followUpId: f.id, projectId, node: "需求确认" } });
  };
  await 记(甲, 池项, 内销, "我在池项上写的MMM", 9);
  await 记(甲, 本池, 内销, "我在本池上写的LLL", 9);
  for (let i = 0; i < 35; i++) { await 记(丁, 丁池, 外销, "同事写的UUU", i + 1); if (i < 3) await 记(戊, 戊池, 外销, "同事写的UUU", i + 1); }
  await 记(丁, 丁池, 内销, "丁上我更早写的EEE", 500);
  for (const projectId of [池项, 本池]) {
    await raw.projectNodeLog.create({ data: { projectId, userId: 外销, kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "合同签订", at: 前(60) } });
    await raw.projectMember.create({ data: { projectId, userId: 老板, inviteStatus: "JOINED" } });
    await raw.entBlocker.create({ data: { code: `B${projectId}`, title: "x", projectId, customerId: 甲, phase: "商机", type: "其它", impact: "高", obstacle: "x", description: "卡点TTT", dueDays: 3, dueAt: 此刻, creatorId: 外销 } });
  }
  await 设开关(true);
});
beforeEach(() => { 提示词.length = 0; process.env.CRM_ENTERPRISE = "1"; 忘掉企业版范围(); });
afterAll(async () => { vi.useRealTimers(); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });

const 名列 = (f: { 列: string }) => f.列 === "name" || f.列 === "id";
/** 项目表上除名字外的每个字段：筛、排、分组、数，都问一遍 */
function 项目字段问法(表: string, 套: (x: object) => object): 问[] {
  const 段 = Object.entries(查询表("项目", ctx(内销).b).字段 as Record<string, { 列: string; 型: string }>).filter(([, f]) => !名列(f));
  return 段.flatMap(([字段, f]): 问[] => {
    // 比的值都是 A 样有、B 样没有的，猜中猜不中要能分得出来
    const 样 = (A样 as Record<string, unknown>)[f.列];
    const 比 = f.型 === "日期" ? { 字段, 运算: "最近天数", 值: 3 } : f.型 === "人" ? { 字段, 运算: "等于", 值: 外销 } : f.型 === "枚举" && typeof 样 === "string" ? { 字段, 运算: "等于", 值: 样 }
      : f.型 === "数字" ? { 字段, 运算: "大于", 值: 500000 } : f.型 === "真假" ? { 字段, 运算: "等于", 值: true } : { 字段, 运算: "非空" };
    return [["query_records", { 表, ...套({ 条件: [比] }) }], ["query_records", { 表, ...套({ 条件: [比] }), 只计数: true }],
      ...(表 === "项目" ? [["query_records", { 表, 排序: { 字段, 降序: true } }], ["query_records", { 表, 分组: 字段 }]] as 问[] : [])];
  });
}

const 挂项目的表 = Object.values(关联们).filter((g) => g.到 === "项目").map((g) => g.从);
const 问法们: Record<string, () => 问[]> = {
  "list_projects 每个参数": () => [{ phase: "订单" }, { phase: "线索" }, { node: "合同签订" }, { result: "全部" }, { result: "线索流失" }, { ownerName: 外销 }, { idleDays: 5 }, { phase: "订单", keyword: "池" }]
    .flatMap((x): 问[] => [["list_projects", { ...x, pooled: true }], ["list_projects", x]]),
  "query_records 项目表每个字段": () => [...项目字段问法("项目", (x) => x), ["query_records", { 表: "项目", 关联: { 路径: "项目.客户", 条件: [{ 字段: "负责人", 运算: "非空" }] } }], ["query_records", { 表: "项目", 只计数: true }]],
  "query_records 跟进记录按项目每个字段": () => 项目字段问法("跟进记录", (x) => ({ 关联: { 路径: "跟进记录.项目", ...x } })),
  "query_records 挂在项目下的每张表": () => 挂项目的表.filter((t) => t !== "跟进记录").flatMap((表): 问[] => [["query_records", { 表 }], ["query_records", { 表, 只计数: true }], ["query_records", { 表, 关联: { 路径: `${表}.项目`, 条件: [{ 字段: "金额", 运算: "大于", 值: 500000 }] } }]]),
  "query_metric 每个指标每种拆法": () => ["contract_amount", "contract_count", "leads_count", "lead_conversion"].flatMap((metric) => [null, "month", "sales", "channel"].map((groupBy): 问 => ["query_metric", { metric, groupBy, listParts: true }])),
  "渠道、盯盘、我的计划、回顾": () => [["list_channels", { sortBy: "签约额" }], ["get_watchlist", { scope: "team" }], ["get_my_plans", {}], ["my_recap", { period: "recent", days: 30 }]],
  "出卡工具按名字找这个项目": () => ["propose_project_node", "propose_project_followup", "propose_blocker_add", "propose_blocker_resolve", "propose_payment_add", "propose_payment_delete", "propose_lead_verify"].map((t): 问 => [t, { project: "探-池项", blocker: "卡点", content: "聊了", amount: 5, reason: "x" }]),
};

describe("一、别线账号带任意项目条件问：项目是什么样、在不在，答案都一样", () => {
  for (const [名, 造] of Object.entries(问法们)) it(名, async () => {
    const 问们 = 造();
    const 跑 = async () => { const 出: string[] = []; for (const id of [内销, 内管]) for (const q of 问们) 出.push(`${id} ${JSON.stringify(q)} ⇒ ${await 答(id, q)}`); return 出; };
    try {
      await 变(A样); const a = await 跑();
      await 变(B样); expect(await 跑()).toEqual(a);
      await 变({ ...A样, deletedAt: 此刻 }); expect(await 跑()).toEqual(a);
      if (!名.startsWith("出卡")) expect(a.join("\n")).not.toContain("探-池项");
      expect(a.join("\n")).not.toMatch(/510001|卡点TTT.*探-池项|我在池项上写的MMM/);
    } finally { await 变({ ...A样, deletedAt: null }); }
  }, 240_000);
  it("问法不是空跑：大半问得出结果，本线公海项目照样查得到", async () => {
    const 们 = await Promise.all(项目字段问法("项目", (x) => x).map((q) => 答(内销, q)));
    expect(们.filter((x) => x.includes("探-本池") || /"总数":[1-9]/.test(x)).length).toBeGreaterThan(们.length / 3);
    expect(await 答(内销, ["query_records", { 表: "跟进记录", 关联: { 路径: "跟进记录.项目", 条件: [{ 字段: "金额", 运算: "大于", 值: 500000 }] } }])).toContain("我在本池上写的LLL");
  }, 120_000);
});

describe("二、名字照给，但不透露有没有结束", () => {
  const 只名: 问[] = [["list_projects", { pooled: true }], ["list_projects", { pooled: true, keyword: "池项" }], ["query_records", { 表: "项目", 条件: [{ 字段: "名称", 运算: "包含", 值: "池项" }] }]];
  it("进行中、已结束都列名字，两种情况逐字相同；get_customer 也一样", async () => {
    const 问们: 问[] = [...只名, ["get_customer", { id: 甲 }], ["search_followups", { query: "写的" }]];
    const 跑 = () => 问们.reduce<Promise<string[]>>(async (p, q) => [...(await p), await 答(内销, q)], Promise.resolve([]));
    try {
      const a = await 跑();
      for (const x of a.slice(0, 4)) expect(x).toContain("探-池项");
      expect(a.join()).not.toMatch(/510001|下一步WWW.*510001|痛点PPP.*池项/);
      await 变(B样); expect(await 跑()).toEqual(a);
    } finally { await 变(A样); }
  });
  it("自己写在别线项目上的：不带项目条件、只按项目名查照给", async () => {
    expect(await 答(内销, ["query_records", { 表: "跟进记录" }])).toContain("我在池项上写的MMM");
    expect(await 答(内销, ["query_records", { 表: "跟进记录", 关联: { 路径: "跟进记录.项目", 条件: [{ 字段: "名称", 运算: "包含", 值: "池项" }] } }])).toContain("我在池项上写的MMM");
  });
  it("本线销售、条线总管理、系统管理员：照列照给金额，和开关关着时逐字相同", async () => {
    const 问们: 问[] = [["list_projects", { pooled: true, phase: "订单" }], ["query_records", { 表: "项目", 条件: [{ 字段: "金额", 运算: "大于", 值: 500000 }] }], ["query_metric", { metric: "contract_amount", listParts: true }], ["get_customer", { id: 甲 }]];
    for (const id of [总管, 老板]) {
      const 跑 = async () => { const 出: string[] = []; for (const q of 问们) 出.push(await 答(id, q)); return 出; };
      const 开 = await 跑();
      expect(开[1], id).toContain("510001"); expect(开[0], id).toContain("探-池项");
      await 设开关(false);
      try { expect(await 跑(), id).toEqual(开); } finally { await 设开关(true); }
    }
    expect(await 答(外销, 问们[1])).toContain("510001");
  });
});

describe("三、先排再取，都不显示时说实话", () => {
  const 实话 = "有跟进，但记在别业务线的公海项目上，内容不显示";
  const 简报 = (id: string, customerId: string) => { 提示词.length = 0; resetAiQuota(); return 以(id, () => generateBrief({ customerId })); };
  const 速览 = (id: string, customerId: string) => { 提示词.length = 0; resetAiQuota(); return 以(id, () => 生成战前速览({ customerId }, id, { 现在: 此刻 })); };
  it("渠道签约、我的回顾：限在一条线的人固定带「别线公海项目不算」，系统管理员和开关关着不带", async () => {
    const 问们: 问[] = [["list_channels", { sortBy: "签约额" }], ["my_recap", { days: 30 }]];
    for (const 问 of 问们) {
      expect(await 答(内销, 问), 问[0]).toContain("别业务线的公海项目不在结果和数字里");
      expect(await 答(老板, 问), 问[0]).not.toContain("别业务线的公海项目");
    }
    await 设开关(false);
    try { for (const 问 of 问们) expect(await 答(内销, 问), 问[0]).not.toContain("别业务线的公海项目"); } finally { await 设开关(true); }
  });
  it("客户页智能总结：同事写的再多，自己更早写的也用得上；全是同事写的说实话；真没有照旧说没有", async () => {
    await 简报(内销, 丁);
    expect(提示词.join()).toContain("丁上我更早写的EEE"); expect(提示词.join()).not.toContain("同事写的UUU");
    expect(JSON.stringify(await 简报(内销, 戊))).toContain(实话); expect(提示词).toEqual([]);
    expect(JSON.stringify(await 简报(内销, 己))).toContain("还没有任何沟通记录");
    await 简报(老板, 戊); expect(提示词.join()).toContain("同事写的UUU");
  });
  it("get_customer：自己更早写的不被挤掉，另说有几条不显示", async () => {
    const x = await 答(内销, ["get_customer", { id: 丁 }]);
    expect(x).toContain("丁上我更早写的EEE"); expect(x).not.toContain("同事写的UUU"); expect(x).toContain("另有 35 条");
    const y = await 答(内销, ["get_customer", { id: 戊 }]);
    expect(y).not.toContain("从未跟进过"); expect(y).toContain("另有 3 条");
    expect(await 答(内销, ["get_customer", { id: 己 }])).toContain("从未跟进过");
  });
  it("战前速览：同上", async () => {
    await 速览(内销, 丁);
    expect(提示词.join()).toContain("丁上我更早写的EEE"); expect(提示词.join()).not.toContain("同事写的UUU");
    expect(JSON.stringify(await 速览(内销, 戊))).toContain(实话);
    expect(JSON.stringify(await 速览(内销, 己))).not.toContain(实话);
  });
});

describe("四、白名单默认是遮", () => {
  it("只认名字和 id；没登记的字段、记沟通时的节点、客户那边绕过去的都算用到别的列", () => {
    expect(用到别的项目列({ OR: [{ name: { contains: "x" } }, { id: { in: ["1"] } }] }, "项目")).toBe(false);
    expect(用到别的项目列({ AND: [{ name: "x" }, { 以后新加的列: 1 }] }, "项目")).toBe(true);
    expect(用到别的项目列({ content: { contains: "x" }, projectNode: { is: { projectId: "1" } } }, "外")).toBe(false);
    expect(用到别的项目列({ projectNode: { is: { node: "合同签订" } } }, "外")).toBe(true);
    expect(用到别的项目列({ projectNode: { is: { project: { is: { AND: [{ amount: { gt: 1 } }] } } } } }, "外")).toBe(true);
    expect(用到别的项目列({ customer: { is: { projects: { some: { phase: "订单" } } } } }, "外")).toBe(true);
  });
  it("挂在项目下的表都在关联里登记了", () => expect(挂项目的表 as 表名[]).toEqual(expect.arrayContaining(["卡点", "节点记录", "项目回款", "提成", "提成分配", "项目成员", "线索验证"])));
});
