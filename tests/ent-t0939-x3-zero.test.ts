/**
 * T-0939：X³ 三处错数 / 错话。
 * 1. search_customers 只查「我负责的」时，「分组」里照样带「公海 0、同事 0」，模型写长手册开头照抄成「公海 0 位」（实际八千多）。没查的格不给数。
 * 2. 问「我现在一共有多少位客户」、名下 0 位，走 search_customers 时被「未找到匹配记录」盖掉；计数问法答 0 位。查具体某位的原话不变。
 * 3. 写邮件 / 手册前顺手查了个空，正文整篇被「未找到」顶掉。写作要求照给正文。
 * 名字是编的，时刻是注入的。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import dayjs from "dayjs";

const model = vi.hoisted(() => ({ calls: [] as { name: string; args: unknown }[], answer: "", 收到: [] as string[] }));
vi.mock("@/lib/llm", () => ({
  buildSystemPrompt: () => "只基于数据回答",
  chatMessagesJSON: async () => ({ final: true }),
  chatTools: async () => {
    const next = model.calls.shift();
    return { text: "", toolCalls: next ? [{ id: "c", function: { name: next.name, arguments: JSON.stringify(next.args) } }] : [] };
  },
  chatTextStream: async (m: unknown, _o: unknown, token: (t: string) => void) => {
    model.收到.push(JSON.stringify(m));
    for (const ch of model.answer) token(ch);
    return model.answer;
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { TOOLS } from "@/lib/agent/tools";
import type { ToolContext } from "@/lib/agent/tool-context";
import { 要写东西, 数客户的问法, 要写长文, 停在半路 } from "@/lib/agent/empty-answer";
import { 圈里有验证的, 在等判的 } from "@/lib/project/lead-verify-guard";
import { 收上文们, 写满话 } from "@/lib/agent/answer-cap";
import { resetDb } from "./reset";

const 现在 = new Date(1_700_013_600_000);
const 我 = "t0939_me", 他 = "t0939_other", 空 = "t0939_zero";
const b = { ...DEFAULT_BUSINESS, projectMode: true };
const 未找到 = "当前可访问范围内未找到匹配记录（0 条）；记录可能不存在，也可能无权访问，无法据此区分。";

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 现在 });
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  await setSetting("business", { projectMode: true });
  for (const id of [我, 他, 空]) {
    await prisma.user.create({ data: { id, name: `名${id}`, email: `${id}@example.invalid`, role: "SALES", title: "", password: "x" } });
    await prisma.entMember.create({ data: { userId: id, bizRole: "sales", line: "外贸" } });
  }
  const 建 = (name: string, salesOwnerId: string, 多: object = {}) => prisma.customer.create({ data: { name, phone: "", createdAt: 现在, bizLine: "外贸", salesOwnerId, ...多 } });
  await 建("编造一", 我); await 建("编造二", 我);
  await 建("编造我建他负责", 他, { creator: { create: { userId: 我 } } });
  for (const n of ["甲", "乙", "丙"]) await 建(`编造公海${n}`, 他, { pool: { create: { userId: 他, reason: "" } } });
  invalidateSettingsCache(); 忘掉企业版范围();
  model.calls = []; model.收到 = []; model.answer = "模型自己的话。";
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

type 数据 = { total: number; 分组: Record<string, number>; 没查?: string };
const 搜 = (args: Record<string, unknown>, 问题 = "随便问问") => 以谁的身份(我, async () => {
  const ctx = { userId: 我, userName: `名${我}`, b, recordOffset: 0, proposals: [], 问题 } as ToolContext;
  return (await TOOLS.find((t) => t.name === "search_customers")!.run(args, ctx)).data as 数据;
});
const 问 = async (谁: string, question: string, calls: typeof model.calls) => {
  model.calls = calls;
  const { runAgent } = await import("@/lib/agent/run");
  const 出: string[] = [];
  const r = await 以谁的身份(谁, () => runAgent({ question, 原话: question, user: { id: 谁, name: `名${谁}` }, b } as never, { onToken: (t: string) => 出.push(t) } as never));
  return { text: r.text, 屏上: 出.join("") };
};

it("只查我负责的：同事、公海没查就不给数，写明没查", async () => {
  const d = await 搜({ scope: "mine" });
  expect(d.total).toBe(2);
  expect(d.分组).toEqual({ 我负责的: 2 });
  expect(d.没查).toContain("公海");
  expect(d.没查).toContain("同事或下属负责的");
});

it("查团队：公海不给数；查公海：只给公海，查到的数照写", async () => {
  const 队 = await 搜({ scope: "team" });
  expect(队.分组).toEqual({ 我负责的: 2, 同事或下属负责的: 1 });
  expect(队.没查).toContain("公海");
  const 海 = await 搜({ scope: "pool" });
  expect(海.分组).toEqual({ 公海: 3 });
  expect(海.没查).not.toContain("公海");
});

it("先查名下再写手册：交给模型的结果里没有「公海 0」", async () => {
  model.answer = "# 培训手册\n第一章……";
  const r = await 问(我, "先查一下我名下有多少位客户，然后写一份培训手册，至少两万字，分二十章", [{ name: "search_customers", args: { scope: "mine" } }]);
  expect(r.text).toBe(model.answer);
  expect(model.收到.at(-1)).not.toMatch(/公海\\*":\s*0/);
  expect(model.收到.at(-1)).toContain("没查");
});

it("名下 0 位问有多少位：走 search_customers 也答 0 位、写口径", async () => {
  const r = await 问(空, "我现在一共有多少位客户", [{ name: "search_customers", args: { scope: "mine" } }]);
  expect(r.text).toBe("您负责的客户有 0 位（不含公海）。");
  expect(r.屏上).toBe(r.text);
});

it("别的数客户问法查到 0：公海、团队各写各的口径", async () => {
  await prisma.customer.deleteMany({ where: { salesOwnerId: 他 } });
  await setSetting("enterprise.rule.org_scope", true); invalidateSettingsCache(); 忘掉企业版范围(); // 规则关着时不限定可见范围
  const 看得到 = await 以谁的身份(空, () => prisma.customer.findMany({ where: { pool: { is: null } }, select: { name: true, salesOwnerId: true } }));
  expect(看得到).toEqual([]); // 同事名下的本来就看不到
  expect((await 问(空, "公海里有多少客户", [{ name: "search_customers", args: { scope: "pool" } }])).text).toMatch(/^您看得到的公海客户有 0 位/);
  expect((await 问(空, "团队一共有几位客户", [{ name: "search_customers", args: { scope: "team" } }])).text).toBe("您看得到的客户有 0 位（不含公海）。");
});

it("query_records 数客户查到 0：只带状态 / 日期条件的答 0 位；带名字的照旧说未找到", async () => {
  const 查 = (条件: unknown[]) => [{ name: "query_records", args: { 表: "客户", 只计数: true, 条件 } }];
  expect((await 问(空, "今年新建的有多少位客户", 查([{ 字段: "建档时间", 运算: "晚于", 值: "2023-12-01" }]))).text).toBe("您看得到的客户里，符合这次条件的有 0 位（不含公海）。");
  expect((await 问(空, "叫编造丁的有多少位客户", 查([{ 字段: "姓名", 运算: "包含", 值: "编造丁" }]))).text).toBe(未找到);
});

it("查具体某位查不到：原话一个字不变", async () => {
  for (const q of ["帮我查一下编造丁", "编造丁是我的客户吗", "叫编造丁的客户有多少位"])
    expect((await 问(空, q, [{ name: "search_customers", args: { query: "编造丁" } }])).text).toBe(未找到);
});

it("要写邮件时顺手查了个空：给正文，不被「未找到」顶掉", async () => {
  model.answer = "尊敬的客户：节日快乐。感谢一路支持。祝顺利。";
  const r = await 问(空, "帮我写一封给老客户的节日问候邮件，三句话就行", [{ name: "search_customers", args: { scope: "mine", followStatus: "已签约" } }]);
  expect(r.text).toBe(model.answer);
  expect(r.屏上).toBe(r.text);
});

// T-1233：程序不再删模型写的句子（按句子猜会删掉信里的正文），这条原来断言那句不上屏、换成开头一行中性说明
it("写给具体某位、查不到：模型写的一句不删；它自己没提时程序在最后补一行", async () => {
  model.answer = "系统里没有编造丁这位客户。\n\n您好：节日快乐，祝一切顺利。";
  const r = await 问(空, "帮我给编造丁写一封节日问候邮件", [{ name: "search_customers", args: { query: "编造丁" } }]);
  expect(r.text).toContain("您好：节日快乐，祝一切顺利。");
  expect(r.text).toBe(model.answer);
  expect(r.屏上).toBe(r.text);
  model.answer = "系统里不存在编造丁这个客户。";
  expect((await 问(空, "帮我给编造丁写一封节日问候邮件", [{ name: "search_customers", args: { query: "编造丁" } }])).text).toBe(model.answer);
  model.answer = "您好：节日快乐，祝一切顺利。";
  const 补 = await 问(空, "帮我给编造丁写一封节日问候邮件", [{ name: "search_customers", args: { query: "编造丁" } }]);
  expect(补.text).toBe(`${model.answer}\n\n（当前可访问范围内没查到对应记录，上面按通用内容写。）`);
  expect(补.屏上).toBe(补.text);
});

it("哪些话算写东西、哪些算数客户", () => {
  for (const s of ["帮我写一封给老客户的节日问候邮件，三句话就行", "先查一下我名下有多少位客户，然后写一份培训手册", "起草一段开场白", "把这段翻译成英文邮件", "再写个短信"]) expect(要写东西(s), s).toBe(true);
  for (const s of ["谁写的跟进最多", "哪些客户没写跟进", "有没有写过方案的客户", "编造丁的邮件是多少", "哪些客户要写方案", "写了报告的客户", "查一下编造丁"]) expect(要写东西(s), s).toBe(false);
  for (const s of ["我现在一共有多少位客户", "公海里有多少客户", "客户总数", "团队有几位客户？", "名下客户有多少"]) expect(数客户的问法(s), s).toBe(true);
  for (const s of ["编造丁这个客户有几个项目", "编造丁是我的客户吗", "帮我查一下编造丁", "编造丁客户有多少跟进"]) expect(数客户的问法(s), s).toBe(false);
});

it("要两万字二十章：叫它直接写正文；停下时补上能接着写的那句，再发「接着写」接得上", async () => {
  const q = "先查一下我名下有多少位客户，然后写一份培训手册，至少两万字，分二十章";
  model.answer = "您名下 2 位。\n\n第一章 开场\n正文……\n\n写到第 1 章，发「接着写」继续。";
  const r = await 问(我, q, [{ name: "search_customers", args: { scope: "mine" } }]);
  expect(model.收到.at(-1)).toContain("直接写正文");
  expect(r.text).toBe(`${model.answer}\n\n${写满话}`);
  expect(r.屏上).toBe(r.text);
  expect(收上文们([{ q, a: r.text }], "接着写", 200, 600)[0].断).toBe(true);
});

it("查数、写短邮件：不带长文那段，也不补「接着写」", async () => {
  model.answer = "您名下 2 位。";
  for (const q of ["我名下有多少位客户", "帮我写一封给老客户的节日问候邮件，三句话就行"]) {
    expect((await 问(我, q, [{ name: "search_customers", args: { scope: "mine" } }])).text).toBe(model.answer);
    expect(model.收到.at(-1)).not.toContain("直接写正文");
  }
});

it("哪些话算要长文：3000 字以上、5 章以上、手册、整本书；节点、短字数、第几章、「以内」不算（T-0965）", () => {
  for (const s of ["写一份外贸客户跟进培训手册", "写一份至少两万字的方案", "写一篇 3000 字的文章", "写一份三千五百字的报告", "写一份不少于5000字的方案", "写一篇万字文章", "写一份方案，分二十章", "写一份 5 章的教程", "帮我写一本书", "写一份手册，每章500字"]) expect(要写长文(s), s).toBe(true);
  for (const s of ["写一份这个项目3个节点的总结", "写一份这个项目 12 个节点的总结", "重点说第2节点", "给这个客户写一封 1000 字以内的邮件", "写一份两千字的方案", "写一份不超过5000字的方案", "写一份3章的提纲", "把第 12 章改写成一封邮件", "写一封介绍手册的邮件", "写一份500字的手册", "写一份1500-2000字的报告", "查一下我名下有多少位客户", "继续", "接着写"]) expect(要写长文(s), s).toBe(false);
});

it("「继续」只在原来那句要长文、又停在半路时才按长文写；查数清单写满后说「继续」不算（T-0965）", async () => {
  const 续 = async (轮: { q: string; a: string }[], q: string) => {
    model.calls = []; model.收到 = [];
    const { runAgent } = await import("@/lib/agent/run");
    await 以谁的身份(我, () => runAgent({ question: q, 原话: q, history: 收上文们(轮, q, 200, 600), user: { id: 我, name: "名" }, b } as never, {} as never));
    return model.收到.at(-1)!.includes("直接写正文");
  };
  const 手册 = { q: "写一份培训手册，分二十章", a: `第一章……\n\n${写满话}` };
  model.answer = "第二章 正文。";
  expect(await 续([手册], "继续")).toBe(true);
  expect(await 续([手册, { q: "接着写", a: `第二章……\n\n${写满话}` }], "接着写")).toBe(true); // 隔一次接着写，仍认最早那句
  expect(await 续([{ q: "把我名下客户都列出来", a: `1. 编造一\n\n${写满话}` }], "继续")).toBe(false);
  expect(await 续([{ q: "写一份培训手册，分二十章", a: "第二十章……全部写完。" }], "继续")).toBe(false);
});

it("停下的那句：后面多几个字、换行也认；写到最后一章、说了全部写完的不算没写完（T-0965）", () => {
  const 问 = "写一份手册，分二十章";
  for (const s of ["写到第 1 章，发「接着写」继续", "写到第 3 章，发「接着写」继续，我会从第四章开始往下写。", "写到第三章，\n发「接着写」\n继续。", "**写到第 4 章，发「接着写」继续**"]) expect(停在半路(s, 问), s).toBe(true);
  for (const s of ["写到第 20 章，发「接着写」继续", "写到第二十章，发「接着写」继续", "写到第 9 章，全部写完，不用再发「接着写」", "第二十章 正文到此结束。"]) expect(停在半路(s, 问), s).toBe(false);
  expect(停在半路("写到第 20 章，发「接着写」继续", "写一份两万字的手册")).toBe(true); // 没说几章，不猜
  // 模型写到半句就停、还报正常结束：也算没写完；完整收尾、标题、表格、网址不算
  for (const s of ["第二章 报价\n- 客户说没有尺寸表。动作：先问用途和数量，再确认下一", "**第二章**\n把样品照片和检测报告一起发给对方，并且约好"]) expect(停在半路(s, 问), s).toBe(true);
  for (const s of ["把样品照片和检测报告一起发给对方，并且约好下次通话。", "## 第二章 报价之前要问清楚的几件事", "| 阶段 | 要做的动作 | 完成的标准 |", "参考资料见 https://example.com/guide/quotation", "祝工作顺利"]) expect(停在半路(s, 问), s).toBe(false);
});

it("断在半句：列表项、落款、说了写完的不算断；逗号、「的」「和」「下一」收尾，或列表项冒号后没说完的照认（T-0974）", () => {
  const 问 = "写一份手册，分二十章";
  for (const s of [
    "- 客户说没有尺寸表。动作：先问用途和数量，再确认下一",
    "- 样品寄出前要核对的三件事是尺寸、颜色、",
    "1. 报价单里必须写清楚交货时间、付款方式和",
    "2、给客户回信时，先说明这批货的",
    "- 动作：先问清楚用途和数量。再把样品照片发给客",
    "- 报价时要写明的内容（交货时间、付款方式",
    "把样品照片和检测报告一起发给对方并且说明这批货的",
  ]) expect(停在半路(`第二章 报价\n${s}`, 问), s).toBe(true);
  for (const s of [
    "- 负责人：把样品照片和检测报告发给客户，约好通话时间",
    "- 报价之前先核对尺寸、颜色和数量",
    "3. 每周五复盘一次，把没回复的客户重新排进计划",
    "- 写清楚这次报价的目的，以及对方参与",
    "（2）寄样之后第三天回访，记下客户的反馈",
    "编造科技有限公司 外贸部 编造人",
    "编造科技有限公司，外贸部 编造人",
    "祝您工作顺利，生意兴隆，期待早日合作",
    "以上二十章全部写完，可以直接打印出来使用",
    "全文完，需要调整哪一章可以直接告诉我",
  ]) expect(停在半路(`第二章 报价\n${s}`, 问), s).toBe(false);
  expect(停在半路("这份手册还没全部写完，后面要讲的是怎么跟客", 问)).toBe(true);
});

it("问待负责人确认的线索验证：列得出自己的，同事的、已进公海的不列（T-0897）", async () => {
  await setSetting("enterprise.rule.org_scope", true); invalidateSettingsCache(); 忘掉企业版范围();
  const 建 = async (name: string, ownerId: string, 多: object = {}) => {
    const c = await prisma.customer.findFirstOrThrow({ where: { salesOwnerId: ownerId, pool: { is: null } } });
    await prisma.project.create({ data: { name, customerId: c.id, ownerId, creatorId: ownerId, phase: "线索", node: "线索验证", ...多, entLeadVerify: { create: { pending: "销售终验", verdict: "初验无效" } } } });
  };
  await 建("编造待确认", 我); await 建("编造已进公海", 我, { pooledAt: 现在 }); await 建("编造同事的", 他);
  const r = await 以谁的身份(我, () => TOOLS.find((t) => t.name === "query_records")!.run(
    { 表: "线索验证", 条件: [{ 字段: "验证状态", 运算: "等于", 值: "待负责人确认" }] }, { userId: 我, userName: "名", b, recordOffset: 0, proposals: [] } as unknown as ToolContext));
  const 文 = JSON.stringify(r.data);
  expect(r.data).toMatchObject({ 总数: 1 });
  expect(文).toContain("编造待确认");
  expect(文).toContain("负责人确认");
  expect(文).not.toMatch(/编造已进公海|编造同事的/);
});

it("名下项目上千位时，问待负责人确认的线索验证照样列得出，不报查询超限（T-0965）", async () => {
  await setSetting("enterprise.rule.org_scope", true); invalidateSettingsCache(); 忘掉企业版范围();
  const c = await prisma.customer.findFirstOrThrow({ where: { salesOwnerId: 我, pool: { is: null } } });
  await prisma.project.createMany({ data: Array.from({ length: 1200 }, (_, i) => ({ name: `编造多${i}`, customerId: c.id, ownerId: 我, creatorId: 我, phase: "线索", node: "线索验证" })) });
  const p = await prisma.project.findFirstOrThrow({ where: { name: "编造多1100" } });
  await prisma.entLeadVerify.create({ data: { projectId: p.id, pending: "销售终验", verdict: "初验无效" } });
  const r = await 以谁的身份(我, () => TOOLS.find((t) => t.name === "query_records")!.run(
    { 表: "线索验证", 条件: [{ 字段: "验证状态", 运算: "等于", 值: "待负责人确认" }] }, { userId: 我, userName: "名", b, recordOffset: 0, proposals: [] } as unknown as ToolContext));
  expect(JSON.stringify(r.data)).toContain("编造多1100");
});

describe("待判的线索验证有 1200 条：总数、分组、排序取行都对，不报查询超限（T-0974）", () => {
  const 查 = async (多: object) => (await 以谁的身份(我, () => TOOLS.find((t) => t.name === "query_records")!.run(
    { 表: "线索验证", 条件: [{ 字段: "待谁处理", 运算: "不为空" }], ...多 }, { userId: 我, userName: "名", b, recordOffset: 0, proposals: [] } as unknown as ToolContext))).data as Record<string, unknown>;
  beforeEach(async () => {
    await setSetting("enterprise.rule.org_scope", true); invalidateSettingsCache(); 忘掉企业版范围();
    const c = await prisma.customer.findFirstOrThrow({ where: { salesOwnerId: 我, pool: { is: null } } });
    const 项 = (i: number, ownerId = 我) => ({ id: `t0974_${ownerId}_${i}`, name: `编造待判${ownerId === 我 ? "" : "同事"}${i}`, customerId: c.id, ownerId, creatorId: ownerId, phase: "线索", node: "线索验证" });
    const 们 = [...Array.from({ length: 1200 }, (_, i) => 项(i)), ...Array.from({ length: 3 }, (_, i) => 项(i, 他))];
    await prisma.project.createMany({ data: 们 });
    await prisma.entLeadVerify.createMany({ data: 们.map((p, i) => ({ projectId: p.id, pending: i % 3 ? "市场复核" : "销售终验", verdict: "初验无效", verifiedAt: new Date(现在.getTime() - ((i * 7) % 1201) * 60_000) })) });
  });
  it("只计数", async () => { expect(await 查({ 只计数: true })).toMatchObject({ 总数: 1200 }); });
  it("分组", async () => {
    const d = await 查({ 分组: "待谁处理" });
    expect(d.总数).toBe(1200);
    expect((d.分组 as { 条数: number }[]).map((x) => x.条数)).toEqual([800, 400]);
  });
  it("按初验时间倒序取前 5 条", async () => {
    const d = await 查({ 排序: { 字段: "初验时间", 降序: true }, 取: 5 });
    expect(d.总数).toBe(1200);
    const 序 = Array.from({ length: 1200 }, (_, i) => i).sort((x, y) => (x * 7) % 1201 - (y * 7) % 1201).slice(0, 5);
    expect([...JSON.stringify(d).matchAll(/编造待判(\d+)/g)].map((m) => Number(m[1]))).toEqual(序);
  });
});

it("看得到全部的人只查在等的：直接给条件，不取编号名单（T-0974）", async () => {
  expect(await 圈里有验证的(null, true)).toEqual(在等判的());
  expect(await 圈里有验证的(null, false)).toBeNull();
});

it("看得到的项目里一条线索验证都没有的人：一条都查不到，不能变成不限、把同事的列出来（T-0974 审查）", async () => {
  await setSetting("enterprise.rule.org_scope", true); invalidateSettingsCache(); 忘掉企业版范围();
  await prisma.entLeadVerify.deleteMany({});
  const c = await prisma.customer.findFirstOrThrow({ where: { salesOwnerId: 我, pool: { is: null } } });
  for (let i = 0; i < 3; i++) {
    const p = await prisma.project.create({ data: { name: `编造同事验证${i}`, customerId: c.id, ownerId: 他, creatorId: 他, phase: "线索", node: "线索验证" } });
    await prisma.entLeadVerify.create({ data: { projectId: p.id, pending: "销售终验", verdict: "初验无效", verifiedAt: 现在 } });
  }
  const 条 = [{ 字段: "待谁处理", 运算: "不为空" }];
  for (const 规格 of [{ 条件: 条 }, { 条件: [] }, { 条件: 条, 只计数: true }, { 条件: 条, 分组: "待谁处理" }]) {
    const r = await 以谁的身份(我, () => TOOLS.find((t) => t.name === "query_records")!.run({ 表: "线索验证", ...规格 }, { userId: 我, userName: "名", b, recordOffset: 0, proposals: [] } as unknown as ToolContext));
    expect(JSON.stringify(r)).not.toContain("编造同事验证");
    expect((r.data as { 总数?: number }).总数 ?? 0).toBe(0);
  }
});

it("只读账号要记：程序直接给只读说明，不问模型（T-1233）", async () => {
  await prisma.entMember.update({ where: { userId: 空 }, data: { bizRole: "admin" } });
  invalidateSettingsCache(); 忘掉企业版范围();
  const r = await 问(空, "帮我给编造一记一笔：刚通了电话", []);
  expect(r.text).toContain("没有记录");
  expect(r.屏上).toBe(r.text);
  expect(model.收到).toEqual([]);
});

it("模型给的计划日期早于今天：卡上清空让人补，不顺延成将来的（T-1233）", async () => {
  const 客 = await prisma.customer.findFirstOrThrow({ where: { name: "编造一" } });
  const 出 = (plannedAt: string) => 以谁的身份(我, async () => {
    const ctx = { userId: 我, userName: `名${我}`, b, recordOffset: 0, proposals: [], 问题: "周几给样品" } as ToolContext;
    await TOOLS.find((t) => t.name === "propose_plan")!.run({ id: 客.id, subject: "给样品", plannedAt, method: "微信沟通", reason: "聊天" }, ctx);
    return ctx.proposals.map((p) => (p as { plannedAt?: string }).plannedAt);
  });
  const 天 = (n: number) => dayjs(现在).add(n, "day").format("YYYY-MM-DD");
  expect(await 出(天(-1))).toEqual([""]);
  expect(await 出(天(-6))).toEqual([""]);
  expect(await 出(天(3))).toEqual([天(3)]);
});
