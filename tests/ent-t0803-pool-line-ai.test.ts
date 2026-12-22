/**
 * T-0803：沟通、计划挂的项目在别线公海（或项目的客户在别线公海）时，客户页、列表和 AI 取数、智能总结、战前速览、复盘、待办、日历都按同一份判定收：
 * 别人写的不给，自己写的给、号码打码，项目只给名。系统管理员、开关关着照旧。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t0803-"));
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
import { loadCustomerFeed, loadFollowHistory } from "@/app/(app)/customers/[id]/follow-history-actions";
import { generateBrief } from "@/app/(app)/customers/[id]/ai";
import { 列表最近一句们 } from "@/lib/enterprise/customer-follow-feed";
import { 客户名单数据 } from "@/app/(app)/@pane/roster-data";
import { 生成战前速览 } from "@/lib/agent/prebrief";
import { 生成项目复盘卡 } from "@/lib/project/review-card";
import { 复盘待办of } from "@/lib/project/board-todos-db";
import { 取计划页属性 } from "@/app/(app)/follow-ups/plans/load";
import { 读对话 } from "@/app/(app)/dashboard/threads";
import { dayjs } from "@/lib/utils";

const 此刻 = new Date(1_700_000_000_000); // 注入的固定时钟
const 老板 = "t0803_boss", 内管 = "t0803_mgr", 内销 = "t0803_in", 外销 = "t0803_out";
const 登 = (id: string) => { 登录.user = { ...登录.user, id, name: id, email: `${id}@x.com`, role: id === 老板 ? "ADMIN" : "SALES" }; };
const 以 = <T,>(id: string, f: () => Promise<T>) => { 登(id); return 以谁的身份(id, f); };
const 我 = () => 登录.user as never;
const 设开关 = async (on: boolean) => { await setSetting("enterprise.pool_by_line.on", on); await setSetting("enterprise.rule.org_scope", true); invalidateSettingsCache(); 忘掉企业版范围(); };
const 关着 = async <T,>(f: () => Promise<T>) => { await 设开关(false); try { return await f(); } finally { await 设开关(true); } };
const ctx = (id: string): ToolContext => ({ userId: id, userName: id, b: { customer: "客户", brief: "", statusLabels: {}, 术语: {}, projectMode: true } as never, recordOffset: 0, proposals: [] });
const 工具 = (id: string, 名: string, args: Record<string, unknown>) => 以(id, async () => JSON.stringify(await TOOL_MAP.get(名)!.run(args, ctx(id))));

/** 甲 = 自己的客户，名下有别线公海项目；乙 = 自己的客户，被「关联客户」挂到别线公海客户的项目上（项目没进公海）；丙 = 自己的客户，只有同事一条、本线公海项目 */
let 甲: string, 乙: string, 丙: string, 别客: string, 池项: string, 联项: string, 本池: string, 引条: string, 会话: string;
const 别人的 = /同事写的UUU|同事计划SSS|池项下一步WWW|同事记到乙VVV|卡点描述TTT|节点原因RRR/;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 此刻 });
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: ["*"], 签发时间: 此刻.toISOString() } }) as never);
  注入开关读取(() => true);
  for (const t of ["ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "ProjectMember", "ProjectCustomer", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of [老板, 内管, 内销, 外销]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: id === 老板 ? "ADMIN" : "SALES" } });
  await raw.entMember.createMany({ data: [
    { userId: 老板, bizRole: "director" }, { userId: 内管, bizRole: "sales_mgr", line: "内贸" },
    { userId: 内销, bizRole: "sales", line: "内贸", managerId: 内管 }, { userId: 外销, bizRole: "sales", line: "外贸" },
  ] });
  const 建客 = async (name: string, bizLine: string, salesOwnerId: string) => (await raw.customer.create({ data: { name, bizLine, phone: "", salesOwnerId, lastFollowAt: 此刻 } })).id;
  甲 = await 建客("探-甲", "内贸", 内销); 乙 = await 建客("探-乙", "内贸", 内销); 丙 = await 建客("探-丙", "内贸", 内销);
  别客 = await 建客("探-别线客", "外贸", 外销);
  await raw.customerPool.create({ data: { customerId: 别客 } });
  const 建项 = async (name: string, customerId: string, ownerId: string, bizLine: string, x: object = {}) => (await raw.project.create({ data: { name, customerId, ownerId, creatorId: ownerId, phase: "商机", node: "需求确认", bizLine, level: "KA级别", ...x } })).id;
  池项 = await 建项("探-池项", 甲, 外销, "外贸", { pooledAt: 此刻, nextStepAt: 此刻, nextStepText: "池项下一步WWW" });
  联项 = await 建项("探-联项", 别客, 内销, "外贸");
  本池 = await 建项("探-本池", 丙, 外销, "内贸", { pooledAt: 此刻, nextStepAt: 此刻, nextStepText: "本池下一步" });
  await raw.projectCustomer.create({ data: { projectId: 联项, customerId: 乙 } as never });
  const 记 = async (customerId: string, projectId: string, ownerId: string, content: string, 分前: number, 标题 = "跟进") => {
    const f = await raw.followUp.create({ data: { customerId, ownerId, type: "PHONE", title: 标题, content, occurredAt: new Date(此刻.getTime() - 分前 * 60_000) } });
    await raw.followUpProject.create({ data: { followUpId: f.id, projectId, node: "需求确认" } });
    return f.id;
  };
  await 记(甲, 池项, 内销, "我写的 13911112222", 9, "约了 13911112222");
  引条 = await 记(甲, 池项, 外销, "同事写的UUU", 5);
  await 记(乙, 联项, 内销, "我记到乙 13911113333", 9);
  await 记(乙, 联项, 外销, "同事记到乙VVV", 5);
  await 记(丙, 本池, 外销, "同事在本线写的", 5);
  await raw.followPlan.create({ data: { customerId: 甲, projectId: 池项, ownerId: 内管, subject: "同事计划SSS", plannedAt: new Date(此刻.getTime() - 3 * 86400e3) } });
  await raw.projectNodeLog.create({ data: { projectId: 池项, userId: 外销, fromPhase: "商机", toPhase: "商机", toNode: "需求确认", reason: "节点原因RRR", at: 此刻 } });
  await raw.entBlocker.create({ data: { code: "T0803", title: "x", projectId: 池项, customerId: 甲, phase: "商机", type: "其它", impact: "高", obstacle: "x", description: "卡点描述TTT", dueDays: 3, dueAt: 此刻, creatorId: 外销 } });
  会话 = (await raw.aiConversation.create({ data: { title: "旧对话", ownerId: 内销, messages: { create: { role: "assistant", text: "答", createdAt: 此刻, refs: JSON.stringify({ records: [{ n: 1, id: 引条, date: "01-01", label: "电话", excerpt: "同事写的UUU" }] }) } } } })).id;
  await 设开关(true);
});
beforeEach(() => { 提示词.length = 0; process.env.CRM_ENTERPRISE = "1"; 忘掉企业版范围(); });
afterAll(async () => { vi.useRealTimers(); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });

describe("一、关联客户、老数据：项目的客户在别线公海也算别线", () => {
  const 页 = async (id: string) => JSON.stringify([await 以(id, () => loadCustomerFeed(乙)), await 以(id, () => loadFollowHistory(乙))]);
  it("客户页沟通：同事写的不给，自己写的给、打码；系统管理员、开关关着照给", async () => {
    const x = await 页(内销);
    expect(x).not.toContain("同事记到乙VVV");
    expect(x).toContain("我记到乙 139****3333");
    expect(await 页(老板)).toContain("同事记到乙VVV");
    expect(await 关着(() => 页(内销))).toContain("同事记到乙VVV");
  });
  it("列表、中栏名单的「最近一句」同一把尺", async () => {
    const 句 = async (id: string) => [
      (await 以(id, () => 列表最近一句们(我(), [甲, 乙, 丙].map((c) => ({ id: c, lastFollowAt: 此刻 })), true)))[乙],
      (await 以(id, () => 客户名单数据())).data.rows.find((r) => r.id === 乙)?.lastNote ?? undefined,
    ];
    expect(await 句(内销)).toEqual([undefined, undefined]);
    expect(await 句(老板)).toEqual(["同事记到乙VVV", "同事记到乙VVV"]);
    expect(await 关着(() => 句(内销))).toEqual(["同事记到乙VVV", "同事记到乙VVV"]);
  });
});

describe("二、X³ 取数", () => {
  it("get_customer：别线公海项目只给名，同事的沟通、计划、下一步不给，自己写的打码；本线照给", async () => {
    const x = await 工具(内销, "get_customer", { id: 甲 });
    expect(x).not.toMatch(别人的);
    expect(x).toContain("探-池项"); expect(x).toContain("我写的 139****2222"); expect(x).not.toContain("KA级别");
    expect(await 工具(内销, "get_customer", { id: 乙 })).not.toMatch(别人的);
    const 丙的 = await 工具(内销, "get_customer", { id: 丙 });
    expect(丙的).toContain("本池下一步"); expect(丙的).toContain("同事在本线写的");
    for (const r of [await 工具(老板, "get_customer", { id: 甲 }), await 关着(() => 工具(内销, "get_customer", { id: 甲 }))]) for (const w of ["同事写的UUU", "同事计划SSS", "池项下一步WWW"]) expect(r).toContain(w);
  });
  it("list_projects 公海：别线的只给名、不计数；本线照给", async () => {
    const r = JSON.parse(await 工具(内销, "list_projects", { pooled: true })) as { data: { 总数: number; 项目: Record<string, unknown>[] } };
    expect(Object.keys(r.data.项目.find((p) => p.id === 池项)!).sort()).toEqual(["id", "名称", "客户", "说明"].sort());
    expect(r.data.项目.find((p) => p.id === 本池)).toMatchObject({ 下一步: "本池下一步", 阶段: "商机" });
    expect(r.data.总数).toBe(1);
    expect(await 关着(() => 工具(内销, "list_projects", { pooled: true }))).toContain("池项下一步WWW");
  });
  it("search_followups、query_records：同事写的搜不到、不计数，自己写的打码；项目只给名，卡点、节点记录不给", async () => {
    expect(await 工具(内销, "search_followups", { keyword: "写的" })).not.toMatch(别人的);
    expect(await 工具(内销, "search_followups", { keyword: "我写的" })).toContain("139****2222");
    const 查 = (id: string, 表: string) => 工具(id, "query_records", { 表 });
    const 沟通 = await 查(内销, "跟进记录");
    expect(沟通).not.toMatch(别人的); expect(沟通).toContain("139****2222"); expect(沟通).toContain("同事在本线写的");
    for (const 表 of ["项目", "卡点", "节点记录", "跟进计划"]) {
      expect(await 查(内销, 表), 表).not.toMatch(别人的);
      expect(await 查(老板, 表), 表).toMatch(别人的);
      expect(await 关着(() => 查(内销, 表)), 表).toMatch(别人的);
    }
    expect(await 查(内销, "项目")).toContain("探-池项");
  });
  it("my_recap：自己写在别线公海项目上的打码", async () => {
    const x = await 工具(内销, "my_recap", { period: "recent", days: 7 });
    expect(x).toContain("约了 139****2222");
    expect(await 关着(() => 工具(内销, "my_recap", { period: "recent", days: 7 }))).toContain("约了 13911112222");
  });
  it("盯盘（团队）：同事挂在别线公海项目上的计划不给主题；系统管理员、开关关着照给", async () => {
    expect(await 工具(内销, "get_watchlist", { scope: "team" })).not.toMatch(别人的);
    expect(await 工具(老板, "get_watchlist", { scope: "team" })).toContain("同事计划SSS");
    expect(await 关着(() => 工具(内销, "get_watchlist", { scope: "team" }))).toContain("同事计划SSS");
  });
  it("旧对话的引用卡：重开时按现在的判定收", async () => {
    const 引 = async (id: string) => JSON.stringify((await 以(id, () => 读对话(会话)))!.messages[0].refs);
    expect(await 引(内销)).toContain("无权限"); expect(await 引(内销)).not.toMatch(别人的);
    expect(await 关着(() => 引(内销))).toContain("同事写的UUU");
  });
});

describe("三、智能总结、战前速览、复盘", () => {
  const 送 = async (id: string, f: () => Promise<unknown>) => { 提示词.length = 0; const r = await 以(id, f); return { r, 词: 提示词.join("\n") }; };
  it("客户智能总结：同事写的、同事计划不进提示词，自己写的打码；开关关着照旧", async () => {
    const { 词 } = await 送(内销, () => generateBrief({ customerId: 甲 }));
    expect(词).toContain("我写的 139****2222"); expect(词).not.toMatch(别人的);
    const 关 = (await 关着(() => 送(内销, () => generateBrief({ customerId: 甲 })))).词;
    expect(关).toContain("同事写的UUU"); expect(关).toContain("同事计划SSS");
  });
  it("战前速览：按客户进不带同事写的；按别线公海项目进拒绝、不问模型", async () => {
    const { 词 } = await 送(内销, () => 生成战前速览({ customerId: 甲 }, 内销));
    expect(词).toContain("我写的"); expect(词).not.toMatch(别人的);
    expect(await 送(内销, () => 生成战前速览({ projectId: 池项 }, 内销))).toMatchObject({ r: { ok: false }, 词: "" });
  });
  it("复盘卡：别线公海项目拒绝、不问模型；系统管理员照出", async () => {
    expect(await 送(内销, () => 生成项目复盘卡(池项, 内销))).toMatchObject({ r: { ok: false }, 词: "" });
    expect((await 送(老板, () => 生成项目复盘卡(池项, 老板))).词).toContain("同事写的UUU");
  });
});

describe("四、待办、日历", () => {
  it("首页待办：同事挂在别线公海项目上的计划只留行，带出来的项目不给级别", async () => {
    const 行 = async (id: string) => (await 以(id, () => 复盘待办of(undefined, { now: dayjs(此刻), 我: 我() }))).行.find((r) => r.customerId === 甲)!;
    expect(await 行(内销)).toMatchObject({ 内容: "别业务线的公海客户，内容不显示", projectLevel: null });
    expect(await 行(老板)).toMatchObject({ 内容: "同事计划SSS", projectLevel: "KA级别" });
    expect(await 关着(() => 行(内销))).toMatchObject({ 内容: "同事计划SSS", projectLevel: "KA级别" });
  });
  it("计划页：行还在、主题不给；公海项目的下一步本来就不进日历", async () => {
    const 页 = (id: string) => 以(id, () => 取计划页属性(我(), { scope: "all" }));
    const 他 = await 页(内销);
    expect(他.plans.map((p) => p.subject)).toEqual(["别业务线的公海客户，内容不显示"]);
    expect(JSON.stringify(他)).not.toMatch(别人的);
    expect((await 页(老板)).plans.map((p) => p.subject)).toEqual(["同事计划SSS"]);
    expect((await 关着(() => 页(内销))).plans.map((p) => p.subject)).toEqual(["同事计划SSS"]);
  });
});
