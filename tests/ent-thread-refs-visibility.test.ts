/**
 * X³ 历史对话的引用卡按「现在看不看得到」重算（T-0730，红队 r2 P1-8）。
 *
 * 读对话 原来只按提问人取，refs（涉及的客户、引用的沟通摘录）原样返回：客户转走、回公海（原负责人回避）之后，
 * 原负责人翻历史仍能在引用卡里读到当时的摘录、负责人、上次跟进。钉的是：
 * - 现在还看得到的客户 / 沟通：卡照旧；
 * - 转给别人的、在公海里且我回避的：卡还在（不删历史、编号不乱），但只剩「已无权限查看」的标记——名字、负责人、状态、上次跟进、摘录都不回给浏览器；
 * - 回答正文、提问原样（正文遮不遮口径没覆盖，见交回「请定」）。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "甲", email: "jia", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
// 「公海按业务线」的别线判定：测里指定哪几位算别线公海（null = 走真判定）；别线判定本身另有用例（ent-ai-pool-line 等）
const 别 = vi.hoisted(() => ({ ids: null as Set<string> | null }));
vi.mock("@/lib/enterprise/pool-line-view", async (orig) => {
  const m = await orig<typeof import("@/lib/enterprise/pool-line-view")>();
  return { ...m, 别线公海客户们: async (...a: Parameters<typeof m.别线公海客户们>) => (别.ids ? new Set(a[1].filter((id) => 别.ids!.has(id))) : m.别线公海客户们(...a)) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 读对话 } from "@/app/(app)/dashboard/threads";

let 甲 = "", 乙 = "";
let 留着 = "", 转走 = "", 公海 = "";
let 留着跟进 = "", 转走跟进 = "", 公海跟进 = "";
let 会话 = "";
/** 固定注入的时钟（红线 3：不读真实今天）：远期一刻，回避 90 天冷却、沟通发生时刻都按它算 */
const 现在 = new Date(4102444800000);

const 造人 = async (email: string, role = "SALES") => (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
const 记 = async (customerId: string, ownerId: string, content: string) =>
  (await prisma.followUp.create({ data: { customerId, ownerId, type: "PHONE", title: "", content, occurredAt: 现在 } })).id;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  甲 = await 造人("jia");
  乙 = await 造人("yi");
  mocks.user = { ...mocks.user, id: 甲 };
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await prisma.entMember.createMany({ data: [{ userId: 甲, bizRole: "sales" }, { userId: 乙, bizRole: "sales" }] });
  invalidateSettingsCache();
  忘掉企业版范围();
  const 占位 = await 无负责人占位Id(prisma);
  留着 = (await prisma.customer.create({ data: { name: "还归甲的客户", phone: "", salesOwnerId: 甲, bizLine: "内贸" } })).id;
  转走 = (await prisma.customer.create({ data: { name: "已转给乙的客户", phone: "", salesOwnerId: 乙, bizLine: "内贸" } })).id;
  // 甲放回公海、还在回避期内（回避只认 poolPrevOwnerId 列 + 进公海时刻）
  公海 = (await prisma.customer.create({ data: { name: "甲放回公海的客户", phone: "", salesOwnerId: 占位, bizLine: "内贸", poolPrevOwnerId: 甲 } })).id;
  await prisma.customerPool.create({ data: { customerId: 公海, userId: 占位, reason: "手动", at: 现在 } });
  留着跟进 = await 记(留着, 甲, "留着那家的摘录");
  转走跟进 = await 记(转走, 甲, "转走那家的报价机密");
  公海跟进 = await 记(公海, 甲, "公海那家的预算机密");
  const c = await prisma.aiConversation.create({ data: { title: "问三家", ownerId: 甲 } });
  会话 = c.id;
  const refs = {
    records: [
      { n: 1, id: 留着跟进, date: "01-02", label: "电话", excerpt: "留着那家的摘录" },
      { n: 2, id: 转走跟进, date: "01-03", label: "电话", excerpt: "转走那家的报价机密" },
      { n: 3, id: 公海跟进, date: "01-04", label: "电话", excerpt: "公海那家的预算机密" },
    ],
    customers: [
      { id: 留着, name: "还归甲的客户", followStatus: "INTERESTED", owner: "jia", lastFollowAt: "01-02" },
      { id: 转走, name: "已转给乙的客户", followStatus: "INTERESTED", owner: "jia", lastFollowAt: "01-03" },
      { id: 公海, name: "甲放回公海的客户", followStatus: "INTERESTED", owner: "jia", lastFollowAt: "01-04" },
    ],
    // 旧样子的序号表：键是名字，里面还有回答没提到的客户
    同名: [["还归甲的客户", ["abcdefghijklmnop"]], ["已转给乙的客户", ["bbcdefghijklmnop"]], ["回答没提到的客户", ["cbcdefghijklmnop"]]],
  };
  await prisma.aiMessage.create({ data: { conversationId: 会话, role: "user", text: "三家怎么样" } });
  await prisma.aiMessage.create({ data: { conversationId: 会话, role: "assistant", text: "三家都谈过价[1][2][3]", refs: JSON.stringify(refs) } });
});
afterEach(() => { 别.ids = null; vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

type 卡 = { id: string; name?: string; owner?: string; lastFollowAt?: string; followStatus?: string; 无权限?: boolean };
type 引 = { n: number; id: string; excerpt: string; label: string; date: string; 无权限?: boolean };
const 读 = async () => {
  const c = await 以谁的身份(甲, () => 读对话(会话));
  const a = c!.messages[1];
  return { a, refs: a.refs as { customers: 卡[]; records: 引[] } };
};

describe("X³ 历史对话：引用卡按现在的可见范围重算", () => {
  it("还看得到的客户和沟通：卡照旧", async () => {
    const { refs } = await 读();
    expect(refs.customers[0]).toMatchObject({ id: 留着, name: "还归甲的客户" });
    expect(refs.customers[0].无权限).toBeUndefined();
    expect(refs.records[0]).toMatchObject({ n: 1, id: 留着跟进, excerpt: "留着那家的摘录" });
    expect(refs.records[0].无权限).toBeUndefined();
  });

  it("转给别人的客户：卡留着、标「无权限」，名字负责人状态上次跟进都不回", async () => {
    const { refs } = await 读();
    expect(refs.customers[1]).toEqual({ id: 转走, name: "", followStatus: "", 无权限: true });
    expect(refs.records[1]).toEqual({ n: 2, id: 转走跟进, date: "", label: "", excerpt: "", 无权限: true });
  });

  it("旧样子的序号表（键是名字）读出来整份丢掉，现在看不到的、回答没提到的名字都不回", async () => {
    const { a } = await 读();
    expect(a.refs).not.toHaveProperty("同名");
    for (const 词 of ["已转给乙的客户", "回答没提到的客户"]) expect(JSON.stringify(a.refs)).not.toContain(词);
  });

  it("旧表单独一条（没有客户卡和引用）也丢掉；新样子的表原样带回", async () => {
    const 键 = "a".repeat(16), 值 = "b".repeat(16);
    const c = await prisma.aiConversation.create({ data: { title: "只有表", ownerId: 甲 } });
    await prisma.aiMessage.create({ data: { conversationId: c.id, role: "assistant", text: "旧", refs: JSON.stringify({ 同名: [["回答没提到的客户", [值]]] }) } });
    await prisma.aiMessage.create({ data: { conversationId: c.id, role: "assistant", text: "新", refs: JSON.stringify({ 同名: [[键, [值]]] }) } });
    const 出 = await 以谁的身份(甲, () => 读对话(c.id));
    const 表of = (字: string) => (出!.messages.find((m) => m.text === 字)!.refs as { 同名?: unknown }).同名;
    expect(表of("旧")).toBeUndefined();
    expect(表of("新")).toEqual([[键, [值]]]);
  });

  it("在公海里、我是回避的原负责人：同样只剩「无权限」", async () => {
    const { refs } = await 读();
    expect(refs.customers[2]).toEqual({ id: 公海, name: "", followStatus: "", 无权限: true });
    expect(refs.records[2]).toEqual({ n: 3, id: 公海跟进, date: "", label: "", excerpt: "", 无权限: true });
    const 全 = JSON.stringify(refs);
    for (const 词 of ["报价机密", "预算机密", "已转给乙的客户", "甲放回公海的客户"]) expect(全).not.toContain(词);
  });

  it("回答正文、提问原样不动；编号仍是 3 个，引用不变成死号", async () => {
    const { a, refs } = await 读();
    expect(a.text).toBe("三家都谈过价[1][2][3]");
    expect(refs.records.map((r) => r.n)).toEqual([1, 2, 3]);
  });

  it("客户领回来 / 转回来之后：卡恢复", async () => {
    await prisma.customer.update({ where: { id: 转走 }, data: { salesOwnerId: 甲 } });
    忘掉企业版范围();
    const { refs } = await 读();
    expect(refs.customers[1]).toMatchObject({ id: 转走, name: "已转给乙的客户" });
    expect(refs.records[1].excerpt).toBe("转走那家的报价机密");
  });
});

describe("X³ 历史对话：公海的两道规矩（审修 1）", () => {
  const 机密 = "13912345678";
  /** 造一位在公海里、我能看到的客户（没有回避我）+ 一条沟通，另开一条对话引用它 */
  const 造公海引用 = async (名: string, 正文: string) => {
    const 占位 = await 无负责人占位Id(prisma);
    const 客 = (await prisma.customer.create({ data: { name: 名, phone: "", salesOwnerId: 占位, bizLine: "外贸" } })).id;
    await prisma.customerPool.create({ data: { customerId: 客, userId: 占位, reason: "手动", at: 现在 } });
    const 跟 = await 记(客, 乙, 正文);
    const c = await prisma.aiConversation.create({ data: { title: "问公海", ownerId: 甲 } });
    const refs = {
      records: [{ n: 1, id: 跟, date: "01-02", label: "电话", excerpt: 正文 }],
      customers: [{ id: 客, name: 名, followStatus: "INTERESTED", owner: "乙乙", lastFollowAt: "01-02" }],
    };
    await prisma.aiMessage.create({ data: { conversationId: c.id, role: "user", text: "问" } });
    await prisma.aiMessage.create({ data: { conversationId: c.id, role: "assistant", text: "答[1]", refs: JSON.stringify(refs) } });
    return { 客, 跟, 会话: c.id };
  };
  const 读这条 = async (会话: string, 谁 = 甲) => {
    const c = await 以谁的身份(谁, () => 读对话(会话));
    return c!.messages[1].refs as { customers: 卡[]; records: 引[] };
  };

  it("开关开、别线公海客户：客户卡只剩 id 和名字，沟通卡记「无权限」，正文号码一个不回", async () => {
    const { 客, 跟, 会话: 会 } = await 造公海引用("别线公海公司", `别线报价机密 ${机密}`);
    别.ids = new Set([客]);
    const refs = await 读这条(会);
    expect(refs.customers[0]).toEqual({ id: 客, name: "别线公海公司" });
    expect(refs.records[0]).toEqual({ n: 1, id: 跟, date: "", label: "", excerpt: "", 无权限: true });
    const 全 = JSON.stringify(refs);
    expect(全).not.toContain("机密");
    expect(全).not.toContain(机密);
    expect(全).not.toContain("乙乙");
  });

  it("真判定（不打桩）：开关开、我是内贸线，外贸线的公海客户只给名、无摘录", async () => {
    await setSetting("enterprise.pool_by_line.on", true);
    await prisma.entMember.update({ where: { userId: 甲 }, data: { line: "内贸" } });
    invalidateSettingsCache();
    忘掉企业版范围();
    const { 客, 会话: 会 } = await 造公海引用("外贸线公海公司", `外贸报价机密 ${机密}`);
    const refs = await 读这条(会);
    expect(refs.customers[0]).toEqual({ id: 客, name: "外贸线公海公司" });
    expect(refs.records[0].无权限).toBe(true);
    expect(JSON.stringify(refs)).not.toContain("机密");
  });

  it("别线公海客户的名字本身是号码：名字过公海名打码", async () => {
    const { 客, 会话: 会 } = await 造公海引用(机密, "别线正文");
    别.ids = new Set([客]);
    const refs = await 读这条(会);
    expect(refs.customers[0].id).toBe(客);
    expect(JSON.stringify(refs)).not.toContain(机密);
  });

  it("看得到但在公海里的客户（不是别线）：摘录、名字里的号码打码，负责人、上次跟进清掉", async () => {
    const { 客, 跟, 会话: 会 } = await 造公海引用(机密, `预算 ${机密} 报价`);
    const refs = await 读这条(会);
    expect(refs.customers[0].id).toBe(客);
    expect(refs.customers[0].无权限).toBeUndefined();
    expect(refs.customers[0]).not.toHaveProperty("owner");
    expect(refs.customers[0]).not.toHaveProperty("lastFollowAt");
    expect(refs.records[0].id).toBe(跟);
    expect(refs.records[0].无权限).toBeUndefined();
    expect(refs.records[0].excerpt).toContain("预算");
    expect(JSON.stringify(refs)).not.toContain(机密);
  });

  it("不在公海的客户：名字、负责人、上次跟进、摘录原样（不误遮）", async () => {
    const { refs } = await 读();
    expect(refs.customers[0]).toMatchObject({ id: 留着, name: "还归甲的客户", owner: "jia", lastFollowAt: "01-02" });
    expect(refs.records[0].excerpt).toBe("留着那家的摘录");
  });

  it("销售管理翻自己问过的下属客户：引用照常，不被当成公海或别线遮掉", async () => {
    const 丙 = await 造人("bing");
    await prisma.entMember.create({ data: { userId: 丙, bizRole: "sales_mgr" } });
    await prisma.entMember.update({ where: { userId: 乙 }, data: { managerId: 丙 } });
    invalidateSettingsCache();
    忘掉企业版范围();
    const 客 = (await prisma.customer.create({ data: { name: "下属乙的客户", phone: "", salesOwnerId: 乙, bizLine: "内贸" } })).id;
    const 跟 = await 记(客, 乙, "下属那家的摘录");
    const c = await prisma.aiConversation.create({ data: { title: "问下属", ownerId: 丙 } });
    const refs = {
      records: [{ n: 1, id: 跟, date: "01-02", label: "电话", excerpt: "下属那家的摘录" }],
      customers: [{ id: 客, name: "下属乙的客户", followStatus: "INTERESTED", owner: "乙", lastFollowAt: "01-02" }],
    };
    await prisma.aiMessage.create({ data: { conversationId: c.id, role: "user", text: "问" } });
    await prisma.aiMessage.create({ data: { conversationId: c.id, role: "assistant", text: "答[1]", refs: JSON.stringify(refs) } });
    mocks.user = { ...mocks.user, id: 丙, role: "SALES" };
    const 出 = await 读这条(c.id, 丙);
    expect(出.customers[0]).toEqual(refs.customers[0]);
    expect(出.records[0]).toEqual(refs.records[0]);
  });
});

it("聊得很长的只取最近 200 条，照先后排：刷新后最新那几轮还在（T-1865）", async () => {
  const c = await prisma.aiConversation.create({ data: { ownerId: 甲, title: "长" } });
  await prisma.aiMessage.createMany({
    data: Array.from({ length: 210 }, (_, i) => ({ conversationId: c.id, role: i % 2 ? "assistant" : "user", text: `第${i + 1}条`, createdAt: new Date(现在.getTime() + i * 1000) })),
  });
  const 出 = await 以谁的身份(甲, () => 读对话(c.id));
  expect(出!.messages).toHaveLength(200);
  expect([出!.messages[0].text, 出!.messages.at(-1)!.text]).toEqual(["第11条", "第210条"]);
});
