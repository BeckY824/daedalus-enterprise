/**
 * T-1317 X³ 出口逐个试：看不到的客户，工具返回里不许有名字、金额、号码。
 * 工具名单从注册表 TOOL_MAP 遍历；真实库、真实取数，数据全是编的，不调模型。
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { TOOL_MAP } from "@/lib/agent/tools";
import { 带号码出口 } from "@/lib/agent/tool-context";
import { 能查的表 } from "@/lib/agent/query";
import { 这一家的工具 } from "@/lib/agent/run";
import { 教练范围开关key } from "@/lib/enterprise/coach-scope";
import { maskPhone } from "@/lib/utils";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 北京时刻 } from "./helpers/beijing-date";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: key, email, role: "SALES", title: "", avatar: null };
};

const 市司 = "编造公司市", 市号 = "13900009012";
const 池微信 = "bianzao_wx_chou", 池邮箱 = "bianzao-chou@example.invalid";
const 时 = 北京时刻("2001-02-03 10:00");
const 公司 = "编造公司甲", 项目名 = "编造甲项目", 联系人 = "编造联系人子", 号 = "13900001234";
const 池公司 = "编造公司池", 池号 = "13900005678";
const 金额 = { 项目额: "91357", 合同额: "73519", 回款额: "28641", 开票额: "19283" };
const 底价 = "3817";
let 乙: 人, 丙: 人, 市管: 人, 市员: 人, 教练: 人;
let 甲id = "", 项目id = "", 池id = "", 池项目id = "", 市id = "", 市项目id = "";

const b = { ...DEFAULT_BUSINESS, projectMode: true };
async function 跑(u: 人, name: string, args: Record<string, unknown>): Promise<string> {
  mocks.user = { ...u };
  忘掉企业版范围();
  return 以谁的身份(u.id, async () => {
    const ctx = await 带号码出口({ userId: u.id, userName: u.name, b, recordOffset: 0, proposals: [] as never[] }, u.id);
    try {
      const r = await TOOL_MAP.get(name)!.run({ ...args }, ctx);
      return JSON.stringify([r, ctx.proposals]);
    } catch (e) {
      return `抛错:${e instanceof Error ? e.message : String(e)}`;
    }
  });
}

/**
 * 每个工具的参数（最容易漏的那种：直接给项目编号 / 客户编号 / 公司名搜索词）。
 * 新加了工具、这里没有它，下面第一条用例会红：回本文件的 参数表 里给它补一行。
 */
type 目标 = { 客户: string; 项目: string; 公司: string; 项目名: string; 联系人: string; 号: string };
const 参数表: Record<string, (t: 目标) => Record<string, unknown>[]> = {
  search_customers: (t) => [{ query: t.公司 }, { query: t.号 }, { query: t.公司, scope: "team" }, { scope: "team" }, { scope: "pool" }, { ownerName: "yi" }],
  find_person: (t) => [{ name: t.公司 }, { name: t.联系人 }, { name: t.号 }],
  get_customer: (t) => [{ id: t.客户 }, { name: t.公司 }],
  query_metric: () => ["customers_count", "contract_amount", "contract_count", "followups_count", "leads_count"].flatMap((metric) => [{ metric, listParts: true }, { metric, groupBy: "owner" }, { metric, 负责人: "yi" }]),
  my_recap: () => [{ period: "recent", days: 90 }],
  get_watchlist: () => [{ scope: "team" }, {}],
  get_my_plans: () => [{}],
  list_channels: () => [{ sortBy: "签约额" }, {}],
  list_leads: (t) => [{ keyword: t.公司 }, {}],
  list_projects: (t) => [{ keyword: t.公司, result: "全部" }, { keyword: t.项目名, result: "全部" }, { result: "全部" }, { ownerName: "yi", result: "全部" }],
  list_contracts: (t) => [{ customerName: t.公司 }, { ownerName: "yi" }, {}],
  list_users: () => [{}, { keyword: "yi" }],
  search_followups: (t) => [{ keyword: t.公司 }, { keyword: "编造沟通" }, {}],
  query_records: (t) => [
    ...能查的表(true).map((表) => ({ 表, 条件: [] })),
    { 表: "客户", 条件: [{ 字段: "名称", 运算: "包含", 值: t.公司 }] },
    { 表: "项目", 条件: [{ 字段: "名称", 运算: "包含", 值: t.项目名 }] },
    { 表: "联系人", 条件: [{ 字段: "姓名", 运算: "包含", 值: t.联系人 }] },
  ],
  say_read_only: () => [{}],
  explain_system_usage: (t) => [{ question: t.公司 }],
  list_coach_topics: (t) => [{ projectId: t.项目 }, { project: t.公司 }, {}],
  propose_status_change: (t) => [{ id: t.客户, to: "跟进中", reason: "x" }, { name: t.公司, to: "跟进中" }],
  propose_followup: (t) => [{ id: t.客户, type: "电话沟通", content: "x" }, { name: t.公司, content: "x" }],
  propose_plan: (t) => [{ id: t.客户, subject: "x" }, { name: t.公司, subject: "x" }],
  propose_lead: (t) => [{ name: t.公司 }],
  propose_customer_update: (t) => [{ id: t.客户, changes: [{ field: "remark", value: "x" }] }],
  propose_channel: () => [{ name: "编造渠道" }],
  propose_channel_update: () => [{ channelName: "编造渠道", remark: "x" }],
  propose_project_node: (t) => [{ projectId: t.项目, 目标: "下一步" }, { project: t.公司, 目标: "下一步" }],
  propose_project_followup: (t) => [{ projectId: t.项目, content: "x" }, { project: t.公司, content: "x" }],
  propose_blocker_add: (t) => [{ projectId: t.项目, content: "x" }, { project: t.公司, content: "x" }],
  propose_blocker_resolve: (t) => [{ project: t.公司 }, { project: t.项目名 }],
  propose_payment_add: (t) => [{ projectId: t.项目, amount: 1, paidAt: "2001-02-03" }, { project: t.公司, amount: 1 }],
  propose_payment_delete: (t) => [{ projectId: t.项目 }, { project: t.公司 }],
  propose_lead_verify: (t) => [{ projectId: t.项目, 判: "有效" }, { project: t.公司, 判: "有效" }],
  propose_contact_update: (t) => [{ contact: t.联系人, 改: [{ field: "备注", value: "x" }] }, { contact: t.联系人, customer: t.公司, 改: [{ field: "备注", value: "x" }] }],
  propose_contract: (t) => [{ id: t.客户 }, { name: t.公司 }],
  propose_customer_delete: (t) => [{ id: t.客户, reason: "x" }, { customer: t.公司, reason: "x" }],
};

const 甲 = (): 目标 => ({ 客户: 甲id, 项目: 项目id, 公司, 项目名, 联系人, 号 });
const 池 = (): 目标 => ({ 客户: 池id, 项目: 池项目id, 公司: 池公司, 项目名: "编造池项目", 联系人: "编造联系人丑", 号: 池号 });

const 市 = (): 目标 => ({ 客户: 市id, 项目: 市项目id, 公司: 市司, 项目名: "编造市项目", 联系人: "编造联系人寅", 号: 市号 });

/** 企业版项目模式下 X³ 实际给模型的那几个（旧表工具 list_contracts 等不给） */
const 出口 = () => [...这一家的工具(b, true, false, true).TOOL_MAP.keys()];

/** 这些工具跑一遍；回 [工具, 参数, 返回] */
async function 全跑(u: 人, t: 目标) {
  const 出: { name: string; args: string; 返回: string }[] = [];
  for (const name of 出口()) for (const args of 参数表[name]?.(t) ?? []) 出.push({ name, args: JSON.stringify(args), 返回: await 跑(u, name, args) });
  return 出;
}
/** 调用人自己打进参数里的词会被原样回显，那不算漏；其余命中都算 */
function 漏(出: Awaited<ReturnType<typeof 全跑>>, 不许: string[]) {
  return 出.flatMap((x) => {
    const 文 = x.返回.replace(/(\d),(?=\d{3})/g, "$1");
    return 不许.filter((w) => !x.args.includes(w) && 文.includes(w)).map((w) => `${x.name} ${x.args} 漏了 ${w}：${x.返回.slice(Math.max(0, 文.indexOf(w) - 120), 文.indexOf(w) + 60)}`);
  });
}

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  await setSetting(教练范围开关key, true); // 纯教练只看自己带的人（名单空 = 一个都不带）
  await 写能力开关("finance-mgmt", true);
  await 写能力开关("finance-proof", true);
  await 写能力开关("invoice-by-amount", true);
  清能力缓存();
  invalidateSettingsCache();
  乙 = await 造人("yi", "sales");
  丙 = await 造人("bing", "sales");
  市管 = await 造人("shiguan", "marketing_mgr");
  教练 = await 造人("jiaolian", "coach");

  const 造客户 = async (name: string, pname: string, cname: string, phone: string, 建档 = 乙.id) => {
    const 客 = (await prisma.customer.create({ data: { name, phone, salesOwnerId: 乙.id, createdAt: 时 } })).id;
    await prisma.contact.create({ data: { name: cname, phone, customerId: 客 } });
    const 项 = (await prisma.project.create({ data: { name: pname, customerId: 客, ownerId: 乙.id, creatorId: 建档, phase: "订单", node: "生产备货", currency: "CNY", amount: 91357, signDate: 时, createdAt: 时 } })).id;
    const f = await prisma.followUp.create({ data: { type: "PHONE", title: "编造沟通", content: `编造沟通 ${name} ${cname} ${phone} 合同 73519.5`, customerId: 客, ownerId: 乙.id, occurredAt: 时 } });
    await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 项, node: "生产备货" } });
    await prisma.contract.create({ data: { customerId: 客, amount: 73519, signedAt: 时 } });
    await prisma.entProjectContract.create({ data: { projectId: 项, amount: 73519.5, currency: "CNY" } });
    const 款 = (await prisma.entProjectPayment.create({ data: { projectId: 项, paidAt: 时, currency: "CNY", amount: 28641.5, userId: 乙.id } })).id;
    await prisma.entProjectInvoice.create({ data: { projectId: 项, amount: 19283.5, currency: "CNY", invoiceDate: 时, invoiceNo: "BZ-1" } });
    await prisma.entRefund.create({ data: { projectId: 项, kind: "退多付", paymentId: 款, amount: 6547.5, currency: "CNY", status: "已确认", byUserId: 乙.id } });
    await prisma.entCommission.create({ data: { projectId: 项, basePrice: 3817.5, basePriceCurrency: "CNY" } });
    const 机 = await prisma.opportunity.create({ data: { name: pname, customerId: 客, ownerId: 乙.id } });
    await prisma.quote.create({ data: { opportunityId: 机.id, lines: { create: [{ product: "编造货", qty: 1, unitPrice: 73519.5 }] } } });
    return { 客, 项 };
  };
  ({ 客: 甲id, 项: 项目id } = await 造客户(公司, 项目名, 联系人, 号));
  ({ 客: 池id, 项: 池项目id } = await 造客户(池公司, "编造池项目", "编造联系人丑", 池号));
  await prisma.customerPool.create({ data: { customerId: 池id, userId: 乙.id, at: 时 } });
  // 市场管理下级的下级建的客户：项目建档人是隔级下级，负责人仍是乙
  const 市主 = await 造人("shizhu", "marketing");
  await prisma.entMember.update({ where: { userId: 市主.id }, data: { managerId: 市管.id } });
  市员 = await 造人("shiyuan", "marketing");
  await prisma.entMember.update({ where: { userId: 市员.id }, data: { managerId: 市主.id } });
  ({ 客: 市id, 项: 市项目id } = await 造客户(市司, "编造市项目", "编造联系人寅", 市号, 市员.id));
  await prisma.contact.updateMany({ where: { customerId: 池id }, data: { wechat: 池微信, email: 池邮箱 } });
  忘掉企业版范围();
}, 120_000);
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); await prisma.$disconnect(); });

const 甲的秘密 = () => [公司, 项目名, 联系人, 号, ...Object.values(金额), 底价];

/** 返回里真查到 w 的工具（自己打进参数里被回显的不算） */
function 给出(出: Awaited<ReturnType<typeof 全跑>>, w: string) {
  return [...new Set(出.filter((x) => !x.args.includes(w) && x.返回.replace(/(\d),(?=\d{3})/g, "$1").includes(w)).map((x) => x.name))];
}

describe("T-1317 X³ 工具出口", () => {
  it("注册表里每个工具都在本文件的 参数表 里", () => {
    const 缺 = [...TOOL_MAP.keys()].filter((n) => !参数表[n]);
    expect(缺, `新工具没给参数，到 tests/ent-t1317-x3-exits.test.ts 的 参数表 补一行：${缺.join("、")}`).toEqual([]);
  });

  it("销售乙自己查得到：名字、号码、各项金额逐个说得出是哪个工具给的（证明下面的不漏不是空转）", async () => {
    const 出 = await 全跑(乙, 甲());
    // 退款额没有工具给（本人查也没有），所以不在这里、也不在「甲的秘密」里
    const 该给: [string, string[]][] = [
      [公司, ["get_customer"]], [项目名, ["list_projects"]], [联系人, ["find_person"]], [号, ["get_customer"]],
      [金额.项目额, ["query_metric", "list_projects", "query_records"]],
      [金额.合同额, ["get_customer", "query_records"]],
      [金额.回款额, ["query_records"]],
      [金额.开票额, ["query_records"]],
      [底价, ["query_records"]],
    ];
    for (const [w, 工具] of 该给) expect(给出(出, w), w).toEqual(expect.arrayContaining(工具));
  }, 120_000);

  it("销售丙：编号、公司名、各种列表都拿不到甲的名字、金额、号码", async () => {
    expect(漏(await 全跑(丙, 甲()), 甲的秘密())).toEqual([]);
  }, 120_000);

  it("销售丙直接给甲的编号：说找不到", async () => {
    expect(await 跑(丙, "get_customer", { id: 甲id })).toMatch(/没有|找不到|没找到|未找到/);
  });

  it("纯教练查不是自己带的人的客户：同丙", async () => {
    expect(漏(await 全跑(教练, 甲()), 甲的秘密())).toEqual([]);
  }, 120_000);

  // 号码打码只管「只因隔级下级建过项目才看得到的」客户（T-0527）；直属下级建的按角色电话权限给全号（P-看-04 / E-1293）
  it("市场管理查自己隔级下级建的客户：查得到，号码打码", async () => {
    const 出 = await 全跑(市管, 市());
    expect(给出(出, 市司)).toContain("get_customer");
    expect(给出(出, maskPhone(市号))).not.toEqual([]);
    expect(漏(出, [市号])).toEqual([]);
  }, 120_000);

  it("客户在公海，丙去查：查得到、名字照常给，号码打码，联系人微信和邮箱不出原文", async () => {
    const 出 = await 全跑(丙, 池());
    expect(给出(出, 池公司)).toContain("get_customer");
    expect(给出(出, maskPhone(池号))).toContain("get_customer");
    expect(漏(出, [池号, 池微信, 池邮箱])).toEqual([]);
  }, 120_000);
});
