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
import { 生成项目复盘卡 } from "@/packs/board/lib/review-card";
import { 复盘待办of } from "@/packs/board/lib/board-todos-db";
import { 取计划页属性 } from "@/app/(app)/follow-ups/plans/load";
import { 读对话 } from "@/app/(app)/dashboard/threads";
import { dayjs } from "@/lib/utils";
import { draftWakeup } from "@/app/(app)/dashboard/ai";
import { draftInvite } from "@/packs/channels/ui/ai";
import { 取客户近况 } from "@/app/(app)/customers/[id]/pick";
import CustomerPage from "@/app/(app)/customers/[id]/page";
import { 到期提醒扫一遍 } from "@/lib/enterprise/due-notice";
import { calendarDay } from "@/lib/schedule-date";
import { resetAiQuota } from "@/lib/ai-quota";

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
    expect(Object.keys(r.data.项目.find((p) => p.id === 池项)!).sort()).toEqual(["id", "名称", "说明"].sort());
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

/** 审出的 8 处漏口。造数放在这一段里，不影响上面各段的条数 */
describe("五、话术、近况、建议卡、客户页计划、钱和成员、逾期提醒、按主题查计划", () => {
  const 送 = async (id: string, f: () => Promise<unknown>) => { 提示词.length = 0; resetAiQuota(); await 以(id, f); return 提示词.join("\n"); };
  const 遮句 = "别业务线的公海客户，内容不显示";
  let 在推: string;
  const 昨 = new Date(此刻.getTime() - 86400e3);

  beforeAll(async () => {
    在推 = (await raw.project.create({ data: { name: "探-在推", customerId: 甲, ownerId: 内销, creatorId: 内销, phase: "订单", node: "合同签订", bizLine: "内贸" } })).id;
    await raw.project.update({ where: { id: 池项 }, data: { phase: "订单", node: "节点名QQQ" } });
    await raw.project.update({ where: { id: 本池 }, data: { phase: "订单" } });
    // 池项的旧负责人改成内销名下的提成关系：直属上级（内管）、负责人都有「能看提成」，只剩别线这一层在拦
    await raw.project.update({ where: { id: 池项 }, data: { ownerId: 内销 } });
    await raw.project.update({ where: { id: 本池 }, data: { ownerId: 内销 } });
    let 序 = 0;
    for (const projectId of [池项, 本池, 在推]) {
      const n = ++序;
      await raw.entProjectPayment.create({ data: { projectId, paidAt: 此刻, currency: "CNY", amount: 70000 + n } });
      await raw.entCommission.create({ data: { projectId, basePrice: 80000 + n } });
      await raw.entCommissionSplit.create({ data: { projectId, userId: 外销, percent: 30 + n, setById: 老板 } });
      await raw.projectMember.create({ data: { projectId, userId: 外销 } });
    }
    await raw.entBlocker.create({ data: { code: "T0803B", title: "x", projectId: 本池, customerId: 丙, phase: "商机", type: "其它", impact: "高", obstacle: "x", description: "卡点描述本线", dueDays: 3, dueAt: 此刻, creatorId: 外销 } });
    const 排 = (ownerId: string, projectId: string | null, customerId: string, subject: string) => raw.followPlan.create({ data: { customerId, projectId, ownerId, subject, plannedAt: 昨, plannedOn: calendarDay(昨) } });
    await 排(外销, 池项, 甲, "同事计划SSS"); // 甲的负责人是内销
    await 排(内销, 池项, 甲, "我的计划MMM");
    await 排(外销, 本池, 丙, "本线计划LLL");
    忘掉企业版范围();
  });

  it("唤醒、转介绍话术：同事写的不进提示词，自己写的打码；本线的、系统管理员、开关关着照给", async () => {
    for (const 起草 of [(customerId: string) => draftWakeup({ customerId, reason: "久未联系" }), (customerId: string) => draftInvite({ customerId })]) {
      const 词 = await 送(内销, () => 起草(甲));
      expect(词).not.toMatch(别人的); expect(词).toContain("我写的 139****2222");
      expect(await 送(内销, () => 起草(丙))).toContain("同事在本线写的");
      expect(await 送(老板, () => 起草(甲))).toContain("同事写的UUU");
      expect(await 关着(() => 送(内销, () => 起草(甲)))).toContain("同事写的UUU");
    }
  });

  it("挑客户带出的「上次跟进」：最近那条是同事写的不给、改给自己更早写的，本线的、系统管理员、开关关着照给；自己写的给、打码", async () => {
    const 上次 = async (id: string, c: string) => (await 以(id, () => 取客户近况(c)))?.上次跟进?.content ?? null;
    expect(await 上次(内销, 甲)).toBe("我写的 139****2222");
    expect(await 上次(内销, 丙)).toBe("同事在本线写的");
    expect(await 上次(老板, 甲)).toBe("同事写的UUU");
    expect(await 关着(() => 上次(内销, 甲))).toBe("同事写的UUU");
    await raw.followUp.update({ where: { id: 引条 }, data: { ownerId: 内销, content: "改成我写的 13911114444" } });
    try { expect(await 上次(内销, 甲)).toBe("改成我写的 139****4444"); } finally { await raw.followUp.update({ where: { id: 引条 }, data: { ownerId: 外销, content: "同事写的UUU" } }); }
  });

  it("建议卡：别线公海项目的节点、回款、卡点都不进卡；本线的、自己在推的、系统管理员、开关关着照给", async () => {
    const 卡 = (id: string, 名: string, args: Record<string, unknown>) => 以(id, async () => { const c = ctx(id); const r = await TOOL_MAP.get(名)!.run({ reason: "测试", ...args }, c); return JSON.stringify([r, c.proposals]); });
    expect(await 卡(内销, "propose_payment_delete", { project: "探-池项" })).not.toContain("70001");
    expect(await 卡(内销, "propose_payment_delete", { project: "探-本池" })).toContain("70002");
    expect(await 卡(内销, "propose_payment_delete", { project: "探-在推" })).toContain("70003");
    // 按客户名找到好几个：候选说明里带阶段·节点
    const 加 = await 卡(内销, "propose_payment_add", { project: "探-甲", amount: 1 });
    expect(加).toContain("探-在推"); expect(加).not.toContain("节点名QQQ");
    for (const args of [{ blocker: "描述TTT" }, { project: "探-池项" }]) {
      expect(await 卡(内销, "propose_blocker_resolve", args)).not.toMatch(/T0803\b/);
      expect(await 卡(老板, "propose_blocker_resolve", args)).toMatch(/T0803\b/);
    }
    expect(await 卡(内销, "propose_blocker_resolve", { blocker: "描述本线" })).toContain("T0803B");
    for (const r of [await 卡(老板, "propose_payment_delete", { project: "探-池项" }), await 关着(() => 卡(内销, "propose_payment_delete", { project: "探-池项" }))]) expect(r).toContain("70001");
  });

  it("客户页计划：同事挂在别线公海项目上的只遮主题、行还在；自己的、本线的、系统管理员、开关关着照给", async () => {
    type 计 = { id: string; subject: string };
    const 页 = async (id: string, c: string) => {
      const x = (await 以(id, () => CustomerPage({ params: Promise.resolve({ id: c }), searchParams: Promise.resolve({}) } as never))) as unknown as { props: { plan: 计 | null; 待办计划: 计[] } };
      return { 首: x.props.plan?.subject, 全: x.props.待办计划.map((p) => p.subject).sort() };
    };
    expect(await 页(内销, 甲)).toEqual({ 首: 遮句, 全: [遮句, 遮句, "我的计划MMM"].sort() });
    expect((await 页(内销, 丙)).全).toEqual(["本线计划LLL"]);
    const 全给 = { 首: "同事计划SSS", 全: ["同事计划SSS", "同事计划SSS", "我的计划MMM"].sort() };
    expect(await 页(老板, 甲)).toEqual(全给);
    expect(await 关着(() => 页(内销, 甲))).toEqual(全给);
  });

  it("query_records 回款、提成、提成分配、项目成员：别线公海项目的不给、不计数，「没算出来的提成」也不列；本线、在推、系统管理员、开关关着照给", async () => {
    const 查 = (id: string, 表: string) => 工具(id, "query_records", { 表 });
    for (const 表 of ["项目回款", "提成", "提成分配", "项目成员"]) {
      const 他 = await 查(内销, 表);
      expect(他, 表).not.toContain("探-池项"); expect(他, 表).toContain("探-本池"); expect(他, 表).toContain("探-在推");
      expect((JSON.parse(他) as { data: { 总数: number } }).data.总数, 表).toBe(2);
      expect(await 查(老板, 表), 表).toContain("探-池项");
      expect(await 关着(() => 查(内销, 表)), 表).toContain("探-池项");
    }
    const 没算 = async (id: string) => JSON.stringify((JSON.parse(await 查(id, "提成")) as { data: Record<string, unknown> }).data.提成没算出来的项目);
    expect(await 没算(内销)).not.toContain("探-池项"); expect(await 没算(内销)).toContain("探-本池");
    expect(await 没算(老板)).toContain("探-池项");
  });

  it("query_records 跟进计划按主题分组、筛、排：同事挂在别线公海项目上的不在里面；自己的、本线的、系统管理员、开关关着照给", async () => {
    const 查 = (id: string, x: object) => 工具(id, "query_records", { 表: "跟进计划", ...x });
    const 组 = { 分组: "主题" }, 筛 = { 条件: [{ 字段: "主题", 比较: "包含", 值: "同事计划" }] }, 排 = { 排序: { 字段: "主题", 方向: "升" } };
    for (const x of [组, 排]) { const r = await 查(内销, x); expect(r).not.toMatch(别人的); expect(r).toContain("我的计划MMM"); expect(r).toContain("本线计划LLL"); }
    const 数 = async (id: string, x: object) => (JSON.parse(await 查(id, x)) as { data: { 总数: number } }).data.总数;
    // 猜对、猜错都是 0，试不出来；不碰主题时行数照旧（行本来就看得到，只是主题遮着）
    expect(await 数(内销, 筛)).toBe(0);
    expect(await 数(内销, { 条件: [{ 字段: "主题", 比较: "包含", 值: "没这个词" }] })).toBe(0);
    expect(await 数(内销, {})).toBe(4);
    expect(await 查(老板, 组)).toContain("同事计划SSS"); expect(await 数(老板, 筛)).toBe(2);
    expect(await 关着(() => 数(内销, 筛))).toBe(2);
  });

  it("逾期提醒：发给上级的按收件人遮主题，负责人本人、本线的、不限线的上级、开关关着照旧带主题", async () => {
    const 扫 = async () => {
      await raw.entNotice.deleteMany({}); await raw.setting.deleteMany({ where: { key: "entDueNoticeScannedDay" } }); invalidateSettingsCache();
      await 到期提醒扫一遍(new Date(此刻.getTime() + 4 * 3600e3)); // 同一天、过了北京 09:00
      return async (u: string) => (await raw.entNotice.findMany({ where: { userId: u, dedupeKey: { startsWith: "dueitem:overdue:plan:" } } })).map((n) => n.title).sort();
    };
    const 上级 = (managerId: string | null) => raw.entMember.update({ where: { userId: 外销 }, data: { managerId } });
    try {
      await 上级(内管); 忘掉企业版范围();
      let 收 = await 扫();
      expect(await 收(外销)).toEqual(["跟进计划已逾期：同事计划SSS", "跟进计划已逾期：本线计划LLL"].sort());
      expect(await 收(内管)).toEqual(["跟进计划已逾期", "跟进计划已逾期", "跟进计划已逾期：本线计划LLL"].sort());
      expect(JSON.stringify(await raw.entNotice.findMany({ where: { userId: 内管 } }))).not.toMatch(别人的);
      收 = await 关着(扫);
      expect(await 收(内管)).toContain("跟进计划已逾期：同事计划SSS");
      await 上级(老板); 忘掉企业版范围();
      收 = await 扫();
      expect(await 收(老板)).toContain("跟进计划已逾期：同事计划SSS");
    } finally { await 上级(null); 忘掉企业版范围(); }
  });
});

/** 第二轮审出的 3 处。造数也放在这一段里 */
describe("六、按条件查不反推、先排再取、计划太多也查全", () => {
  const 送 = async (id: string, f: () => Promise<unknown>) => { 提示词.length = 0; resetAiQuota(); await 以(id, f); return 提示词.join("\n"); };
  const 实话 = "记在别业务线的公海项目上";
  type 答 = { data: { 总数: number; 项目?: Record<string, unknown>[]; 结果?: Record<string, unknown>[]; 组成?: Record<string, unknown>[]; 总笔数?: number; 已列出?: number; 别线说明?: string; 分组?: Record<string, unknown>[] } };
  const 查 = async (id: string, 名: string, args: Record<string, unknown>) => JSON.parse(await 工具(id, 名, args)) as 答;
  const 查项目 = (id: string, x: object) => 工具(id, "query_records", { 表: "项目", ...x });
  const 前 = (分: number) => new Date(此刻.getTime() - 分 * 60_000);
  let 丁: string, 戊: string;

  beforeAll(async () => {
    const 造 = async (名: string) => {
      const c = (await raw.customer.create({ data: { name: `探-${名}`, bizLine: "内贸", phone: "", salesOwnerId: 内销, lastFollowAt: 此刻 } })).id;
      const p = (await raw.project.create({ data: { name: `探-${名}池`, customerId: c, ownerId: 外销, creatorId: 外销, phase: "商机", node: "需求确认", bizLine: "外贸", pooledAt: 此刻 } })).id;
      for (let i = 0; i < 9; i++) await 写(c, p, 外销, `同事写的UUU${i}`, i + 1);
      return { c, p };
    };
    const 写 = async (customerId: string, projectId: string, ownerId: string, content: string, 分: number) => {
      const f = await raw.followUp.create({ data: { customerId, ownerId, type: "PHONE", title: "跟进", content, occurredAt: 前(分) } });
      await raw.followUpProject.create({ data: { followUpId: f.id, projectId, node: "需求确认" } });
    };
    const d = await 造("丁"); 丁 = d.c; await 写(丁, d.p, 内销, "丁上我更早写的", 500);
    戊 = (await 造("戊")).c;
    for (const [id, 钱] of [[池项, 510001], [本池, 510002]] as const) {
      await raw.project.update({ where: { id }, data: { amount: 钱, currency: "CNY" } });
      await raw.projectNodeLog.create({ data: { projectId: id, userId: 外销, kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "合同签订", at: 前(60) } });
    }
    忘掉企业版范围();
  });

  it("query_records 项目：只按名字找照旧列名字；用到别的字段筛、排、带客户条件时别线的不列，猜对猜错一个样", async () => {
    expect(await 查项目(内销, {})).toContain("探-池项");
    const 名 = { 条件: [{ 字段: "名称", 运算: "包含", 值: "池" }], 排序: { 字段: "名称", 降序: false } };
    expect(await 查项目(内销, 名)).toContain("探-池项");
    const 们 = [
      { 条件: [{ 字段: "阶段", 运算: "等于", 值: "订单" }] },
      { 条件: [{ 字段: "金额", 运算: "大于", 值: 500000 }] },
      { 条件: [{ 字段: "名称", 运算: "包含", 值: "池" }, { 字段: "金额", 运算: "大于", 值: 500000 }] },
      { 条件: [{ 字段: "预计成交", 运算: "为空" }] },
      { 排序: { 字段: "金额", 降序: true } },
      { 排序: { 字段: "下一步时间", 降序: true } },
      { 关联: { 路径: "项目.客户", 条件: [{ 字段: "负责人", 运算: "非空" }] } },
    ];
    for (const x of 们) {
      const r = await 查项目(内销, x), 话 = JSON.stringify(x);
      expect(r, 话).not.toContain("探-池项"); expect(r, 话).toContain("探-本池");
      expect(await 查项目(外销, x), 话).toContain("探-池项"); // 本线的人
      expect(await 查项目(老板, x), 话).toContain("探-池项");
      expect(await 关着(() => 查项目(内销, x)), 话).toContain("探-池项");
    }
  });

  it("本线的人、系统管理员看这个项目：按条件查出来的那一行，和开关关着时逐字段一样", async () => {
    const 行们 = async (id: string) => {
      const 找 = (xs: Record<string, unknown>[]) => xs.filter((r) => JSON.stringify(r).includes("探-池项"));
      const 筛 = { 条件: [{ 字段: "金额", 运算: "大于", 值: 500000 }], 排序: { 字段: "金额", 降序: true } };
      return [
        找((await 查(id, "query_records", { 表: "项目", ...筛 })).data.结果!),
        找((await 查(id, "list_projects", { pooled: true, phase: "订单" })).data.项目!),
        找((await 查(id, "query_metric", { metric: "contract_amount", listParts: true })).data.组成!),
      ];
    };
    for (const id of [外销, 老板]) {
      const 开 = await 行们(id);
      expect(开.map((x) => x.length), id).toEqual([1, 1, 1]);
      expect(开, id).toEqual(await 关着(() => 行们(id)));
    }
  });

  it("query_records 项目：自己负责、客户在别线公海的项目，按条件查照旧列；自己是组员的公海项目照给全", async () => {
    const x = { 条件: [{ 字段: "阶段", 运算: "等于", 值: "商机" }] };
    expect(await 查项目(内销, x)).toContain("探-联项");
    await raw.projectMember.create({ data: { projectId: 池项, userId: 内销, inviteStatus: "JOINED" } }); 忘掉企业版范围();
    try { expect(await 查项目(内销, { 条件: [{ 字段: "金额", 运算: "大于", 值: 500000 }] })).toContain("510001"); }
    finally { await raw.projectMember.deleteMany({ where: { projectId: 池项, userId: 内销 } }); 忘掉企业版范围(); }
  });

  it("list_projects 公海：只带关键词照旧列名字；带阶段、节点、结局、负责人、几天没动任一个时别线的不列", async () => {
    const 列 = async (id: string, x: object) => (await 查(id, "list_projects", { pooled: true, ...x })).data.项目!.map((p) => p.id);
    expect(await 列(内销, {})).toContain(池项);
    expect(await 列(内销, { keyword: "池项", phase: null, node: "", idleDays: 0 })).toEqual([池项]);
    await raw.project.updateMany({ where: { id: { in: [池项, 本池] } }, data: { updatedAt: 前(9 * 1440) } });
    for (const x of [{ phase: "订单" }, { result: "全部" }, { ownerName: 内销 }, { idleDays: 5 }, { phase: "订单", keyword: "池" }]) {
      const 话 = JSON.stringify(x), 他 = await 列(内销, x);
      expect(他, 话).not.toContain(池项); expect(他, 话).toContain(本池);
      expect(await 列(外销, x), 话).toContain(池项);
      expect(await 列(老板, x), 话).toContain(池项);
      expect(await 关着(() => 列(内销, x)), 话).toContain(池项);
    }
    expect(await 列(内销, { node: "节点名QQQ" })).toEqual([]);
    expect(await 列(老板, { node: "节点名QQQ" })).toEqual([池项]);
  });

  it("签约明细：别线公海项目不列、不算进笔数，只说一句不带数字的说明；本线的、系统管理员、开关关着照列", async () => {
    for (const metric of ["contract_amount", "contract_count"]) {
      const 看 = (id: string) => 查(id, "query_metric", { metric, listParts: true });
      const 他 = (await 看(内销)).data;
      expect(JSON.stringify(他.组成)).not.toContain("探-池项"); expect(JSON.stringify(他)).not.toContain("510001");
      expect(JSON.stringify(他.组成)).toContain("探-本池");
      // 笔数、金额也不算它：带着时间、负责人去问，多出来的那一笔就说出了它什么时候签、多少钱
      expect(他.总笔数).toBe(1); expect(他.已列出).toBe(1);
      expect(他.别线说明).toContain("不在结果和数字里"); expect(他.别线说明).not.toMatch(/\d/);
      for (const r of [await 看(外销), await 看(老板), await 关着(() => 看(内销))]) {
        expect(JSON.stringify(r.data.组成)).toContain("探-池项"); expect(r.data.别线说明 ?? "").not.toMatch(/\d/); // 限在一条线的人固定带一句，不随查没查到变
        if (metric === "contract_amount") expect(JSON.stringify(r.data.组成)).toContain("510001");
      }
    }
  });

  it("上次跟进、话术：同事写的再多也挤不掉自己更早写的；全是同事写的说实话，不说没跟进过", async () => {
    expect((await 以(内销, () => 取客户近况(丁)))!.上次跟进?.content).toBe("丁上我更早写的");
    const 戊的 = (await 以(内销, () => 取客户近况(戊)))!;
    expect(戊的.上次跟进).toBeNull(); expect(戊的.沟通说明).toContain(实话);
    for (const 取 of [() => 以(老板, () => 取客户近况(戊)), () => 关着(() => 以(内销, () => 取客户近况(戊)))]) {
      const x = (await 取())!;
      expect(x.上次跟进?.content).toBe("同事写的UUU0"); expect(x).not.toHaveProperty("沟通说明");
    }
    for (const 起草 of [(customerId: string) => draftWakeup({ customerId, reason: "久未联系" }), (customerId: string) => draftInvite({ customerId })]) {
      expect(await 送(内销, () => 起草(丁))).toContain("丁上我更早写的");
      const 词 = await 送(内销, () => 起草(戊));
      expect(词).toContain(实话); expect(词).not.toMatch(/（从未跟进过）|（无跟进记录）|同事写的UUU/);
      expect(await 关着(() => 送(内销, () => 起草(戊)))).toContain("同事写的UUU0");
    }
  });

  it("真没跟进过的客户照旧说没跟进过", async () => {
    const c = (await raw.customer.create({ data: { name: "探-己", bizLine: "内贸", phone: "", salesOwnerId: 内销 } })).id;
    const x = (await 以(内销, () => 取客户近况(c)))!;
    expect(x.上次跟进).toBeNull(); expect(x).not.toHaveProperty("沟通说明");
    expect(await 送(内销, () => draftWakeup({ customerId: c, reason: "久未联系" }))).toContain("（从未跟进过）");
    expect(await 送(内销, () => draftInvite({ customerId: c }))).toContain("（无跟进记录）");
  });

  it("要遮的计划超过 500 条：本线同事的、自己的照样查全，遮的不在里面；分组、计数、按主题和按日期排都对", async () => {
    await raw.followPlan.createMany({ data: Array.from({ length: 1203 }, (_, i) => ({ customerId: 甲, projectId: 池项, ownerId: 外销, subject: `同事计划SSS${i % 7}`, plannedAt: 前(i) })) });
    const 计 = (id: string, x: object) => 查(id, "query_records", { 表: "跟进计划", ...x });
    const 有主题 = { 字段: "主题", 运算: "非空" };
    for (const x of [{ 分组: "主题" }, { 排序: { 字段: "主题", 降序: true } }, { 条件: [有主题], 排序: { 字段: "计划时间", 降序: true } }, { 条件: [有主题] }]) {
      const r = await 计(内销, x), 文 = JSON.stringify(r), 话 = JSON.stringify(x);
      expect(文, 话).not.toMatch(别人的); expect(文, 话).toContain("我的计划MMM"); expect(文, 话).toContain("本线计划LLL");
      expect(r.data.总数, 话).toBe(2);
    }
    expect((await 计(内销, { 条件: [有主题], 只计数: true })).data.总数).toBe(2);
    expect((await 计(内销, { 条件: [{ 字段: "主题", 运算: "包含", 值: "同事计划" }] })).data.总数).toBe(0);
    expect((await 计(老板, { 条件: [有主题] })).data.总数).toBe(1207);
    expect((await 关着(() => 计(内销, { 条件: [有主题] }))).data.总数).toBe(1207);
  });
});
